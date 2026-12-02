// The coordinator chat against the built server: it is listed above the
// projects without being one, takes a message with no session started first,
// starts a task in another project and hears back when that task's turn ends,
// files instead of starting in confirm mode, and is refused a project the user
// switched off for it. The mock agent's `e2e:coord-start` directive runs the
// real start_task policy and the real launch hooks, so the import graph behind
// them is exercised in the bundle where it can break.

import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { createProject, ensureOnboarded, getTask, gotoApp, makeFixtureRepo, sendMessage, uid, waitForIdle } from "./helpers";

const PROJECT = `Coordinated ${uid()}`;
const MARKER = "[Calandria status update]";
let projectId: string;

interface Coordinator {
  name: string;
  avatar: string | null;
  mode: "direct" | "confirm";
  project_id: string;
  task: { id: string };
}

async function coordinator(request: APIRequestContext): Promise<Coordinator> {
  const res = await request.get("/api/coordinator");
  expect(res.ok()).toBeTruthy();
  return res.json();
}

async function projectTasks(request: APIRequestContext, id: string): Promise<any[]> {
  const res = await request.get(`/api/projects/${id}`);
  expect(res.ok()).toBeTruthy();
  return (await res.json()).tasks;
}

/** Wait for a task with this title to exist in the project, and return it. */
async function taskByTitle(request: APIRequestContext, title: string): Promise<any> {
  let found: any;
  await expect
    .poll(async () => {
      found = (await projectTasks(request, projectId)).find((t) => t.title === title);
      return !!found;
    }, { message: `no task titled ${title}` })
    .toBeTruthy();
  return found;
}

const openCoordinator = async (page: Page) => {
  await gotoApp(page);
  await page.getByTestId("coordinator-row").click();
};

test.beforeAll(async ({ request }) => {
  await ensureOnboarded(request);
  const project = await createProject(request, { name: PROJECT, repoPath: makeFixtureRepo("coordinated") });
  projectId = project.id;
});

test.afterAll(async ({ request }) => {
  await request.patch("/api/coordinator", { data: { mode: "direct" } });
});

test("the coordinator is listed above the projects and is not one of them", async ({ page, request }) => {
  const c = await coordinator(request);
  expect(c.name.trim()).not.toBe("");

  const projects = await (await request.get("/api/projects")).json();
  expect(projects.map((p: any) => p.id)).not.toContain(c.project_id);
  // The command palette's task list leaves its chat out too.
  const palette = await (await request.get("/api/tasks")).json();
  expect(palette.tasks.map((t: any) => t.id)).not.toContain(c.task.id);

  await gotoApp(page);
  const row = page.getByTestId("coordinator-row");
  await expect(row).toBeVisible();
  await expect(row).toContainText(c.name);
});

test("a rename shows in the sidebar and survives a reload", async ({ page, request }) => {
  const name = `Juniper ${uid().slice(-4)}`;
  const res = await request.patch("/api/coordinator", { data: { name } });
  expect(res.ok()).toBeTruthy();
  expect((await coordinator(request)).name).toBe(name);

  await gotoApp(page);
  await expect(page.getByTestId("coordinator-row")).toContainText(name);

  const blank = await request.patch("/api/coordinator", { data: { name: "   " } });
  expect(blank.status()).toBe(400);
});

test("its chat takes a message without a session being started first", async ({ page, request }) => {
  const c = await coordinator(request);
  await openCoordinator(page);

  // No task list, no diff rail: one conversation.
  await expect(page.locator(".col-tasks")).toHaveCount(0);
  const box = page.getByRole("textbox", { name: "Message" });
  await expect(box).toBeVisible();
  await box.click();
  await page.keyboard.type("hello coordinator");
  await page.keyboard.press("Enter");

  await expect(page.locator(".msg.user", { hasText: "hello coordinator" })).toBeVisible();
  await expect(page.locator(".msg.assistant", { hasText: "Mock turn complete" }).first()).toBeVisible();
  // The opening turn carried the typed text, with no "initial prompt" badge.
  await expect(page.locator(".msg.user .badge", { hasText: "initial prompt" })).toHaveCount(0);

  const settled = await waitForIdle(request, c.task.id);
  // The chat never gets a checkout of its own.
  expect(settled.worktree_path).toBe("");
});

test("it starts a task in another project and is told when the turn ends", async ({ page, request }) => {
  const c = await coordinator(request);
  const title = `Wire the widget ${uid()}`;
  await sendMessage(request, c.task.id, `e2e:coord-start=${PROJECT}|${title}`);

  // The task exists in the target project, accepted and launched.
  const started = await taskByTitle(request, title);
  expect(started.suggested).toBe(0);
  const done = await waitForIdle(request, started.id);
  expect(done.worktree_path).not.toBe("");

  // Its turn ending writes one status update into the coordinator's chat,
  // which the coordinator then answers with a turn of its own.
  await expect
    .poll(async () => {
      const t = await getTask(request, c.task.id);
      return (t.messages as any[]).some((m) => m.role === "user" && m.content.startsWith(MARKER) && m.content.includes(title));
    }, { timeout: 30_000, message: "no status update reached the coordinator" })
    .toBeTruthy();
  await waitForIdle(request, c.task.id);

  await openCoordinator(page);
  await expect(page.locator(".costatus").last()).toContainText(title);
  const card = page.locator(".sugcard", { hasText: title });
  await expect(card).toContainText("Session started");
  await card.getByRole("button", { name: /Open task/ }).click();
  // The card's link lands on the task in its own project.
  await expect(page).toHaveURL(new RegExp(`task=${started.id}`));
});

test("in confirm mode it files the task and the card's Start launches it in place", async ({ page, request }) => {
  const c = await coordinator(request);
  expect((await request.patch("/api/coordinator", { data: { mode: "confirm" } })).ok()).toBeTruthy();
  const title = `Needs a click ${uid()}`;
  await sendMessage(request, c.task.id, `e2e:coord-start=${PROJECT}|${title}`);
  await waitForIdle(request, c.task.id);

  const filed = await taskByTitle(request, title);
  expect(filed.suggested).toBe(1);
  expect(filed.started).toBe(0);

  await openCoordinator(page);
  const card = page.locator(".sugcard", { hasText: title });
  await card.getByRole("button", { name: /Start/ }).click();
  await expect(card).toContainText("Session started");
  // The chat stayed open: starting from the card does not navigate.
  await expect(page.getByTestId("coordinator-row")).toHaveClass(/sel/);

  const ran = await waitForIdle(request, filed.id);
  expect(ran.suggested).toBe(0);
  await request.patch("/api/coordinator", { data: { mode: "direct" } });
});

test("a project switched off for the coordinator is refused", async ({ request }) => {
  const c = await coordinator(request);
  const current = await (await request.get(`/api/projects/${projectId}`)).json();
  const { tasks: _tasks, tags: _tags, provider: _provider, ...row } = current;
  expect((await request.patch(`/api/projects/${projectId}`, { data: { ...row, coordinator_access: 0 } })).ok()).toBeTruthy();

  const title = `Should not exist ${uid()}`;
  await waitForIdle(request, c.task.id);
  await sendMessage(request, c.task.id, `e2e:coord-start=${PROJECT}|${title}`);
  await waitForIdle(request, c.task.id);

  expect((await projectTasks(request, projectId)).some((t) => t.title === title)).toBe(false);
  const chat = await getTask(request, c.task.id);
  const refusal = (chat.messages as any[]).filter((m) => m.role === "tool").at(-1);
  expect(refusal.content).toContain("No project matches");

  await request.patch(`/api/projects/${projectId}`, { data: { ...row, coordinator_access: 1 } });
});

test("the coordinator's project and chat can't be deleted or filed into", async ({ request }) => {
  const c = await coordinator(request);
  expect((await request.delete(`/api/projects/${c.project_id}`)).status()).toBe(400);
  expect((await request.delete(`/api/tasks/${c.task.id}`)).status()).toBe(400);
  const filed = await request.post("/api/tasks", { data: { project_id: c.project_id, title: "stray", priority: "med", agent: "mock" } });
  expect(filed.status()).toBe(400);
});
