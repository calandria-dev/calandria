"use client";

import { statusUpdateBody } from "@/lib/coordinatorShared";
import { CoordinatorAvatar } from "./CoordinatorAvatar";
import { memo, useCallback, useEffect, useState, type ReactNode } from "react";
import type { PlanUsageWindow, ToolData, ToolPeek, AskQuestion, AskAnswers, PermissionDecision, SuggestionCard, IssueReportCard } from "@/lib/types";
import { Icon } from "../icons";
import { Markdown, MarkdownImage, type MarkdownLinks } from "../Markdown";
import { jget } from "./api";
import { PriPill } from "./shared";
import { blockedNote, clockTime, diffCls, isBlocking, splitAttachments } from "./format";
import { AttachmentStrip } from "./attachments";
import { CONTEXT_OVERFLOW_NOTICE } from "@/lib/promptLimits";
import { AUTH_EXPIRED_NOTICE } from "@/lib/authFailure";
import { USAGE_LIMIT_NOTICE } from "@/lib/usageLimit";
import { deferredStartFor } from "@/lib/usageReset";
import { wakeLabel } from "./snooze";
import { resetClock } from "./queuedStart";
import { UsageLimitBlock } from "./PlanUsage";
import { APPROVAL_BLOCKED_NOTICE } from "@/lib/approvalFailure";
import { BUDGET_EXCEEDED_NOTICE } from "@/lib/budgetFailure";
import { WORKTREE_REPAIR_NOTICE } from "@/lib/worktreeFailure";
import type { Msg } from "./types";
import type { ToolGroup } from "./toolGroups";
import { Avatar } from "./shared";

// The always-visible "peek" tier: Claude Code's `⎿` line. Counts show no
// content; diffs/snippets show a capped hunk with a clickable "+N more" that
// opens the full body. TodoWrite renders its checklist inline.
function PeekView({ peek, expandable, onExpand }: { peek: ToolPeek; expandable: boolean; onExpand: () => void }) {
  const corner = <span className="tcorner">⎿</span>;
  if (peek.kind === "count") {
    return (
      <button className="tpeek tpeek-count" style={{ cursor: expandable ? "pointer" : "default" }} onClick={() => expandable && onExpand()}>
        {corner}<span className="tpeek-txt">{peek.text}</span>
        {expandable && <span className="tpeek-more">expand</span>}
      </button>
    );
  }
  if (peek.kind === "todos") {
    return (
      <div className="tpeek tpeek-todos">
        {peek.items.map((t, i) => (
          <div className={`tdo ${t.status}`} key={i}>
            <span className="tdo-box">{t.status === "completed" ? "✔" : t.status === "in_progress" ? "▣" : "▢"}</span>
            <span className="tdo-txt">{t.text}</span>
          </div>
        ))}
      </div>
    );
  }
  if (peek.kind === "diff") {
    return (
      <div className="tpeek tpeek-diff">
        <div className="tpeek-sum">{corner}<span className="dstat add">+{peek.added}</span><span className="dstat del">−{peek.removed}</span>{peek.label && <span className="tpeek-txt">{peek.label}</span>}</div>
        <pre className="tpeek-pre diff">{peek.lines.map((l, i) => <div className={`dl ${diffCls(l.sign)}`} key={i}>{l.sign} {l.text}</div>)}</pre>
        {peek.truncated ? <button className="tpeek-more btn-link" onClick={onExpand}>+{peek.truncated} more lines</button> : null}
      </div>
    );
  }
  // fail: the exit status and the last lines. The reason for a non-zero exit
  // is at the end of the output, so that's what shows without expanding. Only
  // the status is red; the output itself isn't the error.
  if (peek.kind === "fail") {
    return (
      <div className="tpeek tpeek-fail">
        <div className="tpeek-sum">{corner}<span className="tpeek-fail-label">{peek.label ?? "Failed"}</span></div>
        <pre className="tpeek-pre">{peek.lines.join("\n") || "(no output)"}</pre>
        {peek.omitted ? <button className="tpeek-more btn-link" onClick={onExpand}>+{peek.omitted} earlier lines</button> : null}
      </div>
    );
  }
  // lines (Bash output)
  return (
    <div className="tpeek tpeek-lines">
      {peek.label && <div className="tpeek-sum">{corner}<span className="tpeek-txt">{peek.label}</span></div>}
      <pre className="tpeek-pre">{peek.lines.join("\n") || "(no output)"}</pre>
      {peek.truncated ? <button className="tpeek-more btn-link" onClick={onExpand}>+{peek.truncated} more lines</button> : null}
    </div>
  );
}

// `onCollaborate` opens a file the call wrote in collaboration mode. The card
// is the entry point that doesn't go through git: `data.file` is set by the
// runner from the path the agent wrote, so a gitignored scratch doc, which
// the Changes tab never lists, is reachable the moment the Write lands.
// `data.image` is an image the call showed the agent, loaded from the task's
// checkout through the same path rules a markdown image follows.
function ToolView({ data, onCollaborate, links }: { data: ToolData; onCollaborate?: (file: string) => void; links?: MarkdownLinks }) {
  const [open, setOpen] = useState(false);
  const hasDiff = !!data.diff?.length;
  const expandable = !!(data.detail || hasDiff || data.result !== undefined);
  // A failure surfaces its reason without a click. Results persisted with a
  // `fail` peek show it there (status + the tail of the output); older rows
  // and drivers that peek nothing fall back to opening the whole body.
  const showBody = open || (!!data.isError && data.result !== undefined && !data.peek);
  const file = data.file;
  return (
    <div className="tool">
      <div className="tool-hrow">
        <button className="tool-h" style={{ cursor: expandable ? "pointer" : "default" }} onClick={() => expandable && setOpen((o) => !o)}>
          {expandable && <span className={`tchev ${showBody ? "open" : ""}`}>{Icon.chevRight()}</span>}
          <span className="tbullet">●</span>
          <span className="tg">{data.title}</span>
          {data.result !== undefined && <span className={data.isError ? "tx" : "tcheck"}>{data.isError ? Icon.x() : Icon.check()}</span>}
        </button>
        {file && onCollaborate && !data.isError && (
          <button className="tc-fact tool-collab" title={`Open ${file} in collaboration mode: edit the file and attach comments`} onClick={() => onCollaborate(file)}>
            {Icon.edit()} Collaborate
          </button>
        )}
      </div>
      {data.peek && !showBody && <PeekView peek={data.peek} expandable={expandable} onExpand={() => setOpen(true)} />}
      {data.image && !data.isError && (
        <div className="tool-image">
          <MarkdownImage src={data.image} alt="" links={links} />
        </div>
      )}
      {showBody && (
        <div className="tool-body">
          {data.detail && <pre className="tool-pre">{data.detail}</pre>}
          {hasDiff && (
            <pre className="tool-pre diff">{data.diff!.map((l, i) => <div className={`dl ${diffCls(l.sign)}`} key={i}>{l.sign} {l.text}</div>)}</pre>
          )}
          {data.result !== undefined && (
            <>
              {(data.detail || hasDiff) && <div className="tool-divider">result</div>}
              <pre className={`tool-pre ${data.isError ? "err" : ""}`}>{data.result || "(no output)"}</pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}

// Interactive AskUserQuestion card: option pickers (+ an "Other" free-text per
// question) while pending; a read-only summary once answered.
function AskView({ data, agentLabel, onAnswer }: { data: ToolData; agentLabel: string; onAnswer: (answers: AskAnswers) => void }) {
  const questions = data.ask?.questions ?? [];
  const existing = data.ask?.answers;
  const dismissed = data.ask?.dismissed;
  const [state, setState] = useState(() => questions.map(() => ({ picked: [] as string[], other: "" })));
  const [submitted, setSubmitted] = useState(false);

  if (existing) {
    return (
      <div className="ask answered">
        <div className="ask-head">{Icon.spark()} You answered</div>
        {questions.map((q, i) => (
          <div className="ask-q" key={i}>
            <div className="ask-qh"><span className="ask-chip">{q.header}</span>{q.question}</div>
            <div className="ask-picked">{(existing[i] ?? []).join(", ") || "–"}</div>
          </div>
        ))}
      </div>
    );
  }

  // Never answered, and never will be: the turn was stopped or the app
  // restarted with the question parked. Renders as a settled card, since
  // live options here would be indistinguishable from a question somebody is
  // actually waiting on, and picking one would resolve nothing.
  if (dismissed) {
    return (
      <div className="ask dismissed">
        <div className="ask-head">{Icon.spark()} Not answered</div>
        {questions.map((q, i) => (
          <div className="ask-q" key={i}>
            <div className="ask-qh"><span className="ask-chip">{q.header}</span>{q.question}</div>
          </div>
        ))}
        <div className="ask-note">{dismissed.note}</div>
      </div>
    );
  }

  const toggle = (qi: number, label: string, multi: boolean) =>
    setState((s) => s.map((st, i) => {
      if (i !== qi) return st;
      if (multi) {
        const has = st.picked.includes(label);
        return { ...st, picked: has ? st.picked.filter((l) => l !== label) : [...st.picked, label] };
      }
      return { picked: [label], other: "" }; // single-select replaces, clears Other
    }));
  const setOther = (qi: number, v: string) =>
    setState((s) => s.map((st, i) => (i === qi ? (questions[i].multiSelect ? { ...st, other: v } : { picked: [], other: v }) : st)));

  const answers: AskAnswers = state.map((st) => [...st.picked, ...(st.other.trim() ? [st.other.trim()] : [])]);
  const complete = answers.every((a) => a.length > 0);
  const submit = () => { if (complete && !submitted) { setSubmitted(true); onAnswer(answers); } };

  return (
    <div className="ask">
      <div className="ask-head">{Icon.spark()} {agentLabel} needs your input</div>
      {questions.map((q, i) => (
        <div className="ask-q" key={i}>
          <div className="ask-qh"><span className="ask-chip">{q.header}</span>{q.question}{q.multiSelect && <span className="ask-multi">pick any</span>}</div>
          <div className="ask-opts">
            {q.options.map((o) => (
              <button key={o.label} className={`ask-opt ${state[i].picked.includes(o.label) ? "on" : ""}`} onClick={() => toggle(i, o.label, !!q.multiSelect)} disabled={submitted}>
                <span className="ask-opt-l">{o.label}</span>
                {o.description && <span className="ask-opt-d">{o.description}</span>}
              </button>
            ))}
            <input className="ask-other" placeholder="Other…" value={state[i].other} disabled={submitted} onChange={(e) => setOther(i, e.target.value)} />
          </div>
        </div>
      ))}
      <div className="ask-foot">
        <button className="btn btn-accent btn-sm" onClick={submit} disabled={!complete || submitted}>{submitted ? "Sending…" : "Send answer"}</button>
      </div>
    </div>
  );
}

// Who refused, for a card that arrives already settled because Claude Code
// blocked the call itself (PermissionOutcome.reason === "blocked"). Keyed by the
// SDK's decision_reason_type, which is stored raw so this mapping can grow: the
// CLI mints values the SDK's docs don't list, and an unmapped one is shown
// verbatim instead of swallowed. "Blocked by Claude Code" alone would hide the
// only clue about which check fired.
const BLOCKED_BY: Record<string, string> = {
  classifier: "Blocked by Claude Code's safety classifier",
  mode: "Blocked by this task's permission mode",
  rule: "Blocked by a deny rule in your Claude Code settings",
  asyncAgent: "Blocked by Claude Code's background-agent policy",
  subcommandResults: "Blocked by Claude Code: one of the command's subcommands isn't allowed",
};
const blockedHead = (by?: string): string =>
  (by && BLOCKED_BY[by]) || (by ? `Blocked by Claude Code (${by})` : "Blocked by Claude Code");

// Tool-permission card: the canUseTool gate under acceptEdits and plan
// mode (lib/permissions.ts). Unlike a question card this isn't a multiple
// choice: the user needs the action, so the request's detail (the full Bash
// command, the file path, the plan) is shown verbatim, with the diff when the
// call would write. "Always allow" spells out the exact rule it will store, so
// nobody grants more than they read.
//
// The same card also renders read-only, with no buttons, for a call Claude Code
// refused on its own (the "auto" classifier, a deny rule): that decision is
// already made, and it arrives settled.
function PermissionView({ data, agentLabel, onDecide }: { data: ToolData; agentLabel: string; onDecide: (decision: PermissionDecision, note: string, priv?: { name?: string; value?: string }) => void }) {
  const req = data.permission?.request;
  const outcome = data.permission?.outcome;
  const [note, setNote] = useState("");
  const [privName, setPrivName] = useState("");
  const [privValue, setPrivValue] = useState("");
  const [sent, setSent] = useState(false);
  if (!req) return null;

  // The pre-turn settings gate (lib/settingsDrift.ts, issue #43): the same card
  // asking about a different thing, not one tool call, but the configuration
  // the whole turn would load. Declining doesn't refuse a call and let the
  // session carry on; it means the turn never runs, so every sentence below
  // that promises otherwise has to change. There is also nobody to write a note
  // to, since the agent hasn't started, so the note field goes away with it.
  const settings = req.kind === "settings";
  // An Advanced Settings mutation proposal (lib/advanced-env/proposals.ts):
  // a mandatory card with no "always allow", settled through a dedicated
  // browser route, never the generic /answer path. A secret's plaintext (and
  // optionally its name) is typed directly into the fields below and never
  // touches `note`, the tool's arguments, or anything else this card sends
  // to the ordinary decision path.
  const environment = req.kind === "environment";

  if (outcome) {
    const allowed = outcome.decision !== "deny";
    const blocked = outcome.reason === "blocked";
    const what = blocked
      ? blockedHead(outcome.blockedBy)
      : settings
        ? allowed
          ? "You approved this settings change"
          : outcome.auto ? "Declined automatically, the turn did not run" : "You declined this settings change"
        : outcome.decision === "allow_always"
          ? `Allowed: ${outcome.remembered ?? "remembered for this project"}`
          : outcome.decision === "allow_once"
            ? "You allowed this once"
            : outcome.auto ? "Declined automatically" : "You declined this";
    return (
      <div className={`perm settled ${allowed ? "ok" : "no"}`}>
        <div className="perm-head">{allowed ? Icon.check() : Icon.x()} {what}</div>
        <div className="perm-what">{req.title}</div>
        {/* On a block: this card was never open, so this is where the user
            gets to see what the agent was actually about to run. On a settings
            change: what changed is the point of the record, and unlike a
            tool call it stays true afterwards. The file is still sitting in
            the worktree. Every other outcome had its input on screen before it
            settled. */}
        {(blocked || settings) && req.detail && <pre className="perm-pre">{req.detail}</pre>}
        {(blocked || settings) && !!req.diff?.length && (
          <pre className="perm-pre diff">{req.diff.map((l, i) => <div className={`dl ${diffCls(l.sign)}`} key={i}>{l.sign} {l.text}</div>)}</pre>
        )}
        {outcome.note && <div className="perm-note">{outcome.note}</div>}
        {blocked && <div className="perm-hint">You weren&apos;t asked. Change this task&apos;s permission mode if it should have been allowed.</div>}
      </div>
    );
  }

  // A mandatory environment proposal is one-use: an Allow once that reaches
  // the server without the value a new secret needs fails the commit and
  // burns the decision, so the button waits for the field instead.
  const valueMissing = !!environment && !!req.privateInput?.valueRequired && privValue.length === 0;
  const decide = (d: PermissionDecision) => {
    if (sent) return;
    if (d === "allow_once" && valueMissing) return;
    setSent(true);
    if (environment && d === "allow_once" && req.privateInput) {
      onDecide(d, note, {
        name: req.privateInput.name && privName.trim() ? privName.trim() : undefined,
        value: req.privateInput.value && privValue ? privValue : undefined,
      });
    } else {
      onDecide(d, note);
    }
  };
  return (
    <div className="perm">
      <div className="perm-head">{Icon.lock()} {settings ? "This task's settings changed" : `${agentLabel} needs permission`}</div>
      <div className="perm-what">{req.title}</div>
      {req.description && <div className="perm-sub">{req.description}</div>}
      {req.detail && <pre className="perm-pre">{req.detail}</pre>}
      {!!req.diff?.length && (
        <pre className="perm-pre diff">{req.diff.map((l, i) => <div className={`dl ${diffCls(l.sign)}`} key={i}>{l.sign} {l.text}</div>)}</pre>
      )}
      {environment && req.privateInput?.name && (
        <input
          className="ask-other"
          type="text"
          autoComplete="off"
          placeholder="Private name (kept off this card and the transcript; blank keeps the proposed name)…"
          value={privName}
          disabled={sent}
          onChange={(e) => setPrivName(e.target.value)}
        />
      )}
      {environment && req.privateInput?.value && (
        <input
          className="ask-other"
          type="password"
          autoComplete="new-password"
          placeholder={
            req.privateInput.valueRequired
              ? "Private value (required to create this secret; kept off this card and the transcript)…"
              : "Private value (blank keeps the stored value; kept off this card and the transcript)…"
          }
          value={privValue}
          disabled={sent}
          onChange={(e) => setPrivValue(e.target.value)}
        />
      )}
      {!settings && (
        <input className="ask-other" placeholder="Note for the agent (used if you decline)…" value={note} disabled={sent} onChange={(e) => setNote(e.target.value)} />
      )}
      <div className="perm-foot">
        <button
          className="btn btn-accent btn-sm"
          onClick={() => decide("allow_once")}
          disabled={sent || valueMissing}
          title={valueMissing ? "Enter the secret's value first" : undefined}
        >
          {settings ? "Run this turn" : "Allow once"}
        </button>
        {req.scope && (
          <button className="btn btn-sm" onClick={() => decide("allow_always")} disabled={sent} title={req.scope.label}>{req.scope.label}</button>
        )}
        <button className="btn btn-sm btn-danger" onClick={() => decide("deny")} disabled={sent}>Decline</button>
      </div>
      <div className="perm-hint">
        {settings
          ? "Declining ends this turn before the agent starts. Nothing runs under the new settings. Revert the file, or send again and approve, to carry on."
          : environment
            ? "This is a one-time decision: there is no \"always allow\" for an environment change. Declines automatically if nobody responds."
            : "Declines automatically if nobody responds. The session keeps running either way."}
      </div>
    </div>
  );
}

/**
 * The three handlers a suggestion card in the transcript needs, and the project
 * it is being read from. All three are the tray's own: a suggestion started
 * here has to be indistinguishable from one started there (same worktree cut,
 * same agent resolution, same auto-start-dependents sweep), which is only true
 * if it goes down the same code path instead of a second copy of it.
 */
export interface SuggestionActions {
  /** The project whose session the transcript belongs to. See SuggestionView. */
  projectId: string;
  onStart: (taskId: string) => void | Promise<void>;
  onAccept: (taskId: string) => void | Promise<void>;
  onDismiss: (taskId: string) => void | Promise<void>;
  /**
   * Set in the coordinator chat, where every card names a task in another
   * project. Start launches it server-side and the chat stays open, so it is
   * offered there too, and `onOpen` jumps to the task on request.
   */
  inPlace?: boolean;
  onOpen?: (projectId: string, taskId: string) => void;
}

/** Who the assistant side of a transcript is, when it is a named persona instead of a coding agent. */
export interface Persona {
  name: string;
  avatar: string | null;
}

// A suggestion filed by a `suggest_task` call, rendered on the call's own row.
//
// State is never held here between renders: the transcript is persisted and a
// reload must not resurrect a Start button for a task that has since been
// started, accepted, withdrawn or hard-deleted. So the card holds two ids and
// re-reads the task (GET /api/tasks/[id]/suggestion) on mount and after every
// action; what it offers is a function of the row it gets back.
//
//   still in the tray   → Start · Add · Dismiss
//   accepted (suggested=0, started=0) → "Added to the task list"
//   started             → "Session started"
//   withdrawn (still in the tray, cancelled, with a reason) → struck through,
//                         Restore in place of Add, the rest unchanged
//   404                 → "No longer exists" (Dismiss is a hard delete)
//
// Start and another project: `suggest_task` can file into any project, and
// starting a task mints its session and selects it, which for a suggestion
// filed elsewhere means being pulled out of the session you are reading and
// into a project you may not have had on screen. That is a bigger, less
// recoverable interruption than walking to the other project's tray, and the
// tray is right there. So Start is offered only for a suggestion filed into the
// project this transcript belongs to; a cross-project card names where the task
// went and offers Add and Dismiss, neither of which navigates anywhere.
function SuggestionView({ data, actions }: { data: ToolData; actions?: SuggestionActions }) {
  const ref = data.suggestion;
  const taskId = ref?.taskId;
  const [card, setCard] = useState<SuggestionCard | null>(null);
  // Distinguished from "not loaded yet" so the first paint isn't an empty card
  // and a deleted task isn't mistaken for a slow one.
  const [state, setState] = useState<"loading" | "ready" | "gone" | "error">("loading");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!taskId) return;
    try {
      setCard(await jget<SuggestionCard>(`/api/tasks/${taskId}/suggestion`));
      setState("ready");
    } catch (e) {
      // A hard delete is the expected failure, and it is a real answer; only an
      // actual fetch failure is worth saying nothing useful about.
      setState(e instanceof Error && /not found/i.test(e.message) ? "gone" : "error");
    }
  }, [taskId]);
  useEffect(() => { void load(); }, [load]);

  if (!ref || !taskId) return null;

  const act = async (fn: (id: string) => void | Promise<void>) => {
    setBusy(true);
    try { await fn(taskId); } finally { setBusy(false); }
    await load();
  };

  if (state === "loading") return <div className="sugcard loading">{Icon.spark()} Suggested a task…</div>;
  if (state === "gone") {
    return (
      <div className="sugcard gone">
        <div className="sugcard-head">{Icon.x()} Suggestion no longer exists</div>
        <div className="sugcard-note">It was dismissed, or the task was deleted.</div>
      </div>
    );
  }
  if (state === "error" || !card) {
    return <div className="sugcard gone"><div className="sugcard-head">{Icon.x()} Couldn&apos;t read this suggestion</div></div>;
  }

  const withdrawn = card.suggested === 1 && card.status === "cancelled";
  // Still in the tray = still the user's to decide, withdrawn included: a
  // retraction is the agent's recommendation to drop it, not a deletion, and
  // the tray keeps Restore/Start/✕ on those rows. The card offers the same
  // three so the two surfaces can't disagree about what is still actionable.
  const actionable = card.suggested === 1;
  const elsewhere = card.project_id !== actions?.projectId;
  // Blockers that have since finished aren't blockers, so the same
  // `isBlocking()` the tray and both dialogs use decides what the notice lists
  // and whether Start is on offer. Only a first turn is gated, matching the
  // server's own `!fresh.started` screen.
  const openBlockers = card.blocked_by.filter(isBlocking);
  const blockNote = card.started === 1 ? undefined : blockedNote(openBlockers.map((b) => b.title));
  const inPlace = !!actions?.inPlace;
  const what = card.started === 1
    ? "Session started"
    : card.suggested === 0
      ? "Added to the task list"
      : withdrawn
        ? `Withdrawn${card.withdrawn_reason ? `: ${card.withdrawn_reason}` : ""}`
        : "Suggested a task";

  return (
    <div className={`sugcard ${actionable && !withdrawn ? "open" : "settled"} ${withdrawn ? "withdrawn" : ""}`}>
      <div className="sugcard-head">{actionable && !withdrawn ? Icon.spark() : Icon.check()} {what}</div>
      <div className="sugcard-title">
        <span className={withdrawn ? "struck" : ""}>{card.title}</span>
        <PriPill p={card.priority} />
        {/* Always named, never assumed: a suggestion can be filed anywhere, and
            "which project did that go into" is the first thing the card has to
            answer for a cross-project one. */}
        <span className="sugcard-proj" title={elsewhere ? "Filed into another project" : "Filed into this project"}>
          {Icon.folder()} {card.project_name}
        </span>
      </div>
      {card.description && <div className="sugcard-why">{card.description}</div>}
      {!!openBlockers.length && (
        <div className="sugcard-blocked">
          {Icon.lock()} Blocked by {openBlockers.map((b) => b.title).join(", ")}
        </div>
      )}
      {actionable && actions && (
        <div className="sugcard-acts">
          {elsewhere && !inPlace ? (
            <span className="sugcard-note">Open {card.project_name} to start it. Starting it here would leave this session.</span>
          ) : (
            <button className="btn btn-accent btn-sm" disabled={busy || !!blockNote} onClick={() => act(actions.onStart)} title={blockNote ?? "Cut a worktree and start the session now"}>
              {Icon.play()} Start
            </button>
          )}
          <button className="btn btn-sm" disabled={busy} onClick={() => act(actions.onAccept)} title={withdrawn ? "Disagree, restore it to the task list" : "Add to the task list to start later"}>
            {Icon.plus()} {withdrawn ? "Restore" : "Add"}
          </button>
          <button className="btn btn-sm btn-danger" disabled={busy} onClick={() => act(actions.onDismiss)} title="Dismiss, deletes the task">
            {Icon.x()} Dismiss
          </button>
        </div>
      )}
      {!actionable && inPlace && actions?.onOpen && (
        <div className="sugcard-acts">
          <button className="btn btn-sm" onClick={() => actions.onOpen!(card.project_id, card.id)} title={`Open this task in ${card.project_name}`}>
            {Icon.external()} Open task
          </button>
        </div>
      )}
    </div>
  );
}

// Memoized: during a live turn every SSE event re-renders the transcript's
// parents, but message objects are append-only (replaced only when their content
// changes), so unchanged messages skip re-rendering, and re-parsing their
// markdown, entirely. Callers must pass identity-stable handlers or the memo
// is defeated (SessionView wraps its handlers for exactly this reason).
// The usage-limit notice's one action, supplied only for the last message of
// the transcript (an old notice from a limit that has since healed must not
// offer to queue anything): `queuedAt` is the task's start_at (0 = not
// queued), `resetAt` the reset the plan meter currently reports (null = none
// known, a Codex task, or no telemetry yet), and the two handlers set/clear
// the deadline. See app/shell/queuedStart.ts.
export interface LimitResume {
  queuedAt: number;
  resetAt: number | null;
  /** The window that binds, for the notice's meter; null when none is at its limit. */
  window?: PlanUsageWindow | null;
  onQueue: (at: number) => void;
  onCancel: () => void;
}

/**
 * The "Repair worktree" affordance on a worktree-prep failure. Owns its own
 * busy/error state because its handler does two round trips (repair, then the
 * resend) and the first can fail on its own terms. The other recovery buttons
 * are one fire-and-forget send, and their failure comes back as a fresh
 * transcript line. Not memoized: it's rendered once, on one message.
 */
function RepairWorktree({ msgId, running, onRepair }: { msgId: string; running?: boolean; onRepair: (msgId: string) => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="overflow-actions">
      <button
        className="btn btn-sm"
        disabled={busy || running}
        title="Repair the worktree and send the message"
        onClick={async () => {
          setBusy(true);
          setErr(null);
          try { setErr(await onRepair(msgId)); } finally { setBusy(false); }
        }}
      >
        {Icon.restore()} {busy ? "Repairing…" : "Repair worktree"}
      </button>
      {err && <span className="queued-note">{err}</span>}
    </div>
  );
}

/**
 * A drafted bug report / feature request, offered where the user raised it.
 *
 * Unlike the suggestion card this one takes no handlers from the shell: every
 * action it offers is its own API route, and none of them navigate. It is also
 * the only card in the transcript whose content is EDITABLE: the text becomes
 * a public issue under the user's GitHub account, so the
 * wording has to be theirs rather than a model's paraphrase they approved
 * wholesale. Nothing has left the machine when this renders: the tool drafted,
 * and the buttons below are the send.
 */
function IssueReportView({ data }: { data: ToolData }) {
  const id = data.issueReport?.id;
  const [card, setCard] = useState<IssueReportCard | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "gone" | "error">("loading");
  const [edit, setEdit] = useState<{ title: string; body: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const c = await jget<IssueReportCard>(`/api/issue-reports/${id}`);
      setCard(c);
      // Seed the editable fields ONCE. `load()` runs again after every action,
      // and re-seeding there would throw away what the user was in the middle
      // of typing the moment a send failed, exactly when they need it kept.
      setEdit((prev) => prev ?? { title: c.title, body: c.body });
      setState("ready");
    } catch (e) {
      setState(e instanceof Error && /not found/i.test(e.message) ? "gone" : "error");
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  const act = useCallback(
    async (path: string, payload?: unknown) => {
      if (!id) return;
      setBusy(true);
      setFailure("");
      try {
        const res = await fetch(`/api/issue-reports/${id}/${path}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(payload ?? {}),
        });
        const out = (await res.json().catch(() => null)) as { error?: string; card?: IssueReportCard } | null;
        if (!res.ok) setFailure(out?.error || `Couldn't do that (${res.status}).`);
        if (out?.card) setCard(out.card);
      } catch (e) {
        setFailure(e instanceof Error ? e.message : "Couldn't reach the server.");
      } finally {
        setBusy(false);
      }
    },
    [id]
  );

  if (!id) return null;
  if (state === "loading") return <div className="sugcard loading">{Icon.github()} Drafting a report…</div>;
  if (state === "gone") {
    return (
      <div className="sugcard gone">
        <div className="sugcard-head">{Icon.x()} Report no longer exists</div>
      </div>
    );
  }
  if (state === "error" || !card || !edit) {
    return <div className="sugcard gone"><div className="sugcard-head">{Icon.x()} Couldn&apos;t read this report</div></div>;
  }

  const draft = card.status === "draft";
  const feature = card.kind === "feature";
  const head =
    card.status === "filed"
      ? `Filed #${card.issue_number}`
      : card.status === "commented"
        ? `Added to #${card.issue_number}`
        : card.status === "dismissed"
          ? "Report dismissed"
          : feature
            ? "Feature request: nothing filed yet"
            : "Bug report: nothing filed yet";
  const trouble = failure || (draft ? card.error : "");

  return (
    <div className={`sugcard issuecard ${draft ? "open" : "settled"}`}>
      <div className="sugcard-head">
        {draft ? Icon.flag() : card.status === "dismissed" ? Icon.x() : Icon.check()} {head}
        <span className="issuecard-repo" title="Where this goes">{Icon.github()} {card.repo}</span>
      </div>

      {draft ? (
        <>
          <input
            className="issuecard-title"
            value={edit.title}
            disabled={busy}
            aria-label="Issue title"
            onChange={(e) => setEdit({ ...edit, title: e.target.value })}
          />
          <textarea
            className="issuecard-body"
            value={edit.body}
            disabled={busy}
            rows={6}
            aria-label="Issue body"
            onChange={(e) => setEdit({ ...edit, body: e.target.value })}
          />
        </>
      ) : (
        <div className="sugcard-title">
          <span className={card.status === "dismissed" ? "struck" : ""}>{card.title}</span>
        </div>
      )}

      {!draft && card.issue_url && (
        <div className="sugcard-note">
          <a className="issuecard-link" href={card.issue_url} target="_blank" rel="noreferrer">
            {Icon.external()} View on GitHub
          </a>
        </div>
      )}

      {draft && !!card.matches.length && (
        <div className="issuecard-dupes">
          <div className="issuecard-dupes-head">Possibly already reported: add to one instead of opening another:</div>
          {card.matches.map((m) => (
            <div className="issuecard-dupe" key={m.number}>
              <a href={m.url} target="_blank" rel="noreferrer" title={m.title}>
                #{m.number} {m.title}
              </a>
              <span className={`issuecard-state ${m.state.toLowerCase() === "closed" ? "closed" : "open"}`}>
                {m.state.toLowerCase()}
              </span>
              <button className="btn btn-sm" disabled={busy || !edit.title.trim()} onClick={() => void act("submit", { ...edit, issueNumber: m.number })}>
                {Icon.plus()} Add to #{m.number}
              </button>
            </div>
          ))}
        </div>
      )}

      {trouble && <div className="issuecard-error">{Icon.x()} {trouble}</div>}

      {draft && (
        <div className="sugcard-acts">
          <button
            className="btn btn-accent btn-sm"
            disabled={busy || !edit.title.trim()}
            title={`Open a new issue on ${card.repo}`}
            onClick={() => void act("submit", { ...edit, issueNumber: null })}
          >
            {Icon.github()} File new issue
          </button>
          <button className="btn btn-sm btn-danger" disabled={busy} title="Drop this report: nothing is sent" onClick={() => void act("dismiss")}>
            {Icon.x()} Dismiss
          </button>
        </div>
      )}
    </div>
  );
}

// The disclosure row for one run of a finished turn's tool calls
// (./toolGroups.ts). Folded, it names the count, any failures and the first
// few calls; open, the rows render beneath it exactly as they did live.
export function ToolGroupView({ group, open, onToggle, children }: { group: ToolGroup; open: boolean; onToggle: (key: string) => void; children?: ReactNode }) {
  const n = group.rows.length;
  return (
    <div className="tgrp" data-tool-group={group.key}>
      <button className="tgrp-h" aria-expanded={open} title={open ? "Hide tool calls" : "Show tool calls"} onClick={() => onToggle(group.key)}>
        <span className={`tgrp-chev ${open ? "open" : ""}`}>{Icon.chevRight()}</span>
        <span className="tgrp-n">{n} tool call{n === 1 ? "" : "s"}</span>
        {group.failed > 0 && <span className="tgrp-fail">{group.failed} failed</span>}
        {!open && <span className="tgrp-titles">{group.titles.join(" · ")}{n > group.titles.length ? " …" : ""}</span>}
      </button>
      {open && <div className="tgrp-rows">{children}</div>}
    </div>
  );
}

export const MessageView = memo(function MessageView({ m, initial, hideWho, running, agent, agentLabel = "The agent", persona, onAnswer, onDecidePermission, onCancelQueued, onClear, onReconnect, onRetry, onRepairWorktree, onCollaborate, links, suggestionActions, limitResume }: { m: Msg; initial: boolean; hideWho: boolean; running?: boolean; agent?: string | null; agentLabel?: string; /** The coordinator chat's name and picture, shown in place of the agent mark. */ persona?: Persona; onAnswer?: (askId: string, questions: AskQuestion[], answers: AskAnswers) => void; onDecidePermission?: (permId: string, decision: PermissionDecision, note: string, kind?: "settings" | "environment", priv?: { name?: string; value?: string }) => void; onCancelQueued?: (pendingId: string) => void; onClear?: () => void; onReconnect?: () => void; onRetry?: (msgId: string) => void; onRepairWorktree?: (msgId: string) => Promise<string | null>; onCollaborate?: (file: string) => void; links?: MarkdownLinks; suggestionActions?: SuggestionActions; limitResume?: LimitResume }) {
  if (m.role === "queued") {
    // A follow-up the user typed mid-turn, waiting its turn. Reads like a user
    // bubble but dimmed, tagged "Queued", with an × to drop it before it runs.
    const { text, attachments } = splitAttachments(m.content);
    return (
      <div className="msg user queued" data-message-id={m.id} tabIndex={-1}>
        <div className="who"><Avatar who="user" /> You<span className="badge queued-badge">queued</span>{m.ts != null && <span className="msg-time">{clockTime(m.ts)}</span>}</div>
        <div className="msg-body">
          {text && <Markdown links={links}>{text}</Markdown>}
          <AttachmentStrip items={attachments} />
          {onCancelQueued && <button className="queued-x" title="Remove from queue" aria-label="Remove from queue" onClick={() => onCancelQueued(m.id)}>{Icon.x()}</button>}
        </div>
      </div>
    );
  }
  if (m.role === "tool") {
    let data: ToolData;
    try { data = JSON.parse(m.content) as ToolData; } catch { data = { title: m.content }; }
    if (data.ask) {
      return <div className="msg msg-tool" data-message-id={m.id} tabIndex={-1}><AskView data={data} agentLabel={agentLabel} onAnswer={(answers) => onAnswer?.(data.ask?.id || m.toolId || "", data.ask?.questions ?? [], answers)} /></div>;
    }
    if (data.permission) {
      return <div className="msg msg-tool" data-message-id={m.id} tabIndex={-1}><PermissionView data={data} agentLabel={agentLabel} onDecide={(d, note, priv) => onDecidePermission?.(data.permission?.request.id || m.toolId || "", d, note, data.permission?.request.kind, priv)} /></div>;
    }
    // A row written only to carry a report card (its call left no row of its
    // own to settle onto) shows the card alone.
    if (data.issueReport?.standalone) {
      return <div className="msg msg-tool" data-message-id={m.id} tabIndex={-1}><IssueReportView data={data} /></div>;
    }
    // A suggest_task call that actually filed a task carries its card below the
    // ordinary tool row instead of replacing it: the call, its input and its
    // result are still what happened, and the proposal is the artifact it left.
    return (
      <div className="msg msg-tool" data-message-id={m.id} tabIndex={-1}>
        <ToolView data={data} onCollaborate={onCollaborate} links={links} />
        {data.suggestion && <SuggestionView data={data} actions={suggestionActions} />}
        {data.issueReport && <IssueReportView data={data} />}
      </div>
    );
  }
  if (m.role === "system") {
    // A context-overflow failure: render the warning line plus a one-click path
    // to /clear, which resets the poisoned session and starts a fresh window
    // (carrying a summary over). The notice string is matched verbatim: it's
    // the durable, reconnect-safe channel written by lib/runner.ts.
    if (m.content.includes(CONTEXT_OVERFLOW_NOTICE)) {
      return (
        <div className="msg system overflow" data-message-id={m.id} tabIndex={-1}>
          <div className="msg-body">
            {m.content}
            {onClear && (
              <div className="overflow-actions">
                <button className="btn btn-sm" onClick={onClear} disabled={running} title="Save a summary and start a fresh context window">
                  {Icon.clear()} Start fresh context
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }
    // The agent's login died: same shape as the overflow case, the warning line
    // plus the one action that fixes it (Settings → Models, where the connect
    // flow lives). Instance-wide, so the titlebar banner says it too; this is
    // the in-context copy for whoever is reading the failed task.
    if (m.content.includes(AUTH_EXPIRED_NOTICE)) {
      return (
        <div className="msg system overflow" data-message-id={m.id} tabIndex={-1}>
          <div className="msg-body">
            {m.content}
            {onReconnect && (
              <div className="overflow-actions">
                <button className="btn btn-sm" onClick={onReconnect} title={`Sign in to ${agentLabel} again`}>
                  {Icon.bolt()} Reconnect {agentLabel}
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }
    // The agent's usage limit is spent: same shape as the two cases above. The
    // only recovery is waiting for the reset, so the one action queues the task
    // to resume on its own once the reset the plan meter reports has passed
    // (lib/deferredStart.ts). Offered only on the newest message (see
    // LimitResume) and only when a reset time is actually known; once queued,
    // the same slot says so and offers Cancel.
    if (m.content.includes(USAGE_LIMIT_NOTICE)) {
      return (
        <div className="msg system overflow" data-message-id={m.id} tabIndex={-1}>
          <div className="msg-body">
            {m.content}
            {limitResume?.window && (
              <UsageLimitBlock w={limitResume.window} />
            )}
            {limitResume && limitResume.queuedAt > 0 && (
              <div className="overflow-actions queued">
                <span className="queued-note">{Icon.clock()} Queued: resumes {wakeLabel(limitResume.queuedAt)}.</span>
                <button className="btn btn-sm" onClick={limitResume.onCancel} title="Don't resume automatically">Cancel</button>
              </div>
            )}
            {limitResume && limitResume.queuedAt === 0 && limitResume.resetAt != null && (
              <div className="overflow-actions">
                <button className="btn btn-sm" onClick={() => limitResume.onQueue(deferredStartFor(limitResume.resetAt!))} disabled={running}
                  title="Resume automatically once the usage window resets, with the queued follow-up if there is one, or a continue prompt">
                  {Icon.clock()} Resume when the limit resets ({resetClock(limitResume.resetAt)})
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }
    // The gateway key's LiteLLM budget is spent: same shape as the cases above,
    // with a Retry button. There is nothing to reconnect, only the budget's
    // own reset (or a raise) to wait for, which the gateway card in Settings →
    // Agents shows (see lib/budgetFailure.ts).
    if (m.content.includes(BUDGET_EXCEEDED_NOTICE)) {
      return (
        <div className="msg system overflow" data-message-id={m.id} tabIndex={-1}>
          <div className="msg-body">
            {m.content}
            {onRetry && (
              <div className="overflow-actions">
                <button className="btn btn-sm" onClick={() => onRetry(m.id)} disabled={running} title="Send the failed message again">
                  {Icon.bolt()} Retry
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }
    // The approval policy blocked the turn (enterprise-managed Codex downgraded
    // the driver's "never" to an approval-requiring policy that exec mode can't
    // service): same shape as the cases above, with a Retry button. The driver
    // already switched future turns to the compatible "on-request" policy, so
    // resending the failed message is the recovery (see lib/approvalFailure.ts).
    if (m.content.includes(APPROVAL_BLOCKED_NOTICE)) {
      return (
        <div className="msg system overflow" data-message-id={m.id} tabIndex={-1}>
          <div className="msg-body">
            {m.content}
            {onRetry && (
              <div className="overflow-actions">
                <button className="btn btn-sm" onClick={() => onRetry(m.id)} disabled={running} title="Send the failed message again">
                  {Icon.bolt()} Retry
                </button>
              </div>
            )}
          </div>
        </div>
      );
    }
    // The worktree couldn't be prepared, in one of the two ways stale git
    // bookkeeping causes (a crashed git's lock file, a registration pointing at
    // a directory that's gone): same shape as the cases above, with a "Repair
    // worktree" button. Unlike them the action isn't a resend: it clears the
    // lock, prunes and re-cuts first (POST /repair-worktree), then sends the
    // failed message, and reports its own failure inline instead of handing
    // the user a second dead end (see lib/worktreeFailure.ts). The
    // non-recoverable classifications (full disk, detached HEAD) carry their
    // explanation without this notice, and fall through to the plain ⚠ line.
    if (m.content.includes(WORKTREE_REPAIR_NOTICE)) {
      return (
        <div className="msg system overflow" data-message-id={m.id} tabIndex={-1}>
          <div className="msg-body">
            {m.content}
            {onRepairWorktree && <RepairWorktree msgId={m.id} running={running} onRepair={onRepairWorktree} />}
          </div>
        </div>
      );
    }
    // The glyph the producer wrote decides the tone: ✓/ℹ/▶ is good news (the
    // "caught up to main" sync note, the parked-queue note, a deferred start
    // firing at the usage-window reset), ⚠ is a warning (every runner error
    // line is minted with one; tests/authFailure.test.ts and e2e/04 count
    // errors by it) and so is ⏰ (a scheduled wakeup that will not fire,
    // lib/agents/claude/sessionCrons.ts), and anything else is a quiet note:
    // a background command settling, a service URL, a lingered wake-up (⏵).
    const tone = /^[✓ℹ▶]/.test(m.content) ? "info" : /^[⚠⏰]/.test(m.content) ? "" : "note";
    return <div className={`msg system${tone ? ` ${tone}` : ""}`} data-message-id={m.id} tabIndex={-1}><div className="msg-body">{m.content}</div></div>;
  }
  if (m.streaming) {
    // The live-typing bubble (useTaskStream's LIVE_MSG_ID): the reply as the
    // agent writes it, dropped the instant the persisted message lands under
    // it. Reasoning gets the same collapsed, quiet treatment the "🧠 Thinking"
    // tool row it becomes has, so the summary doesn't read as the answer.
    // A ```mermaid fence stays a code block here: the text grows on every
    // fragment, so the diagram renders once the persisted message replaces it.
    const thinking = m.streaming === "reasoning";
    return (
      <div className={`msg assistant streaming${thinking ? " thinking" : ""}`}>
        {!hideWho && (
          <div className="who">{persona ? <CoordinatorAvatar name={persona.name} avatar={persona.avatar} size={18} /> : <Avatar who="cc" agent={agent} />} {thinking ? "Thinking" : persona?.name ?? "Agent"}</div>
        )}
        <div className="msg-body">
          {thinking ? <div className="stream-think">{m.content}</div> : <Markdown links={links}>{m.content}</Markdown>}
          <span className="stream-caret" aria-hidden />
        </div>
      </div>
    );
  }
  const isUser = m.role === "user";
  // A status update is a user-role message the server wrote into the
  // coordinator chat when a followed task finished a turn. It is drawn as a
  // notice so it can't be mistaken for something the user typed.
  const statusBody = isUser ? statusUpdateBody(m.content) : null;
  if (statusBody !== null) {
    const [headline, ...rest] = statusBody.split("\n");
    return (
      <div className="msg costatus" data-message-id={m.id} tabIndex={-1}>
        <div className="costatus-head">{Icon.bell()} Status update{m.ts != null && <span className="msg-time">{clockTime(m.ts)}</span>}</div>
        <details className="costatus-body">
          <summary>{headline}</summary>
          <Markdown links={links}>{rest.join("\n")}</Markdown>
        </details>
      </div>
    );
  }
  // Only user messages carry attachment markers; assistant text passes through.
  const { text, attachments } = isUser ? splitAttachments(m.content) : { text: m.content, attachments: [] };
  return (
    <div className={`msg ${isUser ? "user" : "assistant"} ${initial ? "initial" : ""}`} data-message-id={m.id} tabIndex={-1}>
      {!hideWho && (
        <div className="who">
          {!isUser && persona ? <CoordinatorAvatar name={persona.name} avatar={persona.avatar} size={18} /> : <Avatar who={isUser ? "user" : "cc"} agent={agent} />}
          {isUser ? "You" : persona?.name ?? "Agent"}
          {initial && <span className="badge">initial prompt</span>}
          {m.ts != null && <span className="msg-time">{clockTime(m.ts)}</span>}
        </div>
      )}
      <div className="msg-body">
        {initial && <div className="initial-tag">{Icon.spark()} sent with project context</div>}
        {text && <Markdown diagrams links={links}>{text}</Markdown>}
        <AttachmentStrip items={attachments} />
      </div>
    </div>
  );
});

export function SessionBreak({ summary }: { summary: string }) {
  return (
    <div className="sbreak">
      <span className="ln" />
      <div className="card">
        <div className="cl">{Icon.clear()} context cleared · summary saved</div>
        <div className="ct">{summary}</div>
      </div>
      <span className="ln" />
    </div>
  );
}
