// The turn-end watcher that reports a watched task back into the coordinator's chat.
// The runner is mocked, so no real turn starts.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const runner = vi.hoisted(() => ({
  startResumeTurn: vi.fn(),
  sendToLingeringTurn: vi.fn(),
  startTurn: vi.fn(),
  publishTurnError: vi.fn(),
}));
vi.mock("@/lib/runner", () => runner);

import { createProject, createTask, updateTask, getTask, addMessage, addPendingMessage, listPendingMessages } from "@/lib/store";
import { armWatch, ensureCoordinator, hasWatch, STATUS_UPDATE_MARKER } from "@/lib/coordinator";
import { statusUpdateBody } from "@/lib/coordinatorShared";
import { ensureCoordinatorWatcher, flushStatusUpdates, statusReport, stopCoordinatorWatcher } from "@/lib/coordinatorDelivery";
import { publish } from "@/lib/events";
import { claimTurn, unregisterTurn } from "@/lib/abort";

let seq = 0;
function seed(title: string, projectName = `CD-Proj-${++seq}`) {
  const p = createProject({ name: projectName, repo_path: `/tmp/cd-proj-${seq}` });
  const t = createTask({ project_id: p.id, title, description: "d" });
  updateTask(t.id, { started: 1, status: "in_progress" });
  return { project: p, task: getTask(t.id)! };
}

// The mocked runner never ends a turn, so the slot deliverToTask claimed is released here.
function releaseClaimedTurns() {
  for (const call of runner.startResumeTurn.mock.calls) unregisterTurn(call[0].id, call[3]);
}

beforeEach(() => {
  runner.startResumeTurn.mockReset();
  runner.sendToLingeringTurn.mockReset();
  runner.sendToLingeringTurn.mockReturnValue(false);
  runner.startResumeTurn.mockResolvedValue(undefined);
});

afterEach(() => {
  releaseClaimedTurns();
  stopCoordinatorWatcher();
});

describe("statusReport", () => {
  it("names the task, id, project, origin, standing and last assistant message", () => {
    const { project, task } = seed("Report Title", "CD-Report-Project");
    addMessage(task.id, task.generation, "assistant", "all finished here");
    const text = statusReport(task.id, "started")!;
    expect(text).toContain("Report Title");
    expect(text).toContain(task.id);
    expect(text).toContain(project.name);
    expect(text).toContain("you started it");
    expect(text).toContain("turn ended");
    expect(text).toContain("all finished here");
    expect(statusReport(task.id, "messaged")).toContain("you messaged it");
    expect(statusReport(task.id, "watched")).toContain("you were watching it");
  });

  it("returns null for a missing task", () => {
    expect(statusReport("no-such-task", "started")).toBeNull();
  });
});

describe("turn-end watcher", () => {
  it("starts a coordinator turn with the update when the coordinator is idle", async () => {
    const { task: coord } = ensureCoordinator();
    ensureCoordinatorWatcher();
    const { task } = seed("Idle Delivery Title");
    armWatch(task.id, "started");

    publish(task.id, { type: "turn_end" } as never);
    expect(hasWatch(task.id)).toBe(false);
    await flushStatusUpdates();

    expect(runner.startResumeTurn).toHaveBeenCalledTimes(1);
    const [calledTask, , text] = runner.startResumeTurn.mock.calls[0];
    expect(calledTask.id).toBe(coord.id);
    expect(text.startsWith(STATUS_UPDATE_MARKER)).toBe(true);
    expect(text).toContain("Idle Delivery Title");
  });

  it("queues a pending message when the coordinator's turn slot is held", async () => {
    const { task: coord } = ensureCoordinator();
    ensureCoordinatorWatcher();
    const { task } = seed("Busy Delivery Title");
    armWatch(task.id, "messaged");
    const before = listPendingMessages(coord.id).length;
    const ctl = claimTurn(coord.id);
    expect(ctl).not.toBeNull();
    try {
      publish(task.id, { type: "turn_end" } as never);
      await flushStatusUpdates();
    } finally {
      unregisterTurn(coord.id, ctl!);
    }
    expect(runner.startResumeTurn).not.toHaveBeenCalled();
    const pending = listPendingMessages(coord.id);
    expect(pending.length).toBe(before + 1);
    const last = pending[pending.length - 1];
    expect(last.content.startsWith(STATUS_UPDATE_MARKER)).toBe(true);
    expect(last.content).toContain("Busy Delivery Title");
  });

  it("combines two watched tasks that end before the flush into one delivery", async () => {
    ensureCoordinator();
    ensureCoordinatorWatcher();
    const a = seed("Batch Alpha Title").task;
    const b = seed("Batch Beta Title").task;
    armWatch(a.id, "started");
    armWatch(b.id, "watched");

    publish(a.id, { type: "turn_end" } as never);
    publish(b.id, { type: "turn_end" } as never);
    await flushStatusUpdates();

    expect(runner.startResumeTurn).toHaveBeenCalledTimes(1);
    const text = runner.startResumeTurn.mock.calls[0][2] as string;
    expect(text).toContain("Batch Alpha Title");
    expect(text).toContain("Batch Beta Title");
  });

  it("delivers nothing for a turn_end on an unwatched task", async () => {
    ensureCoordinator();
    ensureCoordinatorWatcher();
    const { task } = seed("Unwatched Title");
    publish(task.id, { type: "turn_end" } as never);
    await flushStatusUpdates();
    expect(runner.startResumeTurn).not.toHaveBeenCalled();
  });

  it("keeps the watch armed while the task has a queued follow-up", async () => {
    const { task: coord } = ensureCoordinator();
    ensureCoordinatorWatcher();
    const { task } = seed("Queued Followup Title");
    armWatch(task.id, "started");
    addPendingMessage(task.id, task.generation, "next thing");
    const before = listPendingMessages(coord.id).length;

    publish(task.id, { type: "turn_end" } as never);
    await flushStatusUpdates();

    expect(hasWatch(task.id)).toBe(true);
    expect(runner.startResumeTurn).not.toHaveBeenCalled();
    expect(listPendingMessages(coord.id).length).toBe(before);
  });
});

describe("statusUpdateBody", () => {
  it("strips the marker line from a status update and ignores ordinary text", () => {
    expect(statusUpdateBody(`${STATUS_UPDATE_MARKER}\nBody line\nmore`)).toBe("Body line\nmore");
    expect(statusUpdateBody("hello there")).toBeNull();
    expect(statusUpdateBody(`  ${STATUS_UPDATE_MARKER}\nx`)).toBeNull();
  });
});
