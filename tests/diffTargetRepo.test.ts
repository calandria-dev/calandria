// Pins the tracked repo's landing actions (lib/diffTargetRepo.ts, served by
// /api/tasks/[id]/diff-target): status, Commit, Merge into its base branch,
// Push of that base branch, and the per-repo base branch. The task's own
// Merge keeps acting on the task branch while a target is set.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET as statusGet, POST as actionPost } from "../app/api/tasks/[id]/diff-target/route";
import { GET as diffGet } from "../app/api/tasks/[id]/diff/route";
import { POST as mergePost } from "../app/api/tasks/[id]/merge/route";
import { setDiffTargetForAgent } from "../lib/diffTarget";
import { ensureWorktree } from "../lib/git";
import { createProject, createTask, getTask, updateTask } from "../lib/store";
import { commitFile, git, makeRepo, makeRepoWithOrigin, tmpDir, uid, writeFile } from "./helpers";

async function board(target: string) {
  const repo = await makeRepo();
  const project = createProject({ name: `dtr-${uid()}`, repo_path: repo, branch: "main" });
  const task = createTask({ project_id: project.id, title: "Harness", description: "" });
  const wt = await ensureWorktree(repo, task.id, "main");
  if (!wt) throw new Error("ensureWorktree returned null");
  updateTask(task.id, { started: 1, worktree_path: wt.path, work_branch: wt.branch, base_sha: wt.baseSha });
  const res = await setDiffTargetForAgent(getTask(task.id)!, target, "");
  if (!res.task) throw new Error(res.text);
  return { repo, wt: wt.path, id: task.id };
}

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function status(id: string) {
  const res = await statusGet(new Request(`http://x/api/tasks/${id}/diff-target`), ctx(id));
  return res.json();
}

async function act(id: string, body: Record<string, unknown>) {
  const res = await actionPost(
    new Request(`http://x/api/tasks/${id}/diff-target`, { method: "POST", body: JSON.stringify(body) }),
    ctx(id)
  );
  return { status: res.status, body: await res.json() };
}

describe("diff target landing actions", () => {
  it("offers Push for unpushed commits on the base branch, and the push lands them", async () => {
    const { origin, repo: other } = await makeRepoWithOrigin();
    const { id } = await board(other);
    const sha = await commitFile(other, "notes.md", "bench notes\n", "notes");

    const st = await status(id);
    expect(st.baseBranch).toBe("main");
    expect(st.baseSource).toBe("origin");
    expect(st.onBase).toBe(true);
    expect(st.upstream.ahead).toBe(1);
    expect(st.canPush).toBe(true);
    expect(st.canMerge).toBe(false);

    const res = await act(id, { action: "push" });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(await git(origin, "rev-parse", "main")).toBe(sha);
    expect((await status(id)).canPush).toBe(false);
  });

  it("surfaces a refused push with git's own output", async () => {
    const { repo: other } = await makeRepoWithOrigin();
    const { id } = await board(other);
    await commitFile(other, "notes.md", "x\n", "notes");
    await git(other, "remote", "set-url", "origin", path.join(tmpDir("gone-"), "missing.git"));

    const res = await act(id, { action: "push" });
    expect(res.status).toBe(409);
    expect(res.body.ok).toBe(false);
    expect(res.body.error).toBeTruthy();
    expect(res.body.name).toBe(path.basename(fs.realpathSync(other)));
  });

  it("merges a feature branch into the base branch without touching the checkout", async () => {
    const { repo: other } = await makeRepoWithOrigin();
    await git(other, "checkout", "-b", "feature");
    const { id } = await board(other);
    const tip = await commitFile(other, "feature.txt", "f\n", "feature work");

    const st = await status(id);
    expect(st.branch).toBe("feature");
    expect(st.onBase).toBe(false);
    expect(st.branchAhead).toBe(1);
    expect(st.canMerge).toBe(true);

    const res = await act(id, { action: "merge" });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.targetBranch).toBe("main");
    await git(other, "merge-base", "--is-ancestor", tip, "main");
    expect(await git(other, "symbolic-ref", "--short", "HEAD")).toBe("feature");

    const after = await status(id);
    expect(after.branchAhead).toBe(0);
    expect(after.upstream.ahead).toBe(2);
    expect(after.canPush).toBe(true);
  });

  it("refuses to merge with uncommitted changes, and Commit clears the way", async () => {
    const other = await makeRepo();
    await git(other, "checkout", "-b", "feature");
    const { id } = await board(other);
    await commitFile(other, "a.txt", "a\n", "a");
    writeFile(other, "b.txt", "b\n");

    const st = await status(id);
    expect(st.dirtyCount).toBe(1);
    expect(st.canCommit).toBe(true);
    expect(st.canMerge).toBe(false);
    expect(st.mergeBlock).toMatch(/uncommitted/);
    const refused = await act(id, { action: "merge" });
    expect(refused.status).toBe(409);
    expect(await git(other, "rev-list", "--count", "main..feature")).toBe("1");

    expect((await act(id, { action: "commit", message: "  " })).body.ok).toBe(false);
    const committed = await act(id, { action: "commit", message: "add b" });
    expect(committed.body.ok).toBe(true);
    expect(await git(other, "log", "-1", "--format=%s")).toBe("add b");

    const merged = await act(id, { action: "merge" });
    expect(merged.body.ok).toBe(true);
    expect(await git(other, "rev-list", "--count", "main..feature")).toBe("0");
  });

  it("merges in the checkout that has the base branch open, so its tree moves too", async () => {
    const main = await makeRepo();
    const linked = path.join(tmpDir("linked-"), "wt");
    await git(main, "worktree", "add", "-b", "feature", linked);
    const { id } = await board(linked);
    await commitFile(linked, "linked.txt", "l\n", "linked work");

    const res = await act(id, { action: "merge" });
    expect(res.body.ok).toBe(true);
    expect(fs.existsSync(path.join(main, "linked.txt"))).toBe(true);
    expect(await git(main, "status", "--porcelain")).toBe("");
  });

  it("aborts a conflicting merge and leaves the base branch where it was", async () => {
    const other = await makeRepo();
    await git(other, "checkout", "-b", "feature");
    const { id } = await board(other);
    await commitFile(other, "file.txt", "feature side\n", "feature edit");
    await git(other, "checkout", "main");
    const mainTip = await commitFile(other, "file.txt", "main side\n", "main edit");
    await git(other, "checkout", "feature");

    const res = await act(id, { action: "merge" });
    expect(res.status).toBe(409);
    expect(res.body.conflicts).toEqual(["file.txt"]);
    expect(await git(other, "rev-parse", "main")).toBe(mainTip);
    expect(await git(other, "status", "--porcelain")).toBe("");
  });

  it("refuses Commit and Merge while a turn is running", async () => {
    const other = await makeRepo();
    await git(other, "checkout", "-b", "feature");
    const { id } = await board(other);
    await commitFile(other, "a.txt", "a\n", "a");
    updateTask(id, { running: 1 });
    try {
      const res = await act(id, { action: "merge" });
      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/running/);
      expect(await git(other, "rev-list", "--count", "main..feature")).toBe("1");
    } finally {
      updateTask(id, { running: 0 });
    }
  });

  it("stores a per-repo base branch and refuses one that doesn't exist", async () => {
    const other = await makeRepo();
    await git(other, "branch", "develop");
    await git(other, "checkout", "-b", "feature");
    const { id } = await board(other);

    expect((await status(id)).baseBranch).toBe("main");
    expect((await act(id, { action: "set-base", baseBranch: "nope" })).status).toBe(400);
    expect((await act(id, { action: "set-base", baseBranch: "develop" })).body.ok).toBe(true);
    const st = await status(id);
    expect(st.baseBranch).toBe("develop");
    expect(st.baseSource).toBe("configured");
    expect(st.branches).toEqual(expect.arrayContaining(["develop", "feature", "main"]));

    expect((await act(id, { action: "set-base", baseBranch: "" })).body.ok).toBe(true);
    expect((await status(id)).baseBranch).toBe("main");
  });

  it("keeps the task's own Merge on the task branch while a target is set", async () => {
    const other = await makeRepo();
    const { id, wt, repo } = await board(other);
    writeFile(wt, "own.txt", "task work\n");

    const own = await (await diffGet(new Request(`http://x/api/tasks/${id}/diff?scope=task`), ctx(id))).json();
    expect(own.external).toBeUndefined();
    expect(own.files.map((f: { path: string }) => f.path)).toContain("own.txt");

    const res = await mergePost(new Request(`http://x/api/tasks/${id}/merge`, { method: "POST" }), ctx(id));
    expect(res.status).toBe(200);
    expect(fs.existsSync(path.join(repo, "own.txt"))).toBe(true);
    expect(fs.existsSync(path.join(other, "own.txt"))).toBe(false);
  });
});
