// The coordinator's system project and its chat task appear on no board,
// palette, needs-you list, work-center snapshot or instance count, and can
// neither receive nor lose a task through a move.
import { describe, it, expect } from "vitest";
import {
  createProject, createTask, updateTask, getTask, getProject, listProjects, listProjectsPlain,
  listAllTasksLite, taskAwaitingInput, listNeedsYou, getInstanceUsage, listWorkCenterTaskRows,
} from "@/lib/store";
import { ensureCoordinator } from "@/lib/coordinator";
import { moveTasksToProject } from "@/lib/taskMove";

describe("hidden coordinator project", () => {
  it("stays out of every listing and count while remaining resolvable", async () => {
    const project = createProject({ name: "Ordinary" });
    const ordinary = createTask({ project_id: project.id, title: "ordinary" });
    updateTask(ordinary.id, { status: "in_progress", awaiting_input: 1, started: 1 });

    const before = getInstanceUsage();
    const { project: coord, task: coordTask } = ensureCoordinator();
    const again = ensureCoordinator();
    expect(again.project.id).toBe(coord.id);
    expect(again.task.id).toBe(coordTask.id);

    updateTask(coordTask.id, { status: "in_progress", awaiting_input: 1, started: 1 });

    expect(listProjects().some((p) => p.id === coord.id)).toBe(false);
    expect(listProjectsPlain().some((p) => p.id === coord.id)).toBe(false);
    expect(getProject(coord.id)?.id).toBe(coord.id);
    expect(listAllTasksLite().some((t) => t.id === coordTask.id)).toBe(false);
    expect(taskAwaitingInput(coordTask.id)).toBe(false);
    expect(taskAwaitingInput(ordinary.id)).toBe(true);
    expect(listNeedsYou().some((r) => r.id === coordTask.id)).toBe(false);
    expect(listWorkCenterTaskRows().some((r) => r.id === coordTask.id)).toBe(false);

    const after = getInstanceUsage();
    expect(after.projects).toBe(before.projects);
    expect(after.tasks).toBe(before.tasks);
    expect(after.running_tasks).toBe(before.running_tasks);
    expect(after.awaiting_tasks).toBe(before.awaiting_tasks);

    const into = await moveTasksToProject([ordinary.id], coord.id);
    expect(into?.moved ?? []).toEqual([]);
    expect(getTask(ordinary.id)?.project_id).toBe(project.id);

    const out = await moveTasksToProject([coordTask.id], project.id);
    expect(out?.moved).toEqual([]);
    expect(out?.skipped.map((s) => s.id)).toContain(coordTask.id);
    expect(getTask(coordTask.id)?.project_id).toBe(coord.id);
  });
});
