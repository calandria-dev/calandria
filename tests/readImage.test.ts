import { describe, expect, it, vi } from "vitest";

const { queryMock } = vi.hoisted(() => ({ queryMock: vi.fn() }));
vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: (args: unknown) => queryMock(args),
  createSdkMcpServer: (cfg: unknown) => ({ type: "sdk", ...(cfg as object) }),
  tool: (name: string, description: string, schema: unknown, handler: unknown) => ({ name, description, schema, handler }),
}));

import { claudeDriver } from "@/lib/agents/claude/driver";
import type { Project, StreamEvent, Task } from "@/lib/types";
import { readFilePath, resultHasImage } from "@/lib/agents/shared";
import { worktreeRelative } from "@/lib/collab";
import { imageSource } from "@/lib/localLink";

// A Read of an image comes back as an image content block, which resultText
// drops. The driver records the path the Read named instead, and the runner
// keeps it only when it sits inside the worktree.
describe("Read image path extraction", () => {
  it("takes file_path from a Read call", () => {
    expect(readFilePath("Read", { file_path: "/wt/shot.png" })).toBe("/wt/shot.png");
  });

  it("ignores other tools and malformed input", () => {
    expect(readFilePath("Write", { file_path: "/wt/shot.png" })).toBeUndefined();
    expect(readFilePath("Read", { file_path: 3 })).toBeUndefined();
    expect(readFilePath("Read", { file_path: "" })).toBeUndefined();
    expect(readFilePath("Read", undefined)).toBeUndefined();
  });

  it("detects an image block in a tool_result", () => {
    const img = [{ type: "image", source: { type: "base64", media_type: "image/png", data: "iVBOR" } }];
    expect(resultHasImage(img)).toBe(true);
    expect(resultHasImage([{ type: "text", text: "line 1" }])).toBe(false);
    expect(resultHasImage("plain text")).toBe(false);
    expect(resultHasImage(null)).toBe(false);
  });

  it("keeps a worktree path and loads it from the raw route", () => {
    const rel = worktreeRelative("/wt", "/wt/docs/shot.png");
    expect(rel).toBe("docs/shot.png");
    const src = imageSource(rel!, { taskId: "t1", roots: ["/wt"], baseDir: "" });
    expect(src).toEqual({ kind: "local", src: "/api/tasks/t1/file/raw?path=docs%2Fshot.png", rel: "docs/shot.png" });
  });

  it("drops a path outside the worktree", () => {
    expect(worktreeRelative("/wt", "/etc/shot.png")).toBeNull();
    expect(worktreeRelative("/wt", "/wt-other/shot.png")).toBeNull();
  });
});

describe("the Claude driver on a Read of an image", () => {
  const project = { id: "p1", name: "P", repo_path: "/tmp/repo", context: "" } as Project;
  const task = { id: "t1", agent: "claude", title: "T", description: "", session_id: null, worktree_path: "", generation: 1 } as unknown as Task;
  const image = { type: "image", source: { type: "base64", media_type: "image/png", data: "iVBOR" } };

  it("puts the Read's path on the image result only", async () => {
    queryMock.mockImplementation((args: { options: { hooks?: { Stop?: { hooks: ((i: unknown) => Promise<unknown>)[] }[] } } }) => {
      const hooks = args.options.hooks?.Stop?.[0]?.hooks ?? [];
      return (async function* () {
        yield { type: "system", subtype: "init", session_id: "s1" };
        yield {
          type: "assistant",
          message: {
            content: [
              { type: "tool_use", id: "r1", name: "Read", input: { file_path: "/wt/shot.png" } },
              { type: "tool_use", id: "r2", name: "Read", input: { file_path: "/wt/notes.md" } },
            ],
          },
        };
        yield {
          type: "user",
          message: {
            content: [
              { type: "tool_result", tool_use_id: "r1", content: [image] },
              { type: "tool_result", tool_use_id: "r2", content: [{ type: "text", text: "1\thello" }] },
            ],
          },
        };
        yield { type: "result", subtype: "success", result: "ok", total_cost_usd: 0, usage: { input_tokens: 1, output_tokens: 1 } };
        for (const h of hooks) await h({ background_tasks: [], session_crons: [] });
      })();
    });
    const events: StreamEvent[] = [];
    for await (const ev of claudeDriver.runTurn(task, project, "go")) events.push(ev);
    const rs = events.filter((e): e is Extract<StreamEvent, { type: "tool_result" }> => e.type === "tool_result");
    expect(rs.find((r) => r.id === "r1")?.image).toBe("/wt/shot.png");
    expect(rs.find((r) => r.id === "r1")?.peek).toEqual({ kind: "count", text: "Viewed image" });
    expect(rs.find((r) => r.id === "r2")?.image).toBeUndefined();
  });
});
