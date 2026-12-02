// The coordinator's four agent-tool verbs and the access rules behind them.
import { describe, it, expect, beforeEach } from "vitest";
import { createProject, createTask, updateProject, updateTask, getTask, addMessage, deleteTask, listTasks } from "@/lib/store";
import {
  COORDINATOR_NAME_MAX,
  coordinatorName,
  ensureCoordinator,
  getCoordinatorProject,
  hasWatch,
  setCoordinatorMode,
  setCoordinatorName,
  takeWatch,
} from "@/lib/coordinator";
import {
  messageTaskForCoordinator,
  readTaskForCoordinator,
  startTaskForCoordinator,
  watchTaskForCoordinator,
} from "@/lib/coordinatorTools";
import { listProjectsForAgent } from "@/lib/agentTools";

let seq = 0;
function mkProject(extra: { name?: string } = {}) {
  seq++;
  return createProject({ name: extra.name ?? `CT-Proj-${seq}`, repo_path: `/tmp/ct-proj-${seq}` });
}
function mkTask(projectId: string, patch: Record<string, unknown> = {}) {
  const t = createTask({ project_id: projectId, title: `ct task ${++seq}`, description: "body" });
  if (Object.keys(patch).length) updateTask(t.id, patch as never);
  return getTask(t.id)!;
}

beforeEach(() => {
  setCoordinatorMode("direct");
});

describe("access: the caller must be the coordinator's own task", () => {
  it("refuses all four verbs for an ordinary task without side effects", () => {
    const p = mkProject();
    const caller = mkTask(p.id, { started: 1, status: "in_progress" });
    const other = mkTask(p.id, { started: 1, status: "in_progress" });
    const idle = mkTask(p.id);
    const before = listTasks(p.id).length;

    const results = [
      startTaskForCoordinator(caller, { project: p.id, title: "t", description: "d" }),
      startTaskForCoordinator(caller, { task: idle.id }),
      messageTaskForCoordinator(caller, other.id, "hello"),
      watchTaskForCoordinator(caller, other.id),
      readTaskForCoordinator(caller, other.id),
    ];
    for (const r of results) {
      expect(r.isError).toBe(true);
      expect(r.launch).toBeUndefined();
      expect(r.deliver).toBeUndefined();
      expect(r.suggested).toBeUndefined();
    }
    expect(listTasks(p.id).length).toBe(before);
    expect(hasWatch(other.id)).toBe(false);
    expect(hasWatch(idle.id)).toBe(false);
    expect(getTask(idle.id)?.suggested).toBe(0);
  });
});

describe("start_task: new task", () => {
  it("direct mode creates an accepted row, returns launch and card, arms a watch", () => {
    const { task: coord } = ensureCoordinator();
    const p = mkProject();
    const r = startTaskForCoordinator(coord, { project: p.name, title: "Build it", description: "Do the thing" });
    expect(r.isError).toBeFalsy();
    expect(r.launch).toBeTruthy();
    const row = getTask(r.launch!)!;
    expect(row.project_id).toBe(p.id);
    expect(row.suggested).toBe(0);
    expect(r.suggested).toEqual({ title: "Build it", projectId: p.id, taskId: row.id });
    expect(hasWatch(row.id)).toBe(true);
    expect(takeWatch(row.id)).toBe("started");
  });

  it("confirm mode leaves the row suggested, returns no launch, arms a watch", () => {
    const { task: coord } = ensureCoordinator();
    setCoordinatorMode("confirm");
    const p = mkProject();
    const r = startTaskForCoordinator(coord, { project: p.id, title: "Confirm me", description: "Do the thing" });
    expect(r.isError).toBeFalsy();
    expect(r.launch).toBeUndefined();
    expect(r.suggested?.projectId).toBe(p.id);
    const row = getTask(r.suggested!.taskId)!;
    expect(row.suggested).toBe(1);
    expect(hasWatch(row.id)).toBe(true);
  });

  it("refuses a missing title or description and creates nothing", () => {
    const { task: coord } = ensureCoordinator();
    const p = mkProject();
    for (const input of [
      { project: p.id, description: "d" },
      { project: p.id, title: "t" },
      { project: p.id, title: "  ", description: "  " },
    ]) {
      const r = startTaskForCoordinator(coord, input);
      expect(r.isError).toBe(true);
      expect(r.text).toContain("Nothing was started");
    }
    expect(listTasks(p.id)).toHaveLength(0);
  });

  it("refuses a missing project", () => {
    const { task: coord } = ensureCoordinator();
    const r = startTaskForCoordinator(coord, { title: "t", description: "d" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("`project` is required");
  });

  it("refuses an unknown project and lists the available names", () => {
    const { task: coord } = ensureCoordinator();
    const p = mkProject({ name: "CT-Listed-Name" });
    const r = startTaskForCoordinator(coord, { project: "nope-nothing", title: "t", description: "d" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain('"CT-Listed-Name"');
    expect(listTasks(p.id)).toHaveLength(0);
  });

  it("refuses a project with no working directory", () => {
    const { task: coord } = ensureCoordinator();
    const p = createProject({ name: "CT-No-Repo" });
    const r = startTaskForCoordinator(coord, { project: p.id, title: "t", description: "d" });
    expect(r.isError).toBe(true);
    expect(listTasks(p.id)).toHaveLength(0);
  });
});

describe("coordinator_access and deprecation", () => {
  it("hides a switched-off project from the coordinator only", () => {
    const { project: coordProject, task: coord } = ensureCoordinator();
    const off = mkProject();
    const ordinary = mkProject();
    updateProject(off.id, { coordinator_access: 0 });

    const r = startTaskForCoordinator(coord, { project: off.id, title: "t", description: "d" });
    expect(r.isError).toBe(true);
    expect(listTasks(off.id)).toHaveLength(0);

    expect(listProjectsForAgent(coordProject.id).some((x) => x.id === off.id)).toBe(false);
    expect(listProjectsForAgent(coordProject.id).some((x) => x.id === ordinary.id)).toBe(true);
    expect(listProjectsForAgent(ordinary.id).some((x) => x.id === off.id)).toBe(true);
  });

  it("refuses a deprecated project", () => {
    const { task: coord } = ensureCoordinator();
    const p = mkProject();
    updateProject(p.id, { deprecated: 1 } as never);
    const r = startTaskForCoordinator(coord, { project: p.id, title: "t", description: "d" });
    expect(r.isError).toBe(true);
    expect(listTasks(p.id)).toHaveLength(0);
  });
});

describe("start_task: existing task", () => {
  it("direct mode returns launch for an unstarted task", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id);
    const r = startTaskForCoordinator(coord, { task: t.id });
    expect(r.launch).toBe(t.id);
    expect(hasWatch(t.id)).toBe(true);
  });

  it("refuses a started task and names message_task", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "in_progress" });
    const r = startTaskForCoordinator(coord, { task: t.id });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("message_task");
    expect(hasWatch(t.id)).toBe(false);
  });

  it("refuses a done task", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { status: "done" });
    const r = startTaskForCoordinator(coord, { task: t.id });
    expect(r.isError).toBe(true);
    expect(r.launch).toBeUndefined();
  });

  it("accepts a tray suggestion in direct mode", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { suggested: 1 });
    const r = startTaskForCoordinator(coord, { task: t.id });
    expect(r.launch).toBe(t.id);
    expect(getTask(t.id)?.suggested).toBe(0);
  });

  it("confirm mode keeps a tray suggestion suggested", () => {
    const { task: coord } = ensureCoordinator();
    setCoordinatorMode("confirm");
    const t = mkTask(mkProject().id, { suggested: 1 });
    const r = startTaskForCoordinator(coord, { task: t.id });
    expect(r.launch).toBeUndefined();
    expect(r.suggested?.taskId).toBe(t.id);
    expect(getTask(t.id)?.suggested).toBe(1);
  });
});

describe("message_task", () => {
  it("refuses unstarted, done, empty, own-id and inaccessible-project targets", () => {
    const { task: coord } = ensureCoordinator();
    const p = mkProject();
    const unstarted = mkTask(p.id);
    const done = mkTask(p.id, { started: 1, status: "done" });
    const live = mkTask(p.id, { started: 1, status: "in_progress" });
    const off = mkProject();
    const inOff = mkTask(off.id, { started: 1, status: "in_progress" });
    updateProject(off.id, { coordinator_access: 0 });

    expect(messageTaskForCoordinator(coord, unstarted.id, "hi").isError).toBe(true);
    expect(messageTaskForCoordinator(coord, done.id, "hi").isError).toBe(true);
    expect(messageTaskForCoordinator(coord, live.id, "   ").isError).toBe(true);
    expect(messageTaskForCoordinator(coord, coord.id, "hi").isError).toBe(true);
    expect(messageTaskForCoordinator(coord, inOff.id, "hi").isError).toBe(true);
    for (const t of [unstarted, done, live, inOff]) expect(hasWatch(t.id)).toBe(false);
  });

  it("returns the trimmed text for delivery and arms a messaged watch", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "in_progress" });
    const r = messageTaskForCoordinator(coord, t.id, "  please continue \n");
    expect(r.isError).toBeFalsy();
    expect(r.deliver).toEqual({ taskId: t.id, text: "please continue" });
    expect(takeWatch(t.id)).toBe("messaged");
  });
});

describe("watch_task", () => {
  it("arms a watched origin on an in-progress task", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "in_progress" });
    expect(watchTaskForCoordinator(coord, t.id).isError).toBeFalsy();
    expect(takeWatch(t.id)).toBe("watched");
  });

  it("refuses a done task", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "done" });
    expect(watchTaskForCoordinator(coord, t.id).isError).toBe(true);
    expect(hasWatch(t.id)).toBe(false);
  });

  it("replaces the origin when re-armed", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id);
    startTaskForCoordinator(coord, { task: t.id });
    watchTaskForCoordinator(coord, t.id);
    expect(takeWatch(t.id)).toBe("watched");
  });
});

describe("read_task", () => {
  it("returns the standing and the last N messages oldest first", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "in_progress" });
    for (let i = 1; i <= 8; i++) addMessage(t.id, t.generation, i % 2 ? "user" : "assistant", `msg-${i}`);
    const r = readTaskForCoordinator(coord, t.id, 3);
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain(`"${t.title}"`);
    expect(r.text).toContain("turn ended");
    expect(r.text).toContain("Last 3 message(s)");
    expect(r.text).not.toContain("msg-5");
    const i6 = r.text.indexOf("msg-6");
    const i7 = r.text.indexOf("msg-7");
    const i8 = r.text.indexOf("msg-8");
    expect(i6).toBeGreaterThan(-1);
    expect(i6).toBeLessThan(i7);
    expect(i7).toBeLessThan(i8);
  });

  it("clamps the message count to 1..20", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "in_progress" });
    for (let i = 1; i <= 30; i++) addMessage(t.id, t.generation, "user", `row-${i}`);
    expect(readTaskForCoordinator(coord, t.id, 0).text).toContain("Last 1 message(s)");
    expect(readTaskForCoordinator(coord, t.id, -5).text).toContain("Last 1 message(s)");
    expect(readTaskForCoordinator(coord, t.id, 500).text).toContain("Last 20 message(s)");
  });

  it("clips a very long message and includes the PR URL", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "in_progress", pr_url: "https://github.com/o/r/pull/7" });
    addMessage(t.id, t.generation, "assistant", "x".repeat(10000));
    const r = readTaskForCoordinator(coord, t.id);
    expect(r.text).toContain("characters omitted");
    expect(r.text).toContain("https://github.com/o/r/pull/7");
  });
});

describe("watch lifecycle", () => {
  it("takeWatch returns the origin once, then null", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "in_progress" });
    watchTaskForCoordinator(coord, t.id);
    expect(takeWatch(t.id)).toBe("watched");
    expect(takeWatch(t.id)).toBeNull();
  });

  it("deleting the task removes its watch", () => {
    const { task: coord } = ensureCoordinator();
    const t = mkTask(mkProject().id, { started: 1, status: "in_progress" });
    watchTaskForCoordinator(coord, t.id);
    expect(hasWatch(t.id)).toBe(true);
    deleteTask(t.id);
    expect(hasWatch(t.id)).toBe(false);
  });
});

describe("setCoordinatorName", () => {
  it("trims, collapses whitespace and truncates", () => {
    ensureCoordinator();
    expect(setCoordinatorName("  Big   Bird \n Two ")).toBe("Big Bird Two");
    const long = setCoordinatorName("a".repeat(COORDINATOR_NAME_MAX + 20));
    expect(long).toHaveLength(COORDINATOR_NAME_MAX);
  });

  it("throws on a blank name", () => {
    ensureCoordinator();
    expect(() => setCoordinatorName("   \n ")).toThrow();
  });

  it("mirrors the name onto the project row and the task title", () => {
    const { task } = ensureCoordinator();
    setCoordinatorName("Quill");
    expect(coordinatorName()).toBe("Quill");
    expect(getCoordinatorProject()?.name).toBe("Quill");
    expect(getCoordinatorProject()?.icon).toBe("Q");
    expect(getTask(task.id)?.title).toBe("Quill");
  });
});
