import { getTask } from "@/lib/store";
import { awaitingCountExactFor, awaitingCountFor } from "@/lib/workCenter/compat";
import { turnIdleSince } from "@/lib/turnActivity";
import { subscribeGlobal, type BusEvent, type GlobalTaskWireEvent, type GlobalWireEvent } from "@/lib/events";
import { ensureNotifier } from "@/lib/notifications/dispatcher";
import { ensureCoordinatorWatcher } from "@/lib/coordinatorDelivery";
import { ensureWorkCenterBridge, workCenterTransport } from "@/lib/workCenter/bridge";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Which raw bus events mark a coarse lifecycle boundary. Everything else
// (assistant text, tool calls, usage, …) is per-transcript detail that only
// the task's own /messages stream cares about.
//
// `user` fires the moment a turn launches (running=1 is already persisted);
// `session` re-fires turn_started once the agent session actually opens,
// because that's when status flips to in_progress. Both map to the same
// coarse event. The payload is a snapshot, so replays are idempotent.
// `task_updated` is a mutation route (status PATCH, /clear) settling the row
// with no turn involved; same snapshot payload, same idempotence.
function coarse(ev: BusEvent): GlobalTaskWireEvent["event"] | null {
  switch (ev.type) {
    case "user":
    case "session":
      return "turn_started";
    // Both kinds of "your turn" park the task the same way: a question card
    // and a tool-permission prompt each set awaiting_input and each clear it.
    case "ask":
    case "permission":
      return "awaiting_input";
    case "ask_answered":
    case "ask_dismissed":
    case "permission_decided":
      return "ask_answered";
    case "suggested":
      return "suggested";
    // The linger boundary, both directions: entering "working in background"
    // and waking from it. One coarse name: the payload is a snapshot and
    // background_pending on the re-read row says which side this is.
    case "background_pending":
    case "background_resumed":
      return "background";
    case "turn_end":
      return "turn_end";
    case "task_updated":
      return "task_updated";
    // A write rewrote the row's title/description/priority/dependencies too,
    // from the user's edit dialog (PATCH /api/tasks/[id]) or the `update_task`
    // agent tool. The payload below can't carry those, so the client refetches on it.
    case "task_edited":
      return "task_edited";
    // A live turn went quiet, or started talking again after having done so
    // (lib/turnActivity.ts). Coarse for the same reason the linger boundary is:
    // the payload is a snapshot, `idle_since` on it says which side this is, and
    // the transcript detail that would otherwise tell a client the turn is alive
    // never reaches this stream.
    case "turn_idle":
      return "turn_idle";
    default:
      return null;
  }
}

/**
 * The global task-lifecycle stream: one always-open SSE connection per client
 * tab, broadcasting coarse turn boundaries for EVERY task across EVERY project:
 * turn started, parked on a question, question answered, suggestion created,
 * turn ended, plus the route-published mutations (status PATCH / /clear settles,
 * task deletion). It's what keeps the task list's spinners, the project rail's
 * "needs you" badges, and the titlebar pill live for tasks whose transcript
 * stream isn't open (only the SELECTED task has one).
 *
 * Each event is built by re-reading the task row at publish time: the runner
 * persists running/awaiting_input/status BEFORE it publishes, so the snapshot
 * the client applies is authoritative, and replays/reconnect overlaps are
 * idempotent. There is no snapshot-on-connect: the client owns its lists via
 * the REST endpoints and refetches them on reconnect (events missed while
 * disconnected are gone; this stream is a live tail only).
 */
export async function GET(req: Request) {
  // The bus subscriber that mints notifications. Idempotent, so every tab's
  // stream calls it and only the first one subscribes.
  ensureNotifier();
  // Reports a watched task's finished turn into the coordinator chat.
  ensureCoordinatorWatcher();
  ensureWorkCenterBridge();
  const encoder = new TextEncoder();
  let cleanup = () => {};
  const stream = new ReadableStream({
    start(controller) {
      const send = (payload: GlobalWireEvent) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          cleanup();
        }
      };
      // Hydration for the Work Center: the transport identity a reconnecting
      // client compares with what it holds (epoch change or a sequence gap
      // means refetch). Sent once per connection, before any live event.
      send({ type: "work_center_changed", ...workCenterTransport() });
      const unsub = subscribeGlobal((taskId, ev) => {
        if (ev.type === "work_center_changed") {
          send({ type: "work_center_changed", version: 1, instanceId: ev.instanceId, instanceEpoch: ev.instanceEpoch, sequence: ev.sequence });
          return;
        }
        // An agent's login died (or started working again). Task-keyed on the bus
        // because that's where it was detected, but instance-wide in meaning:
        // one login per agent, shared by every task. It relays verbatim, so
        // every tab raises/drops the reconnect banner at once.
        if (ev.type === "agent_auth") {
          send({ type: "agent_auth", agent: ev.agent, broken: ev.broken, reason: ev.reason });
          return;
        }
        // A task row was hard-deleted. There is nothing left to re-read, so the
        // event carries its own project id and recomputed awaiting count. The
        // getTask bail below would otherwise drop it, freezing the project's
        // badge in other tabs until the next SSE reconnect.
        if (ev.type === "task_deleted") {
          send({ type: "task_deleted", taskId, projectId: ev.projectId, awaiting_count: ev.awaiting_count });
          return;
        }
        // Tasks were re-parented. The rows still exist, but re-reading them can
        // only say where they landed. The projects they LEFT have to drop them
        // from their trays too, so both ends travel with the event. Relayed
        // whole: the bus key is one arbitrary member of the set, so `taskId`
        // is ignored here.
        if (ev.type === "tasks_moved") {
          send({ type: "tasks_moved", taskIds: ev.taskIds, fromProjectIds: ev.fromProjectIds, toProjectId: ev.toProjectId });
          return;
        }
        // A project's saved runbooks changed: a create/edit/copy/delete here,
        // in another tab, or an agent's create_runbook. Project-keyed, so it
        // bypasses the getTask re-read below the way task_deleted does, and for
        // a stronger reason: there is no task row in this mutation at all, so
        // its publishers key the bus with "" and `taskId` is meaningless.
        if (ev.type === "runbooks_changed") {
          send({ type: "runbooks_changed", projectId: ev.projectId });
          return;
        }
        // A project's task groups changed. Same shape and same reason as
        // runbooks_changed: no task row is involved, so nothing to re-read.
        if (ev.type === "tags_changed") {
          send({ type: "tags_changed", projectId: ev.projectId });
          return;
        }
        // The instance's update check changed, or a version was skipped.
        // Carries nothing at all: it is one fact about the whole instance, so
        // there is no row and no project to name, and the client refetches
        // GET /api/updates the way runbooks_changed makes it refetch a card.
        if (ev.type === "updates_changed") {
          send({ type: "updates_changed" });
          return;
        }
        // Settings -> Advanced changed (an agent's change_environment_setting
        // call committed). Same shape as updates_changed: no row, no project,
        // one fact about the whole instance.
        if (ev.type === "environment_changed") {
          send({ type: "environment_changed" });
          return;
        }
        // The coordinator's name, picture or mode changed. One fact about the
        // whole instance, relayed bare like the two above.
        if (ev.type === "coordinator_changed") {
          send({ type: "coordinator_changed" });
          return;
        }
        // A composed notification (lib/notifications/notify.ts). Bypasses the
        // re-read below because the payload is a message already written for a
        // human, screened against the row when it was minted. A test
        // notification names no task at all, so the getTask bail would drop it.
        if (ev.type === "notification") {
          send({ type: "notification", payload: ev.payload });
          return;
        }
        const event = coarse(ev);
        if (!event) return;
        // Task deleted mid-turn (rows are hard-deleted): nothing to report.
        // The DELETE route's own task_deleted publish (above) covers cleanup.
        const t = getTask(taskId);
        if (!t) return;
        const payload: GlobalTaskWireEvent = {
          type: "task",
          event,
          taskId,
          projectId: t.project_id,
          running: !!t.running,
          awaiting_input: !!t.awaiting_input,
          background_pending: !!t.background_pending,
          background_note: t.background_note ?? "",
          status: t.status,
          // The resting state of a clean unattended run (lib/runner.ts). Coarse
          // like the flags above and settled at the same instant, so a board
          // watching from another tab moves the row into the ran-clean group
          // on the turn_end it already receives, instead of leaving it under
          // "In progress" until something refetches the list.
          unread_run_at: t.unread_run_at ?? 0,
          // When this task's live turn last produced anything, once it has been
          // quiet long enough to be worth saying (0 otherwise). Read off the
          // in-memory registry: it is turn state, not task state, and
          // persisting it would move `updated_at`, the board's sort key, every
          // time a task went quiet, floating the silent ones to the top.
          // Carried on every task payload, not just the turn_idle one, so any
          // event a client receives re-settles the mark.
          idle_since: turnIdleSince(taskId),
          awaiting_count: awaitingCountFor(t.project_id),
          awaiting_count_exact: awaitingCountExactFor(t.project_id),
          // A suggestion can be filed into a project other than the one the
          // turn runs in, and then every field above describes the WRONG
          // project as far as the tray is concerned. Carry the target too.
          ...(ev.type === "suggested" ? { suggestedProjectId: ev.projectId } : {}),
        };
        send(payload);
      });
      // Keep-alive comment so proxies don't reap quiet streams, and so a dead
      // client is detected (enqueue throws) even when nothing is running.
      const ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`));
        } catch {
          cleanup();
        }
      }, 25_000);
      let done = false;
      cleanup = () => {
        if (done) return;
        done = true;
        unsub();
        clearInterval(ping);
        try {
          controller.close();
        } catch {
          // already closed by the client
        }
      };
      // Open the stream promptly so EventSource fires onopen (the client's
      // reconnect-resync hook) without waiting for the first real event.
      controller.enqueue(encoder.encode(`: connected\n\n`));
      req.signal.addEventListener("abort", cleanup, { once: true });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
