// The Changes pane's external diff target: a repository the task's session
// works in other than its own worktree. A harness repo whose sessions edit a
// sibling checkout would otherwise show an empty diff for every task.
//
// `set_diff_target` (agent tool) writes it; GET /api/tasks/[id]/diff and the
// board card's +/- footer read it. The task's own Merge, PR, sync, review and
// reclaim never do: those act on the task's own branch. The tracked repo's
// landing actions (commit, merge into its base, push) are lib/diffTargetRepo.ts.
//
// DB-only plus read-only git, so pinned SDK-free in tests/importGraph.test.ts.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { getProject, getTask, listProjectsPlain, setTaskDiffTarget } from "./store";
import { homeDir } from "./homeDir.mjs";
import { DIFF_TARGET_ROOTS, PROJECTS_DIR, WORKTREES_DIR } from "./config";
import { publishGlobal } from "./events";
import { taskDiff, taskDiffStat, type TaskDiff } from "./git";
import type { Task } from "./types";

const run = promisify(execFile);
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", ["-C", cwd, ...args], {
    timeout: 15_000,
    maxBuffer: 4 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_OPTIONAL_LOCKS: "0" },
  });
  return stdout.trim();
}

/** Canonical form of a directory, symlinks resolved, so two spellings of one checkout compare equal. */
function canonical(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return path.resolve(dir);
  }
}

/**
 * Directories a target may sit under: the home directory, the clone and
 * worktree dirs, the directory holding each project's repo (a harness's
 * sibling checkout), and CALANDRIA_DIFF_TARGET_ROOTS. Each in both its
 * spelled and its symlink-resolved form.
 */
function allowedRoots(): string[] {
  const raw = [homeDir(), PROJECTS_DIR, WORKTREES_DIR, ...DIFF_TARGET_ROOTS];
  for (const p of listProjectsPlain()) if (p.repo_path) raw.push(path.dirname(path.resolve(p.repo_path)));
  const out = new Set<string>();
  for (const r of raw) {
    if (!r) continue;
    out.add(path.resolve(r));
    out.add(canonical(r));
  }
  return [...out];
}

const withSep = (r: string) => (r.endsWith(path.sep) ? r : r + path.sep);

function underRoot(abs: string, roots: string[]): boolean {
  return roots.some((r) => withSep(abs).startsWith(withSep(r)));
}

export type DiffTargetResult =
  | { ok: true; path: string; base: string; reset: boolean }
  | { ok: false; error: string };

/**
 * Validate a requested target and resolve it to the checkout's top level plus
 * a base commit sha. `requested` "" (or the task's own worktree) resets.
 * A relative path resolves against `cwd`, the session's working directory.
 * `base` defaults to the target's HEAD now, so the diff shows everything the
 * session changes from this call on, commits included.
 */
export async function resolveDiffTarget(
  requested: string,
  base: string,
  cwd: string,
  ownWorktree: string
): Promise<DiffTargetResult> {
  const raw = requested.trim();
  if (!raw) return { ok: true, path: "", base: "", reset: true };
  if (raw.includes("\0")) return { ok: false, error: "the path contains a NUL byte." };
  const abs = path.resolve(cwd || process.cwd(), raw);
  const roots = allowedRoots();
  // `dir` is `abs` with a trailing separator, so one prefix test covers both
  // the root itself and anything below it. Every filesystem read below goes
  // through `dir`, the value the guard tested.
  const dir = withSep(abs);
  const root = roots.find((r) => dir.startsWith(withSep(r)));
  if (!root || !dir.startsWith(withSep(root)))
    return {
      ok: false,
      error: `${abs} is outside the directories a diff may track (home, the projects and worktrees directories, ` +
        `the folders holding each project's repo, and CALANDRIA_DIFF_TARGET_ROOTS).`,
    };
  let stat: fs.Stats;
  try {
    stat = fs.statSync(dir);
  } catch {
    return { ok: false, error: `${abs} does not exist or is not a directory.` };
  }
  if (!stat.isDirectory()) return { ok: false, error: `${abs} is not a directory. Pass the repository's directory.` };

  let top: string;
  try {
    top = canonical(await git(dir, ["rev-parse", "--show-toplevel"]));
  } catch {
    return { ok: false, error: `${abs} is not inside a git repository.` };
  }
  if (!underRoot(top, roots))
    return { ok: false, error: `the repository ${abs} belongs to (${top}) is outside the directories a diff may track.` };
  if (ownWorktree && top === canonical(ownWorktree)) return { ok: true, path: "", base: "", reset: true };

  const wanted = base.trim();
  if (wanted && (wanted.startsWith("-") || /\s/.test(wanted)))
    return { ok: false, error: `"${wanted}" is not a usable git ref.` };
  let sha: string;
  try {
    sha = await git(top, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${wanted || "HEAD"}^{commit}`]);
  } catch {
    return wanted
      ? { ok: false, error: `"${wanted}" does not name a commit in ${top}.` }
      : { ok: false, error: `${top} has no commits yet. Make an initial commit there, then call this again.` };
  }
  if (!SHA.test(sha)) return { ok: false, error: `could not resolve a commit in ${top}.` };
  return { ok: true, path: top, base: sha, reset: false };
}

/**
 * The `set_diff_target` tool. Always the caller's own row: the target names
 * where THIS session works, which no other session knows.
 */
export async function setDiffTargetForAgent(
  caller: Task,
  requested: string,
  base: string
): Promise<{ task: Task | null; text: string }> {
  const fail = (text: string) => ({ task: null, text });
  const cur = getTask(caller.id);
  if (!cur) return fail("Could not set the diff target: this task's row no longer exists.");
  const project = getProject(cur.project_id);
  const cwd = cur.worktree_path || project?.repo_path || "";

  const res = await resolveDiffTarget(requested ?? "", base ?? "", cwd, cur.worktree_path);
  if (!res.ok) return fail(`Could not set the diff target: ${res.error} Nothing was changed.`);

  setTaskDiffTarget(cur.id, res.path, res.base);
  const after = getTask(cur.id) ?? cur;
  publishGlobal(cur.id, { type: "task_edited" });
  if (res.reset)
    return {
      task: after,
      text: "The Changes pane now shows this task's own worktree again.",
    };
  return {
    task: after,
    text:
      `The Changes pane now tracks ${res.path}, diffed from ${res.base.slice(0, 7)}: committed and uncommitted ` +
      `changes plus untracked files. The pane offers Commit, Merge into its base branch and Push for that repo; ` +
      `this task's own Merge and PR stay on this task's own branch. Call again with path "" to switch back.`,
  };
}

/** The tracked repo's current branch name, or "" when HEAD is detached or unreadable. */
async function currentBranch(dir: string): Promise<string> {
  return git(dir, ["symbolic-ref", "--short", "-q", "HEAD"]).catch(() => "");
}

export interface ExternalDiffResp extends TaskDiff {
  isolated: true;
  external: { path: string; base: string };
  branch: string;
  head: string | null;
}

/**
 * The Changes pane's payload for a task tracking another repo. Throws with a
 * sentence the pane can show when the repo or its base commit is gone.
 */
export async function externalTaskDiff(task: Pick<Task, "diff_target_path" | "diff_target_base">): Promise<ExternalDiffResp> {
  const dir = task.diff_target_path;
  const base = task.diff_target_base;
  if (!fs.existsSync(dir)) throw new Error(`The tracked repository ${dir} no longer exists.`);
  // taskDiff's fallback for a base that doesn't resolve is the root commit,
  // which would report the repo's whole history as this task's work.
  try {
    await git(dir, ["cat-file", "-e", `${base}^{commit}`]);
  } catch {
    throw new Error(`The diff base ${base.slice(0, 7)} no longer exists in ${dir}.`);
  }
  const [diff, branch, head] = await Promise.all([
    taskDiff(dir, dir, base, ""),
    currentBranch(dir),
    git(dir, ["rev-parse", "HEAD"]).catch(() => ""),
  ]);
  return {
    isolated: true,
    external: { path: dir, base },
    branch: branch || (head ? head.slice(0, 7) : "HEAD"),
    head: SHA.test(head) ? head : null,
    ...diff,
    alreadyMerged: false,
  };
}

/** Board card totals for a task tracking another repo. */
export function externalDiffStat(task: Pick<Task, "diff_target_path" | "diff_target_base">) {
  return taskDiffStat(task.diff_target_path, task.diff_target_path, task.diff_target_base, "");
}
