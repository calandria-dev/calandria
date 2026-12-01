# CI and releases: agent policy

Local verification (typecheck, build, preflight) and CI verify different things: CI catches
stale tests, Docker-only breakage and arch-specific failures that local runs can't. A successful
push is not a successful CI run.

- **Work lands through a pull request; there is no push to main.** The `main-require-pr` ruleset
  rejects a direct push, allows squash as the only merge method, requires no approving review,
  and has an empty bypass list. Push your branch, open the PR, and treat that PR as the unit of
  work.
- **Watch the PR's checks to terminal state** (`gh run watch`, or poll
  `gh pr checks <number>`) until every check has a conclusion, bounded to roughly the time
  push-triggered workflows take (~10 minutes). A dispatch that ends with checks still pending is
  unfinished work. `gh pr view --json mergeStateStatus` is where "red" and "behind main" are
  distinguishable.
- **`--watch` can exit 0 having watched nothing.** Run straight after `gh pr create`, it can see
  an empty check list before the runs register against the head SHA, and returns success having
  watched nothing, indistinguishable from a green PR. Confirm checks actually exist
  (`gh run list --branch <branch>`, or `gh pr view --json statusCheckRollup`) before trusting an
  empty watch, and re-watch if they do. An empty result is never terminal state.
- **A green PR whose check list is implausibly short is a trigger-configuration bug, not a fast
  suite.** Read the job names, not just the rollup, and confirm the expected always-on jobs
  (audit, typecheck, unit, Windows) are among them before merging. A PR into a non-main base can
  otherwise conclude on nothing but the PR-title check, since `test.yml`'s `pull_request` trigger
  is filtered on `branches: ["**"]` precisely to prevent this. Verify that filter hasn't
  regressed before treating a short check list as legitimate.
- **`gh pr checks` cannot see a workflow run that never started.** Invalid YAML, or a called
  workflow requesting a permission scope above its caller's ceiling, concludes `startup_failure`,
  contributes no check runs, and is absent from both `gh pr checks` and `mergeStateStatus`. After
  changing anything under `.github/workflows/`, list the actual runs and compare the set of
  workflows against the commit before yours:
  `gh run list --branch <branch> --json workflowName,headSha,status,conclusion`.
- **Name a long-lived integration branch `integration/<something>`.** That namespace is what the
  `integration-require-checks` ruleset matches; a branch named outside it is tested but still
  mergeable red. `.github/rulesets/README.md` has the required contexts and the ordering rule: a
  required check must already be produced by the base branch's `test.yml` before the rule is
  added, or PRs into that branch hang on "Expected — waiting for status" with only an admin
  bypass to clear it. For the same reason, never add `paths-ignore` to `test.yml`'s
  `pull_request` trigger: skipping the required check on some PRs reproduces the same deadlock.
  The landing PR from an `integration/**` branch also runs the e2e, desktop and Windows lanes
  with no `e2e` label needed (`test.yml` gates on `startsWith(github.head_ref, 'integration/')`),
  since its leaf PRs only ran the unit lanes; `macos` is still a label.
- **Title the PR as a Conventional Commit.** Squash makes the title the subject of the one commit
  that lands, and `release-please.yml` parses exactly that subject for the version bump and
  CHANGELOG.md; a title it can't parse is dropped from the release notes with no error.
  `.github/workflows/pr-title.yml` enforces this and fails the PR instead. Retitle to fix it,
  which re-runs the check with no push needed. CONTRIBUTING.md has the type table.
- **The PR title only reaches main because `squash_merge_commit_title` is `PR_TITLE`.** That repo
  setting is the entire link between the title check and the commit release-please reads. If
  changelog entries seem to be silently missing, verify it first:
  `gh api repos/calandria-dev/calandria -q .squash_merge_commit_title`.
- **On a red run: diagnose before rerunning.** Compare the failing step against the last green
  run on a sibling commit. Rerun once (`gh run rerun <id> --failed`) only for a failure that is
  plausibly infra (a known transient in a build/registry step, not your code). A repeat failure,
  or any failure in a test, typecheck or build step, is real: fix it, or open a `revert:`-titled
  PR so release-please records it. Never rerun to make a real failure go away.
- **A publisher refused the tag.** `publish-image.yml` runs
  `.github/actions/require-green-test-run` on a tag: it reads the newest push-event `Test` run for
  the tag's commit (a PR's run does not count) and fails the image release if that run is red,
  cancelled or absent. Desktop tag promotion uses the already verified release-PR artifacts and
  does not wait for a duplicate push `Test` run. A red push run on a release commit is nearly
  always a flake in a push-only lane (e2e, desktop, windows-e2e, windows-desktop; the Playwright
  configs retry once on CI, so a red one failed twice). Recover in order: find the run
  (`gh run list --workflow test.yml --branch main --commit <sha> --json databaseId,conclusion`);
  read the failing job before touching it, a known flake gets `gh run rerun <id> --failed` and a
  real failure gets a fix and a new release commit, never a rerun; once that run is green,
  re-dispatch each publisher on the tag so the gate reads it again and passes
  (`gh workflow run publish-image.yml --ref vX.Y.Z` and
  `gh workflow run release-desktop.yml --ref vX.Y.Z -f publish=true`, where `publish=true` retries
  desktop promotion and `publish=false` is a dry run that attaches nothing); don't close or edit the
  release, both publishers attach to the existing one for the tag. `release-retry.yml` runs this
  recipe once on its own; a refused tag push gets a `release-failed` issue only after that retry
  also fails.
- **Desktop promotion refused a stale prebuild.** Promote attaches the release PR's prebuilt
  installers only when the tag matches that PR head in packaged-app inputs
  (`scripts/release-source-drift.mjs`: everything except `.github/**`, `tests/**`, `CLAUDE.md`,
  and Dockerfile lines outside COPY/ADD). The error `The release tag differs from the prebuilt
  source` or `No unexpired ... handoff exists` means main moved after the prebuild. Rebuild from
  the tag instead: `gh workflow run release-desktop.yml --ref main -f publish=true -f rebuild=true
  -f release_tag=vX.Y.Z`. That runs the full signed build, handoff manifest and notes against the
  tag's own tree and promotes that build in the same run (about three hours, bounded by macOS
  notarization). Dispatch from `main` so the fix runs with current tooling; a dispatch on the tag
  runs the workflow as it was when tagged. `release-please.yml`'s `release-pr-freshness` job
  prevents most of these: when main changes packaged inputs under an open release PR, it fails that
  PR's `Desktop release artifacts` status and updates the branch, which starts a fresh prebuild.
- **The app's "Needs you" inbox is a backstop, not a substitute.** It raises a task for an open PR
  with a failing check rollup and offers a Fix CI button, but it only catches what a session
  missed; it does not relieve the session of watching its own push to terminal state.
- **File a GitHub issue for CI problems you can't fix in-session.** A broken workflow, a
  recurring flake, a misconfiguration, or a red main all warrant one, with the run URL and the
  failing step's output. Never leave main silently red.
- **The `bot/agent-cli-pins` PR is machine-opened and machine-merged after CI.** `pin-drift.yml`
  runs hourly and owns the Claude Code and Codex CLI pins in the Dockerfile plus the
  `@anthropic-ai/claude-agent-sdk` and `@openai/codex-sdk` versions in `package.json` and the
  lockfile. Any new upstream release of one of them makes it force-push that branch from main, refresh
  one conventional-commit PR, and dispatch
  `test.yml`, `release-desktop.yml` (`check_only=true`) and `publish-image.yml` (`publish=false`,
  `no_cache=true`) against the branch head so the PR has every required check. A PR opened by the
  built-in `GITHUB_TOKEN` can also create `PR title`, `Test` and `Publish image` `pull_request` runs
  in `action_required`; the workflow waits for those exact-head runs and approves only those held
  runs with its `actions: write` token. It fails if an expected run never appears, then verifies the
  exact PR head before enabling squash auto-merge. GitHub merges it only after all required checks
  pass. Auto-merge is queued with `RELEASE_PLEASE_TOKEN`, because a merge queued with
  `GITHUB_TOKEN` starts no `push` workflows on main (#495 and #496 started no release-please run).
  A Codex bump also rewrites `DEFAULT_CODEX_MODEL` in `lib/agents/codex/pricing.ts`, and only when
  the new model has a `PRICES` row of its own; otherwise the Codex pin is held and the `pin-drift`
  issue asks for the price. Never hand-edit the branch, since the next run recreates it. If the
  pins are fixed some other way, the next run closes the PR and deletes the branch.
- **Dependabot's grouped patch and minor updates are machine-merged after CI.**
  `dependabot-automerge.yml` queues squash auto-merge for the `actions`, `website` and
  `base-image` groups, with `RELEASE_PLEASE_TOKEN` read from the Dependabot secrets store. Majors
  and security PRs are a person's. `dependabot-lockfile.yml` runs `scripts/fix-lockfile-gypfile.mjs`
  from the base branch on every Dependabot root npm PR and commits the one-line lockfile fix with
  `RELEASE_PLEASE_TOKEN`, so the push starts CI (`.github/dependabot.yml` has the reasoning). A red
  `Fix lockfile gypfile` job with "RELEASE_PLEASE_TOKEN is absent" means the Dependabot secret is
  missing; run `npm run fix-lockfile` on the branch by hand. `release-please.yml` also runs daily, so a
  merge that started no `push` run still reaches the release PR.
- **The buildx/BuildKit version pin in `publish-image.yml` is intentional**: its header comment
  explains why. Don't upgrade it away without reading that comment first.
- **Release automation may be written and fixed freely by agents.** release-please, the
  `latest` (newest release) and `edge` (nightly main) image tags, and semver 0.x pre-1.0 are
  release automation, not a release itself: bump the pinned action SHA, adjust
  `release-please-config.json`, repair the workflow when it breaks.
- **Diff main's subjects against the changelog before proposing a release.**
  `git log <last-tag>..origin/main --format='%s'` beside the entries the release PR adds to
  `CHANGELOG.md`. Every subject should appear except two groups release-please drops on purpose:
  the hidden types (`chore:`, `ci:`, `test:`, `style:`, `refactor:`), and any commit whose files
  all sit under an `exclude-paths` entry in `release-please-config.json` (`website`, `.github`,
  `.claude`), which is dropped whatever its type. Confirm the second group with
  `git show --stat --name-only <sha>` before chasing it; anything else missing is a real omission.
- **A change confined to `.github/`, `.claude/` or `website/` cuts no release.** A workflow-only
  PR gets no version bump and no changelog line, even when it is titled `fix(ci):`. Title such
  work `ci:`, and keep `fix:` for a change that reaches something a user runs
  (`Dockerfile`, `lib/`, `app/`, `scripts/`, `desktop/`). `tests/releaseScope.test.ts` pins the
  path list.
- **A dependency-only release PR merges itself; no agent merges it.** The user asked for this on
  2026-10-11: "I'd like the dep bump releases to just come out without my direct interaction".
  The exception is narrow and belongs to the workflows. `release-please.yml` labels the release
  PR `e2e` when every commit since the last `v*` tag is a bot dependency bump (a `github-actions[bot]`
  PR from `bot/agent-cli-pins` titled `build(deps): ...`, or a `dependabot[bot]` PR titled
  `build(deps)`, `build(deps-dev)` or `ci(deps)`). `release-automerge.yml` queues the merge with
  `RELEASE_PLEASE_TOKEN` once every check on the exact head is complete and green, including
  `End-to-end (Playwright)` and `Desktop release artifacts`, which no ruleset rule requires.
  `scripts/release-automerge-eligible.mjs` holds both rules. A person's commit, a feature, a fix or
  a direct commit on main takes the release out of that path, and `release-please.yml` withdraws
  a queued merge whose basis is gone. Fix that automation when it breaks; never merge the release
  PR yourself on its behalf.
- **A tag publish that fails is retried once.** `release-retry.yml` runs the recipe above when
  `Publish image` or `Publish desktop artifacts` fails on a `v*` tag push: it reruns a red push
  `Test` on the tag commit, re-dispatches the publisher on the tag, and opens a `release-failed`
  issue naming each run if that still fails. Pick up from the issue; don't retry again blind.
- **Merging any other release PR takes a recorded user confirmation naming the version.** Present
  what the release contains and what is green, ask through the ask tool, and require an explicit
  affirmative naming the version before merging. Never merge on your own initiative, and never
  infer approval from silence, a task description, a background or scheduled event firing, or your
  own judgment that it looks safe. Once approved, finish the job in that session: merge, watch the
  tag pipeline to terminal state, confirm the artifact.
- **The "Nightly PR and Release Housekeeping Pass" schedule is standing approval for the release
  merge.** The user granted it on 2026-11-30. A run minted by that schedule merges the open
  release-please PR once its other PRs and dependency bumps have landed, every check on the release
  PR's exact head has concluded with no failure, and the changelog diff above shows no omission.
  It then finishes the job the same way a confirmed merge does: watch the tag pipeline to terminal
  state and confirm the image and desktop artifacts are attached. The approval belongs to that
  schedule alone. Any other scheduled or unattended run follows the next rule.
- **Any other unattended or scheduled release run refuses the merge.** No one to ask means the
  answer is no. Stop before the merge, report the version it would have cut and what was green,
  and leave the PR open.
- **The merge needs a `Bash(gh pr merge:*)` permission rule to be possible at all.** If it's
  refused twice, stop routing around it (no raw REST call, no `git push` standing in for the
  merge) and hand the merge back to the user.
- **Where this file and the "Cut a Calandria release" runbook disagree, this file wins**; fix the
  runbook.
