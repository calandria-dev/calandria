// The cross-project coordinator: one long-lived chat session that routes a
// request to the project it belongs in, starts and messages tasks there, and
// reports back when they finish.
//
// It is modelled as an ordinary task so the runner, the transcript, the SSE
// stream, /clear and usage accounting all apply unchanged. That task lives in
// one hidden system project (`projects.kind = 'coordinator'`) whose repo_path
// is COORDINATOR_HOME, a plain folder lib/git.ts never cuts a worktree from.
// The three project list functions in lib/store.ts filter on `kind`, so the
// system project appears on no board, and `getProject()` still resolves it for
// the turn path.
//
// This module is identity, settings, access and the watch list: db only, and
// pinned SDK-free (tests/importGraph.test.ts). Launching anything is
// lib/coordinatorDelivery.ts's job.

import fs from "node:fs";
import { nanoid } from "nanoid";
import { COORDINATOR_HOME } from "./config";
import { getDb } from "./db";
import { createTask, nextServicePort, getProject, getSetting, getTask, listProjectsPlain, setSetting, updateTask } from "./store";
import { resolveConnectedAgent } from "./agents/connections";
import type { Project, Task } from "./types";

/** How much the coordinator may launch on its own. */
export type CoordinatorMode = "direct" | "confirm";

export const COORDINATOR_NAME_MAX = 40;

export { STATUS_UPDATE_MARKER } from "./coordinatorShared";

// A new instance draws its coordinator's name from here. Short given names
// that read as a person in a sidebar and collide with no agent or product.
const NAMES = [
  "Wren", "Juno", "Pip", "Mara", "Otis", "Nell", "Arlo", "Iris", "Finch", "Remy",
  "Cleo", "Hugo", "Sage", "Ravi", "Tess", "Milo", "Nova", "Ezra", "Lark", "Odin",
];

export function randomCoordinatorName(): string {
  return NAMES[Math.floor(Math.random() * NAMES.length)];
}

export function getCoordinatorProject(): Project | undefined {
  return getDb().prepare("SELECT * FROM projects WHERE kind = 'coordinator' ORDER BY created_at ASC LIMIT 1").get() as Project | undefined;
}

/** The coordinator's own task, or undefined before the first ensureCoordinator(). */
export function getCoordinatorTask(): Task | undefined {
  const project = getCoordinatorProject();
  if (!project) return undefined;
  const row = getDb().prepare("SELECT id FROM tasks WHERE project_id = ? ORDER BY created_at ASC, rowid ASC LIMIT 1").get(project.id) as { id: string } | undefined;
  return row ? getTask(row.id) : undefined;
}

export function isCoordinatorProject(project: Pick<Project, "kind"> | null | undefined): boolean {
  return project?.kind === "coordinator";
}

/** True for the coordinator's own task. Reads the project row, so a stale task snapshot is fine. */
export function isCoordinatorTask(task: Pick<Task, "project_id"> | null | undefined): boolean {
  return !!task && isCoordinatorProject(getProject(task.project_id));
}

export function coordinatorName(): string {
  return getSetting("coordinator_name") || getCoordinatorProject()?.name || "Coordinator";
}

export function coordinatorMode(): CoordinatorMode {
  return getSetting("coordinator_mode") === "confirm" ? "confirm" : "direct";
}

export function setCoordinatorMode(mode: CoordinatorMode): void {
  setSetting("coordinator_mode", mode === "confirm" ? "confirm" : null);
}

/**
 * Rename the coordinator. The name is stored once as a setting and mirrored
 * onto the system project and its task, since transcripts, notifications and
 * usage rows label themselves from those two.
 */
export function setCoordinatorName(raw: string): string {
  const name = raw.replace(/\s+/g, " ").trim().slice(0, COORDINATOR_NAME_MAX);
  if (!name) throw new Error("The name can't be empty.");
  setSetting("coordinator_name", name);
  const project = getCoordinatorProject();
  if (project) {
    getDb().prepare("UPDATE projects SET name = ?, icon = ? WHERE id = ?").run(name, name.charAt(0).toUpperCase(), project.id);
    const task = getCoordinatorTask();
    if (task) getDb().prepare("UPDATE tasks SET title = ? WHERE id = ?").run(name, task.id);
  }
  return name;
}

/**
 * The coordinator's project and task, created on first use. Idempotent: a
 * second call finds the rows the first one made. The task never gets a
 * worktree, and its permission mode is pinned to `default` so the driver's
 * gate stays live on every call (lib/agents/claude/driver.ts withholds the
 * write tools and waves its own Calandria tools through).
 */
export function ensureCoordinator(): { project: Project; task: Task } {
  const db = getDb();
  return db.transaction(() => {
    let project = getCoordinatorProject();
    if (!project) {
      const name = getSetting("coordinator_name") || randomCoordinatorName();
      setSetting("coordinator_name", name);
      const id = nanoid();
      const agent = resolveConnectedAgent([getSetting("default_agent")]) || "claude";
      db.prepare(
        `INSERT INTO projects (id, name, icon, sub, color, context, repo_path, branch, landing_mode, default_agent, port, position, kind, coordinator_access, created_at)
         VALUES (?, ?, ?, '', '#5B6CFF', '', ?, 'main', 'merge', ?, ?, -1, 'coordinator', 0, ?)`
      ).run(id, name, name.charAt(0).toUpperCase(), COORDINATOR_HOME, agent, nextServicePort(), Date.now());
      project = getProject(id)!;
    }
    let task = getCoordinatorTask();
    if (!task) {
      task = createTask({
        project_id: project.id,
        title: project.name,
        description: "",
        send_context: false,
        permission_mode: "default",
        sandbox_mode: "read-only",
      });
    }
    return { project, task };
  })();
}

/** Create the working directory. Separate from the rows so a db-only caller (a test) can skip it. */
export function ensureCoordinatorHome(): void {
  fs.mkdirSync(COORDINATOR_HOME, { recursive: true });
}

/**
 * Before its first session opens, the coordinator follows the instance's
 * connected agent, so signing in to a different CLI after the row was minted
 * doesn't leave it pointing at one nothing is connected to. A started task's
 * driver lineage is fixed, like any task's.
 */
export function refreshCoordinatorAgent(): void {
  const task = getCoordinatorTask();
  if (!task || task.started || task.running) return;
  const agent = resolveConnectedAgent([task.agent, getSetting("default_agent")]);
  if (agent && agent !== task.agent) updateTask(task.id, { agent });
}

// ---------- access ----------

/** Whether the coordinator may read this project and start work in it. */
export function coordinatorCanAccess(project: Pick<Project, "kind" | "coordinator_access" | "deprecated"> | null | undefined): boolean {
  return !!project && project.kind === "project" && project.coordinator_access !== 0 && !project.deprecated;
}

/** Every project the coordinator may work in, in sidebar order. */
export function coordinatorProjects(): Project[] {
  return listProjectsPlain().filter(coordinatorCanAccess);
}

// ---------- watches ----------

export type WatchOrigin = "started" | "messaged" | "watched";

/** Ask for one report when this task's current or next turn ends. Re-arming replaces the origin. */
export function armWatch(taskId: string, origin: WatchOrigin): void {
  getDb()
    .prepare("INSERT INTO coordinator_watches (task_id, origin, created_at) VALUES (?, ?, ?) ON CONFLICT(task_id) DO UPDATE SET origin = excluded.origin")
    .run(taskId, origin, Date.now());
}

export function hasWatch(taskId: string): boolean {
  return !!getDb().prepare("SELECT 1 FROM coordinator_watches WHERE task_id = ?").get(taskId);
}

/** Consume a watch. Returns its origin, or null when the task was not being watched. */
export function takeWatch(taskId: string): WatchOrigin | null {
  const row = getDb().prepare("DELETE FROM coordinator_watches WHERE task_id = ? RETURNING origin").get(taskId) as { origin: WatchOrigin } | undefined;
  return row?.origin ?? null;
}

export function listWatchedTaskIds(): string[] {
  return (getDb().prepare("SELECT task_id FROM coordinator_watches ORDER BY created_at ASC").all() as { task_id: string }[]).map((r) => r.task_id);
}
