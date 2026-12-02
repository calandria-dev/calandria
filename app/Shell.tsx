"use client";

import { useState, useEffect, useMemo, useRef, useCallback, useSyncExternalStore } from "react";
import { Icon } from "./icons";
import { Logo } from "./Logo";
import { TerminalView, type TermApi } from "./Terminal";
import { PROJ_W, TASK_W, DEFAULT_LAYOUT, AUTO_COLLAPSE_BELOW } from "./shell/types";
import { INITIAL_POLICY, applyShed, applyOverride, isCollapsed, shedLabel, type Col, type CollapsePolicy } from "./shell/collapsePolicy";
import { useShell } from "./shell/useShell";
import { ProjectsColumn } from "./shell/ProjectsColumn";
import { TasksColumn } from "./shell/TasksColumn";
import { BoardWorkspace } from "./shell/TaskBoard";
import { SessionView } from "./shell/SessionView";
import { ProjectLanding } from "./shell/ProjectLanding";
import { selectOneTag } from "./shell/TagChips";
import { SettingsView } from "./shell/SettingsView";
import { InsightsView } from "./shell/InsightsView";
import { UpdatePill } from "./shell/UpdatePill";
import { useUpdates } from "./shell/useUpdates";
import { AppearancePanel } from "./shell/AppearancePanel";
import { ColResize, ColRail, TerminalDrawer, BootSkeleton } from "./shell/Layout";
import { taskKeyAction, stepTask } from "./shell/taskKeys";
import { ServicesDrawer, ServicesPane } from "./shell/Services";
import { clientFeatures } from "@/lib/features";
import { NewTaskModal, EditTaskModal, MoveTasksModal, TagTasksModal, ContextModal, NewProjectModal, SessionsModal } from "./shell/modals";
import { OnboardingWizard } from "./shell/OnboardingWizard";
import { AgentNudge, AgentAuthBanner } from "./shell/AgentConnect";
import { WelcomeCoach, WelcomeNudge } from "./shell/Welcome";
import { WorkCenterPill, WorkCenterSurface, newWcViewState, type WcOpen } from "./shell/WorkCenter";
import { useWorkCenter } from "./shell/useWorkCenter";
import { countView, isStale } from "./shell/workCenterModel";
import { pushWorkCenterDestination, type WcReturn } from "./shell/navHistory";
import { UsageChip } from "./shell/PlanUsage";
import { CommandPalette, type PaletteCommand } from "./shell/CommandPalette";
import { MobileTabBar, type MobileTabId } from "./shell/MobileTabBar";
import { isMacDesktopShell } from "./shell/useNotifications";
import { terminalShouldSuspend } from "./shell/lifecycle";
import { useViewportInsets } from "./shell/useViewportInsets";

// Below this width the three columns can't coexist, so the workspace collapses to
// one pane at a time (projects -> tasks -> session) with back affordances. matchMedia
// keeps it in sync with rotation/resize. SSR renders the desktop layout (false), and
// the effect corrects on mount. Selection state alone drives which pane shows.
const MOBILE_QUERY = "(max-width: 760px)";
// The OS dark preference. Both the server snapshot and the first client render
// say dark (the <html> default); a light OS re-renders after hydration.
const DARK_QUERY = "(prefers-color-scheme: dark)";
function useSystemDark(): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mq = window.matchMedia?.(DARK_QUERY);
      mq?.addEventListener("change", notify);
      return () => mq?.removeEventListener("change", notify);
    },
    () => window.matchMedia?.(DARK_QUERY).matches ?? true,
    () => true,
  );
}

function useIsMobile() {
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const sync = () => setMobile(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return mobile;
}

// On macOS the desktop shell hides the native title bar, so the app's own
// titlebar inherits both of its jobs: leaving room for the traffic lights that
// float over its top-left corner, and being the thing you drag the window by.
// Both are CSS; this only decides whether to ask for them.
//
// Same SSR contract as useIsMobile: the server renders the browser layout
// (false) and the effect corrects on mount, since the UA this depends on is a
// fact about the client and one server serves both (see isMacDesktopShell).
function useMacDesktopChrome() {
  const [macChrome, setMacChrome] = useState(false);
  useEffect(() => setMacChrome(isMacDesktopShell(navigator.userAgent)), []);
  return macChrome;
}

// Which side columns the window is too narrow to keep open, per
// AUTO_COLLAPSE_BELOW, together with the spines' "show it anyway" overrides,
// held as one value since an override is only good at the shed set it was
// granted under (collapsePolicy.ts has the why). Same matchMedia contract as
// useIsMobile: SSR renders the full-width layout (nothing shed) and the effect
// corrects on mount, so the first paint never disagrees with the server. Below
// 760px it stops mattering: the phone layout mounts one pane at a time and
// none of these coexist.
function useAutoCollapse(): { policy: CollapsePolicy; override: (col: Col, open: boolean) => void } {
  const [policy, setPolicy] = useState<CollapsePolicy>(INITIAL_POLICY);
  useEffect(() => {
    const qs: Record<Col, MediaQueryList> = {
      proj: window.matchMedia(`(max-width:${AUTO_COLLAPSE_BELOW.proj - 1}px)`),
      task: window.matchMedia(`(max-width:${AUTO_COLLAPSE_BELOW.task - 1}px)`),
      rail: window.matchMedia(`(max-width:${AUTO_COLLAPSE_BELOW.rail - 1}px)`),
    };
    // Functional, so two change events that land in one batch each apply in
    // turn and each drops the overrides. The intermediate shed set is never
    // rendered and doesn't need to be.
    const sync = () => setPolicy((p) => applyShed(p, { proj: qs.proj.matches, task: qs.task.matches, rail: qs.rail.matches }));
    sync();
    for (const mq of Object.values(qs)) mq.addEventListener("change", sync);
    return () => { for (const mq of Object.values(qs)) mq.removeEventListener("change", sync); };
  }, []);
  const override = useCallback((col: Col, open: boolean) => setPolicy((p) => applyOverride(p, col, open)), []);
  return { policy, override };
}

// Phone terminal: a full-screen sheet (vs. the cramped desktop bottom-drawer) so
// output is legible. It's a read-mostly surface: glancing at a dev server,
// reading an error, pasting the Claude login code, tapping the OAuth URL, not a
// place to hand-type code, so input is just the few buttons people need.
function MobileTerminalSheet({ cwd, port, visible, onClose }: { cwd: string; port?: number; visible: boolean; onClose: () => void }) {
  const [epoch, setEpoch] = useState(0);   // bump for a fresh shell
  const [fontSize, setFontSize] = useState(13);
  const apiRef = useRef<TermApi | null>(null);
  const sheetRef = useRef<HTMLDivElement>(null);

  // Pin the sheet to the *visual* viewport, so the on-screen keyboard pushes
  // the button-bar and output up instead of covering them. visualViewport
  // shrinks when the keyboard opens; falls back to 100% when it's unavailable.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv || !visible) return;
    const apply = () => { if (sheetRef.current) sheetRef.current.style.height = `${vv.height}px`; };
    apply();
    vv.addEventListener("resize", apply);
    vv.addEventListener("scroll", apply);
    return () => { vv.removeEventListener("resize", apply); vv.removeEventListener("scroll", apply); };
  }, [visible]);

  // A hidden sheet holds a shell, an xterm buffer and a WebSocket for nobody.
  // iOS drops the socket during a background anyway, so what it would keep is
  // a dead buffer. Tear it down when the page goes to the background while the
  // sheet is hidden (lifecycle.ts has the decision); the next open spawns a
  // fresh shell. A sheet the user is looking at is left alone.
  const [suspended, setSuspended] = useState(false);
  useEffect(() => {
    const onBackground = () => {
      const pageHidden = document.visibilityState === "hidden";
      if (terminalShouldSuspend({ mobile: true, sheetVisible: visible, pageHidden })) setSuspended(true);
    };
    document.addEventListener("visibilitychange", onBackground);
    window.addEventListener("pagehide", onBackground);
    return () => {
      document.removeEventListener("visibilitychange", onBackground);
      window.removeEventListener("pagehide", onBackground);
    };
  }, [visible]);
  useEffect(() => { if (visible) setSuspended(false); }, [visible]);

  // A sheet the user left open backgrounds with its socket alive, and iOS
  // closes it a few seconds in. It would come back showing "press Enter to
  // start a new shell", and on a build carrying WebKit 308073 that respawn
  // hangs at CONNECTING. Respawn on resume instead, which remounts the whole
  // terminal and so gives the retry a fresh xterm as well. Only when the
  // socket actually closed: a live shell (a long `npm run dev`, say) must
  // survive a glance at another app.
  const closedRef = useRef(false);
  useEffect(() => {
    if (!visible) return;
    const onResume = () => {
      if (document.visibilityState !== "visible" || !closedRef.current) return;
      closedRef.current = false;
      setEpoch((e) => e + 1);
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("pageshow", onResume);
    return () => {
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("pageshow", onResume);
    };
  }, [visible]);

  const send = (d: string) => apiRef.current?.send(d);
  const paste = async () => {
    try { const t = await navigator.clipboard.readText(); if (t) send(t); } catch { /* clipboard blocked, long-press paste still works */ }
  };

  return (
    <div ref={sheetRef} className={`mterm${visible ? "" : " hidden"}`}>
      <div className="mterm-bar">
        {Icon.terminal()}
        <span className="mterm-cwd">{cwd || "~ (no working dir)"}</span>
        <span style={{ flex: 1 }} />
        <button className="icon-btn" onClick={() => setFontSize((f) => Math.max(9, f - 1))} title="Smaller text" aria-label="Smaller text">A−</button>
        <button className="icon-btn" onClick={() => setFontSize((f) => Math.min(22, f + 1))} title="Larger text" aria-label="Larger text">A+</button>
        <button className="icon-btn" onClick={() => setEpoch((e) => e + 1)} title="Restart shell">{Icon.clear()}</button>
        <button className="icon-btn" onClick={onClose} title="Close terminal (the shell keeps running)">{Icon.x()}</button>
      </div>
      {suspended
        ? <div className="term-host" />
        : <TerminalView key={epoch} cwd={cwd} port={port} fontSize={fontSize}
            onReady={(api) => { apiRef.current = api; closedRef.current = false; }}
            onClosed={() => { closedRef.current = true; }} />}
      <div className="mterm-keys">
        <button className="mtk" onClick={paste}>Paste</button>
        <span style={{ flex: 1 }} />
        <button className="mtk" onClick={() => send("\x03")} title="Send Ctrl-C">Ctrl-C</button>
        <button className="mtk mtk-enter" onClick={() => send("\r")}>⏎ Enter</button>
      </div>
    </div>
  );
}

/** @param instanceName CALANDRIA_INSTANCE_NAME, or "" on an unnamed instance. */
export default function Shell({ instanceName = "" }: { instanceName?: string }) {
  const o = useShell();
  const { task, selProj, selTask, layout } = o;
  // The coordinator chat is selected like a project, and it has no board,
  // tray, services or terminal. `project` below is the project whose chrome
  // the shell draws, so it is null while that chat is open, and
  // `sessionProject` is what the session pane itself belongs to.
  const sessionProject = o.project;
  const coordinatorOpen = sessionProject?.kind === "coordinator";
  const project = coordinatorOpen ? null : sessionProject;
  const coordinator = o.coord.coordinator;
  // Tags by id, for the session header's badges (a task can carry several).
  // Looked up here because both SessionView mounts (list layout, board
  // slide-over) need it.
  const tagsById = useMemo(() => new Map(o.tags.map((t) => [t.id, t])), [o.tags]);
  const isMobile = useIsMobile();
  const macChrome = useMacDesktopChrome();
  // Keeps --kb-inset (the on-screen keyboard's overlap) on <html> and undoes
  // the document scroll WebKit applies to clear a focused field. Both are
  // things the phone layout cannot see from CSS; see shell/viewport.ts.
  useViewportInsets(isMobile);
  // One instance-wide fact, read once here and handed to the two places that
  // render it: the titlebar pill and the Updates field in Settings.
  const updates = useUpdates();

  // Auto-collapse: the shed set the window width implies, plus the columns the
  // user has re-opened from their spine in spite of it. The override is what
  // keeps the spine's button honest: without it, clicking "Show projects
  // panel" at 1024px would flip `layout.projCollapsed` and change nothing
  // visible. It is session-only: persisting it would carry a decision made at
  // one size into every later window. Instead it lives with the shed set it
  // was granted under and goes with it, so widening and re-narrowing starts
  // the policy over (collapsePolicy.ts). `layout` itself is never written by
  // the policy, only by the user's own collapse/expand clicks, which do
  // persist.
  const { policy: collapse, override } = useAutoCollapse();
  const projCollapsed = isCollapsed(collapse, "proj", layout.projCollapsed);
  const taskCollapsed = isCollapsed(collapse, "task", layout.taskCollapsed);
  const railCollapsed = isCollapsed(collapse, "rail", layout.railCollapsed);
  const setCollapsed = (col: Col, v: boolean) => {
    o.setLayout((l) => (col === "proj" ? { ...l, projCollapsed: v } : col === "task" ? { ...l, taskCollapsed: v } : { ...l, railCollapsed: v }));
    override(col, !v);
  };

  const features = clientFeatures();
  const systemDark = useSystemDark();
  // Resolves "system" against the OS preference for this quick toggle's icon/
  // label; clicking always pins an explicit mode (bypassing "system"), same as
  // the old binary theme field did. The full palette/mode picker lives in the
  // Appearance popover (AppearancePanel.tsx).
  const resolvedMode = o.appearance.mode === "system" ? (systemDark ? "dark" : "light") : o.appearance.mode;
  const isDark = resolvedMode !== "light";
  // Work Center: one snapshot reader for the pill, the popover, the phone Work
  // tab, the tab badge and the project badges. Its view state (selected row,
  // scroll, rows whose destination vanished) lives here so Back can restore it.
  const wc = useWorkCenter();
  const [wcOpen, setWcOpen] = useState(false);
  const wcView = useRef(newWcViewState());
  const pillRef = useRef<HTMLButtonElement>(null);
  const wcStale = isStale({ loading: wc.loading, error: wc.error, disconnected: wc.disconnected }, wc.snap);
  // Which Settings section to land on when opened programmatically (e.g. the
  // "connect another agent" nudge deep-links to Agents). undefined = default.
  const [settingsSection, setSettingsSection] = useState<string | undefined>();
  // An agent whose provider page Settings → Models opens on arrival (the Usage
  // Center's gear and Sign in). The nonce remounts Settings on every request,
  // so a second click reopens the page.
  const [settingsTarget, setSettingsTarget] = useState<{ agent: string; nonce: number } | undefined>();
  const openSettings = (sect?: string, agent?: string) => {
    setSettingsSection(sect);
    setSettingsTarget(agent ? { agent, nonce: Date.now() } : undefined);
    o.setView("settings");
  };
  const closeWc = useCallback((restoreFocus = true) => {
    setWcOpen(false);
    if (restoreFocus) requestAnimationFrame(() => pillRef.current?.focus());
  }, []);
  // Per-project needs-you badges come from the snapshot's canonical visible totals.
  const projectBadges = useMemo(() => {
    const m: Record<string, { value: number | null; known: number }> = {};
    for (const p of wc.snap?.projects ?? []) m[p.projectId] = p.summary.visibleNeedsYouTaskCount;
    return m;
  }, [wc.snap]);

  // Tab title names the selected project so parallel Calandria tabs are
  // tellable apart; bare "Calandria" (the SSR title) when none is selected.
  useEffect(() => {
    document.title = project ? `Calandria - ${project.name}` : "Calandria";
  }, [project]);

  // ⌘K / Ctrl-K command palette. Same flag as the top-bar omni button, so
  // re-enabling the feature turns on both the visual affordance and the shortcut.
  const [paletteOpen, setPaletteOpen] = useState(false);
  // Ids handed up by the task list's multi-select when "Move to project…" is
  // pressed. Held here because every modal is mounted by the shell; the column
  // keeps owning the selection itself, so a task the server refuses stays
  // picked when the modal closes.
  const [bulkMoveIds, setBulkMoveIds] = useState<string[] | null>(null);
  // The same shape for the selection bar's other verb: add/remove tags over a
  // whole selection (app/shell/modals TagTasksModal).
  const [bulkTagIds, setBulkTagIds] = useState<string[] | null>(null);
  const [clearRequest, setClearRequest] = useState<string | null>(null);
  useEffect(() => setClearRequest(null), [selTask]);
  const requestClear = (taskId: string) => setClearRequest(taskId);
  const confirmClear = () => {
    if (!clearRequest) return;
    const taskId = clearRequest;
    setClearRequest(null);
    void o.clearSession(taskId);
  };
  const omniEnabled = features.omniSearch && !isMobile;
  useEffect(() => {
    if (!omniEnabled) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [omniEnabled]);

  // Board mode (desktop): the board replaces BOTH the tasks column and the
  // session pane, owning everything right of the projects sidebar. On mobile
  // the board still renders inside the tasks pane (single-pane navigation).
  const boardMode = o.taskView === "board" && !isMobile && o.view === "workspace" && !!project;
  // The slide-over session panel opens only from an explicit card click. The
  // app's auto-selection paths (landing on a project picks its first task)
  // just highlight the card; they don't pop a panel over the board.
  const [boardPanel, setBoardPanel] = useState(false);
  const openBoardTask = (id: string) => { o.setSelTask(id); setBoardPanel(true); };
  const closeBoardPanel = () => { setBoardPanel(false); o.setSelTask(null); };
  const setTaskView = (v: "list" | "board") => {
    if (v === "board") setBoardPanel(false);
    o.setTaskView(v);
  };

  // ⌘⇧B: flip list/board (sticky, same pref the header toggles write).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setTaskView(o.taskView === "board" ? "list" : "board");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Esc closes the board's slide-over session panel (back to the full board).
  useEffect(() => {
    if (!boardMode || !task || !boardPanel) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !paletteOpen) { e.preventDefault(); closeBoardPanel(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Single-key task navigation (handoff States; app/shell/taskKeys.ts decides
  // which keydowns count). j/k walk the rendered task cards in DOM order,
  // which is the order on screen in both list and board, and move keyboard
  // focus there; the focused card handles its own Enter. List mode selects as
  // it moves, since a list row's selection is the open session. Desktop
  // workspace only, and never while a modal or the palette is up.
  const [diffRequest, setDiffRequest] = useState(0);
  // A Work Center review chip: SessionView brings the REVIEW tab (Review segment on phone) forward on this submission.
  const [reviewRequest, setReviewRequest] = useState<{ taskId: string; requestId: string | null; submissionId: string | null; n: number } | null>(null);
  useEffect(() => { setReviewRequest((r) => (r && r.taskId !== selTask ? null : r)); }, [selTask]);
  useEffect(() => {
    if (isMobile || o.view !== "workspace" || !project) return;
    if (o.modal || o.editId || paletteOpen || bulkMoveIds || bulkTagIds) return;
    const onKey = (e: KeyboardEvent) => {
      const action = taskKeyAction(e);
      if (!action) return;
      const cards = Array.from(document.querySelectorAll<HTMLElement>("[data-task-id]"));
      const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>("[data-task-id]")?.dataset.taskId ?? null;
      if (action === "next" || action === "prev") {
        const ids = cards.map((c) => c.dataset.taskId!);
        const id = stepTask(ids, focused ?? selTask, action === "next" ? 1 : -1);
        if (!id) return;
        e.preventDefault();
        const card = cards[ids.indexOf(id)];
        card.focus();
        card.scrollIntoView({ block: "nearest" });
        if (!boardMode) o.setSelTask(id);
      } else if (action === "open") {
        const id = focused ?? selTask;
        if (!id) return;
        e.preventDefault();
        if (boardMode) openBoardTask(id); else o.setSelTask(id);
      } else if (action === "terminal") {
        e.preventDefault();
        o.setTermMounted(true);
        o.setTermOpen(true);
      } else if (action === "diff") {
        const id = focused ?? selTask;
        if (!id) return;
        e.preventDefault();
        // A task opened here mounts a fresh rail, which starts on DIFF; the
        // bump covers the task already open, whose rail may sit on CONTEXT.
        if (boardMode) openBoardTask(id); else o.setSelTask(id);
        setCollapsed("rail", false);
        setDiffRequest((n) => n + 1);
      } else if (action === "new") {
        e.preventDefault();
        o.setModal("task");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // On a phone only one of these is mounted at a time; on desktop the same
  // elements sit side by side. Which pane shows is derived purely from the
  // selection state, so the titlebar "needs you" pill (which drives selection)
  // navigates correctly from any level.
  //
  // "project" is the phone's fourth level, added because ProjectLanding had no
  // mount point here at all: on desktop that pane IS "a project is open and no
  // task is selected", but on a phone that same state shows the task list, so
  // Runbooks, Schedules, the Tags card and the recap (every project-level
  // surface ProjectLanding hosts) were unreachable by construction. It's
  // entered by tapping the project name in the task list's header (the same
  // "Project home" control desktop has) and sits between the task list and
  // the session in the Back stack (navHistory.ts).
  const mobilePane: "projects" | "tasks" | "project" | "session" =
    coordinatorOpen && task ? "session" : !project ? "projects" : task ? "session" : o.projectHome ? "project" : "tasks";

  // Bottom tab bar (mobile only). Board reuses the drill-down above unchanged;
  // Services/Terminals are full-pane surfaces; Insights mirrors the existing
  // o.view toggle so the URL and the desktop chart icon stay in sync with it.
  const [mobileTab, setMobileTab] = useState<MobileTabId>("board");
  useEffect(() => { if (isMobile && o.view === "insights") setMobileTab("insights"); }, [isMobile, o.view]);
  // Programmatic navigation to a different task (NEED-YOU pill, notification
  // click, ⌘K) changes selTask without going through the tab bar. A tab left
  // on insights/diffs/terminals would otherwise swallow the drill-down with
  // the screen never moving, so snap back to the board, where the task is
  // visible.
  const prevSelTaskRef = useRef(selTask);
  useEffect(() => {
    if (isMobile && selTask && selTask !== prevSelTaskRef.current) setMobileTab("board");
    prevSelTaskRef.current = selTask;
  }, [isMobile, selTask]);
  // …and the selTask watch above can't see a jump to the task that's ALREADY
  // selected (needs-you row for the chat you left to look at Services), so every
  // goToTask also bumps navEpoch: an explicit "navigate somewhere" signal that
  // snaps the tab back to the board even when no selection changed.
  useEffect(() => {
    if (isMobile && o.navEpoch > 0) setMobileTab("board");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMobile, o.navEpoch]);
  // True while a session was opened from the phone Work tab: Back then returns
  // to that tab (with its row selected and scroll restored) instead of the board.
  const wcPhoneReturn = useRef(false);
  useEffect(() => {
    if (isMobile && !selTask && wcPhoneReturn.current) {
      wcPhoneReturn.current = false;
      setMobileTab("work");
    }
  }, [isMobile, selTask]);
  const selectMobileTab = (t: MobileTabId) => {
    wcPhoneReturn.current = false;
    // Re-tapping the ACTIVE Board tab from inside a task pops back to the
    // board root (the project's task list), the way a native tab bar pops
    // its stack. Deselecting is enough: mobile skips the desktop
    // auto-pick-first-task landing in useRecaps, and the URL/history trap
    // re-mirrors off the new selection. The project-home pane pops the same
    // way, to the same root.
    if (t === "board" && mobileTab === "board" && o.view === "workspace") {
      if (mobilePane === "session") { if (coordinatorOpen) o.showProjectList(); else o.setSelTask(null); return; }
      if (mobilePane === "project") { o.setProjectHome(false); return; }
    }
    setMobileTab(t);
    if (t === "insights") o.setView("insights");
    else if (o.view === "insights" || o.view === "settings") o.setView("workspace");
    if (t === "terminals") o.setTermMounted(true);
  };

  // Opening a Work Center destination: select the task's session, then scroll
  // the exact card into view and focus it. The transcript loads over its own
  // stream, so the card is looked up until it shows. A card that never appears
  // is gone ("resolved under you"): the row says so and the snapshot refetches.
  const anchorTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const anchorTo = useCallback((taskId: string, messageId: string) => {
    if (anchorTimer.current) clearInterval(anchorTimer.current);
    const started = Date.now();
    anchorTimer.current = setInterval(() => {
      const el = document.querySelector<HTMLElement>(`[data-message-id="${CSS.escape(messageId)}"]`);
      if (el) {
        clearInterval(anchorTimer.current!);
        anchorTimer.current = null;
        el.scrollIntoView({ block: "center" });
        el.focus({ preventScroll: true });
      } else if (Date.now() - started > 6000) {
        clearInterval(anchorTimer.current!);
        anchorTimer.current = null;
        wcView.current.resolved.add(taskId);
        wc.refresh();
      }
    }, 150);
  }, [wc]);
  useEffect(() => () => { if (anchorTimer.current) clearInterval(anchorTimer.current); }, []);
  const openFromWc = useCallback((t: WcOpen) => {
    if (isMobile) {
      wcPhoneReturn.current = true;
    } else {
      const ret: WcReturn = { proj: selProj, task: selTask, rowId: t.rowId, scrollTop: wcView.current.scrollTop, popoverOpen: true };
      pushWorkCenterDestination(window.history, window.location.href, ret);
      setWcOpen(false);
    }
    o.goToTask(t.projectId, t.taskId);
    if (t.surface === "review") setReviewRequest((r) => ({ taskId: t.taskId, requestId: t.reviewRequestId ?? null, submissionId: t.submissionId ?? null, n: (r?.n ?? 0) + 1 }));
    if (t.messageId && t.surface !== "transcript_end") anchorTo(t.taskId, t.messageId);
  }, [isMobile, selProj, selTask, o, anchorTo]);
  // Browser Back from a destination (usePrefs restored the selection): reopen the popover on the same row.
  useEffect(() => {
    const onBack = (e: Event) => {
      const r = (e as CustomEvent<WcReturn>).detail;
      wcView.current.selected = r.rowId;
      wcView.current.scrollTop = r.scrollTop;
      if (r.popoverOpen) setWcOpen(true);
    };
    window.addEventListener("calandria:wc-back", onBack);
    return () => window.removeEventListener("calandria:wc-back", onBack);
  }, []);

  const projectsColumn = (
    <ProjectsColumn
      mobile={isMobile}
      width={layout.projW} onCollapse={() => setCollapsed("proj", true)}
      projects={o.activeProjects} deprecated={o.deprecatedProjects} agents={o.agents.agents} selId={selProj} running={o.running} badges={projectBadges}
      onSelect={o.selectProject} onNew={() => o.setModal("project")} onOpenAppearance={() => o.setAppearanceOpen((t) => !t)}
      onReorder={o.reorderProjects} onRestore={(id) => o.setDeprecated(id, false)}
      settingsActive={o.view === "settings"} onOpenSettings={() => openSettings()}
      coordinator={coordinator && {
        name: coordinator.name, avatar: coordinator.avatar,
        running: o.running.has(coordinator.task.id), unread: o.coord.unread,
        selected: coordinatorOpen && o.view === "workspace",
      }}
      onSelectCoordinator={o.selectCoordinator}
    />
  );

  const tasksColumn = project && (
    <TasksColumn
      mobile={isMobile}
      onBack={isMobile ? o.goBack : undefined}
      width={layout.taskW}
      onCollapse={() => setCollapsed("task", true)}
      project={project} agents={o.agents} tasks={o.realTasks} suggested={o.suggested} tags={o.tags} selTaskId={selTask} running={o.running} blockedBy={o.blockedBy}
      sparklines={o.sparklines}
      loading={o.tasksLoading}
      view={o.taskView} onSetView={setTaskView} onMoveTask={o.moveTask}
      onSelectTask={o.setSelTask} onNewTask={() => o.setModal("task")} onEditContext={() => o.setModal("context")}
      onShowSessions={() => o.setModal("sessions")} onShowRecap={o.showProjectHome} onEditTask={o.setEditId}
      onStartSuggestion={o.startSuggestion} onAcceptSuggestion={o.acceptSuggestion} onDismissSuggestion={o.dismissSuggestion}
      onSnoozeTask={o.snoozeTask} onUnsnoozeTask={o.unsnoozeTask} onAckRun={o.ackRun} onStopTurn={o.stopTurn}
      onBulkMove={setBulkMoveIds}
      onBulkTag={setBulkTagIds}
      baseBranchTick={o.baseBranchTick}
    />
  );

  const sessionColumn = (
    <div className="col col-session">
      {project?.seeded === 1 && !isMobile && <WelcomeCoach />}
      <div className="session-body">
        {task && sessionProject ? (
          <SessionView
            key={task.id}
            collapseTools={o.settings.collapseToolUse ?? true}
            mobile={isMobile}
            onBack={isMobile ? (coordinatorOpen ? o.showProjectList : o.goBack) : undefined}
            coordinator={coordinatorOpen ? coordinator : null}
            onOpenTask={o.goToTask}
            project={sessionProject} task={task} tagsById={tagsById} agents={o.agents} messages={o.messages} running={o.running.has(task.id)} blockedBy={o.blockedBy.get(task.id)}
            transcriptLoading={o.transcriptLoading}
            onSend={(text) => o.runTurn(task.id, text, false)}
            onStart={() => o.runTurn(task.id, "", true)}
            onStop={() => o.stopTurn(task.id)}
            onClear={() => requestClear(task.id)} clearConfirming={clearRequest === task.id} onConfirmClear={confirmClear} onCancelClear={() => setClearRequest(null)} onEdit={() => o.setEditId(task.id)}
            onReconnect={() => openSettings("models")}
            onSetStatus={o.setStatus} onSetPriority={o.setPriority} onSetModel={o.setModel}
            onSetReasoning={o.setReasoning} onSetPermission={o.setPermission} onSetSandbox={o.setSandbox} onSetSendContext={o.setSendContext} onSetAutoStart={o.setAutoStart}
                onSnooze={(until) => o.snoozeTask(task.id, until)} onUnsnooze={() => o.unsnoozeTask(task.id)}
            onQueueStart={(at) => o.queueStart(task.id, at)} onCancelQueuedStart={() => o.cancelQueuedStart(task.id)}
            onResolveWithAI={o.resolveConflictsWithAI}
            onFixCi={o.fixCi}
            onMerged={o.onMerged}
            onPrCreated={o.onPrCreated}
            onAnswer={(askId, questions, answers) => o.answerQuestion(task.id, askId, questions, answers)}
            onDecidePermission={(permId, decision, note, kind, priv) => o.decidePermission(task.id, permId, decision, note, kind, priv)}
            onCancelQueued={(pendingId) => o.cancelQueued(task.id, pendingId)}
            onStartSuggestion={coordinatorOpen ? o.startSuggestionInPlace : o.startSuggestion} onAcceptSuggestion={o.acceptSuggestion} onDismissSuggestion={o.dismissSuggestion}
            railW={layout.railW}
            onRailWidth={(w) => o.setLayout((l) => ({ ...l, railW: w }))}
            onRailReset={() => o.setLayout((l) => ({ ...l, railW: DEFAULT_LAYOUT.railW }))}
            railCollapsed={railCollapsed}
            onRailCollapse={() => setCollapsed("rail", true)}
            onRailExpand={() => setCollapsed("rail", false)}
            diffRequest={diffRequest}
            reviewRequest={reviewRequest}
          />
        ) : project ? (
          <ProjectLanding
            project={project}
            projects={o.activeProjects}
            agents={o.agents}
            recap={o.recaps[project.id]}
            tags={o.tags}
            onSelectTag={(id) => selectOneTag(project.id, id)}
            onNewTask={() => o.setModal("task")}
            onRefreshRecap={() => o.fetchRecap(project.id, true)}
            onOpenTask={o.setSelTask}
          />
        ) : (
          <div className="empty void" style={{ margin: "auto" }}>
            <div className="e-ic"><Logo size={40} /></div>
            <div className="e-t">No task selected</div>
            <div className="e-s">Create a task to start an agent session{isMobile ? "." : <>, or press <kbd className="palette-kbd">n</kbd>.</>}</div>
          </div>
        )}
      </div>
      {/* Managed services: this bottom drawer is desktop only. A
          phone gets ServicesPane on its own Services tab instead, which is the
          same stream and the same routes in a shape that fits 390px: a list,
          then one service's log, rather than a pixel-height sheet with a
          mouse-drag resize handle and a list sitting beside its log pane.
          `.tb-actions` is `display:none` on a phone (globals.css), so the
          Services button that toggles this drawer isn't rendered there either. */}
      {project && features.services && o.servicesMounted && !isMobile && (
        <ServicesDrawer
          key={`svc-${project.id}`}
          projectId={project.id}
          hasConfig={!!(project.dev_command || project.setup_command || project.test_command)}
          visible={o.servicesOpen}
          height={o.servicesHeight}
          onClose={() => o.setServicesOpen(false)}
          onResize={o.setServicesHeight}
        />
      )}
      {/* Terminal: desktop only. A phone gets MobileTerminalSheet (mounted at
          the bottom of this file), a full-screen sheet with real text sizing
          and a Paste/Ctrl-C/Enter key row, plus its own Terminals tab. This
          bottom drawer is the cramped desktop form; mounting both would put
          two live shells in the same project. */}
      {project && o.termMounted && !isMobile && (
        <TerminalDrawer
          key={project.id}
          cwd={project.repo_path}
          taskDir={task?.worktree_path || undefined}
          taskTitle={task?.title}
          port={project.port}
          visible={o.termOpen}
          height={o.termHeight}
          onClose={() => o.setTermOpen(false)}
          onResize={o.setTermHeight}
        />
      )}
    </div>
  );

  // Board mode's full-workspace surface: header + board, with the slide-over
  // session panel and the project drawers mounted on top (so the titlebar's
  // Services/Terminal toggles keep working while the board is up).
  const boardWorkspace = project && (
    <BoardWorkspace
      project={project} agents={o.agents} tasks={o.realTasks} suggested={o.suggested} tags={o.tags}
      selTaskId={selTask} running={o.running} blockedBy={o.blockedBy} sparklines={o.sparklines} loading={o.tasksLoading}
      onSetView={setTaskView} onMoveTask={o.moveTask}
      onSelectTask={openBoardTask} onNewTask={() => o.setModal("task")} onEditContext={() => o.setModal("context")}
      onShowSessions={() => o.setModal("sessions")} onEditTask={o.setEditId}
      onStartSuggestion={o.startSuggestion} onAcceptSuggestion={o.acceptSuggestion} onDismissSuggestion={o.dismissSuggestion}
      onSnoozeTask={o.snoozeTask} onUnsnoozeTask={o.unsnoozeTask} onAckRun={o.ackRun} onStopTurn={o.stopTurn}
    >
      {task && boardPanel && (
        <>
          <div className="bpanel-scrim" onClick={closeBoardPanel} />
          <div className="bpanel">
            <div className="bpanel-bar">
              <button className="icon-btn" title="Expand to list + chat layout" onClick={() => o.setTaskView("list")}>{Icon.external()}</button>
              <span className="bp-hint">esc returns to the board</span>
              <span className="spacer" />
              <button className="icon-btn" title="Back to board" onClick={closeBoardPanel}>{Icon.x()}</button>
            </div>
            <div className="session-body">
              <SessionView
                key={task.id}
                collapseTools={o.settings.collapseToolUse ?? true}
                project={project} task={task} tagsById={tagsById} agents={o.agents} messages={o.messages} running={o.running.has(task.id)} blockedBy={o.blockedBy.get(task.id)}
                transcriptLoading={o.transcriptLoading}
                onSend={(text) => o.runTurn(task.id, text, false)}
                onStart={() => o.runTurn(task.id, "", true)}
                onStop={() => o.stopTurn(task.id)}
                onClear={() => requestClear(task.id)} clearConfirming={clearRequest === task.id} onConfirmClear={confirmClear} onCancelClear={() => setClearRequest(null)} onEdit={() => o.setEditId(task.id)}
                onReconnect={() => openSettings("models")}
                onSetStatus={o.setStatus} onSetPriority={o.setPriority} onSetModel={o.setModel}
                onSetReasoning={o.setReasoning} onSetPermission={o.setPermission} onSetSandbox={o.setSandbox} onSetSendContext={o.setSendContext} onSetAutoStart={o.setAutoStart}
                onSnooze={(until) => o.snoozeTask(task.id, until)} onUnsnooze={() => o.unsnoozeTask(task.id)}
                onQueueStart={(at) => o.queueStart(task.id, at)} onCancelQueuedStart={() => o.cancelQueuedStart(task.id)}
                onResolveWithAI={o.resolveConflictsWithAI}
                onFixCi={o.fixCi}
                onMerged={o.onMerged}
                onPrCreated={o.onPrCreated}
                onAnswer={(askId, questions, answers) => o.answerQuestion(task.id, askId, questions, answers)}
                onDecidePermission={(permId, decision, note, kind, priv) => o.decidePermission(task.id, permId, decision, note, kind, priv)}
                onCancelQueued={(pendingId) => o.cancelQueued(task.id, pendingId)}
                onStartSuggestion={o.startSuggestion} onAcceptSuggestion={o.acceptSuggestion} onDismissSuggestion={o.dismissSuggestion}
                railW={layout.railW}
                onRailWidth={(w) => o.setLayout((l) => ({ ...l, railW: w }))}
                onRailReset={() => o.setLayout((l) => ({ ...l, railW: DEFAULT_LAYOUT.railW }))}
                railCollapsed={railCollapsed}
                onRailCollapse={() => setCollapsed("rail", true)}
                onRailExpand={() => setCollapsed("rail", false)}
                diffRequest={diffRequest}
                reviewRequest={reviewRequest}
              />
            </div>
          </div>
        </>
      )}
      {features.services && o.servicesMounted && (
        <ServicesDrawer
          key={`svc-${project.id}`}
          projectId={project.id}
          hasConfig={!!(project.dev_command || project.setup_command || project.test_command)}
          visible={o.servicesOpen}
          height={o.servicesHeight}
          onClose={() => o.setServicesOpen(false)}
          onResize={o.setServicesHeight}
        />
      )}
      {o.termMounted && (
        <TerminalDrawer
          key={project.id}
          cwd={project.repo_path}
          taskDir={task?.worktree_path || undefined}
          taskTitle={task?.title}
          port={project.port}
          visible={o.termOpen}
          height={o.termHeight}
          onClose={() => o.setTermOpen(false)}
          onResize={o.setTermHeight}
        />
      )}
    </BoardWorkspace>
  );

  // Mobile project pane: ProjectLanding with a header of its own. On desktop
  // this component lives in the session column, framed by the task list beside
  // it; on a phone that frame is a different pane, so the back chevron (to the
  // task list, one Back level, navHistory.ts), the project name and the New
  // task action have to travel with the pane. Everything below the header is
  // the same component desktop renders, so Runbooks/Schedules/Tags/recap
  // can't drift between the two.
  const projectColumn = project && (
    <div className="col col-project">
      <div className="proj-banner">
        <div className="pb-row">
          <button className="mobile-back" onClick={() => o.setProjectHome(false)} title="Back to tasks" aria-label="Back to tasks">
            {Icon.chevRight({ style: { transform: "rotate(180deg)" } })}
          </button>
          <span className="pb-home static">
            <span className="pb-pic" style={{ background: project.color }}>{project.name[0]}</span>
            <span className="pb-name">{project.name}</span>
          </span>
          <button className="btn btn-line btn-sm" onClick={() => o.setModal("sessions")} title="Agent sessions run under this project">{Icon.clock()} Sessions</button>
          <button className="btn btn-line btn-sm" onClick={() => o.setModal("task")}>{Icon.plus()} Task</button>
        </div>
      </div>
      <div className="session-body">
        <ProjectLanding
          mobile
          project={project}
          projects={o.activeProjects}
          agents={o.agents}
          recap={o.recaps[project.id]}
          tags={o.tags}
          // A tag chip is a filter on the TASK LIST, so picking one has to
          // leave this pane; otherwise the tap looks dead on a phone.
          onSelectTag={(id) => { selectOneTag(project.id, id); o.setProjectHome(false); }}
          onNewTask={() => o.setModal("task")}
          onRefreshRecap={() => o.fetchRecap(project.id, true)}
          onOpenTask={o.setSelTask}
        />
      </div>
    </div>
  );

  // Mobile Services tab: the project's managed services full-pane, the phone's
  // substitute for the desktop bottom drawer (which stays desktop-only, see the
  // ServicesDrawer mount above). Project-scoped, so it stands on its own with
  // no task selected, and it is reachable from inside a task too.
  const servicesColumn = project ? (
    <ServicesPane
      key={`msvc-${project.id}`}
      projectId={project.id}
      projectName={project.name}
      hasConfig={!!(project.dev_command || project.setup_command || project.test_command)}
    />
  ) : (
    <div className="col col-services">
      <div className="empty void" style={{ margin: "auto" }}>
        <div className="e-ic"><Logo size={40} /></div>
        <div className="e-t">No project selected</div>
        <div className="e-s">Pick a project to see its services.</div>
      </div>
    </div>
  );

  const workColumn = (
    <div className="col wc-col" style={{ flex: 1 }}>
      <WorkCenterSurface kind="phone" data={wc} projects={o.projects} viewState={wcView} onOpen={openFromWc} />
    </div>
  );

  const insightsColumn = (
    <InsightsView agents={o.agents} onClose={() => o.setView("workspace")} onOpenSettings={openSettings} />
  );

  const settingsColumn = (
    <SettingsView
      key={`${settingsSection ?? "default"}:${settingsTarget?.nonce ?? ""}`}
      settings={o.settings}
      setSetting={o.setSetting}
      appearance={o.appearance}
      setAppearance={o.setAppearance}
      appDefaults={o.appDefaults}
      setAppDefault={o.setAppDefault}
      coordinator={o.coord}
      setAppDefaultMany={o.setAppDefaultMany}
      agents={o.agents}
      onAgentsRefresh={o.refreshAgents}
      onReset={o.resetSettings}
      onRerunSetup={o.rerunOnboarding}
      onClose={() => o.setView("workspace")}
      initialSection={settingsSection}
      initialProviderAgent={settingsTarget?.agent}
      updates={updates}
      currentProjectId={project?.id ?? null}
      projects={o.activeProjects.map((p) => ({ id: p.id, name: p.name }))}
    />
  );

  return (
    <div className={`app${isMobile ? " mobile" : ""}${macChrome ? " mac-chrome" : ""}`}>
      <div className="titlebar">
        <div className="tb-left">
          <div className="tb-logo" title="Calandria">
            <Logo size={17.5} />
            <span className="tb-word">Calandria</span>
          </div>
          {!isMobile && (
            <>
              <span className="tb-div" />
              <div className="tb-crumb">
                {/* The breadcrumb root names the INSTANCE when it has a name
                    (CALANDRIA_INSTANCE_NAME), so two tabs open on two servers
                    are told apart on sight. Unnamed instances keep "fleet". */}
                <span className="cz" title={instanceName || undefined}>{instanceName || "fleet"}</span><span className="cs">/</span>
                <span className="cn">{o.view === "insights" ? "insights" : sessionProject ? sessionProject.name : "–"}</span>
              </div>
            </>
          )}
        </div>

        {omniEnabled && (
          <button className="tb-omni" onClick={() => setPaletteOpen(true)} title="Command palette: jump to a project, session, or command">
            <span className="omni-ic">{Icon.search()}</span>
            <span className="omni-txt">Jump to project, session, or command…</span>
            <span className="omni-k">⌘K</span>
          </button>
        )}

        <div className="tb-right">
          <UpdatePill updates={updates} isMobile={isMobile} />
          <UsageChip agents={o.agents} appDefaults={o.appDefaults} isMobile={isMobile} onOpenSettings={(agent) => openSettings("models", agent)} onOpenProjects={o.showProjectList} />
          <div className="wc-anchor">
            <WorkCenterPill tall={isMobile}
              data={wc}
              open={wcOpen}
              pillRef={pillRef}
              onClick={() => { if (isMobile) selectMobileTab("work"); else setWcOpen((v) => !v); }}
            />
            {wcOpen && !isMobile && (
              <>
                <div className="wc-scrim-all" onClick={() => closeWc()} />
                <div className="wc-pop-wrap" data-wc-pop onClick={(e) => e.stopPropagation()}>
                  <WorkCenterSurface
                    kind="pop"
                    data={wc}
                    projects={o.projects}
                    viewState={wcView}
                    onOpen={openFromWc}
                    onClose={() => closeWc()}
                  />
                </div>
              </>
            )}
          </div>
          {isMobile && project && (
            <button
              className={`tb-icon${o.termOpen ? " on" : ""}`}
              title="Terminal (runs in the project's working dir)" aria-label="Terminal"
              onClick={() => { o.setTermMounted(true); o.setTermOpen((t) => !t); }}
            >
              {Icon.terminal()}
            </button>
          )}

          <div className="tb-actions">
            {features.services && (
              <button
                className={`tb-btn${o.servicesOpen ? " on" : ""}`}
                disabled={!project}
                title={project ? "Toggle the project's managed services (dev server, setup, test)" : "Select a project first"}
                onClick={() => { if (!project) return; o.setServicesMounted(true); o.setServicesOpen((s) => !s); }}
              >
                {Icon.sliders()} Services
              </button>
            )}
            <button
              className={`tb-btn${o.termOpen ? " on" : ""}`}
              disabled={!project}
              title={project ? "Toggle terminal (project working dir: switch it to the selected task's worktree from the drawer)" : "Select a project first"}
              onClick={() => { if (!project) return; o.setTermMounted(true); o.setTermOpen((t) => !t); }}
            >
              {Icon.terminal()} Terminal
            </button>
            <button className="tb-btn" onClick={() => o.setAppearanceOpen((t) => !t)} title="Appearance">{Icon.sliders()} Appearance</button>
          </div>

          <button
            className={`tb-icon${o.view === "insights" ? " on" : ""}`}
            title="Insights: spend, tokens, tasks shipped, code merged" aria-label="Insights"
            onClick={() => o.setView(o.view === "insights" ? "workspace" : "insights")}
          >
            {Icon.chart()}
          </button>
          <button className="tb-icon" title={isDark ? "Switch to light theme" : "Switch to dark theme"} aria-label="Toggle theme" onClick={() => o.setAppearance("mode", isDark ? "light" : "dark")}>
            {isDark ? Icon.sun() : Icon.moon()}
          </button>
        </div>
      </div>

      {/* An agent's login died, so nothing can run until it's reconnected, and
          that is true for every project. It lives above the whole workspace
          instead of inside the task that happened to hit it first. */}
      <AgentAuthBanner broken={o.brokenAgents} onReconnect={() => openSettings("models")} />

      {/* data-shed: the auto-collapse policy as the app currently sees it, its
          one observable (collapsePolicy.ts). */}
      <div className={`body${isMobile ? " mobile" : ""}`} data-shed={shedLabel(collapse.shed)}>
        {o.bootError ? (
          // The very first fetch failed, so there is nothing to render behind
          // this; a centered retry beats an empty workspace that looks "hung".
          <div className="empty" style={{ margin: "auto" }}>
            <div className="e-ic">{Icon.bolt()}</div>
            <div className="e-t">Couldn&apos;t reach the workspace</div>
            <div className="e-s">{o.bootError}</div>
            <button className="btn btn-line" style={{ marginTop: 16 }} onClick={o.retryBoot}>{Icon.restore()} Retry</button>
          </div>
        ) : !o.booted ? (
          <BootSkeleton mobile={isMobile} />
        ) : isMobile ? (
          o.view === "settings" ? settingsColumn
            : mobileTab === "insights" ? insightsColumn
            : mobileTab === "services" ? servicesColumn
            : mobileTab === "work" ? workColumn
            : mobileTab === "terminals" ? null /* the full-screen terminal sheet below covers this pane */
            : mobilePane === "projects" ? projectsColumn
            : mobilePane === "tasks" ? tasksColumn
            : mobilePane === "project" ? projectColumn
            : sessionColumn
        ) : (
          <>
            {projCollapsed ? (
              <ColRail label="Projects" onExpand={() => setCollapsed("proj", false)} />
            ) : (
              <>
                {projectsColumn}
                <ColResize
                  min={PROJ_W.min} max={PROJ_W.max}
                  onWidth={(w) => o.setLayout((l) => ({ ...l, projW: w }))}
                  onReset={() => o.setLayout((l) => ({ ...l, projW: DEFAULT_LAYOUT.projW }))}
                />
              </>
            )}

            {o.view === "settings" ? settingsColumn : o.view === "insights" ? insightsColumn : boardMode ? boardWorkspace : (
              <>
                {coordinatorOpen ? null : project ? (
                  taskCollapsed ? (
                    <ColRail label="Tasks" task onExpand={() => setCollapsed("task", false)} />
                  ) : (
                    <>
                      {tasksColumn}
                      <ColResize
                        min={TASK_W.min} max={TASK_W.max}
                        onWidth={(w) => o.setLayout((l) => ({ ...l, taskW: w }))}
                        onReset={() => o.setLayout((l) => ({ ...l, taskW: DEFAULT_LAYOUT.taskW }))}
                      />
                    </>
                  )
                ) : (
                  // First-run (or everything deprecated): the empty shell
                  // explains what a project is and offers the create action
                  // right here.
                  <div className="col col-tasks">
                    <div className="empty void" style={{ margin: "auto", maxWidth: 340 }}>
                      <div className="e-ic"><Logo size={48} /></div>
                      <div className="e-t">{o.projects.length > 0 ? "No active projects" : "No projects yet"}</div>
                      <div className="e-s">
                        {o.projects.length > 0
                          ? "Everything is deprecated. Restore a project from the sidebar, or start a new one."
                          : "Each project is an app you're building: its own working directory, context, and agent sessions."}
                      </div>
                      <button className="btn btn-accent" style={{ marginTop: 16 }} onClick={() => o.setModal("project")}>
                        {Icon.plus()} {o.projects.length > 0 ? "New project" : "Create your first project"}
                      </button>
                    </div>
                  </div>
                )}

                {sessionColumn}
              </>
            )}
          </>
        )}
      </div>

      {isMobile && o.booted && !o.bootError && (
        <MobileTabBar active={o.view === "settings" ? null : mobileTab} onSelect={selectMobileTab} services={features.services} workBadge={countView(wc.snap?.summary.visibleNeedsYouTaskCount)} workStale={wcStale} />
      )}

      {o.modal === "task" && project && <NewTaskModal project={project} agents={o.agents} tasks={o.tasks} tags={o.tags} onClose={() => o.setModal(null)} onCreate={o.createTask} onCreateTag={o.createTag} onOpenSetup={o.rerunOnboarding} />}
      {o.editId && o.tasks.find((t) => t.id === o.editId) && (
        <EditTaskModal task={o.tasks.find((t) => t.id === o.editId)!} tasks={o.tasks} tags={o.tags} projects={o.activeProjects} agents={o.agents} onClose={() => o.setEditId(null)} onSave={o.saveTask} onDelete={o.removeTask} onMove={o.moveTaskToProject} onCreateTag={o.createTag} onOpenSetup={o.rerunOnboarding} />
      )}
      {bulkMoveIds && project && (
        <MoveTasksModal
          // Resolved from the live rows in list order, so the modal shows what
          // the tray shows, and a task that vanished under the selection
          // (moved in another tab, deleted) simply isn't in it.
          selected={o.tasks.filter((t) => bulkMoveIds.includes(t.id))}
          tasks={o.tasks} projects={o.activeProjects} agents={o.agents} sourceProjectId={project.id}
          onClose={() => setBulkMoveIds(null)} onMove={o.moveTasksToProject}
          onMoved={(moved) => setBulkMoveIds((ids) => (ids ?? []).filter((id) => !moved.includes(id)))}
        />
      )}
      {bulkTagIds && bulkTagIds.length > 0 && project && (
        <TagTasksModal
          // Resolved from the live rows, like the move modal's: a task that
          // vanished under the selection simply isn't in it.
          selected={o.tasks.filter((t) => bulkTagIds.includes(t.id))}
          tags={o.tags}
          onClose={() => setBulkTagIds(null)}
          onApply={o.tagTasks}
          onCreateTag={o.createTag}
        />
      )}
      {o.modal === "context" && project && <ContextModal project={project} agents={o.agents} onSetDefaultAgent={o.setProjectDefaultAgent} onClose={() => o.setModal(null)} onSave={o.saveContext} onDelete={() => o.removeProject(project.id)} onDeprecate={() => o.setDeprecated(project.id, true)} />}
      {o.modal === "project" && <NewProjectModal onClose={() => o.setModal(null)} onCreate={o.createProject} />}
      {o.modal === "sessions" && project && (
        <SessionsModal
          project={project}
          onClose={() => o.setModal(null)}
          onJump={(taskId) => { o.setSelTask(taskId); o.setModal(null); }}
        />
      )}

      {/* ⌘K palette. Commands are assembled here (not inside the palette) so each
          row can close over the same handlers the top bar and rails use; rows that
          need a project/task are simply omitted when there isn't one. */}
      {paletteOpen && (
        <CommandPalette
          projects={o.activeProjects}
          commands={([
            { id: "new-project", label: "New project", keywords: "create add repo", icon: Icon.plus(), run: () => o.setModal("project") },
            project && { id: "new-task", label: "New task", hint: `in ${project.name}`, keywords: "new session create start", icon: Icon.plus(), run: () => o.setModal("task") },
            // One row per runbook, not a single "Run runbook…" row that opens a
            // picker: the value of a saved recipe is ⌘K, three letters, Enter.
            // A picker costs an extra keystroke and a second list to read.
            ...(project ? o.runbooks.map((r): PaletteCommand => ({
              id: `runbook-${r.id}`,
              label: `Run: ${r.name}`,
              hint: r.description || `in ${project.name}`,
              keywords: `runbook dispatch ${r.name} ${r.description}`,
              icon: Icon.play(),
              run: () => void o.runRunbook(r.id),
            })) : []),
            project && { id: "toggle-task-view", label: o.taskView === "board" ? "Show tasks as list" : "Show tasks as board", hint: "⌘⇧B", keywords: "kanban board list columns view", icon: o.taskView === "board" ? Icon.list() : Icon.board(), run: () => setTaskView(o.taskView === "board" ? "list" : "board") },
            { id: "toggle-theme", label: "Toggle theme", hint: isDark ? "switch to light" : "switch to dark", keywords: "dark light mode appearance", icon: isDark ? Icon.sun() : Icon.moon(), run: () => o.setAppearance("mode", isDark ? "light" : "dark") },
            { id: "toggle-text-width", label: o.appearance.wide === "1" ? "Use reading-width text" : "Use full-width text", hint: o.appearance.wide === "1" ? "760px measure" : "fill the pane", keywords: "wide full width narrow measure transcript column appearance", icon: Icon.sliders(), run: () => o.setAppearance("wide", o.appearance.wide === "1" ? "0" : "1") },
            { id: "open-settings", label: "Open Settings", keywords: "preferences defaults setup", icon: Icon.gear(), run: () => openSettings() },
            { id: "open-insights", label: "Open Insights", keywords: "usage spend cost tokens analytics dashboard metrics stats", icon: Icon.chart(), run: () => o.setView("insights") },
            { id: "connect-agent", label: "Connect an agent", keywords: "codex claude agent connect login subscription", icon: Icon.bolt(), run: () => openSettings("models") },
            { id: "open-appearance", label: "Open Appearance", keywords: "appearance density theme dark light mode width", icon: Icon.sliders(), run: () => o.setAppearanceOpen(true) },
            project && features.services && { id: "toggle-services", label: "Toggle Services", hint: o.servicesOpen ? "hide" : "show", keywords: "dev server setup test drawer", icon: Icon.sliders(), run: () => { o.setServicesMounted(true); o.setServicesOpen((s) => !s); } },
            project && { id: "toggle-terminal", label: "Toggle Terminal", hint: o.termOpen ? "hide" : "show", keywords: "shell console pty", icon: Icon.terminal(), run: () => { o.setTermMounted(true); o.setTermOpen((t) => !t); } },
            task && task.started === 1 && !o.running.has(task.id) && { id: "clear-session", label: "/clear current session", hint: task.title, keywords: "new session restart fresh context compact", icon: Icon.clear(), run: () => requestClear(task.id) },
          ] as (PaletteCommand | false | null)[]).filter((c): c is PaletteCommand => !!c)}
          onPickProject={o.selectProject}
          onPickTask={o.goToTask}
          onClose={() => setPaletteOpen(false)}
        />
      )}

      {o.appearanceOpen && <AppearancePanel appearance={o.appearance} setAppearance={o.setAppearance} onClose={() => o.setAppearanceOpen(false)} />}

      {/* Phone terminal lives as a full-screen sheet over everything. Kept mounted
          (hidden) while a project is selected so a dev server survives pane hops. */}
      {/* Also doubles as the Terminals tab's full pane: it's already a fixed,
          full-screen sheet (z-index above the tab bar), so opening it here is
          the same "mount it open as a pane" the tab needs. No second instance
          of the terminal (and its live shell) gets created. */}
      {isMobile && project && o.termMounted && (
        <MobileTerminalSheet
          key={project.id} cwd={project.repo_path} port={project.port}
          visible={o.termOpen || mobileTab === "terminals"}
          onClose={() => { o.setTermOpen(false); setMobileTab((t) => (t === "terminals" ? "board" : t)); }}
        />
      )}

      {/* First-run onboarding: a full-screen wizard over the (empty) workspace
          on a fresh instance, or when re-run from Settings. */}
      {o.wizardOpen && o.onboarding && (
        <OnboardingWizard initial={o.onboarding} onFinish={o.finishWizard} />
      )}

      {/* Optional post-setup nudge to connect a second agent (Codex). Only once
          the required first-run wizard is done, and never stacked on the wizard
          or the tutorial-payoff modal. Dismissible once (localStorage). */}
      {o.onboarding?.complete && !o.wizardOpen && !o.nudge && (
        <AgentNudge ready onConnect={() => openSettings("models")} />
      )}

      {/* Post-tutorial payoff: fires once the seeded "Welcome" task is merged. */}
      {o.nudge && (
        <WelcomeNudge
          onClose={() => o.setNudge(false)}
          onCreateProject={() => { o.setNudge(false); o.setModal("project"); }}
        />
      )}
    </div>
  );
}
