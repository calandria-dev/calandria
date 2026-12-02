// Calandria's tools mounted into a Claude turn over the stdio bridge instead of
// in-process: the escape hatch behind CALANDRIA_CLAUDE_TOOL_TRANSPORT=stdio
// (lib/config.ts). Pure data, so tests can read it without spawning anything.
//
// There are two transports because the in-process (`type: "sdk"`) server is the
// one the CLI cuts calls off on in resumed sessions; the measurement and the
// upstream report are in ../CLAUDE.md. This mounts the same
// scripts/calandria-mcp.mjs the Codex and Antigravity drivers spawn, whose tool
// calls POST to /api/internal/agent-tools/* and run the same lib/agentTools.ts
// logic the in-process handlers call directly.
//
// The env block matches the Codex driver's field for field
// (calandriaMcpConfig in ../codex/driver.ts), with one addition: see
// CALANDRIA_MCP_ASK_USER below. Keeping the two identical makes the bridge
// behave the same for Claude as it does for Codex.

import type { McpStdioServerConfig } from "@anthropic-ai/claude-agent-sdk";
import type { Project, Task } from "../../types";
import { AGENT_TOOL_TIMEOUT_MS, CALANDRIA_MCP_SCRIPT, INTERNAL_BASE_URL, ISSUE_REPO } from "../../config";
import { currentTurnCapability } from "../../advanced-env/capabilities";
import { isCoordinatorProject } from "../../coordinator";

/**
 * The `mcpServers.calandria` entry for one Claude turn, as a stdio server.
 *
 * `command` is the absolute node binary (process.execPath) so the spawn doesn't
 * depend on PATH surviving into the MCP subprocess, the same reasoning as the
 * other two drivers.
 */
export function calandriaBridgeServer(project: Project, task: Task): McpStdioServerConfig {
  return {
    type: "stdio",
    command: process.execPath,
    args: [CALANDRIA_MCP_SCRIPT],
    // The CLI's per-server cap, which the in-process transport has no way to
    // set (it is why AGENT_TOOL_TIMEOUT_MS exists at all). Set above the
    // bridge's own guard deadline, not at it, so the guard is always the one
    // that answers and the model gets a sentence naming the tool instead of the
    // CLI's own cut-off text. 0 means the operator disabled the bound, so there
    // is nothing to sit above and the CLI's own default stands.
    ...(AGENT_TOOL_TIMEOUT_MS > 0 ? { timeout: AGENT_TOOL_TIMEOUT_MS + 30_000 } : {}),
    // Never defer these behind tool search. The in-process server has no such
    // knob and is always loaded, so without this the escape hatch would change
    // which tools a turn can see as well as how they are carried. The cost is
    // that turn startup blocks until the server connects, capped by the CLI at
    // 5s.
    alwaysLoad: true,
    env: {
      CALANDRIA_TASK_ID: task.id,
      // "1" makes the bridge offer the coordinator tool set (scripts/calandria-mcp.mjs).
      CALANDRIA_COORDINATOR: isCoordinatorProject(project) ? "1" : "",
      CALANDRIA_PROJECT_ID: project.id,
      // Whether the bridge registers create_pr at all (scripts/calandria-mcp.mjs).
      // The in-process server gates on the same column.
      CALANDRIA_LANDING_MODE: project.landing_mode,
      // Same shape: whether the bridge registers report_issue at all. Empty
      // (CALANDRIA_ISSUE_REPO=off) leaves the tool absent rather than present
      // and refusing. This env block replaces the inherited environment, so
      // without the line the stdio transport would silently drop a tool the
      // in-process one offers.
      CALANDRIA_ISSUE_REPO: ISSUE_REPO,
      CALANDRIA_BASE_URL: INTERNAL_BASE_URL,
      SERVICE_TOKEN: process.env.SERVICE_TOKEN || "",
      // The bridge is plain Node and can't read lib/config.ts, and this env
      // block may replace the inherited environment, so every knob has to be
      // handed over explicitly or the bridged tool falls back to the built-in
      // default (lib/agentToolGuard.mjs).
      CALANDRIA_AGENT_TOOL_TIMEOUT_MS: String(AGENT_TOOL_TIMEOUT_MS),
      // The task+turn capability lib/runner.ts minted for this turn
      // (lib/advanced-env/capabilities.ts), so the bridge's
      // change_environment_setting call can carry it as a header. Empty when
      // no turn is registered under this task id, which the internal
      // endpoint then refuses same as a mismatched one.
      CALANDRIA_ENV_EDIT_CAPABILITY: currentTurnCapability(task.id) || "",
      // The one field the Codex entry doesn't set. Claude has AskUserQuestion of
      // its own, which the driver's PreToolUse hook already routes to the same
      // card through the same lib/asks.ts registry; offering ask_user beside it
      // would give one session two ways to ask and the transcript two kinds of
      // card for one question. Codex has no native ask, which is why the bridge
      // carries one for it.
      CALANDRIA_MCP_ASK_USER: "0",
    },
  };
}
