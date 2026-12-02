// The part of the coordinator chat the browser and the server both read.
// Imports nothing, so the client bundle can take it.

/**
 * The first line of every message the server writes into the coordinator's
 * chat (lib/coordinatorDelivery.ts). The transcript matches it verbatim to
 * render the message as a status update, and the system prompt tells the
 * model the user did not type it.
 */
export const STATUS_UPDATE_MARKER = "[Calandria status update]";

/** The body of a status update without its marker line, or null for any other message. */
export function statusUpdateBody(content: string): string | null {
  if (!content.startsWith(STATUS_UPDATE_MARKER)) return null;
  return content.slice(STATUS_UPDATE_MARKER.length).replace(/^\s*\n/, "");
}
