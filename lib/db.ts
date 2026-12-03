import Database from "better-sqlite3";
import { nanoid } from "nanoid";
import path from "node:path";
import fs from "node:fs";
import { DB_DIR, DB_PATH, PROJECTS_DIR, SERVICE_PORT_BASE } from "./config";
import { consumeDbRecoveryAuthorization, dbLockMode } from "./db-lock.mjs";
import { SCHEMA_VERSION, schemaTooNew, schemaTooNewMessage } from "./schema-version.mjs";
import { loadPersistedApiKey } from "./anthropic-key";
import { loadPersistedOpenAiKey } from "./openai-key";
import { loadPersistedGatewayKey, setProviderSecret } from "./providerSecrets";
import { seedProvidersFromEnv } from "./providers/seed";
import { firstProviderRowOfType, getProviderRow, insertProviderRow } from "./providers/rows";
import { bundledTypeFor, localTypeForPort, type ProviderType } from "./providers/types";

// Single shared connection, stored outside the repo (CALANDRIA_DB_DIR, default
// ~/.calandria) so a git clean or re-clone cannot wipe it. The file is
// calandria.db on a fresh install, or a pre-rename orchestrator.db when one
// already exists; resolved once in lib/storage.mjs and never moved. See
// lib/config.ts.

declare global {
  // eslint-disable-next-line no-var
  var __calandriaDb: Database.Database | undefined;
}

export function init(db: Database.Database) {
  // Refuse to write to a database stamped with a newer schema version than
  // this build understands; a rolled-back image tag would otherwise
  // overwrite data from a version it cannot reason about. server.js runs the
  // same gate at boot (lib/schema-version.mjs); this covers every other way
  // a connection is opened.
  assertSchemaVersionSupported(db);

  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  // Default busy_timeout is 0ms, which would throw SQLITE_BUSY as a 500 on
  // any write that races the concurrent read-only sqlite3 inspection this
  // design supports (lib/db-lock.mjs), instead of letting it stall briefly.
  db.pragma("busy_timeout = 5000");
  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      icon        TEXT NOT NULL DEFAULT '',
      sub         TEXT NOT NULL DEFAULT '',
      color       TEXT NOT NULL DEFAULT '#C2603C',
      context     TEXT NOT NULL DEFAULT '',
      building    TEXT NOT NULL DEFAULT '',
      conventions TEXT NOT NULL DEFAULT '',
      repo_path   TEXT NOT NULL DEFAULT '',
      branch      TEXT NOT NULL DEFAULT 'main',
      -- How work is meant to LAND on that branch: 'merge' (Calandria merges the
      -- task branch locally) or 'pr' (the branch is protected, so finishing means
      -- opening a pull request). See LandingMode in lib/types.ts; the agent is
      -- told which one is true by buildProjectContext (lib/agents/shared.ts).
      landing_mode TEXT NOT NULL DEFAULT 'merge',
      -- 1 = when a task's work LANDS (its PR reports merged, or it is merged
      -- locally), reclaim its checkout without being asked: fast-forward the
      -- local base branch, remove the worktree, delete the local task branch and
      -- mark the task done. Off by default and per project, because "landed" is
      -- only a disposal signal in a repo whose landing discipline the user has
      -- actually set up. See lib/reclaim.ts.
      auto_reclaim INTEGER NOT NULL DEFAULT 0,
      background_fetch INTEGER NOT NULL DEFAULT 0,
      kind TEXT NOT NULL DEFAULT 'project',
      coordinator_access INTEGER NOT NULL DEFAULT 1,
      -- Per-project managed services: the dev server command (long-running) plus
      -- optional one-shot setup/test commands, supervised by lib/services.ts.
      -- port is the project's stable, deterministic port (see lib/config.ts),
      -- injected as PORT into each service's env and the project's PTY shell.
      dev_command   TEXT NOT NULL DEFAULT '',
      setup_command TEXT NOT NULL DEFAULT '',
      test_command  TEXT NOT NULL DEFAULT '',
      port          INTEGER NOT NULL DEFAULT 0,
      -- Which agent driver new tasks in this project run under (lib/agents/).
      default_agent TEXT NOT NULL DEFAULT 'claude',
      -- 1 = include the saved project context in new agent sessions; the default
      -- each new task's own send_context is seeded from.
      send_context INTEGER NOT NULL DEFAULT 1,
      position    INTEGER NOT NULL DEFAULT 0,
      deprecated  INTEGER NOT NULL DEFAULT 0,
      -- 1 for the built-in "Welcome" tutorial project so it's excluded from the
      -- "instance in use" onboarding check and can be surfaced with coach marks.
      seeded      INTEGER NOT NULL DEFAULT 0,
      created_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tasks (
      id          TEXT PRIMARY KEY,
      project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      title       TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      priority    TEXT NOT NULL DEFAULT 'med',
      status      TEXT NOT NULL DEFAULT 'not_started',
      suggested   INTEGER NOT NULL DEFAULT 0,
      -- The agent driver this task's sessions run under (lib/agents/registry.ts).
      agent       TEXT NOT NULL DEFAULT 'claude',
      -- 1 = prepend the saved project context to this task's sessions (seeded
      -- from the project's send_context at creation; adjustable at task start).
      send_context INTEGER NOT NULL DEFAULT 1,
      model       TEXT,
      resolved_model TEXT,
      reasoning   TEXT,
      permission_mode TEXT,
      -- Codex filesystem sandbox override. NULL inherits default_sandbox_mode:codex.
      sandbox_mode TEXT,
      session_id  TEXT,
      worktree_path TEXT NOT NULL DEFAULT '',
      work_branch   TEXT NOT NULL DEFAULT '',
      base_sha      TEXT NOT NULL DEFAULT '',
      -- The branch this task is based on: cut from, synced to, merged into.
      -- '' = inherit the project's default (projects.branch). Pinned by the
      -- launch paths at the moment the worktree is cut (lib/baseBranch.ts).
      base_branch   TEXT NOT NULL DEFAULT '',
      merged_at     INTEGER NOT NULL DEFAULT 0,
      pr_url        TEXT NOT NULL DEFAULT '',
      -- Live GitHub PR state, refreshed in the background from "gh pr view"
      -- (lib/prState.ts). pr_url alone was write-once display data: it says a
      -- PR exists and nothing more, so the app could never tell whether the
      -- work was still open, red, approved or already landed.
      --   pr_number  the number parsed out of pr_url at CREATE time, so nothing
      --              re-derives it per render (0 = no PR)
      --   pr_state   'open' | 'merged' | 'closed' ('' = never refreshed)
      --   pr_checks  the check rollup collapsed to what a human acts on:
      --              'pending' | 'passing' | 'failing' | 'none' (no CI at all)
      --   pr_review  gh's reviewDecision verbatim (APPROVED /
      --              CHANGES_REQUESTED / REVIEW_REQUIRED; '' = not required)
      --   pr_merged_at  when GitHub says it merged (0 = it hasn't). Distinct
      --              from merged_at, which is OUR local merge into the base
      --              branch: a PR merged on github.com never touched this box.
      --   pr_synced_at  when we last heard from GitHub: the staleness clock
      --              every refresh trigger reads before spawning gh.
      --   pr_draft   1 while the PR is a draft. Separate from pr_state, which
      --              only says open/merged/closed: a draft is open and cannot
      --              be merged by anyone, so Squash & merge must see it.
      --   pr_merge_state  gh's mergeStateStatus verbatim (CLEAN / BLOCKED /
      --              DIRTY / BEHIND / UNSTABLE / UNKNOWN; '' = unknown). DIRTY
      --              is the one that means conflicts, which no amount of
      --              waiting for CI will fix.
      --   pr_failing  JSON array of the RED entries behind pr_checks='failing'
      --              ({name,url,workflow,verdict}), '' otherwise. "checks
      --              failing" is a verdict nobody can act on; this is what
      --              names the broken job and links its run, and what seeds the
      --              "Fix CI" turn.
      pr_number     INTEGER NOT NULL DEFAULT 0,
      pr_state      TEXT NOT NULL DEFAULT '',
      pr_checks     TEXT NOT NULL DEFAULT '',
      pr_review     TEXT NOT NULL DEFAULT '',
      pr_merged_at  INTEGER NOT NULL DEFAULT 0,
      pr_synced_at  INTEGER NOT NULL DEFAULT 0,
      pr_draft      INTEGER NOT NULL DEFAULT 0,
      pr_merge_state TEXT NOT NULL DEFAULT '',
      pr_failing    TEXT NOT NULL DEFAULT '',
      generation  INTEGER NOT NULL DEFAULT 1,
      started     INTEGER NOT NULL DEFAULT 0,
      running     INTEGER NOT NULL DEFAULT 0,
      awaiting_input INTEGER NOT NULL DEFAULT 0,
      -- 1 while a live turn lingers on run_in_background work (model turn
      -- ended, session held open for the tasks to settle). Always alongside
      -- running=1; reset with it on crash recovery.
      background_pending INTEGER NOT NULL DEFAULT 0,
      -- What the linger is waiting on, phrased for the activity line ("waiting
      -- to wake at 12:00"); '' whenever background_pending is 0.
      background_note TEXT NOT NULL DEFAULT '',
      -- Opt-in pipeline behavior: 1 = start this task's first turn automatically
      -- the moment its last unfinished blocker is marked done (lib/autoStart.ts).
      auto_start  INTEGER NOT NULL DEFAULT 0,
      -- Why an agent retracted this suggestion (the withdraw_suggestion tool).
      -- Non-empty only alongside status='cancelled' AND suggested=1: the row
      -- stays in the tray, struck through, with this text as the explanation.
      -- Cleared by whatever revives the row, so it can never outlive the state
      -- it describes (PATCH /api/tasks/[id]).
      withdrawn_reason TEXT NOT NULL DEFAULT '',
      -- The repository the Changes pane diffs instead of the task's own
      -- worktree, set by the set_diff_target agent tool for a session that
      -- works in a different checkout. '' = the task's worktree. The base is
      -- the commit sha that diff starts from, resolved when the target is set.
      diff_target_path TEXT NOT NULL DEFAULT '',
      diff_target_base TEXT NOT NULL DEFAULT '',
      -- ms epoch of the most recent agent edit the user hasn't reviewed yet;
      -- 0 = nothing outstanding. The badge on the task card is this column, so
      -- it rides on SELECT t.* with no extra query.
      agent_edited_at INTEGER NOT NULL DEFAULT 0,
      -- When a snoozed task comes back (ms epoch; 0 = never snoozed). The whole
      -- of snoozing is this one column and the fact that the status column is
      -- left alone: ahead of now the task is drawn in the Snoozed category,
      -- behind it the task is back in its own status group wearing a "was
      -- snoozed" chip, and the user opening it clears the value to 0. Nothing
      -- sweeps this: a past deadline simply stops matching, so a wake can't
      -- be missed by an app that was shut down when it came due.
      snoozed_until INTEGER NOT NULL DEFAULT 0,
      -- When an UNATTENDED run finished cleanly and nobody has acknowledged it
      -- yet (ms epoch; 0 = nothing outstanding). A scheduled turn that succeeds
      -- leaves awaiting_input at 0, since it is not asking anybody
      -- anything, so without this column the task rested at 'in_progress'
      -- with nothing running and no path out of it, and every firing added a
      -- permanent "In progress" row (issue #28). Written by lib/runner.ts on
      -- the scheduled-success path, cleared by the next turn that starts here
      -- and by any explicit status write (PATCH /api/tasks/[id]). The status column is
      -- left alone for the same reason a snooze leaves it alone: the state is
      -- "ran, unread", not a status of its own, so acknowledging it is an
      -- ordinary status write rather than a restore.
      unread_run_at INTEGER NOT NULL DEFAULT 0,
      -- ms epoch when a landing task reported that the branch this task is
      -- based on had its history rewritten (rebased and force-pushed) under it,
      -- and nobody has caught this task up yet; 0 = nothing outstanding.
      -- Written by lib/baseRewrite.ts on the report_base_rewrite tool, cleared
      -- by GET /api/tasks/[id]/sync the moment the cut point is reachable from
      -- the base again (a rebase, or a retarget onto another branch).
      --
      -- The sync banner already detects a rewrite, but it only mounts for the
      -- SELECTED task, so a sibling left pinned to replaced history said
      -- nothing until somebody happened to open it. This column is what puts
      -- the same fact on the board, where the user can see which tasks a
      -- landing left behind without opening each one.
      base_rewritten_at INTEGER NOT NULL DEFAULT 0,
      -- Queued to start on its own at this instant (ms epoch; 0 = not queued).
      -- The one stored fact behind "start at the usage-window reset": a server
      -- sweep (lib/deferredStart.ts) launches an unstarted task's first turn or
      -- resumes a started one once it passes, then zeroes it. Any turn launch
      -- consumes it too, so a task the user started by hand is never re-run.
      start_at INTEGER NOT NULL DEFAULT 0,
      position    INTEGER NOT NULL DEFAULT 0,
      -- Context-window occupancy as the agent's stream last reported it (the
      -- latest main-session request's input-side tokens). NULL = never
      -- measured: the gauge then falls back to the current generation's last
      -- usage row and labels itself an estimate. Reset to NULL by /clear.
      context_measured INTEGER,
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS messages (
      id          TEXT PRIMARY KEY,
      task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      generation  INTEGER NOT NULL DEFAULT 1,
      role        TEXT NOT NULL,
      content     TEXT NOT NULL,
      created_at  INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS summaries (
      id          TEXT PRIMARY KEY,
      task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      generation  INTEGER NOT NULL,
      summary     TEXT NOT NULL,
      created_at  INTEGER NOT NULL
    );

    -- Follow-up messages the user typed while a turn was still running, parked
    -- FIFO per task. The runner pops the oldest one as the next turn when the
    -- current turn ends (see lib/runner.ts). Cleared on startup: a turn that
    -- was mid-flight when the process died can't be resumed, so its queue is moot.
    CREATE TABLE IF NOT EXISTS pending_messages (
      id          TEXT PRIMARY KEY,
      task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      generation  INTEGER NOT NULL,
      content     TEXT NOT NULL,
      created_at  INTEGER NOT NULL
    );

    -- One row per agent session (one generation of a task). Lets us show every
    -- session that ran under a project. claude_session_id is the agent's own
    -- opaque session/thread id (named for the first driver; a Codex thread id
    -- lands in the same column); the app only stores and resumes it, never
    -- interprets it.
    CREATE TABLE IF NOT EXISTS sessions (
      id                TEXT PRIMARY KEY,
      project_id        TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      task_id           TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      generation        INTEGER NOT NULL,
      claude_session_id TEXT,
      started_at        INTEGER NOT NULL,
      ended_at          INTEGER,
      UNIQUE(task_id, generation)
    );

    -- One row per completed Claude turn, carrying the SDK result message's
    -- token usage + dollar cost. Cumulative spend per task/project is SUM(...).
    CREATE TABLE IF NOT EXISTS task_usage (
      id                    TEXT PRIMARY KEY,
      project_id            TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      task_id               TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      generation            INTEGER NOT NULL,
      -- NULLable, and the NULL is load-bearing: it means "this endpoint's price
      -- is unknown", which is a different fact from a measured zero. See the
      -- provider column below and ProviderPricing in lib/agentEnv.ts. Every
      -- aggregate sums this column, so an unpriced turn contributes nothing to
      -- a total instead of dragging it down with an invented $0.00.
      cost_usd              REAL,
      input_tokens          INTEGER NOT NULL DEFAULT 0,
      output_tokens         INTEGER NOT NULL DEFAULT 0,
      cache_read_tokens     INTEGER NOT NULL DEFAULT 0,
      cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
      created_at            INTEGER NOT NULL
    );

    -- Highest weekly-window utilization seen per agent per week, keyed by the
    -- window's reset time (lib/planUsageRole.ts). Feeds the primary/occasional
    -- role inference; no foreign keys, pruned by lib/retention.ts.
    CREATE TABLE IF NOT EXISTS plan_usage_weeks (
      agent       TEXT NOT NULL,
      reset_at    INTEGER NOT NULL,
      peak        REAL NOT NULL,
      updated_at  INTEGER NOT NULL,
      PRIMARY KEY (agent, reset_at)
    );

    -- Agent work performed outside a task chat: summaries, recaps, context
    -- drafts, and connection verification. Deliberately has no foreign keys so
    -- deleting a project/task does not erase historical overhead spend.
    CREATE TABLE IF NOT EXISTS internal_usage (
      id                    TEXT PRIMARY KEY,
      job                   TEXT NOT NULL,
      agent                 TEXT NOT NULL,
      requested_agent       TEXT NOT NULL,
      fallback              INTEGER NOT NULL DEFAULT 0,
      -- The model the job ACTUALLY ran on, read back off the run rather than
      -- copied from the tier setting: the interesting case is the tier being
      -- unset, where the job inherits the driver's own default and the setting
      -- can't say what that was. NULL means the driver reported nothing.
      model                 TEXT,
      project_id            TEXT,
      task_id               TEXT,
      ok                    INTEGER NOT NULL DEFAULT 1,
      ms                    INTEGER NOT NULL DEFAULT 0,
      cost_usd              REAL NOT NULL DEFAULT 0,
      input_tokens          INTEGER NOT NULL DEFAULT 0,
      output_tokens         INTEGER NOT NULL DEFAULT 0,
      cache_read_tokens     INTEGER NOT NULL DEFAULT 0,
      cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
      created_at            INTEGER NOT NULL
    );

    -- One row per successful merge that actually landed commits (re-merges of an
    -- already-merged branch don't record). additions/deletions are the line
    -- stats of what that merge introduced on the base branch, captured at merge
    -- time because worktrees (the only other source of diff stats) are deleted
    -- with their task. Feeds the Insights "code merged per day" charts.
    CREATE TABLE IF NOT EXISTS task_merges (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      agent      TEXT NOT NULL DEFAULT 'claude',
      additions  INTEGER NOT NULL DEFAULT 0,
      deletions  INTEGER NOT NULL DEFAULT 0,
      merged_at  INTEGER NOT NULL
    );

    -- Task ordering: a task "depends on" (is blocked by) another. While any
    -- depends_on_id task isn't 'done', the dependent task is shown as blocked and
    -- can't be started. Both sides cascade-delete with their task. CREATE IF NOT
    -- EXISTS means older DBs pick this up automatically, no migrate() entry needed.
    CREATE TABLE IF NOT EXISTS task_dependencies (
      task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      depends_on_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      created_at    INTEGER NOT NULL,
      PRIMARY KEY (task_id, depends_on_id)
    );

    -- The audit trail behind the "edited by an agent" chip: one row per
    -- update_task write that used to be refused (not the caller's own row, not
    -- an unreviewed tray suggestion) and now goes through, on a task the user
    -- already accepted. actor_* denormalizes the calling session rather than
    -- foreign-keying tasks(id), because the calling task can be deleted long
    -- after this edit happened and the diff panel must still say who made it.
    -- changes is JSON (AgentEditChange[], see lib/types.ts). reverted_at is
    -- 0 until the user presses Revert on this specific edit.
    CREATE TABLE IF NOT EXISTS task_agent_edits (
      id            TEXT PRIMARY KEY,
      task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      project_id    TEXT NOT NULL,
      actor_task_id TEXT NOT NULL DEFAULT '',
      actor_title   TEXT NOT NULL DEFAULT '',
      actor_agent   TEXT NOT NULL DEFAULT '',
      changes       TEXT NOT NULL,
      created_at    INTEGER NOT NULL,
      reverted_at   INTEGER NOT NULL DEFAULT 0,
      acknowledged_at INTEGER NOT NULL DEFAULT 0
    );

    -- What a task's agent-configuration files looked like the last time a turn
    -- was allowed to run under them (issue #43). One row per (task, file), where
    -- 'file' is worktree-relative and comes from the driver's own
    -- watchedSettingsFiles: today '.claude/settings.json', which the Claude CLI
    -- re-reads on every turn and whose 'hooks' run shell commands outside the
    -- permission gate entirely. The runner hashes the file before each turn and
    -- holds the turn on a card when the hash moved (lib/settingsDrift.ts).
    --
    -- Its own table rather than a column on tasks: 'content' is the acknowledged
    -- copy, kept so the card can show a real diff rather than "something
    -- changed", and listTasks selects t.* straight onto the wire: a settings
    -- file per task card is not something the board should be shipping. hash is
    -- over the FULL file even when content was too big to keep, so an oversize
    -- file still compares correctly; content is '' in that case.
    -- CREATE IF NOT EXISTS means older DBs pick it up with no migrate() entry.
    CREATE TABLE IF NOT EXISTS task_settings_snapshots (
      task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      file       TEXT NOT NULL,
      hash       TEXT NOT NULL,
      content    TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (task_id, file)
    );

    -- A drafted bug report / feature request from the agent's report_issue
    -- tool (lib/issueReports.ts). Its own table rather than a column on the
    -- tool row: the transcript card re-reads this by id every render, because
    -- nothing is public until 'status' leaves 'draft' and a frozen snapshot
    -- would still be offering to file something already filed. 'repo' is
    -- frozen at draft time so a re-pointed CALANDRIA_ISSUE_REPO can't redirect
    -- a pending card, and 'matches' is the duplicate search's own result,
    -- kept so the card doesn't re-query GitHub on every render.
    -- CREATE IF NOT EXISTS means older DBs pick it up with no migrate() entry.
    CREATE TABLE IF NOT EXISTS issue_reports (
      id           TEXT PRIMARY KEY,
      task_id      TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      project_id   TEXT NOT NULL,
      kind         TEXT NOT NULL,
      repo         TEXT NOT NULL,
      title        TEXT NOT NULL,
      body         TEXT NOT NULL,
      status       TEXT NOT NULL,
      matches      TEXT NOT NULL DEFAULT '[]',
      issue_number INTEGER,
      issue_url    TEXT NOT NULL DEFAULT '',
      error        TEXT NOT NULL DEFAULT '',
      created_at   INTEGER NOT NULL,
      updated_at   INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_issue_reports_task ON issue_reports(task_id);

    -- Remembered "always allow" answers to a tool-permission prompt (the
    -- canUseTool gate under acceptEdits / plan, see lib/permissions.ts).
    -- Project-scoped on purpose: approving "npm test" for one repo must not
    -- approve it everywhere. match_kind is 'bash_prefix' (leading command
    -- tokens) or 'bash_exact' (one literal command line), Bash-only because a
    -- command is the one tool input a user can read in full and generalize.
    -- CREATE IF NOT EXISTS means older DBs pick it up with no migrate() entry.
    CREATE TABLE IF NOT EXISTS permission_rules (
      id         TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      tool       TEXT NOT NULL,
      match_kind TEXT NOT NULL,
      value      TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(project_id, tool, match_kind, value)
    );

    -- A recurring prompt: "run /jira-tasks at 08:30 on weekdays". Project-keyed
    -- and deliberately its OWN table rather than a column on a task row, so a
    -- schedule outlives the tasks it mints (each firing creates a fresh one).
    -- time_of_day is wall clock in 'timezone', which is an IANA zone name and
    -- never an offset: the offset changes twice a year and the wall time must
    -- not. next_fire_at is a CACHE of lib/schedule/time.ts, recomputed on edit,
    -- after each firing, and revalidated on boot (tzdata moves).
    CREATE TABLE IF NOT EXISTS schedules (
      id              TEXT PRIMARY KEY,
      project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name            TEXT NOT NULL,
      prompt          TEXT NOT NULL,
      days_mask       INTEGER NOT NULL,          -- Sun=1 … Sat=64; weekdays = 62
      time_of_day     TEXT NOT NULL,             -- 'HH:MM'
      timezone        TEXT NOT NULL,             -- IANA zone
      enabled         INTEGER NOT NULL DEFAULT 1,
      agent           TEXT NOT NULL DEFAULT 'claude',
      permission_mode TEXT,
      send_context    INTEGER NOT NULL DEFAULT 1,
      priority        TEXT NOT NULL DEFAULT 'med',
      catch_up_ms     INTEGER NOT NULL DEFAULT -1, -- -1 = use the instance default
      once_date       TEXT NOT NULL DEFAULT '',    -- 'YYYY-MM-DD' = fire once then spend; '' = weekly
      next_fire_at    INTEGER NOT NULL DEFAULT 0,
      created_at      INTEGER NOT NULL,
      updated_at      INTEGER NOT NULL
    );

    -- One row per OCCURRENCE, including the ones that never ran. Without the
    -- non-firing rows a schedule that quietly stopped looks exactly like one
    -- that had nothing to do, which is the failure this feature must not have.
    --
    -- UNIQUE(schedule_id, scheduled_for) is the DURABLE CLAIM: it is what makes
    -- a double fire impossible when two ticks overlap, when a tick races "Run
    -- now", or when a restart re-adjudicates a slot it already handled. A
    -- select-then-insert check is racy; this is not.
    CREATE TABLE IF NOT EXISTS schedule_runs (
      id            TEXT PRIMARY KEY,
      schedule_id   TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
      scheduled_for INTEGER NOT NULL,
      claimed_at    INTEGER NOT NULL,
      fired_at      INTEGER NOT NULL DEFAULT 0,
      finished_at   INTEGER NOT NULL DEFAULT 0,
      task_id       TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      status        TEXT NOT NULL,
      trigger       TEXT NOT NULL,
      detail        TEXT NOT NULL DEFAULT '',
      dst_adjusted  TEXT NOT NULL DEFAULT '',
      UNIQUE(schedule_id, scheduled_for)
    );

    CREATE INDEX IF NOT EXISTS idx_schedules_project ON schedules(project_id);
    CREATE INDEX IF NOT EXISTS idx_schedule_runs_schedule ON schedule_runs(schedule_id, scheduled_for DESC);

    -- A saved task-launch preset: "push everything unpushed and babysit CI".
    -- Project-keyed and its OWN table for the same reason schedules are one:
    -- it outlives every task it dispatches, and each Run MINTS A FRESH TASK.
    --
    -- This is a schedules row with the clock taken off, which is why the two
    -- share lib/dispatch.ts. What it deliberately does NOT have is a run
    -- ledger: a schedule needs one because an occurrence that never fired at
    -- 08:30 leaves no other trace, whereas a dispatch produces a visible task
    -- immediately. "Last run" is a tasks.runbook_id query, and denormalized
    -- counters would start lying the first time a minted task is deleted.
    CREATE TABLE IF NOT EXISTS runbooks (
      id              TEXT PRIMARY KEY,
      project_id      TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name            TEXT NOT NULL,
      description     TEXT NOT NULL DEFAULT '',   -- becomes the minted task's brief
      prompt          TEXT NOT NULL,              -- the minted task's first USER message
      agent           TEXT NOT NULL DEFAULT 'claude',
      permission_mode TEXT,
      send_context    INTEGER NOT NULL DEFAULT 1,
      priority        TEXT NOT NULL DEFAULT 'med',
      position        INTEGER NOT NULL DEFAULT 0,
      -- '' = the user wrote it; otherwise the agent id that filed it via
      -- create_runbook. Provenance only: a runbook is inert until someone
      -- presses Run, so an agent-created one needs no review tray.
      created_by      TEXT NOT NULL DEFAULT '',
      recipe_revision INTEGER NOT NULL DEFAULT 0,
      agent_edit_revision INTEGER NOT NULL DEFAULT 0,
      reviewed_agent_edit_revision INTEGER NOT NULL DEFAULT 0,
      agent_edited_at INTEGER NOT NULL DEFAULT 0,
      created_at      INTEGER NOT NULL,
      updated_at      INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_runbooks_project ON runbooks(project_id);

    CREATE TABLE IF NOT EXISTS runbook_agent_edits (
      id            TEXT PRIMARY KEY,
      runbook_id    TEXT NOT NULL REFERENCES runbooks(id) ON DELETE CASCADE,
      project_id    TEXT NOT NULL,
      actor_task_id TEXT NOT NULL DEFAULT '',
      actor_title   TEXT NOT NULL DEFAULT '',
      actor_agent   TEXT NOT NULL DEFAULT '',
      changes       TEXT NOT NULL,
      created_at    INTEGER NOT NULL,
      reverted_at   INTEGER NOT NULL DEFAULT 0,
      acknowledged_at INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_runbook_agent_edits_runbook ON runbook_agent_edits(runbook_id, created_at DESC);

    -- A named, project-scoped label a task can carry: the noun a multi-task
    -- feature was missing (docs/FEATURES.md;
    -- its one-per-task ancestor is the task-grouping spike from 2026-08-24).
    -- Deliberately NOT a task: no session, no worktree, no status of its own.
    -- Status is derived per read from the members (done when every member is
    -- terminal), never stored, so a deleted task can't leave it stale.
    -- UNIQUE(project_id, name) is what makes exact-name resolution from an
    -- agent unambiguous; a rename collision is a 409. origin_task_id is
    -- provenance (the planning session that filed the tag) and SET NULL
    -- because deleting the plan must not delete the set it named. Membership
    -- lives in task_tags below, not in a column on tasks: a task carries as
    -- many tags as it has reasons to.
    CREATE TABLE IF NOT EXISTS tags (
      id             TEXT PRIMARY KEY,
      project_id     TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name           TEXT NOT NULL,
      description    TEXT NOT NULL DEFAULT '',
      color          TEXT,                       -- optional badge tint (hex), from the project palette
      origin_task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      position       INTEGER NOT NULL DEFAULT 0, -- chip order; created_at order for now
      created_at     INTEGER NOT NULL,
      updated_at     INTEGER NOT NULL,
      -- "Refresh tag with AI" job state (lib/tagRefresh.ts), on the row for the
      -- same reason projects.refresh_* is: the job outlives the click, so the
      -- bar has to survive lighting another chip, a reload, or a restart.
      refresh_status     TEXT NOT NULL DEFAULT 'idle',
      refresh_stage      TEXT NOT NULL DEFAULT '',
      refresh_summary    TEXT NOT NULL DEFAULT '',
      refresh_error      TEXT NOT NULL DEFAULT '',
      refresh_started_at INTEGER NOT NULL DEFAULT 0,
      UNIQUE(project_id, name)
    );

    CREATE INDEX IF NOT EXISTS idx_tags_project ON tags(project_id);

    -- Which tasks carry which tags. CASCADE on both ends: deleting a tag
    -- untags its members (it never deletes them; a tag is a label over work,
    -- not the work), and deleting a task takes its rows with it. "position" is
    -- the order this task's tags render and inject their context in, so a task
    -- whose primary tag is the auth migration says so first.
    CREATE TABLE IF NOT EXISTS task_tags (
      task_id    TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      tag_id     TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
      position   INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (task_id, tag_id)
    );

    CREATE INDEX IF NOT EXISTS idx_task_tags_tag ON task_tags(tag_id);

    -- App-level key/value preferences that must be readable server-side (e.g. the
    -- default reasoning level + permission mode a task inherits when it hasn't
    -- overridden them). Distinct from the browser-local UI settings in localStorage.
    -- Tasks the coordinator is waiting to hear back from (lib/coordinatorWake.ts).
    -- One-shot: the row is deleted when its turn-end report is delivered.
    CREATE TABLE IF NOT EXISTS coordinator_watches (
      task_id TEXT PRIMARY KEY REFERENCES tasks(id) ON DELETE CASCADE,
      origin TEXT NOT NULL DEFAULT 'started',
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- Web Push subscriptions (lib/push/store.ts), one row per BROWSER that
    -- enabled push in Settings → Notifications. endpoint is the push service's
    -- per-subscription URL and is the identity: a browser re-subscribing
    -- (page load re-sync, pushsubscriptionchange) upserts on it. Not tied to a
    -- user: an instance is single-user, so every row hears every notification.
    -- last_status/last_error are the most recent delivery's answer, kept so the
    -- device list can show a subscription that is failing rather than silently
    -- keeping a dead one; a 404/410 (the push service says it's gone) deletes
    -- the row outright.
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id              TEXT PRIMARY KEY,
      endpoint        TEXT NOT NULL UNIQUE,
      p256dh          TEXT NOT NULL,
      auth            TEXT NOT NULL,
      expiration_time INTEGER,
      label           TEXT NOT NULL DEFAULT '',
      created_at      INTEGER NOT NULL,
      last_seen_at    INTEGER NOT NULL,
      last_sent_at    INTEGER NOT NULL DEFAULT 0,
      last_status     INTEGER NOT NULL DEFAULT 0,
      last_error      TEXT NOT NULL DEFAULT ''
    );

    -- Work Center review history (contract work-center/1, lib/reviews/). The
    -- review-owned tables use RESTRICT foreign keys and copy the owner task and
    -- session identity into TEXT columns, so ordinary task/session retention can
    -- never remove review history. requests.task_id is the live link only and goes
    -- NULL when the task row is deleted. Submissions, artifacts and actions are
    -- immutable once written; supersession is current_submission_id plus revision
    -- order.
    CREATE TABLE IF NOT EXISTS review_repositories (
      id         TEXT PRIMARY KEY,
      common_dir TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS review_artifacts (
      id             TEXT PRIMARY KEY,
      kind           TEXT NOT NULL CHECK(kind IN ('code','document')),
      manifest_json  TEXT NOT NULL,
      manifest_sha256 TEXT NOT NULL,
      document_bytes BLOB,
      created_at     INTEGER NOT NULL,
      CHECK((kind = 'document' AND document_bytes IS NOT NULL) OR (kind = 'code' AND document_bytes IS NULL))
    );
    CREATE TABLE IF NOT EXISTS review_requests (
      id                    TEXT PRIMARY KEY,
      task_id               TEXT REFERENCES tasks(id) ON DELETE SET NULL,
      owner_task_id         TEXT NOT NULL,
      owner_session_id      TEXT NOT NULL,
      generation            INTEGER NOT NULL,
      submitter_agent       TEXT NOT NULL,
      kind                  TEXT NOT NULL CHECK(kind IN ('code','document')),
      output_key            TEXT NOT NULL CHECK(length(output_key) BETWEEN 1 AND 200),
      required              INTEGER NOT NULL CHECK(required IN (0,1)),
      current_submission_id TEXT REFERENCES review_submissions(id) DEFERRABLE INITIALLY DEFERRED,
      state                 TEXT NOT NULL CHECK(state IN ('pending','changes_requested','accepted','withdrawn','waived')),
      version               INTEGER NOT NULL CHECK(version >= 1),
      created_at            INTEGER NOT NULL,
      updated_at            INTEGER NOT NULL,
      UNIQUE (owner_task_id, output_key)
    );
    CREATE TABLE IF NOT EXISTS review_submissions (
      id                   TEXT PRIMARY KEY,
      request_id           TEXT NOT NULL REFERENCES review_requests(id) ON DELETE RESTRICT,
      revision             INTEGER NOT NULL CHECK(revision >= 1),
      submitter_session_id TEXT NOT NULL,
      submitter_generation INTEGER NOT NULL,
      submitter_agent      TEXT NOT NULL,
      submitter_model      TEXT,
      summary              TEXT NOT NULL,
      requested_decision   TEXT NOT NULL,
      evidence_json        TEXT NOT NULL,
      validation_json      TEXT NOT NULL,
      artifact_id          TEXT NOT NULL UNIQUE REFERENCES review_artifacts(id) ON DELETE RESTRICT,
      content_epoch        INTEGER NOT NULL,
      idempotency_key      TEXT NOT NULL,
      payload_sha256       TEXT NOT NULL,
      receipt_http_status  INTEGER NOT NULL,
      receipt_json         TEXT NOT NULL,
      created_at           INTEGER NOT NULL,
      UNIQUE (request_id, revision),
      UNIQUE (request_id, idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS review_actions (
      id                  TEXT PRIMARY KEY,
      request_id          TEXT NOT NULL REFERENCES review_requests(id) ON DELETE RESTRICT,
      submission_id       TEXT NOT NULL REFERENCES review_submissions(id) ON DELETE RESTRICT,
      expected_version    INTEGER NOT NULL,
      action              TEXT NOT NULL CHECK(action IN ('accept','request_changes','withdraw','waive','merge','retry_feedback')),
      actor_kind          TEXT NOT NULL CHECK(actor_kind IN ('human','agent')),
      actor_id            TEXT NOT NULL,
      reason              TEXT,
      idempotency_key     TEXT NOT NULL,
      payload_sha256      TEXT NOT NULL,
      state               TEXT NOT NULL CHECK(state IN ('pending','succeeded','failed','indeterminate')),
      decision_applied    INTEGER NOT NULL CHECK(decision_applied IN (0,1)),
      error_code          TEXT,
      operation_json      TEXT,
      receipt_http_status INTEGER NOT NULL,
      receipt_json        TEXT NOT NULL,
      created_at          INTEGER NOT NULL,
      updated_at          INTEGER NOT NULL,
      UNIQUE (request_id, idempotency_key)
    );
    CREATE TABLE IF NOT EXISTS review_applicability_receipts (
      id            TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES review_submissions(id) ON DELETE RESTRICT,
      owner_task_id TEXT NOT NULL,
      content_epoch INTEGER NOT NULL,
      kind          TEXT NOT NULL CHECK(kind IN ('landed','retired')),
      evidence_json TEXT NOT NULL,
      created_at    INTEGER NOT NULL,
      UNIQUE (submission_id, content_epoch, kind)
    );
    -- Deliberately no foreign keys: a cleanup journal must outlive the task and
    -- review rows it deletes.
    CREATE TABLE IF NOT EXISTS review_cleanup_jobs (
      id                  TEXT PRIMARY KEY,
      owner_task_ids_json TEXT NOT NULL,
      disposition_json    TEXT NOT NULL,
      expected_refs_json  TEXT NOT NULL,
      progress_json       TEXT NOT NULL,
      phase               TEXT NOT NULL CHECK(phase IN ('prepared','pins_staged','database_committed','succeeded')),
      error_code          TEXT,
      created_at          INTEGER NOT NULL,
      updated_at          INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_review_requests_task ON review_requests(task_id, required, state);
    CREATE INDEX IF NOT EXISTS idx_review_requests_updated ON review_requests(updated_at, id);
    CREATE INDEX IF NOT EXISTS idx_review_submissions_request ON review_submissions(request_id, revision DESC);
    CREATE INDEX IF NOT EXISTS idx_review_actions_state ON review_actions(state, updated_at);
    CREATE INDEX IF NOT EXISTS idx_review_actions_submission ON review_actions(submission_id, created_at);

    -- Work Center notification dedupe (contract work-center/1, lib/workCenter/
    -- notifyReceipts.ts). One active high-water row per (instance, source,
    -- revision, channel, recipient) records that the source's initial
    -- notification was claimed and the highest snooze deadline already
    -- reminded; the receipts table is the history of attempts, one per
    -- transition. recipient_key is an opaque delivery-target id, never an
    -- endpoint or credential.
    CREATE TABLE IF NOT EXISTS work_center_notification_active (
      instance_id              TEXT NOT NULL,
      source_id                TEXT NOT NULL,
      source_revision          TEXT NOT NULL,
      channel                  TEXT NOT NULL,
      recipient_key            TEXT NOT NULL,
      initial_claimed          INTEGER NOT NULL DEFAULT 0 CHECK(initial_claimed IN (0,1)),
      latest_reminder_deadline INTEGER,
      source_resolved_at       INTEGER,
      PRIMARY KEY (instance_id, source_id, source_revision, channel, recipient_key)
    );
    CREATE TABLE IF NOT EXISTS work_center_notification_receipts (
      id              TEXT PRIMARY KEY,
      instance_id     TEXT NOT NULL,
      source_id       TEXT NOT NULL,
      source_revision TEXT NOT NULL,
      transition      TEXT NOT NULL,
      channel         TEXT NOT NULL,
      recipient_key   TEXT NOT NULL,
      state           TEXT NOT NULL,
      claimed_at      INTEGER NOT NULL,
      finished_at     INTEGER,
      error_code      TEXT,
      UNIQUE (instance_id, source_id, source_revision, transition, channel, recipient_key)
    );

    -- Persisted service registry (lib/services.ts writes through to this).
    -- Processes never survive a restart; these rows do, so a managed dev server
    -- (desired_state='running') is auto-restarted on boot and its public URL
    -- (slug--<host>) stays stable. slug is the public hostname label, globally
    -- UNIQUE because the hostname carries no project. An expose_service entry
    -- (managed=0, we don't own the command) persists for URL/visibility
    -- continuity only and is never auto-started.
    CREATE TABLE IF NOT EXISTS services (
      id            TEXT PRIMARY KEY,
      project_id    TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      name          TEXT NOT NULL,
      slug          TEXT NOT NULL UNIQUE,
      kind          TEXT NOT NULL,
      command       TEXT NOT NULL DEFAULT '',
      port          INTEGER NOT NULL DEFAULT 0,
      managed       INTEGER NOT NULL DEFAULT 1,
      desired_state TEXT NOT NULL DEFAULT 'stopped',  -- 'running' | 'stopped'
      visibility    TEXT NOT NULL DEFAULT 'private',  -- 'private' | 'shared' | 'public'
      share_token   TEXT NOT NULL DEFAULT '',
      -- pid of the spawned process group leader while a managed service runs
      -- (0 = not running). Persisted so boot can detect and reap a process
      -- group orphaned by a server crash before respawning on the same port.
      pid           INTEGER NOT NULL DEFAULT 0,
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL,
      UNIQUE(project_id, name)
    );

    -- Review comments on a task's diff (Changes tab). CREATE IF NOT EXISTS means
    -- older DBs pick this up automatically, no migrate() entry needed.
    CREATE TABLE IF NOT EXISTS task_comments (
      id            TEXT PRIMARY KEY,
      task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      file          TEXT NOT NULL,
      -- 'old' or 'new': which diff column's line numbering this anchors to
      -- (old/new are independent counters, so a bare line number collides).
      side          TEXT NOT NULL DEFAULT 'new',
      line_start    INTEGER NOT NULL,
      line_end      INTEGER NOT NULL,
      body          TEXT NOT NULL,
      sent_to_agent INTEGER NOT NULL DEFAULT 0,
      -- The diff's HEAD when this was written (NULL for pre-migration rows).
      -- TaskChanges only inlines a comment when this matches the live diff.
      anchor_sha    TEXT,
      created_at    INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_task_comments_task ON task_comments(task_id);

    -- Passage comments from the document collaboration modal: task_comments'
    -- document twin, anchored by the selected text + nearest heading instead
    -- of a line number, and stamped with the FILE's blob sha rather than the
    -- worktree HEAD (see TaskDocComment in lib/types.ts). Persisted so a
    -- review survives a reload; sent rows are never edited or deleted.
    CREATE TABLE IF NOT EXISTS task_doc_comments (
      id            TEXT PRIMARY KEY,
      task_id       TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      file          TEXT NOT NULL,
      quote         TEXT NOT NULL,
      heading       TEXT,
      body          TEXT NOT NULL,
      sent_to_agent INTEGER NOT NULL DEFAULT 0,
      anchor_sha    TEXT,
      created_at    INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_task_doc_comments_task ON task_doc_comments(task_id);

    -- The modal-local halves of a document review, one row per (task, file):
    -- the Edit tab's text (NULL when the file hasn't been edited) and the
    -- General comments note. Autosaved by the modal so a rail collapse or a
    -- reload doesn't lose them, cleared on Send. anchor_sha is the file's
    -- blob sha the edit was made against; a draft whose anchor no longer
    -- matches the file is shown as stale rather than restored silently.
    CREATE TABLE IF NOT EXISTS task_doc_drafts (
      task_id     TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
      file        TEXT NOT NULL,
      text        TEXT,
      general     TEXT NOT NULL DEFAULT '',
      anchor_sha  TEXT,
      updated_at  INTEGER NOT NULL,
      PRIMARY KEY (task_id, file)
    );

    -- A configured source of models: an endpoint, a credential and a model
    -- policy (lib/providers/). Two groups, told apart by the type column: a
    -- bundled row is created when a CLI signs in and removed when it signs out,
    -- and a user-added row is created from Settings. config and model_policy are
    -- type-specific JSON; config NEVER holds a secret, since GET /api/providers
    -- serves the row to the browser. Credentials live in the 0600 file
    -- lib/providerSecrets.ts owns, keyed by this id.
    CREATE TABLE IF NOT EXISTS model_providers (
      id            TEXT PRIMARY KEY,
      type          TEXT NOT NULL,
      label         TEXT NOT NULL,
      config        TEXT NOT NULL DEFAULT '{}',
      model_policy  TEXT NOT NULL DEFAULT '{}',
      created_at    INTEGER NOT NULL,
      updated_at    INTEGER NOT NULL,
      -- The last probe of this provider and when it ran (POST /api/providers/[id]/test).
      last_test_at  INTEGER,
      last_test     TEXT
    );

    -- Per-repository settings for a repo a task tracks with set_diff_target,
    -- keyed by the repo's canonical top-level path. base_branch '' means the
    -- default (the remote's HEAD branch, lib/diffTargetRepo.ts).
    CREATE TABLE IF NOT EXISTS diff_target_repos (
      path         TEXT PRIMARY KEY,
      base_branch  TEXT NOT NULL DEFAULT '',
      updated_at   INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_model_providers_type ON model_providers(type);
    CREATE INDEX IF NOT EXISTS idx_services_project ON services(project_id);
    CREATE INDEX IF NOT EXISTS idx_tasks_project ON tasks(project_id);
    CREATE INDEX IF NOT EXISTS idx_task_deps_task ON task_dependencies(task_id);
    CREATE INDEX IF NOT EXISTS idx_task_deps_dep ON task_dependencies(depends_on_id);
    CREATE INDEX IF NOT EXISTS idx_messages_task ON messages(task_id);
    CREATE INDEX IF NOT EXISTS idx_pending_task ON pending_messages(task_id);
    CREATE INDEX IF NOT EXISTS idx_summaries_task ON summaries(task_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_project ON sessions(project_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_task ON sessions(task_id);
    CREATE INDEX IF NOT EXISTS idx_task_usage_task ON task_usage(task_id);
    CREATE INDEX IF NOT EXISTS idx_task_usage_project ON task_usage(project_id);
    CREATE INDEX IF NOT EXISTS idx_internal_usage_created ON internal_usage(created_at);
    CREATE INDEX IF NOT EXISTS idx_task_merges_project ON task_merges(project_id);
    CREATE INDEX IF NOT EXISTS idx_task_merges_task ON task_merges(task_id);
    CREATE INDEX IF NOT EXISTS idx_permission_rules_project ON permission_rules(project_id);
    CREATE INDEX IF NOT EXISTS idx_task_agent_edits_task ON task_agent_edits(task_id, created_at);
  `);

  // Load the legacy key before migration so the environment seed can create
  // the LiteLLM row that legacy gateway selections must reference.
  loadPersistedGatewayKey();
  migrate(db, { seedProviders: true });

  // Crash recovery runs only for the process that owns this database, and
  // only on the boot that claimed it. See recoverFromCrash().
  if (consumeDbRecoveryAuthorization(DB_DIR)) recoverFromCrash(db);

  seedIfEmpty(db);
  ensureOnboardingFlag(db);

  // Re-apply a persisted Anthropic API key (the "I have a key instead" path) to
  // this process's env so the SDK's claude children inherit it after a restart.
  loadPersistedApiKey();
  // Same for a persisted OpenAI API key (the Codex "I have a key instead" path)
  // so the `codex` children pick it up.
  loadPersistedOpenAiKey();
}

/**
 * Clears the wreckage a dead process left behind: turns that will never
 * finish, follow-ups queued behind them, permission cards nobody can answer,
 * and schedule runs stuck mid-flight.
 *
 * Every statement here is destructive against a live instance too, which is
 * why this only runs for the process that owns the database rather than
 * unconditionally at boot. See lib/db-lock.mjs.
 *
 * Runs as one transaction: these four facts describe a single moment (the
 * state the predecessor died in), and a crash partway through recovery would
 * leave a database that matches neither the old state nor the new one.
 */
function recoverFromCrash(db: Database.Database) {
  db.transaction(() => {
    // Reset any stale "running" flags left over from a crash or restart. A
    // linger (background_pending) is in-memory state of the dead process's
    // CLI child just like running is, so it resets in the same statement:
    // the work it described died with that process.
    db.prepare("UPDATE tasks SET running = 0, background_pending = 0, background_note = '' WHERE running = 1 OR background_pending = 1").run();
    // A model turn still marked active never finished: finalize it as
    // interrupted before clearing it, so the Work Center reads a result
    // instead of a turn that is live forever. A lingering session whose model
    // turn already finished has no active turn, so process loss adds no second
    // result, and a known last successful result is replaced only by a turn
    // that actually ended after it.
    finalizeActiveTurnsAsInterrupted(db);
    // A Fix CI run died with the process; the episode is actionable again.
    db.prepare("UPDATE tasks SET ci_recovery_episode_id = NULL, ci_recovery_turn_id = NULL").run();
    // Drop any queued follow-ups: the turns they were lined up behind died
    // with the previous process, so there is nothing left to dequeue them into.
    db.prepare("DELETE FROM pending_messages").run();
    settleReviewEffects(db);
    settleOpenCards(db);

    reapInFlightScheduleRuns(db);
  })();
}

/**
 * Review effects the dead process left in flight (lib/reviews/). Feedback whose
 * dispatch intent was recorded without proof of acceptance may or may not have
 * reached the agent, and a merge that was running may or may not have landed:
 * both become `indeterminate`, which only a person's explicit retry resolves
 * (a merge retry reads the actual git or PR state first, never resends blind).
 * Feedback that was still `queued` never recorded intent, so it is left for the
 * reconciler to deliver once. The parked-queue wipe above is why: the row that
 * held it is gone, the action row is not.
 */
export function settleReviewEffects(db: Database.Database, now: number = Date.now()): void {
  db.prepare("UPDATE tasks SET active_review_action_id = NULL WHERE active_review_action_id IS NOT NULL").run();
  db.prepare(
    `UPDATE review_actions
        SET state = 'indeterminate', error_code = 'restart_during_dispatch',
            operation_json = json_set(operation_json, '$.delivery', 'indeterminate'), updated_at = ?
      WHERE action IN ('request_changes','retry_feedback') AND state = 'pending'
        AND json_extract(operation_json, '$.delivery') = 'dispatching'`,
  ).run(now);
  db.prepare("UPDATE review_actions SET state = 'indeterminate', error_code = 'restart_during_merge', updated_at = ? WHERE action = 'merge' AND state = 'pending'").run(now);
}

/**
 * Finalizes every persisted active model turn as `interrupted` and clears the
 * active group. Same-turn idempotence holds: only rows with an active turn
 * are touched, and an already-finalized turn has none.
 */
export function finalizeActiveTurnsAsInterrupted(db: Database.Database, now: number = Date.now()): number {
  return db
    .prepare(
      `UPDATE tasks SET
         latest_turn_id = active_turn_id,
         latest_turn_session_id = active_turn_session_id,
         latest_turn_generation = active_turn_generation,
         latest_turn_started_at = active_turn_started_at,
         latest_turn_ended_at = MAX(?, COALESCE(active_turn_started_at, 0)),
         latest_turn_outcome = 'interrupted',
         latest_turn_terminal_message_id = NULL,
         latest_turn_schedule_run_id = NULL,
         latest_turn_failure_code = NULL,
         latest_turn_failure_resolved_at = NULL,
         active_turn_id = NULL, active_turn_session_id = NULL,
         active_turn_started_at = NULL, active_turn_generation = NULL
       WHERE active_turn_id IS NOT NULL`
    )
    .run(now).changes;
}

/**
 * Settles every interactive card the previous process left parked on the
 * user: a permission card with no `outcome`, and a question card with
 * neither `answers` nor `dismissed`. The turn that opened them died with that
 * process, and the in-memory registry that would answer them (lib/asks.ts)
 * is gone, so left alone they render live buttons that resolve nothing.
 *
 * The question card is marked DISMISSED rather than given answers, since a
 * transcript must never claim the user said something they did not; that is
 * the same distinction `PermissionOutcome.auto` draws on the permission card.
 *
 * `json_valid` guards the handful of tool rows that predate JSON content,
 * since `json_extract` would raise on those. `dismissed IS NULL` also
 * backfills rows written before that field existed.
 *
 * Exported so tests can drive it directly; recoverFromCrash is the only
 * production caller.
 */
export function settleOpenCards(db: Database.Database): { permissions: number; asks: number } {
  const permissions = db
    .prepare(
      `UPDATE messages
          SET content = json_set(content, '$.permission.outcome',
                json('{"decision":"deny","auto":true,"reason":"interrupted","note":"The app restarted before this was answered."}'))
        WHERE role = 'tool'
          AND content LIKE '%"permission"%'
          AND json_valid(content)
          AND json_extract(content, '$.permission.request.id') IS NOT NULL
          AND json_extract(content, '$.permission.outcome') IS NULL`
    )
    .run().changes;
  const asks = db
    .prepare(
      `UPDATE messages
          SET content = json_set(content, '$.ask.dismissed',
                json('{"reason":"restarted","note":"Not answered: the app restarted before an answer arrived."}'))
        WHERE role = 'tool'
          AND content LIKE '%"ask"%'
          AND json_valid(content)
          AND json_extract(content, '$.ask.id') IS NOT NULL
          AND json_extract(content, '$.ask.answers') IS NULL
          AND json_extract(content, '$.ask.dismissed') IS NULL`
    )
    .run().changes;
  return { permissions, asks };
}

/**
 * Settles any schedule run left mid-flight by the previous process.
 *
 * A `claimed`/`running` row is what isScheduleBusy() reads for overlap
 * detection, so a row orphaned in the launch window (a crash between
 * claimRun and startRun) makes the schedule look permanently busy: every
 * later occurrence records `skipped_overlap`, and the card's Stop control,
 * gated on the blocking run having a task_id, never applies. Without this,
 * the schedule stays wedged until retention prunes the row.
 *
 * Runs here rather than in startScheduler(), which is skipped entirely when
 * CALANDRIA_SCHEDULER is off and would otherwise leave the wedge uncleared
 * while the API still serves it.
 *
 * Exported so tests/scheduleStore.test.ts can drive it directly;
 * recoverFromCrash is the only production caller.
 */
export function reapInFlightScheduleRuns(db: Database.Database): number {
  const info = db
    .prepare(
      `UPDATE schedule_runs
          SET status = 'interrupted',
              detail = CASE WHEN detail = '' THEN 'the app restarted while this run was in flight' ELSE detail END,
              finished_at = ?
        WHERE status IN ('claimed', 'running') AND finished_at = 0`
    )
    .run(Date.now());
  return info.changes;
}

// The first-run wizard shows when `onboarding_complete` is unset. A brand-new DB
// leaves it unset (just the single seed project) so the wizard runs; an
// existing in-use instance, one with real history, is marked complete so an
// upgrade never drops a returning user back into onboarding.
function ensureOnboardingFlag(db: Database.Database) {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'onboarding_complete'").get();
  if (row) return;
  const n = (q: string) => (db.prepare(q).get() as { n: number }).n;
  // "In use" ignores the built-in Welcome project (seeded = 1): a fresh
  // instance has only that, and must still see the wizard. Any real project,
  // or any run history, means this is an upgrade of a live instance, so
  // onboarding is skipped.
  const inUse =
    n("SELECT COUNT(*) AS n FROM sessions") > 0 ||
    n("SELECT COUNT(*) AS n FROM task_usage") > 0 ||
    n("SELECT COUNT(*) AS n FROM projects WHERE seeded = 0") > 0;
  if (inUse) db.prepare("INSERT INTO settings (key, value) VALUES ('onboarding_complete', '1')").run();
}

/**
 * Refuses a database stamped by a build that knew more about the schema than
 * this one does. See lib/schema-version.mjs for why this is a refusal rather
 * than a warning; the message is shared with the boot-time gate in server.js
 * so an operator reads the same words wherever the refusal surfaces.
 *
 * Older-or-equal proceeds untouched: that covers every ordinary upgrade, and
 * the additive migrations below are what make it safe.
 */
export function assertSchemaVersionSupported(db: Database.Database) {
  const found = db.pragma("user_version", { simple: true }) as number;
  if (schemaTooNew(found)) throw new Error(schemaTooNewMessage(found, DB_PATH));
}

// Add columns introduced after a DB was first created (older database files).
export function migrate(db: Database.Database, options: { seedProviders?: boolean } = {}) {
  const cols = (db.prepare("PRAGMA table_info(projects)").all() as { name: string }[]).map((c) => c.name);
  const add = (name: string, def: string) => {
    if (!cols.includes(name)) db.exec(`ALTER TABLE projects ADD COLUMN ${name} ${def}`);
  };
  add("sub", "TEXT NOT NULL DEFAULT ''");
  add("color", "TEXT NOT NULL DEFAULT '#C2603C'");
  add("context", "TEXT NOT NULL DEFAULT ''");
  add("branch", "TEXT NOT NULL DEFAULT 'main'");
  // How work lands on that branch (lib/types.ts LandingMode). 'merge' is
  // correct for every pre-existing project, since it matches what they were
  // already doing; the ruleset probe (lib/github.ts detectLandingMode) only
  // preselects a different answer in the settings form for a human to save.
  add("landing_mode", "TEXT NOT NULL DEFAULT 'merge'");
  // Reclaim the checkout automatically once work lands (lib/reclaim.ts). 0 for
  // every pre-existing project: an unattended reclaim deletes a local branch,
  // and no upgrade may start doing that on the strength of a default.
  add("auto_reclaim", "INTEGER NOT NULL DEFAULT 0");
  // 1 = fetch the base branch on the scheduler's ticker and fast-forward it when that is safe (lib/backgroundFetch.ts)
  add("background_fetch", "INTEGER NOT NULL DEFAULT 0");
  // 'project' for every ordinary row. 'coordinator' marks the one hidden system
  // project that holds the cross-project coordinator chat (lib/coordinator.ts).
  add("kind", "TEXT NOT NULL DEFAULT 'project'");
  // 1 = the coordinator may read this project's repo and start work in it.
  add("coordinator_access", "INTEGER NOT NULL DEFAULT 1");
  add("recap", "TEXT NOT NULL DEFAULT ''");
  add("recap_at", "INTEGER NOT NULL DEFAULT 0");
  add("recap_covers_at", "INTEGER NOT NULL DEFAULT 0");
  // The provider every task in this project runs against unless the task names
  // its own (lib/providers/). NULL = the environment's own bundled row. SET
  // NULL rather than cascade: removing a provider must not delete the project,
  // it must drop the project back to its environment's login.
  add("default_provider_id", "TEXT REFERENCES model_providers(id) ON DELETE SET NULL");
  add("deprecated", "INTEGER NOT NULL DEFAULT 0");
  add("seeded", "INTEGER NOT NULL DEFAULT 0");
  // Per-project managed-services config + the project's deterministic port.
  add("dev_command", "TEXT NOT NULL DEFAULT ''");
  add("setup_command", "TEXT NOT NULL DEFAULT ''");
  add("test_command", "TEXT NOT NULL DEFAULT ''");
  add("port", "INTEGER NOT NULL DEFAULT 0");
  // Backfill a stable port for every project still on 0, in creation order, so an
  // existing instance picks up deterministic ports without a clash. New projects
  // are assigned their port at creation (see store.ts createProject).
  const unported = db.prepare("SELECT id FROM projects WHERE port = 0 ORDER BY created_at ASC, id ASC").all() as { id: string }[];
  if (unported.length) {
    const maxRow = db.prepare("SELECT COALESCE(MAX(port), 0) AS n FROM projects").get() as { n: number };
    let next = Math.max(maxRow.n, SERVICE_PORT_BASE - 1) + 1;
    const setPort = db.prepare("UPDATE projects SET port = ? WHERE id = ?");
    db.transaction(() => { for (const p of unported) setPort.run(next++, p.id); })();
  }
  // Detached "Refresh with AI" job state: drafting runs in the background
  // rather than inside the HTTP request. See lib/contextRefresh.ts.
  add("refresh_status", "TEXT NOT NULL DEFAULT 'idle'");  // idle | running | done | error
  add("refresh_draft", "TEXT NOT NULL DEFAULT ''");       // drafted context awaiting review
  add("refresh_error", "TEXT NOT NULL DEFAULT ''");
  add("refresh_started_at", "INTEGER NOT NULL DEFAULT 0");
  // Agent-driver seam (lib/agents/): which driver new tasks default to. Every
  // pre-seam project ran Claude, so the column default backfills correctly.
  add("default_agent", "TEXT NOT NULL DEFAULT 'claude'");
  // Whether new sessions get the saved project context. Default 1 preserves the
  // always-included behavior for existing projects.
  add("send_context", "INTEGER NOT NULL DEFAULT 1");
  // Per-task LiteLLM virtual keys (docs/AGENTS.md, LiteLLM section): what
  // /key/generate is told to cap a minted key at. NULL = no max_budget sent
  // (LiteLLM leaves the key unlimited); '' duration = no `duration` sent
  // either, so the key never auto-expires on LiteLLM's own clock. Calandria
  // deletes it itself on terminal status or prune.
  add("gateway_max_budget", "REAL");
  add("gateway_key_duration", "TEXT NOT NULL DEFAULT ''");
  // Hosted MCP servers this project mounts on every task's turns
  // (docs/AGENTS.md, LiteLLM section): a JSON array of gateway aliases. '[]'
  // for every pre-existing project, since nothing was mounted before this
  // column existed.
  add("gateway_mcp", "TEXT NOT NULL DEFAULT '[]'");
  // Manual sidebar ordering. Backfill in creation order so existing projects
  // keep the order they had when this column was the implicit sort.
  if (!cols.includes("position")) {
    db.exec("ALTER TABLE projects ADD COLUMN position INTEGER NOT NULL DEFAULT 0");
    db.exec(`
      UPDATE projects SET position = (
        SELECT COUNT(*) FROM projects p2
        WHERE p2.created_at < projects.created_at
           OR (p2.created_at = projects.created_at AND p2.id < projects.id)
      )
    `);
  }
  // Fold legacy building+conventions into the unified context field where
  // empty. One-shot: gated on a persisted settings marker so it runs at most
  // once. Without the guard this would re-run on every boot, and because
  // updateProject never clears building/conventions, a user who intentionally
  // emptied a project's context would have it refilled from stale legacy text
  // on each restart.
  if (cols.includes("building") && !db.prepare("SELECT 1 FROM settings WHERE key = 'migrated_building_fold'").get()) {
    db.prepare(
      `UPDATE projects SET context = TRIM(building || CASE WHEN conventions != '' THEN char(10) || conventions ELSE '' END)
       WHERE context = '' AND (building != '' OR conventions != '')`
    ).run();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('migrated_building_fold', '1')").run();
  }

  // Per-task git worktree isolation columns (added after first release).
  const taskCols = (db.prepare("PRAGMA table_info(tasks)").all() as { name: string }[]).map((c) => c.name);
  if (!taskCols.includes("worktree_path")) db.exec("ALTER TABLE tasks ADD COLUMN worktree_path TEXT NOT NULL DEFAULT ''");
  if (!taskCols.includes("work_branch")) db.exec("ALTER TABLE tasks ADD COLUMN work_branch TEXT NOT NULL DEFAULT ''");
  if (!taskCols.includes("base_sha")) db.exec("ALTER TABLE tasks ADD COLUMN base_sha TEXT NOT NULL DEFAULT ''");
  // Per-task base branch (see the CREATE TABLE note). '' on every pre-existing
  // row reads as "inherit from the project", so an existing database keeps
  // behaving exactly as it did: there is no data to move and no index to add,
  // since nothing queries by base branch.
  if (!taskCols.includes("base_branch")) db.exec("ALTER TABLE tasks ADD COLUMN base_branch TEXT NOT NULL DEFAULT ''");
  if (!taskCols.includes("merged_at")) db.exec("ALTER TABLE tasks ADD COLUMN merged_at INTEGER NOT NULL DEFAULT 0");
  if (!taskCols.includes("awaiting_input")) db.exec("ALTER TABLE tasks ADD COLUMN awaiting_input INTEGER NOT NULL DEFAULT 0");
  // Background-linger state (see BACKGROUND_LINGER_MS in lib/config.ts).
  if (!taskCols.includes("background_pending")) db.exec("ALTER TABLE tasks ADD COLUMN background_pending INTEGER NOT NULL DEFAULT 0");
  if (!taskCols.includes("background_note")) db.exec("ALTER TABLE tasks ADD COLUMN background_note TEXT NOT NULL DEFAULT ''");
  // Per-task model selection (NULL = inherit Claude's default) and the model the
  // SDK actually resolved for the last turn (shown as a badge in the chat).
  if (!taskCols.includes("model")) db.exec("ALTER TABLE tasks ADD COLUMN model TEXT");
  if (!taskCols.includes("resolved_model")) db.exec("ALTER TABLE tasks ADD COLUMN resolved_model TEXT");
  // Per-task run controls (added after model selection): thinking preset + permission mode.
  if (!taskCols.includes("reasoning")) db.exec("ALTER TABLE tasks ADD COLUMN reasoning TEXT");
  if (!taskCols.includes("permission_mode")) db.exec("ALTER TABLE tasks ADD COLUMN permission_mode TEXT");
  // Per-task Codex filesystem sandbox. NULL keeps the current driver behavior
  // until a Codex default is configured in settings.
  if (!taskCols.includes("sandbox_mode")) db.exec("ALTER TABLE tasks ADD COLUMN sandbox_mode TEXT");
  // Agent-driver seam: which driver runs this task's sessions. Every pre-seam
  // task ran Claude, so the column default backfills existing rows correctly.
  if (!taskCols.includes("agent")) db.exec("ALTER TABLE tasks ADD COLUMN agent TEXT NOT NULL DEFAULT 'claude'");
  // GitHub PR opened from this task's branch via "Create PR" ("" = none yet).
  if (!taskCols.includes("pr_url")) db.exec("ALTER TABLE tasks ADD COLUMN pr_url TEXT NOT NULL DEFAULT ''");
  // Live PR state (see the CREATE TABLE note). The defaults are the honest
  // reading for every pre-existing row: we have never asked GitHub about them.
  if (!taskCols.includes("pr_number")) db.exec("ALTER TABLE tasks ADD COLUMN pr_number INTEGER NOT NULL DEFAULT 0");
  if (!taskCols.includes("pr_state")) db.exec("ALTER TABLE tasks ADD COLUMN pr_state TEXT NOT NULL DEFAULT ''");
  if (!taskCols.includes("pr_checks")) db.exec("ALTER TABLE tasks ADD COLUMN pr_checks TEXT NOT NULL DEFAULT ''");
  if (!taskCols.includes("pr_review")) db.exec("ALTER TABLE tasks ADD COLUMN pr_review TEXT NOT NULL DEFAULT ''");
  if (!taskCols.includes("pr_merged_at")) db.exec("ALTER TABLE tasks ADD COLUMN pr_merged_at INTEGER NOT NULL DEFAULT 0");
  if (!taskCols.includes("pr_synced_at")) db.exec("ALTER TABLE tasks ADD COLUMN pr_synced_at INTEGER NOT NULL DEFAULT 0");
  if (!taskCols.includes("pr_draft")) db.exec("ALTER TABLE tasks ADD COLUMN pr_draft INTEGER NOT NULL DEFAULT 0");
  if (!taskCols.includes("pr_merge_state")) db.exec("ALTER TABLE tasks ADD COLUMN pr_merge_state TEXT NOT NULL DEFAULT ''");
  // Which checks are red (see the CREATE TABLE note). '' on every existing row
  // is honest for the same reason the others' defaults are: the rollup we
  // stored a verdict from was never kept, so the next refresh fills it in.
  if (!taskCols.includes("pr_failing")) db.exec("ALTER TABLE tasks ADD COLUMN pr_failing TEXT NOT NULL DEFAULT ''");
  // pr_number is derivable from the URL already stored, so backfill it here
  // instead of leaving old rows at 0 until someone re-clicks Create PR. Runs
  // over the handful of rows that have a URL and no number, so it is a no-op
  // on every boot after the first. The other columns cannot be backfilled,
  // since only GitHub knows them, and the refresh triggers fill them on
  // first sight.
  db.exec(
    `UPDATE tasks SET pr_number = CAST(substr(pr_url, instr(pr_url, '/pull/') + 6) AS INTEGER)
     WHERE pr_url LIKE '%/pull/%' AND pr_number = 0`
  );
  // Per-task "send saved project context" flag (default 1 = the old always-on
  // behavior; seeded from the project's send_context for tasks created later).
  if (!taskCols.includes("send_context")) db.exec("ALTER TABLE tasks ADD COLUMN send_context INTEGER NOT NULL DEFAULT 1");
  // Per-task auto-start opt-in: launch the first turn when the last blocker is
  // marked done (default off preserves the old never-auto-start behavior).
  if (!taskCols.includes("auto_start")) db.exec("ALTER TABLE tasks ADD COLUMN auto_start INTEGER NOT NULL DEFAULT 0");
  // Why an agent withdrew a tray suggestion (lib/agentTools withdrawSuggestionForAgent).
  // Empty on every pre-existing row, which is correct: nothing was ever withdrawn before.
  if (!taskCols.includes("withdrawn_reason")) db.exec("ALTER TABLE tasks ADD COLUMN withdrawn_reason TEXT NOT NULL DEFAULT ''");
  // The Changes pane's external diff target (set_diff_target). Empty means the
  // task's own worktree, which is what every pre-existing row diffed.
  if (!taskCols.includes("diff_target_path")) db.exec("ALTER TABLE tasks ADD COLUMN diff_target_path TEXT NOT NULL DEFAULT ''");
  if (!taskCols.includes("diff_target_base")) db.exec("ALTER TABLE tasks ADD COLUMN diff_target_base TEXT NOT NULL DEFAULT ''");
  // Agent-edit chip (see the CREATE TABLE note + task_agent_edits). 0 is the
  // honest value for every pre-existing row: nothing was recorded before this
  // column existed, so there's nothing outstanding to flag.
  if (!taskCols.includes("agent_edited_at")) db.exec("ALTER TABLE tasks ADD COLUMN agent_edited_at INTEGER NOT NULL DEFAULT 0");
  // Per-row "Keep changes" stamp (see TaskAgentEdit.acknowledged_at). 0 on
  // every pre-existing row: an edit acked before the column existed reads as
  // outstanding again, which costs one extra ack and loses nothing.
  const editCols = (db.prepare("PRAGMA table_info(task_agent_edits)").all() as { name: string }[]).map((c) => c.name);
  if (!editCols.includes("acknowledged_at")) db.exec("ALTER TABLE task_agent_edits ADD COLUMN acknowledged_at INTEGER NOT NULL DEFAULT 0");
  // Context-window occupancy column (see the schema comment). No backfill:
  // NULL is the honest value for every pre-existing row, and is exactly what
  // routes the gauge to the usage-derived estimate it showed before.
  if (!taskCols.includes("context_measured")) db.exec("ALTER TABLE tasks ADD COLUMN context_measured INTEGER");
  // Which schedule minted this task (lib/scheduler.ts). SET NULL rather
  // than cascade, since deleting a schedule must not delete the work it
  // produced.
  if (!taskCols.includes("schedule_id")) db.exec("ALTER TABLE tasks ADD COLUMN schedule_id TEXT REFERENCES schedules(id) ON DELETE SET NULL");
  // When a snoozed task comes back (see the CREATE TABLE note). 0 on every
  // pre-existing row is correct, since nothing was ever snoozed before, and
  // because the state is derived from the value rather than stored beside it,
  // there is no companion column to backfill.
  if (!taskCols.includes("snoozed_until")) db.exec("ALTER TABLE tasks ADD COLUMN snoozed_until INTEGER NOT NULL DEFAULT 0");
  // Unacknowledged clean unattended run (see the CREATE TABLE note). 0 on
  // every pre-existing row: backfilling scheduled tasks already stranded in
  // "In progress" would resurface months of finished runs as an unread pile,
  // and this state is about the run that just happened.
  if (!taskCols.includes("unread_run_at")) db.exec("ALTER TABLE tasks ADD COLUMN unread_run_at INTEGER NOT NULL DEFAULT 0");
  if (!taskCols.includes("base_rewritten_at")) db.exec("ALTER TABLE tasks ADD COLUMN base_rewritten_at INTEGER NOT NULL DEFAULT 0");
  // Queued-to-start deadline (see the CREATE TABLE note). 0 on every existing
  // row is right for the same reason as snoozed_until: nothing was queued.
  if (!taskCols.includes("start_at")) db.exec("ALTER TABLE tasks ADD COLUMN start_at INTEGER NOT NULL DEFAULT 0");
  // Model-turn identity and latest-result metadata (lib/workCenter/execution.ts).
  // All nullable with no default: an old row has no recorded turn, and reads
  // back as unknown instead of a guessed outcome. The active_* group is the
  // model turn in progress and is cleared when it is finalized, so a crash
  // finds exactly the turns that never finished. The latest_* group is the
  // newest finalized turn. completed_at is the moment of an actual transition
  // into done; it is never backfilled from updated_at.
  const turnCols: Array<[string, string]> = [
    ["active_turn_id", "TEXT"],
    ["active_turn_session_id", "TEXT"],
    ["active_turn_started_at", "INTEGER"],
    ["active_turn_generation", "INTEGER"],
    ["latest_turn_id", "TEXT"],
    ["latest_turn_session_id", "TEXT"],
    ["latest_turn_generation", "INTEGER"],
    ["latest_turn_started_at", "INTEGER"],
    ["latest_turn_ended_at", "INTEGER"],
    ["latest_turn_outcome", "TEXT CHECK (latest_turn_outcome IS NULL OR latest_turn_outcome IN ('ok','failed','stopped','interrupted','unknown'))"],
    ["latest_turn_terminal_message_id", "TEXT"],
    ["latest_turn_schedule_run_id", "TEXT"],
    ["latest_turn_failure_code", "TEXT CHECK (latest_turn_failure_code IS NULL OR latest_turn_failure_code IN ('context_limit','auth','approval','execution'))"],
    ["latest_turn_failure_resolved_at", "INTEGER"],
    ["completed_at", "INTEGER"],
  ];
  for (const [col, def] of turnCols) {
    if (!taskCols.includes(col)) db.exec(`ALTER TABLE tasks ADD COLUMN ${col} ${def}`);
  }
  // Work Center source identity (lib/workCenter/). All nullable: an old row
  // reads back as "no episode recorded", never a guessed one.
  //  - failure_ack_turn_id: the failed turn a person acknowledged.
  //  - base_rewrite_*: the episode stamped beside base_rewritten_at.
  //  - pr_*: the head and structured check evidence behind a CI episode.
  //    pr_synced_at stays the last SUCCESSFUL coherent observation;
  //    pr_refresh_attempted_at / pr_refresh_error record a failed refresh.
  //  - ci_recovery_*: the CI episode an authorized Fix CI run owns.
  const wcCols: Array<[string, string]> = [
    ["failure_ack_turn_id", "TEXT"],
    ["base_rewrite_episode_id", "TEXT"],
    ["base_rewrite_message_id", "TEXT"],
    ["base_rewrite_base_sha", "TEXT"],
    ["pr_head_sha", "TEXT"],
    ["pr_repository_id", "TEXT"],
    ["pr_ci_episode_id", "TEXT"],
    ["pr_ci_episode_fingerprint", "TEXT"],
    ["pr_ci_snapshot_json", "TEXT"],
    ["pr_ci_episode_started_at", "INTEGER"],
    ["pr_refresh_attempted_at", "INTEGER"],
    ["pr_refresh_error", "TEXT"],
    ["ci_recovery_episode_id", "TEXT"],
    ["ci_recovery_turn_id", "TEXT"],
    // Server-owned counter a review submission captures as its content_epoch;
    // bumped by every operation that can change the reviewed source
    // (lib/reviews/store.ts bumpReviewContentEpoch).
    ["review_content_epoch", "INTEGER NOT NULL DEFAULT 0"],
  ];
  for (const [col, def] of wcCols) {
    if (!taskCols.includes(col)) db.exec(`ALTER TABLE tasks ADD COLUMN ${col} ${def}`);
  }
  // Review decision ownership (lib/reviews/actions.ts, feedback.ts). The
  // action id a transcript row or parked follow-up carries is what correlates a
  // human's request-changes feedback with the exact message that delivered it;
  // the partial unique indexes make a second insertion for one action
  // impossible. tasks.active_review_action_id names the one feedback dispatch
  // that currently owns the task's input.
  if (!taskCols.includes("active_review_action_id")) db.exec("ALTER TABLE tasks ADD COLUMN active_review_action_id TEXT");
  for (const table of ["messages", "pending_messages"]) {
    const cols = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
    if (!cols.includes("review_action_id")) db.exec(`ALTER TABLE ${table} ADD COLUMN review_action_id TEXT`);
    db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_${table}_review_action ON ${table}(review_action_id) WHERE review_action_id IS NOT NULL`);
  }
  // The task's own LiteLLM virtual key (docs/AGENTS.md, LiteLLM section),
  // minted on its first gateway turn when CALANDRIA_LITELLM_ADMIN_KEY is set;
  // '' means "use the instance key". Never surfaced by getTask()/listTasks():
  // lib/store.ts strips it before returning, and only the narrow accessors in
  // this file (used by lib/runner.ts and lib/gatewayKeys.ts) read the real
  // value. Never add this to a SELECT column list a route spreads into JSON.
  if (!taskCols.includes("gateway_key")) db.exec("ALTER TABLE tasks ADD COLUMN gateway_key TEXT NOT NULL DEFAULT ''");
  // The key's cumulative spend as of the last GET /key/info reconciliation
  // (lib/gatewayKeys.ts): the baseline the next reconciliation diffs against
  // to record only the delta. Reset to 0 whenever a key is (re)minted.
  if (!taskCols.includes("gateway_key_spend")) db.exec("ALTER TABLE tasks ADD COLUMN gateway_key_spend REAL NOT NULL DEFAULT 0");
  // The provider this task's turns run against (lib/providers/). NULL = the
  // project's default_provider_id, else the environment's own bundled row.
  // SET NULL keeps the task and drops it back to that chain.
  if (!taskCols.includes("provider_id")) {
    db.exec("ALTER TABLE tasks ADD COLUMN provider_id TEXT REFERENCES model_providers(id) ON DELETE SET NULL");
  }
  // Per-task override of the project's hosted-MCP selection (docs/AGENTS.md,
  // LiteLLM section). NULL (the column's default with no DEFAULT clause) =
  // inherit the project's gateway_mcp; a JSON array, including '[]', replaces
  // it outright. See lib/gatewayMcp.ts.
  if (!taskCols.includes("gateway_mcp")) db.exec("ALTER TABLE tasks ADD COLUMN gateway_mcp TEXT");
  // Which runbook dispatched this task (lib/dispatch.ts). Same SET NULL for
  // the same reason, and it is also what "last run" is read from, since
  // runbooks keep no ledger of their own.
  if (!taskCols.includes("runbook_id")) {
    db.exec("ALTER TABLE tasks ADD COLUMN runbook_id TEXT REFERENCES runbooks(id) ON DELETE SET NULL");
  }
  // Created here rather than in the schema block above, since on an older DB
  // that block runs before this ALTER, so indexing the column there fails
  // with "no such column: runbook_id".
  db.exec("CREATE INDEX IF NOT EXISTS idx_tasks_runbook ON tasks(runbook_id)");
  // Groups became tags: the container a task could be in one of is now a
  // label it can carry several of (docs/FEATURES.md). The schema block above
  // has already created the empty `tags` and `task_tags` tables, so this
  // copies rows across and drops the old table instead of renaming it: every
  // group becomes a tag with its id intact (so origin_task_id, and any id a
  // user bookmarked, still resolves), and every `tasks.group_id` becomes one
  // row in task_tags. The old column is dropped with the old table, since
  // leaving it behind would give two answers to "which tags does this task
  // carry", with the stale one kept updating on nothing.
  const tables = new Set(
    (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name)
  );
  if (tables.has("task_groups")) {
    db.exec(
      `INSERT OR IGNORE INTO tags (id, project_id, name, description, color, origin_task_id, position, created_at, updated_at)
       SELECT id, project_id, name, description, color, origin_task_id, position, created_at, updated_at FROM task_groups`
    );
    if (taskCols.includes("group_id")) {
      // EXISTS rather than a join for the FK's sake: a group_id pointing at a
      // row that never made it across would be refused by task_tags' own FK.
      db.prepare(
        `INSERT OR IGNORE INTO task_tags (task_id, tag_id, position, created_at)
         SELECT t.id, t.group_id, 0, ? FROM tasks t
         WHERE t.group_id IS NOT NULL AND EXISTS (SELECT 1 FROM tags g WHERE g.id = t.group_id)`
      ).run(Date.now());
      // SQLite refuses to drop an indexed column, so the index goes first.
      db.exec("DROP INDEX IF EXISTS idx_tasks_group");
      db.exec("ALTER TABLE tasks DROP COLUMN group_id");
    }
    db.exec("DROP INDEX IF EXISTS idx_task_groups_project");
    db.exec("DROP TABLE task_groups");
  }
  // The recorded agent edits that named the old field. `update_task`'s
  // revert path switches on `field`, so a row left saying "group" would
  // render a field that no longer exists and revert to nothing. The scalar
  // becomes the one-element list `tags` now carries.
  const legacyEdits = db
    .prepare("SELECT id, changes FROM task_agent_edits WHERE changes LIKE '%\"field\":\"group\"%'")
    .all() as { id: string; changes: string }[];
  if (legacyEdits.length) {
    const upd = db.prepare("UPDATE task_agent_edits SET changes = ? WHERE id = ?");
    for (const row of legacyEdits) {
      try {
        const changes = JSON.parse(row.changes) as { field: string; before_value?: unknown; after_value?: unknown }[];
        for (const c of changes) {
          if (c.field !== "group") continue;
          c.field = "tags";
          c.before_value = typeof c.before_value === "string" && c.before_value ? [c.before_value] : [];
          c.after_value = typeof c.after_value === "string" && c.after_value ? [c.after_value] : [];
        }
        upd.run(JSON.stringify(changes), row.id);
      } catch {
        // Unparseable history is history: the chip renders what it can and the
        // revert refuses, which is what it already did for a malformed row.
      }
    }
  }
  // An optional link from a schedule to the runbook it fires, so "the morning
  // sweep" is one recipe edited in one place. SET NULL is the FK's answer;
  // deleteRunbook() gets there first and copies the recipe back into the
  // schedule (lib/runbooks/store.ts), because a schedule left with no prompt
  // fires nothing every morning and says nothing about why.
  const schedCols = (db.prepare("PRAGMA table_info(schedules)").all() as { name: string }[]).map((c) => c.name);
  if (!schedCols.includes("runbook_id")) {
    db.exec("ALTER TABLE schedules ADD COLUMN runbook_id TEXT REFERENCES runbooks(id) ON DELETE SET NULL");
  }
  // One-time schedules (lib/schedule/time.ts). '' on every pre-existing row is
  // exactly right: they are all weekly, and '' is already what the recurring
  // path means by "no date pinned".
  if (!schedCols.includes("once_date")) db.exec("ALTER TABLE schedules ADD COLUMN once_date TEXT NOT NULL DEFAULT ''");
  // Which provider and model a firing carries into the task it mints
  // (lib/providers/, lib/dispatch.ts). Both NULL on every pre-existing row,
  // which is the "inherit the project's default" the schedules have always had.
  if (!schedCols.includes("provider_id")) {
    db.exec("ALTER TABLE schedules ADD COLUMN provider_id TEXT REFERENCES model_providers(id) ON DELETE SET NULL");
  }
  if (!schedCols.includes("model")) db.exec("ALTER TABLE schedules ADD COLUMN model TEXT");
  // The same pair on a runbook, for the same reason: pressing Run mints a task
  // and has to know what to run it on.
  const runbookCols = (db.prepare("PRAGMA table_info(runbooks)").all() as { name: string }[]).map((c) => c.name);
  if (!runbookCols.includes("provider_id")) {
    db.exec("ALTER TABLE runbooks ADD COLUMN provider_id TEXT REFERENCES model_providers(id) ON DELETE SET NULL");
  }
  if (!runbookCols.includes("model")) db.exec("ALTER TABLE runbooks ADD COLUMN model TEXT");
  if (!runbookCols.includes("recipe_revision")) db.exec("ALTER TABLE runbooks ADD COLUMN recipe_revision INTEGER NOT NULL DEFAULT 0");
  if (!runbookCols.includes("agent_edit_revision")) db.exec("ALTER TABLE runbooks ADD COLUMN agent_edit_revision INTEGER NOT NULL DEFAULT 0");
  if (!runbookCols.includes("reviewed_agent_edit_revision")) db.exec("ALTER TABLE runbooks ADD COLUMN reviewed_agent_edit_revision INTEGER NOT NULL DEFAULT 0");
  if (!runbookCols.includes("agent_edited_at")) db.exec("ALTER TABLE runbooks ADD COLUMN agent_edited_at INTEGER NOT NULL DEFAULT 0");
  // A tag's default base branch: where a whole plan's tasks are cut from,
  // set once instead of N times (docs/FEATURES.md). Same '' = inherit
  // convention as tasks.base_branch, so every existing row keeps behaving as
  // it does today. Read after the task_groups-to-tags migration above, so a
  // database arriving on the old table gets the column too. A task carrying
  // several tags takes the base from the first one that sets it, in
  // task_tags.position order. See lib/baseBranch.ts.
  const tagCols = (db.prepare("PRAGMA table_info(tags)").all() as { name: string }[]).map((c) => c.name);
  if (!tagCols.includes("base_branch")) db.exec("ALTER TABLE tags ADD COLUMN base_branch TEXT NOT NULL DEFAULT ''");
  // "Refresh tag with AI" job state. Defaults spell "no job has ever run here",
  // which is what every existing row means, so an upgrade shows an idle button
  // rather than a stuck bar.
  if (!tagCols.includes("refresh_status")) {
    db.exec("ALTER TABLE tags ADD COLUMN refresh_status TEXT NOT NULL DEFAULT 'idle'");
    db.exec("ALTER TABLE tags ADD COLUMN refresh_stage TEXT NOT NULL DEFAULT ''");
    db.exec("ALTER TABLE tags ADD COLUMN refresh_summary TEXT NOT NULL DEFAULT ''");
    db.exec("ALTER TABLE tags ADD COLUMN refresh_error TEXT NOT NULL DEFAULT ''");
    db.exec("ALTER TABLE tags ADD COLUMN refresh_started_at INTEGER NOT NULL DEFAULT 0");
  }
  // Manual task ordering (list groups and board columns both render in
  // position order). Backfill matches the sort that was implicit before the
  // column existed, priority then created_at per project, so an upgrade does
  // not visibly reshuffle anyone's list.
  if (!taskCols.includes("position")) {
    db.exec("ALTER TABLE tasks ADD COLUMN position INTEGER NOT NULL DEFAULT 0");
    db.exec(`
      UPDATE tasks SET position = (
        SELECT COUNT(*) FROM tasks t2
        WHERE t2.project_id = tasks.project_id
          AND (
            (CASE t2.priority WHEN 'hi' THEN 0 WHEN 'med' THEN 1 ELSE 2 END)
              < (CASE tasks.priority WHEN 'hi' THEN 0 WHEN 'med' THEN 1 ELSE 2 END)
            OR ((CASE t2.priority WHEN 'hi' THEN 0 WHEN 'med' THEN 1 ELSE 2 END)
                  = (CASE tasks.priority WHEN 'hi' THEN 0 WHEN 'med' THEN 1 ELSE 2 END)
                AND (t2.created_at < tasks.created_at
                     OR (t2.created_at = tasks.created_at AND t2.id < tasks.id)))
          )
      )
    `);
  }

  // Orphan-reaping pid tracking for managed services (added after the services
  // table shipped; see lib/services.ts restoreServices).
  const svcCols = (db.prepare("PRAGMA table_info(services)").all() as { name: string }[]).map((c) => c.name);
  if (!svcCols.includes("pid")) db.exec("ALTER TABLE services ADD COLUMN pid INTEGER NOT NULL DEFAULT 0");

  // Side-qualified, diff-versioned comment anchors (added after task_comments
  // shipped). Existing rows get side='new' (the old single-namespace behavior
  // treated every anchor as one bucket, which is closest to 'new') and a NULL
  // anchor_sha, which TaskChanges renders as outdated rather than guessing.
  const commentCols = (db.prepare("PRAGMA table_info(task_comments)").all() as { name: string }[]).map((c) => c.name);
  if (!commentCols.includes("side")) db.exec("ALTER TABLE task_comments ADD COLUMN side TEXT NOT NULL DEFAULT 'new'");
  if (!commentCols.includes("anchor_sha")) db.exec("ALTER TABLE task_comments ADD COLUMN anchor_sha TEXT");

  // Which driver produced each usage row, stamped at write time (Insights
  // breaks spend down by provider). Backfilled from the task's current agent,
  // exact for every pre-existing row since tasks could not switch agents
  // until now.
  const usageCols = (db.prepare("PRAGMA table_info(task_usage)").all() as { name: string }[]).map((c) => c.name);
  if (!usageCols.includes("agent")) {
    db.exec("ALTER TABLE task_usage ADD COLUMN agent TEXT NOT NULL DEFAULT ''");
    db.exec("UPDATE task_usage SET agent = COALESCE((SELECT t.agent FROM tasks t WHERE t.id = task_usage.task_id), 'claude') WHERE agent = ''");
  }
  // Subagent (Task-tool sidechain) tokens, which the other four columns
  // never counted. NULLable with no backfill: old rows were written before
  // the figure was measured, and defaulting them to 0 would claim every
  // historical fan-out spent nothing instead of marking it unrecorded.
  if (!usageCols.includes("subagent_tokens")) {
    db.exec("ALTER TABLE task_usage ADD COLUMN subagent_tokens INTEGER");
  }
  // Which endpoint the turn ran against: '' for the agent's own cloud
  // (every row before this shipped, and every row since with no override),
  // else the override's host[:port] ("localhost:11434"). This host decides
  // what the row is worth: a local model server bills nothing (cost_usd = 0,
  // a measurement), while a custom base URL bills something nobody has told
  // us (cost_usd IS NULL). This column is what lets Insights tell the three
  // cases apart. See ProviderPricing in lib/agentEnv.ts.
  if (!usageCols.includes("provider")) {
    db.exec("ALTER TABLE task_usage ADD COLUMN provider TEXT NOT NULL DEFAULT ''");
  }

  // The model each internal one-shot ran on (see the CREATE TABLE note).
  // NULLable with no backfill: the job-tier setting only says what was asked
  // for, and every row written before this shipped may well have inherited the
  // driver's default, so there is nothing to reconstruct them from.
  const internalCols = (db.prepare("PRAGMA table_info(internal_usage)").all() as { name: string }[]).map((c) => c.name);
  if (!internalCols.includes("model")) db.exec("ALTER TABLE internal_usage ADD COLUMN model TEXT");

  // cost_usd shipped NOT NULL DEFAULT 0, which left no way to record
  // "unknown". Any turn against a provider override was written as 0, so an
  // instance pointing a custom-base-URL preset at a paid third party
  // (OpenRouter, Together, a Bedrock or Vertex proxy, a hosted vLLM) had
  // those turns billed at nothing. Widening the column to NULLable fixes it:
  // SUM() skips NULLs, so an unpriced turn stops contributing a fake zero to
  // a total once the runner writes one.
  //
  // SQLite cannot drop NOT NULL in place, so this is the standard table
  // rebuild, narrowed to what applies here: foreign keys off (they cannot be
  // toggled inside a transaction, and the rename would otherwise be seen by
  // the enforcement machinery mid-flight), rebuild in one transaction, keys
  // back on. Existing rows keep their recorded 0 instead of being
  // reinterpreted as unknown, since we know what those turns were written as
  // but not what they would have cost. Only turns from here on carry the new
  // fact.
  const costCol = (db.prepare("PRAGMA table_info(task_usage)").all() as { name: string; notnull: number }[])
    .find((c) => c.name === "cost_usd");
  if (costCol && costCol.notnull) {
    db.pragma("foreign_keys = OFF");
    try {
      db.transaction(() => {
        db.exec("ALTER TABLE task_usage RENAME TO task_usage_old");
        db.exec(`
          CREATE TABLE task_usage (
            id                    TEXT PRIMARY KEY,
            project_id            TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            task_id               TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
            generation            INTEGER NOT NULL,
            cost_usd              REAL,
            input_tokens          INTEGER NOT NULL DEFAULT 0,
            output_tokens         INTEGER NOT NULL DEFAULT 0,
            cache_read_tokens     INTEGER NOT NULL DEFAULT 0,
            cache_creation_tokens INTEGER NOT NULL DEFAULT 0,
            created_at            INTEGER NOT NULL,
            agent                 TEXT NOT NULL DEFAULT '',
            subagent_tokens       INTEGER,
            provider              TEXT NOT NULL DEFAULT ''
          );
        `);
        // Column-named on both sides: the old table's column order depends
        // on which of the three ALTERs above a given database has already
        // run.
        db.exec(`
          INSERT INTO task_usage
            (id, project_id, task_id, generation, cost_usd, input_tokens, output_tokens,
             cache_read_tokens, cache_creation_tokens, created_at, agent, subagent_tokens, provider)
          SELECT id, project_id, task_id, generation, cost_usd, input_tokens, output_tokens,
                 cache_read_tokens, cache_creation_tokens, created_at, agent, subagent_tokens, provider
            FROM task_usage_old ORDER BY rowid;
        `);
        db.exec("DROP TABLE task_usage_old");
        // The rename took the indexes with it; the CREATE INDEX IF NOT EXISTS
        // pass above already ran this boot, so recreate them here.
        db.exec("CREATE INDEX IF NOT EXISTS idx_task_usage_task ON task_usage(task_id)");
        db.exec("CREATE INDEX IF NOT EXISTS idx_task_usage_project ON task_usage(project_id)");
      })();
    } finally {
      db.pragma("foreign_keys = ON");
    }
  }

  // The agent thread's last reported cumulative token counters, as JSON.
  // Only drivers whose usage reporting is cumulative-per-thread need it
  // (Codex re-reports the whole thread's totals on every turn.completed), so
  // a turn's own usage is the delta against this baseline. See
  // lib/agents/codex/events.ts.
  const sessCols = (db.prepare("PRAGMA table_info(sessions)").all() as { name: string }[]).map((c) => c.name);
  if (!sessCols.includes("usage_cum")) {
    db.exec("ALTER TABLE sessions ADD COLUMN usage_cum TEXT");
    // Seed the baseline for codex threads that already ran: every usage row
    // they recorded was a cumulative report, so the newest one is the
    // thread's total so far. Without this, the first turn after upgrading
    // would re-bill the whole thread one last time. (Rows written before the
    // agent column exists are covered by the backfill above, which runs
    // first.) The output side of a codex report cannot be split back into
    // plain versus reasoning tokens, so it seeds as a single output figure;
    // worst case that costs one turn its output tokens, never a double
    // charge on the much larger input side.
    db.exec(`
      UPDATE sessions SET usage_cum = (
        SELECT json_object(
                 'input', u.input_tokens, 'cachedInput', u.cache_read_tokens,
                 'cacheWrite', u.cache_creation_tokens, 'output', u.output_tokens, 'reasoning', 0)
          FROM task_usage u
         WHERE u.task_id = sessions.task_id AND u.generation = sessions.generation AND u.agent = 'codex'
         ORDER BY u.created_at DESC, u.rowid DESC LIMIT 1
      )
      WHERE claude_session_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM task_usage u2
                     WHERE u2.task_id = sessions.task_id AND u2.generation = sessions.generation AND u2.agent = 'codex');
    `);
  }

  // Backfill the sessions table from existing message history (one row per
  // task generation). Idempotent via UNIQUE(task_id, generation) + OR IGNORE,
  // so it only ever fills gaps for sessions that predate the sessions table.
  db.exec(`
    INSERT OR IGNORE INTO sessions (id, project_id, task_id, generation, claude_session_id, started_at, ended_at)
    SELECT lower(hex(randomblob(10))), t.project_id, m.task_id, m.generation,
           CASE WHEN m.generation = t.generation THEN t.session_id ELSE NULL END,
           MIN(m.created_at), MAX(m.created_at)
    FROM messages m JOIN tasks t ON t.id = m.task_id
    WHERE m.role IN ('user', 'assistant', 'tool')
    GROUP BY m.task_id, m.generation;
  `);

  // Codex permission modes: "bypassPermissions" now means danger-full-access,
  // no sandbox. The old meaning, a workspace-write sandbox that never asks,
  // moved to "acceptEdits" (lib/agents/codex/policy.ts). Every Codex row set
  // to the old entry is migrated to the key that carries its old meaning,
  // recorded in settings so a later instance does not re-run this over a row
  // that has since chosen full access on its own.
  if (!db.prepare("SELECT 1 FROM settings WHERE key = 'codex_modes_migrated'").get()) {
    db.exec(`
      UPDATE tasks     SET permission_mode = 'acceptEdits' WHERE agent = 'codex' AND permission_mode = 'bypassPermissions';
      UPDATE runbooks  SET permission_mode = 'acceptEdits' WHERE agent = 'codex' AND permission_mode = 'bypassPermissions';
      UPDATE schedules SET permission_mode = 'acceptEdits' WHERE agent = 'codex' AND permission_mode = 'bypassPermissions';
      UPDATE settings  SET value = 'acceptEdits' WHERE key = 'default_permission_mode:codex' AND value = 'bypassPermissions';
      INSERT INTO settings (key, value) VALUES ('codex_modes_migrated', '1');
    `);
  }

  // Seed before converting legacy selections. A legacy gateway preset points
  // at the row described by CALANDRIA_LITELLM_* when those first-boot values
  // are present. Both operations take this connection because getDb() is not
  // available until init() returns.
  if (options.seedProviders) seedProvidersFromEnv(db);
  migrateLegacyAgentEnv(db);
  dropLegacyAgentEnv(db);

  // Last, once everything above has actually run: stamp what this build
  // made of the file, so a later build older than this one refuses to open
  // it instead of writing to a schema it does not know
  // (assertSchemaVersionSupported above, and the boot gate in server.js).
  // Stamped unconditionally, since it is a header write and a pre-stamp
  // database reads back 0 and needs to be moved forward regardless.
  db.pragma(`user_version = ${SCHEMA_VERSION}`);
}

// The built-in tutorial. A brand-new instance gets a "Welcome" project
// backed by a real (tiny) repo plus two tasks that teach the whole loop:
// start a session, answer a question, review a diff, merge, before the user
// touches their own code. It is an ordinary project, deletable, and it never
// comes back (the persistent `seed_done` flag guards against a re-seed after
// it is removed, even if the projects table is momentarily empty again).
function seedIfEmpty(db: Database.Database) {
  const count = db.prepare("SELECT COUNT(*) AS n FROM projects").get() as { n: number };
  if (count.n > 0) return;
  const done = db.prepare("SELECT value FROM settings WHERE key = 'seed_done'").get();
  if (done) return;

  const now = Date.now();
  const pid = nanoid();

  // Scaffold the tiny site into PROJECTS_DIR so diffs and merges are real.
  // If it fails (permissions, read-only home), the project is still created
  // but with a blank repo_path, so the app never crashes on first boot; the
  // user can set a working directory themselves.
  const repoPath = scaffoldWelcomeRepo();

  db.prepare(
    `INSERT INTO projects (id, name, icon, sub, color, context, repo_path, branch, port, seeded, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    pid,
    "Welcome",
    "W",
    "start here",
    "#C2603C",
    WELCOME_CONTEXT,
    repoPath,
    "main",
    SERVICE_PORT_BASE,
    now
  );

  const seedTask = (title: string, description: string, priority: string, suggested: number) =>
    db
      .prepare(
        `INSERT INTO tasks (id, project_id, title, description, priority, status, suggested, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'not_started', ?, ?, ?)`
      )
      .run(nanoid(), pid, title, description, priority, suggested, now, now);

  // The hands-on task: it drives the full loop in one turn: a question, a
  // one-file edit, a diff to review, a one-click merge. Its title and
  // description become the injected task context, so the steps are written
  // as instructions to the agent.
  seedTask("Try me: add a tagline", TUTORIAL_TASK_DESC, "hi", 0);
  // A pre-loaded "suggested" task so the tray is not empty; this is what a
  // Claude session drops there when it proposes follow-up work.
  seedTask(
    "Add a dark-mode toggle",
    "Give Aurora a light/dark theme toggle: a small button that flips the page between a light and a dark palette and remembers the choice. Touch index.html and styles.css (and a little JS if you need it).",
    "med",
    1
  );

  db.prepare("INSERT INTO settings (key, value) VALUES ('seed_done', '1')").run();
  // Remember which project is the tutorial so the client can surface coach marks
  // and the post-merge nudge for it (also derivable from projects.seeded = 1).
  db.prepare("INSERT INTO settings (key, value) VALUES ('seed_project_id', ?)").run(pid);
}

// Claude-facing project context for the Welcome tutorial. Describes the actual
// scaffolded repo (so the session behaves), with one line of framing. The
// heavier "how Calandria works" teaching lives in the UI coach marks instead.
const WELCOME_CONTEXT =
  "Aurora is a tiny one-page website, a placeholder landing page. The repo has just three files: " +
  "index.html (the page), styles.css (its styling), and README.md. It's intentionally minimal so " +
  "every change is small and easy to review.\n\n" +
  "This \"Welcome\" project is a guided tour of Calandria. Starting the task on the right runs a real " +
  "Claude session end to end. It streams its tool calls, asks you a question, makes a small change, " +
  "and hands you a diff to review and merge, all in your own workspace. When you're comfortable, " +
  "delete this project and add one for your real codebase.";

const TUTORIAL_TASK_DESC =
  "This is a 2-minute hands-on tour of Calandria. It walks the whole loop in one session.\n\n" +
  "Please do exactly this:\n" +
  "1. First, ask me which tagline style I'd like using a question with a few options: for example, " +
  "Playful, Professional, and Minimal. Wait for my answer before editing.\n" +
  "2. Read index.html, then add a single short tagline line directly under the <h1> headline, in the " +
  "style I chose. Keep the change to that one file so the diff is tiny.\n" +
  "3. Tell me in one sentence what you changed, and that it's ready to review in the Changes tab and merge.\n\n" +
  "Keep it small. One line of copy is perfect.";

// Write the Aurora demo site into PROJECTS_DIR/welcome. Returns the path,
// or "" if anything goes wrong (best-effort; must never throw, since this
// runs during DB init).
function scaffoldWelcomeRepo(): string {
  try {
    const dir = path.join(PROJECTS_DIR, "welcome");
    // Do not clobber an existing folder: a prior boot may have created it,
    // and it could already be a git repo with the user's tutorial edits.
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      for (const [name, body] of Object.entries(WELCOME_FILES)) {
        fs.writeFileSync(path.join(dir, name), body);
      }
    }
    return dir;
  } catch {
    return "";
  }

}

function hasColumn(db: Database.Database, table: string, column: string): boolean {
  return (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === column);
}

/**
 * Remove the legacy provider blobs, after migrateLegacyAgentEnv has read them
 * for the last time. Runs on every migrate and does nothing once the columns
 * are gone, like every other step here.
 *
 * SCHEMA_VERSION carries the other half: a build older than this one re-adds
 * both columns empty and resolves turns from them, so the boot gate refuses
 * that database (lib/schema-version.mjs).
 */
function dropLegacyAgentEnv(db: Database.Database): void {
  if (hasColumn(db, "projects", "agent_env")) db.exec("ALTER TABLE projects DROP COLUMN agent_env");
  if (hasColumn(db, "tasks", "agent_env")) db.exec("ALTER TABLE tasks DROP COLUMN agent_env");
}

/**
 * Convert the endpoint presets stored by pre-provider releases into provider
 * rows, then drop the columns they were stored in (dropLegacyAgentEnv above).
 *
 * This still runs one release after the columns stopped being read, because
 * an upgrade can skip the release that introduced provider rows: a database
 * last migrated by 0.13.x arrives here with every blob still unconverted, and
 * dropping the columns without reading them would lose each project's and
 * task's endpoint. A database already past the drop has no columns to read
 * and returns before preparing a statement naming them.
 *
 * The environment seed runs first, so a legacy gateway selection points at
 * the seeded row. Without a seed, the legacy gateway shape creates the row.
 * All conversion writes share one transaction so a failed conversion cannot
 * leave half of a project tree pointing at providers.
 */
function migrateLegacyAgentEnv(db: Database.Database): void {
  if (!hasColumn(db, "projects", "agent_env") || !hasColumn(db, "tasks", "agent_env")) return;
  const projects = db
    .prepare("SELECT id, default_agent, agent_env, default_provider_id FROM projects WHERE agent_env != '' AND default_provider_id IS NULL ORDER BY rowid ASC")
    .all() as { id: string; default_agent: string; agent_env: string; default_provider_id: string | null }[];
  const tasks = db
    .prepare("SELECT id, agent, agent_env, provider_id FROM tasks WHERE agent_env != '' AND provider_id IS NULL ORDER BY rowid ASC")
    .all() as { id: string; agent: string; agent_env: string; provider_id: string | null }[];
  if (!projects.length && !tasks.length) return;

  const rowFor = new Map<string, string>();
  const parseLegacy = (raw: string): Record<string, string> => {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      return Object.fromEntries(Object.entries(parsed as Record<string, unknown>).filter(([, value]) => typeof value === "string")) as Record<string, string>;
    } catch {
      return {};
    }
  };
  const normalize = (url: string): string => url.trim().replace(/\/+$/, "").replace(/\/v1$/i, "");
  const hostLabel = (type: ProviderType, baseUrl: string): string => {
    let host = "";
    try { host = new URL(baseUrl).hostname; } catch { /* label remains useful without a URL */ }
    const labels: Record<ProviderType, string> = {
      anthropic: "Anthropic", openai: "OpenAI", google: "Google", openai_key: "OpenAI API key",
      gemini_key: "Gemini API key", litellm: "LiteLLM gateway", ollama: "Ollama",
      lmstudio: "LM Studio", custom: "Custom endpoint",
    };
    return host ? `${labels[type]} (${host})` : labels[type];
  };
  const existingByBase = (baseUrl: string): string | null => {
    const wanted = normalize(baseUrl);
    const rows = db.prepare("SELECT id, type, config FROM model_providers WHERE type IN ('ollama', 'lmstudio', 'custom') ORDER BY created_at ASC, rowid ASC").all() as { id: string; type: string; config: string }[];
    for (const row of rows) {
      try {
        const config = JSON.parse(row.config) as { base_url?: string };
        if (config.base_url && normalize(config.base_url) === wanted) return row.id;
      } catch { /* a malformed row is ignored and left for the normal store */ }
    }
    return null;
  };
  const bundled = (agent: string): string | null => {
    const type = bundledTypeFor(agent);
    if (!type) return null;
    const existing = firstProviderRowOfType(db, type);
    if (existing) return existing.id;
    return insertProviderRow(db, { type }).id;
  };
  const providerFor = (raw: string, agent: string): string | null => {
    const env = parseLegacy(raw);
    const values = Object.values(env);
    if (!values.length) return null;
    // cloudOverrideEnv() explicitly blanks every allowlisted key.
    if (values.every((value) => value === "")) return bundled(agent);

    const anthropicUrl = env.ANTHROPIC_BASE_URL?.trim() || "";
    const openaiUrl = env.OPENAI_BASE_URL?.trim() || "";
    const firstUrl = anthropicUrl || openaiUrl || env.GOOGLE_GEMINI_BASE_URL?.trim() || "";
    if (!firstUrl) return null;
    const baseUrl = normalize(firstUrl);
    const gatewayMarker = env.CALANDRIA_GATEWAY_BILLING === "key" || env.CALANDRIA_GATEWAY_BILLING === "subscription";
    if (gatewayMarker) {
      const existing = firstProviderRowOfType(db, "litellm");
      if (existing) return existing.id;
      const config: Record<string, unknown> = {
        base_url: baseUrl,
        billing: env.CALANDRIA_GATEWAY_BILLING === "subscription" ? "subscription" : "key",
      };
      const model = env.ANTHROPIC_MODEL || env.CODEX_MODEL || env.GEMINI_MODEL;
      if (model) config.default_model = model;
      return insertProviderRow(db, { type: "litellm", config }).id;
    }

    const localType = localTypeForPort(baseUrl);
    const api = openaiUrl && !anthropicUrl ? "openai" : "anthropic";
    const type: ProviderType = localType === "custom" ? "custom" : localType;
    const key = `${type}:${normalize(baseUrl)}:${api}`;
    const persistCustomSecret = (providerId: string): string => {
      const token = env.ANTHROPIC_AUTH_TOKEN?.trim() || "";
      const row = getProviderRow(db, providerId);
      if (row?.type === "custom" && token && !row.has_key) {
        setProviderSecret(providerId, "key", token);
      }
      return providerId;
    };
    const cached = rowFor.get(key);
    if (cached) return persistCustomSecret(cached);
    const existing = existingByBase(baseUrl);
    if (existing) { rowFor.set(key, existing); return persistCustomSecret(existing); }
    const config: Record<string, unknown> = { base_url: baseUrl };
    if (type === "custom") config.api = api;
    const model = env.ANTHROPIC_MODEL || env.CODEX_MODEL || env.GEMINI_MODEL;
    if (model) config.default_model = model;
    const row = insertProviderRow(db, { type, label: hostLabel(type, baseUrl), config });
    rowFor.set(key, row.id);
    return persistCustomSecret(row.id);
  };

  db.transaction(() => {
    const projectUpdate = db.prepare("UPDATE projects SET default_provider_id = ? WHERE id = ? AND default_provider_id IS NULL");
    const taskUpdate = db.prepare("UPDATE tasks SET provider_id = ? WHERE id = ? AND provider_id IS NULL");
    for (const project of projects) {
      const id = providerFor(project.agent_env, project.default_agent || "claude");
      if (id) projectUpdate.run(id, project.id);
    }
    for (const task of tasks) {
      const id = providerFor(task.agent_env, task.agent || "claude");
      if (id) taskUpdate.run(id, task.id);
    }
  })();
}

// The scaffolded site: plain HTML/CSS with no build step, so a task's edit
// produces a clean, readable one-file diff. index.html has no tagline yet;
// "Try me: add a tagline" fills that in, right under the <h1>.
const WELCOME_FILES: Record<string, string> = {
  "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Aurora</title>
    <link rel="stylesheet" href="styles.css" />
  </head>
  <body>
    <main class="hero">
      <h1>Aurora</h1>
      <!-- A tagline goes here -->
      <a class="cta" href="#">Get started</a>
    </main>
  </body>
</html>
`,
  "styles.css": `:root {
  --bg: #faf7f2;
  --ink: #2a2622;
  --muted: #6b645c;
  --accent: #c2603c;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  min-height: 100vh;
  display: grid;
  place-items: center;
  font: 16px/1.5 system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  background: var(--bg);
  color: var(--ink);
}

.hero {
  text-align: center;
  padding: 48px;
}

.hero h1 {
  margin: 0;
  font-size: 56px;
  letter-spacing: -0.02em;
}

.tagline {
  margin: 12px 0 0;
  font-size: 18px;
  color: var(--muted);
}

.cta {
  display: inline-block;
  margin-top: 28px;
  padding: 12px 22px;
  border-radius: 10px;
  background: var(--accent);
  color: #fff;
  text-decoration: none;
  font-weight: 600;
}
`,
  "README.md": `# Aurora

A tiny one-page site used for the Calandria welcome tour. Three files, no build step:

- \`index.html\`: the page
- \`styles.css\`: the styling
- \`README.md\`: this file

Small on purpose, so every change is easy to read and merge.
`,
};

export function getDb(): Database.Database {
  if (!global.__calandriaDb) {
    // Create the app-data home on first run (idempotent).
    fs.mkdirSync(DB_DIR, { recursive: true });
    const db = new Database(DB_PATH);
    try {
      init(db);
    } catch (err) {
      // init() can refuse outright (a database from a newer build), and an
      // unusable connection must not be left open holding the file.
      db.close();
      throw err;
    }
    global.__calandriaDb = db;
    warnIfUnowned();
  }
  return global.__calandriaDb;
}

/**
 * server.js claims the database before it serves anything (lib/db-lock.mjs),
 * so a production process opening it read/write without that claim reached
 * the DB some other way (a bare `next start`, a stray script), which is the
 * second writer the lock exists to stop. Logs a warning rather than throwing,
 * since this same code path is how `next build` and the test suite
 * legitimately open a database they should never claim. Skipped entirely
 * under the CALANDRIA_DB_LOCK=off escape hatch.
 */
function warnIfUnowned() {
  if (process.env.NODE_ENV !== "production") return;
  if (dbLockMode(DB_DIR) !== "unowned") return;
  console.warn(
    `[db] WARN: opened ${DB_PATH} without holding the boot lock. If another Calandria ` +
      `process is running against this database, the two will corrupt each other's task ` +
      `state. Start the app via server.js, which claims the lock before serving.`
  );
}
