// State and landing actions for the repository a task tracks with
// set_diff_target (lib/diffTarget.ts). The Changes pane shows this beside the
// task's own branch so the user can land work the session did in a sibling
// checkout: commit its uncommitted changes, merge its feature branch into the
// repo's base branch, or push that base branch.
//
// The base branch is per repository (diff_target_repos), defaulting to the
// branch the remote's HEAD names. Every action acts on the path stored on the
// task row, which set_diff_target validated, never on a path from a request.
//
// DB plus git, no agent SDK, so pinned SDK-free in tests/importGraph.test.ts.
import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  branchExists,
  fetchBase,
  gitErrorDetail,
  gitErrorLine,
  mergeTask,
  pushBaseBranch,
  refNameSafe,
  remoteBaseStatus,
  repoDirtyEntries,
  worktreeMergeStatus,
  type DirtyEntry,
  type MergeResult,
  type PushResult,
  type RemoteBaseStatus,
} from "./git";
import { withRepoLock } from "./repoLock";
import { getDiffTargetRepoBase, setDiffTargetRepoBase } from "./store";

const run = promisify(execFile);
const DIRTY_SHOWN = 50;

async function git(cwd: string, args: string[], timeout = 15_000): Promise<string> {
  const { stdout } = await run("git", ["-C", cwd, ...args], {
    timeout,
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout.trim();
}

export type BaseSource = "configured" | "origin" | "guess";

export interface DiffTargetRepoStatus {
  path: string;
  name: string; // the repo directory's basename, the label every action names
  branch: string; // checked-out branch, "" when HEAD is detached
  head: string;
  baseBranch: string;
  baseSource: BaseSource;
  baseExists: boolean;
  onBase: boolean;
  dirty: DirtyEntry[]; // first DIRTY_SHOWN entries
  dirtyCount: number;
  mergeInProgress: boolean;
  /** Commits on the checked-out branch that the base lacks, and the reverse. Zero on the base itself. */
  branchAhead: number;
  branchBehind: number;
  /** The local base branch against its remote-tracking ref. */
  upstream: RemoteBaseStatus;
  fetchError?: string;
  canCommit: boolean;
  canMerge: boolean;
  canPush: boolean;
  /** Why Merge is withheld while on a feature branch, or why Push is withheld while there is something to push. */
  mergeBlock?: string;
  pushBlock?: string;
}

/**
 * The branch the remote's HEAD names (`origin/HEAD`), else `main` or
 * `master` when one exists, else the checked-out branch.
 */
export async function defaultBaseBranch(dir: string, current: string): Promise<{ branch: string; source: BaseSource }> {
  const head = await git(dir, ["symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD"]).catch(() => "");
  if (head.startsWith("origin/") && head.length > "origin/".length) return { branch: head.slice("origin/".length), source: "origin" };
  for (const b of ["main", "master"]) if (await branchExists(dir, b)) return { branch: b, source: "guess" };
  return { branch: current, source: "guess" };
}

async function resolveBase(dir: string, current: string): Promise<{ branch: string; source: BaseSource }> {
  const configured = getDiffTargetRepoBase(dir);
  if (configured) return { branch: configured, source: "configured" };
  return defaultBaseBranch(dir, current);
}

async function count(dir: string, range: string): Promise<number> {
  return parseInt(await git(dir, ["rev-list", "--count", range]).catch(() => "0"), 10) || 0;
}

/**
 * What the tracked repo looks like now and which actions apply. `fetch`
 * refreshes the base branch's remote-tracking ref first (best-effort, on the
 * same cooldown every other fetch uses), so "ahead" and "behind" are current.
 */
export async function diffTargetRepoStatus(dir: string, opts: { fetch?: boolean } = {}): Promise<DiffTargetRepoStatus> {
  if (!dir || !fs.existsSync(dir)) throw new Error(`The tracked repository ${dir} no longer exists.`);
  const [branch, head] = await Promise.all([
    git(dir, ["symbolic-ref", "--short", "-q", "HEAD"]).catch(() => ""),
    git(dir, ["rev-parse", "HEAD"]).catch(() => ""),
  ]);
  const base = await resolveBase(dir, branch);
  let fetchError: string | undefined;
  if (opts.fetch && base.branch) {
    const f = await fetchBase(dir, base.branch);
    if (f.attempted && !f.ok) fetchError = f.error;
  }
  const [baseExists, dirtyAll, merge, upstream] = await Promise.all([
    branchExists(dir, base.branch),
    repoDirtyEntries(dir),
    worktreeMergeStatus(dir),
    remoteBaseStatus(dir, base.branch),
  ]);
  const onBase = !!branch && branch === base.branch;
  let branchAhead = 0;
  let branchBehind = 0;
  if (branch && baseExists && !onBase) {
    [branchAhead, branchBehind] = await Promise.all([
      count(dir, `refs/heads/${base.branch}..refs/heads/${branch}`),
      count(dir, `refs/heads/${branch}..refs/heads/${base.branch}`),
    ]);
  }

  const dirtyCount = dirtyAll.length;
  let mergeBlock: string | undefined;
  if (!onBase) {
    if (!branch) mergeBlock = "HEAD is detached. Check out a branch to merge it.";
    else if (!baseExists) mergeBlock = `${base.branch} has no local branch in this repo. Pick another base branch.`;
    else if (merge.mergeInProgress) mergeBlock = "a merge is already in progress in this checkout. Finish or abort it first.";
    else if (dirtyCount) mergeBlock = `${dirtyCount} uncommitted file${dirtyCount === 1 ? "" : "s"}. Commit them before merging.`;
    else if (branchAhead === 0) mergeBlock = `${branch} has nothing ${base.branch} lacks.`;
  }
  let pushBlock: string | undefined;
  if (upstream.ahead > 0) {
    if (!upstream.hasRemote) pushBlock = "this repo has no remote to push to.";
    else if (upstream.diverged) pushBlock = `${base.branch} has diverged from ${upstream.label}. Pull or rebase in a terminal first.`;
  }

  return {
    path: dir,
    name: path.basename(dir) || dir,
    branch,
    head,
    baseBranch: base.branch,
    baseSource: base.source,
    baseExists,
    onBase,
    dirty: dirtyAll.slice(0, DIRTY_SHOWN),
    dirtyCount,
    mergeInProgress: merge.mergeInProgress,
    branchAhead,
    branchBehind,
    upstream,
    ...(fetchError ? { fetchError } : {}),
    canCommit: dirtyCount > 0 && !merge.mergeInProgress,
    canMerge: !onBase && !mergeBlock,
    canPush: upstream.hasRemote && upstream.ahead > 0 && !pushBlock,
    ...(mergeBlock ? { mergeBlock } : {}),
    ...(pushBlock ? { pushBlock } : {}),
  };
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  detail?: string;
}

/** Stage everything in the tracked repo and commit it, hooks included. */
export async function commitDiffTarget(dir: string, message: string): Promise<ActionResult & { sha?: string }> {
  const msg = message.trim();
  if (!msg) return { ok: false, error: "a commit message is required" };
  return withRepoLock(dir, async () => {
    if ((await worktreeMergeStatus(dir)).mergeInProgress)
      return { ok: false, error: "a merge is in progress in this checkout. Finish or abort it first." };
    if (!(await repoDirtyEntries(dir)).length) return { ok: false, error: "there is nothing to commit" };
    try {
      await git(dir, ["add", "-A"], 60_000);
      await git(dir, ["commit", "-m", msg], 120_000);
    } catch (e) {
      const detail = gitErrorDetail(e);
      return { ok: false, error: gitErrorLine(e, "git commit failed"), ...(detail ? { detail } : {}) };
    }
    return { ok: true, sha: await git(dir, ["rev-parse", "HEAD"]).catch(() => "") };
  });
}

/** The checkout (main or linked worktree) that has `branch` checked out, or "" when none does. */
async function worktreeHolding(dir: string, branch: string): Promise<string> {
  const out = await git(dir, ["worktree", "list", "--porcelain"]).catch(() => "");
  let cur = "";
  for (const line of out.split("\n")) {
    if (line.startsWith("worktree ")) cur = line.slice("worktree ".length);
    else if (line === `branch refs/heads/${branch}`) return cur;
  }
  return "";
}

/**
 * Merge the tracked repo's checked-out feature branch into its base branch,
 * through the same `mergeTask` the task's own Merge uses: an already-merged
 * answer, the dirty-tree refusal, and an aborted merge on conflict.
 *
 * The merge is pinned to the branch tip the status read, so a commit landing
 * between the click and the merge is refused instead of merged unseen. When
 * another checkout of the repo has the base branch open, the merge runs in
 * that checkout so its working tree moves with the branch.
 */
export async function mergeDiffTarget(dir: string): Promise<MergeResult & { name: string }> {
  const st = await diffTargetRepoStatus(dir);
  const refuse = (error: string): MergeResult & { name: string } => ({
    ok: false,
    targetBranch: st.baseBranch,
    committed: false,
    error,
    name: st.name,
  });
  if (st.onBase) return refuse(`${st.name} is on its base branch ${st.baseBranch}; there is no branch to merge.`);
  if (!st.canMerge) return refuse(st.mergeBlock ?? "nothing to merge");

  const holder = await worktreeHolding(dir, st.baseBranch);
  const repoPath = holder || dir;
  if (holder && (await worktreeMergeStatus(holder)).mergeInProgress)
    return refuse(`a merge is in progress in ${holder}, which has ${st.baseBranch} checked out. Finish or abort it first.`);

  const res = await mergeTask({
    repoPath,
    worktreePath: dir,
    workBranch: st.branch,
    baseBranch: st.baseBranch,
    message: `Merge branch '${st.branch}' into ${st.baseBranch}`,
    expectedHeadSha: st.head,
  });
  if (!res.ok && res.error === "the task branch moved since the review was captured")
    return { ...res, error: `${st.branch} moved since the pane last read it. Refresh and try again.`, name: st.name };
  return { ...res, name: st.name };
}

/** Push the tracked repo's base branch to its remote. Plain, never forced. */
export async function pushDiffTarget(dir: string): Promise<PushResult & { name: string; baseBranch: string }> {
  const st = await diffTargetRepoStatus(dir);
  const out = (r: PushResult) => ({ ...r, name: st.name, baseBranch: st.baseBranch });
  if (st.pushBlock) return out({ ok: false, error: st.pushBlock });
  if (!st.upstream.hasRemote) return out({ ok: false, error: "this repo has no remote to push to" });
  if (st.upstream.ahead === 0) return out({ ok: false, error: `${st.baseBranch} has no commits ${st.upstream.label} lacks` });
  return out(await pushBaseBranch(dir, st.baseBranch));
}

/** Set the tracked repo's base branch. "" restores the default. It must name an existing local branch. */
export async function setDiffTargetBase(dir: string, branch: string): Promise<ActionResult> {
  const b = branch.trim();
  if (b && (!refNameSafe(b) || !(await branchExists(dir, b))))
    return { ok: false, error: `${b} is not a local branch in ${path.basename(dir)}` };
  setDiffTargetRepoBase(dir, b);
  return { ok: true };
}

/** Local branch names in the tracked repo, for the base-branch picker. */
export async function diffTargetBranches(dir: string): Promise<string[]> {
  const out = await git(dir, ["for-each-ref", "--format=%(refname:short)", "refs/heads"]).catch(() => "");
  return out.split("\n").filter(Boolean).slice(0, 200);
}
