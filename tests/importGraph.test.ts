// Pins the module-graph layering that keeps sync route entries working in the
// production build.
//
// The agent SDKs (@anthropic-ai/claude-agent-sdk, @openai/codex-sdk) are
// ESM-only serverExternalPackages, which Turbopack emits as async externals,
// and async-ness propagates to every transitive importer. A module compiled
// async but consumed by a route entry Turbopack compiled sync gets a pending
// Promise instead of its namespace, so every export reads back undefined at
// runtime.
//
// The fix is lib/agents/capabilities.ts: capability data without the SDKs.
// This test walks the static import graph from the low-level modules and fails
// if any path reaches an SDK again.

import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "..");
const FORBIDDEN = ["@anthropic-ai/claude-agent-sdk", "@openai/codex-sdk"];

// Modules that must stay SDK-free, and why:
const PINNED = [
  "lib/workCenter/types.ts", //  Work Center wire types; type-only
  "lib/workCenter/classify.ts", // the pure execution classifier and recent-result paging
  "lib/workCenter/execution.ts", // live execution registry + model-turn identity; store + abort + asks only, and the runner imports it
  "lib/workCenter/ids.ts", // attention source identities; pure
  "lib/workCenter/counts.ts", // visible counts and inlineDecision; pure
  "lib/workCenter/ciEvidence.ts", // CI check grouping and episode identity; pure, node:crypto only
  "lib/workCenter/proposals.ts", // SDK-free Advanced Settings proposal metadata; lib/advanced-env/proposals.ts registers into it
  "lib/workCenter/bridge.ts", // global-bus to sequence/work_center_changed relay; events + store only
  "lib/workCenter/snapshot.ts", // the attention adapters and snapshot assembly; store, asks, abort and registries only
  "lib/workCenter/reviewAdapter.ts", // the review attention source; review store only
  "lib/reviews/types.ts", //  review wire types, limits and canonical JSON; pure
  "lib/reviews/store.ts", //  review persistence and the submission transaction; db only
  "lib/reviews/artifacts.ts", // code pins and exact document capture; git, fs and db only
  "lib/reviews/read.ts", //  review read models and exact artifact reads
  "lib/reviews/submit.ts", // the submission service; task and repo locks, no runner or agent registry
  "lib/reviews/http.ts", //  review route error shaping
  "lib/reviews/guard.ts", // the required-review eligibility guard; db and review types only
  "lib/reviews/gate.ts", // async guard over the live checkout; review read model only
  "lib/reviews/withdraw.ts", // agent withdrawal; task lock and db only
  "lib/reviews/tool.ts", // agent-tool policy for submit/get/withdraw review
  "lib/reviews/actor.ts", // human actor resolution for decision routes; auth helpers only
  "lib/reviews/feedbackStore.ts", // durable feedback delivery state; db only, imported by lib/store.ts
  "lib/reviews/landing.ts", // landed-receipt minting for the landing routes and the PR poll; store and git only
  "lib/workCenter/notifyReceipts.ts", // notification claim/receipt tables; db only
  "lib/workCenter/compat.ts", // /api/needs-you and project-badge adapters over the snapshot
  "lib/agents/claude/executionObserver.ts", // folds native background events into an observation; pure
  "lib/codexSandbox.ts", // shared sandbox values for settings validation and the browser
  "lib/backgroundFetch.ts", // the per-project background fetch on the scheduler's ticker; store, config and git only
  "lib/coordinator.ts", // coordinator project, settings and watch registry; store, db and agent connections only
  "lib/coordinatorTools.ts", // coordinator tool policy; returns launches instead of performing them
  "lib/coordinatorPrompt.ts", // coordinator system prompt text; coordinator, store and config only
  "lib/store.ts", //     imported by nearly everything, so it must stay SDK-free
  "lib/services.ts", //  behind sync-compiled routes (grant, services-restore)
  "lib/db.ts",
  "lib/db-lock.mjs", //          the boot lock; server.js loads it in plain Node, before Next exists
  "lib/env.mjs", //              the CALANDRIA_*/ORCH_* alias reader; env-only, no imports, loaded by server.js in plain Node before Next exists
  "lib/log.mjs", //              the shared line emitter; zero imports, and BOTH plain-Node entrypoints load it before Next exists
  "lib/schema-version.mjs", //   the schema stamp + boot gate; better-sqlite3 + storage.mjs only, and server.js runs it before Next exists
  "lib/storage.mjs", //          where the db/worktrees live incl. the pre-rename fallback; fs + env only, and server.js reads it before Next exists
  "lib/agents/capabilities.ts", // capability data with no SDK imports, why this module exists
  "lib/agents/connections.ts", // connection state is ID lookups only, no driving
  "lib/agents/environmentRef.ts", // the suggest_task environment/model check; capability data plus connection state, no driving
  "lib/agents/detect.ts", //      host CLI and config-directory detection; fs + child_process only
  "lib/agentEnv.ts", //          the main-turn process env (issue #102); types-only, no driving
  "lib/agents/codex/catalog.ts", // ~/.codex models_cache.json + config.toml; node:fs only, and ./capabilities.ts reads it on the request path
  "lib/agents/gemini/catalog.ts", // cached agy models discovery shared by capability and provider reads
  "lib/agents/codex/provider.ts", // the override → codex config.toml mapping; pure data, tested without the SDK
  "lib/agents/codex/providerErrors.ts", // classify provider failures and retain diagnostics; pure, no SDK
  "lib/agents/codex/providerCheck.ts", // proves that mapping took by asking the CLI; subprocess + store, no SDK
  "lib/agents/codex/sandbox.ts", // the bubblewrap health verdict; classifier + a throwaway app-server spawn, no SDK
  "lib/modelEndpoint.ts",
  "lib/gatewayHealth.ts", //     what models a local endpoint reports; fetch + agentEnv + config, and GET /api/agents probes it on every load
  "lib/agentTools.ts", //        behind the internal agent-tools routes (stdio bridge)
  "lib/diffTarget.ts", //        set_diff_target policy + external diff; store, events and read-only git only
  "lib/diffTargetRepo.ts", //    the tracked repo's status, commit, merge and push; store + git, no driving
  "lib/externalMcp.ts", //      the external MCP endpoint's tool server (app/api/mcp); agentTools + runbookTools + the MCP server SDK, no driving
  "lib/agentToolLog.ts", //      the arrival/settle log line every agent-tool call gets; log.mjs only, no driving
  "lib/agentToolCutoff.ts", //   the bridge's cut-off report (issue #364); store + events + the .mjs guard, behind a sync-compiled route
  "lib/suggestionCard.ts", //    which transcript row a filed suggestion settles onto; store + types only, and the bridge's suggest-task route sits on it
  "lib/tagFilter.ts", //         pure any/all tag predicate shared by agent routes and the client
  "lib/issueReportCard.ts", //   which transcript row a report_issue call settles onto; store + types only, same shape of deal as suggestionCard.ts
  "lib/issueReports.ts", //      the report_issue policy (draft/search/file/comment); store + github + config only, reached from the internal agent-tools route
  "lib/tagContext.ts", //        the tag blocks buildProjectContext appends; store + types only
  "lib/taskMove.ts", //          behind both move routes; store + locks + bus, no driving
  "lib/baseBranch.ts", //        which branch a task is based on + the retarget policy; store + git + bus, no driving
  "lib/strandedWork.ts", //      whether a task's checkout still holds the only copy of its work; store + git + baseBranch, and update_task's done gate sits on it
  "lib/baseRewrite.ts", //     which sibling tasks a rewritten base orphaned + the flag; store + git + baseBranch + bus, no driving
  "lib/baseDrift.ts", //         the stale-base note a cut records for the opening turn; git + globalThis, no driving
  "lib/prMerge.ts", //          may this PR be squash-merged, and if not why not; pure types-only policy the client bundles alongside the route that enforces it
  "lib/prTools.ts", //          the commit/push/`gh pr create` both POST /api/tasks/[id]/pr and the create_pr tool run; store + git + github, no driving
  "lib/agentToolGuard.mjs", //  the loud-failure wrapper every agent tool answers through; zero imports, and scripts/calandria-mcp.mjs loads it in plain Node
  "lib/git.ts", //               every worktree/diff/merge/remote operation; subprocesses only, and baseBranch.ts sits on it
  "lib/permissions.ts", //       the tool-permission gate's policy, pure logic, no driving
  "lib/permissionPrompt.ts", //  the card BOTH drivers park on; that policy adds the store and the turn's queue to the line above, and nothing else
  "lib/advanced-env/capabilities.ts", // task+turn capability tokens and the mandatory-decision waiter permissionPrompt.ts parks a mandatory prompt on; a Map and node:crypto only
  "lib/settingsDrift.ts", //     the pre-turn settings gate; store + fs + the permission card's own policy, and which files it watches comes from the driver, not from here
  "lib/agentCommands.ts", //     which slash commands the menu offers, policy the client imports too
  "lib/binPath.ts", //           where a CLI is on disk + how to launch it on Windows; node:fs/node:path only
  "lib/processTree.ts", //       how to kill a spawned command's whole tree per platform; node:child_process only, and lib/services.ts sits on it
  "lib/secretFile.ts", //        how a persisted credential is locked to its owner on each platform; node:fs/node:os/node:path only
  "lib/advanced-env/store.ts", // the saved app/agent environment rows; fs + storage.mjs + secretFile + the pure catalog, behind sync-compiled settings routes
  "lib/advanced-env/browserAuth.ts", // the same-origin guard those routes sit on; the two auth .mjs boundary modules only
  "lib/advanced-env/runtime.ts", // pure agent-snapshot/Codex-resolver contracts; lib/config.ts + the bootstrap/catalog .mjs modules only, reached from lib/agents/types.ts
  "lib/advanced-env/proposals.ts", // the mutation-proposal service task 9's agent tool calls into; permissionPrompt + store + the pure catalog, and nanoid, no driving
  "lib/providers/types.ts", //   the provider registry: which environments a type serves, its policy mode, its config schema and its secret fields; zod only, and the client bundles it alongside the routes
  "lib/providers/rows.ts", //    the model_providers SQL over a caller's connection; better-sqlite3 + the registry, and lib/db.ts's init() reaches it through the seed
  "lib/providers/store.ts", //   the same CRUD on the shared connection; DB only, no driving, and lib/agents/connections.ts sits on it
  "lib/providers/seed.ts", //    first-boot provider rows from the env; reached from lib/db.ts's init(), so it must never grow an import that calls getDb()
  "lib/providers/families.ts", // automatic family/version placement; registry types only
  "lib/providers/catalog.ts", //  model source reads and picker-tree assembly behind sync route entries
  "lib/providers/present.ts", //  status + on-model count for a row, synchronous, no catalog probe
  "lib/providers/agentRef.ts", // provider-ref/model-policy resolution shared by suggest_task and the runbook tools
  "lib/providerSecrets.ts", //   every provider credential in one 0600 file; fs + secretFile only, and lib/db.ts loads the legacy gateway key from it at boot
  "lib/litellm-key.ts", //       the gateway key as the rest of the app asks for it; wrappers over the litellm row's key field, and lib/gatewayMcp.ts sits on it
  "lib/agents/codex/bin.ts", //  which `codex` to spawn; config + binPath, no driving
  "lib/worktreeFailure.ts", //   how a failed worktree prep is classified + its recovery notice, which the client imports to render the button
  "lib/usageReset.ts", //        which usage-window reset a queued start targets, which the client derives the button from
  "lib/planUsageRole.ts", //     weekly peak history and role inference; db + store only
  "lib/planScope.ts",//         which projects still run an agent on its own login; store + agentEnv only, no driving
  "lib/agents/claude/planUsage.ts", // plan-usage cache + fetch policy, fs/fetch only, no driving
  "lib/schedule/time.ts", //     pure wall-clock math, no DB, no SDK
  "lib/retention.ts", //         the scheduled prune of the unbounded tables; DB + fs only, no driving
  "lib/gatewayKeys.ts", //       per-task LiteLLM virtual key mint/delete/reconcile; store + fetch + config + retention, no driving; lib/runner.ts imports THIS, never the reverse
  "lib/gatewayMcp.ts", //        hosted LiteLLM gateway MCP servers: catalog probe + selection + the mcpServers a turn mounts; fetch + agentEnv + config only, no driving
  "app/api/projects/[id]/mcp-servers/route.ts", // the picker's catalog + trust-mint route, behind lib/gatewayMcp.ts and lib/permissions.ts only
  "lib/worktreeSweep.ts", //     the scheduled worktree reclaim + disk warning; store + git + locks, no driving
  "lib/uploads.ts", //           where chat attachments are staged + swept; node:fs + config only, and the worktree sweep sits on it
  "lib/uploadTypes.ts", //       what an attachment may be and is served as; zero imports, and the client bundles it alongside the routes that enforce it
  "lib/metrics.ts", //           the /metrics series; imported BY lib/runner.ts and by a route entry, so it must never reach an SDK itself
  "lib/schedule/store.ts", //    schedules + run ledger; DB only, no driving
  "lib/schedule/due.ts", //      fire/miss/skip adjudication; store + time math only
  "lib/runbooks/store.ts", //    saved task-launch presets; DB only, no driving
  "lib/runbookTools.ts", //      runbook agent-tool policy, behind the internal agent-tools routes
  "lib/runContext.ts", //        why a turn is running; a Map on globalThis, nothing more
  "lib/contextWindow.ts", //     the gauge's miss policy; pure, and the client bundles it
  "lib/turnInput.ts", //        the live turn's message channel; a Map on globalThis, nothing more
  "lib/turnActivity.ts", //     when each live turn last spoke + the idle mark; store + bus + abort/asks, no driving, and BOTH /api/events and the project GET read it
  "lib/idleNudge.ts", //       tells the model its own turn went quiet; reached from that sweep, so it inherits the same constraint
  "lib/notifications/notify.ts", //   composes notifications; store + bus only, no driving
  "lib/notifications/dispatcher.ts", // the bus subscriber behind /api/events
  "lib/push/store.ts", //         push subscriptions; DB only
  "lib/push/vapid.ts", //         VAPID keys + JWT; node:crypto + fs only
  "lib/push/encrypt.ts", //       RFC 8291 payload encryption; node:crypto only
  "lib/push/send.ts", //          the push channel notify.ts fans out to; fetch only
  "app/api/notifications/push/route.ts",
  "lib/collab.ts", //             document-collaboration packet; pure (jsdiff only), bundled for the client too
  "lib/localLink.ts", //          markdown file-link resolver; string-only, bundled for the client too
  "lib/worktreeFile.ts", //       the collaboration modal's worktree read guard; fs only
  "lib/paths.ts", //              case-folded path identity + EBUSY-tolerant rm; fs + path only, and lib/git.ts and lib/repoLock.ts both sit on it
  "app/api/settings/permissions/route.ts",
  "app/api/services/grant/route.ts",
  "app/api/instance/services-restore/route.ts",
  "app/api/instance/metrics/route.ts", // the scrape target; a "which agents are configured?" series later must use capabilities.ts
  "lib/updates/check.ts", // imported by the update routes and by the scheduler boot ping; needs only the database, the event bus and fetch
];

// Modules that MAY reach an SDK, but only ever through a dynamic `import()`.
//
// A different failure from the one above, with the same async externals.
// lib/runner.ts statically imports the driver registry, so it is an async
// module, and under Turbopack an async module's `namespaceObject` is a
// promise until its factory settles, so every static importer of it must be
// compiled async too. These two are launchers reached from ordinary route
// entries (PATCH /api/tasks/[id], the agent-edits route, the two internal
// agent-tools routes): a sync-compiled route entry reading every export of an
// async dependency back as undefined. So the requirement is PINNED's, no
// static path to an SDK, and the dynamic `await import("@/lib/runner")` is
// how a module that must launch turns still meets it. Turbopack's
// asyncModule resolves that promise with the populated namespace, so it never
// depends on propagation at all.
//
// lib/autoStart.ts must not import the driver registry statically: doing so
// closes a cycle back into the async graph:
//
//   autoStart → runner → agents/registry → agents/claude/driver → autoStart
//
// That stops Turbopack from propagating async-ness into autoStart along its
// static runner edge and breaks every auto-start launch in production while
// dev and vitest stay green. The driver takes the sweep as an injected
// callback instead (TurnHooks in lib/agents/types.ts), so no such cycle
// exists; the acyclicity test below is what keeps it that way.
const DYNAMIC_ONLY = [
  "lib/autoStart.ts", // launches turns, but its importers are sync route entries
  "lib/coordinatorDelivery.ts", // launches and delivers turns for the coordinator; its importers are sync route entries
  "lib/deferredStart.ts", // imports lib/autoStart statically and reaches the runner the same way
  // Reclaiming a landed task marks it done, and a non-terminal → terminal
  // transition has to release whatever was blocked on it, the same sweep the
  // user-facing PATCH and the agent tools run. That is the only edge out of
  // either module; both are otherwise store + git + bus.
  "lib/reclaim.ts",
  // lib/prState.ts hands a merged PR to it. What the two sync-compiled PR
  // routes depend on is that nothing here is statically async, which is
  // exactly what this list pins.
  "lib/prState.ts",
  // Request-changes feedback launches a turn on the submitting task. The
  // decision service imports it statically and it reaches the runner (and the
  // auto-start hooks) only through await import(), so the route entries that
  // import actions.ts stay sync-compiled.
  "lib/reviews/feedback.ts",
  "lib/reviews/actions.ts",
];

// The other half of the same rule, in the other direction: nothing the driver
// registry can reach, statically or dynamically, may import a launcher back.
// A dynamic edge counts too: Turbopack's cycle detection counts a dynamic
// `import()` back into a launcher and bails out of async-ness propagation on
// the strength of it. What a driver needs from a launcher is injected
// (lib/agents/types.ts's TurnHooks), never imported.
const LAUNCHERS = ["lib/runner.ts", "lib/autoStart.ts", "lib/deferredStart.ts", "lib/dispatch.ts"];

// import/export/require specifiers, coarse but sufficient for this repo's
// plain static imports.
const SPECIFIER_RE = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/g;
// The same set minus `import(`: what the module graph links at INIT time, which
// is the only edge async-ness propagates along.
const STATIC_SPECIFIER_RE = /(?:from\s+|require\s*\(\s*)["']([^"']+)["']/g;
const IMPORT_BARE_RE = /^\s*import\s+["']([^"']+)["']/gm;

/**
 * A repo-relative module id, always `/`-separated. `path.relative` gives
 * backslashes on Windows, and these strings are both map KEYS looked up with
 * the literals in PINNED/LAUNCHERS and the trails printed in failure messages,
 * so a platform-shaped separator would make every lookup miss.
 */
const relKey = (file: string) => path.relative(ROOT, file).split(path.sep).join("/");

function resolveLocal(fromFile: string, spec: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = path.join(ROOT, spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null; // bare package specifier
  for (const suffix of ["", ".ts", ".tsx", ".mjs", ".js", "/index.ts"]) {
    const candidate = base + suffix;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  }
  // An .mjs module documents its types with `import("./types.js")`, the
  // extension TypeScript wants in emitted JS for a sibling .ts module. The
  // file on disk is the .ts (or a .d.mts beside a .mjs), so map it back.
  if (base.endsWith(".js")) {
    for (const suffix of [".ts", ".d.mts", ".d.ts"]) {
      const candidate = base.slice(0, -".js".length) + suffix;
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    }
  }
  throw new Error(`unresolvable import "${spec}" from ${relKey(fromFile)}`);
}

/**
 * All bare-package deps reachable from `entry`, with one witness path each.
 * `staticOnly` drops dynamic `import()` edges, leaving the init-time graph.
 */
function reachablePackages(entry: string, staticOnly = false): Map<string, string[]> {
  const packages = new Map<string, string[]>();
  const seen = new Set<string>();
  const queue: { file: string; trail: string[] }[] = [{ file: path.join(ROOT, entry), trail: [entry] }];
  while (queue.length) {
    const { file, trail } = queue.shift()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const src = fs.readFileSync(file, "utf8");
    for (const re of [staticOnly ? STATIC_SPECIFIER_RE : SPECIFIER_RE, IMPORT_BARE_RE]) {
      re.lastIndex = 0;
      for (let m; (m = re.exec(src)); ) {
        const spec = m[1];
        const local = resolveLocal(file, spec);
        if (local) queue.push({ file: local, trail: [...trail, relKey(local)] });
        else if (!spec.startsWith("node:") && !packages.has(spec)) packages.set(spec, trail);
      }
    }
  }
  return packages;
}

/**
 * All repo-local modules reachable from `entry`, with one witness path each.
 * Dynamic `import()` edges are included; see LAUNCHERS.
 */
function reachableFiles(entry: string): Map<string, string[]> {
  const files = new Map<string, string[]>();
  const queue: { file: string; trail: string[] }[] = [{ file: path.join(ROOT, entry), trail: [entry] }];
  while (queue.length) {
    const { file, trail } = queue.shift()!;
    const rel = relKey(file);
    if (files.has(rel)) continue;
    files.set(rel, trail);
    const src = fs.readFileSync(file, "utf8");
    for (const re of [SPECIFIER_RE, IMPORT_BARE_RE]) {
      re.lastIndex = 0;
      for (let m; (m = re.exec(src)); ) {
        const local = resolveLocal(file, m[1]);
        if (local) queue.push({ file: local, trail: [...trail, relKey(local)] });
      }
    }
  }
  return files;
}

describe("import-graph layering (async-external poisoning)", () => {
  for (const entry of PINNED) {
    it(`${entry} never reaches an agent SDK`, () => {
      const packages = reachablePackages(entry);
      for (const sdk of FORBIDDEN) {
        const trail = packages.get(sdk);
        expect(
          trail,
          trail && `${entry} reaches ${sdk} via:\n  ${trail.join("\n  → ")}\n` +
            `ESM externals compile to async modules under Turbopack and break sync route entries. ` +
            `Import capability data from lib/agents/capabilities.ts instead of the driver registry.`
        ).toBeUndefined();
      }
    });
  }

  for (const entry of DYNAMIC_ONLY) {
    it(`${entry} reaches an agent SDK only through a dynamic import()`, () => {
      const staticPackages = reachablePackages(entry, true);
      for (const sdk of FORBIDDEN) {
        const trail = staticPackages.get(sdk);
        expect(
          trail,
          trail && `${entry} STATICALLY reaches ${sdk} via:\n  ${trail.join("\n  → ")}\n` +
            `Turbopack does not propagate async-ness into this module (it closes a cycle back ` +
            `through the driver registry), so a static import of an async module reads every ` +
            `export off a pending Promise. Reach lib/runner.ts with \`await import()\` instead.`
        ).toBeUndefined();
      }
      // …and the pin is not vacuous: it still reaches one dynamically.
      const all = reachablePackages(entry);
      expect(FORBIDDEN.some((sdk) => all.has(sdk))).toBe(true);
    });
  }

  it("no driver imports a turn launcher back (the cycle that killed auto-start)", () => {
    const reachable = reachableFiles("lib/agents/registry.ts");
    for (const launcher of LAUNCHERS) {
      const trail = reachable.get(launcher);
      expect(
        trail,
        trail && `lib/agents/registry.ts reaches ${launcher} via:\n  ${trail.join("\n  → ")}\n` +
          `That closes a cycle back into the async graph. A dynamic import() hides the symptom, ` +
          `not the cycle. Take what you need as an injected callback (TurnHooks in ` +
          `lib/agents/types.ts), the way the driver's tool callbacks report a cleared blocker.`
      ).toBeUndefined();
    }
    // Not vacuous: the walker really does traverse the drivers behind the registry.
    expect(reachable.has("lib/agents/claude/driver.ts")).toBe(true);
  });

  it("the walker itself sees the SDKs where they ARE used (sanity)", () => {
    const packages = reachablePackages("lib/agents/registry.ts");
    for (const sdk of FORBIDDEN) expect(packages.has(sdk)).toBe(true);
  });
});
