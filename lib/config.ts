import path from "node:path";
import { readEnv } from "./env.mjs";
import { homeDir } from "./homeDir.mjs";
import { resolveLogFormat } from "./log.mjs";
import { findInDirs, findOnPath } from "./binPath";
import { resolveDbLocation, resolveWorktreesDir } from "./storage.mjs";
import { DEFAULT_AGENT_TOOL_TIMEOUT_MS } from "./agentToolGuard.mjs";
import { DEFAULT_MAX_UPLOAD_MB } from "./uploadTypes";

/**
 * Per-instance configuration, driven entirely by environment variables so an
 * instance can be relocated (fresh container, different user, different ports)
 * with zero code edits. Every value has a documented default; see
 * docs/SELF_HOSTING.md "Configuration" and .env.example.
 *
 * Server-side only. The two plain-Node entrypoints (server.js, pty-server.js)
 * can't import TS, so they read the same env vars directly; keep names in sync.
 */

/*
 * The two on-disk locations resolve through lib/storage.mjs instead of a bare
 * `env || default`, because an install that predates the Calandria rename still
 * has its data under the old names and nothing here ever moves it. See that
 * file for the rules; the boot warning is printed once by server.js.
 */

const dbLocation = resolveDbLocation();

/** App-data dir for the SQLite database (default `~/.calandria`). */
export const DB_DIR = dbLocation.dir;

/**
 * The coordinator chat's working directory (lib/coordinator.ts): a plain
 * folder beside the database that is never a git repository. lib/git.ts
 * refuses to cut a worktree from it, so the coordinator's session runs in it
 * directly.
 */
export const COORDINATOR_HOME = path.join(DB_DIR, "coordinator");

/** The database itself: `calandria.db`, or a pre-rename `orchestrator.db` still in place. */
export const DB_PATH = dbLocation.path;

/** Where per-task git worktrees are created (must be outside any project repo). */
export const WORKTREES_DIR = resolveWorktreesDir().dir;

/**
 * Where `scripts/backup.mjs` writes its archives (default `<DB_DIR>/backups`).
 *
 * Declared here and not only in the script, since every per-instance knob
 * gets one documented default and one place to look, even though the app
 * itself never reads it: the backup runs as a plain-Node script that can't
 * import TS and reads the same env name directly, exactly as server.js does.
 * Point it at a different volume to keep backups off the disk they are
 * backing up.
 */
export const BACKUP_DIR = readEnv("CALANDRIA_BACKUP_DIR") || path.join(dbLocation.dir, "backups");

/** Where "Clone a repository" puts cloned repos (the container home's projects/). */
export const PROJECTS_DIR = readEnv("CALANDRIA_PROJECTS_DIR") || path.join(homeDir(), "projects");

/**
 * Extra directories a session may point its Changes pane under with
 * `set_diff_target`, separated by the platform path delimiter. Always allowed
 * on top of these: the home directory, PROJECTS_DIR, WORKTREES_DIR, and the
 * directory holding each project's repo (lib/diffTarget.ts).
 */
export const DIFF_TARGET_ROOTS = String(readEnv("CALANDRIA_DIFF_TARGET_ROOTS") || "")
  .split(path.delimiter)
  .map((r) => r.trim())
  .filter((r) => path.isAbsolute(r));

/**
 * Largest single chat attachment, in megabytes (default 25).
 *
 * The cap is about disk and the request buffer, not the context window: an
 * attachment is staged under `<DB_DIR>/uploads/<task>/` and only its path is
 * put in the message, so its bytes never reach the model unless the agent
 * chooses to open it (lib/uploads.ts). 25 MB covers a log bundle, a design
 * PDF or a small archive, and stops the multipart body being buffered whole
 * in the server's heap, which is why the route also rejects on Content-Length
 * before parsing. Raise it if your instance has the memory.
 *
 * Injected to the client as `window.__MAX_UPLOAD_MB` (app/layout.tsx) so the
 * composer can refuse an oversized drop without uploading it first; the server
 * check is the authority either way.
 */
export const MAX_UPLOAD_MB = Math.max(1, Number(readEnv("CALANDRIA_MAX_UPLOAD_MB")) || DEFAULT_MAX_UPLOAD_MB);

/**
 * Path to the user's logged-in `claude` binary (Max subscription). The SDK
 * auto-detects it on PATH, but Next's server may run with a trimmed PATH, so
 * this pins it.
 *
 * The default is extension-less, which is correct on POSIX and unspawnable on
 * Windows: Node's shell-less spawn hands the name to CreateProcess, which only
 * finds a file that actually exists under one of the PATHEXT extensions. So
 * win32 looks for the real thing: the native installer's `claude.exe` under
 * `%USERPROFILE%\.local\bin`, the same directory the POSIX default names, then
 * PATH, and only falls back to a literal `claude.exe` there so a "not
 * installed" failure names a plausible path instead of an extension-less one.
 * Resolved once at import like every other constant here; the escape hatch for
 * an install that appears later is the env var.
 *
 * An npm-shim install (`claude.cmd`) is found by the PATHEXT expansion but is
 * not usable, so a real `claude.exe` is required on Windows: this value goes
 * to the Agent SDK's `pathToClaudeCodeExecutable` and to node-pty for the
 * login, and neither offers a cmd.exe wrapper to route a batch shim through
 * (unlike the codex helpers, which shell out through child_process,
 * lib/binPath.ts's spawnSpec). `.exe` is ordered ahead of `.cmd` in
 * DEFAULT_PATHEXT for that reason, and .env.example says so.
 */
const claudeDefaultPath = () => {
  const localBin = path.join(homeDir(), ".local", "bin");
  if (process.platform !== "win32") return path.join(localBin, "claude");
  return (
    findInDirs("claude", [localBin]) ?? findOnPath("claude") ?? path.join(localBin, "claude.exe")
  );
};

export const CLAUDE_CLI_PATH = process.env.CLAUDE_CLI_PATH || claudeDefaultPath();

/**
 * Path to the `codex` binary the Codex driver drives (via @openai/codex-sdk).
 * Empty = let the SDK auto-resolve the binary bundled with its @openai/codex
 * dependency, and let the auth helpers fall back to `codex` on PATH (the Docker
 * image installs it globally next to `claude`). Set this to pin a specific
 * binary when PATH is trimmed or a different install should be used.
 */
export const CODEX_CLI_PATH = process.env.CODEX_CLI_PATH || "";

/**
 * Path to the Antigravity CLI (`agy`), the binary behind the Gemini driver.
 * Empty = resolve bare `agy` on PATH (the Docker image installs it globally
 * next to `claude` and `codex`). Set this to pin a specific binary when PATH is
 * trimmed or a different install should be used.
 */
export const AGY_CLI_PATH = process.env.AGY_CLI_PATH || "";

/**
 * How long `agy` waits for a print-mode turn to finish, as a Go duration
 * string. The CLI's own default is 5m, which ends any longer turn with
 * "timeout waiting for response". `0` does not mean "no limit": it times out
 * immediately, so a large finite duration is the only way to lift the ceiling.
 * The runner owns turn cancellation, so this only has to stay above any turn
 * the user would wait out.
 */
export const AGY_PRINT_TIMEOUT = readEnv("CALANDRIA_AGY_PRINT_TIMEOUT") || "24h";

/**
 * Where the Gemini driver keeps each task's private HOME. `agy` reads MCP
 * servers from exactly one user-global file, so a per-task HOME is the only way
 * parallel tasks get their own bridge entry; see lib/agents/gemini/home.ts for
 * the experiments that ruled out every in-repo alternative.
 */
export const GEMINI_HOMES_DIR = readEnv("CALANDRIA_GEMINI_HOMES_DIR") || path.join(dbLocation.dir, "gemini-homes");

/**
 * Path to the GitHub CLI (`gh`) used for repo listing/cloning, the guided
 * device-flow login, and opening PRs. Empty = auto-resolve: bare `gh` if the
 * server's PATH can see it, else a best-effort probe of the usual install dirs
 * (linuxbrew/Homebrew, /usr/local/bin, snap, ~/.local/bin). The probe exists
 * because the server process never reads a shell profile, so a gh that works
 * in the user's terminal (Homebrew, snap) can be invisible to the app's PATH.
 * Set this to pin a specific binary.
 */
export const GH_BIN = readEnv("CALANDRIA_GH_BIN") || "";

/**
 * GitHub repository (`owner/name`) that the agent's `report_issue` tool files
 * Calandria bug reports and feature requests into. Defaults to the upstream
 * project, so a user who hits a bug in the app they are using can send it where
 * it gets fixed, without leaving the session to find the tracker. Point it at a
 * fork to keep reports in-house. Set it to `off` to remove the tool from every
 * agent's prompt entirely: nothing is ever filed without the user clicking
 * File on the card, but an instance that never wants the offer made shouldn't
 * have to keep declining it.
 */
export const ISSUE_REPO = (() => {
  const raw = (readEnv("CALANDRIA_ISSUE_REPO") || "").trim();
  if (!raw) return "calandria-dev/calandria";
  return raw.toLowerCase() === "off" ? "" : raw;
})();

// Number of milliseconds from an env var, falling back to `def` for anything
// unset, unparseable, or negative. 0 is meaningful for the knobs below: it
// means "no deadline", so it must survive.
const ms = (raw: string | undefined, def: number): number => {
  const n = Number(raw);
  return raw !== undefined && Number.isFinite(n) && n >= 0 ? n : def;
};

// Same idea as ms(), for the plain integer knobs below (ports, buffer sizes)
// that have no meaningful "unset" default to prefer. Unlike ms(), a bad value
// here is loud: it's a typo in an env file, and left unguarded it would
// surface as a deep SQLite bind-type error on project creation instead of a
// named boot warning.
const num = (name: string, raw: string | undefined, def: number): number => {
  if (raw === undefined) return def;
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    console.warn(`[config] ${name}=${JSON.stringify(raw)} is not a number; using default ${def}`);
    return def;
  }
  return n;
};

/**
 * How long a tool-permission prompt parks waiting for a human who is around
 * (at least one browser tab is watching; see watcherCount() in lib/events.ts)
 * before it gives up and denies the call. Generous by default: nobody should
 * hit it mid-review, but a turn left parked overnight still releases its slot
 * instead of holding the task "running" (and the instance busy) forever.
 * Set to 0 to park indefinitely, exactly like an unanswered question card.
 */
export const PERMISSION_PROMPT_TIMEOUT_MS = ms(readEnv("CALANDRIA_PERMISSION_PROMPT_TIMEOUT_MS"), 4 * 60 * 60 * 1000);

/**
 * The same deadline when nobody is watching: an auto-started task
 * (lib/autoStart.ts) or any turn running while the app is closed. There is no
 * one to answer, so the prompt fails closed quickly instead of wedging the
 * turn; the grace window exists only so a tab opening moments later still gets
 * to decide (the gate re-checks and switches to the attended timeout above).
 * 0 disables the unattended shortcut, making every prompt use the attended cap.
 */
export const PERMISSION_UNATTENDED_MS = ms(readEnv("CALANDRIA_PERMISSION_UNATTENDED_MS"), 45_000);

/**
 * Bound on a single Calandria agent-tool call (suggest_task, create_pr, the rest
 * of lib/agentToolGuard.mjs's charges), after which the model is told the call
 * was abandoned instead of waiting on it. This is a backstop, not a tuning knob:
 * nothing legitimate comes close, and the layer below has no usable deadline of
 * its own. The CLI's per-call MCP timeout defaults to about 27.7 hours and
 * cannot be set per in-process server, so without this a wedged tool call
 * stalls the turn for the rest of the day. Read here for the Claude driver's
 * in-process server and directly from the environment by
 * scripts/calandria-mcp.mjs, which is plain Node and can't import this file;
 * keep the name in sync. 0 disables the bound.
 */
export const AGENT_TOOL_TIMEOUT_MS = ms(readEnv("CALANDRIA_AGENT_TOOL_TIMEOUT_MS"), DEFAULT_AGENT_TOOL_TIMEOUT_MS);

/**
 * Directory for per-turn Claude CLI debug logs (the CLI's `--debug-file`), one
 * file per turn named `<task>-g<generation>-<timestamp>.log`. Empty (the
 * default) writes none. It is the one diagnostic for a Calandria tool call the
 * CLI answers itself (lib/agentToolGuard.mjs): that failure happens above the
 * seam every server-side record sits on, so only the CLI's own log says what
 * it did. Verbose and never pruned; turn it on to catch the next occurrence,
 * off once caught.
 */
export const CLAUDE_DEBUG_DIR = (readEnv("CALANDRIA_CLAUDE_DEBUG_DIR") || "").trim();

/**
 * Master switch for background linger. Each Claude turn is one SDK query
 * whose CLI process owns both the run_in_background children and the
 * in-memory task registry that promises "you'll be notified when it
 * completes", so ending the query at result time kills the work with no
 * warning. With linger on (the default), the driver holds the session open
 * (streaming-input mode) until the tasks settle and their notifications wake
 * the model. The task stays `running` the whole time (Stop works, the
 * SIGTERM drain covers it, follow-up messages queue) and shows "working in
 * background". Set to off/0/false for the pre-feature behavior: turns end at
 * result time and background tasks die with the CLI.
 */
export const BACKGROUND_LINGER_ENABLED = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_BACKGROUND_LINGER") || "").toLowerCase(),
);

/**
 * Optional deadline on a linger, measured from the first moment the turn
 * starts lingering (wake turns don't reset it). Default 0 means no deadline:
 * the session waits until the work settles, the user presses Stop, or the
 * process shuts down. The lingering state is visible ("working in
 * background", with how long it's been), so a session held too long is the
 * user's call to kick, while an automatic cut would kill real work to enforce
 * a bound nobody asked for. Set a positive value to auto-stop lingering work
 * at that age instead: the work is killed and a transcript notice names what
 * was cut so the next turn doesn't assume it finished. The cost of an
 * unbounded linger is one idle CLI process and the task's turn slot; a
 * backgrounded process that never exits (a dev server) holds both until
 * stopped.
 */
export const BACKGROUND_LINGER_MS = ms(readEnv("CALANDRIA_BACKGROUND_LINGER_MS"), 0);

/**
 * Whether a task session is told to push bulk context-collection into
 * subagents (buildProjectContext in lib/agents/shared.ts, and only for agents
 * whose capability descriptor says they have subagents at all).
 *
 * On by default. It is a directive, not a suggestion, because it
 * countermands one: the CLI's own auto-mode guidance asks for work to go
 * through Bash and says not to call the Agent tool unless the user requested
 * it. The same rule stated in a CLAUDE.md file fires later and less often than
 * one appended to the session prompt (https://github.com/calandria-dev/calandria-notes/blob/main/measurements/DELEGATION.md
 * has the comparison). Set to off/0/false to leave every session on the CLI's
 * defaults: the escape hatch for an instance whose plan makes subagent turns
 * expensive, or whose work is small enough that the dispatch overhead is the
 * whole cost.
 */
export const DELEGATE_COLLECTION = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_DELEGATE_COLLECTION") || "").toLowerCase(),
);

/**
 * How long a live turn may go without producing anything (no assistant text,
 * no tool call, no event) before the UI marks it as idle. Not a deadline:
 * nothing is stopped, nothing is killed, and the turn keeps its slot. The mark
 * exists because a wedged wait and a working turn are otherwise drawn
 * identically, and with no linger deadline (BACKGROUND_LINGER_MS = 0, the
 * default) a wait on something that already finished holds the session open
 * forever with nothing to show for it.
 *
 * 20 minutes is above every ordinary gap. A long build tripping it is fine and
 * expected: the card reports the age and the human judges it, exactly as the
 * schedules card ages `lastTickAt` into "looks stuck". Set 0 to switch the
 * mark off.
 */
export const TURN_IDLE_MS = ms(readEnv("CALANDRIA_TURN_IDLE_MS"), 20 * 60 * 1000);

/**
 * How often the idle sweep re-checks the live turns. Only runs while at least
 * one turn is live, and only ever publishes on the transition into idle, so
 * this is a cheap clock, not a poll. Clamped below the idle window so a
 * short CALANDRIA_TURN_IDLE_MS (the suite sets one) is still detected promptly.
 */
export const TURN_IDLE_SWEEP_MS = Math.max(
  1000,
  Math.min(ms(readEnv("CALANDRIA_TURN_IDLE_SWEEP_MS"), 60_000), Math.max(1000, TURN_IDLE_MS || 60_000)),
);

/**
 * Whether the idle mark is also told to the model. Off by default, and the only
 * knob here that spends tokens: when a turn is marked idle (above), the session
 * is sent a one-line message asking it to re-check whether what it is waiting on
 * is still worth waiting for, which starts a real turn and bills for it.
 *
 * Safe to switch on, but not free. It can only ever reach a lingering session,
 * since the driver refuses a message mid-thought, so a long build or a slow
 * tool call is unreachable by construction. It lands at most once per turn,
 * and it never fires on a scheduled run, where nobody would read the outcome.
 * See lib/idleNudge.ts for the whole argument. Leave it off on an instance
 * running a fleet of long-lived tasks whose waits are legitimate; turn it on
 * where a wedged wait costs more than the turn that would end it.
 */
export const TURN_IDLE_NUDGE_ENABLED = ["1", "on", "true", "yes"].includes(
  String(readEnv("CALANDRIA_TURN_IDLE_NUDGE") || "").toLowerCase(),
);

/**
 * How long the graceful-shutdown drain (POST /api/instance/drain, pinged by
 * server.js's SIGTERM/SIGINT handler before it exits) waits for in-flight
 * turns to abort and unwind before giving up and letting the process exit
 * anyway. This is what turns a `docker stop`/Ctrl-C into the same settlement a
 * Stop-button press gets (DENIED_INTERRUPTED permission cards, running/
 * awaiting_input flipped, turn_end published) instead of a bare exit cutting
 * every live turn off mid-write. Bounded on purpose: the unwind is local
 * SQLite writes and in-memory pub/sub with no network round trip, so a few
 * seconds is generous, and the container runtime SIGKILLs after its own grace
 * period regardless, so waiting longer only risks losing the drain's own work.
 * 0 waits indefinitely (not recommended; see this file's `ms()` contract).
 */
export const SHUTDOWN_GRACE_MS = ms(readEnv("CALANDRIA_SHUTDOWN_GRACE_MS"), 5000);

/**
 * The `approval_policy` the Codex driver sends for the permission modes that
 * never ask (acceptEdits, bypassPermissions, plan) and for the one-shot
 * helpers. Default "never": the sandbox refuses what it refuses and the model
 * works around it. Enterprise-managed Codex deployments can disallow "never";
 * the CLI then warns and downgrades, and the driver detects that warning and
 * self-heals to "on-request" from the next turn on (see
 * lib/approvalFailure.ts). On the app-server transport that means the
 * escalation parks on a permission card instead of failing. Set this to
 * "on-request" or "on-failure" to pick an approval-capable policy up front,
 * or to "inherit" to omit the override entirely so ~/.codex/config.toml and
 * the enterprise requirements decide. The asking modes (auto, default) carry
 * their own policy and ignore this.
 *
 * "untrusted" (codex's UnlessTrusted) maps to "on-request": it asks for every
 * command that isn't on an explicit exec-policy allowlist, a prompt per
 * command for a task session. Unknown values fall back to "never".
 */
export type CodexApprovalPolicySetting = "never" | "on-request" | "on-failure" | "inherit";

/** The pure parse behind {@link CODEX_APPROVAL_POLICY}, extracted so
 * lib/advanced-env/runtime.ts can resolve the same setting from a composed
 * agent-turn snapshot instead of the process's own `process.env`. */
export function resolveCodexApprovalPolicy(raw: string | undefined): CodexApprovalPolicySetting {
  const v = String(raw || "never").toLowerCase();
  if (v === "untrusted") return "on-request";
  const known: readonly string[] = ["never", "on-request", "on-failure", "inherit"];
  return known.includes(v) ? (v as CodexApprovalPolicySetting) : "never";
}

export const CODEX_APPROVAL_POLICY = resolveCodexApprovalPolicy(process.env.CODEX_APPROVAL_POLICY);

/**
 * Which codex protocol a task turn runs on. "app-server" (default) drives
 * `codex app-server`, the CLI's IDE protocol: the server's approval requests
 * (a command the sandbox refused, a write outside the worktree, a network
 * grant) come back to Calandria as JSON-RPC requests and park on the same
 * permission card the Claude driver uses, so the asking modes actually ask.
 * "exec" drives `codex exec --experimental-json` through @openai/codex-sdk
 * instead, kept as the escape hatch: it auto-rejects every approval request
 * inside the CLI (codex-rs exec/src/lib.rs), so under it the asking modes
 * behave like acceptEdits. Unknown values fall back to "app-server".
 */
export type CodexTransportSetting = "app-server" | "exec";

/** The pure parse behind {@link CODEX_TRANSPORT}; see {@link resolveCodexApprovalPolicy}. */
export function resolveCodexTransport(raw: string | undefined): CodexTransportSetting {
  return String(raw || "").toLowerCase() === "exec" ? "exec" : "app-server";
}

export const CODEX_TRANSPORT = resolveCodexTransport(process.env.CODEX_TRANSPORT);

/**
 * Extra directories a workspace-write Codex turn may write to, beyond the
 * task's worktree and the git paths lib/agents/codex/policy.ts grants so a
 * commit works from a linked worktree. Absolute paths, separated by the
 * platform's PATH delimiter (":" on POSIX, ";" on Windows); relative entries
 * are ignored. Empty by default. Full-access and read-only modes ignore it.
 */
export const CODEX_WRITABLE_ROOTS = String(process.env.CODEX_WRITABLE_ROOTS || "");

/**
 * Whether the container is already the sandbox, so Codex should not build one.
 * Off by default; set it in a deployment where the whole process tree is
 * confined by something else, such as the published image.
 *
 * On, a `workspace-write` turn is sent the app-server's `externalSandbox`
 * policy instead of `workspaceWrite`, which tells Codex to run commands
 * unconfined and rely on its caller's boundary. That is the only mode it
 * covers. `read-only` (plan mode) is left alone: its guarantee is that
 * nothing is writable, and a container does not provide that, so mapping it
 * here would turn "propose without editing" into "may edit"
 * (lib/agents/codex/sandbox.ts). Full-access modes never used a sandbox anyway.
 *
 * Only the app-server transport can express this; `codex exec` has no such
 * `--sandbox` value, so under CODEX_TRANSPORT=exec the knob does nothing.
 */
/** The pure parse behind {@link CODEX_EXTERNAL_SANDBOX}; see {@link resolveCodexApprovalPolicy}. */
export function resolveCodexExternalSandbox(raw: string | undefined): boolean {
  return ["1", "on", "true", "yes"].includes(String(raw || "").toLowerCase());
}

export const CODEX_EXTERNAL_SANDBOX = resolveCodexExternalSandbox(process.env.CODEX_EXTERNAL_SANDBOX);

/**
 * Whether Codex tasks inherit the MCP servers configured in the user's
 * ~/.codex/config.toml, alongside Calandria's own bridge. On by default, the
 * same as the Claude driver (which inherits ~/.claude MCP servers). See
 * "Agent MCP inheritance" in lib/agents/CLAUDE.md.
 *
 * This used to default off, on the belief that `codex exec` had no approver
 * and every inherited tool call came back as `user cancelled MCP tool call`
 * (observed once on codex-cli 0.146.0). Codex tasks do call inherited tools,
 * so the servers stay mounted. Set to 0/false/off to unmount them per-server
 * instead (lib/agents/codex/mcp.ts), for a user whose own servers should stay
 * off task sessions.
 */
/** The pure parse behind {@link CODEX_INHERIT_MCP}; see {@link resolveCodexApprovalPolicy}. */
export function resolveCodexInheritMcp(raw: string | undefined): boolean {
  return !["0", "false", "off"].includes(String(raw || "").toLowerCase());
}

export const CODEX_INHERIT_MCP = resolveCodexInheritMcp(process.env.CODEX_INHERIT_MCP);

/**
 * Whether every Codex hook run posts a transcript notice, including clean
 * passes and start events. Off by default: a hook that blocks a call or
 * fails already posts a notice regardless of this flag (lib/agents/codex/
 * appServerEvents.ts), and a clean pass on every tool call would flood the
 * transcript with nothing a user could not already infer. Set to 1/true/on
 * to trace every run while reviewing a hook's behavior.
 *
 * Read per call, not frozen at import: the hook mapper is a pure function the
 * suite drives directly, and a frozen read would pin the flag to whatever the
 * env held when the module graph loaded.
 */
/** The pure parse behind {@link codexHookTrace}; see {@link resolveCodexApprovalPolicy}. */
export function resolveCodexHookTrace(raw: string | undefined): boolean {
  return ["1", "true", "on"].includes(String(raw || "").toLowerCase());
}

export function codexHookTrace(): boolean {
  return resolveCodexHookTrace(process.env.CALANDRIA_CODEX_HOOK_TRACE);
}

/**
 * The first-boot seed for one local provider row. A trailing `/v1` is
 * tolerated and stripped. Existing rows are authoritative. The legacy
 * suggest_task provider argument still uses this value until its provider-id
 * migration lands.
 */
export const LOCAL_MODEL_BASE_URL =
  String(readEnv("CALANDRIA_LOCAL_MODEL_BASE_URL") || "http://localhost:11434").trim().replace(/\/+$/, "").replace(/\/v1$/i, "");

/**
 * The first-boot seed for one LiteLLM provider row. Existing rows are
 * authoritative. Runtime callers resolve the selected row through
 * lib/providers/resolve.ts.
 */
export const LITELLM_BASE_URL = String(readEnv("CALANDRIA_LITELLM_BASE_URL") || "").trim().replace(/\/+$/, "").replace(/\/v1$/i, "") || null;

/**
 * The first-boot value for the seeded LiteLLM row's hosted MCP setting.
 */
export const LITELLM_MCP = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_LITELLM_MCP") || "").toLowerCase(),
);

/**
 * The first-boot admin-key seed for one LiteLLM provider row. The provider
 * secret file is authoritative after the row exists.
 */
export const LITELLM_ADMIN_KEY = String(readEnv("CALANDRIA_LITELLM_ADMIN_KEY") || "").trim();

/** Whether the first-boot admin-key seed is set. */
export const LITELLM_ADMIN_KEY_SET = !!LITELLM_ADMIN_KEY;

/**
 * The first-boot timeout seed for one LiteLLM provider row.
 */
export const LITELLM_KEY_TIMEOUT_MS = ms(readEnv("CALANDRIA_LITELLM_KEY_TIMEOUT_MS"), 8000);

/** Everything the provider env seed reads (lib/providers/seed.ts). */
export interface ProviderSeedEnv {
  /** The gateway to seed a `litellm` row from, or null when none is configured. */
  litellmBaseUrl: string | null;
  litellmKey: string;
  litellmAdminKey: string;
  litellmMcp: boolean;
  litellmKeyTimeoutMs: number;
  /** The local server to seed a row from. */
  localBaseUrl: string;
  /** Whether CALANDRIA_LOCAL_MODEL_BASE_URL names it, as opposed to the default. */
  localBaseUrlSet: boolean;
}

/**
 * The seed's view of the environment, read live rather than captured in a
 * const, because it runs at boot AFTER the persisted gateway key has been
 * mirrored into the environment (lib/providerSecrets.ts), and a value read at
 * import time would miss it.
 *
 * `localBaseUrlSet` is the difference between "this instance runs a local
 * server" and "nobody said". The default URL seeds nothing: a row for a
 * server most instances do not run would be an unreachable provider on every
 * fresh install.
 */
export function providerSeedEnv(): ProviderSeedEnv {
  return {
    litellmBaseUrl: String(readEnv("CALANDRIA_LITELLM_BASE_URL") || "").trim().replace(/\/+$/, "").replace(/\/v1$/i, "") || null,
    litellmKey: String(readEnv("CALANDRIA_LITELLM_KEY") || "").trim(),
    litellmAdminKey: LITELLM_ADMIN_KEY,
    litellmMcp: LITELLM_MCP,
    litellmKeyTimeoutMs: LITELLM_KEY_TIMEOUT_MS,
    localBaseUrl: String(readEnv("CALANDRIA_LOCAL_MODEL_BASE_URL") || "http://localhost:11434")
      .trim()
      .replace(/\/+$/, "")
      .replace(/\/v1$/i, ""),
    localBaseUrlSet: !!String(readEnv("CALANDRIA_LOCAL_MODEL_BASE_URL") || "").trim(),
  };
}

/**
 * How long Calandria will wait for a local model server to say which models it
 * has (lib/modelEndpoint.ts) before calling it unreachable. Short on purpose:
 * this probe runs inside GET /api/agents, which every tab loads, and the answer
 * is a picker's suggestion list, and a slow one must not hold up the app. A
 * server on this machine answers in single-digit milliseconds; the budget
 * only matters for a host that black-holes the connection instead of
 * refusing it.
 */
export const MODEL_PROBE_MS = ms(readEnv("CALANDRIA_MODEL_PROBE_MS"), 2500);

/**
 * Whether Calandria asks the installed Claude CLI what its family aliases
 * ("opus", "fable") actually resolve to, so the model picker can show the id
 * beside "(latest)" (lib/agents/claude/modelProbe.ts). On by default. It spends
 * no tokens (the resolution is printed before any request, and the probe runs
 * `--bare`, which never reads the user's login) but it does spawn the CLI
 * once per model, once per CLI version, detached. Turn it off on a box where
 * that CPU is precious, or where `claude` is intentionally absent; the picker
 * then shows the static catalog.
 */
export const CLAUDE_MODEL_PROBE = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_CLAUDE_MODEL_PROBE") || "").toLowerCase(),
);

/**
 * How long that probe waits for one alias's `init` line before giving up on it.
 * Generous against the time a warm spawn takes, because the cost of waiting is
 * a background job running a few seconds longer and the cost of being too tight
 * is a picker that never fills in on a slow or cold machine.
 */
export const CLAUDE_MODEL_PROBE_MS = ms(readEnv("CALANDRIA_CLAUDE_MODEL_PROBE_MS"), 20_000);

/**
 * Whether a Codex turn against a local endpoint must prove the provider mapping
 * took before it runs (lib/agents/codex/providerCheck.ts). On by default and
 * fail-closed, because the failure it catches would otherwise go unreported: an
 * unknown `-c` override is inert to the codex CLI, so a release that changes
 * the config.toml schema drops the turn back onto the built-in `openai`
 * provider and bills the user's ChatGPT login while the UI still says `local`.
 * Turning this off trades a brief delay on the first turn per endpoint (the
 * verdict is cached against the CLI version that earned it) for that risk.
 */
export const CODEX_PROVIDER_CHECK = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_CODEX_PROVIDER_CHECK") || "").toLowerCase(),
);

/**
 * How long that check will wait for `codex doctor --json`. It runs at the head
 * of a turn, so a wedged CLI must not hang the turn forever; a timeout is
 * reported as "couldn't verify" and refuses, like any other unreadable answer.
 */
export const CODEX_PROVIDER_CHECK_MS = ms(readEnv("CALANDRIA_CODEX_PROVIDER_CHECK_MS"), 15_000);

/**
 * Opt-in to billing an environment-provided agent API key (ANTHROPIC_API_KEY /
 * ANTHROPIC_AUTH_TOKEN / OPENAI_API_KEY). Off by default: both entrypoints
 * strip those vars at boot (lib/env-keys.mjs; server.js and pty-server.js read
 * the env name directly, as does docker/entrypoint.sh) so a key leaked in from
 * a shell profile or unit file can't switch turns from the connected
 * subscription login to per-token billing with no warning. Keys saved through
 * the app's own "I have an API key" path are unaffected: they're re-applied
 * from their 0600 files at db init, after the strip.
 */
export const ALLOW_API_KEY_ENV = ["1", "true", "on"].includes(
  String(readEnv("CALANDRIA_ALLOW_API_KEY_ENV") || "").toLowerCase(),
);

/**
 * Base TCP port for per-project managed services. Each project is assigned a
 * stable port (base + slot) at creation, stored on its row, injected as PORT
 * into the dev/setup/test service env and the project's PTY shell. Override to
 * relocate the block (e.g. avoid a clash with the app/pty ports). See lib/services.ts.
 */
export const SERVICE_PORT_BASE = num("CALANDRIA_SERVICE_PORT_BASE", readEnv("CALANDRIA_SERVICE_PORT_BASE"), 4300);

/**
 * Per-service log ring-buffer cap (lines). Each managed service keeps at most
 * this many captured stdout/stderr lines in memory, enough to scroll back
 * through startup and recent output without growing unbounded for a dev server
 * that's been up for days.
 */
export const SERVICE_LOG_LINES = num("CALANDRIA_SERVICE_LOG_LINES", readEnv("CALANDRIA_SERVICE_LOG_LINES"), 1500);

/**
 * The origin the app answers on over loopback, for in-container server-to-server
 * calls. The stdio MCP bridge (scripts/calandria-mcp.mjs, spawned by the Codex CLI)
 * posts the suggest_task / expose_service tool calls back to the app's internal
 * endpoints at this base. Defaults to 127.0.0.1 on the app's own PORT (server.js
 * reads the same PORT). Override only if the app is reached differently from
 * inside the box.
 */
export const INTERNAL_BASE_URL =
  readEnv("CALANDRIA_INTERNAL_BASE_URL") || `http://127.0.0.1:${process.env.PORT || 3000}`;

/** Absolute path to the stdio MCP bridge the non-Claude drivers register per turn. */
export const CALANDRIA_MCP_SCRIPT = path.join(process.cwd(), "scripts", "calandria-mcp.mjs");

/**
 * Which transport carries Calandria's own tools into a Claude turn.
 *
 * `in-process` (the default) registers them as the Agent SDK's `type: "sdk"`
 * MCP server: no subprocess, and the tool handlers close over the turn's own
 * scope. `stdio` mounts scripts/calandria-mcp.mjs instead, the same bridge the
 * Codex and Antigravity drivers spawn, and the calls come back over loopback
 * HTTP to /api/internal/agent-tools/*, running the same lib/agentTools.ts logic.
 *
 * It is an escape hatch, not a preference. The in-process server is the
 * transport the CLI cuts calls off on in resumed sessions (the measurement is
 * in lib/agents/CLAUDE.md), and upstream
 * anthropics/claude-agent-sdk-typescript#436 reports stdio and HTTP servers
 * unaffected. Anything unrecognized falls back to in-process: a typo here must
 * not fail a turn.
 */
export const CLAUDE_TOOL_TRANSPORT: "in-process" | "stdio" =
  String(readEnv("CALANDRIA_CLAUDE_TOOL_TRANSPORT") || "").toLowerCase() === "stdio" ? "stdio" : "in-process";

/**
 * Whether the app may talk to a project's git remote at all. On by default: a
 * best-effort `git fetch` of the base branch is what keeps new task worktrees
 * from branching off a tip that went stale the moment a PR merged on GitHub.
 * Set to "off"/"0"/"false" for an air-gapped instance, a repo whose fetch is
 * ruinously expensive, or anywhere the network should never be touched; every
 * remote-aware surface then degrades to the purely local behavior.
 */
export const GIT_FETCH_ENABLED = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_GIT_FETCH") || "").toLowerCase(),
);

/**
 * Hard ceiling on a best-effort fetch. Fetching is never allowed to hold up a
 * task launch, so the subprocess is killed at this deadline and the launch
 * carries on from the best ref it already has locally. Keep it short: this is
 * latency a user waits through when they click Start.
 */
export const GIT_FETCH_TIMEOUT_MS = num(
  "CALANDRIA_GIT_FETCH_TIMEOUT_MS",
  readEnv("CALANDRIA_GIT_FETCH_TIMEOUT_MS"),
  10_000,
);

/**
 * How long a successful fetch of a repo counts as fresh. Opening a project and
 * immediately launching five tasks should cost ONE fetch, not six; within this
 * window the extra calls reuse the refs the first one wrote.
 */
export const GIT_FETCH_COOLDOWN_MS = num(
  "CALANDRIA_GIT_FETCH_COOLDOWN_MS",
  readEnv("CALANDRIA_GIT_FETCH_COOLDOWN_MS"),
  15_000,
);

/**
 * How often a project with "Fetch in the background" on has its base branch
 * fetched (lib/backgroundFetch.ts), in ms. Rides the scheduler's ticker, so
 * the effective period is rounded up to the next tick. Floored at one minute.
 * 0 turns the background fetch off for every project.
 */
export const BACKGROUND_FETCH_INTERVAL_MS = (() => {
  const n = num("CALANDRIA_BACKGROUND_FETCH_MS", readEnv("CALANDRIA_BACKGROUND_FETCH_MS"), 300_000);
  return n <= 0 ? 0 : Math.max(60_000, n);
})();

/*
 * PR state (lib/prState.ts). The same shape as the fetch cooldown above and for
 * the same reason: every trigger is cheap only because a recent answer is
 * reused instead of re-fetched. `gh pr view` is a network round trip per call,
 * so the cost of "keep the chip live" has to be bounded by open PRs and by a
 * clock, never by how often a client asks.
 */

/**
 * How long a PR snapshot counts as fresh. Opening a task, its Refresh button
 * and the create-PR trigger all skip gh entirely inside this window, so
 * clicking through five tasks with PRs costs at most five fetches however many
 * times the panels remount.
 */
export const PR_STALE_MS = ms(readEnv("CALANDRIA_PR_STALE_MS"), 60_000);

/**
 * How often the background sweep re-reads open PRs (0 disables it, leaving the
 * on-open and explicit-Refresh triggers). This is the "is CI green yet" clock:
 * long enough not to be a polling storm, short enough that a red build shows up
 * while you're still looking at the task. The ticker stops itself when no task
 * has an open PR, and skips a pass entirely when no browser tab is watching,
 * since nobody can see a chip nothing is rendering, and an idle instance
 * shouldn't spawn gh forever.
 */
export const PR_POLL_MS = ms(readEnv("CALANDRIA_PR_POLL_MS"), 5 * 60_000);

/**
 * Most PRs refreshed per sweep. One `gh pr view` per task is a subprocess and a
 * network call, so a board with forty open PRs spreads them over several passes
 * (oldest sync first) instead of forking forty processes at once.
 */
export const PR_POLL_BATCH = num("CALANDRIA_PR_POLL_BATCH", readEnv("CALANDRIA_PR_POLL_BATCH"), 5);

/**
 * How many lines of a failed job's log the "Fix CI" button seeds its turn with.
 * `gh run view --log-failed` already drops the green steps, but a failing test
 * suite still prints thousands of lines and only the end of them says what
 * broke, so this is a tail. It is a knob because the right depth is a property
 * of the repo's CI, not of the app: a linter needs ten lines, a matrix build's
 * stack trace needs a few hundred. Every failing check contributes its own
 * tail, so the prompt grows with the number of red jobs.
 */
export const CI_LOG_TAIL_LINES = num("CALANDRIA_CI_LOG_TAIL_LINES", readEnv("CALANDRIA_CI_LOG_TAIL_LINES"), 200);

/**
 * The public origin the app is served from (e.g. https://calandria.example.com when
 * behind a tunnel/reverse proxy). Used by the client to build absolute
 * ws(s):// URLs. Empty = same-origin via window.location, which is correct for
 * any single-hostname deployment.
 */
export const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || "").replace(/\/+$/, "");

/**
 * A human name for this instance ("Lab", "Build box"), or empty.
 *
 * Cosmetic and optional, and the only field on the server that distinguishes
 * an instance from several. It is reported by `GET /api/version`, put in the
 * document title and shown as the root of the app's breadcrumb, so two browser
 * tabs on two instances are told apart before either is clicked. The desktop
 * shell reads it off the same handshake and uses it as the default name when
 * an instance is added by URL (desktop/instances.js), which is why the server
 * carries it instead of leaving naming to each client.
 *
 * Trimmed and capped: it lands in a window title, a menu row and a tray label,
 * none of which can show a paragraph, and a blank string means "unnamed" the
 * same way an unset variable does.
 */
export const INSTANCE_NAME = String(readEnv("CALANDRIA_INSTANCE_NAME") || "")
  .trim()
  .slice(0, 60);

/**
 * Web Push (lib/push/). VAPID is how this instance identifies itself to the
 * browsers' push services (RFC 8292); the subject is the contact they may use
 * about the traffic: a `mailto:` or `https:` URL. Defaults to PUBLIC_BASE_URL
 * when that is https (the instance's own address is a truthful contact), else
 * `mailto:admin@localhost`. That fallback is accepted by FCM (Chrome, Android,
 * Firefox) but rejected by Apple's push service with 403 BadJwtToken, since
 * Apple validates the subject and won't take `localhost`. An instance that
 * wants iOS push must set this to a real `https:` origin or `mailto:` address
 * (or set PUBLIC_BASE_URL to its https origin, which this then adopts).
 */
export const VAPID_SUBJECT =
  process.env.VAPID_SUBJECT || (PUBLIC_BASE_URL.startsWith("https://") ? PUBLIC_BASE_URL : "mailto:admin@localhost");

/**
 * The VAPID private key: a base64url-encoded raw P-256 scalar (32 bytes), the
 * format `npx web-push generate-vapid-keys` prints, so a key made elsewhere can
 * be pinned here. Empty (the default) means the instance mints one on first
 * use and keeps it at `<CALANDRIA_DB_DIR>/vapid.json`, beside the database it
 * belongs with: every push subscription is bound to the key it was created
 * under, so a key that travels separately from the subscriptions strands all
 * of them. Set this only to hold one key across instances that share a
 * database, or to survive a wiped data dir with the subscriptions restored
 * from a backup.
 */
export const VAPID_PRIVATE_KEY = (process.env.VAPID_PRIVATE_KEY || "").trim();

/**
 * How often the schedule ticker wakes to adjudicate due firings
 * (lib/scheduler.ts). Firings are minute-granular, so this bounds how late one
 * can be. Short enough to be punctual, long enough to be free.
 */
export const SCHEDULE_TICK_MS = ms(readEnv("CALANDRIA_SCHEDULE_TICK_MS"), 30_000);

/**
 * How late a missed firing may still run. The machine sleeps, the container
 * restarts, the app is down at 08:30: on the next tick a firing this recent is
 * run once (marked `catch_up`), and anything older is recorded as `missed`
 * instead of skipped with no record. For a morning run, arriving at noon and
 * finding it ran is useful; finding it start at 6pm is not. 0 disables
 * catch-up entirely; a schedule can override this with its own catch_up_ms.
 */
export const SCHEDULE_CATCHUP_MS = ms(readEnv("CALANDRIA_SCHEDULE_CATCHUP_MS"), 4 * 60 * 60 * 1000);

/**
 * How long the fire-time slash-command probe (lib/schedule/commands.ts) may
 * take before the sweep gives up on it and treats the registry as unreachable.
 * The probe spawns the agent CLI and reads its `init` message, which normally
 * arrives quickly; the cap exists because that read happens inside the
 * ticker's single-flight sweep, so a stalled CLI would otherwise wedge every
 * schedule on the instance with no error to show for it.
 */
export const SCHEDULE_PROBE_MS = ms(readEnv("CALANDRIA_SCHEDULE_PROBE_MS"), 20_000);

/**
 * Master switch for the schedule ticker. On by default. Set to off/0/false for
 * an instance that must never start work on its own: a shared box, a debugging
 * session, or a second container pointed at a copy of the database.
 */
export const SCHEDULER_ENABLED = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_SCHEDULER") || "").toLowerCase(),
);

/*
 * ---- retention (lib/retention.ts) ----
 *
 * Every table here except `schedule_runs` grows without bound unless swept:
 * rows are only ever left behind by an FK cascade behind a manual delete. The
 * sweep rides the schedule ticker; these are its knobs.
 *
 * Windows are in days because that is the unit this policy is thought about in
 * ("keep six months"), unlike every other duration here, which is a deadline.
 */

/**
 * Master switch. On by default. Set to off/0/false/no to keep everything
 * forever, the right choice for an instance whose transcripts are a record
 * somebody audits.
 */
export const RETENTION_ENABLED = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_RETENTION") || "").toLowerCase(),
);

const gib = (name: string, raw: string | undefined, def: number): number => {
  const n = num(name, raw, def);
  // Negative is meaningless (a threshold nothing can be under); 0 is the
  // documented "off", so only negatives fall back to the default.
  return (n >= 0 ? n : def) * 1024 ** 3;
};

const days = (name: string, raw: string | undefined, def: number): number => {
  const n = num(name, raw, def);
  // A negative window would delete rows from the future. 0 is meaningful, since
  // it turns that half of the sweep off, so only negatives fall back.
  return n >= 0 ? n * 24 * 60 * 60 * 1000 : def * 24 * 60 * 60 * 1000;
};

/**
 * How long a finished task keeps its own record: transcript, review comments,
 * the sessions a `/clear` retired, and its uploaded attachments. Six months, so
 * that "what did that task do?" is still answerable for anything within a
 * release cycle or two. 0 keeps them forever.
 *
 * Only terminal, idle, cold tasks are ever touched; see prunableTaskIds().
 */
export const RETENTION_MS = days("CALANDRIA_RETENTION_DAYS", readEnv("CALANDRIA_RETENTION_DAYS"), 180);

/**
 * How long the spend rows live: task_usage, task_merges, internal_usage. A
 * separate, longer window than the task record above, because these belong to
 * the Insights dashboard: /api/insights reads 180 days back and asks for the
 * same width again to compute prior-period deltas, so anything under about
 * 360 days would let a sweep carve a hole in a chart on screen. 400 days
 * clears that with a margin; 0 keeps them forever.
 */
export const USAGE_RETENTION_MS = days(
  "CALANDRIA_USAGE_RETENTION_DAYS",
  readEnv("CALANDRIA_USAGE_RETENTION_DAYS"),
  400,
);

/**
 * How often the sweep runs, not the ticker's interval: the ticker wakes every
 * 30s to adjudicate firings, and re-scanning every task for retention that often
 * would be pure waste on a policy measured in months. Six hours means an
 * instance that is only up for part of the day still sweeps.
 */
export const RETENTION_SWEEP_MS = ms(readEnv("CALANDRIA_RETENTION_SWEEP_MS"), 6 * 60 * 60 * 1000);

/**
 * Run a full VACUUM after a sweep that deleted something. Off by default.
 *
 * The sweep always checkpoints the WAL (TRUNCATE), which is what actually
 * reclaims the file that grows during a big delete. It cannot shrink
 * `calandria.db` itself, since freed pages go on the freelist and are reused by
 * later writes, and only VACUUM does, by rewriting the whole database under a
 * write lock. That is a fine trade on a small database and a stall on a large
 * one, so it is opt-in.
 */
export const RETENTION_VACUUM = ["1", "on", "true", "yes"].includes(
  String(readEnv("CALANDRIA_RETENTION_VACUUM") || "").toLowerCase(),
);

/*
 * ---- worktree retention + disk warning (lib/worktreeSweep.ts) ----
 *
 * The other half of the retention story: per-task worktrees are a full
 * checkout of the project repo each, so they are the biggest disk-growth
 * vector in the product and the only one measured in gigabytes, not
 * rows.
 */

/**
 * Opt-in, unlike the table prune above. The table windows (180/400 days) are
 * longer than most instances have existed, so defaulting them on changes
 * nothing on an upgrade; a worktree window measured in weeks would start
 * removing checkouts on the first tick after an upgrade nobody asked for. Set
 * to 1/on/true/yes to sweep automatically; the manual path (Settings ->
 * Storage) is unaffected either way.
 */
export const WORKTREE_SWEEP_ENABLED = ["1", "on", "true", "yes"].includes(
  String(readEnv("CALANDRIA_WORKTREE_RETENTION") || "").toLowerCase(),
);

/**
 * How long a finished task keeps its git worktree once the sweep is on. Weeks,
 * not months: the checkout is regenerable (`ensureWorktree` re-cuts it from the
 * task's branch on the next turn) and its branch is never deleted here, so what
 * ages out is disk, not history. Only terminal, idle, cold tasks are ever
 * touched (the sweep reuses prunableTaskIds() instead of owning a predicate),
 * and a checkout with uncommitted edits or unmerged commits is always skipped,
 * however old. 0 keeps them forever.
 */
export const WORKTREE_RETENTION_MS = days(
  "CALANDRIA_WORKTREE_RETENTION_DAYS",
  readEnv("CALANDRIA_WORKTREE_RETENTION_DAYS"),
  14,
);

/**
 * Warn in the server log when WORKTREES_DIR crosses this size. Independent of
 * the switch above on purpose: the instance that has not opted into automatic
 * reclaim is the one that needs telling, since the only remedy there is a
 * human opening Settings -> Storage. In gigabytes; 0 disables the check (and
 * with the sweep off too, the ticker no longer has to start at all).
 */
export const WORKTREES_DISK_WARN_BYTES = gib(
  "CALANDRIA_WORKTREES_DISK_WARN_GB",
  readEnv("CALANDRIA_WORKTREES_DISK_WARN_GB"),
  20,
);

/**
 * How long /api/instance/metrics reuses one measurement of the worktrees
 * directory (lib/metrics.ts). Everything else on that endpoint is a counter, a
 * Map size or three `stat` calls; this one is a `du` over every task checkout on
 * the box, and a scraper polling every 15s would otherwise walk every
 * `node_modules` on the instance four times a minute for a number that moves
 * in megabytes per hour. A minute is short enough that a disk alert still
 * fires promptly; raise it on an instance carrying many large worktrees. 0
 * measures on every scrape.
 */
export const METRICS_SIZE_TTL_MS = ms(readEnv("CALANDRIA_METRICS_SIZE_TTL_MS"), 60_000);

/**
 * Subscription plan-usage display (the titlebar session/week meter). On by
 * default. Set to off/0/false to hide it and never touch the provider's usage
 * API, for an instance that shares a rate-limited plan with many other
 * consumers, or one that should make no requests beyond the turns themselves.
 */
export const PLAN_USAGE_ENABLED = !["0", "off", "false", "no"].includes(
  String(readEnv("CALANDRIA_PLAN_USAGE") || "").toLowerCase(),
);

/**
 * Floor between two reads of a provider's plan usage, per agent. Anthropic
 * rate-limits its usage endpoint aggressively, so the app fetches at most this
 * often, and only while a browser is actually asking (the meter polls; no tab
 * open means no fetches at all). 300s matches the Claude CLI's own minimum
 * interval for the same endpoint. Between fetches the display coasts on the
 * cache plus the passive rate-limit telemetry that rides every turn for free.
 *
 * It floors the Codex side too, where the cost is different but no smaller: a
 * throwaway `codex app-server` process per read. There the floor is also what
 * the passive half rides on: an app-server turn pushes the same snapshot for
 * free, and a cache inside this window means no process is spawned at all
 * (lib/agents/codex/planUsage.ts).
 */
export const PLAN_USAGE_MIN_FETCH_MS = ms(readEnv("CALANDRIA_PLAN_USAGE_MIN_FETCH_MS"), 300_000);

/**
 * How every log line is rendered: `text` (default, the `[component] message
 * key=value` form this app prints) or `json` (one JSON object per line, with
 * `ts`/`level`/`component`/`msg` plus the line's own fields) for an instance
 * whose output is shipped somewhere that parses it.
 *
 * Re-exported here for discoverability alongside every other knob, but the
 * emitters do not read this constant: lib/log.mjs resolves the value per line,
 * because server.js and pty-server.js emit through the same module and can't
 * import this file at all. Both ends call the same resolver, so they cannot
 * disagree.
 */
export const LOG_FORMAT = resolveLogFormat();
