// Opt-in pipeline auto-start.
//
// A blocked task never starts on its own unless the user set its
// `auto_start` flag ("Start when unblocked"). When a blocker reaches a
// TERMINAL status (done or cancelled, matching blocks() below), this module
// finds its auto-start dependents whose last unfinished blocker just
// cleared and launches each one's first turn, exactly as if the user had
// pressed "Start session", mirroring the initial-turn branch of
// POST /api/tasks/[id]/messages. The scheduling decision follows from the
// resulting state, not from which caller produced it (PATCH
// /api/tasks/[id] and the withdraw_suggestion agent tool both reach it), so
// the same row means the same thing regardless of path.
//
// lib/runner.ts is reached through a call-time `await import()`, never a
// static import: the runner pulls in both ESM-only agent SDKs, which
// Turbopack emits as async externals, so a static importer compiles sync
// and reads every runner export as undefined in production. This file must
// have no static path to an agent SDK, and nothing behind the driver
// registry may import it back either, even dynamically; AUTO_START_HOOKS
// below is how a driver's tool call reaches this sweep instead. Pinned by
// the DYNAMIC_ONLY and acyclicity cases in tests/importGraph.test.ts.

import fs from "node:fs";
import {
  getTask,
  getProject,
  getTaskDeps,
  updateTask,
  addMessage,
  listAutoStartCandidates,
} from "@/lib/store";
import { claimTurn, unregisterTurn } from "@/lib/abort";
import { withTaskLock } from "@/lib/taskLock";
import { publish } from "@/lib/events";
import { ensureWorktree } from "@/lib/git";
import { resolveBaseBranch } from "@/lib/baseBranch";
import { recordBaseCut } from "@/lib/baseDrift";
import { INITIAL_TASK_PROMPT } from "@/lib/agents/shared";
import { DEPENDENCY_RUN_CONTEXT } from "@/lib/runContext";
import type { TurnHooks } from "@/lib/agents/types";
import { schedulePrRefresh, startPrPolling } from "@/lib/prState";
import { deleteTaskGatewayKey } from "@/lib/gatewayKeys";
import type { Task } from "@/lib/types";
import { reviewBlockerSync } from "@/lib/reviews/guard";
import { taskReviewBlocker } from "@/lib/reviews/gate";
import { deliverToTask, launchForCoordinator } from "@/lib/coordinatorDelivery";

// Is this dependency still blocking? Mirrors the client's blockerTitles():
// done AND cancelled are terminal: a cancelled blocker will never finish, so
// waiting on it would deadlock the dependent forever. A dep whose row was
// deleted doesn't block either (the edge cascades away with it). Exported for
// lib/deferredStart.ts, the other unattended launcher, so the two can't
// disagree about what "blocked" means.
export function blocks(depId: string): boolean {
  const dep = getTask(depId);
  if (!dep) return false;
  if (dep.status !== "done" && dep.status !== "cancelled") return true;
  // A terminal blocker with an unsatisfied required review still blocks.
  return reviewBlockerSync(depId) !== null;
}

/**
 * The auto-start dependents of `clearedTaskId` that are now fully unblocked.
 * Pure DB read (no side effects), split out so tests can pin the selection
 * rules without launching turns.
 */
export function readyAutoStartDependents(clearedTaskId: string): Task[] {
  return listAutoStartCandidates(clearedTaskId).filter(
    (t) => !getTaskDeps(t.id).some(blocks)
  );
}

/**
 * Called after a task's status reaches a terminal one (done or cancelled) from
 * a non-terminal one, i.e. after it stopped blocking. Launches every ready
 * auto-start dependent, fire-and-forget: the caller is an HTTP PATCH (or an
 * agent tool call) that must not wait on worktree creation, and a failed launch
 * must never break the status change. setTaskDeps' cycle guard means a cleared
 * task can never (transitively) depend on anything this launches, so a launch
 * can't re-block the trigger.
 */
export function maybeAutoStartDependents(clearedTaskId: string): void {
  const cleared = getTask(clearedTaskId);
  // Per-task LiteLLM virtual keys (docs/AGENTS.md, "Per-task virtual
  // keys"): every non-terminal to terminal transition converges here (the
  // PATCH route, both agent tools, lib/reclaim.ts and lib/tagRefresh.ts all
  // call this the moment they make one), so a live key is deleted here
  // instead of at each of those five call sites. Fire-and-forget: an HTTP
  // round trip must not delay the status write or the auto-start sweep below,
  // and a failure here just leaves the key for the retention backstop
  // (lib/gatewayKeys.ts's sweepPrunableGatewayKeys) to retry.
  void deleteTaskGatewayKey(clearedTaskId).catch((err) => {
    console.error(`[autoStart] could not delete gateway key for ${clearedTaskId}:`, err);
  });
  // The note rides the runner's syncNote slot: persisted + published at the
  // top of the turn, so the transcript records WHY this session began, and
  // "cancelled" reads very differently from "done" to an agent about to work
  // on top of it, so the cause travels instead of being flattened.
  const clearedWord = cleared?.status === "cancelled" ? "was cancelled" : "is done";
  const note = cleared?.title ? `▶ Auto-started: "${cleared.title}" ${clearedWord}.` : `▶ Auto-started: last blocker ${clearedWord}.`;
  for (const t of readyAutoStartDependents(clearedTaskId)) {
    // Re-checked under the lock: the toggle can be flipped off, or the task
    // parked on_hold, between the selection above and the launch.
    launchInitialTurn(t.id, note, (fresh) => !!fresh.auto_start && fresh.status === "not_started").catch((err) => {
      console.error(`[autoStart] could not start task ${t.id}:`, err);
    });
  }
}

/**
 * What every turn launch hands the driver so a tool call that clears a
 * blocker can reach this sweep, the one thing a driver needs from this
 * module and must never import directly (lib/agents/types.ts's TurnHooks
 * explains why). Every startTurn / startResumeTurn caller passes this same
 * object: POST /api/tasks/[id]/messages, lib/dispatch.ts (runbooks and
 * schedules), lib/deferredStart.ts, and the launch below. A new launch path
 * that forgets it doesn't break its own turn, the tools still work, but it
 * leaves the dependents of anything the agent marks done sitting unstarted,
 * so pass it.
 */
export const AUTO_START_HOOKS: TurnHooks = {
  onTaskCleared: (taskId) => maybeAutoStartDependents(taskId),
  // The other thing a driver can't import for itself: lib/prState.ts sits
  // above a launcher now (it hands a merged PR to lib/reclaim.ts), so the
  // create_pr tool reaches it from here instead of through lib/prTools.ts.
  onPrOpened: (taskId) => {
    schedulePrRefresh(taskId, { force: true });
    startPrPolling();
  },
  // The coordinator's start_task and message_task (lib/coordinatorTools.ts).
  // lib/coordinatorDelivery.ts reaches back here and into the runner through
  // await import(), so this static edge keeps both modules sync-compiled.
  onCoordinatorLaunch: (taskId) => {
    launchForCoordinator(taskId).catch((err) => {
      console.error(`[coordinator] could not start task ${taskId}:`, err);
    });
  },
  onCoordinatorMessage: (taskId, text) => {
    deliverToTask(taskId, text).catch((err) => {
      console.error(`[coordinator] could not message task ${taskId}:`, err);
    });
  },
};

/**
 * Start a never-started task's first turn, exactly like the POST /messages
 * initial branch. Every non-launch exit releases the claim (or the task would
 * read "running" forever); every guard re-checks under the per-task lock,
 * because a user click can race this launch. `admit` is the caller's own
 * re-check on the freshly read row (the dependency toggle here, the queued
 * deadline in lib/deferredStart.ts): the guards every unattended launch
 * shares (never started, not a suggestion, not blocked) are applied here and
 * not left to the callers. Resolves true when a turn was handed to the runner.
 */
export async function launchInitialTurn(taskId: string, note: string, admit: (fresh: Task) => boolean): Promise<boolean> {
  const task = getTask(taskId);
  if (!task) return false;
  const project = getProject(task.project_id);
  // No working directory: the same precondition the route enforces. Leave the
  // task blocked-but-startable; the user gets the route's error when they try.
  if (!project || !project.repo_path.trim()) return false;
  // Atomically claim the turn slot. Occupied means a turn is already live
  // (e.g. the user pressed Start in the same instant): nothing to do. The
  // claim happens before the first await, so a concurrent launch becomes a
  // no-op instead of a double turn, and tests/autoStart.ts reads its
  // synchronous absence as proof that no launch is in flight at all.
  const controller = claimTurn(taskId);
  if (!controller) return false;
  let launched = false;
  // Set as soon as there is a generation to report a failure against, which
  // is BEFORE the row is marked `running`, so a throw from the worktree
  // self-heal below still has somewhere to unwind to, not just a launch
  // failure after running=1. Null while there's nothing to undo.
  let claimedGen: number | null = null;
  // See the header note on why this import is dynamic. Resolved outside the
  // per-task lock (loading the runner pulls in both agent SDKs the first time)
  // and before anything is written, so a module that fails to load unwinds
  // through the finally's claim release and nothing else.
  let runner: typeof import("@/lib/runner") | null = null;
  try {
    const { startTurn } = (runner = await import("@/lib/runner"));
    fs.mkdirSync(project.repo_path, { recursive: true });
    // Same lock the merge/sync routes and the POST route hold: never launch a
    // turn into a worktree mid-rewrite.
    await withTaskLock(taskId, async () => {
      // Re-read under the lock: the task may have been started, deleted,
      // re-statused, or had its deps changed while we waited.
      const fresh = getTask(taskId);
      if (!fresh || fresh.started || fresh.suggested || !admit(fresh)) return;
      if (getTaskDeps(taskId).some(blocks)) return;
      // Full revalidation of every blocker's required reviews against its
      // checkout, so an acceptance of a since-changed revision cannot release it.
      for (const depId of getTaskDeps(taskId)) if (await taskReviewBlocker(depId)) return;
      const userText = INITIAL_TASK_PROMPT;
      const gen = fresh.generation;
      claimedGen = gen;

      // Give the task its own worktree + branch (self-heals a pruned one).
      // ensureWorktree returning null (non-git/empty repo) is a legitimate,
      // expected fallback to repo_path. THROWING is different: a stale
      // index.lock from a crashed process, a disk-full git op, a detached
      // HEAD, and nobody is watching an auto-start launch, so swallowing it
      // here would run the turn unattended in the user's real checkout
      // instead of an isolated worktree. So it isn't caught here; it escapes
      // to this function's own catch below, which already turns a launch
      // failure into a visible transcript line via publishTurnError and
      // unwinds the row to retryable, the same path a broken runner import
      // takes.
      if (!fresh.worktree_path || !fs.existsSync(fresh.worktree_path)) {
        const requestedBase = resolveBaseBranch(fresh, project);
        const wt = await ensureWorktree(project.repo_path, fresh.id, requestedBase);
        if (wt) {
          fresh.worktree_path = wt.path;
          fresh.work_branch = wt.branch;
          fresh.base_sha = wt.baseSha;
          // Pin the base at the cut: see lib/baseBranch.ts. "" means the branch
          // didn't exist and the cut fell back to HEAD, which is not something to
          // record as this task's base.
          if (wt.baseBranch) fresh.base_branch = wt.baseBranch;
          updateTask(taskId, {
            worktree_path: wt.path, work_branch: wt.branch, base_sha: wt.baseSha,
            ...(wt.baseBranch ? { base_branch: wt.baseBranch } : {}),
          });
          await recordBaseCut({
            taskId,
            repoPath: project.repo_path,
            requestedBase,
            cutBase: wt.baseBranch,
            projectDefault: project.branch,
          });
        }
      }

      const userMsg = addMessage(taskId, gen, "user", userText);
      // Mark running immediately, but defer `started` until the agent actually
      // opens a session: a failed launch leaves the task cleanly retryable.
      updateTask(taskId, { running: 1, awaiting_input: 0 });
      publish(taskId, { type: "user", content: userMsg.content, msgId: userMsg.id, generation: gen, ts: userMsg.created_at });
      // Declared, not inferred: nobody clicked this launch (issue #37).
      startTurn(fresh, project, userText, note, controller, { ...DEPENDENCY_RUN_CONTEXT }, AUTO_START_HOOKS);
      launched = true;
    });
    return launched;
  } catch (err) {
    // Nobody is watching this launch: it's fire-and-forget behind a status
    // change, so a throw after the row was marked running would leave the task
    // spinning forever on a turn that never started, with an opening prompt and
    // no answer, until the next server boot's recoverFromCrash() noticed. Undo
    // the flag and put the failure where the user will actually see it: the
    // task's own transcript, through the same notice the runner uses when a
    // turn dies. Honours the promise the comment above makes: a failed launch
    // leaves the task cleanly retryable.
    if (claimedGen !== null) {
      updateTask(taskId, { running: 0 });
      runner?.publishTurnError(taskId, claimedGen, err instanceof Error ? err.message : String(err));
    }
    throw err;
  } finally {
    if (!launched) unregisterTurn(taskId, controller);
  }
}
