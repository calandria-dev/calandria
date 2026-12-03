"use client";

// The landing actions for the repository a task tracks with set_diff_target
// (lib/diffTargetRepo.ts): its branch, how it stands against its base branch
// and that branch's remote, and Commit / Merge / Push buttons that each name
// the repo they act on. Rendered under the Changes pane's tracking bar; the
// task's own Merge and PR live in the pane's task view.

import { useCallback, useEffect, useState } from "react";
import { ErrDetail } from "./shell/shared";
import { Modal } from "./shell/Modal";
import { apiFetch } from "./shell/api";

interface DirtyEntry { code: string; path: string; untracked: boolean }
interface Status {
  path: string;
  name: string;
  branch: string;
  head: string;
  baseBranch: string;
  baseSource: "configured" | "origin" | "guess";
  baseExists: boolean;
  onBase: boolean;
  dirty: DirtyEntry[];
  dirtyCount: number;
  mergeInProgress: boolean;
  branchAhead: number;
  branchBehind: number;
  upstream: { hasRemote: boolean; label: string; ahead: number; behind: number; diverged: boolean };
  fetchError?: string;
  canCommit: boolean;
  canMerge: boolean;
  canPush: boolean;
  mergeBlock?: string;
  pushBlock?: string;
  branches?: string[];
  error?: string;
}
interface ActionResp {
  ok?: boolean;
  error?: string;
  detail?: string;
  conflicts?: string[];
  dirty?: DirtyEntry[];
  alreadyMerged?: boolean;
  label?: string;
  prRequired?: boolean;
}
type Outcome = { kind: "ok" | "bad"; text: string; detail?: string; list?: string[]; hint?: string };

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

// A push refused for credentials is usually the wrong account for this repo,
// which the user fixes outside Calandria.
const AUTH_FAILURE = /permission|denied|403|401|authenticat|could not read username|credential/i;

// `refresh` changes whenever the pane above reloads its diff, so one Refresh
// button covers both rows.
export function DiffTargetActions({ taskId, running, refresh, onChanged }: { taskId: string; running?: boolean; refresh?: number; onChanged?: () => void }) {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState<"" | "load" | "commit" | "merge" | "push" | "base">("load");
  const [out, setOut] = useState<Outcome | null>(null);
  const [commitOpen, setCommitOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [showDirty, setShowDirty] = useState(false);

  const load = useCallback(async () => {
    setBusy("load");
    try {
      const r = await apiFetch(`/api/tasks/${taskId}/diff-target`, { cache: "no-store" });
      setSt((await r.json()) as Status);
    } catch (e) {
      setSt({ error: e instanceof Error ? e.message : String(e) } as Status);
    } finally {
      setBusy("");
    }
  }, [taskId]);

  useEffect(() => { setOut(null); setShowDirty(false); void load(); }, [load]);
  // A turn ending is when the session's commits appear.
  useEffect(() => { if (!running) void load(); }, [running, refresh, load]);

  const act = async (action: "commit" | "merge" | "push" | "set-base", extra: Record<string, string> = {}) => {
    setBusy(action === "set-base" ? "base" : action);
    setOut(null);
    let res: ActionResp;
    try {
      const r = await apiFetch(`/api/tasks/${taskId}/diff-target`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, ...extra }),
      });
      res = (await r.json()) as ActionResp;
    } catch (e) {
      res = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    setBusy("");
    return res;
  };

  if (!st) return null;
  if (st.error) return <div className="tc-mergebar bad">Could not read the tracked repository: {st.error}</div>;

  const name = st.name;
  const up = st.upstream;
  const remote = up.label || "its remote";

  const doCommit = async () => {
    const res = await act("commit", { message });
    setOut(res.ok
      ? { kind: "ok", text: `Committed to ${st.branch || "HEAD"} in ${name}.` }
      : { kind: "bad", text: `Commit in ${name} failed: ${res.error}`, detail: res.detail });
    if (res.ok) { setCommitOpen(false); setMessage(""); }
    onChanged?.();
    void load();
  };
  const doMerge = async () => {
    const res = await act("merge");
    if (res.ok) setOut({ kind: "ok", text: res.alreadyMerged ? `${st.branch} is already in ${st.baseBranch} in ${name}.` : `Merged ${st.branch} into ${st.baseBranch} in ${name}.` });
    else setOut({
      kind: "bad",
      text: `Merge in ${name} failed: ${res.error}`,
      list: res.conflicts ?? res.dirty?.map((d) => `${d.code} ${d.path}`),
      hint: res.conflicts?.length ? `Nothing was merged. Resolve it in ${st.path}, or ask the session to.` : undefined,
    });
    onChanged?.();
    void load();
  };
  const doPush = async () => {
    const res = await act("push");
    if (res.ok) setOut({ kind: "ok", text: `Pushed ${st.baseBranch} to ${res.label || remote}.` });
    else setOut({
      kind: "bad",
      text: `Push of ${st.baseBranch} in ${name} failed: ${res.error}`,
      detail: res.detail,
      hint: res.prRequired
        ? `${remote} only takes pull requests. Open one from a branch in ${name}.`
        : AUTH_FAILURE.test(`${res.error} ${res.detail ?? ""}`)
          ? `The remote refused these credentials. If ${name} pushes as a different account (for example with gh auth switch), switch to it on this machine and push again.`
          : undefined,
    });
    void load();
  };
  const changeBase = async (b: string) => {
    const res = await act("set-base", { baseBranch: b });
    if (!res.ok) setOut({ kind: "bad", text: res.error ?? "could not set the base branch" });
    void load();
  };

  const branches = st.branches ?? [];
  const pushable = up.ahead > 0;

  return (
    <>
      <div className="tc-bar dta-bar">
        <span className="dta-label" title={`Actions in this row act on ${st.path}, not on this task's own branch.`}>
          Actions on <b>{name}</b>
        </span>
        <code className="tc-branch" title="Checked-out branch">{st.branch || `detached ${st.head.slice(0, 7)}`}</code>
        <label className="dta-base" title={st.baseSource === "configured" ? "Base branch set for this repo" : st.baseSource === "origin" ? "Default: the branch origin/HEAD names" : "Default: no origin/HEAD, so a guess"}>
          base
          <select value={st.baseBranch} disabled={!!busy} onChange={(e) => void changeBase(e.target.value)}>
            {!branches.includes(st.baseBranch) && <option value={st.baseBranch}>{st.baseBranch}</option>}
            {branches.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
          {st.baseSource === "configured" && (
            <button className="dta-reset" disabled={!!busy} onClick={() => void changeBase("")} title="Go back to the default base branch">reset</button>
          )}
        </label>
        {!st.onBase && st.branch && st.baseExists && (
          <span className="tc-ahead">{plural(st.branchAhead, "commit")} ahead of {st.baseBranch}{st.branchBehind ? `, ${st.branchBehind} behind` : ""}</span>
        )}
        {up.hasRemote && (up.ahead > 0 || up.behind > 0) && (
          <span className="tc-ahead">
            {st.baseBranch} {up.ahead > 0 ? `↑${up.ahead}` : ""}{up.ahead > 0 && up.behind > 0 ? " " : ""}{up.behind > 0 ? `↓${up.behind}` : ""} vs {up.label}
          </span>
        )}
        {!up.hasRemote && <span className="tc-ahead">no remote</span>}
        {st.dirtyCount > 0 && (
          <button className="dta-dirty" onClick={() => setShowDirty((v) => !v)} title="Show the uncommitted files">
            ● {plural(st.dirtyCount, "uncommitted file")}
          </button>
        )}
        {st.fetchError && <span className="tc-ahead" title={st.fetchError}>fetch failed</span>}
        <span className="tc-spacer" />
        {st.canCommit && (
          <button className="tc-btn" onClick={() => setCommitOpen(true)} disabled={!!busy || running} title={running ? "Wait for the session to finish" : `Stage and commit every change in ${name}`}>
            Commit in {name}…
          </button>
        )}
        {!st.onBase && st.branch && (st.branchAhead > 0 || st.dirtyCount > 0 || !st.baseExists) && (
          <button
            className="tc-btn primary"
            onClick={() => void doMerge()}
            disabled={!!busy || running || !st.canMerge}
            title={running ? "Wait for the session to finish" : st.mergeBlock ?? `Merge ${st.branch} into ${st.baseBranch} in ${st.path}`}
          >
            {busy === "merge" ? "Merging…" : `Merge ${st.branch} → ${st.baseBranch} (${name})`}
          </button>
        )}
        {pushable && (
          <button
            className={`tc-btn${st.onBase ? " primary" : ""}`}
            onClick={() => void doPush()}
            disabled={!!busy || !st.canPush}
            title={st.pushBlock ?? `Push ${plural(up.ahead, "commit")} on ${st.baseBranch} to ${remote}`}
          >
            {busy === "push" ? "Pushing…" : `Push ${st.baseBranch} → ${remote} (${name})`}
          </button>
        )}
      </div>

      {showDirty && st.dirtyCount > 0 && (
        <div className="tc-mergebar review">
          Uncommitted in {name}. Commit them before merging.
          <div className="tc-conflicts">
            {st.dirty.map((d) => `${d.code} ${d.path}`).join("\n")}
            {st.dirtyCount > st.dirty.length ? `\n… and ${st.dirtyCount - st.dirty.length} more` : ""}
          </div>
        </div>
      )}

      {out && (
        <div className={`tc-mergebar ${out.kind}`}>
          {out.text}
          {out.list && out.list.length > 0 && <div className="tc-conflicts">{out.list.join("\n")}</div>}
          {out.hint && <div className="tc-manual">{out.hint}</div>}
          <ErrDetail detail={out.detail} />
        </div>
      )}

      {commitOpen && (
        <Modal
          title={`Commit in ${name}`}
          sub={`Stages every change in ${st.path} (${plural(st.dirtyCount, "file")}) and commits it to ${st.branch || "HEAD"}.`}
          onClose={() => setCommitOpen(false)}
          width={480}
          footer={<>
            <span className="spacer" />
            <button className="btn btn-ghost" onClick={() => setCommitOpen(false)}>Cancel</button>
            <button className="btn btn-accent" disabled={!message.trim() || busy === "commit"} onClick={() => void doCommit()}>
              {busy === "commit" ? "Committing…" : "Commit"}
            </button>
          </>}
        >
          <div className="field">
            <label className="lab" htmlFor="dta-commit-msg">Message</label>
            <input id="dta-commit-msg" type="text" value={message} onChange={(e) => setMessage(e.target.value)} autoFocus />
          </div>
        </Modal>
      )}
    </>
  );
}
