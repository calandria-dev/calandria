import { NextResponse } from "next/server";
import { ensureNotifier } from "@/lib/notifications/dispatcher";
import { ensureCoordinatorWatcher } from "@/lib/coordinatorDelivery";
import { startPrPolling } from "@/lib/prState";
import { startUpdateChecker } from "@/lib/updates/check";

export const dynamic = "force-dynamic";

// Boot trigger for the schedule ticker. server.js pings this over loopback
// right after listen (with the service token, mirroring the health probes and
// the services restore) so schedules fire with the server running, a run at
// 08:30 with nobody logged in.
//
// Idempotent: startScheduler() is guarded on globalThis, so re-pinging (or a
// user request beating the ping) is safe.
//
// This route is kept separate from /api/instance/services-restore, which is
// PINNED SDK-free by tests/importGraph.test.ts (whose walker follows dynamic
// import() too); the scheduler reaches lib/runner.ts and therefore both agent
// SDKs. An instrumentation.ts hook would be the idiomatic home but breaks
// Turbopack dev on better-sqlite3, same as documented on the services-restore
// route.
//
// lib/scheduler is imported dynamically for the reason spelled out on that
// route: its graph reaches the ESM agent-SDK externals, which Turbopack
// compiles as async modules, and a static namespace import can be read back
// before the async factory resolves.
export async function POST() {
  // The notification bus subscriber rides the same boot ping: Web Push has to
  // reach a phone when no tab is open, and the subscriber is otherwise only
  // attached by the first GET /api/events, i.e. by a tab. Idempotent too.
  ensureNotifier();
  // Reports a watched task's finished turn into the coordinator chat.
  ensureCoordinatorWatcher();
  const { startScheduler, schedulerHealth } = await import("@/lib/scheduler");
  startScheduler();
  // The queued-start sweep (lib/deferredStart.ts) rides the same ping: a task
  // queued for the 3am usage reset has to launch with the server running, no
  // tab open. Not gated by CALANDRIA_SCHEDULER, since it isn't a schedule.
  const { startDeferredStartTicker } = await import("@/lib/deferredStart");
  startDeferredStartTicker();
  // The PR-state sweep rides the same ping so an instance that restarts with
  // open PRs starts watching them again without waiting for someone to open a
  // task. Statically imported, unlike the two above: lib/prState.ts is
  // SDK-free (PINNED), so there is no async-module hazard to dodge. It starts
  // nothing when no task has an open PR.
  startPrPolling();
  // The release check rides the same ping too, so a browser tab never has to
  // ask github.com and the pill is there on the first page load. Statically
  // imported for the same reason as the sweep above: lib/updates/check.ts is
  // SDK-free (PINNED). It starts nothing when the check is turned off.
  startUpdateChecker();
  return NextResponse.json({ ok: true, ...schedulerHealth() });
}

export async function GET() {
  const { schedulerHealth } = await import("@/lib/scheduler");
  return NextResponse.json(schedulerHealth());
}
