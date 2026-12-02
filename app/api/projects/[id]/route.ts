import { NextResponse } from "next/server";
import { reviewRefusal } from "@/lib/reviews/gate";
import { resolveHumanActor } from "@/lib/reviews/actor";
import { taskHasPendingOperation } from "@/lib/reviews/store";
import { getProject, updateProject, deleteProject, listTasks, listTags, type TaskWithUsage } from "@/lib/store";
import { removeWorktree, taskDiffStat } from "@/lib/git";
import { externalDiffStat } from "@/lib/diffTarget";
import { resolveBaseBranch } from "@/lib/baseBranch";
import { removeTaskUploads } from "@/lib/uploads";
import { abortTurn } from "@/lib/abort";
import { turnIdleSince } from "@/lib/turnActivity";
import { removeProjectServices } from "@/lib/services";
import type { Project } from "@/lib/types";
import { getProvider } from "@/lib/providers/store";
import { resolvedTaskProvider } from "@/lib/providers/resolve";
import { isCoordinatorProject } from "@/lib/coordinator";

export const dynamic = "force-dynamic";

// Board-card diff stats (branch + additions/deletions) are polled with the
// rest of the task list, so a bare TTL cache keeps `git diff --numstat` off
// the hot path without going stale for more than a beat. Module-level, so it
// survives across requests for the life of the server process.
const DIFF_STAT_TTL_MS = 15_000;
const diffStatCache = new Map<string, { at: number; additions: number; deletions: number }>();

// Attach diff_add/diff_del to running tasks with a worktree: the board
// footer's input. A git failure (worktree torn down mid-request, etc.) must
// never break the task list, so it just omits the fields for that task.
async function withDiffStats(project: Project, tasks: TaskWithUsage[]) {
  // The cache only grows via the `set` below: nothing else evicts entries for
  // tasks that finish, get deleted from other projects' requests, etc. Sweep
  // expired ones once the map gets large instead of checking on every call.
  if (diffStatCache.size > 500) {
    const now = Date.now();
    for (const [id, e] of diffStatCache) {
      if (now - e.at >= DIFF_STAT_TTL_MS) diffStatCache.delete(id);
    }
  }
  return Promise.all(
    tasks.map(async (t) => {
      // "Needs review" isn't a separate status: it's in_progress plus the
      // awaiting flag, so this one check covers both board columns.
      // A task tracking another repo (set_diff_target) totals that repo, the
      // same diff its Changes pane shows. The key carries the target so a
      // retarget is not answered from the old repo's cached totals.
      const external = !!t.diff_target_path;
      if (t.status !== "in_progress" || (!t.worktree_path && !external)) return t;
      const key = external ? `${t.id}:${t.diff_target_path}` : t.id;
      const cached = diffStatCache.get(key);
      if (cached && Date.now() - cached.at < DIFF_STAT_TTL_MS) {
        return { ...t, diff_add: cached.additions, diff_del: cached.deletions };
      }
      try {
        const { additions, deletions } = external
          ? await externalDiffStat(t)
          : await taskDiffStat(project.repo_path, t.worktree_path, t.base_sha, resolveBaseBranch(t, project));
        diffStatCache.set(key, { at: Date.now(), additions, deletions });
        return { ...t, diff_add: additions, diff_del: deletions };
      } catch {
        return t;
      }
    })
  );
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });
  // Tags ride the same read as the tasks that carry them: their counts are
  // derived from these very rows, so one fetch can't show a chip and a list
  // that disagree.
  // idle_since rides this read instead of listTasks, which is DB-only: the
  // mark is in-memory turn state (lib/turnActivity.ts), and this is the
  // endpoint the shell builds its task rows from. Without it, a reload during
  // a wedge shows a plain spinner until the turn does something, which it is
  // not going to.
  const tasks = (await withDiffStats(project, listTasks(id))).map((t) => ({ ...t, idle_since: turnIdleSince(t.id) }));
  const output = { ...project, provider: resolvedTaskProvider(project, null, project.default_agent) };
  const publicTasks = tasks.map((task) => ({ ...task, provider: resolvedTaskProvider(project, task, task.agent) }));
  return NextResponse.json({ ...output, tasks: publicTasks, tags: listTags(id) });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const raw = await req.json();
  const patch = raw ?? {};
  // The coordinator's system project is renamed through /api/coordinator.
  if (isCoordinatorProject(getProject(id))) return NextResponse.json({ error: "The coordinator chat is managed by Calandria and can't be changed here." }, { status: 400 });
  if ("default_provider_id" in patch && patch.default_provider_id !== null) {
    if (typeof patch.default_provider_id !== "string" || !getProvider(patch.default_provider_id))
      return NextResponse.json({ error: "valid default_provider_id required" }, { status: 400 });
  }
  // A branch key that's present but blank is refused with a message instead
  // of kept as-is (which is what updateProject does for it): the Settings
  // form should hear why nothing changed instead of nothing at all.
  if (typeof patch.branch === "string" && !patch.branch.trim())
    return NextResponse.json({ error: "branch is required" }, { status: 400 });
  const project = updateProject(id, patch);
  if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({
    ...project,
    provider: resolvedTaskProvider(project, null, project.default_agent),
  });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const project = getProject(id);
  if (!project) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (isCoordinatorProject(project)) return NextResponse.json({ error: "The coordinator chat is managed by Calandria and can't be changed here." }, { status: 400 });
  const tasks = listTasks(id);
  // Same disposition as a task delete: the preview names the blocked tasks and
  // nothing is torn down until a person passes review_disposition=waive_and_delete.
  const reviewDisposition = new URL(req.url).searchParams.get("review_disposition") === "waive_and_delete" ? "waive_and_delete" as const : undefined;
  if (!reviewDisposition) {
    for (const t of tasks) {
      const refusal = await reviewRefusal(t.id);
      if (refusal) return NextResponse.json({ error: `${t.title}: ${refusal}`, code: "review_required", taskId: t.id }, { status: 409 });
    }
  }
  if (reviewDisposition) {
    for (const t of tasks) {
      if (taskHasPendingOperation(t.id)) {
        return NextResponse.json({ error: `${t.title}: a review decision has not settled; resolve it before deleting`, code: "operation_pending", taskId: t.id }, { status: 409 });
      }
    }
  }
  let reviewActor: string | undefined;
  if (reviewDisposition) {
    try {
      reviewActor = (await resolveHumanActor(req)).id;
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e), code: "human_required" }, { status: 403 });
    }
  }
  // Stop any in-flight turns BEFORE the cascade drops their task rows. A live
  // turn keeps writing to SQLite (addMessage, updateTask); once its row is gone
  // those writes hit a FOREIGN KEY error, and the second such throw (from the
  // error handler re-persisting) escapes the runner and, unhandled, would take
  // down the whole server process, killing every other tenant's turn. Mirror
  // the task DELETE handler, which aborts before teardown for the same reason.
  for (const t of tasks) abortTurn(t.id);
  // Tear down each task's worktree + uploaded chat images before the DB
  // cascade drops the rows.
  for (const t of tasks) {
    if (project.repo_path && t.worktree_path) await removeWorktree(project.repo_path, t.worktree_path, t.work_branch);
    removeTaskUploads(t.id);
    diffStatCache.delete(t.id);
  }
  // Kill this project's managed dev-server processes and drop their live registry
  // entries BEFORE the cascade drops the services rows: otherwise the detached
  // children leak (holding the project's port) and the public <slug>--<host>
  // router keeps routing to a now-deleted project until the server restarts.
  removeProjectServices(id);
  deleteProject(id, { reviewDisposition, reviewActor });
  return NextResponse.json({ ok: true });
}
