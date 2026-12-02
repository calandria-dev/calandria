// Pins `set_diff_target`: a session working in a repository other than its
// task worktree points the Changes pane at that repo, and the diff route and
// board card footer read it from then on. See lib/diffTarget.ts.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET as diffGet, DELETE as diffDelete } from "../app/api/tasks/[id]/diff/route";
import { setDiffTargetForAgent, externalDiffStat } from "../lib/diffTarget";
import { ensureWorktree } from "../lib/git";
import { createProject, createTask, getTask, updateTask } from "../lib/store";
import { commitFile, git, makeRepo, tmpDir, uid, writeFile } from "./helpers";

async function board() {
  const repo = await makeRepo();
  const project = createProject({ name: `diff-target-${uid()}`, repo_path: repo, branch: "main" });
  const task = createTask({ project_id: project.id, title: "Harness", description: "" });
  const wt = await ensureWorktree(repo, task.id, "main");
  if (!wt) throw new Error("ensureWorktree returned null");
  updateTask(task.id, { started: 1, worktree_path: wt.path, work_branch: wt.branch, base_sha: wt.baseSha });
  const other = await makeRepo();
  return { repo, project, task: getTask(task.id)!, wt: wt.path, other };
}

async function readDiff(id: string) {
  const res = await diffGet(new Request(`http://x/api/tasks/${id}/diff`), { params: Promise.resolve({ id }) });
  return res.json();
}

describe("set_diff_target", () => {
  it("stores the repo's top level and its HEAD as the base, from any directory inside it", async () => {
    const { task, other } = await board();
    fs.mkdirSync(path.join(other, "sub"));
    const head = await git(other, "rev-parse", "HEAD");
    const res = await setDiffTargetForAgent(task, path.join(other, "sub"), "");
    expect(res.task).not.toBeNull();
    expect(res.text).toContain(fs.realpathSync(other));
    const row = getTask(task.id)!;
    expect(row.diff_target_path).toBe(fs.realpathSync(other));
    expect(row.diff_target_base).toBe(head);
  });

  it("resolves a relative path against the session's worktree", async () => {
    const { task, wt, other } = await board();
    const res = await setDiffTargetForAgent(task, path.relative(wt, other), "");
    expect(res.task?.diff_target_path).toBe(fs.realpathSync(other));
  });

  it("diffs the tracked repo from its base: commits, edits and untracked files", async () => {
    const { task, other } = await board();
    await setDiffTargetForAgent(task, other, "");
    await commitFile(other, "committed.txt", "a\n");
    writeFile(other, "file.txt", "line one\nchanged\n");
    writeFile(other, "untracked.txt", "new\n");

    const d = await readDiff(task.id);
    expect(d.isolated).toBe(true);
    expect(d.external.path).toBe(fs.realpathSync(other));
    expect(d.branch).toBe("main");
    expect(d.ahead).toBe(1);
    expect(d.isDirty).toBe(true);
    expect(d.alreadyMerged).toBe(false);
    expect(d.files.map((f: { path: string }) => f.path).sort()).toEqual(["committed.txt", "file.txt", "untracked.txt"]);

    const stat = await externalDiffStat(getTask(task.id)!);
    expect(stat.files).toBe(2); // numstat leaves untracked files out, as the worktree footer does
  });

  it("never writes the task's own branch bookkeeping from an external diff", async () => {
    const { task, other } = await board();
    const before = getTask(task.id)!;
    await setDiffTargetForAgent(task, other, "");
    await readDiff(task.id);
    const after = getTask(task.id)!;
    expect(after.base_sha).toBe(before.base_sha);
    expect(after.merged_at).toBe(before.merged_at);
  });

  it("takes an explicit base ref", async () => {
    const { task, other } = await board();
    const first = await git(other, "rev-parse", "HEAD");
    await commitFile(other, "later.txt", "x\n");
    const res = await setDiffTargetForAgent(task, other, "HEAD~1");
    expect(res.task?.diff_target_base).toBe(first);
    const d = await readDiff(task.id);
    expect(d.files.map((f: { path: string }) => f.path)).toEqual(["later.txt"]);
  });

  it("resets on an empty path or the task's own worktree, and the pane's DELETE clears it too", async () => {
    const { task, wt, other } = await board();
    await setDiffTargetForAgent(task, other, "");
    expect((await setDiffTargetForAgent(task, "", "")).text).toContain("own worktree");
    expect(getTask(task.id)!.diff_target_path).toBe("");

    await setDiffTargetForAgent(task, other, "");
    await setDiffTargetForAgent(task, wt, "");
    expect(getTask(task.id)!.diff_target_path).toBe("");
    expect(getTask(task.id)!.diff_target_base).toBe("");

    await setDiffTargetForAgent(task, other, "");
    await diffDelete(new Request("http://x"), { params: Promise.resolve({ id: task.id }) });
    expect(getTask(task.id)!.diff_target_path).toBe("");
    expect((await readDiff(task.id)).external).toBeUndefined();
  });

  it("refuses a missing path, a non-repo, an unknown base, an option-shaped base and an empty repo", async () => {
    const { task, other } = await board();
    const plain = tmpDir("plain-");
    const empty = tmpDir("empty-");
    await git(empty, "init", "-b", "main");
    const cases: [string, string, RegExp][] = [
      [path.join(plain, "nope"), "", /does not exist/],
      [plain, "", /not inside a git repository/],
      [other, "no-such-ref", /does not name a commit/],
      [other, "--output=/tmp/x", /not a usable git ref/],
      [empty, "", /no commits yet/],
    ];
    // Outside every allowed root: not home, not a project's parent dir.
    if (process.platform !== "win32") cases.push(["/etc", "", /outside the directories/]);
    for (const [p, base, re] of cases) {
      const res = await setDiffTargetForAgent(task, p, base);
      expect(res.task).toBeNull();
      expect(res.text).toMatch(re);
      expect(res.text).toContain("Nothing was changed");
    }
    expect(getTask(task.id)!.diff_target_path).toBe("");
  });

  it("explains a tracked repo that has since disappeared instead of failing the pane", async () => {
    const { task, other } = await board();
    await setDiffTargetForAgent(task, other, "");
    fs.rmSync(other, { recursive: true, force: true });
    const d = await readDiff(task.id);
    expect(d.isolated).toBe(false);
    expect(d.external.path).toBeTruthy();
    expect(d.reason).toMatch(/no longer exists/);
  });
});
