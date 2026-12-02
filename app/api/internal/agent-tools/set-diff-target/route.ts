import { NextResponse, type NextRequest } from "next/server";
import { getTask } from "@/lib/store";
import { setDiffTargetForAgent } from "@/lib/diffTarget";
import { logAgentToolArrival } from "@/lib/agentToolLog";

export const dynamic = "force-dynamic";

// Internal endpoint behind the `set_diff_target` tool for the stdio MCP bridge
// (scripts/calandria-mcp.mjs), the same tool the Claude driver mounts
// in-process. Auth is the per-instance SERVICE_TOKEN (middleware.ts,
// isAgentToolPath).
//
// body.taskId is the CALLER, CALANDRIA_TASK_ID from the bridge's env, and the
// only row this tool writes. body.path and body.base are the model's and are
// validated in lib/diffTarget.ts.
export async function POST(req: NextRequest) {
  let body: { taskId?: string; path?: unknown; base?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  logAgentToolArrival("set_diff_target", "bridge", body.taskId);

  const caller = body.taskId ? getTask(body.taskId) : undefined;
  if (!caller) return NextResponse.json({ error: "unknown task" }, { status: 404 });
  const path = typeof body.path === "string" ? body.path : "";
  const base = typeof body.base === "string" ? body.base : "";

  const { task, text } = await setDiffTargetForAgent(caller, path, base);
  if (!task) return NextResponse.json({ error: text }, { status: 400 });
  return NextResponse.json({ ok: true, id: task.id, diff_target_path: task.diff_target_path, text });
}
