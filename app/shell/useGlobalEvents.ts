"use client";

import { useEffect, useRef, type MutableRefObject } from "react";
import type { GlobalWireEvent } from "@/lib/events";
import type { NotificationPayload } from "@/lib/notifications/types";
import { jget } from "./api";
import { WC_EVENT, WC_STREAM_EVENT } from "./useWorkCenter";
import { invalidateModelPickerData } from "./ModelPicker";
import type { ProjectRow, TaskRow } from "./types";

// One always-open EventSource on GET /api/events: coarse lifecycle events for
// every task across every project (turn started, awaiting input, answered,
// suggestion created, turn ended, mutation-route settles and deletions).
// Clears spinners and updates the "needs you" badges for tasks whose
// transcript stream isn't open; only the selected task has one
// (useTaskStream).
export function useGlobalEvents({ selProjRef, setTaskRunning, setTasks, setProjects, loadTasks, reconcileRunning, refreshAgents, onNotification }: {
  selProjRef: MutableRefObject<string | null>;
  setTaskRunning: (id: string, on: boolean) => void;
  setTasks: React.Dispatch<React.SetStateAction<TaskRow[]>>;
  setProjects: React.Dispatch<React.SetStateAction<ProjectRow[]>>;
  loadTasks: (projectId: string, selectFirst?: boolean) => Promise<void>;
  reconcileRunning: () => Promise<void>;
  refreshAgents: () => Promise<void>;
  /** The browser channel; see useNotifications. */
  onNotification: (payload: NotificationPayload) => void;
}) {
  // Apply one lifecycle event. The payload is a fresh snapshot of the task
  // row's running/awaiting_input/status, read after the runner persisted it,
  // so applying it is idempotent. Overlaps with the selected task's own
  // stream, which fires for the same boundaries, are harmless.
  const handle = (ev: GlobalWireEvent) => {
    // An agent's login died or came back. Refetch the shared agents bundle
    // instead of patching state locally, so the reconnect banner, the
    // Settings cards and the New-task picker all read one server-side truth.
    if (ev.type === "agent_auth") {
      invalidateModelPickerData();
      void refreshAgents();
      // Settings → Models keeps its own richer fetch of GET /api/agents (the
      // shared AgentsBundle above drops fields AgentConnect needs), so it
      // can't read the refresh this triggers. Relay it as a window event,
      // same pattern as calandria:runbooks, so the environments and
      // providers lists refetch too.
      window.dispatchEvent(new CustomEvent("calandria:agent_auth"));
      return;
    }
    // A task was hard-deleted, possibly in another tab (in this one the local
    // removal already happened, so the replay is a no-op). Drop it and adopt
    // the recomputed project badge the event carries; there's no row left to
    // refetch.
    if (ev.type === "task_deleted") {
      setTaskRunning(ev.taskId, false);
      setTasks((prev) => prev.filter((t) => t.id !== ev.taskId));
      setProjects((prev) => prev.map((p) => (p.id === ev.projectId ? { ...p, awaiting_count: ev.awaiting_count } : p)));
      return;
    }
    // Tasks were re-parented, possibly in another tab. Every affected
    // project's task count and badge moved, and no event carries task_count,
    // so refetch the project list once. A tray on screen is refetched instead
    // of patched: the destination gains rows it has never seen, and a source
    // loses rows too, since the move severs every dependency edge with one
    // end left behind, so its neighbours' depends_on and auto_start go stale
    // too. One event covers the whole selection, so a batch re-file costs
    // this tab one re-sync.
    if (ev.type === "tasks_moved") {
      jget<ProjectRow[]>("/api/projects").then(setProjects).catch(() => {});
      const sel = selProjRef.current;
      if (sel && (sel === ev.toProjectId || ev.fromProjectIds.includes(sel))) void loadTasks(sel, false);
      return;
    }
    // A project's saved runbooks changed, here, in another tab, or via an
    // agent's create_runbook. Relayed as a window event instead of handled
    // here: the Runbooks card and the ⌘K list own their own fetches, and this
    // hook has no state of theirs to patch.
    if (ev.type === "runbooks_changed") {
      window.dispatchEvent(new CustomEvent("calandria:runbooks", { detail: ev.projectId }));
      return;
    }
    // The instance's release check found something different, or somebody
    // skipped a version or turned the check off. Relayed for the same reason
    // as runbooks above: useUpdates owns its own fetch, and this hook holds
    // nothing of the update state. No project id, since there isn't one.
    if (ev.type === "updates_changed") {
      window.dispatchEvent(new CustomEvent("calandria:updates"));
      return;
    }
    // Settings -> Advanced changed (an agent's proposed environment mutation
    // was approved and committed). Relayed the same way as updates above:
    // AdvancedSettingsSection owns its own fetch, and this hook holds no
    // environment state of its own.
    if (ev.type === "environment_changed") {
      window.dispatchEvent(new CustomEvent("calandria:advanced-env-changed"));
      return;
    }
    // The coordinator was renamed, given a picture, or had its mode changed in
    // another tab. useCoordinator owns that fetch.
    if (ev.type === "coordinator_changed") {
      window.dispatchEvent(new CustomEvent("calandria:coordinator"));
      return;
    }
    // A project's tags changed (create, rename, recolor, delete, or
    // membership moved by a task write or the bulk tag route), here, in
    // another tab, or by an agent. Tags ride the project GET with their
    // derived counts, so refetch the tray if it's the one on screen. Removing
    // a tag also clears it from its members' tag_ids, which the same refetch
    // picks up.
    if (ev.type === "tags_changed") {
      if (selProjRef.current === ev.projectId) void loadTasks(ev.projectId, false);
      return;
    }
    // A notification the server composed for a human. Nothing in this hook's
    // state changes for it: the badges and spinners ride the task events
    // below, so it goes straight to the channel.
    if (ev.type === "notification") { onNotification(ev.payload); return; }
    // A Work Center source changed. Only the transport identity rides the feed;
    // useWorkCenter compares it with the snapshot it holds and refetches.
    if (ev.type === "work_center_changed") {
      window.dispatchEvent(new CustomEvent(WC_EVENT, { detail: { instanceEpoch: ev.instanceEpoch, sequence: ev.sequence } }));
      return;
    }
    if (ev.type !== "task") return;
    // useCoordinator marks its chat unread from this when a turn ends off screen.
    window.dispatchEvent(new CustomEvent("calandria:task-event", { detail: { taskId: ev.taskId, event: ev.event } }));
    setTaskRunning(ev.taskId, ev.running);
    setTasks((prev) => prev.map((t) => {
      if (t.id !== ev.taskId) return t;
      // A launch publishes turn_started before the agent session opens, while
      // the row's status is still "not_started". Don't regress a task the
      // client already flipped to in_progress; the session-open event
      // re-fires turn_started with the settled status moments later.
      const status = ev.running && ev.status === "not_started" && t.status === "in_progress" ? t.status : ev.status;
      // Stamp the row as just-touched. The server wrote its own `updated_at`
      // moments ago (it persists before it publishes) and the coarse payload
      // doesn't carry it, but the trays sort by it. Without this stamp, a task
      // that just started, answered or finished a turn would stay wherever it
      // was until something refetched the list.
      // Exception: when the event is "this turn went quiet", nothing actually
      // happened, so stamping it would float that task to the top of a tray
      // sorted by recency, the opposite of what the mark means
      // (lib/turnActivity.ts keeps it out of the database for the same
      // reason).
      const touched = ev.event === "turn_idle" ? t.updated_at : Date.now();
      return { ...t, running: ev.running ? 1 : 0, awaiting_input: ev.awaiting_input ? 1 : 0, background_pending: ev.background_pending ? 1 : 0, background_note: ev.background_note ?? "", status, unread_run_at: ev.unread_run_at ?? 0, idle_since: ev.idle_since ?? 0, updated_at: touched };
    }));
    // Project badge + titlebar pill: the event carries the project's fresh
    // awaiting count, so no /api/projects refetch is needed.
    setProjects((prev) => prev.map((p) => (p.id === ev.projectId ? { ...p, awaiting_count: ev.awaiting_count } : p)));
    // A suggested task was created. Surface it in the Suggested tray right
    // away if that project is on screen. The turn that filed it may have been
    // running in a different project, since suggest_task can target any of
    // them, so the tray to refresh is the one the event names, not the
    // caller's.
    if (ev.event === "suggested") {
      const filedInto = ev.suggestedProjectId ?? ev.projectId;
      if (selProjRef.current === filedInto) void loadTasks(filedInto, false);
    }
    // A task's fields were rewritten, by the user in another tab (PATCH) or by
    // an agent (update_task, on its own row or on any unreviewed suggestion,
    // in this project or another). `ev.projectId` is the edited row's project,
    // so a cross-project edit still refreshes the tray it landed in, not the
    // editing session's. The snapshot above only carries
    // running/awaiting_input/status, so refetch the tray it lives in to pick
    // up the rest. Refetch the whole tray, not just this row, since a
    // dependency edit changes what neighbouring rows render too.
    if (ev.event === "task_edited" && selProjRef.current === ev.projectId) void loadTasks(ev.projectId, false);
  };
  // Route through a ref so the EventSource effect never re-subscribes.
  const handleRef = useRef(handle);
  useEffect(() => { handleRef.current = handle; });

  useEffect(() => {
    const es = new EventSource("/api/events");
    let opens = 0;
    es.onopen = () => {
      window.dispatchEvent(new CustomEvent(WC_STREAM_EVENT, { detail: { up: true } }));
      // This stream is a live tail with no snapshot: anything published while
      // disconnected (laptop sleep, tunnel drop) is gone. On every reconnect,
      // refetch the authoritative lists once to catch up. The first open is
      // skipped, since boot() and the project-selection effect already load
      // them. reconcileRunning drains the running set fleet-wide: a turn_end
      // missed while disconnected, on a task in a project not currently
      // navigated to, is invisible to the two refetches below (they only
      // cover the selected project's rows) and would leave that spinner stuck
      // forever.
      opens += 1;
      if (opens === 1) return;
      jget<ProjectRow[]>("/api/projects").then(setProjects).catch(() => {});
      if (selProjRef.current) void loadTasks(selProjRef.current, false);
      void reconcileRunning();
      // An agent_auth event fired while disconnected would be lost (this
      // stream is a live tail), leaving a stale banner or missing one when the
      // login is actually dead. The bundle carries the persisted flag, so
      // refetch it too.
      invalidateModelPickerData();
      void refreshAgents();
    };
    es.onerror = () => {
      window.dispatchEvent(new CustomEvent(WC_STREAM_EVENT, { detail: { up: false } }));
    };
    es.onmessage = (e) => {
      try { handleRef.current(JSON.parse(e.data) as GlobalWireEvent); } catch {}
    };
    return () => es.close();
    // All deps are stable (a ref, a setState, []-memoized callbacks).
  }, [selProjRef, setProjects, loadTasks, reconcileRunning, refreshAgents]);
}
