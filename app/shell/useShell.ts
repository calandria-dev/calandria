"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LandingMode, Priority, Status, AskQuestion, AskAnswers, PermissionDecision, PermissionOutcome } from "@/lib/types";
import type { ResolveResult } from "../TaskChanges";
import { apiFetch, jget, jsend } from "./api";
import { isAwaiting, blockerTitles, formatAnswersText } from "./format";
import { nextWake, wasSnoozed } from "./snooze";
import { useCoordinator } from "./useCoordinator";
import { loadPersist, readUrlSel, landingSelection, type StoredSel, type UrlSel } from "./persist";
import { DEFAULT_SETTINGS, EMPTY_AGENTS, type AgentsBundle, type BulkMoveResult, type OnboardingT, type ProjectRow, type RunbookRow, type RunbooksResponse, type SaveAction, type TaskRow, type TagRow } from "./types";
import type { TaskMovePatch } from "./TaskBoard";
import { useTaskStream } from "./useTaskStream";
import { useGlobalEvents } from "./useGlobalEvents";
import { useLifecycleDiagnostics } from "./useLifecycleDiagnostics";
import { useNotifications } from "./useNotifications";
import { usePushRelay } from "./usePush";
import { usePrefs } from "./usePrefs";
import { useRecaps } from "./useRecaps";

type Modal = null | "task" | "context" | "project" | "sessions";

// Calandria's single source of truth: all client state, the derived
// views over it, the data-loading effects, and every action callback. Returns a
// flat bag the composition root (Shell.tsx) wires straight into the UI.
// Both trays are recency-ordered, most recently active first, the same sort
// lib/store.ts listTasks applies, re-applied on the client because the list
// does not come back from the server on every lifecycle event: a turn starting
// or ending patches the row in place (useGlobalEvents stamps `updated_at` as
// it does), and without this the card that just moved would sit where it was
// until something happened to refetch the tray. `position` breaks the tie the
// way the query's `created_at`/`rowid` do: same filing order, one field.
function byRecency(a: TaskRow, b: TaskRow): number {
  return b.updated_at - a.updated_at || b.position - a.position;
}

export function useShell() {
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [selProj, setSelProj] = useState<string | null>(null);
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [runbooks, setRunbooks] = useState<RunbookRow[]>([]);
  // The selected project's tags, with their derived counts. Loaded on the
  // same fetch as `tasks` (the counts are computed from those rows) and
  // refetched on tags_changed; membership rides the task rows' tag_ids,
  // many-to-many, so a task can carry several.
  const [tags, setTags] = useState<TagRow[]>([]);
  const [selTask, setSelTask] = useState<string | null>(null);
  // First-paint state: booted flips once the initial project fetch lands, so the
  // shell can show a column skeleton instead of a blank flash; a failed boot
  // surfaces as a retryable error screen instead of an empty workspace.
  const [booted, setBooted] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  // Which project the current `tasks` array actually belongs to. Until it
  // matches the selected project, the tasks column shows a skeleton instead of
  // the previous project's (stale) list.
  const [tasksFor, setTasksFor] = useState<string | null>(null);
  const [running, setRunning] = useState<Set<string>>(new Set());
  // Board-card sparkline history: last ~30 samples of diff_add+diff_del per
  // task, sampled off every `tasks` update (loadTasks, SSE-driven patches,
  // whatever landed the current diff_add/diff_del). Consecutive identical
  // samples are deduped so a quiet task doesn't draw a flat line's worth of
  // redundant points; recomputed here instead of at each write site because
  // `tasks` is patched from a dozen different callbacks and events.
  const SPARK_LEN = 30;
  const [sparklines, setSparklines] = useState<Record<string, number[]>>({});
  useEffect(() => {
    setSparklines((prev) => {
      let changed = false;
      // Rebuild from the live task list instead of spreading `prev`. This
      // drops rings for tasks that moved project or were deleted, so the map
      // doesn't grow forever across a long-lived tab.
      const liveIds = new Set(tasks.map((t) => t.id));
      const next: Record<string, number[]> = {};
      for (const id of Object.keys(prev)) {
        if (liveIds.has(id)) next[id] = prev[id];
        else changed = true;
      }
      for (const t of tasks) {
        if (typeof t.diff_add !== "number" || typeof t.diff_del !== "number") continue;
        const v = t.diff_add + t.diff_del;
        const ring = next[t.id] ?? [];
        if (ring[ring.length - 1] === v) continue;
        changed = true;
        next[t.id] = [...ring, v].slice(-SPARK_LEN);
      }
      return changed ? next : prev;
    });
  }, [tasks]);
  const [modal, setModal] = useState<Modal>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [termOpen, setTermOpen] = useState(false);
  const [termMounted, setTermMounted] = useState(false); // mount once, then keep alive across collapses
  const [termHeight, setTermHeight] = useState(300);
  // Managed-services drawer: same mount-once-keep-alive pattern as the terminal.
  const [servicesOpen, setServicesOpen] = useState(false);
  const [servicesMounted, setServicesMounted] = useState(false);
  const [servicesHeight, setServicesHeight] = useState(300);
  // Server-backed app defaults (e.g. default reasoning / permission mode a task
  // inherits). Stored in the database, not localStorage, so runTurn can read them.
  const [appDefaults, setAppDefaults] = useState<Record<string, string>>({});
  const [appDefaultsReady, setAppDefaultsReady] = useState(false);
  // Agent capability descriptors (GET /api/agents): the model/reasoning/permission
  // pickers, per-task agent badges, cost/ask gates, and the new-task agent picker
  // all read from this, so the client has no hardcoded per-agent lists.
  const [agents, setAgents] = useState<AgentsBundle>(EMPTY_AGENTS);
  // First-run onboarding. `onboarding` is the persisted wizard state (resume
  // point + connection); `wizardOpen` mounts the full-screen wizard over the app.
  const [onboarding, setOnboarding] = useState<OnboardingT | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  // Shown after the built-in tutorial task is merged: the "now build your own" nudge.
  const [nudge, setNudge] = useState(false);

  // The coordinator chat is selected like a project: its system project is in
  // no list, so `project` resolves it from the coordinator's own fetch, and
  // everything keyed on the selection (the task stream, sends, /clear) applies.
  const coord = useCoordinator(selProj);
  const coordinatorProject = coord.coordinator?.project ?? null;
  const reloadCoordinator = coord.reload;
  // The coordinator chat is one conversation, so its own task is the only
  // valid selection while it is open. A landing decision made for the project
  // that was on screen a moment earlier can still write that project's first
  // task after the click, and the stale-selection sweep in useRecaps is
  // switched off for this chat, so the correction is made here.
  const coordinatorTaskId = coord.selected ? coord.coordinator?.task.id ?? null : null;
  useEffect(() => {
    if (coordinatorTaskId && selTask !== coordinatorTaskId) setSelTask(coordinatorTaskId);
  }, [coordinatorTaskId, selTask]);
  const project = useMemo(
    () => projects.find((p) => p.id === selProj) ?? (coordinatorProject && coordinatorProject.id === selProj ? coordinatorProject : null),
    [projects, selProj, coordinatorProject]
  );
  const activeProjects = useMemo(() => projects.filter((p) => !p.deprecated), [projects]);
  const deprecatedProjects = useMemo(() => projects.filter((p) => p.deprecated), [projects]);
  const realTasks = useMemo(() => tasks.filter((t) => !t.suggested).sort(byRecency), [tasks]);
  const suggested = useMemo(() => tasks.filter((t) => t.suggested).sort(byRecency), [tasks]);
  const task = useMemo(() => tasks.find((t) => t.id === selTask) ?? null, [tasks, selTask]);
  // taskId -> titles of its unfinished blockers. A task in this map is blocked:
  // it shows a "Blocked by" chip and its Start button is disabled. Recomputed from
  // the live task list, so a blocker hitting 'done' auto-unblocks dependents.
  const tasksById = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const blockedBy = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const t of tasks) {
      const names = blockerTitles(t, tasksById);
      if (names.length) m.set(t.id, names);
    }
    return m;
  }, [tasks, tasksById]);

  const setTaskRunning = (id: string, on: boolean) =>
    setRunning((prev) => { const n = new Set(prev); on ? n.add(id) : n.delete(id); return n; });

  // Capture the URL selection synchronously on first render. The URL-sync effect
  // runs (once `hydrated` flips) before the async project fetch applies selection,
  // and would wipe the query string while selProj/selTask are still null, so
  // ?project/?task must be read before that happens, not inside the fetch callback.
  const urlSelRef = useRef<UrlSel | null>(null);
  if (urlSelRef.current === null) urlSelRef.current = readUrlSel();

  // And the persisted selection, synchronously, for exactly the same reason: the
  // persist effect fires the moment prefs hydrate, which is before this fetch can
  // resolve, so reading localStorage inside the boot callback would read back the
  // null selection that effect already wrote, sending every restart to the first
  // project instead of the last one open. (usePrefs stops writing that null too,
  // see selectionToPersist, but the read here must not depend on it.)
  const storedSelRef = useRef<StoredSel | null>(null);
  if (storedSelRef.current === null) storedSelRef.current = loadPersist();

  // selProjRef tracks selProj for callbacks/intervals that must read the latest
  // value without re-subscribing (the live stream handler + the recap sweep).
  const selProjRef = useRef(selProj);
  useEffect(() => { selProjRef.current = selProj; }, [selProj]);

  // selTaskRef mirrors selProjRef: the browser notification channel needs the
  // CURRENT selection at delivery time, and it is wired before most callbacks
  // exist.
  const selTaskRef = useRef(selTask);
  useEffect(() => { selTaskRef.current = selTask; }, [selTask]);

  // Latest agents bundle for the live stream handler (context-window sizing),
  // read without re-subscribing the EventSource.

  // A project switch fires this load again while the previous one is still in
  // flight, and the two responses can land in either order. Each load takes a
  // monotonic ticket and writes nothing unless its ticket is still the newest,
  // so a superseded response can never leave tasksFor naming a project that is
  // no longer selected with another project's rows beside it.
  const tasksTicket = useRef(0);

  const loadTasks = useCallback(async (projectId: string, selectFirst = true) => {
    const ticket = ++tasksTicket.current;
    const data = await jget<{ tasks: TaskRow[]; tags?: TagRow[] }>(`/api/projects/${projectId}`);
    if (ticket !== tasksTicket.current) return;
    setTasks(data.tasks);
    setTags(data.tags ?? []);
    setTasksFor(projectId);
    if (selectFirst) {
      const first = data.tasks.find((t) => !t.suggested);
      setSelTask(first ? first.id : null);
    }
    // Reconcile the running set only against this project's tasks: add/remove
    // ids it actually fetched. A partial per-project view must never imply that
    // tasks it can't see (running in other projects) have stopped; those are
    // cleared authoritatively by reconcileRunning() below.
    setRunning((prev) => { const n = new Set(prev); for (const t of data.tasks) t.running ? n.add(t.id) : n.delete(t.id); return n; });
  }, []);

  // Authoritative fleet-wide reconciliation of the running set. Cross-project
  // turn boundaries normally arrive on the global /api/events stream, but if
  // that stream was disconnected (laptop sleep, tunnel drop) when a turn ended,
  // the event is gone and the spinner would stick forever: the client only
  // refetches the selected project's rows, so no other path would ever clear
  // it. useGlobalEvents calls this on every SSE reconnect; replacing the whole
  // set with the server's global truth drains any stale entries.
  const reconcileRunning = useCallback(async () => {
    try { const { ids } = await jget<{ ids: string[] }>("/api/running"); setRunning(new Set(ids)); } catch {}
  }, []);

  // Same ticket guard as loadTasks: this load is fired from the same
  // project-switch effect, so a superseded response would leave the command
  // palette listing another project's runbooks.
  const runbooksTicket = useRef(0);

  const loadRunbooks = useCallback(async (projectId: string) => {
    // Swallowed: the palette degrades to having no runbook rows, which is the
    // pre-feature behavior. The Runbooks card is where a fetch failure is worth
    // reporting, and it reports its own.
    const ticket = ++runbooksTicket.current;
    try {
      const { runbooks } = await jget<RunbooksResponse>(`/api/projects/${projectId}/runbooks`);
      if (ticket !== runbooksTicket.current) return;
      setRunbooks(runbooks);
    } catch {
      if (ticket !== runbooksTicket.current) return;
      setRunbooks([]);
    }
  }, []);

  // Load the agent capability bundle (drives every run-control picker AND the
  // per-agent connected/authenticated/authBroken status). Re-runnable: any in-app
  // connect (wizard finish, Settings → Agents) calls this so the shared bundle,
  // and thus the New-task dialog's "· not connected" flag and the reconnect
  // banner, updates live with no reload. Declared above the event streams because
  // useGlobalEvents calls it when an agent's login dies or recovers.
  const refreshAgents = useCallback(
    () => jget<AgentsBundle>("/api/agents").then(setAgents).catch(() => {}),
    []
  );
  useEffect(() => { void refreshAgents(); }, [refreshAgents]);

  // Agents that are connected on record but whose credentials just stopped
  // working: the titlebar reconnect banner's input. Normally empty.
  const brokenAgents = useMemo(() => agents.agents.filter((a) => !!a.authBroken), [agents]);

  // ---------- live task event stream + transcript state ----------
  const { msgsByTask, appendMsg, setAnswerOnMsg, setOutcomeOnMsg } = useTaskStream({
    selTask, selProjRef, setTaskRunning, setTasks, setProjects, loadTasks,
  });
  // The server composes notification wording (see lib/notifications/notify.ts)
  // so a future webhook channel can deliver the same text; don't add a second,
  // locally-worded notifier here.
  const showNotification = useNotifications({ selTaskRef });
  // Always-open global lifecycle stream (GET /api/events): keeps spinners,
  // project badges, and the "N need you" pill live for tasks whose transcript
  // stream isn't open. Only the selected task has one.
  useGlobalEvents({ selProjRef, setTaskRunning, setTasks, setProjects, loadTasks, reconcileRunning, refreshAgents, onNotification: showNotification });
  const messages = selTask ? msgsByTask[selTask] ?? [] : [];
  // No entry yet for the selected task means its SSE snapshot hasn't arrived,
  // so the session view shows a transcript skeleton instead of an empty chat flash.
  const transcriptLoading = !!selTask && !(selTask in msgsByTask);
  // The tasks in state still belong to the previously selected project.
  const tasksLoading = !!project && tasksFor !== project.id;

  // ---------- the project-home intent ----------
  //
  // "I want the project home" as an explicit intent, held as the project it
  // was asked for. The landing decision (useRecaps) auto-picks the first real
  // task whenever no task is selected and there's no recap to show, which is
  // the right default on arrival, but without this flag the project-home
  // button in the tasks banner would be inert: clearing selTask triggers the
  // effect that has selTask in its deps, which immediately puts a task back.
  // For any project with a task, no stored recap, and activity in the last 8
  // hours (the one you're working in), the landing pane would otherwise be
  // unreachable, and with it the Schedules card and its pause control.
  //
  // Held per project id, and cleared the moment a task is selected, so it's a
  // one-shot intent instead of a mode: the next time you enter this project
  // normally, auto-selection is back.
  //
  // On a phone it is more than an intent: the landing pane is a pane there
  // (see Shell's mobilePane), and the only place Runbooks and Schedules are
  // mounted, so this same flag is a navigation level, mirrored into the URL
  // as ?home=1 and closed by Back before the project is (navHistory.ts).
  const [homeProj, setHomeProj] = useState<string | null>(null);
  const showProjectHome = useCallback(() => {
    setSelTask(null);
    setHomeProj(selProjRef.current);
  }, []);
  const projectHome = !!selProj && homeProj === selProj;
  // Back / the pane's own back chevron. Only ever turns it off; turning it on
  // is showProjectHome's job, which also has to clear the task selection.
  const setProjectHome = useCallback((on: boolean) => { if (!on) setHomeProj(null); }, []);
  useEffect(() => { if (selTask) setHomeProj(null); }, [selTask]);
  // Moving to a different project drops the intent. Written as a functional
  // update instead of an unconditional clear so it doesn't fire on the boot
  // restore below, where selProj goes null → the restored project in the same
  // batch that sets homeProj to it.
  useEffect(() => { setHomeProj((h) => (h === selProj ? h : null)); }, [selProj]);

  // ---------- prefs (appearance/settings/layout/view) + persistence ----------
  const { view, setView, taskView, setTaskView, appearance, setAppearance, settings, setSetting, setSettings, layout, setLayout, hydrated, goBack } =
    usePrefs({ selProj, selTask, projectHome, selectionReady: booted, urlSelRef, setSelProj, setSelTask, setProjectHome });

  // ---------- project recaps + landing decision ----------
  const recapMode = appDefaults.recap_mode === "on_open" || appDefaults.recap_mode === "off"
    ? appDefaults.recap_mode
    : "automatic";
  const { recaps, fetchRecap } = useRecaps({
    // The coordinator chat has no recap and no landing decision to make.
    selProj: coord.selected ? null : selProj, selTask, tasks, setSelTask, selProjRef,
    settingsReady: appDefaultsReady,
    backgroundJobs: appDefaults.background_jobs !== "off",
    recapMode,
    homeRequested: projectHome,
  });

  // Load server-backed app defaults (reasoning / permission mode) once.
  useEffect(() => {
    jget<Record<string, string>>("/api/settings")
      .then(setAppDefaults)
      .finally(() => setAppDefaultsReady(true));
  }, []);

  // Onboarding: a fresh instance opens the wizard automatically; an already
  // set-up one (onboarding_complete) never sees it unless re-run from Settings.
  useEffect(() => {
    jget<OnboardingT>("/api/onboarding").then((o) => { setOnboarding(o); if (!o.complete) setWizardOpen(true); }).catch(() => {});
  }, []);

  const finishWizard = useCallback(() => {
    setWizardOpen(false);
    jget<OnboardingT>("/api/onboarding").then(setOnboarding).catch(() => {});
    // The wizard is the New-task dialog's "Connect" destination: pick up any
    // agent it just connected so the shared bundle reflects it immediately.
    void refreshAgents();
    // Land the user on the built-in tutorial: select the seeded "Welcome" project
    // and its ready "Try me" task (loadTasks(..., true) picks the first
    // non-suggested task), so the aha moment is one click away.
    const seed = projects.find((p) => p.seeded && !p.deprecated) ?? activeProjects[0];
    if (seed) {
      setSelProj(seed.id);
      setView("workspace");
      void loadTasks(seed.id, true);
    }
  }, [projects, activeProjects, loadTasks, setView, refreshAgents]);

  // "Re-run setup" from Settings: re-arm onboarding server-side and reopen it.
  const rerunOnboarding = useCallback(async () => {
    const o = await jsend<OnboardingT>("/api/onboarding", "DELETE");
    setOnboarding(o);
    setView("workspace");
    setWizardOpen(true);
  }, [setView]);

  // initial load (also the Retry target when the first fetch fails)
  const boot = useCallback(() => {
    setBootError(null);
    // The coordinator rides the same boot: a reload that left off in its chat
    // lands back there, and it resolves null on an instance that can't serve it.
    Promise.all([jget<ProjectRow[]>("/api/projects"), reloadCoordinator()]).then(([ps, c]) => {
      setProjects(ps);
      const want = urlSelRef.current?.project ?? storedSelRef.current?.selProj;
      if (c && want === c.project_id && !selProjRef.current) {
        setSelProj(c.project_id);
        setSelTask(c.task.id);
        selProjRef.current = c.project_id;
      }
      // The last project open wins over the first one in the list; the remembered
      // task rides along only when the landing project matches the one it belongs
      // to, and ?home=1 restores the project-home pane (Runbooks/Schedules), which
      // on mobile is a route of its own. Task validity within the project is
      // checked once its tasks load, below.
      // The top bar renders during boot, so a Work Center chip can already have
      // picked a project by now; that choice stands over the landing selection.
      if (!selProjRef.current) {
        const land = landingSelection(ps.filter((p) => !p.deprecated), urlSelRef.current ?? {}, storedSelRef.current ?? {});
        setSelProj(land.proj);
        if (land.task) setSelTask(land.task);
        else if (land.home && land.proj) setHomeProj(land.proj);
      }
      setBooted(true);
    }).catch((e) => {
      setBootError(e instanceof Error ? e.message : String(e));
    });
  }, [reloadCoordinator]);
  useEffect(() => { boot(); }, [boot]);

  // Entering a project loads its tasks but does not auto-pick one; the landing
  // decision (recap vs. first task) is made in useRecaps once recap status is known.
  useEffect(() => { if (selProj) loadTasks(selProj, false); }, [selProj, loadTasks]);

  // The selected project's runbooks, for the ⌘K palette. Fetched on the project
  // switch instead of when the palette opens: it's a handful of rows, and the
  // palette has to feel instant. Fetching on open would render an empty
  // Commands group for a beat, every time.
  useEffect(() => {
    // Deselection takes a ticket too, so a load still in flight for the project
    // just left cannot repopulate the palette after this clear.
    if (!selProj) { runbooksTicket.current++; setRunbooks([]); return; }
    void loadRunbooks(selProj);
  }, [selProj, loadRunbooks]);

  // A create/edit/copy/delete anywhere (this tab, another tab, or an agent's
  // create_runbook) fires the same window event the Runbooks card listens on,
  // so the palette can't offer a row that no longer exists or miss one just
  // saved.
  useEffect(() => {
    const onChanged = (e: Event) => {
      if ((e as CustomEvent<string>).detail === selProjRef.current) void loadRunbooks((e as CustomEvent<string>).detail);
    };
    window.addEventListener("calandria:runbooks", onChanged);
    return () => window.removeEventListener("calandria:runbooks", onChanged);
  }, [loadRunbooks]);

  // The bounded page-lifecycle log behind Settings -> Diagnostics, and the
  // opt-in reload of the installed iOS app after a long background.
  useLifecycleDiagnostics({ resumeReloadMinutes: settings.resumeReloadMinutes ?? 0 });

  // A hidden tab gets throttled and its SSE streams may die without an error,
  // so the project badges / "needs you" counts drift while you're away. On the
  // hidden→visible transition, refetch the project list once, skipping brief
  // tab flips (the stream never missed a beat) so rapid alt-tabbing doesn't
  // spam the endpoint.
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      if (!hiddenAt || Date.now() - hiddenAt < 5_000) return;
      hiddenAt = 0;
      jget<ProjectRow[]>("/api/projects").then(setProjects).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // `agents.default` and `agents.utility` are resolved on the server
  // (resolveUtilityAgent() is connected-first with a fallback chain), so these
  // two settings change the bundle and cannot be re-derived from appDefaults
  // alone. Anything reading agents.utility, the Background jobs ModelPicker
  // included, would otherwise stay pinned to the old agent until a reload.
  const refreshAgentsIfResolutionChanged = async (keys: string[]) => {
    if (keys.some((k) => k === "utility_agent" || k === "default_agent")) await refreshAgents();
  };
  // Persist a server-backed app default and adopt the server's echoed-back state.
  const setAppDefault = async (key: string, value: string | null) => {
    const fresh = await jsend<Record<string, string>>("/api/settings", "PATCH", { [key]: value });
    setAppDefaults(fresh);
    await refreshAgentsIfResolutionChanged([key]);
  };
  // Same, for a picker that writes two keys at once (a ModelPicker's paired
  // `model` and `provider_id`): one PATCH instead of two round trips.
  const setAppDefaultMany = async (entries: Record<string, string | null>) => {
    const fresh = await jsend<Record<string, string>>("/api/settings", "PATCH", entries);
    setAppDefaults(fresh);
    await refreshAgentsIfResolutionChanged(Object.keys(entries));
  };

  // ---------- sending a turn ----------
  // POST hands the turn to a detached server-side runner and returns at once;
  // everything that happens next (including the user-message echo) arrives
  // over the task's event stream. A reload mid-turn no longer kills it.
  const runTurn = useCallback(async (taskId: string, text: string, isInitial: boolean) => {
    setTaskRunning(taskId, true);
    setTasks((prev) => prev.map((x) => (x.id === taskId ? { ...x, started: 1, status: "in_progress", suggested: 0, awaiting_input: 0 } : x)));
    try {
      const res = await apiFetch(`/api/tasks/${taskId}/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
      if (!res.ok) {
        const raw = await res.text(); let msg = raw;
        try { msg = JSON.parse(raw).error ?? raw; } catch {}
        throw new Error(msg);
      }
    } catch (err) {
      setTaskRunning(taskId, false);
      appendMsg(taskId, { id: `e-${Date.now()}`, role: "system", content: err instanceof Error ? err.message : String(err), generation: tasks.find((t) => t.id === taskId)?.generation ?? 1 });
      try { const fresh = await jget<TaskRow>(`/api/tasks/${taskId}`); setTasks((prev) => prev.map((x) => (x.id === taskId ? { ...x, ...fresh } : x))); } catch {}
    }
  }, [tasks, appendMsg]);

  // Submit the user's answer to an AskUserQuestion. In the common case the live
  // turn is parked waiting and continues in its existing stream (resolved:true).
  // If nothing was waiting (e.g. the turn was torn down by a page reload), resume
  // the session with the answer as a normal reply.
  const answerQuestion = useCallback(async (taskId: string, askId: string, questions: AskQuestion[], answers: AskAnswers) => {
    setAnswerOnMsg(taskId, askId, answers); // optimistic; the stream echoes ask_answered
    try {
      // No tool_use id to resolve against: a question persisted before ask-id
      // tracking was added, or one whose turn was already torn down. The
      // /answer route requires a non-empty askId, so skip it and just send the
      // choices as a normal reply, which resumes the current session.
      if (!askId) { await runTurn(taskId, formatAnswersText(questions, answers), false); return; }
      const { resolved } = await jsend<{ resolved: boolean }>(`/api/tasks/${taskId}/answer`, "POST", { askId, answers });
      if (!resolved) await runTurn(taskId, formatAnswersText(questions, answers), false);
    } catch (err) {
      appendMsg(taskId, { id: `e-${Date.now()}`, role: "system", content: err instanceof Error ? err.message : String(err), generation: tasks.find((t) => t.id === taskId)?.generation ?? 1 });
    }
  }, [runTurn, tasks, appendMsg, setAnswerOnMsg]);

  // Answer a tool-permission prompt. It rides the same /answer route as a
  // question: the decision is just an answer whose value is a fixed keyword
  // (validated server-side, see parseDecision) plus an optional typed reason.
  // Unlike an ask there is no resume fallback: if nothing is parked the turn is
  // already gone, and re-sending "allow_once" as a chat message would be
  // meaningless. The card locks itself and the failed state says why.
  //
  // An Advanced Settings mutation proposal (kind: "environment") never rides
  // this route: it settles only through the dedicated decision endpoint
  // (lib/advanced-env/capabilities.ts's mandatory waiter has no access to the
  // generic ask registry this route answers into), and a secret's private
  // name/value goes straight there, never into this function's `note` or the
  // generic answers payload.
  const decidePermission = useCallback(async (
    taskId: string,
    permId: string,
    decision: PermissionDecision,
    note?: string,
    kind?: "settings" | "environment",
    priv?: { name?: string; value?: string },
  ) => {
    const optimistic: PermissionOutcome = { decision, note: note?.trim() || undefined };
    setOutcomeOnMsg(taskId, permId, optimistic); // the stream echoes permission_decided
    try {
      if (kind === "environment") {
        await jsend<{ ok: boolean }>(`/api/settings/environment/proposals/${permId}/decision`, "POST", {
          taskId,
          decision,
          note: note?.trim() || undefined,
          privateName: priv?.name,
          privateValue: priv?.value,
        });
        return;
      }
      const answers: AskAnswers = [[decision, ...(note?.trim() ? [note.trim()] : [])]];
      const { resolved } = await jsend<{ resolved: boolean }>(`/api/tasks/${taskId}/answer`, "POST", { askId: permId, answers });
      if (!resolved) {
        setOutcomeOnMsg(taskId, permId, {
          decision: "deny",
          auto: true,
          note: "This request expired. The turn is no longer waiting on it. Send a message to pick the work back up.",
        });
      }
    } catch (err) {
      appendMsg(taskId, { id: `e-${Date.now()}`, role: "system", content: err instanceof Error ? err.message : String(err), generation: tasks.find((t) => t.id === taskId)?.generation ?? 1 });
    }
  }, [tasks, appendMsg, setOutcomeOnMsg]);

  // Interrupt a running turn: the only way one stops early, since turns are
  // detached from connections. The server aborts the SDK query, persists the
  // partial transcript, and publishes turn_end, which the event stream handler
  // turns into a task refresh (now awaiting_input, resumable).
  const stopTurn = useCallback(async (taskId: string) => {
    try { await apiFetch(`/api/tasks/${taskId}/abort`, { method: "POST" }); } catch {}
  }, []);

  // Drop a queued (not-yet-run) follow-up. The server publishes `dequeued`,
  // which the stream handler turns into removing the bubble, so this is
  // fire-and-forget; no optimistic local mutation needed.
  const cancelQueued = useCallback(async (taskId: string, pendingId: string) => {
    try { await apiFetch(`/api/tasks/${taskId}/pending`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pendingId }) }); } catch {}
  }, []);

  // Materialize a conflicted merge in the task's worktree, then stream an AI
  // resolution turn into the transcript. Returns enough for TaskChanges to show
  // the right follow-up (review state, clean-merge done, or an error).
  const resolveConflictsWithAI = useCallback(async (taskId: string): Promise<ResolveResult> => {
    try {
      const res = await apiFetch(`/api/tasks/${taskId}/merge/prepare`, { method: "POST" });
      const prep = await res.json();
      if (!res.ok || !prep?.ok) return { ok: false, error: prep?.error || "could not prepare the merge" };
      // Clean trial merge: it landed immediately, no AI needed.
      if (prep.clean) {
        if (selProj) loadTasks(selProj, false);
        try { const fresh = await jget<TaskRow>(`/api/tasks/${taskId}`); setTasks((prev) => prev.map((x) => (x.id === taskId ? { ...x, ...fresh } : x))); } catch {}
        return prep.merged?.ok ? { ok: true, merged: true } : { ok: false, error: prep.merged?.error || "merge failed" };
      }
      // Nothing left for an agent to edit: the merge is already paused with
      // every text conflict resolved (a finished resolution turn, or a manual
      // edit) or only binaries remain, which a prompt can't fix. Don't launch
      // a turn over an empty file list: the caller lands in Changes' review
      // state (Accept & merge / Discard) instead, which is where this goes next.
      if (!prep.conflicts?.length)
        return { ok: true, conflicts: [], binaryConflicts: prep.binaryConflicts ?? [] };
      // Conflicts present: stream the resolution turn (shows in the transcript).
      // Fire-and-forget: the caller switches to the chat view as soon as this
      // returns, so the user watches the resolution stream live instead of
      // sitting on the "Changes" tab until the whole turn completes.
      void runTurn(taskId, prep.prompt, false);
      return { ok: true, resolving: true, conflicts: prep.conflicts, binaryConflicts: prep.binaryConflicts };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }, [runTurn, selProj, loadTasks]);

  // "Fix CI": the red-PR twin of resolveConflictsWithAI, and the same shape on
  // purpose. The server composes the prompt (it re-checks GitHub, then reads
  // the failing job's log tail); this streams it into the task's own session as
  // an ordinary turn, so the fix shows up in the transcript like any other
  // work instead of in some parallel channel.
  //
  // Fire-and-forget on the turn, like the conflict path: the caller switches to
  // the chat as soon as this returns, so the user watches the diagnosis stream
  // instead of sitting on a spinner until the whole turn completes.
  const fixCi = useCallback(async (taskId: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await apiFetch(`/api/tasks/${taskId}/pr/fix-ci`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body?.ok) return { ok: false, error: body?.error || `could not read the failing checks (HTTP ${res.status})` };
      void runTurn(taskId, body.prompt, false);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }, [runTurn]);

  // A merge just landed. Refresh the task list so its merged state shows, and,
  // if this was the tutorial (a task in the seeded Welcome project), fire the
  // "now build your own" nudge, the payoff for finishing the loop.
  const [baseBranchTick, setBaseBranchTick] = useState(0);

  const onMerged = useCallback(() => {
    if (selProj) void loadTasks(selProj, false);
    if (project?.seeded) setNudge(true);
    // A merge moves the project's base branch, which is exactly what the
    // base-branch banner reports on: nudge it to re-read instead of leaving a
    // stale "in sync" (or a stale behind-count) on screen.
    setBaseBranchTick((n) => n + 1);
  }, [selProj, loadTasks, project]);

  // A PR was just opened (or updated) for a task. Refresh the task list so the
  // header's PR chip picks up the stored URL without waiting for the next poll.
  const onPrCreated = useCallback(() => {
    if (selProj) void loadTasks(selProj, false);
  }, [selProj, loadTasks]);

  // ---------- actions ----------
  const selectProject = (id: string) => { setSelProj(id); setSelTask(null); setView("workspace"); };
  // Open the coordinator chat. Its one task is selected with it, so the
  // session pane has something to show without a task list.
  const selectCoordinator = () => {
    const c = coord.coordinator;
    if (!c) return;
    setSelProj(c.project_id);
    setSelTask(c.task.id);
    setView("workspace");
  };
  // Start a task from its card in the coordinator chat without leaving the chat.
  const startSuggestionInPlace = async (id: string) => {
    await jsend(`/api/coordinator/start/${id}`, "POST");
  };
  // The project list: the workspace's first column on desktop, its own pane on a phone (no project selected).
  const showProjectList = () => {
    if (window.matchMedia("(max-width: 760px)").matches) { setSelProj(null); setSelTask(null); }
    setView("workspace");
  };

  // Jump straight to a specific task in any project: the Work Center's row
  // action and a notification click. Setting selProj fires the load-tasks effect with selectFirst=false
  // (useEffect on selProj), so it won't clobber the selTask set here.
  // navEpoch bumps on every jump, including one to the already-selected task:
  // the mobile shell watches selTask changes to snap its tab bar back to the
  // board, and a jump that changes nothing (you were in that chat, then went
  // to Services) would otherwise leave the screen where it is, looking like the
  // tap did nothing.
  const [navEpoch, setNavEpoch] = useState(0);
  const goToTask = (projectId: string, taskId: string) => {
    setView("workspace");
    setSelProj(projectId);
    setSelTask(taskId);
    setNavEpoch((e) => e + 1);
  };

  // Clicking a browser notification. A window event instead of a prop because
  // the channel hook runs above this definition, same pattern as calandria:runbooks.
  useEffect(() => {
    const onGoto = (e: Event) => {
      const { projectId, taskId } = (e as CustomEvent<{ projectId: string; taskId: string }>).detail;
      if (taskId) goToTask(projectId, taskId);
    };
    window.addEventListener("calandria:goto-task", onGoto);
    return () => window.removeEventListener("calandria:goto-task", onGoto);
    // goToTask is re-created each render but only calls setState, so binding
    // the first instance is safe and keeps the listener stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // A click on a PUSHED notification arrives from the service worker as a
  // message, not a window event; this relays it onto calandria:goto-task above and
  // re-registers this browser's push subscription once per load (usePush.ts).
  usePushRelay();

  const clearSession = useCallback(async (taskId: string) => {
    const t = tasks.find((x) => x.id === taskId);
    if (!t || running.has(taskId) || !t.started) return;
    setTaskRunning(taskId, true);
    try {
      const { summary } = await jsend<{ summary: string }>(`/api/tasks/${taskId}/clear`, "POST");
      appendMsg(taskId, { id: `sb-${Date.now()}`, role: "session_break", content: summary, generation: t.generation });
      const fresh = await jget<TaskRow>(`/api/tasks/${taskId}`);
      setTasks((prev) => prev.map((x) => (x.id === taskId ? { ...x, ...fresh } : x)));
    } finally {
      setTaskRunning(taskId, false);
    }
    // Spin up the fresh window; its injected context carries task metadata + summary.
    runTurn(taskId, "", true);
  }, [tasks, running, runTurn, appendMsg]);

  // Cheap local patch: a mutation just took a task out of the "needs you" set,
  // so drop it from its project's badge now instead of waiting for the SSE
  // roundtrip (the published lifecycle event re-syncs the exact count moments
  // later; the Work Center snapshot is the pill's source and refetches on the
  // same event).
  const decAwaiting = (t: TaskRow) =>
    setProjects((prev) => prev.map((p) => (p.id === t.project_id ? { ...p, awaiting_count: Math.max(0, p.awaiting_count - 1) } : p)));

  // ---------- snoozing (see ./snooze.ts for the model) ----------
  //
  // Both writes are ordinary PATCHes, so the `task_edited` they publish carries
  // the project's recomputed awaiting count and re-syncs every other tab's
  // badge for free: a snoozed task drops out of the "needs you" surfaces
  // server-side, and reappears in them when it wakes.
  const snoozeTask = async (id: string, until: number) => {
    const fresh = await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", { snoozed_until: until });
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, ...fresh } : x)));
  };
  // "Wake it now" sends unsnooze:true and lets the server resolve the deadline:
  // it is compared against SQLite's `now` in the needs-you predicate, so a
  // browser running fast would otherwise write a future timestamp and leave
  // the task it just woke hidden from the pill until the skew elapsed.
  const unsnoozeTask = async (id: string) => {
    const fresh = await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", { unsnooze: true });
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, ...fresh } : x)));
  };

  // "I've read it" for a clean unattended run: the ran-clean group's one verb
  // (issue #28). It's a plain status write because that is exactly what clears
  // the mark server-side: the state has no third resting place to fall back
  // into, and clearing the flag alone would drop the task straight back into
  // the undifferentiated "In progress" pile it was lifted out of. Takes an id
  // instead of acting on the selection: the button lives on the card, and
  // acknowledging a run you can see is not the same as opening it.
  const ackRun = async (id: string) => {
    const fresh = await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", { status: "done" });
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, ...fresh } : x)));
  };

  // ---------- queued start (see ./queuedStart.ts; the sweep is lib/deferredStart.ts) ----------
  //
  // "Start at the usage-window reset": one deadline on the row, set from the
  // reset the plan meter reports and cleared with 0. The launch itself is the
  // server's, arriving here as ordinary turn events plus a task_edited.
  const queueStart = async (id: string, at: number) => {
    const fresh = await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", { start_at: at });
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, ...fresh } : x)));
  };
  const cancelQueuedStart = async (id: string) => {
    const fresh = await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", { start_at: 0 });
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, ...fresh } : x)));
  };

  /**
   * The wake timer. A deadline passing writes nothing: a snooze decays by
   * being compared against the clock, so it survives the app being closed.
   * The one thing the client owes the user is a re-render at the moment the
   * card should move. One timeout set to the soonest deadline does that for
   * the whole board; polling every task on an interval would be the same
   * answer recomputed continuously.
   *
   * `wakeTick` is in the deps as well as `tasks` so the next deadline is armed
   * after this one fires (nothing else changes, so the effect wouldn't re-run).
   * It terminates: the task that just woke no longer matches nextWake, and an
   * empty answer arms nothing at all.
   */
  const [wakeTick, setWakeTick] = useState(0);
  useEffect(() => {
    const at = nextWake(tasks);
    if (at === null) return;
    // The second of slack guarantees the predicates read "awake" when the
    // re-render lands, instead of racing the deadline by a millisecond.
    const timer = setTimeout(() => {
      setWakeTick((n) => n + 1);
      // The awaiting counts were computed server-side against a deadline that
      // has only just passed, and no write means no event to carry the new
      // ones, so they'd otherwise stay stale here. Re-read them.
      jget<ProjectRow[]>("/api/projects").then(setProjects).catch(() => {});
    }, Math.max(0, at - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [tasks, wakeTick]);

  /**
   * The "was snoozed" chip is an unread marker, not history: it exists to
   * explain why a card the user didn't expect is back in its old category.
   * Opening the task IS the acknowledgement, so selecting it clears the column
   * to 0. Guarded by a ref because the effect re-runs on the optimistic patch
   * that lands before the response does.
   */
  const clearingSnooze = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!task || !wasSnoozed(task) || clearingSnooze.current.has(task.id)) return;
    const id = task.id;
    clearingSnooze.current.add(id);
    jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", { snoozed_until: 0 })
      .then((fresh) => setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, ...fresh } : x))))
      .catch(() => {})
      .finally(() => clearingSnooze.current.delete(id));
  }, [task]);

  const setStatus = async (s: Status) => {
    if (!task) return;
    const wasAwaiting = isAwaiting(task);
    const fresh = await jsend<TaskRow>(`/api/tasks/${task.id}`, "PATCH", { status: s });
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...fresh } : x)));
    // The server clears awaiting_input on a manual status change.
    if (wasAwaiting) decAwaiting(task);
  };
  const setPriority = async (p: Priority) => {
    if (!task) return;
    const fresh = await jsend<TaskRow>(`/api/tasks/${task.id}`, "PATCH", { priority: p });
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...fresh } : x)));
  };
  // Persists a ModelPickerValue in one PATCH: model and provider_id always,
  // agent only when it actually changed and the task hasn't started, since
  // PATCH /api/tasks/[id] refuses ANY `agent` key once started=1 or running=1
  // (the session's driver is fixed for its lifetime), even one that names the
  // task's own current agent.
  const setModel = async (v: { agent?: string | null; provider_id: string | null; model: string | null }) => {
    if (!task) return;
    const body: Record<string, unknown> = { model: v.model, provider_id: v.provider_id };
    if (v.agent && v.agent !== task.agent && task.started !== 1 && task.running !== 1) body.agent = v.agent;
    const fresh = await jsend<TaskRow>(`/api/tasks/${task.id}`, "PATCH", body);
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...fresh } : x)));
  };
  const setReasoning = async (r: string | null) => {
    if (!task) return;
    const fresh = await jsend<TaskRow>(`/api/tasks/${task.id}`, "PATCH", { reasoning: r });
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...fresh } : x)));
  };
  const setPermission = async (p: string | null) => {
    if (!task) return;
    const fresh = await jsend<TaskRow>(`/api/tasks/${task.id}`, "PATCH", { permission_mode: p });
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...fresh } : x)));
  };
  const setSandbox = async (s: string | null) => {
    if (!task) return;
    const fresh = await jsend<TaskRow>(`/api/tasks/${task.id}`, "PATCH", { sandbox_mode: s });
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...fresh } : x)));
  };
  // The task-start "Send saved project context" checkbox (TaskHero) persists
  // immediately so the flag is already on the row when the first turn launches.
  const setSendContext = async (v: boolean) => {
    if (!task) return;
    const fresh = await jsend<TaskRow>(`/api/tasks/${task.id}`, "PATCH", { send_context: v ? 1 : 0 });
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...fresh } : x)));
  };
  // "Start when unblocked" from the task's own start screen (TaskHero), the
  // same flag the edit dialog's checkbox writes. Offered there because that
  // screen is where you land when a blocked task is the one you wanted to work
  // on, and opening a modal to tick one box was the only way to say "go ahead
  // without me". The edges themselves are still the dialog's: this only decides
  // what happens when the last of them clears.
  const setAutoStart = async (v: boolean) => {
    if (!task) return;
    const fresh = await jsend<TaskRow>(`/api/tasks/${task.id}`, "PATCH", { auto_start: v ? 1 : 0 });
    setTasks((prev) => prev.map((x) => (x.id === task.id ? { ...x, ...fresh } : x)));
  };

  /**
   * Dispatch a runbook straight from ⌘K, with no sheet.
   *
   * The sheet exists for the run you want to tweak; the palette exists for the
   * run you want now, and interposing a dialog on the accelerator path would
   * defeat its purpose. Everything the sheet would ask is already saved on the
   * runbook.
   *
   * A failure has nowhere to render here: the palette has closed, and the user
   * may be deep in another task's session. So it goes to the project home,
   * where the Runbooks card owns an error slot and the offending recipe is
   * right there to fix. That is also where a half-minted task (the launch
   * failed, the row exists) is reachable from.
   */
  const runRunbook = useCallback(async (id: string) => {
    const projectId = selProjRef.current;
    try {
      const { task } = await jsend<{ task: TaskRow }>(`/api/runbooks/${id}/run`, "POST", {});
      if (projectId) await loadTasks(projectId, false);
      setSelTask(task.id);
    } catch (e) {
      if (projectId) {
        setSelTask(null);
        setHomeProj(projectId);
        window.dispatchEvent(new CustomEvent("calandria:runbook-error", {
          detail: { projectId, message: e instanceof Error ? e.message : String(e) },
        }));
      }
    }
  }, [loadTasks]);

  const createTask = async (input: { title: string; desc: string; priority: Priority; agent: string; startNow: boolean; sendContext: boolean; depends_on: string[]; auto_start: boolean; model: string | null; provider_id: string | null; reasoning: string | null; permission_mode: string | null; sandbox_mode: string | null; tag_ids: string[]; attachments: string[] }) => {
    if (!project) return;
    // model, provider_id, reasoning and permission_mode go in the create call, since `startNow` below
    // launches the first turn, and either applied as a follow-up PATCH would
    // miss the very turn the user picked it for. The tags ride the create too,
    // so the first turn's context (phase 2 of the tags spec) sees them.
    const t = await jsend<TaskRow>("/api/tasks", "POST", { project_id: project.id, title: input.title, description: input.desc, priority: input.priority, agent: input.agent, send_context: input.sendContext, ...(input.model ? { model: input.model } : {}), ...(input.provider_id ? { provider_id: input.provider_id } : {}), reasoning: input.reasoning, ...(input.permission_mode ? { permission_mode: input.permission_mode } : {}), ...(input.sandbox_mode ? { sandbox_mode: input.sandbox_mode } : {}), tag_ids: input.tag_ids, attachments: input.attachments });
    // Dependencies (and the auto-start opt-in that rides on them) are an
    // edit-after-create step (the task id doesn't exist until now).
    if (input.depends_on.length) await jsend(`/api/tasks/${t.id}`, "PATCH", { depends_on: input.depends_on, auto_start: input.auto_start ? 1 : 0 });
    await loadTasks(project.id, false);
    setSelTask(t.id);
    setModal(null);
    if (input.startNow) runTurn(t.id, "", true);
  };

  // A board drop: re-status the dragged task, optimistically. The board's
  // columns are statuses, so a drop between them is the whole write; there is
  // no manual order to persist alongside it any more (listTasks sorts by
  // recency), which is why a drop within one column is a no-op the board
  // never calls this for. A failure reloads server truth.
  const moveTask = useCallback(async (id: string, patch: TaskMovePatch) => {
    if (!Object.keys(patch).length) return;
    // Mirror the server: a manual status change clears the "your turn" flag.
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch, awaiting_input: patch.status ? 0 : t.awaiting_input } : t)));
    try {
      const fresh = await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", patch);
      setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, ...fresh } : x)));
    } catch {
      if (selProjRef.current) void loadTasks(selProjRef.current, false);
    }
  }, [loadTasks]);

  // Mint a tag from the edit/new-task dialogs' "New tag…": name only;
  // description and color come later from the tag strip. Rejects on a name
  // collision (409), which the field shows. The tags_changed echo refetches
  // the list; the row is added here too so the field can select it before
  // that lands.
  const createTag = useCallback(async (name: string): Promise<TagRow> => {
    if (!selProjRef.current) throw new Error("no project selected");
    const g = await jsend<TagRow>(`/api/projects/${selProjRef.current}/tags`, "POST", { name });
    setTags((prev) => (prev.some((x) => x.id === g.id) ? prev : [...prev, g]));
    return g;
  }, []);

  // Add or remove a set of tags across a whole selection: the selection bar's
  // Tags…. Not a replace: a mixed selection rarely shares tags, so a "set"
  // operation would strip whatever each row already carried that wasn't in
  // the picked set, with no indication anything was removed. One request, one
  // transaction; the server's tags_changed echo refetches the tray, but the
  // rows are patched here too so the badges land with the modal closing
  // instead of a beat later.
  const tagTasks = useCallback(async (ids: string[], tagIds: string[], mode: "add" | "remove") => {
    const { changed } = await jsend<{ changed: string[] }>("/api/tasks/tags", "POST", { ids, [mode]: tagIds });
    const set = new Set(changed);
    setTasks((prev) => prev.map((t) => {
      if (!set.has(t.id)) return t;
      const next = mode === "add"
        ? [...new Set([...t.tag_ids, ...tagIds])]
        : t.tag_ids.filter((id) => !tagIds.includes(id));
      return { ...t, tag_ids: next };
    }));
  }, []);

  // `action` is the edit dialog's Add / Start: the same write, plus accepting
  // the task out of the suggestions tray (`suggested: 0`) and, for "start",
  // launching its first turn. One PATCH carries both, so a sharpened brief and
  // the decision it led to can't half-apply, and the route's revive branch
  // clears a withdrawal (reason + cancelled status) for free.
  const saveTask = async (
    id: string,
    patch: { title: string; description: string; priority: Priority; agent?: string; model: string | null; provider_id: string | null; reasoning: string | null; depends_on: string[]; auto_start: boolean; tag_ids: string[] },
    action?: SaveAction,
  ) => {
    const fresh = await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", {
      ...patch,
      auto_start: patch.auto_start ? 1 : 0,
      ...(action ? { suggested: 0 } : {}),
    });
    setTasks((prev) => prev.map((x) => (x.id === id ? { ...x, ...fresh } : x)));
    setEditId(null);
    if (action === "start") {
      setSelTask(id);
      runTurn(id, "", true);
    }
  };

  // Re-parent a misfiled task. Every dependency edge touching it is dropped,
  // since edges can't span projects. The row leaves this project's list right
  // away; the published tasks_moved event re-syncs every other tab. Rejects on
  // refusal, and the modal shows why.
  //
  // A started task carries a worktree cut from the old project's repo, so it
  // moves only with `discardWorktree`: the server tears that checkout down and
  // the next turn cuts a fresh one from the destination. `discardUnsafe` is the
  // second answer, needed only when the worktree holds work removing it would
  // lose. The modal asks for it after naming what that work is.
  const moveTaskToProject = async (id: string, projectId: string, opts?: { discardWorktree?: boolean; discardUnsafe?: boolean }) => {
    await jsend<TaskRow>(`/api/tasks/${id}/move`, "POST", {
      project_id: projectId,
      ...(opts?.discardWorktree ? { discard_worktree: true } : {}),
      ...(opts?.discardUnsafe ? { discard_unsafe: true } : {}),
    });
    setTasks((prev) => prev.filter((x) => x.id !== id));
    setEditId(null);
    setSelTask((cur) => (cur === id ? null : cur));
    // Both projects' task counts changed; the badge sums come from the server.
    jget<ProjectRow[]>("/api/projects").then(setProjects).catch(() => {});
  };

  // Re-parent a whole selection at once: the bulk sibling of the above, and
  // the reason the batch endpoint exists: one request, one transaction, one
  // task_moved event for every other tab. Unlike the single move it does not
  // reject on a refusal; a task that couldn't move comes back in `skipped` and
  // stays where it is, so the caller can report it and keep it selected.
  //
  // `discard` carries the ids whose worktree the user ticked, and `discardUnsafe`
  // those whose unsaved work they were shown by name, per task, because that's
  // how the answers were given.
  const moveTasksToProject = async (
    ids: string[],
    projectId: string,
    opts?: { discard?: string[]; discardUnsafe?: string[] }
  ): Promise<BulkMoveResult> => {
    const res = await jsend<BulkMoveResult>("/api/tasks/move", "POST", {
      ids,
      project_id: projectId,
      ...(opts?.discard?.length ? { discard_worktree: opts.discard } : {}),
      ...(opts?.discardUnsafe?.length ? { discard_unsafe: opts.discardUnsafe } : {}),
    });
    const gone = new Set(res.moved);
    setTasks((prev) => prev.filter((x) => !gone.has(x.id)));
    setSelTask((cur) => (cur && gone.has(cur) ? null : cur));
    // Both projects' task counts changed; the badge sums come from the server.
    if (res.moved.length) jget<ProjectRow[]>("/api/projects").then(setProjects).catch(() => {});
    return res;
  };

  // Hard-deletes the task (and its worktree/branch server-side), closes the edit
  // modal, and drops it from the selection if it was the one being viewed.
  const removeTask = async (id: string) => {
    const t = tasks.find((x) => x.id === id);
    await jsend(`/api/tasks/${id}`, "DELETE");
    setTasks((prev) => prev.filter((x) => x.id !== id));
    // A deleted task can no longer need you; the task_deleted event confirms
    // with the server-recomputed count moments later.
    if (t && isAwaiting(t)) decAwaiting(t);
    setEditId(null);
    setSelTask((cur) => (cur === id ? null : cur));
  };

  // Accept, then run: two calls, and the first is not undone if the second is
  // refused. `POST /api/tasks/[id]/messages` 409s a blocked first turn
  // (PR #139), so the callers gate on `blockedNote()` and never offer Start for
  // a suggestion whose blockers are open. A stale tab that gets through anyway
  // lands the 409's "Blocked until …" on the transcript it just navigated to,
  // with the task accepted onto the board: the wrong half of a Start, but a
  // visible one, and Add is where it would have ended up regardless.
  const startSuggestion = async (id: string) => {
    await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", { suggested: 0 });
    if (selProj) await loadTasks(selProj, false);
    setSelTask(id);
    runTurn(id, "", true);
  };
  const acceptSuggestion = async (id: string) => {
    await jsend<TaskRow>(`/api/tasks/${id}`, "PATCH", { suggested: 0 });
    if (selProj) await loadTasks(selProj, false);
  };
  const dismissSuggestion = async (id: string) => {
    await jsend(`/api/tasks/${id}`, "DELETE");
    if (selProj) await loadTasks(selProj, false);
  };

  const saveContext = async (patch: { name: string; context: string; send_context: number; repo_path: string; branch: string; landing_mode: LandingMode; auto_reclaim: number; background_fetch: number; coordinator_access?: number; dev_command: string; setup_command: string; test_command: string; default_provider_id: string | null; gateway_max_budget: number | null; gateway_key_duration: string; gateway_mcp: string[] }) => {
    if (!project) return;
    await jsend(`/api/projects/${project.id}`, "PATCH", patch);
    const ps = await jget<ProjectRow[]>("/api/projects");
    setProjects(ps);
    setModal(null);
  };
  const createProject = async (input: { name: string; sub: string; color: string; context: string; repo_path: string; branch?: string; landing_mode?: LandingMode }) => {
    const p = await jsend<ProjectRow>("/api/projects", "POST", input);
    const ps = await jget<ProjectRow[]>("/api/projects");
    setProjects(ps);
    setSelProj(p.id);
    setSelTask(null);
    setModal(null);
  };
  const reorderProjects = useCallback((ids: string[]) => {
    // Optimistically reorder, then persist. On failure, reload from server.
    // `ids` covers only the active list; deprecated projects keep their order.
    setProjects((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p]));
      const reordered = ids.map((id) => byId.get(id)).filter((p): p is ProjectRow => !!p);
      const untouched = prev.filter((p) => !ids.includes(p.id));
      return [...reordered, ...untouched];
    });
    jsend("/api/projects/reorder", "POST", { ids }).catch(() => {
      jget<ProjectRow[]>("/api/projects").then(setProjects);
    });
  }, []);
  const removeProject = async (id: string) => {
    await jsend(`/api/projects/${id}`, "DELETE");
    const ps = await jget<ProjectRow[]>("/api/projects");
    setProjects(ps);
    setModal(null);
    if (selProj === id) { setSelProj(ps.find((p) => !p.deprecated)?.id ?? null); setSelTask(null); }
  };
  const setDeprecated = async (id: string, deprecated: boolean) => {
    await jsend(`/api/projects/${id}`, "PATCH", { deprecated: deprecated ? 1 : 0 });
    const ps = await jget<ProjectRow[]>("/api/projects");
    setProjects(ps);
    setModal(null);
    // Leaving a project that just got hidden: fall back to the first active one.
    if (deprecated && selProj === id) { setSelProj(ps.find((p) => !p.deprecated)?.id ?? null); setSelTask(null); }
    // Restoring: jump straight into the project so you can build on it again.
    if (!deprecated) { setSelProj(id); setSelTask(null); }
  };

  // Restore run defaults to built-ins: clear every server-backed default_* key
  // (agent-scoped and legacy) plus the reset of client-only settings. The list
  // must stay in step with what SettingsView's `isDefault` considers non-default:
  // a key that enables the Reset button but isn't cleared here makes the click
  // do nothing and leaves the button lit.
  const RESET_KEYS = new Set([
    "utility_agent", "background_jobs", "recap_mode",
    "notifications", "notify_awaiting_input", "notify_turn_failed", "notify_schedule_failed",
    "notify_queued_start", "notify_queued_start_skipped",
  ]);
  const resetSettings = () => {
    setSettings(DEFAULT_SETTINGS);
    for (const key of Object.keys(appDefaults)) {
      if (key.startsWith("default_") || RESET_KEYS.has(key)) void setAppDefault(key, null);
    }
  };

  // Set a project's default agent for new tasks (persisted; existing tasks keep
  // the agent they were created with).
  const setProjectDefaultAgent = async (agent: string) => {
    if (!project) return;
    await jsend(`/api/projects/${project.id}`, "PATCH", { default_agent: agent });
    setProjects((prev) => prev.map((p) => (p.id === project.id ? { ...p, default_agent: agent } : p)));
  };

  return {
    // state + derived
    booted, bootError, retryBoot: boot, tasksLoading, transcriptLoading,
    projects, activeProjects, deprecatedProjects, selProj, setSelProj, project,
    tasks, realTasks, suggested, selTask, task, messages, running, runbooks, tags, sparklines,
    blockedBy,
    modal, setModal, editId, setEditId, view, setView, taskView, setTaskView,
    appearance, setAppearance, appearanceOpen, setAppearanceOpen,
    settings, setSetting, appDefaults, setAppDefault, setAppDefaultMany, agents, refreshAgents, brokenAgents,
    onboarding, wizardOpen, finishWizard, rerunOnboarding, nudge, setNudge, onMerged, onPrCreated, baseBranchTick,
    layout, setLayout, recaps,
    termOpen, setTermOpen, termMounted, setTermMounted, termHeight, setTermHeight,
    servicesOpen, setServicesOpen, servicesMounted, setServicesMounted, servicesHeight, setServicesHeight,
    // actions
    projectHome, setSelTask, showProjectHome, setProjectHome, goBack, fetchRecap, runTurn, answerQuestion, decidePermission, stopTurn, cancelQueued, resolveConflictsWithAI, fixCi,
    selectProject, selectCoordinator, startSuggestionInPlace, coord, showProjectList, goToTask, navEpoch, clearSession, setStatus, setPriority, setModel, snoozeTask, unsnoozeTask, ackRun, queueStart, cancelQueuedStart,
    setReasoning, setPermission, setSandbox, setSendContext, setAutoStart, createTask, createTag, tagTasks, runRunbook, saveTask, removeTask, moveTask, moveTaskToProject, moveTasksToProject, startSuggestion, acceptSuggestion,
    dismissSuggestion, saveContext, createProject, reorderProjects, removeProject, setDeprecated,
    resetSettings, setProjectDefaultAgent,
  };
}
