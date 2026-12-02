// Agent-tool policy for the coordinator's four own verbs: start_task,
// message_task, watch_task and read_task. Only the coordinator's session is
// handed these (the Claude driver and the stdio bridge both gate on
// isCoordinatorTask), and every function re-checks the caller, since the
// bridge's routes are reachable by any session that knows the path.
//
// The same trust split lib/agentTools.ts uses applies: the caller is the
// server's word, every target is the model's. Nothing here launches a turn.
// A call that should start or message a task returns that intent (`launch`,
// `deliver`) and the caller acts on it: the Claude driver through TurnHooks,
// the bridge routes through lib/coordinatorDelivery.ts. That keeps this module
// SDK-free and pinned (tests/importGraph.test.ts).

import {
  armWatch,
  coordinatorCanAccess,
  coordinatorMode,
  isCoordinatorTask,
} from "./coordinator";
import { createSuggestedTask, resolveTargetProject } from "./agentTools";
import { hasTurn } from "./abort";
import { publishGlobal } from "./events";
import { getMessage, getProject, getTask, listMessages, updateTask } from "./store";
import type { Priority, Project, Task } from "./types";

export interface CoordinatorToolResult {
  text: string;
  isError?: boolean;
  /** Start this never-started task's first turn. */
  launch?: string;
  /** Hand this text to a task as a follow-up message. */
  deliver?: { taskId: string; text: string };
  /**
   * The task this call created or started. The transcript settles a card onto
   * the call's row from it: the task's live state with a link to it, and in
   * confirm mode the Start button that is the user's consent.
   */
  suggested?: { title: string; projectId: string; taskId: string };
}

const refuse = (text: string): CoordinatorToolResult => ({ text, isError: true });

const NOT_COORDINATOR = "This tool belongs to the coordinator chat and is not available in a task session.";

/** A task the model named, in a project the coordinator may use. */
function resolveCoordinatorTarget(caller: Task, ref: string, nothingHappened: string): { task: Task; project: Project } | { error: string } {
  const id = ref?.trim();
  const task = id ? getTask(id) : undefined;
  if (!task) return { error: `No task has the id "${ref}". Call list_tasks for the ids. ${nothingHappened}` };
  if (task.id === caller.id) return { error: `That is this chat itself. ${nothingHappened}` };
  const project = getProject(task.project_id);
  if (!project || !coordinatorCanAccess(project)) {
    return { error: `"${task.title}" is in a project that is not available to the coordinator. ${nothingHappened}` };
  }
  return { task, project };
}

export interface StartTaskInput {
  /** An existing never-started task to start. When set, the creation fields are ignored. */
  task?: string;
  project?: string;
  title?: string;
  description?: string;
  priority?: Priority;
  environment?: string;
  provider?: string;
  model?: string;
  reasoning?: "off" | "think" | "think_hard" | "ultrathink" | null;
}

/**
 * `start_task`: put a task to work in a project. Either starts an existing
 * never-started task, or creates one from `project` + `title` + `description`.
 *
 * Creation goes through createSuggestedTask so the environment, provider,
 * model and reasoning checks are the ones suggest_task makes. In `direct` mode
 * the fresh row is accepted in the same synchronous block and returned for
 * launch. In `confirm` mode it stays a suggestion and the transcript card's
 * Start button is the user's consent. Both arm a watch, so the coordinator
 * hears how the first turn ended either way.
 */
export function startTaskForCoordinator(caller: Task, input: StartTaskInput): CoordinatorToolResult {
  if (!isCoordinatorTask(caller)) return refuse(NOT_COORDINATOR);
  const mode = coordinatorMode();

  if (input.task?.trim()) {
    const target = resolveCoordinatorTarget(caller, input.task, "Nothing was started.");
    if ("error" in target) return refuse(target.error);
    const { task, project } = target;
    if (task.started || task.running || hasTurn(task.id)) {
      return refuse(`"${task.title}" has already been started. Use message_task to send it a follow-up. Nothing was started.`);
    }
    if (task.status === "done" || task.status === "cancelled") {
      return refuse(`"${task.title}" is ${task.status}. Nothing was started.`);
    }
    armWatch(task.id, "started");
    const card = { title: task.title, projectId: project.id, taskId: task.id };
    if (mode === "confirm") {
      // The card's Start only acts on a row still in the tray, so an accepted
      // backlog task is pointed at the board instead.
      return {
        text:
          `Confirm mode is on, so "${task.title}" in "${project.name}" was not started. ` +
          (task.suggested
            ? `A card with a Start button for it is now in this chat. `
            : `Ask the user to start it from that project's board. `) +
          `You will get a status update when its first turn ends.`,
        suggested: card,
      };
    }
    if (task.suggested) {
      updateTask(task.id, { suggested: 0 });
      publishGlobal(task.id, { type: "task_edited" });
    }
    return {
      text: `Starting "${task.title}" in "${project.name}" (task ${task.id}). You will get a status update when its turn ends.`,
      launch: task.id,
      suggested: card,
    };
  }

  const title = input.title?.trim();
  const description = input.description?.trim();
  if (!title || !description) {
    return refuse("start_task needs `project`, `title` and `description` for a new task, or `task` for an existing one. Nothing was started.");
  }
  // The caller's own project row goes in as `current`: for the coordinator
  // project, resolveTargetProject requires a name and applies the access switch.
  const target = resolveTargetProject(getProject(caller.project_id) ?? null, input.project, "Nothing was started.");
  if ("error" in target) return refuse(target.error);
  const { project } = target;
  if (!project.repo_path.trim()) {
    return refuse(`"${project.name}" has no working directory set, so nothing can run in it. Nothing was started.`);
  }

  const { task: created, text } = createSuggestedTask(project, {
    title,
    description,
    priority: input.priority,
    origin_task_id: caller.id,
    environment: input.environment,
    provider: input.provider,
    model: input.model,
    reasoning: input.reasoning,
  });
  if (!created) return refuse(text);
  armWatch(created.id, "started");

  if (mode === "confirm") {
    return {
      text:
        `Filed "${title}" in "${project.name}" (task ${created.id}) for the user to start: confirm mode is on, ` +
        `so a card with a Start button is now in this chat. You will get a status update when its first turn ends.`,
      suggested: { title, projectId: project.id, taskId: created.id },
    };
  }
  updateTask(created.id, { suggested: 0 });
  publishGlobal(created.id, { type: "task_edited" });
  return {
    text: `Started "${title}" in "${project.name}" (task ${created.id}). You will get a status update when its turn ends.`,
    launch: created.id,
    suggested: { title, projectId: project.id, taskId: created.id },
  };
}

/**
 * `message_task`: send a follow-up to a task that has a session. The text is
 * delivered as an ordinary user message (queued behind a running turn), and a
 * watch is armed for the turn that answers it.
 */
export function messageTaskForCoordinator(caller: Task, taskRef: string, message: string): CoordinatorToolResult {
  if (!isCoordinatorTask(caller)) return refuse(NOT_COORDINATOR);
  const body = message?.trim();
  if (!body) return refuse("`message` is empty. Nothing was sent.");
  const target = resolveCoordinatorTarget(caller, taskRef, "Nothing was sent.");
  if ("error" in target) return refuse(target.error);
  const { task, project } = target;
  if (!task.started && !task.running) {
    return refuse(`"${task.title}" has not been started, so there is no session to message. Use start_task with \`task\` set to its id. Nothing was sent.`);
  }
  if (task.status === "done" || task.status === "cancelled") {
    return refuse(`"${task.title}" is ${task.status}. Start a new task for further work. Nothing was sent.`);
  }
  armWatch(task.id, "messaged");
  const busy = task.running === 1 || hasTurn(task.id);
  return {
    text:
      `Sent to "${task.title}" in "${project.name}"` +
      (busy ? " (a turn is running, so it is queued behind it)" : "") +
      `. You will get a status update when the turn that answers it ends.`,
    deliver: { taskId: task.id, text: body },
  };
}

/**
 * `watch_task`: ask for one status update when a task's current or next turn
 * ends, for work the coordinator did not start itself.
 */
export function watchTaskForCoordinator(caller: Task, taskRef: string): CoordinatorToolResult {
  if (!isCoordinatorTask(caller)) return refuse(NOT_COORDINATOR);
  const target = resolveCoordinatorTarget(caller, taskRef, "Nothing is being watched.");
  if ("error" in target) return refuse(target.error);
  const { task, project } = target;
  if (task.status === "done" || task.status === "cancelled") {
    return refuse(`"${task.title}" is ${task.status}, so no further turn will end. Use read_task for how it finished. Nothing is being watched.`);
  }
  armWatch(task.id, "watched");
  const running = task.running === 1 || hasTurn(task.id);
  return {
    text:
      `Watching "${task.title}" in "${project.name}". You will get one status update when ` +
      (running ? "its running turn ends." : "its next turn ends (no turn is running right now).") +
      ` Call watch_task again afterward to keep following it.`,
  };
}

const READ_DEFAULT = 6;
const READ_MAX = 20;
const READ_CHARS = 4000;

/** Cut long transcript text in the middle, keeping the opening and the conclusion. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.4);
  const tail = max - head;
  return `${text.slice(0, head)}\n[... ${text.length - max} characters omitted ...]\n${text.slice(-tail)}`;
}

/** How a task stands right now, in the words a status update and read_task share. */
export function taskStanding(task: Task): string {
  if (task.running === 1 || hasTurn(task.id)) return "a turn is running";
  if (task.status === "done") return "done";
  if (task.status === "cancelled") return "cancelled";
  if (!task.started) return task.suggested ? "suggested, not started" : "not started";
  const outcome = task.latest_turn_outcome;
  if (outcome === "failed") return "last turn failed";
  if (outcome === "stopped") return "last turn was stopped by the user";
  if (outcome === "interrupted") return "last turn was interrupted";
  return task.awaiting_input ? "turn ended, waiting on the user or a follow-up" : "turn ended";
}

/** The last thing the agent said in a task: the settled turn's terminal message, else its newest assistant row. */
export function lastAssistantText(task: Task): string {
  const terminal = task.latest_turn_terminal_message_id ? getMessage(task.latest_turn_terminal_message_id) : undefined;
  if (terminal?.role === "assistant" && terminal.content.trim()) return terminal.content;
  const rows = listMessages(task.id);
  for (let i = rows.length - 1; i >= 0; i--) {
    if (rows[i].role === "assistant" && rows[i].content.trim()) return rows[i].content;
  }
  return "";
}

/**
 * `read_task`: where a task stands and the tail of its conversation. get_task
 * answers what a task is; this answers what happened in it.
 */
export function readTaskForCoordinator(caller: Task, taskRef: string, messages?: number): CoordinatorToolResult {
  if (!isCoordinatorTask(caller)) return refuse(NOT_COORDINATOR);
  const target = resolveCoordinatorTarget(caller, taskRef, "Nothing was read.");
  if ("error" in target) return refuse(target.error);
  const { task, project } = target;
  const n = Math.min(Math.max(Math.floor(messages ?? READ_DEFAULT), 1), READ_MAX);
  const rows = listMessages(task.id)
    .filter((m) => (m.role === "user" || m.role === "assistant") && m.content.trim())
    .slice(-n);
  const lines = [
    `Task "${task.title}" (${task.id}) in "${project.name}": ${taskStanding(task)}.`,
    task.pr_url ? `Pull request: ${task.pr_url}` : "",
    task.work_branch ? `Branch: ${task.work_branch}` : "",
    rows.length ? `\nLast ${rows.length} message(s), oldest first:` : "\nNo messages yet.",
    ...rows.map((m) => `\n[${m.role === "user" ? "user" : "agent"}]\n${clip(m.content, READ_CHARS)}`),
  ];
  return { text: lines.filter(Boolean).join("\n") };
}
