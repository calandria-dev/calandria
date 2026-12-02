// The OpenAI Codex driver: the `codex` CLI behind the AgentDriver seam
// (lib/agents/types.ts), the counterpart to lib/agents/claude/driver.ts.
//
// A task turn runs on `codex app-server`, the CLI's JSON-RPC protocol
// (./appServerTurn.ts), whose approval requests come back to us and park on
// the permission card; CODEX_TRANSPORT=exec keeps the previous path, where
// @openai/codex-sdk spawns `codex exec` and speaks JSONL over stdio and every
// approval is rejected inside the CLI. Either way the thread id is emitted as
// the `session` StreamEvent, so the existing lineage/resume machinery
// (sessions table, /clear generations) works unchanged: a codex thread id is
// just another opaque id in tasks.session_id, and both transports normalize
// codex's items into the StreamEvent contract via lib/agents/codex/events.ts.
// What a permission mode means here is ./policy.ts.
//
// The stdio MCP bridge (scripts/calandria-mcp.mjs) mounts the Calandria tools,
// so supportsMcpTools is true, and its ask_user tool gives the model an
// interactive question: the tool call parks server-side until the user
// answers the card (see lib/agentTools.startAskUser), so supportsAsks is true
// (app-server's own request_user_input lands on the same card). ChatGPT-plan
// auth reports token counts only (no dollar figure), so reportsCostUsd is
// false; instead usage carries an estimated cost (tokens × published API
// prices, see ./pricing.ts) and costIsEstimated true tells the UI to label it ~.

import { Codex } from "@openai/codex-sdk";
import type { SandboxMode, ApprovalMode, ModelReasoningEffort, ThreadOptions, CodexOptions } from "@openai/codex-sdk";
import type { Project, Task, StreamEvent, TurnUsage } from "../../types";
import type { AgentDriver, AgentEnvironmentInput, AgentHookInventoryResult, AgentHookReview, OneShotOptions, OneShotResult, TurnHooks } from "../types";
import type { CodexControls } from "../../advanced-env/runtime";
import { codexCapabilities } from "./capabilities";
import { getSetting, setSetting, getThreadUsageCum, setThreadUsageCum } from "../../store";
import {
  AGENT_TOOL_TIMEOUT_MS,
  CODEX_CLI_PATH,
  CODEX_TRANSPORT,
  CODEX_APPROVAL_POLICY,
  CODEX_WRITABLE_ROOTS,
  CODEX_EXTERNAL_SANDBOX,
  CODEX_INHERIT_MCP,
  codexHookTrace,
  INTERNAL_BASE_URL,
  CALANDRIA_MCP_SCRIPT,
  ISSUE_REPO,
} from "../../config";
import { isApprovalDowngrade } from "../../approvalFailure";
import { currentTurnCapability } from "../../advanced-env/capabilities";
import { buildProjectContext, buildTagRefreshPrompt } from "../shared";
import { ATTACHMENT_NUDGE, hasAttachmentMarkers } from "../../uploadTypes";
import { mapThreadEvent, mapCodexError, newState, ZERO_CUM, type CodexCum } from "./events";
import { inheritedServerOverrides, type DisabledMcpServer } from "./mcp";
import { gatewayMcpServersForCodex, type GatewayMcpCodexServer } from "../../gatewayMcp";
import { resolveCodexModel } from "./pricing";
import { codexStatus, verifyCodexTurn, startCodexLogin, getCodexLogin, submitCodexCode, cancelCodexLogin, codexApiKey } from "./auth";
import { resolvedAgentTurnEnv, resolvedProviderDefaultModel } from "../../providers/resolve";
import { codexProviderConfig } from "./provider";
import { verifyCodexProvider } from "./providerCheck";
import { sandboxRefusalChecked, noteCodexSandboxWarning, noteCodexSandboxHealthy, probeCodexSandbox } from "./sandbox";
import { getCodexPlanUsage } from "./planUsage";
import { listCodexHooks, writeCodexConfig } from "./appServer";
import { hookTrustEdit, hookUntrustEdit, hookEnabledEdit, allHooks, type CodexConfigEdit } from "./hooks";
import { codexRunPolicy, neverAskPolicy, resolveCodexMode, type CodexRunPolicy } from "./policy";
import { runAppServerTurn } from "./appServerTurn";
import type { ConfigObject } from "./appServerClient";
import { isCoordinatorProject } from "../../coordinator";

// Register Calandria's stdio MCP bridge as a Codex mcp_server for this
// turn. The bridge is a thin proxy: the CLI spawns `node scripts/calandria-mcp.mjs`
// and the tool calls POST back to the app's internal endpoints, authenticated
// with the per-instance SERVICE_TOKEN and scoped to this task/project via env.
// `command` is the absolute node binary (process.execPath) so the spawn doesn't
// depend on PATH being present in the MCP subprocess env. The Codex SDK flattens
// this `config` object into `--config mcp_servers.…` overrides (TOML) for the CLI.
//
// `inherited` is the disable override for each of the user's own configured
// servers, non-empty only when CODEX_INHERIT_MCP is off: the codex half of the
// agent MCP-inheritance policy, explained in full in ./mcp.ts. It's a parameter
// rather than an await in here so this stays a pure function the tests can read.
// Exported for tests (tests/codexMcpBridge.test.ts).
export function calandriaMcpConfig(
  project: Project,
  task: Task,
  inherited: Record<string, DisabledMcpServer> = {},
  // Hosted LiteLLM gateway MCP servers (docs/AGENTS.md, "Mounting, per
  // driver") the caller has already decided to mount: a param, not a call in
  // here, for the same pure-function reason `inherited` is. The decision needs
  // the task's resolved permission mode (see runTurn below), which this
  // function must not know about.
  gatewayServers: Record<string, GatewayMcpCodexServer> = {}
): CodexOptions["config"] {
  return {
    mcp_servers: {
      // Spread FIRST so the bridge's own entry always wins a name collision.
      ...inherited,
      ...gatewayServers,
      calandria: {
        command: process.execPath,
        args: [CALANDRIA_MCP_SCRIPT],
        // Codex gates MCP tool calls behind their own approval decision, which
        // `approval_policy` does not cover: under the default mode every call to
        // this server is routed to an approver, and `codex exec` (what the SDK
        // spawns) has nobody to ask, so the call comes back instantly as
        // `error: "user cancelled MCP tool call"` and suggest_task/expose_service
        // never run. "approve" auto-approves this server's tools, which is
        // right here: it's our first-party bridge, it only reaches the app's
        // own loopback endpoints, and it's the exact analog of the Claude
        // driver's bypassPermissions. (Valid modes: auto | prompt | approve.)
        default_tools_approval_mode: "approve",
        // ask_user blocks until the user answers, potentially for hours. Codex's
        // default per-tool-call timeout (60s) would kill the parked call, so
        // raise it to ~1 day (mirrors the Claude driver's PreToolUse hook cap).
        tool_timeout_sec: 86_400,
        env: {
          CALANDRIA_TASK_ID: task.id,
          // "1" makes the bridge offer the coordinator tool set (scripts/calandria-mcp.mjs).
          CALANDRIA_COORDINATOR: isCoordinatorProject(project) ? "1" : "",
          CALANDRIA_PROJECT_ID: project.id,
          // Whether the bridge registers create_pr at all (scripts/calandria-mcp.mjs).
          // The Claude driver makes the same call in-process off the same column.
          CALANDRIA_LANDING_MODE: project.landing_mode,
          // Whether the bridge registers report_issue at all, same shape as the
          // line above: empty (CALANDRIA_ISSUE_REPO=off) means the tool is
          // absent rather than present-and-refusing.
          CALANDRIA_ISSUE_REPO: ISSUE_REPO,
          CALANDRIA_BASE_URL: INTERNAL_BASE_URL,
          SERVICE_TOKEN: process.env.SERVICE_TOKEN || "",
          // The bridge is plain Node and can't read lib/config.ts, and this env
          // block replaces the inherited environment, so the knob has to be
          // handed over explicitly or every bridged tool would fall back to the
          // built-in default (lib/agentToolGuard.mjs).
          CALANDRIA_AGENT_TOOL_TIMEOUT_MS: String(AGENT_TOOL_TIMEOUT_MS),
          // The task+turn capability lib/runner.ts minted for this turn
          // (lib/advanced-env/capabilities.ts), so the bridge's
          // change_environment_setting call can carry it as a header. Empty
          // when no turn is registered under this task id, which the internal
          // endpoint then refuses same as a mismatched one.
          CALANDRIA_ENV_EDIT_CAPABILITY: currentTurnCapability(task.id) || "",
        },
      },
    },
  };
}

// Reasoning preset -> codex model_reasoning_effort. null / unknown means
// inherit codex's default (no override, i.e. the preset's
// default_reasoning_level, "medium" on every current model).
//
// Every model preset in the bundled CLI supports exactly low|medium|high|xhigh.
// "minimal" still typechecks (the SDK type allows it) but the API 400s the
// whole turn ("tools cannot be used with reasoning.effort 'minimal'"), so it
// must never be sent: codex has no true "off", and "low" is its floor. The
// scale below mirrors the Claude driver's effort mapping (think -> medium,
// think_hard -> high, ultrathink -> xhigh) so a preset means the same thing on
// either agent. Exported for tests (tests/codexReasoning.test.ts).
export const EFFORT: Record<string, ModelReasoningEffort> = {
  off: "low",
  think: "medium",
  think_hard: "high",
  ultrathink: "xhigh",
};

function reasoningEffort(level: string | null): { modelReasoningEffort?: ModelReasoningEffort } {
  const e = level ? EFFORT[level] : undefined;
  return e ? { modelReasoningEffort: e } : {};
}

// What a permission mode means to Codex (sandbox, approval policy, reviewer,
// writable roots) is resolved in ./policy.ts, shared by both transports.

// Hosted gateway MCP servers (lib/gatewayMcp.ts) get every one of their tools
// auto-approved the instant they mount (calandriaMcpConfig's
// default_tools_approval_mode: "approve"): MCP calls are gated by Codex's own
// per-server approval mode, which approval_policy doesn't reach. Every mode
// but "plan" mounts them: plan runs read-only, and dangling a set of
// pre-approved write/network-capable tools there would contradict it.
// Exported for tests
// (tests/codexMcpBridge.test.ts). BerriAI/litellm#14846 recorded silent empty
// completions for gpt-5-codex plus a mounted MCP server; verify against the
// pinned LiteLLM and codex versions before relying on this in production.
export function gatewayMcpForPermission(
  project: Project,
  task: Task,
  permission: string | null
): Record<string, GatewayMcpCodexServer> {
  return resolveCodexMode(permission) === "plan" ? {} : gatewayMcpServersForCodex(project, task);
}

// ---------- approval-policy negotiation ----------
// Enterprise-managed Codex requirements can disallow the "never" policy this
// driver asks for. The CLI doesn't error; it warns ("Configured value for
// `approval_policy` is disallowed by requirements; falling back to required
// value UnlessTrusted") and downgrades to a policy that requires interactive
// approvals, which the exec transport cannot service: every non-allowlisted
// command is rejected and the task flails. That warning arrives as an error
// item on the first affected turn (mapped to a StreamEvent error by
// ./events.ts), so it's matched there, an instance-wide flag is persisted
// (same pattern as agent_auth_broken_<id> in ../connections.ts), and
// "on-request", the least-permissive policy that actually works
// non-interactively, is requested from then on. Managed users self-heal after
// one turn; everyone else keeps "never". This stays sticky: on-request is
// safe wherever never is, and re-probing would cost one broken turn per boot.

const APPROVAL_DOWNGRADE_KEY = "codex_approval_downgraded";

/** Record (once) that the CLI downgraded our approval policy. Exported for
 *  tests (tests/codexApproval.test.ts). */
export function noteApprovalDowngrade(errText: string): void {
  if (!isApprovalDowngrade(errText)) return;
  if (!getSetting(APPROVAL_DOWNGRADE_KEY)) setSetting(APPROVAL_DOWNGRADE_KEY, String(Date.now()));
}

// The approval-policy override sent to the CLI, or nothing when the instance
// opts to inherit ~/.codex/config.toml. "inherit" is an explicit "don't
// override", so the downgrade flag does not apply there either.
// See CODEX_APPROVAL_POLICY in lib/config.ts. Exported for tests.
export function approvalOverride(): { approvalPolicy?: ApprovalMode } {
  const p = neverAskPolicy(!!getSetting(APPROVAL_DOWNGRADE_KEY));
  return p ? { approvalPolicy: p as ApprovalMode } : {};
}

/** Whether the CLI has downgraded "never" on this instance (see above). */
const approvalDowngraded = (): boolean => !!getSetting(APPROVAL_DOWNGRADE_KEY);

/**
 * Run one user turn against Codex and yield stream events. Resumes the task's
 * existing thread when present; otherwise starts a fresh thread with the
 * project context prepended to the first prompt (codex has no system-prompt
 * append, so context seeds the opening message; resume turns rely on codex's
 * own thread persistence in ~/.codex/sessions).
 */
async function* runTurn(
  task: Task,
  project: Project,
  userText: string,
  abortController?: AbortController,
  _hooks?: TurnHooks,
  envInput?: AgentEnvironmentInput
): AsyncGenerator<StreamEvent> {
  let sessionId: string | null = task.session_id;
  // What the turn asks for: the task's own choice, else this agent's Settings
  // default ("default_model:<agent>"; agent-scoped only, since a model id names
  // one provider's catalog). Null means ask for nothing.
  // The env the CLI subprocess runs with: the server's, minus NODE_ENV, with
  // the project/task provider override laid over it and PORT repointed (see
  // lib/agentEnv.ts). Built first because the override also decides the
  // provider entry and the fallback model below. `base` falls back to
  // process.env when the runner supplied no snapshot (a direct test call).
  const env = resolvedAgentTurnEnv(project, task, "codex", envInput?.snapshot.env);
  // The six Codex knobs, resolved from this turn's snapshot instead of the
  // import-time lib/config.ts constants, so a saved advanced-setting reaches a
  // task turn on its next start. Falls back to the same constants when no
  // snapshot was captured, matching the resolver's own unset-value defaults
  // (lib/advanced-env/runtime.ts).
  const codex: CodexControls = envInput?.codex ?? {
    transport: CODEX_TRANSPORT,
    approvalPolicy: CODEX_APPROVAL_POLICY,
    writableRoots: CODEX_WRITABLE_ROOTS,
    externalSandbox: CODEX_EXTERNAL_SANDBOX,
    inheritMcp: CODEX_INHERIT_MCP,
    hookTrace: codexHookTrace(),
  };
  const local = codexProviderConfig(env);
  // Below the task's own choice and the agent's Settings default sits the
  // override's CODEX_MODEL: a local endpoint serves its own model names, and
  // with no choice at all the CLI would ask a local server for gpt-5.x.
  const chosen = task.model ?? getSetting(`default_model:${task.agent}`) ?? resolvedProviderDefaultModel(project, task, "codex") ?? local.model;
  // The model the turn effectively runs: that choice, else the CLI's default
  // (codex emits no model event of its own, so this resolved value is the best
  // truth available). It prices the cost estimate and is reported as a `model`
  // event so the badge and Insights provider panel populate. When nothing
  // chose, the model override below is still omitted so the CLI can pick, but
  // the resolution is no longer a guess about what it picks: ./catalog.ts
  // reads the same two files the CLI reads, ~/.codex/config.toml's `model`
  // and the top-`priority` entry of the account catalog, and only falls back
  // to the constant where the CLI falls back to its own embedded one.
  const model = resolveCodexModel(chosen);
  // Codex reports the thread's cumulative token counts on every turn.completed,
  // so a resumed thread starts from the baseline the last turn stored (see
  // events.ts). A fresh thread starts from zero.
  const state = newState(model, (task.session_id ? getThreadUsageCum<CodexCum>(task.session_id) : null) ?? ZERO_CUM, task.id);

  // Fallback (task choice -> agent-scoped app default -> legacy default ->
  // codex built-in), matching the Claude driver.
  const reasoning = task.reasoning ?? getSetting(`default_reasoning:${task.agent}`) ?? getSetting("default_reasoning");
  // The task's own choice, else this agent's Settings default. The unscoped
  // legacy default is NOT consulted: it was written when only Claude existed,
  // and a Claude "bypassPermissions" there would now read as full access here.
  const permission = task.permission_mode ?? getSetting(`default_permission_mode:${task.agent}`);
  // Prefer the task's isolated worktree; fall back to the shared repo path.
  const cwd = task.worktree_path || project.repo_path || process.cwd();
  const sandbox = task.sandbox_mode ?? getSetting("default_sandbox_mode:codex");
  const policy = codexRunPolicy(permission, cwd, {
    sandbox,
    downgraded: approvalDowngraded(),
    approvalPolicy: codex.approvalPolicy,
    writableRootsRaw: codex.writableRoots,
  });

  // Refuse a selected sandbox that the host cannot create before starting a
  // turn. Re-probed, so a host that has since been fixed is not locked out.
  const refusal = await sandboxRefusalChecked(policy.sandbox, codex.externalSandbox);
  if (refusal) {
    yield { type: "error", content: refusal };
    return;
  }

  const gatewayServers = gatewayMcpForPermission(project, task, permission);

  // Before spending anything on it, make the CLI confirm the mapping took. An
  // unknown `-c` override is inert to codex, so a release that moves the
  // config.toml schema drops the turn onto the built-in `openai` provider
  // (the user's paid ChatGPT login) while the header still shows the `local`
  // chip. Refuse instead (lib/agents/codex/providerCheck.ts). No-op on the
  // cloud path, which has no mapping to prove.
  // `bin` mirrors what the transports below are given: with CODEX_CLI_PATH set
  // every half drives the same file, and with it empty they fall back: the
  // SDK to the binary vendored in @openai/codex, the probe and the app-server
  // spawn to `codex` on PATH. Those are the same install in every shipped
  // configuration (the image installs the package globally, and
  // node_modules/.bin/codex is a shim onto that same vendored binary), and
  // the same equivalence auth.ts and mcp.ts already rely on. Pinning
  // CODEX_CLI_PATH removes that shipped-configuration assumption.
  const verdict = await verifyCodexProvider(local, { cwd, env, bin: CODEX_CLI_PATH || undefined });
  if (!verdict.ok) {
    yield { type: "error", content: verdict.message };
    return;
  }

  // The provider entry goes in as config rather than env: codex reads
  // `model_provider` from config.toml, never from the environment, and with
  // a ChatGPT login ignores OPENAI_BASE_URL outright (lib/agents/codex/provider.ts).
  const config = { ...calandriaMcpConfig(project, task, await inheritedServerOverrides(codex.inheritMcp), gatewayServers), ...local.config };

  // Chat attachments travel as "[Attached image: /abs/path]" (images) or
  // "[Attached file: /abs/path]" (any other type) marker lines in the message
  // text (lib/uploadTypes.ts; the files live outside the worktree, see
  // lib/uploads.ts). The bytes are not in the prompt: the nudge hands over a
  // staged path and leaves the how to the agent. Prompt-only, on both the
  // fresh and the resumed path: the persisted transcript keeps the bare
  // markers. Task-description attachments are covered by buildProjectContext().
  const message = hasAttachmentMarkers(userText) ? `${userText}\n\n${ATTACHMENT_NUDGE}` : userText;

  // Fresh session: seed the opening prompt with the project context (project
  // description, task framing, and carried summaries from prior generations).
  const prompt = (fresh: boolean) => (fresh ? `${buildProjectContext(project, task)}\n\n---\n\n${message}` : message);

  yield { type: "model", model };

  // Advance the thread's cumulative baseline the moment a turn's usage is
  // mapped, not at the end of the run: a crash (or a Stop) between here and
  // turn end would otherwise make the NEXT turn re-count everything this one
  // already billed. The session row exists by now: the runner persists it
  // when it consumes the `session` event yielded first.
  const persistBaseline = () => {
    if (!state.cumDirty) return;
    state.cumDirty = false;
    if (sessionId) setThreadUsageCum(sessionId, state.cum);
  };

  if (codex.transport === "app-server") {
    // Every configWarning the server pushes goes to both classifiers: one
    // decides whether the CLI downgraded the approval policy, the other
    // whether its sandbox is dead. A turn that ends without the second one
    // having fired is proof from a freshly spawned server that the sandbox
    // works, so it clears the flag automatically once a sysctl fix takes
    // effect, with no button required.
    let sandboxWarned = false;
    let sawSession = false;
    const onWarning = (text: string) => {
      noteApprovalDowngrade(text);
      if (noteCodexSandboxWarning(text)) sandboxWarned = true;
    };
    for await (const out of runAppServerTurn({
      task,
      project,
      cwd,
      env,
      config: config as ConfigObject,
      threadId: task.session_id,
      prompt,
      model: chosen,
      effort: reasoningEffort(reasoning).modelReasoningEffort,
      policy,
      codex,
      state,
      abort: abortController,
      onWarning,
      bin: CODEX_CLI_PATH || undefined,
    })) {
      if (out.type === "session") {
        sessionId = out.sessionId;
        sawSession = true;
      }
      if (out.type === "error") noteApprovalDowngrade(out.content);
      yield out;
      persistBaseline();
    }
    // A session id means the server handshook and opened a thread, which is
    // past the point its startup warnings arrive. Without that proof the turn
    // may have died before the server said anything, and silence from a server
    // that never spoke must not retract a warning that is still true.
    if (sawSession && !sandboxWarned) noteCodexSandboxHealthy();
    yield { type: "done", sessionId };
    return;
  }

  yield* runExecTurn({ task, project, cwd, env, config, chosen, reasoning, policy, codex, prompt, state, abortController, sessionId });
}

// The exec transport: `codex exec --experimental-json` through
// @openai/codex-sdk. Approval requests never reach the host, since the CLI
// rejects them itself, so the asking modes are sent the never-asking policy
// here and behave like acceptEdits; ./policy.ts's writable roots still apply
// via `--add-dir`, so commits work from a worktree under the sandbox.
async function* runExecTurn(a: {
  task: Task;
  project: Project;
  cwd: string;
  env: Record<string, string>;
  config: CodexOptions["config"];
  chosen: string | null;
  reasoning: string | null;
  policy: CodexRunPolicy;
  codex: CodexControls;
  prompt: (fresh: boolean) => string;
  state: ReturnType<typeof newState>;
  abortController?: AbortController;
  sessionId: string | null;
}): AsyncGenerator<StreamEvent> {
  const { task, policy, state, abortController } = a;
  let sessionId = a.sessionId;
  const asking = policy.mode === "auto" || policy.mode === "default";
  const approval = asking ? neverAskPolicy(approvalDowngraded(), a.codex.approvalPolicy) : policy.approval;
  const threadOptions: ThreadOptions = {
    workingDirectory: a.cwd,
    // Worktrees are git repos, but non-git projects and the cwd fallback may not
    // be, so skip the check to avoid a hard error on a missing repo.
    skipGitRepoCheck: true,
    sandboxMode: policy.sandbox as SandboxMode,
    ...(approval ? { approvalPolicy: approval as ApprovalMode } : {}),
    networkAccessEnabled: policy.network,
    ...(policy.writableRoots.length ? { additionalDirectories: policy.writableRoots } : {}),
    ...(a.chosen ? { model: a.chosen } : {}),
    ...reasoningEffort(a.reasoning),
  };

  const codex = new Codex({
    codexPathOverride: CODEX_CLI_PATH || undefined,
    config: a.config,
    env: a.env,
  });
  const thread = task.session_id ? codex.resumeThread(task.session_id, threadOptions) : codex.startThread(threadOptions);

  try {
    const { events } = await thread.runStreamed(a.prompt(!task.session_id), { signal: abortController?.signal });
    for await (const ev of events) {
      for (const out of mapThreadEvent(ev, state)) {
        if (out.type === "error") noteApprovalDowngrade(out.content);
        yield out;
      }
      if (state.cumDirty) {
        state.cumDirty = false;
        const id = thread.id ?? task.session_id;
        if (id) setThreadUsageCum(id, state.cum);
      }
    }
  } catch (err) {
    // A Stop (abort) kills the codex process, which surfaces here as a throw:
    // that's teardown, not an error. The partial transcript is already
    // persisted by the runner. Any other throw is a real failure.
    if (!abortController?.signal.aborted) {
      yield* mapCodexError(err, state);
    }
  }

  // thread.id is populated from the thread.started event (or was set verbatim on
  // resume); fall back to whatever was already held.
  sessionId = thread.id ?? sessionId;
  yield { type: "done", sessionId };
}

// ---------- one-shot helpers (no session, text in -> text out) ----------

// Runaway bounds for the one-shot helpers, the codex analog of the Claude
// driver's maxTurns (1 for the text-only summarize/recap, 40 for the
// repo-exploring draft). Codex has no turn/iteration knob, so this bounds the
// number of thread items (commands, file reads, reasoning blocks, …) the
// streamed run may start before it's aborted. Text-only prompts need ~2 items
// (reasoning + the reply); the explore bound is roomy because a draft run
// legitimately reads dozens of files.
const ONESHOT_MAX_ITEMS_TEXT = 20;
const ONESHOT_MAX_ITEMS_EXPLORE = 120;

// A minimal read-only agent loop, shared by the summarize/draft/recap helpers:
// no writes, no approvals, no network, and at most `maxItems` items before the
// run is cut off (returning whatever the agent had said by then). Any failure
// degrades to empty text (callers add their own "(no … produced)" fallback) so
// a failed helper turn never rejects into the recap/refresh jobs, mirroring the
// Claude driver. Usage received before an error or max-items abort is retained.
async function oneShot(
  project: Project,
  prompt: string,
  maxItems: number,
  opts?: OneShotOptions,
  mode: SandboxMode = "read-only",
): Promise<OneShotResult> {
  // Same MCP policy as a turn: the user's servers stay mounted by default, and
  // a CODEX_INHERIT_MCP=0 opt-out unmounts them here too, since a one-shot
  // mounts no Calandria bridge at all.
  const inherited = await inheritedServerOverrides();
  const codex = new Codex({
    codexPathOverride: CODEX_CLI_PATH || undefined,
    ...(Object.keys(inherited).length ? { config: { mcp_servers: inherited } } : {}),
  });
  // Same shape as a turn's (see runTurn): omit the override when nothing was
  // chosen, so the user's own ~/.codex/config.toml default still wins, but
  // resolve the reported model to the CLI default either way for pricing.
  const chosen = opts?.model || null;
  const thread = codex.startThread({
    workingDirectory: project.repo_path || process.cwd(),
    skipGitRepoCheck: true,
    sandboxMode: mode,
    ...(chosen ? { model: chosen } : {}),
    ...approvalOverride(),
    networkAccessEnabled: false,
  });
  const abort = new AbortController();
  let items = 0;
  // The last agent_message wins, the same semantics as the SDK's finalResponse.
  let finalResponse = "";
  let usage: TurnUsage | undefined;
  // The same resolution the pricing path already does: `chosen` is null when
  // no tier is set, and what the CLI then runs is its own default, which this
  // names rather than leaving the recorded row blank.
  const model = resolveCodexModel(chosen);
  const state = newState(model);
  try {
    const { events } = await thread.runStreamed(prompt, { signal: abort.signal });
    for await (const ev of events) {
      for (const mapped of mapThreadEvent(ev, state)) {
        if (mapped.type === "usage") usage = mapped.usage;
        if (mapped.type === "error") noteApprovalDowngrade(mapped.content);
      }
      if (ev.type === "turn.failed" || ev.type === "error") return { text: "", usage, model };
      if (ev.type === "item.started" && ++items > maxItems) {
        abort.abort(); // kills the codex process, keeping what's been gathered so far
        break;
      }
      if (ev.type === "item.completed" && ev.item.type === "agent_message") finalResponse = ev.item.text;
    }
  } catch {
    // Aborting above surfaces as a throw from the stream: that's the guard
    // firing, not a failure. A throw without this abort is a real error: degrade.
    if (!abort.signal.aborted) return { text: "", usage, model };
  }
  return { text: finalResponse.trim(), usage, model };
}

async function summarizeTranscript(transcript: string, project: Project, opts?: OneShotOptions): Promise<OneShotResult> {
  const result = await oneShot(
    project,
    `Summarize the following Codex session into a concise handoff note for a fresh session continuing the ` +
      `same task. Cover: what was done, the current state of the code, decisions made, and what remains. Be ` +
      `specific about files and follow-ups. Output only the note.\n\n=== TRANSCRIPT ===\n${transcript}`,
    ONESHOT_MAX_ITEMS_TEXT,
    opts
  );
  return { text: result.text || "(no summary produced)", usage: result.usage, model: result.model };
}

const CTX_OPEN = "<<<CONTEXT>>>";
const CTX_CLOSE = "<<<END_CONTEXT>>>";

async function draftProjectContext(project: Project, digest: string, opts?: OneShotOptions): Promise<OneShotResult> {
  const result = await oneShot(
    project,
    `You are refreshing the saved "project context" for the project "${project.name}". This context is prepended ` +
      `to every new session in this project, so it must get a fresh session up to speed fast and accurately reflect ` +
      `what the project IS NOW.\n\n` +
      `Explore the repository in your working directory (read key files, list the tree, grep for patterns, check ` +
      `package manifests and configs, skim the README and entry points). Then write the new context.\n\n` +
      `Cover, concisely: what the app does and its purpose; the tech stack and key dependencies; how the code is ` +
      `organized (the directories/modules that matter and what lives where); important conventions, patterns, and ` +
      `constraints; how to run/build/test it; and any other orientation a new contributor needs. Prefer concrete ` +
      `file paths over vague description. Be accurate: only state what you verified in the code.\n\n` +
      `Write the context as plain markdown (no code fences around the whole thing), tight and information-dense, ` +
      `~200–500 words. Wrap ONLY the final document between a line containing ${CTX_OPEN} and a line containing ` +
      `${CTX_CLOSE}.\n\n=== EXISTING SAVED CONTEXT (may be stale) ===\n${project.context || "(none)"}\n\n` +
      `=== RECENT ACTIVITY ===\n${digest || "(none)"}`,
    ONESHOT_MAX_ITEMS_EXPLORE,
    opts
  );
  const open = result.text.indexOf(CTX_OPEN);
  const close = result.text.lastIndexOf(CTX_CLOSE);
  let doc = open !== -1 && close > open ? result.text.slice(open + CTX_OPEN.length, close) : result.text;
  doc = doc.trim().replace(/^```(?:markdown|md)?\n([\s\S]*)\n```$/, "$1").trim();
  return { text: doc || "(no context produced)", usage: result.usage, model: result.model };
}

/**
 * "Refresh tag": the same read-only explore budget as the context draft, since
 * it is the same kind of run: read enough of the repo to judge a plan. Returns
 * the raw text for parseTagPlan(); the server, not this run, applies anything.
 */
async function planTagRefresh(project: Project, digest: string, opts?: OneShotOptions): Promise<OneShotResult> {
  return oneShot(project, buildTagRefreshPrompt(project, digest), ONESHOT_MAX_ITEMS_EXPLORE, opts);
}

async function summarizeProjectRecap(project: Project, digest: string, opts?: OneShotOptions): Promise<OneShotResult> {
  const result = await oneShot(
    project,
    `Write a very short "where I left off" recap for the project "${project.name}", shown when the user returns after ` +
      `time away. Output ONLY 2–4 terse markdown bullet points ("- " each), one line each, ideally under ~12 words. ` +
      `Be concrete about features, files, and tasks. No headings, no intro/outro, no next steps. Recap only what has ` +
      `already happened.\n\n=== PROJECT CONTEXT ===\n${project.context || "(none)"}\n\n=== RECENT ACTIVITY ===\n${digest}`,
    ONESHOT_MAX_ITEMS_TEXT,
    opts
  );
  return { text: result.text || "(no recap produced)", usage: result.usage, model: result.model };
}

/** The hooks configured for `cwd`, as `hooks/list` reports them. */
async function listHooks(cwd: string): Promise<AgentHookInventoryResult> {
  return listCodexHooks(cwd);
}

/**
 * Apply a batch of trust/enabled reviews. Re-reads the current inventory
 * first: trust is pinned to a hook's `currentHash`, which must come from the
 * definition as it reads right now rather than a hash the client sent, since
 * a client could otherwise ratify a definition it never saw. A key missing
 * from the current inventory, or a hook an administrator pinned (isManaged),
 * refuses the whole call rather than applying the edits it could.
 */
async function reviewHooks(cwd: string, reviews: AgentHookReview[]): Promise<{ ok: boolean; error?: string }> {
  const { inventory, error } = await listCodexHooks(cwd);
  if (error) return { ok: false, error };
  const byKey = new Map(allHooks(inventory ?? { scopes: [] }).map((h) => [h.key, h]));
  const edits: CodexConfigEdit[] = [];
  for (const review of reviews) {
    const hook = byKey.get(review.key);
    if (!hook) return { ok: false, error: `no such hook: ${review.key}` };
    if (hook.isManaged && (review.action === "trust" || review.action === "untrust")) {
      return { ok: false, error: `${review.key} is pinned by an administrator and cannot be reviewed` };
    }
    switch (review.action) {
      case "trust":
        edits.push(hookTrustEdit(hook));
        break;
      case "untrust":
        edits.push(hookUntrustEdit(hook));
        break;
      case "enable":
        edits.push(hookEnabledEdit(hook, true));
        break;
      case "disable":
        edits.push(hookEnabledEdit(hook, false));
        break;
    }
  }
  return writeCodexConfig(edits, cwd);
}

export const codexDriver: AgentDriver = {
  id: "codex",
  label: "Codex",
  // A getter, like the Claude driver's: the descriptor's context windows are
  // read from ~/.codex per call, so freezing one at module load would undo it.
  get capabilities() {
    return codexCapabilities();
  },
  runTurn,
  // The titlebar session/week meter. Unlike Claude's, nothing rides the turn
  // stream to feed it (the exec JSONL protocol carries no rate limits, see
  // ./planUsage.ts), so this is a floored read against `codex app-server`.
  planUsage: getCodexPlanUsage,
  summarizeTranscript,
  draftProjectContext,
  summarizeProjectRecap,
  planTagRefresh,
  // Auth delegates to lib/agents/codex/auth.ts (the headless `codex login
  // --device-auth` flow, `codex login status`, and a one-shot verify turn).
  authStatus: codexStatus,
  startLogin: startCodexLogin,
  getLogin: getCodexLogin,
  submitLoginCode: submitCodexCode,
  cancelLogin: cancelCodexLogin,
  verify: verifyCodexTurn,
  // Codex is the one shipped agent with a host-level sandbox of its own, so it
  // is the one that can have a working login and a dead sandbox at the same
  // time (lib/agents/codex/sandbox.ts).
  sandboxHealth: probeCodexSandbox,
  apiKey: codexApiKey,
  listHooks,
  reviewHooks,
};
