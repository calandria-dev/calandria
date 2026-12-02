import { NextResponse } from "next/server";
import {
  COORDINATOR_NAME_MAX,
  coordinatorMode,
  coordinatorName,
  ensureCoordinator,
  ensureCoordinatorHome,
  refreshCoordinatorAgent,
  setCoordinatorMode,
  setCoordinatorName,
} from "@/lib/coordinator";
import { coordinatorAvatarUrl } from "@/lib/coordinatorAvatar";
import { publishGlobal } from "@/lib/events";
import { resolvedTaskProvider } from "@/lib/providers/resolve";
import { listTasks } from "@/lib/store";

export const dynamic = "force-dynamic";

/** The coordinator as the shell renders it: identity, mode, and its task row for the session pane. */
function payload() {
  const { project, task } = ensureCoordinator();
  ensureCoordinatorHome();
  refreshCoordinatorAgent();
  // listTasks carries the usage and tag columns the client's TaskRow expects.
  const row = listTasks(project.id).find((t) => t.id === task.id) ?? task;
  return {
    name: coordinatorName(),
    avatar: coordinatorAvatarUrl(),
    mode: coordinatorMode(),
    name_max: COORDINATOR_NAME_MAX,
    project_id: project.id,
    // Shaped like a row of GET /api/projects, so the shell can treat the
    // selected coordinator like a selected project.
    project: {
      ...project,
      name: coordinatorName(),
      task_count: 1,
      last_activity: row.updated_at,
      awaiting_count: 0,
      awaiting_count_exact: true,
      cost_usd: 0,
      unpriced_turns: 0,
      provider: resolvedTaskProvider(project, null, project.default_agent),
    },
    task: row,
  };
}

/** Auth: middleware. Creates the coordinator on first read. */
export async function GET() {
  return NextResponse.json(payload());
}

/** Rename the coordinator or change how much it may start on its own. */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { name?: unknown; mode?: unknown };
  ensureCoordinator();
  if (body.name !== undefined) {
    try {
      setCoordinatorName(String(body.name));
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    }
  }
  if (body.mode !== undefined) {
    if (body.mode !== "direct" && body.mode !== "confirm") {
      return NextResponse.json({ error: "mode must be direct or confirm" }, { status: 400 });
    }
    setCoordinatorMode(body.mode);
  }
  publishGlobal("", { type: "coordinator_changed" });
  return NextResponse.json(payload());
}
