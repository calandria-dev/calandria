import { describe, it, expect } from "vitest";
import { groupTools, isFoldable, liveStart } from "@/app/shell/toolGroups";
import type { Msg } from "@/app/shell/types";
import type { ToolData } from "@/lib/types";

let seq = 0;
function msg(role: Msg["role"], content: string): Msg {
  return { id: `m${++seq}`, role, content, generation: 1 };
}
function tool(data: Partial<ToolData> = {}): Msg {
  return msg("tool", JSON.stringify({ title: "Bash", ...data }));
}
const shape = (items: ReturnType<typeof groupTools>) =>
  items.map((it) => (it.kind === "tools" ? it.rows.length : it.m.role));

describe("isFoldable", () => {
  it("folds ordinary tool rows, failures and unparseable rows", () => {
    expect(isFoldable(tool({ result: "ok" }))).toBe(true);
    expect(isFoldable(tool({ result: "boom", isError: true }))).toBe(true);
    expect(isFoldable(msg("tool", "not json"))).toBe(true);
  });

  it("keeps rows the user reads or acts on after the turn", () => {
    expect(isFoldable(tool({ ask: { id: "a", questions: [] } as never }))).toBe(false);
    expect(isFoldable(tool({ suggestion: { taskId: "t", projectId: "p" } }))).toBe(false);
    expect(isFoldable(tool({ issueReport: { id: "r" } }))).toBe(false);
    expect(isFoldable(tool({ permission: { request: { id: "p" } } as never }))).toBe(false);
    expect(isFoldable(msg("assistant", "prose"))).toBe(false);
  });

  it("folds a permission card once it is allowed, and keeps a refusal in the open", () => {
    expect(isFoldable(tool({ permission: { request: { id: "p" }, outcome: { decision: "allow_once" } } as never }))).toBe(true);
    expect(isFoldable(tool({ permission: { request: { id: "p" }, outcome: { decision: "deny", auto: true, reason: "blocked" } } as never }))).toBe(false);
  });
});

describe("groupTools", () => {
  it("gathers each run of tool rows and leaves prose between runs in place", () => {
    const rows = [msg("user", "go"), tool(), tool(), msg("assistant", "found it"), tool(), msg("assistant", "done")];
    const items = groupTools(rows, rows.length);
    expect(shape(items)).toEqual(["user", 2, "assistant", 1, "assistant"]);
    const first = items[1];
    expect(first.kind === "tools" && first.key).toBe(rows[1].id);
    expect(first.kind === "tools" && first.rows.map((r) => r.index)).toEqual([1, 2]);
  });

  it("splits a run around a row that stays in the open", () => {
    const rows = [tool(), tool({ suggestion: { taskId: "t", projectId: "p" } }), tool()];
    expect(shape(groupTools(rows, rows.length))).toEqual([1, "tool", 1]);
  });

  it("counts failures and previews a bounded number of titles", () => {
    const rows = Array.from({ length: 9 }, (_, i) => tool({ title: `t${i}`, isError: i < 2 }));
    const [g] = groupTools(rows, rows.length);
    expect(g.kind === "tools" && g.failed).toBe(2);
    expect(g.kind === "tools" && g.titles).toEqual(["t0", "t1", "t2", "t3", "t4", "t5"]);
  });

  it("folds nothing at or after liveFrom", () => {
    const rows = [msg("user", "one"), tool(), msg("assistant", "a"), msg("user", "two"), tool(), tool()];
    expect(shape(groupTools(rows, 4))).toEqual(["user", 1, "assistant", "user", "tool", "tool"]);
    expect(shape(groupTools(rows, 0))).toEqual(rows.map((m) => m.role));
  });
});

describe("liveStart", () => {
  const rows = [msg("user", "one"), tool(), msg("user", "two"), tool(), tool()];

  it("is past the end when no turn is live", () => {
    expect(liveStart(rows, false, null)).toBe(rows.length);
  });

  it("starts the live turn after the user's newest message", () => {
    expect(liveStart(rows, true, null)).toBe(3);
    expect(liveStart([tool(), tool()], true, null)).toBe(0);
  });

  it("starts later when the session was last seen settled partway through", () => {
    // A lingering session resumed by a wakeup: no user row marks the new turn.
    expect(liveStart(rows, true, rows[3].id)).toBe(4);
    // A settled row older than the newest user message changes nothing.
    expect(liveStart(rows, true, rows[1].id)).toBe(3);
    expect(liveStart(rows, true, "gone")).toBe(3);
  });
});
