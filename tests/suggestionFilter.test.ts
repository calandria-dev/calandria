/**
 * The Suggested tray's status filter (TasksColumn.tsx) sorts every suggestion
 * into exactly one of available, blocked and withdrawn via `suggestionState()`.
 * The tray's counts and the rows each filter button shows both come from it.
 */
import { describe, it, expect } from "vitest";
import { blockerTitles, suggestionState, SUGGESTION_FILTERS } from "@/app/shell/format";
import type { TaskRow } from "@/app/shell/types";

const row = (id: string, status: TaskRow["status"], extra: Partial<TaskRow> = {}) =>
  ({ id, title: id, status, suggested: 1, depends_on: [], ...extra }) as TaskRow;

describe("suggestionState", () => {
  it("reads a live suggestion with no open blockers as available", () => {
    expect(suggestionState(row("a", "not_started"), undefined)).toBe("available");
    expect(suggestionState(row("a", "not_started"), [])).toBe("available");
  });

  it("reads a suggestion with an unfinished blocker as blocked", () => {
    expect(suggestionState(row("a", "not_started"), ["Ship the migration"])).toBe("blocked");
  });

  it("reads a withdrawn suggestion as withdrawn even while blocked", () => {
    expect(suggestionState(row("a", "cancelled"), ["Ship the migration"])).toBe("withdrawn");
  });

  it("frees a suggestion once its blocker finishes", () => {
    const blocker = row("b", "in_progress", { suggested: 0 });
    const dep = row("a", "not_started", { depends_on: ["b"] });
    const byId = new Map([["b", blocker], ["a", dep]]);
    expect(suggestionState(dep, blockerTitles(dep, byId))).toBe("blocked");
    byId.set("b", { ...blocker, status: "done" });
    expect(suggestionState(dep, blockerTitles(dep, byId))).toBe("available");
  });

  it("offers every state as a filter, plus All first", () => {
    expect(SUGGESTION_FILTERS.map((f) => f.value)).toEqual(["all", "available", "blocked", "withdrawn"]);
  });
});
