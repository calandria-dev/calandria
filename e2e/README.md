# End-to-end suite

Playwright tests that boot the **real production server** (`npm start`: `server.js`
plus the pty sidecar, exactly what a self-hoster runs) against a **throwaway
instance** and drive the app the way a user does, through the browser and the
public REST routes. Run one command before pushing:

```bash
npm run preflight     # vitest unit suite + build + full e2e run
```

or just the e2e half:

```bash
npm run test:e2e        # next build + playwright test
npm run test:e2e:only   # skip the rebuild; only safe if app code didn't change
npx playwright test e2e/03-views.spec.ts   # one spec (post-01 specs self-onboard)
```

## Running the suites in a container

The project rule is to run tests in a **separate docker container**. This is
the committed recipe for it: `docker/test/Dockerfile` plus
`scripts/docker-test.sh`, wired to four npm scripts:

```bash
npm run test:docker        # vitest
npm run typecheck:docker   # next typegen && tsc --noEmit
npm run test:e2e:docker    # next build && playwright test
npm run preflight:docker   # unit + e2e, the pre-push gate
npm run test:docker -- tests/merge.test.ts   # args pass through
```

The checkout is bind-mounted at `/work`. Dependencies live in a persistent named
volume, `calandria-test-node-modules-<sha256>`. Its key includes `package.json`,
`package-lock.json` and the resolved test image ID. Matching worktrees reuse one
install. Different dependency revisions and base/e2e images use separate caches.
The image tag includes a hash of the Dockerfile and entrypoint, so harness edits
trigger a build automatically.

The entrypoint serializes installation with an exclusive directory lock and
writes its readiness stamp after `npm ci` succeeds. Commands hold shared locks
until they exit. Matching commands can run concurrently, and installation waits
for every active command using that volume. A failed install is retried on the
next run. The directory lock survives cleanup of the volume's contents.

To force a clean install, remove that cache with `docker volume rm <cache-volume>`
after its commands exit. The old `calandria-test-node-modules` volume is unused by
default; remove it once older harness runs finish. The wrapper labels newly
created volumes `com.calandria.cache=disposable`. Existing volumes keep their
labels. On Linux, clean dangling disposable caches with:

```bash
docker volume ls -q --filter dangling=true --filter label=com.calandria.cache=disposable \
  | xargs -r docker volume rm
```

The four `*:docker` scripts invoke `bash scripts/docker-test.sh` rather than the
file directly, so they also run from a Windows shell with Git Bash on PATH
(`cmd.exe` has no shebang handling and would try to execute the `.sh` itself).
Docker Desktop must be in **Linux-container mode** there: the test image is a
`node:22` Linux image and won't run under Windows containers.

Three things this recipe avoids:

- **A worktree has no `node_modules`, and you can't borrow the main
  checkout's.** That tree was installed on macOS: it carries
  `@rollup/rollup-darwin-arm64` and no Linux binary, so vitest won't start
  against it from a Linux container. The volume is the fix.
- **Don't build on `mcr.microsoft.com/playwright:v*-noble`.** It ships Node 24,
  which has no `better-sqlite3` prebuild and no compiler, so `npm ci` dies on
  `gyp ERR! not found: make`. Even with a toolchain added, the app still fails
  to boot with `ERR_DLOPEN_FAILED` / "Module did not self-register", which
  reads like a product bug and reds every spec including 01-onboarding. The
  image here puts the browsers on a **`node:22`** base instead, so both native
  modules stay on their prebuilds.
- **Pin the browsers to the installed Playwright.** `scripts/docker-test.sh`
  reads the resolved `@playwright/test` version out of `package-lock.json` and
  puts it in both the build arg and the image tag, so a version bump rebuilds
  the image instead of silently re-downloading chromium on every run.

Caveat, harmless but alarming: a task worktree's `.git` is a file pointing at
`<parent repo>/.git/worktrees/<id>`, which is outside the mount, so any git
command run at `/work` prints `fatal: not a git repository`. Neither suite cares:
both build their own fixture repos under a temp root with a pinned gitconfig.
Don't read it as a broken checkout. Run git on the host.

Knobs (all optional): `CALANDRIA_TEST_VOLUME` selects an exact node_modules volume
name. Reusing an override across different keys serializes the runs and reinstalls
between keys; default keyed volumes let those runs proceed independently.
`CALANDRIA_TEST_USER` picks the container user as `uid:gid` or `root`. Unset, it
is your own `uid:gid` on a rootful Linux daemon, which writes bind-mount files
with the container's uid; root-owned `.next/` and `test-results/` there would
block a reclaim from deleting the worktree. Unset elsewhere it is root, since
OrbStack, Docker Desktop and rootless Docker remap ownership. Also,
`CALANDRIA_TEST_REBUILD=1` forces an image rebuild, including when refreshing the
Node base image. These are a hard rename from the old
`ORCH_TEST_*` spellings; there is no fallback, so a stale export just means the
default is used. The old `orch-test-node-modules` volume and `orch-test:*` images
can be removed to reclaim disk.

## How it stays hermetic and deterministic

- **Fresh instance per run.** `e2e/env.ts` creates a temp root (DB, worktrees,
  projects, fixture repos, pinned gitconfig) and points every `CALANDRIA_*` dir at it.
  Nothing touches `~/.calandria` or your real projects; the app listens on
  port 4711 (`CALANDRIA_E2E_PORT` to move it).
- **A green run deletes its root; a red one keeps it.** `e2e/cleanup-reporter.ts`
  removes the temp root when the suite passes, and prints the path instead
  when it doesn't. That directory is the post-mortem: the SQLite DB with the
  transcript rows, the task worktree the diff was read from, the branch a merge
  left behind. Open it, then delete it yourself. (Before this, every local
  run left a full instance behind forever, which on a machine where `/home`,
  `/tmp` and Docker share one filesystem fills the disk.)

  Three knobs: `CALANDRIA_E2E_KEEP_ROOT=1` keeps a passing run's root too.
  Exporting `CALANDRIA_E2E_ROOT=<dir>` yourself makes that directory yours:
  the suite reuses it and never deletes it, which is also how you point a run
  at a disk with room. To sweep whatever earlier runs left:

  ```bash
  rm -rf "${TMPDIR:-/tmp}"/calandria-e2e-*        # or %TEMP%\calandria-e2e-* on Windows
  ```

  Cleanup runs as a reporter rather than a `globalTeardown` for two reasons,
  both documented in that file's header: global teardown runs before
  Playwright stops the `webServer`, so it would delete the tree out from
  under a live server (and hit `EBUSY` on the open SQLite handle on Windows),
  and it isn't told whether the run passed.
- **No real agent needed.** The suite sets `CALANDRIA_E2E_MOCK_AGENT=1`, which
  registers the deterministic mock driver (`lib/agents/mock/driver.ts`) in the
  agent registry. It implements the full `AgentDriver` contract (instant login,
  verify, streamed turns for session/model/tool/assistant/usage/done, and
  commits from its own work like a real agent), so onboarding, turns, diffs,
  and merges all run end-to-end with no credentials and identical output
  every time.
- **Scripted turns.** Mock behavior is driven by directives embedded in the
  prompt (title/description for the initial turn, message text after):

  | Directive | Effect |
  |-|-|
  | `e2e:write=<relpath>:<content>` | write that file in the task worktree |
  | `e2e:sleep=<ms>` | hold the turn open (Stop / queueing tests) |
  | `e2e:type=<text>` | stream that text as `assistant_delta` fragments, one word every 300ms, then send it as the completed `assistant` message (the live-typing bubble and its replacement) |
  | `e2e:output=<a>\|<b>\|<c>` | emit a `Bash` tool row, stream those lines into its peek as `tool_output_delta` fragments one every 300ms, then settle the row with the whole output |
  | `e2e:fail=<message>` | end the turn with an error event |
  | `e2e:suggest=<title>` | file a suggested task as a real `suggest_task` tool call (tool row, result, then the event), so the transcript's suggestion card is exercised too |
  | `e2e:suggest-into=<project>\|<title>` | file the suggestion into another project (id or name), through the real strict resolver; an unknown ref yields an error event |
  | `e2e:coord-start=<project>\|<title>` | the coordinator chat's `start_task`: runs the real `startTaskForCoordinator` policy and the injected launch hook, creating and starting a task in that project (or filing it with a Start card in confirm mode), then settles the card onto the tool row |
  | `e2e:permission=<command>` | park the turn on a tool-permission card for that Bash command (runs the real `lib/permissions.ts` gate) |
  | `e2e:blocked=<command>` | that Bash call rejected by the CLI itself: an already-decided card with no buttons, nothing parked on the user |
  | `e2e:ask=[<header>\|]<question>\|<a>,<b>[\|multi]` | park the turn on an AskUserQuestion card, through the real `startAskUser` + `takeAskOutcome` pair the stdio bridge's `ask_user` tool uses. The header is optional and `multi` makes it multi-select; repeat the directive to put several questions on one card |
  | *(none)* | append the prompt to `AGENT_NOTES.md` (so every turn has a diff) |

## Specs

| File | Covers |
|-|-|
| `01-onboarding.spec.ts` | first-run wizard: connect agent → verify → tutorial seeded (must run first; needs the untouched fresh DB) |
| `02-core-flow.spec.ts` | the core loop through the UI: new project → new task → session runs → transcript streams → diff → merge to main → file really lands on the base branch |
| `03-views.spec.ts` | list ⇄ board (kanban) toggle, status columns, card placement |
| `04-turn-behaviors.spec.ts` | mid-turn queueing, Stop, failed-turn notices, suggestions tray + the transcript card that settles onto the call, session resume |
| `05-api-smoke.spec.ts` | REST contracts: diff/sync shapes, `/clear` generation lineage, agent registry, hard deletes |
| `06-move-task.spec.ts` | re-filing an unstarted task to another project from the Edit modal |
| `07-move-tasks-bulk.spec.ts` | multi-select + Move to project…: one request for a whole selection, refusals reported |
| `08-move-started-task.spec.ts` | re-filing a task that has run: the worktree it must discard is named, confirmed twice, reclaimed, and its next turn lands in the destination repo |
| `09-permissions.spec.ts` | the tool-permission gate: a turn parks on a card, Allow once resumes it, Decline feeds the reason back, "Always allow" stores a project rule that skips the next prompt and is revocable in Settings |
| `10-schedules.spec.ts` | schedules on the project landing pane: create one, run it on demand, pause it; an unverifiable slash prompt warns without blocking the save |
| `10-slash-commands.spec.ts` | the composer's `/` menu against the mock agent's command set: the agent's own commands are listed, its internal ones and its `/clear` are filtered out, aliases match, keyboard completes |
| `11-suggestions.spec.ts` | the Suggested-by-agents tray and the Edit-task dialog it opens: expanding a brief, accepting, and accept-and-start in one gesture |
| `12-runbooks.spec.ts` | runbooks on the landing pane: save a recipe, dispatch it into a live task, copy it to another project, delete it |
| `12-snooze.spec.ts` | snoozing: a list row moves into the Snoozed group and wakes back into its own; the board grows a Snoozed column |
| `13-notifications.spec.ts` | browser notifications: a parked task notifies a tab looking elsewhere, stays silent when you're watching that very task, and a failed turn notifies |
| `14-pwa.spec.ts` | PWA installability: the manifest route, its icons, and the credentialed `<link>` in the document head |
| `15-collab-doc.spec.ts` | document collaboration mode: a markdown file in the diff opens as a document, a selected passage takes a comment, the source is edited, and Send lands one message in the transcript. The edit lands as a patch (agent applies it) or written straight into the worktree (the default; the diff rides along as context), with the comment attached to its located line. Also covers the worktree file route's path guard and the write route's two refusals (live turn, file changed since load). |
| `16-web-push.spec.ts` | Web Push against the built server: the push-only service worker installs, subscriptions register/list/unregister through the API, Settings → Notifications offers push |
| `17-tags.spec.ts` | tags, the filtering half: the chip bar over list and board, badges on rows/cards/tray/header, the any/all toggle, the Tags field in the edit dialog |
| `18-tag-strip.spec.ts` | tags, the curating half: bulk add/remove from the selection bar, the strip one lit chip expands into, the landing pane's Tags card, the palette's tag entries |
| `19-mobile-project-pane.spec.ts` | the phone's project pane: Runbooks reachable and dispatch opens the task, Back walks project → task list → projects, a refresh lands back on the pane |
| `20-agent-edits.spec.ts` | "Changed by agent": the chip appears live, the panel shows the diff, Revert restores the original, Keep changes clears the chip, a task with a live turn refuses the write |
| `21-base-branch.spec.ts` | per-task base branches: retarget a started task from the edit dialog, merge into that branch, the user's checkout stays on `main` |
| `22-settings-drift.spec.ts` | the pre-turn settings gate (issue #43): a turn that wrote `.claude/settings.json` mid-task parks the following turn on a card showing the diff before the agent starts |
| `23-idle-stop.spec.ts` | stopping a turn marked idle from its card: the first press arms the button without stopping anything, and only the second press stops the turn |
| `23-providers.spec.ts` | Settings → Models provider detection, gated Ollama setup, model policy, rename, project usage, removal and default fallback |
| `24-header-rail.spec.ts` | the session header's overflow rail: nothing is pushed out of reach at any pane width, and whatever gets tucked away stays one click away |
| `24-model-picker.spec.ts` | hierarchical model picking in new tasks and schedules, provider/model persistence, Recent, and refreshed local models |
| `25-project-restore.spec.ts` | a reload with no `?project=` returns to the last project open, not the first one in the list |
| `26-ask-user.spec.ts` | the other half of `lib/asks.ts`: a turn parks on an AskUserQuestion card, it docks below the transcript while the answer is owed and settles back inline once given, and multi-select, "Other" and a two-question card all reach the model. Runs the `startAskUser` / `takeAskOutcome` pair the stdio bridge's `ask_user` uses, so it is the only browser coverage of the non-Claude ask path |
| `27-coordinator.spec.ts` | the coordinator chat: the sidebar row above the projects, rename persistence, a first message with no session started, `start_task` into another project and the status update when its turn ends, confirm mode with the card's Start, the per-project access switch, and the guards against deleting or filing into its project |
| `27-code-copy.spec.ts` | the copy button on a transcript code block |
| `28-updates.spec.ts` | the titlebar update pill: the popover's release notes and per-install upgrade steps, Skip this version and Show again, the Settings switch, and the narrow-window icon. Runs against `e2e/releases-server.mjs`, the releases stand-in `CALANDRIA_UPDATE_FEED_URL` points every server in the suite at, so no run calls github.com |

The suite runs serially (one shared app instance + SQLite DB). Every spec after
01 calls `ensureOnboarded()` in `beforeAll` and creates its own uniquely-named
project, so they're independently runnable.

## Adding coverage

- New UI flow → prefer role/title/placeholder selectors (the app has no
  `data-testid`s); scope title text to a container class when it renders in
  several places (list row, board card, session header).
- A viewport change → wait for the app to have SEEN it before asserting on what
  it did about it. matchMedia reports a crossing once per rendered frame, so on
  a loaded runner two `setViewportSize` calls can land inside one, and to the
  app the window never left the first width. `.body[data-shed]` is the
  auto-collapse policy as the app currently holds it (`""`, `"proj task"`,
  `"proj task rail"`); `03-views.spec.ts` shows the wait. The boot skeleton
  draws a `.col-projects` too, so it is no proof boot has landed; gate on a
  control that only the booted app renders (`19-mobile-project-pane.spec.ts`).
- New agent-visible behavior → add a directive to the mock driver rather than
  special-casing a spec.
- Changed `lib/` or `app/` code → re-run `npm run test:e2e` (not `:only`): the
  server executes the **built** bundle, so a stale `.next` will test old code.
