// The coordinator's two effects on other sessions, and the one on itself:
//   - launchForCoordinator: start a never-started task's first turn;
//   - deliverToTask: hand a task a follow-up message;
//   - the turn-end watcher, which reports a watched task's finished turn back
//     into the coordinator's own chat through deliverToTask.
//
// Reaches the runner and lib/autoStart.ts only through `await import()`, like
// every module that launches a turn while being imported by sync-compiled
// route entries (tests/importGraph.test.ts DYNAMIC_ONLY). The driver never
// imports this file: its tool calls arrive through TurnHooks, which
// lib/autoStart.ts wires to the two functions above.

import fs from "node:fs";

import { claimTurn, hasTurn, isClearing, unregisterTurn } from "./abort";
import { STATUS_UPDATE_MARKER, coordinatorName, getCoordinatorTask, takeWatch, hasWatch, type WatchOrigin } from "./coordinator";
import { clip, lastAssistantText, taskStanding } from "./coordinatorTools";
import { publish, subscribeGlobal } from "./events";
import { createLogger } from "./log.mjs";
import { addPendingMessage, getProject, getTask, listPendingMessages } from "./store";
import { withTaskLock } from "./taskLock";

const log = createLogger("coordinator");

/** How long finished turns are collected before one report goes out. */
const BATCH_MS = 1500;
const REPORT_CHARS = 3000;

/**
 * Start a never-started task's first turn on the coordinator's behalf. The
 * note is the transcript's record of why the session began. Resolves false
 * when nothing was launched (already started, blocked, no working directory).
 */
export async function launchForCoordinator(taskId: string): Promise<boolean> {
  const { launchInitialTurn } = await import("./autoStart");
  return launchInitialTurn(taskId, `▶ Started by ${coordinatorName()}.`, (fresh) => fresh.status !== "done" && fresh.status !== "cancelled");
}

/**
 * Hand `text` to a task as a user message: a fresh turn when the task is
 * idle, the open input of a lingering turn when there is one, otherwise the
 * pending queue the runner drains. Mirrors POST /api/tasks/[id]/messages for a
 * task that already has a session. Resolves false when the task is gone or
 * has nowhere to run.
 */
export async function deliverToTask(taskId: string, text: string): Promise<boolean> {
  const task = getTask(taskId);
  const project = task && getProject(task.project_id);
  if (!task || !project || !project.repo_path.trim()) return false;

  const controller = isClearing(taskId) ? null : claimTurn(taskId);
  if (!controller) {
    if (listPendingMessages(taskId).length === 0) {
      const { sendToLingeringTurn } = await import("./runner");
      if (sendToLingeringTurn(taskId, text)) return true;
    }
    const pm = addPendingMessage(taskId, task.generation, text);
    publish(taskId, { type: "queued", msgId: pm.id, content: text, generation: task.generation, ts: pm.created_at });
    return true;
  }

  let launched = false;
  try {
    await withTaskLock(taskId, async () => {
      const fresh = getTask(taskId);
      const proj = fresh && getProject(fresh.project_id);
      if (!fresh || !proj) return;
      fs.mkdirSync(proj.repo_path, { recursive: true });
      const [{ startResumeTurn }, { AUTO_START_HOOKS }] = await Promise.all([import("./runner"), import("./autoStart")]);
      launched = true;
      await startResumeTurn(fresh, proj, text, controller, AUTO_START_HOOKS);
    });
    return launched;
  } finally {
    if (!launched) unregisterTurn(taskId, controller);
  }
}

// ---------- status updates ----------

function originPhrase(origin: WatchOrigin): string {
  if (origin === "started") return "you started it";
  if (origin === "messaged") return "you messaged it";
  return "you were watching it";
}

/** One task's section of a status update. Exported for tests. */
export function statusReport(taskId: string, origin: WatchOrigin): string | null {
  const task = getTask(taskId);
  if (!task) return null;
  const project = getProject(task.project_id);
  const said = lastAssistantText(task);
  return [
    `Task "${task.title}" (${task.id}) in "${project?.name ?? "a deleted project"}" (${originPhrase(origin)}): ${taskStanding(task)}.`,
    task.pr_url ? `Pull request: ${task.pr_url}` : "",
    said ? `Its last message:\n${clip(said, REPORT_CHARS)}` : "It has not said anything yet.",
  ]
    .filter(Boolean)
    .join("\n");
}

declare global {
  // eslint-disable-next-line no-var
  var __calandriaCoordinatorWatch: (() => void) | undefined;
  // eslint-disable-next-line no-var
  var __calandriaCoordinatorBatch: { reports: string[]; timer: ReturnType<typeof setTimeout> | null } | undefined;
}

const batch = (global.__calandriaCoordinatorBatch ??= { reports: [], timer: null });

/** Send everything collected so far as one message. Exported so a test can skip the timer. */
export async function flushStatusUpdates(): Promise<void> {
  if (batch.timer) clearTimeout(batch.timer);
  batch.timer = null;
  const reports = batch.reports.splice(0);
  if (!reports.length) return;
  const coordinator = getCoordinatorTask();
  if (!coordinator) return;
  const text = [
    STATUS_UPDATE_MARKER,
    reports.length === 1 ? "A task you are following finished a turn." : `${reports.length} tasks you are following finished a turn.`,
    "",
    reports.join("\n\n---\n\n"),
  ].join("\n");
  try {
    await deliverToTask(coordinator.id, text);
  } catch (err) {
    log.error("status update delivery failed", { err });
  }
}

/**
 * A watched task's turn ended. A turn that hands straight over to a queued
 * follow-up is not the end the coordinator asked about, so the watch stays
 * armed until the task is actually idle.
 */
function onTurnEnd(taskId: string): void {
  if (!hasWatch(taskId)) return;
  if (hasTurn(taskId) || listPendingMessages(taskId).length > 0) return;
  const origin = takeWatch(taskId);
  if (!origin) return;
  const report = statusReport(taskId, origin);
  if (!report) return;
  batch.reports.push(report);
  if (!batch.timer) {
    batch.timer = setTimeout(() => void flushStatusUpdates(), BATCH_MS);
    batch.timer.unref?.();
  }
}

/**
 * Subscribe the watcher to the bus. Safe to call on every request. `internal`
 * keeps it out of watcherCount(), which decides whether a human is around to
 * answer a permission card.
 */
export function ensureCoordinatorWatcher(): void {
  if (global.__calandriaCoordinatorWatch) return;
  global.__calandriaCoordinatorWatch = subscribeGlobal((taskId, ev) => {
    if (ev.type !== "turn_end") return;
    try {
      onTurnEnd(taskId);
    } catch (err) {
      log.error("turn-end watch failed", { task: taskId, err });
    }
  }, { internal: true });
}

/** Unsubscribe and drop anything collected. Test seam. */
export function stopCoordinatorWatcher(): void {
  global.__calandriaCoordinatorWatch?.();
  global.__calandriaCoordinatorWatch = undefined;
  if (batch.timer) clearTimeout(batch.timer);
  batch.timer = null;
  batch.reports.length = 0;
}
