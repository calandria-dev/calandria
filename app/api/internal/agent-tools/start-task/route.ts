import { NextResponse, type NextRequest } from "next/server";
import { getTask } from "@/lib/store";
import { startTaskForCoordinator } from "@/lib/coordinatorTools";
import { launchForCoordinator, deliverToTask } from "@/lib/coordinatorDelivery";
import { publish } from "@/lib/events";
import { attachSuggestionToCall } from "@/lib/suggestionCard";
import { logAgentToolArrival } from "@/lib/agentToolLog";

export const dynamic = "force-dynamic";

// Internal endpoint behind the `start_task` tool for the stdio MCP bridge
// (scripts/calandria-mcp.mjs), the same policy the Claude driver mounts
// in-process. Auth is the per-instance SERVICE_TOKEN (middleware.ts,
// isAgentToolPath). body.taskId is the CALLER, injected from
// CALANDRIA_TASK_ID and never a model-set field; every other field is the
// model's word. startTaskForCoordinator owns the policy and returns what to carry
// out: a launch, a delivery, or a filed suggestion to announce.
export async function POST(req: NextRequest) {
  let body: { taskId?: string; task?: string; project?: string; title?: string; description?: string; priority?: "hi" | "med" | "lo"; environment?: string; provider?: string; model?: string; reasoning?: "off" | "think" | "think_hard" | "ultrathink" | null };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  logAgentToolArrival("start_task", "bridge", body.taskId);

  const caller = body.taskId ? getTask(body.taskId) : undefined;
  if (!caller) return NextResponse.json({ error: "unknown task" }, { status: 404 });

  const r = startTaskForCoordinator(caller, body);
  if (r.isError) return NextResponse.json({ error: r.text }, { status: 400 });

  // Both run detached: a launch or delivery outlives this request, and a
  // failure is logged because the tool call has already been answered.
  if (r.launch) {
    void launchForCoordinator(r.launch).catch((err) => console.error("[start_task] launch failed:", err));
  }
  if (r.deliver) {
    void deliverToTask(r.deliver.taskId, r.deliver.text).catch((err) => console.error("[start_task] delivery failed:", err));
  }
  if (r.suggested) {
    const msgId = attachSuggestionToCall(caller.id, { taskId: r.suggested.taskId, projectId: r.suggested.projectId });
    publish(caller.id, {
      type: "suggested",
      title: r.suggested.title,
      projectId: r.suggested.projectId,
      taskId: r.suggested.taskId,
      ...(msgId ? { msgId } : {}),
    });
  }

  return NextResponse.json({ ok: true, text: r.text });
}
