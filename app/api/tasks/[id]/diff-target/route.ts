import { NextResponse } from "next/server";
import { getTask } from "@/lib/store";
import { hasTurn } from "@/lib/abort";
import { withTaskLock } from "@/lib/taskLock";
import { jsonGuard } from "@/lib/apiGuard";
import {
  commitDiffTarget,
  diffTargetBranches,
  diffTargetRepoStatus,
  mergeDiffTarget,
  pushDiffTarget,
  setDiffTargetBase,
} from "@/lib/diffTargetRepo";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

// The repository a task tracks with set_diff_target: its state (GET) and the
// actions that land work in it (POST). Every action reads the path off the
// task row, which set_diff_target validated; no request field names a path.

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return jsonGuard(`diff-target status ${id}`, async () => {
    const task = getTask(id);
    if (!task) return NextResponse.json({ error: "not found" }, { status: 404 });
    if (!task.diff_target_path) return NextResponse.json({ error: "this task tracks no other repository" }, { status: 404 });
    try {
      const [status, branches] = await Promise.all([
        diffTargetRepoStatus(task.diff_target_path, { fetch: true }),
        diffTargetBranches(task.diff_target_path),
      ]);
      return NextResponse.json({ ...status, branches });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 });
    }
  });
}

type Body = { action?: unknown; message?: unknown; baseBranch?: unknown };

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = ((await req.json().catch(() => null)) ?? {}) as Body;
  const action = typeof body.action === "string" ? body.action : "";
  // Under the per-task lock shared with the turn-launch path, so the running
  // check holds for the whole commit or merge: a turn can't start writing into
  // the tracked repo while it is being staged or merged.
  return jsonGuard(`diff-target ${action} ${id}`, () => withTaskLock(id, async () => {
    const task = getTask(id);
    if (!task) return NextResponse.json({ error: "not found" }, { status: 404 });
    const dir = task.diff_target_path;
    if (!dir) return NextResponse.json({ ok: false, error: "this task tracks no other repository" }, { status: 400 });
    const busy = task.running || hasTurn(id);

    switch (action) {
      case "commit": {
        if (busy) return NextResponse.json({ ok: false, error: "task is running. Wait for the session to finish before committing" }, { status: 409 });
        const res = await commitDiffTarget(dir, typeof body.message === "string" ? body.message : "");
        return NextResponse.json(res, { status: res.ok ? 200 : 409 });
      }
      case "merge": {
        if (busy) return NextResponse.json({ ok: false, error: "task is running. Wait for the session to finish before merging" }, { status: 409 });
        const res = await mergeDiffTarget(dir);
        return NextResponse.json(res, { status: res.ok ? 200 : 409 });
      }
      case "push": {
        const res = await pushDiffTarget(dir);
        return NextResponse.json(res, { status: res.ok ? 200 : 409 });
      }
      case "set-base": {
        const res = await setDiffTargetBase(dir, typeof body.baseBranch === "string" ? body.baseBranch : "");
        return NextResponse.json(res, { status: res.ok ? 200 : 400 });
      }
      default:
        return NextResponse.json({ ok: false, error: `unknown action "${action}"` }, { status: 400 });
    }
  }));
}
