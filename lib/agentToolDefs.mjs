/* Shared definitions for Calandria's agent-facing MCP tools.
 *
 * The SAME tool names, descriptions and parameter docs feed two places that
 * expose these tools to a coding agent:
 *   - lib/agents/claude/driver.ts   the in-process SDK MCP server (createSdkMcpServer)
 *   - scripts/calandria-mcp.mjs     the portable stdio MCP bridge (Codex + future CLIs)
 * Keeping the strings here means the two can never drift.
 *
 * Plain .mjs on purpose: it's imported both through Next's bundler (the Claude
 * driver, TS) AND by raw Node ESM (the bridge script, plain JS), the same shape as
 * lib/cf-access.mjs. Only literal data lives here (no zod, no SDK types) so both
 * consumers can build their own schema objects from it. Every such .mjs the
 * bridge needs must also be COPY'd into the runtime image (see Dockerfile).
 */

// Shared by every tool with a "which project" parameter that defaults to the
// caller's own project. `move_task`'s destination param writes its own text,
// since there omitting it is not a valid choice.
const PROJECT_PARAM =
  "Project id, or its exact name (case-insensitive), from `list_projects`. Omit for this session's " +
  "project. An unrecognized value is refused, never a fallback.";

// Shared by suggest_task, create_runbook and update_runbook's provider/model
// pair, so the wording and the resolution rules can't drift between them.
const PROVIDER_PARAM =
  "Which model provider runs this: an id or exact label (case-insensitive) from `list_providers`, " +
  "or the aliases \"local\" (the first Ollama, LM Studio or custom endpoint configured, for " +
  "delegating mechanical, well-specified work at no cloud cost; write the brief for a smaller " +
  "model, naming the files and the expected result) and \"cloud\" (the environment's own login, " +
  "even in a project that defaults to local). Omit to inherit the project's default. An " +
  "unrecognized value is refused.";
const MODEL_PARAM =
  "Model id to run on. Checked before anything is created: against the named provider's models " +
  "turned on in Settings → Models when that provider is one of your own, and otherwise against " +
  "the models the coding environment itself runs. A model from the wrong environment (a GPT id " +
  "on Claude Code) is refused, since it would fail every turn. Omit to inherit the default.";

// suggest_task's coding environment. Which CLI runs the task is fixed for the
// task's whole life and decides which model ids are valid, so the call can name
// it alongside the model instead of inheriting the project default.
const ENVIRONMENT_PARAM =
  "Which coding environment (agent CLI) runs this task: an environment id as `list_providers` " +
  "reports it in `bundled` and `environments`. Pass it when the model you want belongs to a " +
  "different environment than the project's default. Omit to inherit the project's default. An " +
  "unrecognized environment, or one this instance is not signed in to, is refused.";
// The same parameter on create_runbook. A runbook stores one agent and every
// task it dispatches runs under it, so the environment decides which model ids
// the saved recipe may name. update_runbook has no counterpart: it never
// changes a runbook's agent, so its model check reads the stored one.
const RUNBOOK_ENVIRONMENT_PARAM =
  "Which coding environment (agent CLI) runs the tasks this runbook dispatches: an environment " +
  "id as `list_providers` reports it in `bundled` and `environments`. Pass it when the model you " +
  "want belongs to a different environment than the project's default. Omit to inherit the " +
  "project's default. An unrecognized environment, or one this instance is not signed in to, is " +
  "refused.";

export const LIST_PROJECTS = {
  name: "list_projects",
  description:
    "List every project: id, name, repo path, and which one this session runs in. Call it before " +
    "passing `project` to another tool. A project reference must match an id or exact name from " +
    "this list; an unrecognized value is refused, never guessed.",
  params: {},
};

export const LIST_PROVIDERS = {
  name: "list_providers",
  description:
    "List every configured model provider: id, label, type, the environment (coding CLI) it's " +
    "bundled with when any, which environments it serves, its connection status, and how many " +
    "models are turned on. Call it before passing `provider` to `suggest_task`, `create_runbook` " +
    "or `update_runbook`: a provider reference must match an id or exact label from this list, or " +
    "the \"local\"/\"cloud\" alias. Read-only.",
  params: {},
};

export const SUGGEST_TASK = {
  name: "suggest_task",
  description:
    "Create a task. It lands in the user's Suggested tray to review and start later as its own " +
    "session. Files into this project by default; pass `project` to target another. Use it to " +
    "plan, break down or roadmap work (once per task), or to capture out-of-scope follow-ups. " +
    "Set `blocked_by` only for blockers that already exist; to order a batch filed together, file " +
    "them first and wire `blocked_by` afterward with `update_task`. Give every task of one plan " +
    "the same `tags`. Pass `attachments` to hand the new session files (a screenshot, a log, a " +
    "spec) from this worktree. Name `environment` alongside `model` when the model you want runs " +
    "in a different coding environment than this one. Refuses an unrecognized `project`.",
  params: {
    title: "Short task title.",
    description: "The task's brief. Becomes its opening prompt.",
    attachments:
      "Paths of files to attach, relative to this session's worktree or absolute. Each is copied " +
      "into the new task's staging area and named in its brief as an [Attached ...] line the " +
      "session opens by path, so the file itself never enters the prompt. Only files inside this " +
      "worktree (or attachments this session was sent) are allowed; one bad path refuses the " +
      "whole call.",
    priority: "hi, med (default) or lo.",
    project: PROJECT_PARAM,
    blocked_by:
      "Ids (or titles, for tasks suggested earlier this session) of already-existing blockers, in " +
      "the same project as this task. To order tasks filed together, leave this out and set it " +
      "with `update_task` once every one of them has an id.",
    tags:
      "Tag ids or names. A name that doesn't exist yet is created in this task's project. Give " +
      "every task of one plan the same tags, so the user sees one chip for it and each session " +
      "knows its place in the plan.",
    environment: ENVIRONMENT_PARAM,
    provider: PROVIDER_PARAM,
    model: MODEL_PARAM,
    reasoning:
      "Reasoning effort preset: off, think, think_hard or ultrathink. Codex shows these as low, medium, high or xhigh. Gemini encodes effort in its model id. The value is validated against the target environment. Omit or pass null to inherit its default.",
  },
  priorities: ["hi", "med", "lo"],
  defaultPriority: "med",
};

export const LIST_TASKS = {
  name: "list_tasks",
  description:
    "List the board: id, title, status, priority, agent, whether it's an unreviewed suggestion, " +
    "its blockers, and its resolved base branch. Defaults to this project; pass `project` for " +
    "another. This session's own task is flagged `current: true`. Read-only. Descriptions are " +
    "omitted; read one in full with `get_task`.",
  params: {
    project: PROJECT_PARAM,
    include_done: "Include done or cancelled tasks. Default false. This session's own task is always listed.",
    tags:
      "Only tasks carrying these tags, by id or exact name from `list_tags`. Omit for the whole " +
      "board. An unrecognized value is refused.",
    match: "When multiple tags are provided, match any or all of them. Default any.",
  },
};

export const LIST_TAGS = {
  name: "list_tags",
  description:
    "List a project's tags: named plans a set of tasks belongs to. Each carries its description, " +
    "base branch, done/running/waiting counts, and its member tasks (id, title, status). " +
    "Read-only. Use it to check a plan's progress, or to look up a tag's exact name before " +
    "passing it to another tool.",
  params: {
    project: PROJECT_PARAM,
  },
};

export const GET_TASK = {
  name: "get_task",
  description:
    "Read one task in full: description, status, priority, agent, work branch and worktree, " +
    "resolved base branch, and each blocker with its title and status. Read-only.",
  params: {
    task: "Task id, from `list_tasks` or `suggest_task`. Omit to read this session's own task.",
  },
};

export const UPDATE_TASK = {
  name: "update_task",
  description:
    "Update a task: title, description, priority, status, `blocked_by`, `tags`, or add " +
    "`attachments`. Only the fields you pass change. Defaults to this session's own task; `task` can name any task on the board, in " +
    "any project, including one already accepted or started. Such an edit shows on the user's " +
    "board as a reviewable \"changed by agent\" diff, not a silent change. Refuses only a task " +
    "with a turn running right now. Base branch is not a field here; use `set_base_branch`.",
  params: {
    task:
      "Task id, from `list_tasks` or `suggest_task`. Omit for this session's own task; any other " +
      "id is fair game except one with a turn running right now.",
    title: "New title.",
    description: "New description. Replaces the existing brief; the task's attachments are kept.",
    attachments:
      "Files to ADD to the task's attachments, relative to this session's worktree or absolute. " +
      "Copied into the task's staging area and named in its brief as [Attached ...] lines. Additive: " +
      "existing attachments stay, and removing one is the user's call. Only files inside this " +
      "worktree (or attachments this session was sent) are allowed; one bad path refuses the whole " +
      "call.",
    priority: "hi, med or lo.",
    status:
      "not_started, in_progress, on_hold or done. Marking done can auto-start tasks blocked on " +
      "this one; to retract a suggestion instead, use `withdraw_suggestion`. Cancelling is not " +
      "offered here; that's the user's call. `done` is refused while the task's worktree still " +
      "holds work nothing else has: uncommitted changes, or commits on its branch that no pull " +
      "request and no merge covers. Run `create_pr` first, then set the status.",
    blocked_by:
      "The complete list of blocker task ids, replacing whatever is set; pass [] to clear. All " +
      "must already exist, in the same project as this task (file new ones with `suggest_task`, " +
      "wait for their ids, then set this). Not settable on the caller's own task. An unusable id " +
      "refuses the whole call.",
    tags:
      "The complete set of tag ids or exact names this task should carry, replacing whatever is " +
      "set; pass [] to clear. Unlike `suggest_task`, an unknown name is refused, never created. " +
      "To edit a tag itself, use `update_tag`.",
  },
  priorities: ["hi", "med", "lo"],
  statuses: ["not_started", "in_progress", "on_hold", "done"],
};

export const MOVE_TASK = {
  name: "move_task",
  description:
    "Move tasks into another project, keeping their ids, history, sessions, and spend. Use it " +
    "when work was planned in the wrong project. Move a dependency chain in one call: a " +
    "`blocked_by` edge survives only when both ends move together; one left behind is dropped and " +
    "named. Refuses a task the user has started (moving it destroys its git worktree; that is the " +
    "user's call, from the board's Move dialog) and any task with a turn running now, including " +
    "the caller. Refusals are per task: the rest still move.",
  params: {
    tasks:
      "Ids to move, from `list_tasks`. Pass a dependency chain whole; an edge survives only if " +
      "both ends are in this list.",
    project:
      "Destination project id, or its exact name (case-insensitive), from `list_projects`. An " +
      "unrecognized value is refused, never a fallback to this session's project.",
  },
};

export const WITHDRAW_SUGGESTION = {
  name: "withdraw_suggestion",
  description:
    "Retract a task suggestion that turned out redundant, wrong, or already covered. The " +
    "suggestion is marked cancelled but stays in the user's Suggested tray, struck through with " +
    "your reason, so they can revive or dismiss it. Use this instead of `update_task` with status " +
    "\"done\": a suggestion nobody started isn't finished, and done can auto-start tasks waiting " +
    "on it. Refuses anything the user has already accepted or started, and anything not still " +
    "sitting unreviewed in the Suggested tray.",
  params: {
    task:
      "Id, from `list_tasks` or `suggest_task`. Must still be in the Suggested tray " +
      "(`suggested: true`); anything accepted or started is refused.",
    reason: "Why this suggestion should be dropped, in one sentence. Shown on the withdrawn card. Required.",
  },
};

export const SUBMIT_REVIEW = {
  name: "submit_review",
  description:
    "Hand a finished artifact to a person for review: this task's committed code, or one markdown " +
    "document in its worktree. The server captures the exact artifact itself (a code submission " +
    "needs a clean worktree with everything committed), so you never describe the diff. Submitting " +
    "does NOT complete the task, merge, release tasks waiting on it, or clean anything up, and only " +
    "a person can accept or waive the request. A required review blocks marking the task done, " +
    "merging and cleanup until a person accepts or waives it. The first call for an `outputKey` " +
    "creates the request (`requestId` null, `expectedVersion` 0, `expectedSubmissionId` null); to " +
    "revise after feedback, call again with the request's id, its current version and its current " +
    "submission id (both come back in the receipt, and `get_review` reads them). Reuse the same " +
    "`idempotencyKey` only to retry the identical call. A required submission on a done or cancelled " +
    "task is refused until a person reopens it. Creating requests may be switched off on this instance.",
  params: {
    requestId: "null on the first submission for an outputKey; the request id from the receipt when revising.",
    expectedVersion: "0 on the first submission; the request's current version when revising.",
    expectedSubmissionId: "null on the first submission; the request's current submission id when revising.",
    outputKey: "Stable name for this output within the task, 1..200 characters, e.g. \"implementation\". Cannot change on revision.",
    kind: "\"code\" for this task's branch diff, \"document\" for one markdown file. Cannot change on revision.",
    required: "true when a person's decision must gate the task (recommended whenever you are asking for one); false for an optional courtesy review. Cannot change on revision.",
    summary: "What the artifact is and what changed, up to 4000 characters.",
    requestedDecision: "The decision you want from the person, up to 2000 characters.",
    evidence: "Up to 20 {url, label} links (http/https only; the server never fetches them).",
    validation: "Up to 20 {command, result} claims about checks you ran. They are shown as YOUR claims, not verified results.",
    idempotencyKey: "A fresh unique string (1..128 printable ASCII) per logical submission; repeat it only to retry the same call.",
    artifact: "{kind:\"code\"} or {kind:\"document\", path:\"relative/path.md\"}; kind must match `kind`.",
  },
};

export const GET_REVIEW = {
  name: "get_review",
  description:
    "Read the current state of this task's review requests: each request's state (pending, " +
    "changes_requested, accepted, withdrawn, waived), version, current submission id, whether the " +
    "artifact is still current, and the history of submissions and decisions. Call it before " +
    "resubmitting, to learn the version and submission id you must pass, and to read requested changes.",
  params: {
    requestId: "Optional. Limit the answer to one request id; omit for all of this task's requests.",
    limit: "Optional history page size (default 50, max 100).",
    cursor: "Optional history cursor from a previous answer's nextCursor.",
  },
};

export const WITHDRAW_REVIEW = {
  name: "withdraw_review",
  description:
    "Withdraw your own pending or changes-requested review submission, with a reason. This retires your " +
    "ask only: a REQUIRED review stays unsatisfied after withdrawal, so the task still cannot be marked " +
    "done, merged or cleaned up until a person waives it or you resubmit and a person accepts. You cannot " +
    "accept, waive or merge a review; those are human decisions.",
  params: {
    requestId: "The request id from `get_review` or the submission receipt.",
    expectedVersion: "The request's current version (1 or more).",
    idempotencyKey: "A fresh unique string (1..128 printable ASCII); repeat it only to retry the same call.",
    reason: "Why you are withdrawing, required and non-empty.",
  },
};

export const EXPOSE_SERVICE = {
  name: "expose_service",
  description:
    "Register a long-running server you just started (dev server, API, preview) so it appears in " +
    "the project's Services panel and the user gets a working URL. Call it once the server is " +
    "listening; it returns the URL. Use the injected PORT environment variable when one is set, " +
    "otherwise the actual port your server bound.",
  params: {
    name: 'Short label, e.g. "dev", "api", "storybook". Slugified to lowercase [a-z0-9-].',
    port: "TCP port the server is listening on.",
  },
};

export const ASK_USER = {
  name: "ask_user",
  description:
    "Ask the user one or more multiple-choice questions and wait for the answer before " +
    "continuing. Use it when blocked on a decision only the user can make: which approach to " +
    "take, a missing requirement, a destructive action to confirm. Surfaced in the Calandria UI as " +
    "an interactive card; blocks until answered, then returns the selections.",
  params: {
    questions:
      "Questions to ask. Each has a `question` (the full prompt), a short `header` label, and " +
      "2-4 `options` (each an object with a `label`).",
  },
};

export const CREATE_RUNBOOK = {
  name: "create_runbook",
  description:
    "Save a task the user runs often as a reusable runbook: a named recipe the user can dispatch " +
    "later in one click from the project's Runbooks card. Use it when asked to save one, or after " +
    "working out a procedure worth repeating. Files into this project by default; pass `project` " +
    "for another. A runbook runs nothing on its own until dispatched, so creating one is safe; for " +
    "work that should happen now, use `suggest_task` instead.",
  params: {
    name: 'Short name, e.g. "Push & babysit CI".',
    description: "One line on what it does. Becomes the brief on every task it dispatches.",
    prompt:
      "The message the dispatched task's first turn sends. Prefer a slash command when one " +
      "exists; otherwise write the instructions out in full.",
    priority: "hi, med (default) or lo.",
    permission_mode:
      "Permission mode for dispatched tasks. Omit to inherit the user's default. " +
      "\"bypassPermissions\" is refused here: only a human can turn it on, from the UI.",
    project: PROJECT_PARAM,
    environment: RUNBOOK_ENVIRONMENT_PARAM,
    provider: PROVIDER_PARAM,
    model: MODEL_PARAM,
  },
  priorities: ["hi", "med", "lo"],
  defaultPriority: "med",
};

export const LIST_RUNBOOKS = {
  name: "list_runbooks",
  description:
    "List a project's saved runbooks: id, name, description, prompt, and any schedules that fire " +
    "them. Read-only. Call it before `create_runbook` to avoid a near-duplicate, and to find an id " +
    "to edit. A runbook with a non-empty `used_by` cannot be edited by you; `update_runbook` " +
    "refuses it.",
  params: {
    project: PROJECT_PARAM,
  },
};

export const UPDATE_RUNBOOK = {
  name: "update_runbook",
  description:
    "Edit a saved runbook: name, description, prompt, priority, or permission mode. Refused for a " +
    "runbook a schedule fires, since editing one would silently change work that runs unattended; " +
    "that's the user's to change. When refused, say what you would have changed and let the user " +
    "decide, or save a new recipe with `create_runbook`. There is no way to delete a runbook; " +
    "that's the user's call too.",
  params: {
    runbook: "Id, from `list_runbooks` or `create_runbook`.",
    name: "New name. Omit to leave it.",
    description: "New one-line description. Omit to leave it.",
    prompt: "New prompt for the dispatched task's first turn. Omit to leave it.",
    priority: "hi, med or lo. Omit to leave it.",
    permission_mode:
      "New permission mode. Omit to leave it. \"bypassPermissions\" is refused here: only a human " +
      "can turn that on, from the UI.",
    provider:
      "New provider: an id or exact label from `list_providers`, or \"local\"/\"cloud\". Checked " +
      "the same way as create_runbook's. Omit to leave it; pass \"\" to clear back to the " +
      "project's default.",
    model:
      "New model id, checked against the runbook's provider (the one just set, or its existing " +
      "one) when that provider is one of your own, and otherwise against the models the " +
      "runbook's own coding environment runs. Omit to leave it; pass \"\" to clear back to the " +
      "provider's default.",
  },
  priorities: ["hi", "med", "lo"],
};

export const SET_BASE_BRANCH = {
  name: "set_base_branch",
  description:
    "Change the git branch a task's worktree is cut from, synced to, and merged into. Use it when " +
    "the work belongs on a feature or integration branch instead of the project's default. The " +
    "branch must already exist locally or on the remote; it cannot be another task's " +
    "`calandria/…` branch, which is checked out in a live worktree. Existing commits are kept; " +
    "Sync catches you up to the new base. To set the base for a whole plan, use `update_tag` " +
    "instead. Refuses a task with a turn running right now.",
  params: {
    branch:
      "Branch to base the task on, e.g. \"feature/auth\"; must already exist locally or on the " +
      "remote, never created from nothing. Pass \"\" to inherit the default from the task's tags, " +
      "or the project.",
    task:
      "Task id, from `list_tasks`. Omit for this session's own task. Any task in the same project " +
      "is fair game except one with a turn running right now.",
  },
};

export const SET_DIFF_TARGET = {
  name: "set_diff_target",
  description:
    "Point this task's Changes pane at another git repository. Call it when your work happens in a " +
    "checkout other than this task's worktree (for example a harness session editing a sibling repo), " +
    "since the pane otherwise diffs the worktree and shows nothing. The pane then shows that repo's " +
    "committed and uncommitted changes plus untracked files since `base`. Call it before you start " +
    "editing there, so the default base covers all of your work. One target at a time; a later call " +
    "replaces it. The pane also offers the user landing actions for that repo, each labelled with its " +
    "name: Commit for its uncommitted changes, Merge of its checked-out feature branch into its base " +
    "branch (the branch origin/HEAD names unless the user picks another), and Push of that base branch " +
    "when it has unpushed commits. Merge is refused while that repo has uncommitted changes, so commit " +
    "your work there before you finish. This task's own Merge, PR and sync still act on this task's own branch.",
  params: {
    path:
      "Directory of the repository to track: absolute, or relative to your working directory. Any " +
      "directory inside the repo works; its top level is stored. It must sit under your home directory or beside a project's repo. Pass \"\" to go back to this task's worktree.",
    base:
      "Commit to diff from: a sha, branch or tag in that repo. Omit to use its HEAD right now, so the pane " +
      "shows only what changes from this call on.",
  },
};

export const REPORT_BASE_REWRITE = {
  name: "report_base_rewrite",
  description:
    "Report that you rewrote a branch's history (a rebase plus a force-push) so Calandria can flag every " +
    "other task based on it. Call it as the last step of a task that lands an integration branch. Tasks " +
    "cut from the pre-rewrite branch are pinned to commits that no longer exist, and nothing else tells " +
    "them: the sync banner only shows for the task the user has open. This flags them on the board and " +
    "writes the rebase command into each transcript. It does not rebase anything, and it never touches " +
    "another task's branch or worktree: each of those tasks runs its own rebase, from its own banner, " +
    "under its own guards. Every task named is verified against git first, so a branch that was not " +
    "actually rewritten flags nobody.",
  params: {
    branch:
      "Branch whose history you rewrote, e.g. \"integration/auth\". Omit for this task's own base branch, " +
      "which is the usual case for a task that lands the branch it was cut from.",
  },
};

export const CREATE_PR = {
  name: "create_pr",
  description:
    "Push this task's branch and open a pull request against its base branch, marking the work " +
    "finished in git. Offered only where the project lands by pull request. Use it once the work " +
    "is committed-worthy: it commits anything uncommitted, pushes, and runs `gh pr create`. A " +
    "later call updates the same PR instead of opening a second, and replaces its title or body " +
    "only when that call passes one. It cannot merge; that is the " +
    "user's call, and there is no tool for it. A session's own `git push` and `gh pr create` are " +
    "usually refused; use this instead.",
  params: {
    title:
      "PR title. Omit to use the task's own title; write a Conventional Commit title if the " +
      "repository requires one, since the task's title is prose.",
    body:
      "PR body, as Markdown. Omit to compose it from the task's description and the latest " +
      "session summary; pass one when you can describe what actually changed and how it was " +
      "verified.",
  },
};

export const UPDATE_TAG = {
  name: "update_tag",
  description:
    "Edit a tag as the plan changes: rename it, rewrite its brief, or set the git branch its " +
    "tasks are based on. Setting `base_branch` points every task carrying this tag, from now on, " +
    "at that branch instead of the project's default; a member whose worktree is already cut " +
    "keeps its own. There is no delete; that's the user's call. This edits the tag itself; to " +
    "change which tags a task carries, use `update_task`'s `tags`.",
  params: {
    tag: "Id, or its exact name, from `list_tags`. An unrecognized value is refused, never a new tag.",
    name: "New name. Refused if another tag already has it.",
    description:
      "New brief for the plan, read by every session carrying the tag. Replaces the existing " +
      "text. Omit to leave it alone.",
    color:
      "New badge tint: one of Calandria's tag colors, as a hex string, or \"\" for the neutral " +
      "badge. A value outside the palette is refused with the accepted list.",
    base_branch:
      "Git branch tasks carrying this tag are cut from, synced to, and merged into, e.g. " +
      "\"feature/auth\". Applies to members whose worktree hasn't been cut yet (retarget one " +
      "already cut with `set_base_branch`). Pass \"\" to clear it.",
  },
};

export const LIST_ENVIRONMENT_SETTINGS = {
  name: "list_environment_settings",
  description:
    "List the environment variables Settings -> Advanced tracks for this instance: the known " +
    "catalog (name, scope, description, default, effect timing, supported agent) plus every " +
    "currently saved row. A secret row never carries its name or value, only an opaque id and a " +
    "label such as \"Secret variable · a1b2\"; use that id with change_environment_setting. " +
    "App-scope rows take effect after a server restart; agent-scope rows apply to task sessions " +
    "from their next turn.",
  params: {
    scope: "Limit the list to \"app\" or \"agent\". Omit for both.",
  },
};

export const CHANGE_ENVIRONMENT_SETTING = {
  name: "change_environment_setting",
  description:
    "Propose creating, editing, or deleting one environment variable Settings -> Advanced tracks. " +
    "EVERY call raises a fresh permission card the user must Allow once or Deny; a task's " +
    "bypass/full-access mode never skips it, and this call waits for that decision before " +
    "returning. A secret's plaintext can never be supplied here: to create or replace one, set " +
    "`secret: true` and omit `value` (or set `secret: false` and omit `value` to request removing " +
    "a value already stored) and enter it on the card the user sees instead: the result names " +
    "only whether it committed, never the value. Renaming an existing row (secret or not) is fine " +
    "as a normal argument, since a name alone reveals nothing the row didn't already reveal by " +
    "existing. Turning an existing secret's `secret` flag off will reveal its name and value in " +
    "the list; the card states this before the user decides.",
  params: {
    operation: "\"create\", \"patch\", or \"delete\".",
    scope: "\"app\" or \"agent\". Required for create; ignored for patch/delete (taken from the row).",
    id: "The row's opaque id, from list_environment_settings. Required for patch and delete.",
    name: "New or renamed variable name. Required for create; optional for patch (omit to keep the current name).",
    value: "New literal value. Never sent for a secret row (see above); omit on patch to keep the current value.",
    secret: "Whether the row should be secret. Required for create; optional for patch (omit to keep the current flag).",
    reason: "Why you're proposing this change, shown to the user on the approval card.",
    expectedRevision: "The store revision you last saw (from list_environment_settings). A stale value is refused as a conflict.",
  },
};

export const REPORT_ISSUE = {
  name: "report_issue",
  description:
    "Draft a bug report or feature request about CALANDRIA ITSELF (the app running this session) and show it to the " +
    "user as a card they can edit and send. Watch for the moment it applies rather than waiting to be asked: the user " +
    "hitting something broken in the app, or saying a feature would help them (\"I wish it would…\", \"it's annoying " +
    "that…\", \"why can't I…\"). THIS FILES NOTHING. It writes a draft, searches the issue tracker for issues that " +
    "already cover it, and puts a card in the transcript where the user edits the wording and clicks to open a new " +
    "issue or add to an existing one, so the card IS how you ask, and asking again in prose first just makes them " +
    "answer twice. One call per distinct problem. This is for the app, not the code you are editing: work on the " +
    "user's own project is `suggest_task`.",
  kinds: ["bug", "feature"],
  defaultKind: "bug",
  params: {
    kind: "\"bug\" if something in Calandria misbehaved, \"feature\" if the user wants it to do something it doesn't.",
    title:
      "One-line issue title, written for a maintainer scanning a tracker: the symptom or the wanted behavior, not " +
      "\"user reported a problem\". Also what the duplicate search matches on, so use the words the feature is called by.",
    body:
      "The report body, as Markdown. Write it so someone who was not in this session can act on it: what happened, what " +
      "was expected, and what the user was doing at the time. Include the exact error text if there was one. Do not " +
      "paste the transcript, and do not include anything from the repository the user would not publish: the tracker " +
      "may be public.",
  },
};

// The coordinator chat's own verbs (lib/coordinatorTools.ts). Offered to that
// one session only.

export const START_TASK = {
  name: "start_task",
  description:
    "Put a task to work in a project. Either create a new task from `project`, `title` and " +
    "`description` and start its first session, or start an existing never-started task by " +
    "passing `task`. The session runs in its own git worktree with that project's defaults and " +
    "works from the description alone, so write it as a complete brief. You get a status update " +
    "in this chat when its turn ends. If the user has confirm mode on, the task is filed with a " +
    "Start button for them instead of launched.",
  params: {
    task: "Id of an existing task that has never been started, from `list_tasks`. When set, the creation fields are ignored.",
    project: "Project id or exact name from `list_projects`. Required for a new task.",
    title: "Short imperative title for the new task.",
    description:
      "The full brief the session works from: the goal, the relevant files or areas, constraints, " +
      "and what done looks like. The session sees nothing of this chat.",
    priority: "hi, med or lo. Defaults to med.",
    environment: "Which coding CLI runs it, from `list_providers`. Omit for the project's default.",
    provider: "Model provider id or label from `list_providers`. Omit for the project's default.",
    model: "Model id for that environment. Omit for the default.",
    reasoning: "Reasoning preset: off, think, think_hard or ultrathink. Omit for the default.",
  },
};

export const MESSAGE_TASK = {
  name: "message_task",
  description:
    "Send a follow-up message to a task that already has a session, as if the user typed it " +
    "there. If a turn is running the message queues behind it. You get a status update in this " +
    "chat when the turn that answers it ends. Use it to redirect, answer a question the task " +
    "asked, or request the next step. Refused for a task that was never started (use " +
    "`start_task`) or is done or cancelled.",
  params: {
    task: "Task id, from `list_tasks` or a status update.",
    message: "The message, written for the agent in that session. It sees nothing of this chat.",
  },
};

export const WATCH_TASK = {
  name: "watch_task",
  description:
    "Ask for one status update in this chat when a task's running or next turn ends. Tasks you " +
    "start or message are watched already; use this for work the user started themselves and " +
    "wants you to follow up on. One update per call: call it again to keep following.",
  params: {
    task: "Task id, from `list_tasks`.",
  },
};

export const READ_TASK = {
  name: "read_task",
  description:
    "Read where a task stands and the tail of its conversation: its state, its pull request if " +
    "any, and its last few user and agent messages. `get_task` returns a task's brief and " +
    "fields; this returns what happened in it.",
  params: {
    task: "Task id, from `list_tasks` or a status update.",
    messages: "How many trailing messages to return, 1 to 20. Defaults to 6.",
  },
};

/**
 * Every tool the coordinator's session is offered: the four above plus the
 * board tools that make sense without a worktree. Both transports filter on
 * this list, so the coordinator is never handed create_pr, expose_service or a
 * base-branch tool that would act on a checkout it does not have.
 */
export const COORDINATOR_TOOL_NAMES = [
  START_TASK.name,
  MESSAGE_TASK.name,
  WATCH_TASK.name,
  READ_TASK.name,
  LIST_PROJECTS.name,
  LIST_PROVIDERS.name,
  LIST_TASKS.name,
  LIST_TAGS.name,
  GET_TASK.name,
  SUGGEST_TASK.name,
  UPDATE_TASK.name,
  WITHDRAW_SUGGESTION.name,
  ASK_USER.name,
  REPORT_ISSUE.name,
];
