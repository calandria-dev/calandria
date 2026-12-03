"use client";

import { useEffect, useState } from "react";
import { Icon } from "../icons";
import TaskChanges, { type ResolveResult } from "../TaskChanges";
import { fmtTokens } from "./format";
import { clientFeatures } from "@/lib/features";
import type { ServiceInfo } from "@/lib/types";
import type { ReviewView } from "@/lib/reviews/types";
import type { ProjectRow, TaskRow } from "./types";
import { ReviewPane, type ReviewFocus } from "./ReviewPane";
import { needsDecision } from "./reviewModel";
import { apiFetch } from "./api";

type Tab = "diff" | "preview" | "context" | "review";
type Session = { n: number; summaryBefore: string | null };

// The live URL a project's dev server is reachable at when no registered
// service reports one: local dev hits the project's stable port directly.
function fallbackUrl(project: ProjectRow): string | null {
  return project.port ? `http://localhost:${project.port}` : null;
}

// Prefer what the service registry reports (on a hosted instance that's the
// public <slug>--<host> URL, exactly what the agent/user should open).
function useLiveUrl(project: ProjectRow): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let dead = false;
    setUrl(null);
    apiFetch(`/api/projects/${project.id}/services`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { services?: ServiceInfo[] } | null) => {
        if (dead || !j?.services) return;
        const withUrl = j.services.filter((s) => s.url);
        const live = withUrl.find((s) => s.status === "running" || s.status === "starting");
        setUrl((live ?? withUrl[0])?.url ?? null);
      })
      .catch(() => { /* fall back below */ });
    return () => { dead = true; };
  }, [project.id]);
  return url ?? fallbackUrl(project);
}

function PreviewPane({ project }: { project: ProjectRow }) {
  const url = useLiveUrl(project);
  const [copied, setCopied] = useState(false);
  const display = url ? url.replace(/^https?:\/\//, "") : "no dev server configured";
  const copy = async () => { if (!url) return; try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* clipboard blocked */ } };
  return (
    <div className="rail-pad">
      <div className="prev-frame">
        <div className="prev-chrome">
          <span className="prev-dots"><i /><i /><i /></span>
          <span className="prev-addr"><span className="prev-live" />{display}</span>
        </div>
        <div className="prev-body">
          <div className="prev-grid" />
          <div className="prev-mock">
            <div className="pm-title">{project.name}</div>
            <div className="pm-bar w60" />
            <div className="pm-bar w80" />
            <div className="pm-rows"><div className="pm-row" /><div className="pm-row" /><div className="pm-row" /></div>
            <div className="pm-cta">Live build</div>
          </div>
        </div>
      </div>
      <div className="prev-actions">
        {url ? <a className="btn btn-line" href={url} target="_blank" rel="noopener noreferrer">{Icon.external()} Open live</a> : <button className="btn btn-line" disabled>{Icon.external()} Open live</button>}
        <button className="btn btn-line" onClick={copy} disabled={!url}>{copied ? Icon.check() : Icon.copy()} {copied ? "Copied" : "Copy link"}</button>
      </div>
      <div className="prev-note">Every running project gets a real URL you can open on your phone or share with a teammate. No deploy step.</div>
    </div>
  );
}

function ContextPane({ task, sessions, running, onClear, reportsContext }: { task: TaskRow; sessions: Session[]; running: boolean; onClear: () => void; reportsContext: boolean }) {
  const pct = Math.min(100, Math.max(0, Math.round(task.context_pct)));
  // An estimated figure is the last usage report's input side, which sums every
  // request of a tool-heavy turn, so it over-reads. The label says so instead of
  // presenting spend as occupancy. A Claude task from before measurement existed
  // heals on its next turn; a Codex task never will.
  const estimated = task.context_estimated && task.context_tokens > 0;
  // A provider override (lib/store.ts taskContextWindow) means there is no window
  // to be a percentage of: the catalog sizes the vendor's models, and this task is
  // running someone else's, so the count is reported bare instead of as a
  // fraction of an invented number.
  const unknownWindow = !(task.context_window > 0);
  const note = unknownWindow
    ? "Calandria can't size this model: a local or custom endpoint doesn't publish its context window. The token count shown is real; a percentage wouldn't be."
    : estimated
      ? reportsContext
        ? "Estimated from the last turn's usage report. Measured occupancy arrives with the next turn."
        : "Estimated from the last turn's usage report: this agent reports the turn's totals, not the window's contents, so a tool-heavy turn over-reads."
      : "Tokens in the window as of the latest model request, as reported by the agent.";
  return (
    <div className="rail-pad">
      <div className="ctxw-head">
        <span className="rail-eyebrow">CONTEXT WINDOW</span>
        <span className="ctxw-pct" title={note}>
          {unknownWindow
            ? `window unknown${task.context_tokens > 0 ? ` · ${fmtTokens(task.context_tokens)} tok used` : ""}`
            : `${estimated ? "≈ " : ""}${pct}% used${task.context_tokens > 0 ? ` · ${fmtTokens(task.context_tokens)} tok` : ""}`}
        </span>
      </div>
      <div className="ctxw-meter"><div className="ctxw-fill" style={{ width: `${unknownWindow ? 0 : pct}%` }} /></div>

      <div className="ctxw-timeline">
        {sessions.map((s, i) => {
          const current = i === sessions.length - 1;
          return (
            <div key={s.n} className={`ctxw-node ${current ? "current" : "done"}`}>
              <span className="ctxw-dot" />
              <div className="ctxw-name">Window {s.n} · {current ? "current" : "summarized"}</div>
              <div className="ctxw-desc">
                {current
                  ? "Carried the prior summary forward and resumed here."
                  : "Condensed to a summary when this window closed."}
              </div>
            </div>
          );
        })}
      </div>

      <button className="btn btn-line ctxw-clear" onClick={onClear} disabled={running || task.started !== 1}>{Icon.clear()} Clear context now</button>
      <div className="ctxw-foot">Clearing condenses the transcript and seeds a fresh window.</div>
    </div>
  );
}

export function SessionRail({ project, task, sessions, running, reportsContext = true, onResolveWithAI, onMerged, onPrCreated, onSyncChanged, focusDiff, refreshChanges, onClear, onCollapse, onSwitchToChat, onSend, reviews, reviewFocus, onOpenDocument, onAskResubmit, onReviewChanged }: {
  project: ProjectRow; task: TaskRow; sessions: Session[]; running: boolean;
  reportsContext?: boolean; // the task's agent measures context occupancy (capabilities.reportsContext); decides how an estimate is explained
  onResolveWithAI: (taskId: string) => Promise<ResolveResult>;
  onMerged?: () => void;
  onPrCreated?: (url: string) => void;
  onSyncChanged?: () => void; // Changes mutated the merge state, see TaskChanges
  // Bumped by the parent to bring the DIFF tab forward (the sync banner's
  // "Review" for a resolved merge): the tab is this rail's own state, so a
  // counter is the only way in from outside without lifting it.
  focusDiff?: number;
  refreshChanges?: number; // bumped when something outside this rail (the sync banner) changed the merge state
  onClear: () => void; onCollapse: () => void; onSwitchToChat: () => void;
  onSend: (t: string) => void; // review comments' "Send to agent", same path chat uses
  // REVIEW exists only for a task with at least one review request (empty or absent = no tab).
  // `reviewFocus` is bumped by a Work Center chip and brings the tab forward on one submission.
  reviews?: ReviewView[];
  reviewFocus?: ReviewFocus | null;
  onOpenDocument?: (path: string) => void;
  onAskResubmit?: () => void;
  onReviewChanged?: () => void;
}) {
  // PREVIEW (project live-URL view) rides on the remote-execution backend, which
  // isn't real yet, so it stays behind a flag (default off) until the live URL
  // works. See lib/features.ts.
  const showPreview = clientFeatures().livePreview;
  const [tab, setTab] = useState<Tab>("diff");
  useEffect(() => { if (focusDiff) setTab("diff"); }, [focusDiff]);
  const hasReview = (reviews?.length ?? 0) > 0;
  useEffect(() => { if (reviewFocus && reviewFocus.n > 0 && hasReview) setTab("review"); }, [reviewFocus?.n, hasReview]); // eslint-disable-line react-hooks/exhaustive-deps
  // A task that loses its review requests (switching tasks) must not leave an empty tab selected.
  useEffect(() => { if (tab === "review" && !hasReview) setTab("diff"); }, [tab, hasReview]);
  const Tab = ({ id, label, dot }: { id: Tab; label: string; dot?: boolean }) => (
    <button className={`rail-tab ${tab === id ? "on" : ""}`} onClick={() => setTab(id)}>{label}{dot && <span className="wc-rv-tabdot" role="img" aria-label="decision pending" />}</button>
  );
  return (
    <aside className="sess-rail">
      <div className="rail-tabs">
        <Tab id="diff" label="DIFF" />
        {showPreview && <Tab id="preview" label="PREVIEW" />}
        <Tab id="context" label="CONTEXT" />
        {hasReview && <Tab id="review" label="REVIEW" dot={needsDecision(reviews!)} />}
        <span style={{ flex: 1 }} />
        <button className="rail-collapse" onClick={onCollapse} title="Hide panel">{Icon.chevRight()}</button>
      </div>
      <div className="rail-scroll">
        {tab === "diff" && (
          <TaskChanges taskId={task.id} taskTitle={task.title} diffTarget={task.diff_target_path ?? ""} repoPath={project.repo_path} projectId={project.id} running={running} pr={task} landingMode={project.landing_mode} onMerged={onMerged} onPrCreated={onPrCreated} onSyncChanged={onSyncChanged} refresh={refreshChanges} onSend={onSend} onResolveWithAI={async (id) => {
            const res = await onResolveWithAI(id);
            if (res.resolving) onSwitchToChat();
            return res;
          }} />
        )}
        {tab === "preview" && showPreview && <PreviewPane project={project} />}
        {tab === "review" && hasReview && (
          <ReviewPane taskId={task.id} reviews={reviews!} focus={reviewFocus ?? null} mobile={false} onOpenDiff={() => setTab("diff")} onOpenDocument={(f) => onOpenDocument?.(f)} onAskResubmit={() => onAskResubmit?.()} onChanged={() => onReviewChanged?.()} />
        )}
        {tab === "context" && <ContextPane task={task} sessions={sessions} running={running} onClear={onClear} reportsContext={reportsContext} />}
      </div>
    </aside>
  );
}
