import { NextResponse } from "next/server";
import { ensureCoordinator } from "@/lib/coordinator";
import { AVATAR_MAX_BYTES, clearCoordinatorAvatar, saveCoordinatorAvatar } from "@/lib/coordinatorAvatar";
import { publishGlobal } from "@/lib/events";

export const dynamic = "force-dynamic";

/** Replace the coordinator's profile picture. Multipart, one `file` field. Auth: middleware. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "no file" }, { status: 400 });
  if (file.size > AVATAR_MAX_BYTES) return NextResponse.json({ error: `That image is over ${AVATAR_MAX_BYTES / 1024 / 1024} MB.` }, { status: 413 });
  ensureCoordinator();
  try {
    const avatar = saveCoordinatorAvatar(file.name, file.type, Buffer.from(await file.arrayBuffer()));
    publishGlobal("", { type: "coordinator_changed" });
    return NextResponse.json({ avatar });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}

/** Remove the picture; the sidebar falls back to the coordinator's initial. */
export async function DELETE() {
  clearCoordinatorAvatar();
  publishGlobal("", { type: "coordinator_changed" });
  return NextResponse.json({ avatar: null });
}
