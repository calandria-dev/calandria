// The coordinator chat's system-prompt context, and that ordinary tasks are untouched.
import { describe, it, expect, beforeEach } from "vitest";
import { createProject, createTask, updateProject } from "@/lib/store";
import { STATUS_UPDATE_MARKER, coordinatorName, ensureCoordinator, setCoordinatorMode } from "@/lib/coordinator";
import { buildProjectContext } from "@/lib/agents/shared";

beforeEach(() => {
  setCoordinatorMode("direct");
});

describe("coordinator context", () => {
  it("names the coordinator, lists accessible projects and omits switched-off ones", () => {
    const on = createProject({ name: "Prompt-On-Project", repo_path: "/tmp/prompt-on" });
    const off = createProject({ name: "Prompt-Off-Project", repo_path: "/tmp/prompt-off" });
    updateProject(off.id, { coordinator_access: 0 });
    const { project, task } = ensureCoordinator();
    const ctx = buildProjectContext(project, task);

    expect(ctx).toContain(coordinatorName());
    expect(ctx).toContain(`"Prompt-On-Project" (id ${on.id})`);
    expect(ctx).not.toContain("Prompt-Off-Project");
    expect(ctx).not.toContain(off.id);
    expect(ctx).toContain(STATUS_UPDATE_MARKER);
    expect(ctx).not.toContain("Base branch:");
    expect(ctx).not.toContain("expose_service");
  });

  it("switches its confirm-mode paragraph with the mode", () => {
    const { project, task } = ensureCoordinator();
    const direct = buildProjectContext(project, task);
    setCoordinatorMode("confirm");
    const confirm = buildProjectContext(project, task);

    expect(direct).not.toContain("Confirm mode is ON");
    expect(direct).toContain("You start tasks directly");
    expect(confirm).toContain("Confirm mode is ON");
    expect(confirm).not.toContain("You start tasks directly");
  });

  it("leaves an ordinary task's context starting with the project preamble", () => {
    const p = createProject({ name: "Prompt-Ordinary", repo_path: "/tmp/prompt-ordinary" });
    const t = createTask({ project_id: p.id, title: "t", description: "d" });
    const ctx = buildProjectContext(p, t);
    expect(ctx.startsWith("You are working inside the project")).toBe(true);
  });
});
