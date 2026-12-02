import { NextResponse } from "next/server";
import { coordinatorCanAccess } from "@/lib/coordinator";
import { launchForCoordinator } from "@/lib/coordinatorDelivery";
import { publishGlobal } from "@/lib/events";
import { getProject, getTask, updateTask } from "@/lib/store";

export const dynamic = "force-dynamic";

/**
 * Start a task the coordinator filed, from its card in the coordinator chat.
 * The tray's own Start selects the task and so leaves the chat; this one
 * accepts the suggestion and launches its first turn server-side, and the
 * coordinator hears how it ended through the watch start_task armed.
 * Auth: middleware.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const task = getTask(id);
  if (!task) return NextResponse.json({ error: "not found" }, { status: 404 });
  const project = getProject(task.project_id);
  if (!coordinatorCanAccess(project)) {
    return NextResponse.json({ error: "That project is not available to the coordinator." }, { status: 403 });
  }
  if (task.started || task.running) return NextResponse.json({ ok: true, started: false });
  if (task.suggested) {
    // Withdrawn suggestions come back whole: status and reason clear together.
    updateTask(id, { suggested: 0, ...(task.status === "cancelled" ? { status: "not_started", withdrawn_reason: "" } : {}) });
    publishGlobal(id, { type: "task_edited" });
  }
  try {
    const started = await launchForCoordinator(id);
    if (!started) {
      return NextResponse.json({ error: "Couldn't start it. The task may be blocked, or its project has no working directory." }, { status: 409 });
    }
    return NextResponse.json({ ok: true, started: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
