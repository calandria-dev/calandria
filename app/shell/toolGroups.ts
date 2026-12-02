import type { ToolData } from "@/lib/types";
import type { Msg } from "./types";

// Folds a finished turn's tool calls behind one disclosure row per run, so the
// transcript reads as what the agent said. A run is a stretch of consecutive
// foldable tool rows; assistant text, user messages and system notices end it,
// which keeps each summary row where its calls happened. The live turn is never
// folded: its tool calls are the only sign of progress while it runs.

/** How many tool titles a collapsed summary row previews. */
const TITLE_PREVIEW = 6;

export interface ToolGroup {
  kind: "tools";
  /** Id of the run's first row. Stable once the turn has ended. */
  key: string;
  rows: { m: Msg; index: number }[];
  /** Calls in the run that ended in an error. */
  failed: number;
  /** The first few tool titles, for the collapsed summary. */
  titles: string[];
}
export type TranscriptItem = { kind: "msg"; m: Msg; index: number } | ToolGroup;

function toolData(m: Msg): ToolData | null {
  try { return JSON.parse(m.content) as ToolData; } catch { return null; }
}

/**
 * True for a tool row a finished turn may fold away. Rows that stay in the
 * open carry something the user reads or acts on after the turn: a question
 * and its answer, a suggestion card, an issue report card, and a permission
 * card that is undecided or ended in a refusal, which is the only record of
 * why a call never ran. An allowed permission card folds.
 */
export function isFoldable(m: Msg): boolean {
  if (m.role !== "tool") return false;
  const d = toolData(m);
  if (!d) return true;
  if (d.ask || d.suggestion || d.issueReport) return false;
  if (d.permission) return !!d.permission.outcome && d.permission.outcome.decision !== "deny";
  return true;
}

/**
 * Index of the first row of the live turn within one session's rows, or
 * `messages.length` when no turn is live. The live turn starts after the
 * user's newest message. `settledId` moves that floor later: it names the last
 * row present when the session was last seen idle or lingering, so a wakeup
 * that resumes a lingering session (no user message starts it) does not
 * unfold everything the turn did before it paused.
 */
export function liveStart(messages: Msg[], live: boolean, settledId: string | null): number {
  if (!live) return messages.length;
  let floor = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user" || messages[i].id === settledId) { floor = i; break; }
  }
  return floor + 1;
}

/**
 * One session's rows with each run of foldable tool rows before `liveFrom`
 * gathered into a group. `liveFrom = 0` folds nothing. `index` is the row's
 * position in `messages`, which callers use to look at its neighbors.
 */
export function groupTools(messages: Msg[], liveFrom: number): TranscriptItem[] {
  const out: TranscriptItem[] = [];
  let run: ToolGroup | null = null;
  messages.forEach((m, index) => {
    if (index >= liveFrom || !isFoldable(m)) {
      run = null;
      out.push({ kind: "msg", m, index });
      return;
    }
    if (!run) {
      run = { kind: "tools", key: m.id, rows: [], failed: 0, titles: [] };
      out.push(run);
    }
    const d = toolData(m);
    run.rows.push({ m, index });
    if (d?.isError) run.failed++;
    if (run.titles.length < TITLE_PREVIEW) run.titles.push(d ? d.title : m.content);
  });
  return out;
}
