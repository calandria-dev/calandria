"use client";

import { CoordinatorAvatar } from "./CoordinatorAvatar";
import type { Persona } from "./Transcript";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GATEWAY_PLAN_ID, type PlanUsageWindow, type Status, type Priority, type AskQuestion, type AskAnswers, type PermissionDecision } from "@/lib/types";
import { Icon } from "../icons";
import TaskChanges, { type ResolveResult } from "../TaskChanges";
import { Markdown, type MarkdownLinks } from "../Markdown";
import { fmtTokens, fmtCostTotal, fmtJobCost, modelLabel, isAwaiting, isPrRed, prFailingChecks, buildSessions, usageSplit, costDisplay, usageTooltip, blockedNote, splitAttachments } from "./format";
import { AttachmentStrip } from "./attachments";
import { pendingPromptIds, promptsAreLive } from "./pendingPrompt";
import { groupTools, liveStart } from "./toolGroups";
import {
  SLABEL, SSUB, AWAIT_LABEL, STATUSES, PLABEL, PRIORITIES,
  reasoningOptions, permissionOptions, codexSandboxOptions, INHERIT_LABEL, RAIL_W, SESS_MAIN_MIN,
  type ProjectRow, type TaskRow, type Msg, type SyncStatusResp, type AgentsBundle, type InternalUsageEstimate, type TagRow,
} from "./types";
import type { CoordinatorInfo } from "./types";
import { TagBadges, selectOneTag } from "./TagChips";
import { isSnoozed, wakeLabel } from "./snooze";
import { SnoozeButton } from "./SnoozeMenu";
import { isQueuedStart, resetClock } from "./queuedStart";
import { IDLE_TITLE, idleFor, isIdleTurn, useIdleClock } from "./idleTurn";
import { usePlanUsage, bindingWindow, publishOpenTaskLimit, UsageLimitBlock } from "./PlanUsage";
import { usageResetAt, deferredStartFor } from "@/lib/usageReset";
import { capsFor, agentLabel, findAgent } from "./agents";
import { StatusDot, Avatar, Popover, AgentBadge, ProviderBadge, Skel } from "./shared";
import { ModelPicker, useModelTree, resolveModelLabel, type ModelPickerValue, type ModelPickerEnvOption } from "./ModelPicker";
import type { PresentedProvider } from "@/lib/providers/present";
import { taskProvider } from "@/lib/agentEnv";
import { MessageView, SessionBreak, ToolGroupView, type LimitResume, type SuggestionActions } from "./Transcript";
import { USAGE_LIMIT_NOTICE } from "@/lib/usageLimit";
import { CollabDoc } from "./CollabDoc";
import { Composer } from "./Composer";
import { SessionRail } from "./SessionRail";
import { ReviewPane, type ReviewFocus } from "./ReviewPane";
import { needsDecision } from "./reviewModel";
import { useTaskReviews } from "./useTaskReviews";
import { ReclaimButton } from "./ReclaimButton";
import { usePrOpenRefresh } from "./PrChip";
import { ColResize, ColRail } from "./Layout";
import { useOverflowRail } from "./useOverflowRail";
import { apiFetch, jget, jsend } from "./api";

// What POST /api/tasks/:id/sync answers with, across all four of its tiers.
interface SyncPostResp {
  ok?: boolean;
  error?: string;
  conflicts?: string[];
  prompt?: string; // the resolution-turn prompt for whichever operation conflicted
  prOpen?: boolean; // the rebase was refused once because a PR is open on this branch
  rebased?: boolean;
  done?: boolean; // rebase-continue ran the replay to completion
  forcePushCommand?: string; // set when the rebased branch has a PR whose head now needs one
}

// Banner for a reopened task whose worktree is behind its base branch. Read-only
// on open; the git op fires only on click. A fast-forward-able task catches up
// on the next message and shows nothing here, so this covers tier 2 (clean
// merge: Sync) and tier 3 (conflicts: Fix with AI, which pauses the merge for
// review). A resolved merge adds a fourth state: Accept & merge lands it here,
// Review opens the Changes tab, Discard lives there. Under a PR landing policy,
// Accept commits the base-branch merge into the task's branch but does not land
// it; only the PR moves the base.
function SyncBanner({ taskId, running, refresh, prMode, onResolveWithAI, onSendPrompt, onSwitchToChat, onReview, onMerged, onChanged }: {
  taskId: string; running: boolean;
  prMode: boolean; // the project lands through pull requests (projects.landing_mode === "pr")
  // Bumped by the parent when Changes mutates the merge state (accept, discard,
  // land); the banner otherwise re-reads only when a turn ends.
  refresh: number;
  onResolveWithAI: (taskId: string) => Promise<ResolveResult>;
  // Start a turn on this task with a prompt this banner already has in hand.
  // The rebase tiers need it because their conflicts are handed back by the
  // sync route itself; `onResolveWithAI` can't serve them, since it re-enters
  // /merge/prepare and would start the very merge the rebase exists to avoid.
  onSendPrompt: (prompt: string) => void;
  onSwitchToChat: () => void;
  onReview: () => void;
  onMerged?: () => void; // the task landed, same hook TaskChanges fires
  onChanged: () => void; // this banner mutated the merge state, a mounted Changes tab must re-read
}) {
  const [st, setSt] = useState<SyncStatusResp | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // The open-PR refusal, remembered so the second click can acknowledge it.
  const [prAcked, setPrAcked] = useState(false);

  const load = useCallback(async () => {
    try { const r = await apiFetch(`/api/tasks/${taskId}/sync`, { cache: "no-store" }); setSt(await r.json()); }
    catch { setSt(null); }
  }, [taskId]);

  // Recompute on open and whenever a turn finishes, since a turn may have
  // fast-forwarded or otherwise moved the branch. Skip while running to avoid
  // mid-merge reads. `refresh` is a dependency only; the parent bumps it after
  // Changes acts.
  useEffect(() => { if (!running) load(); }, [running, refresh, load]);

  const post = useCallback(async (body: Record<string, unknown>): Promise<SyncPostResp> => {
    const r = await apiFetch(`/api/tasks/${taskId}/sync`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    });
    const res = (await r.json().catch(() => ({}))) as SyncPostResp;
    return res.ok === undefined && !r.ok ? { ok: false, error: `sync failed (HTTP ${r.status})` } : res;
  }, [taskId]);

  /**
   * Start the rebase onto the rewritten base, or, over a replay already
   * stopped in the worktree, re-report the conflicts it is sitting on. One
   * handler for both: the route answers a paused rebase with those conflicts
   * and their prompt, which is exactly what "Fix with AI" over that state
   * wants to send.
   */
  const doRebase = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await post({ action: "rebase", ...(prAcked ? { acknowledgePr: true } : {}) });
      if (res.prOpen) { setPrAcked(true); setErr(res.error ?? "this branch has an open pull request"); return; }
      if (!res.ok) { setErr(res.error || "rebase failed"); return; }
      if (res.conflicts?.length && res.prompt) { onSendPrompt(res.prompt); onSwitchToChat(); return; }
      // Landed. The branch was rewritten locally only; nothing here pushes, so
      // say what publishing it takes rather than leaving an open PR silently
      // pointing at commits that no longer exist.
      if (res.forcePushCommand) setErr(`Rebased. The open PR still points at the old commits: ${res.forcePushCommand}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); load(); onChanged(); }
  }, [post, prAcked, onSendPrompt, onSwitchToChat, load, onChanged]);

  const doRebaseContinue = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await post({ action: "rebase-continue" });
      if (!res.ok) { setErr(res.error || "could not finish the rebase"); return; }
      // Stopped again on a later commit: same escalation as the first stop.
      if (!res.done && res.prompt) { onSendPrompt(res.prompt); onSwitchToChat(); }
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); load(); onChanged(); }
  }, [post, onSendPrompt, onSwitchToChat, load, onChanged]);

  const doRebaseAbort = useCallback(async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await post({ action: "rebase-abort" });
      if (!res.ok) setErr(res.error || "could not abort the rebase");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); load(); onChanged(); }
  }, [post, load, onChanged]);

  if (!st || !st.isolated) return null;

  // The base branch has no ref in this repository, so the comparison never ran
  // and `behind` reads 0: without this check the screen would read that as "up
  // to date" while merge and Fix with AI both refuse with "base branch <name>
  // not found". There is no action to offer, only the fix (point the task or
  // project at a branch that exists), so this states that and stops.
  if (st.baseMissing) {
    // An unset base_branch resolves to "" rather than a missing name. That's a
    // different problem (the project's branch field is blank) with a different
    // fix (Settings, not a push or a spelling correction), so it gets its own
    // sentence instead of naming a blank.
    const unset = !st.baseBranch;
    return (
      <div
        className="sync-banner conflict"
        data-sync-state="base-missing"
        title={
          unset
            ? "This project has no base branch set, so nothing here can be compared, synced or merged. Set one in Settings → Project."
            : `Nothing in this repository is called ${st.baseBranch}, so this task can't be compared against it, synced with it or merged into it. Point the task or its project at a branch that exists, or push and fetch the one it names.`
        }
      >
        <span className="sync-msg">
          {unset
            ? "This project has no base branch set. Set one in Settings → Project"
            : <>{st.baseBranch} isn&apos;t a branch in this repository. This task can&apos;t sync or merge until it points at one that is</>}
        </span>
        <span className="sync-spacer" />
      </div>
    );
  }

  // A `rebase --onto` the rewritten base stopped on a conflict. It owns the
  // checkout until it is finished or discarded, so it outranks every state
  // below, the rewrite banner that started it included: that banner would
  // otherwise offer Rebase again over a replay that is already half done.
  if (st.rebaseInProgress) {
    const left = st.unresolved?.length ?? st.conflicts?.length ?? 0;
    const done = left === 0;
    const why = done
      ? `The replay of this task's commits onto ${st.baseBranch} is paused with every conflict resolved. Finish it to commit the resolution and replay whatever is left, or discard it to put the branch back where it started.`
      : `Replaying this task's commits onto the rewritten ${st.baseBranch} stopped on a conflict. The markers are in the worktree. Resolve them and finish the rebase, or discard it to put the branch back where it started.`;
    return (
      <div className={`sync-banner ${done ? "resolved" : "conflict"}`} data-sync-state={done ? "rebase-resolved" : "rebase-conflict"} title={why}>
        <span className="sync-msg">
          {done
            ? `Rebase onto ${st.baseBranch} resolved: review it, then finish or discard`
            : `Rebase onto ${st.baseBranch} stopped: ${left} file${left === 1 ? "" : "s"} conflicted`}
        </span>
        {err && <span className="sync-err" title={err}>{err}</span>}
        <span className="sync-spacer" />
        <button className="tc-btn" onClick={doRebaseAbort} disabled={busy || running}>Discard rebase</button>
        {done ? (
          <>
            <button className="tc-btn" onClick={onReview} disabled={busy || running}>Review</button>
            <button className="tc-btn primary" onClick={doRebaseContinue} disabled={busy || running}>{busy ? "Finishing…" : "Finish rebase"}</button>
          </>
        ) : (
          <button className="tc-btn primary" onClick={doRebase} disabled={busy || running}>{busy ? "…" : "Fix with AI"}</button>
        )}
      </div>
    );
  }

  // The base branch's history was rewritten out from under this task, or the
  // local base ref is itself out of step with its remote. Either way the
  // ahead/behind numbers below describe a comparison against history that no
  // longer exists upstream, and the ordinary Sync (a merge of base into work)
  // is the wrong move: it reconciles two copies of the same commits under
  // different SHAs and conflicts in every file the rewrite touched. So this
  // states the situation, and for a rewrite offers Rebase: a `git rebase --onto`
  // that replays this task's own commits onto the new tip. The command stays
  // beside it for the cases the button won't take (no recorded cut point) and
  // for anyone who'd rather run it themselves.
  // A base that IS the project default already has BaseBranchBanner reporting its
  // remote divergence above the task list, so repeating it here is noise. The gap
  // this covers is a task on a base of its OWN (a tag's integration branch, a
  // retargeted task), which nothing else watches. A rewrite always shows, though:
  // no other surface says it, whichever branch it happened on.
  const ownBase = !!st.baseBranch && st.baseBranch !== st.projectBranch;
  if (st.baseRewritten || (ownBase && st.baseRemote?.diverged)) {
    const rebaseCmd = st.baseSha && st.workBranch
      ? `git rebase --onto ${st.baseBranch} ${st.baseSha.slice(0, 12)} ${st.workBranch}`
      : "";
    const msg = st.baseRewritten
      ? `${st.baseBranch} was rewritten since this task was cut. Syncing would merge two copies of the same work`
      : `${st.baseBranch} and ${st.baseRemote?.label ?? "its remote"} have diverged: ${st.baseRemote?.ahead ?? 0} here, ${st.baseRemote?.behind ?? 0} there`;
    const hint = st.baseRewritten
      ? `The commit this task was cut from is no longer in ${st.baseBranch}'s history. A sync merges base into this branch, which reconciles the pre-rewrite and post-rewrite copies of the same commits and can conflict in every file they touched. Rebase instead:\n\n${rebaseCmd}`
      : `This task syncs against your local ${st.baseBranch}, which no longer matches ${st.baseRemote?.label ?? "the remote"}. Resolve the branch in your own checkout first, or this task will catch up to history that was already replaced.`;
    return (
      <div className="sync-banner conflict" data-sync-state={st.baseRewritten ? "base-rewritten" : "base-diverged"} title={hint}>
        <span className="sync-msg">{msg}</span>
        {err && <span className="sync-err" title={err}>{err}</span>}
        <span className="sync-spacer" />
        {/* The command stays for the case the button can't serve (no cut point
            recorded, or a user who'd rather do it in a terminal), and steps
            aside once there is something more urgent to read. */}
        {rebaseCmd && st.baseRewritten && !err ? <code className="sync-cmd">{rebaseCmd}</code> : null}
        {st.baseRewritten && st.baseSha ? (
          <button className="tc-btn primary" onClick={doRebase} disabled={busy || running}>
            {busy ? "Rebasing…" : prAcked ? "Rebase anyway" : "Rebase"}
          </button>
        ) : null}
      </div>
    );
  }

  const conflicts = st.conflicts?.length ?? 0;
  const paused = !!st.mergeInProgress;
  const resolved = paused && conflicts === 0;

  // Nothing to report. A paused merge always has something to report (it needs
  // an accept or a discard), so this only screens the unpaused tiers: behind 0
  // (up to date), canFastForward (resolves on the next message), and ahead 0.
  // Ahead 0 also covers a task that just landed: the merge commit written into
  // the base isn't on the task branch, so `behind` reads 1 forever after, and
  // with nothing ahead there's nothing left to sync.
  if (!st.behind || (!paused && (st.canFastForward || !st.ahead))) {
    // A failed action still needs to show its reason, or a banner that vanishes
    // on a failed click reads as a no-op.
    if (!err) return null;
    return (
      <div className="sync-banner conflict" title={err}>
        <span className="sync-msg">{err}</span>
        <span className="sync-spacer" />
        <button className="tc-btn" onClick={() => setErr(null)}>Dismiss</button>
      </div>
    );
  }

  // After a resolution attempt, go where it left things: if a turn started,
  // watch it in the chat; if nothing was left to resolve, go to the review state.
  const after = (res: ResolveResult) => {
    if (!res.ok || res.merged) return;
    if (res.resolving) onSwitchToChat(); else onReview();
  };

  // Every action here reports its own failure. The server refuses a sync it
  // can't do (a turn started, a merge that won't apply) with a 409 and a reason,
  // and that reason must reach the button rather than being swallowed.
  const doSync = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await apiFetch(`/api/tasks/${taskId}/sync`, { method: "POST" });
      const res: { ok?: boolean; error?: string; conflicts?: string[] } = await r.json().catch(() => ({}));
      // Prediction said clean but the real merge conflicted: escalate to Fix with AI.
      if (res?.conflicts?.length) after(await onResolveWithAI(taskId));
      else if (!res?.ok) setErr(res?.error || `sync failed (HTTP ${r.status})`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); load(); onChanged(); }
  };

  const doFix = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await onResolveWithAI(taskId);
      if (!res.ok) setErr(res.error || "could not start the resolution");
      else after(res);
    } finally { setBusy(false); load(); onChanged(); }
  };

  // Accept the resolution: commit the paused merge and land the branch into the
  // base, the same call TaskChanges.doComplete makes, so the two buttons stay in
  // sync. On success `behind` reads 0 and the banner clears on its own reload; a
  // failure stays on screen with the reason. Under a PR policy it stops at the
  // commit (`resolveOnly`), so `onMerged` (which marks the task merged) must not
  // fire.
  const doAccept = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await apiFetch(`/api/tasks/${taskId}/merge/complete`, {
        method: "POST",
        ...(prMode ? { headers: { "content-type": "application/json" }, body: JSON.stringify({ resolveOnly: true }) } : {}),
      });
      const res: { ok?: boolean; error?: string; resolveOnly?: boolean } = await r.json().catch(() => ({ ok: false, error: `merge request failed (HTTP ${r.status})` }));
      if (res.ok && !res.resolveOnly) onMerged?.();
      else if (!res.ok) setErr(res.error || "could not complete the merge");
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); load(); onChanged(); }
  };

  // A task that read "up to date" a moment ago can land here without having
  // changed at all: catching the local base branch up to its remote, or landing
  // another task, moves the goalposts under every task in flight. The message
  // names which side moved, so it reads as "main moved on" rather than
  // "something is wrong with my task".
  const why = resolved
    ? prMode
      ? `The resolution turn edited the conflicted files but did not commit. The merge with ${st.baseBranch} stays paused until you accept it (commits it to this task's branch, which is what makes the PR mergeable) or discard it (restores the worktree). ${st.baseBranch} takes pull requests only, so nothing lands on it from here.`
      : `The resolution turn edited the conflicted files but did not commit. The merge with ${st.baseBranch} stays paused until you accept it (lands this task) or discard it (restores the worktree).`
    : `${st.baseBranch} has moved on since this task branched. Nothing is wrong with the task. It just needs the newer commits before its own work can land.`;

  const msg = resolved
    ? `Conflicts with ${st.baseBranch} resolved: review the result, then ${prMode ? "Accept resolution" : "Accept & merge"} or Discard`
    : paused
      ? `${st.baseBranch} moved on: ${conflicts} file${conflicts === 1 ? "" : "s"} still conflicted after the resolution`
      : conflicts > 0
        ? `${st.baseBranch} moved on: ${st.behind} ahead of this task, conflicts in ${conflicts} file${conflicts === 1 ? "" : "s"}`
        : `${st.baseBranch} moved on: ${st.behind} commit${st.behind === 1 ? "" : "s"} to pick up`;

  return (
    <div className={`sync-banner${conflicts ? " conflict" : ""}${resolved ? " resolved" : ""}`} title={why} data-sync-state={resolved ? "resolved" : conflicts ? "conflict" : "behind"}>
      <span className="sync-msg">{msg}</span>
      {err && <span className="sync-err" title={err}>{err}</span>}
      <span className="sync-spacer" />
      {resolved ? (
        <>
          <button className="tc-btn" onClick={onReview} disabled={busy || running}>Review</button>
          <button className="tc-btn primary" onClick={doAccept} disabled={busy || running}>
            {busy ? (prMode ? "Committing…" : "Merging…") : prMode ? "Accept resolution" : "Accept & merge"}
          </button>
        </>
      ) : conflicts > 0 ? (
        <button className="tc-btn primary" onClick={doFix} disabled={busy || running}>{busy ? "…" : "Fix with AI"}</button>
      ) : (
        <button className="tc-btn primary" onClick={doSync} disabled={busy || running}>{busy ? "Syncing…" : "Sync"}</button>
      )}
    </div>
  );
}

// The red-PR twin of SyncBanner: this task's pull request is open and its check
// rollup is failing, so the work needs a human even though no turn is parked.
// It's the session's half of the same fact the titlebar pill and board badge
// carry (lib/store.ts's NEEDS_YOU predicate), so it names which job broke and
// offers to act on it.
//
// Everything it draws comes off the task row, kept fresh by lib/prState.ts over
// /api/events. It does not poll and does not re-derive a verdict; the server
// already collapsed the rollup and named the red entries.
function CiBanner({ task, running, onFixCi, onSwitchToChat }: {
  task: TaskRow; running: boolean;
  onFixCi: (taskId: string) => Promise<{ ok: boolean; error?: string }>;
  onSwitchToChat: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const failing = prFailingChecks(task);

  const doFix = async () => {
    setBusy(true);
    setErr(null);
    try {
      const res = await onFixCi(task.id);
      // The turn is fire-and-forget, so switching to the chat makes the click
      // feel like it did something: the diagnosis streams in live.
      if (res.ok) onSwitchToChat();
      else setErr(res.error || "could not start the fix");
    } finally { setBusy(false); }
  };

  return (
    <div className="sync-banner ci-failing" data-ci-state="failing">
      <span className="sync-msg">
        CI failing on PR #{task.pr_number}
        {failing.length > 0 && ": "}
        {failing.map((c, i) => (
          <Fragment key={`${c.name}-${i}`}>
            {i > 0 && ", "}
            {c.url
              ? <a className="ci-check" href={c.url} target="_blank" rel="noreferrer" title={c.workflow ? `${c.workflow}: open the run on GitHub` : "Open the run on GitHub"}>{c.name}</a>
              : <span className="ci-check">{c.name}</span>}
          </Fragment>
        ))}
      </span>
      {err && <span className="sync-err" title={err}>{err}</span>}
      <span className="sync-spacer" />
      <a className="tc-btn" href={task.pr_url} target="_blank" rel="noreferrer">Open PR</a>
      <button
        className="tc-btn primary"
        onClick={doFix}
        disabled={busy || running}
        title="Start a turn in this session, seeded with the failing job and the tail of its log"
      >
        {busy ? "Reading logs…" : "Fix CI"}
      </button>
    </div>
  );
}

function TaskHero({ task, project, onStart, onEdit, onSetSendContext, onSetAutoStart, running, blockedBy, resetAt, limitWindow, onQueueStart, onCancelQueuedStart, links }: { task: TaskRow; project: ProjectRow; links?: MarkdownLinks; onStart: () => void; onEdit: () => void; onSetSendContext: (v: boolean) => void; onSetAutoStart: (v: boolean) => void; running: boolean; blockedBy?: string[]; resetAt: number | null; limitWindow: PlanUsageWindow | null; onQueueStart: (at: number) => void; onCancelQueuedStart: () => void }) {
  const carried = task.generation > 1;
  const blockNote = task.started ? undefined : blockedNote(blockedBy);
  const blocked = !!blockNote;
  // Queued for the usage-window reset (./queuedStart.ts): the server launches
  // it on its own when the deadline passes; "Start now" is still offered.
  const queued = isQueuedStart(task);
  const sendContext = task.send_context !== 0;
  const tagCount = task.tag_ids.length;
  const brief = splitAttachments(task.description);
  const statusLine = carried ? "Fresh window · summary carried" : `${SLABEL[task.status]} · no session yet`;
  return (
    <div className="hero">
      <div className="h-ic">{Icon.bolt()}</div>
      <div className="h-status"><StatusDot status={task.status} /> {statusLine}</div>
      <h2>{task.title}</h2>
      {/*
       * Rendered as markdown: most descriptions here are written as markdown
       * (suggest_task briefs arrive with bullets, bold and fenced snippets),
       * so a plain <p> would show literal `**` and `-`. Left-aligned against
       * the centred hero, since a bulleted list centred line by line is
       * unreadable.
       */}
      {brief.text && <div className="h-desc"><Markdown links={links}>{brief.text}</Markdown></div>}
      {/* Files attached to the task itself, staged the way a chat attachment
          is and named in the description as marker lines. Same strip as a
          transcript message. */}
      <AttachmentStrip items={brief.attachments} />
      {/*
       * The card must not restate the brief above. The opening user turn is
       * the fixed INITIAL_TASK_PROMPT; title and details reach the session
       * through buildProjectContext() in the system prompt. This card instead
       * answers which blocks of context get assembled around it, and owns the
       * checkbox that changes the answer. Rows are in the order
       * buildProjectContext() emits them.
       */}
      <div className="h-prompt">
        <div className="hp-h">What the session starts with</div>
        <ul className="hp-list">
          <li>
            <label className={running ? "off" : undefined}
              title="Uncheck to start without the saved project context. Task details and Calandria tools are always included.">
              <input type="checkbox" checked={sendContext} disabled={running} onChange={(e) => onSetSendContext(e.target.checked)} />
              <span>{project.name} project context</span>
            </label>
          </li>
          <li><span className="hp-fixed" aria-hidden /><span>This task&rsquo;s title and details</span></li>
          {/*
           * Suppressed by send_context = 0 exactly like the project context:
           * lib/tagContext.ts returns "" for it, so the row follows the box.
           */}
          {sendContext && tagCount > 0 && (
            <li><span className="hp-fixed" aria-hidden /><span>Where this task sits in {tagCount === 1 ? "its feature" : `its ${tagCount} features`}</span></li>
          )}
          {carried && <li><span className="hp-fixed" aria-hidden /><span>Summary of {task.generation - 1 === 1 ? "the previous session" : `all ${task.generation - 1} previous sessions`}</span></li>}
        </ul>
      </div>
      {/*
       * Blocked, and what to do about it. The `auto_start` flag is the only
       * thing this screen changes without a modal; the dependency edges stay
       * the edit dialog's, since choosing them needs the task list. Each
       * notice carries the button that flips the flag. The queued-start
       * notice below owns its own Cancel the same way.
       */}
      {blocked && (task.auto_start ? (
        <div className="hero-blocked auto" title={`Starts automatically once done: ${blockedBy!.join(", ")}`}>
          {Icon.bolt()} <span>Queued: starts automatically once {blockedBy!.length === 1 ? <strong>{blockedBy![0]}</strong> : `${blockedBy!.length} tasks`} {blockedBy!.length === 1 ? "is" : "are"} done.</span>
          <button className="btn btn-line btn-sm" onClick={() => onSetAutoStart(false)} disabled={running} title="Leave it for you to start by hand once the blockers are done">Cancel</button>
        </div>
      ) : (
        <div className="hero-blocked" title={`Blocked until done: ${blockedBy!.join(", ")}`}>
          {Icon.lock()} <span>Blocked until {blockedBy!.length === 1 ? <strong>{blockedBy![0]}</strong> : `${blockedBy!.length} tasks`} {blockedBy!.length === 1 ? "is" : "are"} done. Edit the task to change its dependencies.</span>
          <button className="btn btn-line btn-sm" onClick={() => onSetAutoStart(true)} disabled={running}
            title={`Starts automatically once every blocker is done: ${blockedBy!.join(", ")}`}>
            {Icon.bolt()} Start when unblocked
          </button>
        </div>
      ))}
      {queued && !blocked && (
        <div className="hero-blocked auto" title={`Starts on its own ${wakeLabel(task.start_at)}, a minute after the usage window resets`}>
          {Icon.clock()} <span>Queued: starts <strong>{wakeLabel(task.start_at)}</strong> when the usage window resets.</span>
          <button className="btn btn-line btn-sm" onClick={onCancelQueuedStart} title="Leave it for you to start by hand">Cancel</button>
        </div>
      )}
      {/* The window that binds, in the Usage Center's own meter, only while a limit is reached. */}
      {limitWindow && (
        <UsageLimitBlock w={limitWindow} />
      )}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
        <button className="btn btn-accent" style={{ height: 38, padding: "0 20px", fontSize: 14 }} onClick={onStart} disabled={running || blocked} title={blockNote}>
          {Icon.play()} {running ? "Starting…" : blocked ? (task.auto_start ? "Queued" : "Blocked") : queued ? "Start now" : "Start session"}
        </button>
        {/*
         * "Start at reset": shown only when this task's agent reports a usage
         * window with a known reset (the plan meter's data), so a Codex task
         * or an API-key login never sees a button with nothing to aim at.
         * Hidden once queued (the notice above owns cancelling) and while
         * blocked (a dependency decides when it may start, not the clock).
         */}
        {!queued && !blocked && resetAt != null && (
          <button className="btn btn-line" style={{ height: 38, padding: "0 16px", fontSize: 14 }} onClick={() => onQueueStart(deferredStartFor(resetAt))} disabled={running}
            title="Starts on its own a minute after the usage window resets">
            {Icon.clock()} Start at reset ({resetClock(resetAt)})
          </button>
        )}
        <button className="btn btn-line" style={{ height: 38, padding: "0 16px", fontSize: 14 }} onClick={onEdit} disabled={running} title="Edit title & description before starting">
          {Icon.edit()} Edit
        </button>
      </div>
    </div>
  );
}

// Ref-backed identity-stable wrapper: Shell passes fresh inline handlers
// on every render, which would defeat MessageView's memo. The wrapper keeps
// one function identity for the component's lifetime while always invoking
// the latest handler.
function useStableHandler<A extends unknown[]>(fn?: (...args: A) => void): (...args: A) => void {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: A) => { ref.current?.(...args); }, []);
}

/** The same trick for a handler whose result the caller needs: the repair
 *  button shows its own failure inline instead of waiting for a transcript
 *  line, so its handler has to resolve to one. */
function useStableAsync<A extends unknown[], R>(fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  const ref = useRef(fn);
  ref.current = fn;
  return useCallback((...args: A) => ref.current(...args), []);
}

export function SessionView({ coordinator, onOpenTask, project, task, tagsById, agents, messages, running, blockedBy, transcriptLoading, onSend, onStart, onStop, onClear, clearConfirming, onConfirmClear, onCancelClear, onEdit, onReconnect, onSetStatus, onSetPriority, onSetModel, onSetReasoning, onSetPermission, onSetSandbox, onSetSendContext, onSetAutoStart, onSnooze, onUnsnooze, onQueueStart, onCancelQueuedStart, onResolveWithAI, onFixCi, onMerged, onPrCreated, onAnswer, onDecidePermission, onCancelQueued, onStartSuggestion, onAcceptSuggestion, onDismissSuggestion, onBack, mobile, railW, onRailWidth, onRailReset, railCollapsed, onRailCollapse, onRailExpand, diffRequest, reviewRequest, collapseTools = true }: {
  // Set when this pane is the coordinator chat: one conversation with no
  // worktree, so the diff rail, the git banners and the task controls are
  // left out and the composer is live before any session exists.
  coordinator?: CoordinatorInfo | null;
  // Jump to a task in another project, from a card in the coordinator chat.
  onOpenTask?: (projectId: string, taskId: string) => void;
  project: ProjectRow; task: TaskRow; tagsById: Map<string, TagRow>; agents: AgentsBundle; messages: Msg[]; running: boolean; blockedBy?: string[]; transcriptLoading?: boolean;
  onSend: (t: string) => void; onStart: () => void; onStop: () => void; onClear: () => void; onEdit: () => void;
  clearConfirming?: boolean; onConfirmClear?: () => void; onCancelClear?: () => void;
  // Deep-link to Settings → Models, for the transcript's "your login died" recovery button.
  onReconnect?: () => void;
  onSetStatus: (s: Status) => void; onSetPriority: (p: Priority) => void; onSetModel: (v: ModelPickerValue) => void;
  onSetReasoning: (r: string | null) => void; onSetPermission: (p: string | null) => void; onSetSandbox: (s: string | null) => void;
  onSetSendContext: (v: boolean) => void;
  // The blocked-task hero's "Start when unblocked" toggle (tasks.auto_start).
  onSetAutoStart: (v: boolean) => void;
  onSnooze: (until: number) => void; onUnsnooze: () => void;
  // Queue / un-queue a start at the usage-window reset (PATCH start_at; see ./queuedStart.ts).
  onQueueStart: (at: number) => void; onCancelQueuedStart: () => void;
  onResolveWithAI: (taskId: string) => Promise<ResolveResult>;
  onFixCi: (taskId: string) => Promise<{ ok: boolean; error?: string }>;
  onMerged?: () => void;
  onPrCreated?: (url: string) => void;
  onAnswer: (askId: string, questions: AskQuestion[], answers: AskAnswers) => void;
  onDecidePermission: (permId: string, decision: PermissionDecision, note: string, kind?: "settings" | "environment", priv?: { name?: string; value?: string }) => void;
  onCancelQueued: (pendingId: string) => void;
  // The Suggested tray's own three actions, reached from a suggestion card the
  // transcript settles onto the suggest_task call that filed the task. Passed
  // through so a suggestion started from the transcript behaves exactly like
  // one started from the tray.
  onStartSuggestion?: (taskId: string) => void | Promise<void>;
  onAcceptSuggestion?: (taskId: string) => void | Promise<void>;
  onDismissSuggestion?: (taskId: string) => void | Promise<void>;
  onBack?: () => void; mobile?: boolean;
  railW: number; onRailWidth: (w: number) => void; onRailReset: () => void;
  railCollapsed: boolean; onRailCollapse: () => void; onRailExpand: () => void;
  // Bumped by the shell's `d` key to bring the diff forward, the same move the
  // sync banner's "Review" makes. A value already set at mount is ignored.
  diffRequest?: number;
  // A Work Center review chip opened this task: bring the REVIEW tab (Review segment on phone) forward on one submission.
  reviewRequest?: ReviewFocus | null;
  /** Fold a finished turn's tool calls behind one disclosure row per run (./toolGroups.ts). */
  collapseTools?: boolean;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [statusOpen, setStatusOpen] = useState(false);
  // The header rail keeps what fits and puts the rest behind "More", which
  // expands it into wrapped rows carrying the full control set. What "fits"
  // is measured; see the railItems comment below.
  const railRef = useRef<HTMLDivElement>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [priOpen, setPriOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [effortOpen, setEffortOpen] = useState(false);
  const [permOpen, setPermOpen] = useState(false);
  const [view, setView] = useState<"chat" | "changes" | "review">("chat");
  // The REVIEW tab and the Review segment exist only for a task with at least one review request.
  const reviewsLoad = useTaskReviews(task.id, task.updated_at ?? 0);
  const reviews = reviewsLoad.data?.requests ?? [];
  // C3: "Ask agent to resubmit" opens the transcript composer, focused and empty (the Chat segment on phone).
  const [composerFocus, setComposerFocus] = useState(0);
  const askResubmit = useCallback(() => {
    if (mobile) setView("chat");
    setComposerFocus((n) => n + 1);
  }, [mobile]);
  const hasReview = reviews.length > 0;
  useEffect(() => { if (view === "review" && !hasReview) setView("chat"); }, [view, hasReview]);
  useEffect(() => {
    if (!reviewRequest || reviewRequest.n === 0) return;
    if (mobile) setView("review"); else if (railCollapsed) onRailExpand();
  }, [reviewRequest?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  // Sync banner / Changes tab coupling: both read the worktree's merge state,
  // so an accept/discard/land in Changes bumps `syncTick` to make the banner
  // re-read, and the banner's "Review" bumps `diffFocus` to bring the DIFF
  // rail tab forward. Mobile has no rail, so it switches the view instead.
  const [syncTick, setSyncTick] = useState(0);
  const onSyncChanged = useCallback(() => setSyncTick((n) => n + 1), []);
  const [diffFocus, setDiffFocus] = useState(0);
  // The banner's Accept & merge changes what a mounted Changes tab is showing
  // (its review state); it reloads on this counter, not on `syncTick`, which
  // Changes itself bumps and must not answer with a reload of its own.
  const [changesTick, setChangesTick] = useState(0);
  const onBannerChanged = useCallback(() => setChangesTick((n) => n + 1), []);
  const onReview = useCallback(() => {
    if (mobile) { setView("changes"); return; }
    if (railCollapsed) onRailExpand();
    setDiffFocus((n) => n + 1);
  }, [mobile, railCollapsed, onRailExpand]);
  const seenDiffRequest = useRef(diffRequest);
  useEffect(() => {
    if (diffRequest === seenDiffRequest.current) return;
    seenDiffRequest.current = diffRequest;
    onReview();
  }, [diffRequest, onReview]);
  const [clearEstimate, setClearEstimate] = useState<InternalUsageEstimate | null>(null);
  const sessions = useMemo(() => buildSessions(messages), [messages]);
  const isCoordinator = !!coordinator;
  const coordinatorName = coordinator?.name ?? "";
  const coordinatorAvatar = coordinator?.avatar ?? null;
  // Stable across renders: MessageView is memoized on it.
  const persona = useMemo<Persona | undefined>(
    () => (isCoordinator ? { name: coordinatorName, avatar: coordinatorAvatar } : undefined),
    [isCoordinator, coordinatorName, coordinatorAvatar],
  );
  const hasSession = isCoordinator || task.started === 1 || messages.length > 0;
  const awaiting = isAwaiting(task);
  // Live but silent for a long stretch (./idleTurn.ts). The turn is open, the
  // model just isn't producing, so the transcript shows the age beside the
  // typing dots and the held-open notice instead of a separate banner.
  const idleTurn = isIdleTurn(task, running) && !awaiting;
  useIdleClock(idleTurn);
  // Ask GitHub about this task's PR when the session is opened. The chip that
  // shows the answer lives in the diff toolbar, which a collapsed rail and the
  // mobile chat view don't render, so the trigger stays here, where "the user
  // opened this task" happens.
  usePrOpenRefresh(task.id, !!task.pr_url);
  const stableAnswer = useStableHandler(onAnswer);
  const stableDecidePermission = useStableHandler(onDecidePermission);
  const stableCancelQueued = useStableHandler(onCancelQueued);
  const stableClear = useStableHandler(onClear);
  const stableReconnect = useStableHandler(onReconnect);
  const provider = useMemo(() => taskProvider(project, task), [project, task]);
  // The plan meter's snapshots, keyed by agent id plus the gateway's own, so
  // only a snapshot that reports a reset gets the queue-at-reset offers (the
  // hero's button, the usage-limit notice's).
  const planUsage = usePlanUsage();
  const [providersMap, setProvidersMap] = useState<Map<string, PresentedProvider>>(new Map());
  useEffect(() => {
    let alive = true;
    apiFetch("/api/providers")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((body: { providers: PresentedProvider[] }) => {
        if (alive) setProvidersMap(new Map(body.providers.map((p) => [p.id, p] as const)));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  // Applies only when this task's turns actually draw on that plan.
  // The provider row selected on the task or project decides which snapshot
  // gates the next turn. A bundled provider uses the environment's plan, a
  // LiteLLM row uses the gateway budget, and every other row uses neither.
  const effectiveProviderId = task.provider_id ?? project.default_provider_id;
  const effectiveProvider = effectiveProviderId ? providersMap.get(effectiveProviderId) : null;
  const resetKey = useMemo(() => {
    if (!effectiveProviderId) return task.agent;
    if (!effectiveProvider) return null;
    if (effectiveProvider.type === "litellm") return GATEWAY_PLAN_ID;
    return effectiveProvider.bundled === task.agent ? task.agent : null;
  }, [effectiveProvider, effectiveProviderId, task.agent]);
  const resetAt = resetKey ? usageResetAt(planUsage[resetKey] ?? null) : null;
  const limitWindow = resetKey ? bindingWindow(planUsage[resetKey]) : null;
  const stableQueueStart = useStableHandler(onQueueStart);
  const stableCancelQueuedStart = useStableHandler(onCancelQueuedStart);
  const limitResume = useMemo<LimitResume>(
    () => ({ queuedAt: task.start_at, resetAt, window: limitWindow, onQueue: stableQueueStart, onCancel: stableCancelQueuedStart }),
    [task.start_at, resetAt, limitWindow, stableQueueStart, stableCancelQueuedStart],
  );
  // While this task's newest message is the usage-limit notice, the Usage
  // Center's at-limit note for the same plan offers the same resume action.
  const waitingOnLimit = !!messages.at(-1)?.content.includes(USAGE_LIMIT_NOTICE);
  useEffect(() => {
    if (!waitingOnLimit || !resetKey) return;
    publishOpenTaskLimit({ usageKey: resetKey, ...limitResume });
    return () => publishOpenTaskLimit(null);
  }, [waitingOnLimit, resetKey, limitResume]);
  // Retry for an approval-blocked failure (Transcript's APPROVAL_BLOCKED_NOTICE
  // branch): resend the user message that preceded the failure line. The Codex
  // driver has since negotiated a working approval policy, so the same message
  // goes through on the second attempt. Resolved at click time so the memoized
  // MessageView never needs the surrounding messages.
  const stableRetry = useStableHandler((msgId: string) => {
    const at = messages.findIndex((m) => m.id === msgId);
    for (let j = (at === -1 ? messages.length : at) - 1; j >= 0; j--) {
      if (messages[j].role === "user") { onSend(messages[j].content); return; }
    }
  });
  // Repair for a worktree-prep failure (Transcript's WORKTREE_REPAIR_NOTICE
  // branch): clear the stale lock, prune the stale registration, re-cut, then
  // send the message that never made it. An unstarted task has no user message
  // to resend, since the opening one is only persisted once the worktree
  // exists, so that case starts the task instead. Resolves to an error string
  // when the repair itself failed, so the button can show it.
  const stableRepairWorktree = useStableAsync(async (msgId: string): Promise<string | null> => {
    try {
      await jsend(`/api/tasks/${task.id}/repair-worktree`, "POST");
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
    const at = messages.findIndex((m) => m.id === msgId);
    for (let j = (at === -1 ? messages.length : at) - 1; j >= 0; j--) {
      if (messages[j].role === "user") { onSend(messages[j].content); return null; }
    }
    onStart();
    return null;
  });
  // The suggestion card's three actions, identity-stable for MessageView's memo
  // and bundled into one object so the memo isn't defeated by a fresh literal
  // each render. `project.id` rides along because the card has to know whether
  // the suggestion was filed here: Start navigates, and a cross-project card
  // doesn't offer it (see SuggestionView).
  //
  // useStableAsync rather than useStableHandler: the card re-reads the task as
  // soon as the action resolves, so a wrapper that dropped the promise would
  // have it refetching the state the action hasn't finished changing.
  const stableStartSuggestion = useStableAsync(async (id: string) => { await onStartSuggestion?.(id); });
  const stableAcceptSuggestion = useStableAsync(async (id: string) => { await onAcceptSuggestion?.(id); });
  const stableDismissSuggestion = useStableAsync(async (id: string) => { await onDismissSuggestion?.(id); });
  const suggestionActions = useMemo<SuggestionActions>(
    () => ({ projectId: project.id, onStart: stableStartSuggestion, onAccept: stableAcceptSuggestion, onDismiss: stableDismissSuggestion, inPlace: isCoordinator, onOpen: isCoordinator ? onOpenTask : undefined }),
    [project.id, stableStartSuggestion, stableAcceptSuggestion, stableDismissSuggestion, isCoordinator, onOpenTask],
  );
  // Worktree-relative path open in collaboration mode from a tool card, or
  // null. Dropped on task switch: the path was resolved against THAT task's
  // worktree, and the setter is passed to MessageView as-is (a stable identity,
  // so the memo holds).
  const [collab, setCollab] = useState<string | null>(null);
  useEffect(() => { setCollab(null); }, [task.id]);
  const closeCollab = useCallback(() => setCollab(null), []);
  // A markdown link to a file in the checkout opens through the same setter.
  // Memoized because Markdown is memo'd on it; an absolute path an agent
  // names is re-rooted against the worktree first, then the project's repo.
  const links = useMemo<MarkdownLinks>(() => ({
    taskId: task.id,
    roots: [task.worktree_path, project.repo_path].filter((r) => !!r),
    onOpen: setCollab,
  }), [task.id, task.worktree_path, project.repo_path]);
  useEffect(() => {
    if (!clearConfirming) { setClearEstimate(null); return; }
    let alive = true;
    jget<{ estimate: InternalUsageEstimate | null }>(`/api/tasks/${task.id}/clear`)
      .then((r) => { if (alive) setClearEstimate(r.estimate); })
      .catch(() => { if (alive) setClearEstimate(null); });
    return () => { alive = false; };
  }, [clearConfirming, task.id]);
  // Run-control pickers and feature gates come from this task's agent
  // capabilities, not a hardcoded list, so the options always match the agent
  // it runs under.
  const caps = capsFor(agents, task.agent);
  // The model chip/picker: a tree for this task's own environment, and the
  // provider catalog to resolve a {provider_id, model} pair into a label
  // ("via Provider" only when the version has more than one source or the
  // provider isn't the environment's bundled one). ModelPicker keeps its own
  // /api/providers cache internally, but doesn't export it, so this is a
  // second, page-scoped fetch rather than a shared cache.
  const { tree: modelTree } = useModelTree(task.agent);
  const modelLabelResolved = resolveModelLabel(modelTree, providersMap, { provider_id: task.provider_id, model: task.model });
  // ModelPicker's own connectedEnvOptions() takes AgentsResponseT (the raw
  // /api/agents shape); this component holds the client-normalized
  // AgentsBundle instead, so the same "connected" filter is inlined here
  // rather than fighting the two types' shapes into alignment.
  const connectedEnvOptions: ModelPickerEnvOption[] = agents.agents
    .filter((a) => a.status === "connected")
    .map((a) => ({ id: a.id, label: a.label }));
  const reasoningOpts = reasoningOptions(caps);
  const permissionOpts = permissionOptions(caps);
  const sandboxOpts = task.agent === "codex" ? codexSandboxOptions("Use the Codex Settings default, or follow the permission mode", "Inherit default") : [];
  // Usage chip: tokens split into fresh work and re-read cache (the raw total
  // is mostly cache reads and overstates what ran), and a dollar figure whose
  // presentation follows how this agent is signed in: a subscription login's
  // figure is an API-price equivalent covered by plan quota, not a bill. Both
  // derivations live in ./format so the wording has one home.
  const usage = usageSplit(task);
  const cost = costDisplay(findAgent(agents, task.agent), provider);
  const multiAgent = agents.agents.length > 1;
  // The question(s) the turn is parked on, lifted out of the transcript flow and
  // docked below it. A card left inline is at the mercy of whatever streams in
  // after it: one subagent returning a screenful scrolls it away, and nothing
  // then says an answer is owed. ./pendingPrompt.ts owns which rows qualify.
  const pendingIds = useMemo(
    () => pendingPromptIds(messages, promptsAreLive(task, running)),
    [messages, task.status, task.awaiting_input, running],
  );
  const pendingSet = useMemo(() => new Set(pendingIds), [pendingIds]);
  const pendingMsgs = useMemo(() => messages.filter((m) => pendingSet.has(m.id)), [messages, pendingSet]);
  // A docked card is the same fact as "not typing": the model is parked on the
  // user, not working, so the thinking dots would be promising output that
  // cannot arrive until the card is answered.
  const awaitingAnswer = pendingIds.length > 0;

  // Tool calls stay in the open only while the model is working. A lingering
  // session (model done, held open for background work) reads as finished, so
  // its calls fold like an ended turn's. `settledId` is the newest row seen
  // while not working: a wakeup resumes a lingering session without a user
  // message, and that row is then the only mark of where the new turn starts.
  const turnLive = running && !task.background_pending;
  const settledId = useRef<string | null>(null);
  const lastRowId = sessions.at(-1)?.messages.at(-1)?.id ?? null;
  useEffect(() => {
    if (!turnLive) settledId.current = lastRowId;
  }, [turnLive, lastRowId]);
  const grouped = useMemo(
    () => sessions.map((s, si) => groupTools(
      s.messages,
      !collapseTools ? 0 : si === sessions.length - 1 ? liveStart(s.messages, turnLive, settledId.current) : s.messages.length,
    )),
    [sessions, collapseTools, turnLive],
  );
  // Groups the user opened, by group key. Folded is the default, so a reload
  // or a task switch starts folded again.
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => { setOpenGroups(new Set()); }, [task.id]);
  const toggleGroup = useCallback((key: string) => setOpenGroups((prev) => {
    const next = new Set(prev);
    if (!next.delete(key)) next.add(key);
    return next;
  }), []);

  // Auto-scroll only while the user is parked at the bottom. If they scroll up to
  // read earlier output, we leave their position alone even as new messages stream
  // in, and surface a "jump to bottom" button instead.
  const pinned = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const bottom = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
    pinned.current = bottom;
    setAtBottom(bottom);
  }, []);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = "smooth") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    pinned.current = true;
    setAtBottom(true);
  }, []);

  // Jump between the user's own messages in the transcript. dir < 0 goes to the
  // previous one above the current scroll position, dir > 0 to the next below it;
  // queued (not-yet-sent) bubbles are excluded so nav only lands on real turns.
  const scrollToUserMsg = useCallback((dir: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const base = el.getBoundingClientRect().top;
    const tops = Array.from(el.querySelectorAll<HTMLElement>(".msg.user:not(.queued)"))
      .map((n) => n.getBoundingClientRect().top - base + el.scrollTop);
    if (!tops.length) return;
    const cur = el.scrollTop;
    const eps = 8;
    let target: number;
    if (dir < 0) {
      const prev = tops.filter((t) => t < cur - eps);
      target = prev.length ? prev[prev.length - 1] : tops[0];
    } else {
      const next = tops.filter((t) => t > cur + eps);
      target = next.length ? next[0] : tops[tops.length - 1];
    }
    el.scrollTo({ top: Math.max(0, target - 12), behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (pinned.current && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages.length, running, turnLive, pendingIds.length]);

  // Switching tasks (or in/out of chat view) always jumps to the latest.
  useEffect(() => {
    pinned.current = true;
    setAtBottom(true);
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [task.id, view]);

  const chatPane = (
    <>
      <div className="transcript-wrap">
      <div className="transcript" ref={scrollRef} onScroll={onScroll}>
        <div className="tw">
          {isCoordinator && !transcriptLoading && messages.length === 0 && (
            <div className="cointro">
              <CoordinatorAvatar name={coordinatorName} avatar={coordinatorAvatar} size={56} />
              <div className="cointro-t">{coordinatorName}</div>
              <div className="cointro-s">
                Tell {coordinatorName} what you want done. It works out which projects the request belongs in,
                starts tasks there, and reports back here when they finish.
              </div>
            </div>
          )}
          {transcriptLoading && messages.length === 0 && (
            // Snapshot hasn't streamed in yet: sketch a user turn and an agent
            // reply so opening a started task never flashes an empty chat.
            <div aria-hidden>
              <div className="session-label"><span className="ln" />Loading session<span className="ln" /></div>
              <div className="msg user" style={{ opacity: .7 }}>
                <div className="who"><Skel w={18} h={18} r={5} /><Skel w={34} h={9} /></div>
                <div className="msg-body"><Skel w="72%" h={12} /><Skel w="46%" h={12} style={{ marginTop: 9 }} /></div>
              </div>
              <div className="msg" style={{ opacity: .7 }}>
                <div className="who"><Skel w={18} h={18} r={5} /><Skel w={70} h={9} /></div>
                <Skel w="90%" h={11} />
                <Skel w="83%" h={11} style={{ marginTop: 8 }} />
                <Skel w="58%" h={11} style={{ marginTop: 8 }} />
                <Skel w="100%" h={34} r="var(--r)" style={{ marginTop: 12 }} />
              </div>
            </div>
          )}
          {sessions.map((s, si) => (
            <div key={s.n}>
              {si > 0 && s.summaryBefore && <SessionBreak summary={s.summaryBefore} />}
              <div className="session-label"><span className="ln" />Session {s.n}{si === sessions.length - 1 ? " · current" : ""}<span className="ln" /></div>
              {grouped[si].map((item) => {
                const renderRow = (m: Msg, mi: number) => {
                const prev = s.messages[mi - 1];
                // collapse the repeated "Claude Code" header across an assistant run (text → tool → text)
                const hideWho = m.role === "assistant" && !!prev && (prev.role === "assistant" || prev.role === "tool");
                // Only the newest message may offer to resume at the reset:
                // an older usage-limit notice describes a limit that has healed.
                const last = si === sessions.length - 1 && mi === s.messages.length - 1;
                // Docked below the transcript instead (pendingMsgs). `prev` above
                // still sees it, so the assistant run's header stays collapsed
                // exactly as it would have with the card in place.
                if (pendingSet.has(m.id)) return null;
                return <MessageView key={m.id} m={m} initial={!isCoordinator && mi === 0 && m.role === "user"} hideWho={hideWho} running={running} persona={persona} agent={task.agent} agentLabel={agentLabel(agents, task.agent)} onAnswer={stableAnswer} onDecidePermission={stableDecidePermission} onCancelQueued={stableCancelQueued} onClear={stableClear} onReconnect={stableReconnect} onRetry={stableRetry} onRepairWorktree={stableRepairWorktree} onCollaborate={setCollab} links={links} suggestionActions={suggestionActions} limitResume={last ? limitResume : undefined} />;
                };
                if (item.kind === "msg") return renderRow(item.m, item.index);
                const open = openGroups.has(item.key);
                return (
                  <ToolGroupView key={`g:${item.key}`} group={item} open={open} onToggle={toggleGroup}>
                    {open && item.rows.map((r) => renderRow(r.m, r.index))}
                  </ToolGroupView>
                );
              })}
            </div>
          ))}
          {/* The dots say "something is coming". While a reply is actually
              typing they are noise below the words themselves, so the live
              bubble supersedes them and they come back between items. */}
          {running && !awaitingAnswer && !messages.some((m) => m.streaming) && (
            // A lingering turn isn't "typing": the model stopped talking and
            // the session is held open for run_in_background work. Say so, or
            // the dots promise imminent output that may be minutes away.
            task.background_pending ? (
              <div className="msg assistant"><div className="who">{persona ? <CoordinatorAvatar name={persona.name} avatar={persona.avatar} size={18} /> : <Avatar who="cc" agent={task.agent} />} {persona?.name ?? "Agent"}</div><div className="msg-body"><span style={{ color: "var(--ink-2)", fontStyle: "italic" }}>{task.background_note ? `Session held open: ${task.background_note}. It resumes automatically.` : "Working in background. The session stays open until the task finishes."}</span>{idleTurn && <span className="idle-note" title={IDLE_TITLE}> {idleFor(task.idle_since ?? 0)}.</span>}</div></div>
            ) : (
              <div className="msg assistant"><div className="who">{persona ? <CoordinatorAvatar name={persona.name} avatar={persona.avatar} size={18} /> : <Avatar who="cc" agent={task.agent} />} {persona?.name ?? "Agent"}</div><div className="msg-body">{idleTurn
                // The dots keep promising output. After this long they are the
                // wrong promise on their own, so the gap goes next to them
                // without removing them: the turn is still live and may simply
                // be inside a long tool call.
                ? <><span className="typing"><i /><i /><i /></span><span className="idle-note" title={IDLE_TITLE}> {idleFor(task.idle_since ?? 0)}.</span></>
                : <span className="typing"><i /><i /><i /></span>}</div></div>
            )
          )}
          {/* Follow-ups queued mid-turn, pinned below the live turn. They
              send in order once it ends. */}
          {messages.filter((m) => m.role === "queued").map((m) => (
            <MessageView key={m.id} m={m} initial={false} hideWho={false} onAnswer={stableAnswer} onDecidePermission={stableDecidePermission} onCancelQueued={stableCancelQueued} links={links} suggestionActions={suggestionActions} />
          ))}
        </div>
      </div>
      <div className="msg-nav">
        <button className="msg-nav-btn" onClick={() => scrollToUserMsg(-1)} title="Previous message" aria-label="Scroll to previous message">
          {Icon.chevUp()}
        </button>
        <button className="msg-nav-btn" onClick={() => scrollToUserMsg(1)} title="Next message" aria-label="Scroll to next message">
          {Icon.chevDown()}
        </button>
        {!atBottom && (
          <button className="msg-nav-btn" onClick={() => scrollToBottom()} title="Jump to latest" aria-label="Jump to latest">
            {Icon.toBottom()}
          </button>
        )}
      </div>
      </div>
      {pendingMsgs.length > 0 && (
        // Outside .transcript-wrap on purpose: the wrap's bottom edge is what
        // .msg-nav anchors to, so a dock inside it would sit under the jump
        // buttons. Here the nav stays on the transcript and the dock owns the
        // strip above the composer.
        <div className="prompt-dock" role="group" aria-label="Waiting for your answer">
          <div className="prompt-dock-in">
            {pendingMsgs.map((m) => (
              <MessageView key={m.id} m={m} initial={false} hideWho persona={persona} agent={task.agent} agentLabel={agentLabel(agents, task.agent)} onAnswer={stableAnswer} onDecidePermission={stableDecidePermission} onCancelQueued={stableCancelQueued} links={links} suggestionActions={suggestionActions} />
            ))}
          </div>
        </div>
      )}
      <Composer task={task} agentLabel={isCoordinator ? coordinatorName : agentLabel(agents, task.agent)} disabled={task.started !== 1 && !isCoordinator} running={running} onSend={onSend} onStop={onStop} onClear={onClear} focusSignal={composerFocus} onFocusConsumed={() => setComposerFocus(0)} />
    </>
  );

  // Cumulative spend for the task. The first thing off the rail when the pane
  // gets narrow: it answers a question nobody asks mid-turn.
  const showUsage = task.cost_usd > 0 || task.total_tokens > 0 || task.unpriced_turns > 0;
  const usageChip = (
    <span className="usage-chip" title={usageTooltip(usage, task.cost_usd, cost, task.unpriced_turns)}>
      {fmtTokens(usage.fresh)} tok
      {usage.cacheRead > 0 && <> <span className="usage-dot">·</span> <span className="usage-cached">{fmtTokens(usage.cacheRead)} cached</span></>}
      {/*
       * The "~" qualifies a number (an estimate, or a plan-quota equivalent).
       * When every turn was unpriced there is no number: fmtCostTotal prints
       * a dash instead, and prefixing that dash with "~" would qualify
       * nothing.
       */}
      {cost.show && <> <span className="usage-dot">·</span> {cost.approx && !(task.unpriced_turns > 0 && task.cost_usd <= 0) && "~"}{fmtCostTotal(task.cost_usd, task.unpriced_turns)}</>}
    </span>
  );

  // The status picker: the control that answers "what state is this task in"
  // and flips it. It is the one item pinned to the rail at every width, so a
  // phone shows it beside "More" with everything else collapsed under the same
  // rule that keeps it on a desktop.
  const statusCtl = (
    <div style={{ position: "relative" }}>
      <button className={`status-ctl ${awaiting ? "awaiting" : ""}`} onClick={(e) => { e.stopPropagation(); setStatusOpen((o) => !o); setPriOpen(false); setModelOpen(false); setEffortOpen(false); setPermOpen(false); }}>
        <StatusDot status={task.status} running={running} awaiting={awaiting} background={!awaiting && running && !!task.background_pending} />
        <span className="cv">{awaiting ? AWAIT_LABEL : SLABEL[task.status]}</span>
        {Icon.chevDown()}
      </button>
      {statusOpen && (
        <Popover onClose={() => setStatusOpen(false)}>
          {STATUSES.map((s) => (
            <div key={s} className="pop-item" onClick={() => { onSetStatus(s); setStatusOpen(false); }}>
              <StatusDot status={s} />
              <div><div>{SLABEL[s]}</div><div className="pi-sub">{SSUB[s]}</div></div>
              {task.status === s && <span className="pi-check">{Icon.check()}</span>}
            </div>
          ))}
        </Popover>
      )}
    </div>
  );

  // Chat / Changes, mobile only. There is no room for the DIFF rail beside the
  // transcript, so this is how you get to it.
  const viewSeg = (
    <div className="viewseg">
      <button className={`viewseg-btn ${view === "chat" ? "on" : ""}`} onClick={() => setView("chat")}>Chat</button>
      <button className={`viewseg-btn ${view === "changes" ? "on" : ""}`} onClick={() => setView("changes")}>Changes</button>
      {hasReview && (
        <button className={`viewseg-btn ${view === "review" ? "on" : ""}`} onClick={() => setView("review")}>
          Review{needsDecision(reviews) && <span className="wc-rv-tabdot" role="img" aria-label="decision pending" />}
        </button>
      )}
    </div>
  );

  const modelCtl = (
    <div style={{ position: "relative" }}>
      <button className="status-ctl" title={`Model this task's ${agentLabel(agents, task.agent)} session uses`} onClick={(e) => { e.stopPropagation(); setModelOpen((o) => !o); setStatusOpen(false); setPriOpen(false); setEffortOpen(false); setPermOpen(false); }}>
        {Icon.spark()}
        {/*
         * The chip says INHERIT_LABEL, never "Default": the same word the
         * picker's head uses, so the two read as the same state. "via
         * Provider" only when resolveModelLabel says the version has more
         * than one source or the provider isn't the environment's bundled one.
         */}
        <span className="cv">
          {modelLabelResolved
            ? modelLabelResolved.via ? `${modelLabelResolved.name} via ${modelLabelResolved.via}` : modelLabelResolved.name
            : INHERIT_LABEL}
        </span>
        {task.resolved_model && <span className="model-badge" title={`Last ran on ${task.resolved_model}`}>{modelLabel(task.resolved_model, caps)}</span>}
        {Icon.chevDown()}
      </button>
      {modelOpen && (
        <ModelPicker
          variant={mobile ? "sheet" : "popover"}
          value={{ agent: task.agent, provider_id: task.provider_id, model: task.model }}
          onChange={onSetModel}
          onClose={() => setModelOpen(false)}
          inherit={{ label: "Project default" }}
          env={{ current: task.agent, options: connectedEnvOptions, projectDefault: project.default_agent }}
        />
      )}
    </div>
  );

  // Effort and permissions are two chips so each shows its own current value.
  // The effort chip is absent when the agent offers no reasoning levels, since
  // its only option would be the inherit head.
  const effortCtl = reasoningOpts.length > 1 && (
    <div style={{ position: "relative" }}>
      <button className="status-ctl" title="Reasoning effort for this task" onClick={(e) => { e.stopPropagation(); setEffortOpen((o) => !o); setPermOpen(false); setModelOpen(false); setStatusOpen(false); setPriOpen(false); }}>
        {Icon.bolt()}
        <span className="cv">{reasoningOpts.find((r) => r.value === task.reasoning)?.label ?? INHERIT_LABEL}</span>
        {Icon.chevDown()}
      </button>
      {effortOpen && (
        <Popover onClose={() => setEffortOpen(false)}>
          <div className="pop-sec">Reasoning</div>
          {reasoningOpts.map((r) => (
            <Fragment key={r.label}>
              <div className="pop-item" onClick={() => { onSetReasoning(r.value); setEffortOpen(false); }}>
                <div><div>{r.label}</div><div className="pi-sub">{r.sub}</div></div>
                {(task.reasoning ?? null) === r.value && <span className="pi-check">{Icon.check()}</span>}
              </div>
              {r.value === null && <div className="divider" />}
            </Fragment>
          ))}
        </Popover>
      )}
    </div>
  );

  const permCtl = (
    <div style={{ position: "relative" }}>
      <button className="status-ctl" title="Permission mode for this task" onClick={(e) => { e.stopPropagation(); setPermOpen((o) => !o); setEffortOpen(false); setModelOpen(false); setStatusOpen(false); setPriOpen(false); }}>
        {Icon.lock()}
        <span className="cv">{permissionOpts.find((p) => p.value === task.permission_mode)?.label ?? INHERIT_LABEL}</span>
        {Icon.chevDown()}
      </button>
      {permOpen && (
        <Popover onClose={() => setPermOpen(false)}>
          <div className="pop-sec">Permission</div>
          {permissionOpts.map((p) => (
            <Fragment key={p.label}>
              <div className="pop-item" onClick={() => { onSetPermission(p.value); setPermOpen(false); }}>
                <div><div>{p.label}</div><div className="pi-sub">{p.sub}</div></div>
                {(task.permission_mode ?? null) === p.value && <span className="pi-check">{Icon.check()}</span>}
              </div>
              {/* Claude's own mode is spelled "default"; the rule keeps it
                  from reading as a second copy of the inherit head. */}
              {p.value === null && <div className="divider" />}
            </Fragment>
          ))}
          {sandboxOpts.length > 0 && <>
            <div className="divider" />
            <div className="pop-sec">Sandbox</div>
            {sandboxOpts.map((s) => (
              <Fragment key={s.label}>
                <div className="pop-item" onClick={() => { onSetSandbox(s.value); setPermOpen(false); }}>
                  <div><div>{s.label}</div><div className="pi-sub">{s.sub}</div></div>
                  {(task.sandbox_mode ?? null) === s.value && <span className="pi-check">{Icon.check()}</span>}
                </div>
                {s.value === null && <div className="divider" />}
              </Fragment>
            ))}
          </>}
        </Popover>
      )}
    </div>
  );

  const priCtl = (
    <div style={{ position: "relative" }}>
      <button className="status-ctl" onClick={(e) => { e.stopPropagation(); setPriOpen((o) => !o); setStatusOpen(false); setModelOpen(false); setEffortOpen(false); setPermOpen(false); }}>
        {Icon.flag()} <span className="cv">{PLABEL[task.priority]}</span>
      </button>
      {priOpen && (
        <Popover onClose={() => setPriOpen(false)}>
          {PRIORITIES.map((p) => (
            <div key={p} className="pop-item" onClick={() => { onSetPriority(p); setPriOpen(false); }}>
              <span className={`pri ${p}`}>{PLABEL[p].toUpperCase()}</span>
              {task.priority === p && <span className="pi-check">{Icon.check()}</span>}
            </div>
          ))}
        </Popover>
      )}
    </div>
  );

  // Snoozing, beside the status it does not change: the status is the category
  // this task drops back into when the deadline passes. While parked, the
  // control becomes the wake button and says when it would have come back on
  // its own.
  const snoozeCtl = isSnoozed(task) ? (
    <button className="status-ctl snz-on" title={`Snoozed: wakes ${wakeLabel(task.snoozed_until)}. Click to wake it now.`}
      onClick={onUnsnooze}>
      {Icon.moon()} <span className="cv">Wakes {wakeLabel(task.snoozed_until)}</span>
    </button>
  ) : (
    <SnoozeButton className="status-ctl" label="Snooze" onSnooze={onSnooze} />
  );

  // A started task queued to resume at the usage-window reset: the chip is the
  // cancel, the way the snoozed chip is the wake.
  const queuedCtl = (
    <button className="status-ctl snz-on" title={`Resumes on its own ${wakeLabel(task.start_at)}, once the usage window resets. Click to cancel.`}
      onClick={onCancelQueuedStart}>
      {Icon.clock()} <span className="cv">Resumes {wakeLabel(task.start_at)}</span>
    </button>
  );

  // The counterpart to TaskHero's Edit button, which only exists before the
  // first session. Everything in that modal still applies to a task that has
  // run: its title and description are the agent's task context on every
  // future turn, its dependencies still gate it, and it can still be re-filed
  // under another project (by discarding the worktree it cut from this one).
  // Not disabled mid-turn: the transcript has replaced the only surface
  // showing the description, so the modal is the only way left to read or
  // copy it while a turn is live. Nothing in there is unsafe against a running
  // turn: the description is injected at session start, so an edit can't reach
  // the turn in flight, the agent picker is gated on `running`, Move is
  // refused by the server with the reason shown inline, and Delete aborts the
  // turn under the task lock before it tears the worktree down.
  const editBtn = (
    <button className="btn btn-line btn-sm" title="View & edit title, description, dependencies; or move this task to another project" onClick={onEdit}>{Icon.edit()} Edit</button>
  );

  const clearBtn = (
    <button className="btn btn-line btn-sm" title="Save summary & start a fresh context window" onClick={onClear} disabled={running}>{Icon.clear()} /clear</button>
  );

  // The header's control rail, in DOM order, each item carrying the order it
  // comes OFF the rail when there isn't room for everything (`drop`: 1 goes
  // first). An item with no `drop` is pinned: the status, because it is the one
  // thing a glance at a session is for; Chat/Changes on a phone, which is the
  // only way to the diff there; a queued resume, which is its own cancel; and
  // Reclaim, which renders nothing at all until this task's work has landed.
  //
  // The collapse is progressive rather than a breakpoint, since there is no
  // single width to pick one at: this pane is a 390px phone, a dragged-narrow
  // middle column and a full-screen desktop, and its own content changes width
  // underneath it. `useOverflowRail` measures instead, and whatever it drops
  // stays one click away behind "More", which wraps the whole set into rows,
  // driven by the fit rather than by being a phone.
  const allRailItems: { key: string; node: ReactNode; drop?: number }[] = [];
  const railItems = allRailItems;
  if (mobile && hasSession) railItems.push({ key: "view", node: viewSeg });
  // Live PR state is NOT here. It moved to the diff toolbar (app/TaskChanges.tsx
  // via ./PrChip), beside the Create PR / Squash & merge buttons it reports on.
  // On a phone the header and the diff are separate views, so a chip up here
  // meant reading the PR's state in one view and acting on it in the other.
  // The open-the-task refresh trigger stays with the session (usePrOpenRefresh,
  // called above), because a collapsed rail renders no chip and still wants a
  // fresh answer waiting when the user opens the diff.
  // Once this task's work has LANDED, one click frees the checkout, deletes the
  // local branch and marks it done (lib/reclaim.ts). Never collapsed away: it is
  // a one-shot action on a task that is finished with, not a standing control.
  railItems.push({ key: "reclaim", node: <ReclaimButton task={task} /> });
  if (showUsage) railItems.push({ key: "usage", node: usageChip, drop: 1 });
  railItems.push({ key: "model", node: modelCtl, drop: 8 });
  if (effortCtl) railItems.push({ key: "effort", node: effortCtl, drop: 3 });
  railItems.push({ key: "perm", node: permCtl, drop: 4 });
  railItems.push({ key: "pri", node: priCtl, drop: 2 });
  railItems.push({ key: "status", node: statusCtl });
  railItems.push({ key: "snooze", node: snoozeCtl, drop: 6 });
  if (hasSession && isQueuedStart(task) && !running) railItems.push({ key: "queued", node: queuedCtl });
  // Ahead of Snooze in the collapse, and only just behind the model picker: on
  // a task that has run, this modal is the ONLY surface left showing the
  // description (see its comment above), so it is the last read-only route to
  // "what did I actually ask for?" rather than one more control.
  if (hasSession) railItems.push({ key: "edit", node: editBtn, drop: 7 });
  if (hasSession && task.started === 1) railItems.push({ key: "clear", node: clearBtn, drop: 5 });

  // The coordinator chat keeps what applies to a conversation: spend, model,
  // effort and /clear. Status, priority, permissions, snooze, Edit, Reclaim
  // and the phone's Changes tab all describe a task with a checkout.
  if (isCoordinator) {
    const keep = new Set(["usage", "model", "effort", "clear"]);
    for (let i = allRailItems.length - 1; i >= 0; i--) if (!keep.has(allRailItems[i].key)) allRailItems.splice(i, 1);
  }

  const dropOrder = railItems.filter((i) => i.drop !== undefined).sort((a, b) => a.drop! - b.drop!);
  // What the rail is currently rendering, at the granularity that changes its
  // width: which items are on it, and the labels they draw rather than the
  // values behind them. `usage.fresh` moves on every streamed event and
  // "64k tok" doesn't, and this string is what retires the widths
  // useOverflowRail measured against.
  const railSig = [
    railItems.map((i) => i.key).join(","), task.status, awaiting, task.model ?? "", task.resolved_model ?? "",
    task.reasoning ?? "", task.permission_mode ?? "", task.priority, isSnoozed(task) && wakeLabel(task.snoozed_until),
    isQueuedStart(task) && wakeLabel(task.start_at), fmtTokens(usage.fresh), fmtTokens(usage.cacheRead),
    cost.show && fmtCostTotal(task.cost_usd, task.unpriced_turns), task.pr_state ?? "", task.pr_checks ?? "", task.pr_review ?? "",
  ].join("|");
  const hiddenCount = useOverflowRail(railRef, dropOrder.length, railSig, !toolsOpen);
  const hiddenKeys = new Set(dropOrder.slice(0, hiddenCount).map((i) => i.key));
  const railShown = toolsOpen ? railItems : railItems.filter((i) => !hiddenKeys.has(i.key));

  return (
      <div className="session">
        <div className="sess-head">
          {onBack && <button className="mobile-back" onClick={onBack} title="Back to tasks" aria-label="Back to tasks">{Icon.chevRight({ style: { transform: "rotate(180deg)" } })}</button>}
          <div className="sh-main">
            <div className="crumb">
              {isCoordinator ? (
                <><CoordinatorAvatar name={coordinatorName} avatar={coordinatorAvatar} size={16} /> Coordinator <span className="sep">/</span> all projects</>
              ) : (
                <>
                <span className="pic" style={{ width: 16, height: 16, borderRadius: 5, background: project.color, display: "grid", placeItems: "center", color: "#fff", fontSize: 9, fontWeight: 700 }}>{project.name[0]}</span>
                {project.name} <span className="sep">/</span> task
                </>
              )}
              {/*
               * Tags are identity, not controls, so they sit here rather than
               * on the rail below, where they'd compete with the pickers for
               * room on a narrow pane. Here they compete only with a
               * fixed-length breadcrumb, and the line clips from the right.
               * Clicking one still lights that tag's chip in the list/board
               * exactly as the row badges do.
               */}
              {task.tag_ids.length > 0 && <span className="sep">·</span>}
              <TagBadges tagIds={task.tag_ids} tagsById={tagsById} max={mobile ? 1 : 2} onSelect={(id) => selectOneTag(project.id, id)} />
            </div>
            {/*
             * The agent badge sits on the title line, not the breadcrumb: it
             * is a property of the session the title names, it renders only
             * on an instance with more than one agent connected, and as a
             * mark it costs the title a logo's width, not a word's.
             */}
            <div className="sh-title">
              <AgentBadge agent={task.agent} label={agentLabel(agents, task.agent)} multi={multiAgent} />
              <ProviderBadge provider={provider} />
              {task.title}
            </div>
          </div>
          {/* One rail at every width. It renders what fits and hands the rest
              to "More", which wraps the whole set into rows. */}
          <div ref={railRef} className={`sh-tools${toolsOpen ? " open" : ""}`}>
            {railShown.map((i) => <Fragment key={i.key}>{i.node}</Fragment>)}
            {(hiddenCount > 0 || toolsOpen) && (
              <button className={`status-ctl${toolsOpen ? " on" : ""}`} aria-expanded={toolsOpen}
                title={toolsOpen ? "Hide the controls that didn't fit" : "Show the controls that didn't fit"}
                onClick={() => setToolsOpen((o) => !o)}>
                {Icon.dots()} <span className="cv">{toolsOpen ? "Less" : "More"}</span>
              </button>
            )}
          </div>
        </div>

        {hasSession && !isCoordinator && (
          <SyncBanner taskId={task.id} running={running} refresh={syncTick} prMode={project.landing_mode === "pr"} onResolveWithAI={onResolveWithAI} onSendPrompt={onSend} onSwitchToChat={() => setView("chat")} onReview={onReview} onMerged={onMerged} onChanged={onBannerChanged} />
        )}

        {/*
         * Red PR banner sits under the sync banner: a task that is both
         * behind its base and red should be caught up first, since the
         * catch-up is what its next CI run will actually test.
         */}
        {isPrRed(task) && (
          <CiBanner task={task} running={running} onFixCi={onFixCi} onSwitchToChat={() => setView("chat")} />
        )}

        {clearConfirming && (
          <div className="clear-confirm">
            <span>Save a summary and start a fresh context?</span>
            {clearEstimate && <span className="job-cost-hint">Estimated to use {fmtJobCost(clearEstimate)}</span>}
            <span className="spacer" />
            <button className="btn btn-ghost btn-sm" onClick={onCancelClear}>Cancel</button>
            <button className="btn btn-accent btn-sm" onClick={onConfirmClear}>{Icon.clear()} Confirm /clear</button>
          </div>
        )}

        {isCoordinator ? (
          <div className="sess-split" style={{ gridTemplateColumns: "minmax(0,1fr)" }}>
            <div className="sess-main">{chatPane}</div>
          </div>
        ) : !hasSession ? (
          <TaskHero task={task} project={project} onStart={onStart} onEdit={onEdit} onSetSendContext={onSetSendContext} onSetAutoStart={onSetAutoStart} running={running} blockedBy={blockedBy} resetAt={resetAt} limitWindow={limitWindow} onQueueStart={onQueueStart} onCancelQueuedStart={onCancelQueuedStart} links={links} />
        ) : !mobile ? (
          // Desktop: transcript beside the DIFF / PREVIEW / CONTEXT rail. The
          // zero-width seam between them holds the drag handle (a 0px grid track),
          // so the rail can be resized just like the projects/tasks columns.
          // Collapsed, the rail is swapped for a slim spine that restores it,
          // handing the full width to the transcript, mirroring the side columns.
          railCollapsed ? (
            <div className="sess-split" style={{ gridTemplateColumns: "minmax(0,1fr) 30px" }}>
              <div className="sess-main">{chatPane}</div>
              <ColRail label="Diff & Context" right onExpand={onRailExpand} />
            </div>
          ) : (
            <div className="sess-split" style={{ gridTemplateColumns: `minmax(0,1fr) 0px min(${railW}px, max(0px, 100% - min(${SESS_MAIN_MIN}px, 50%)))` }}>
              <div className="sess-main">{chatPane}</div>
              <ColResize
                side="right" min={RAIL_W.min} max={RAIL_W.max}
                onWidth={onRailWidth} onReset={onRailReset}
              />
              <SessionRail
                project={project} task={task} sessions={sessions} running={running} reportsContext={caps?.reportsContext !== false}
                onResolveWithAI={onResolveWithAI} onMerged={onMerged} onPrCreated={onPrCreated} onSyncChanged={onSyncChanged} focusDiff={diffFocus} refreshChanges={changesTick} reviews={reviews} reviewFocus={reviewRequest ?? null} onOpenDocument={setCollab} onAskResubmit={askResubmit} onReviewChanged={reviewsLoad.reload} onClear={onClear} onCollapse={onRailCollapse} onSwitchToChat={() => { /* desktop transcript is always visible */ }}
                onSend={onSend}
              />
            </div>
          )
        ) : view === "review" && hasReview ? (
          <ReviewPane taskId={task.id} reviews={reviews} focus={reviewRequest ?? null} mobile onOpenDiff={() => setView("changes")} onOpenDocument={setCollab} onAskResubmit={askResubmit} onChanged={reviewsLoad.reload} />
        ) : view === "changes" ? (
          <TaskChanges taskId={task.id} taskTitle={task.title} diffTarget={task.diff_target_path ?? ""} repoPath={project.repo_path} projectId={project.id} running={running} pr={task} landingMode={project.landing_mode} onMerged={onMerged} onPrCreated={onPrCreated} onSyncChanged={onSyncChanged} refresh={changesTick} onSend={onSend} onResolveWithAI={async (id) => {
            const res = await onResolveWithAI(id);
            // A resolution turn started (conflicts, not a clean merge), so jump
            // back to Chat so the user sees the message stream in. When nothing
            // was left to resolve, no turn starts, and this tab's review state
            // is the right place to stay.
            if (res.resolving) setView("chat");
            return res;
          }} />
        ) : (
          chatPane
        )}
      {/* Collaboration mode opened from a transcript tool card (the Changes
          tab mounts its own for files it lists). Same modal, same send path. */}
      {collab && (
        <CollabDoc key={collab} taskId={task.id} file={collab} running={running} onClose={closeCollab} onSend={onSend} links={links} />
      )}
      </div>
  );
}
