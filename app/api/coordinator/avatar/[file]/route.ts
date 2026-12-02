import { NextResponse } from "next/server";
import { readCoordinatorAvatar } from "@/lib/coordinatorAvatar";

export const dynamic = "force-dynamic";

/**
 * Serve the coordinator's profile picture. Auth: middleware. The name is
 * validated against the server-minted pattern before the filesystem is
 * touched, and only image types are served.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const found = readCoordinatorAvatar(file);
  if (!found) return NextResponse.json({ error: "not found" }, { status: 404 });
  return new Response(new Uint8Array(found.bytes), {
    headers: {
      "Content-Type": found.contentType,
      "X-Content-Type-Options": "nosniff",
      // Each upload gets a new name, so a response never goes stale.
      "Cache-Control": "private, max-age=31536000, immutable",
    },
  });
}
