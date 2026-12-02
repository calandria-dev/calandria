// The coordinator's profile picture: one image file beside the database,
// named by the `coordinator_avatar` setting. Replacing it writes a new
// uniquely named file and removes the old one, so the served URL changes and
// can be cached hard.

import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { DB_DIR } from "./config";
import { getSetting, setSetting } from "./store";
import { IMAGE_MIME_BY_EXT, isImageExt, uploadExtension } from "./uploadTypes";

export const AVATAR_DIR = path.join(DB_DIR, "coordinator-avatar");
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;

/** Server-minted names only: letters, digits, `_` and `-`, one dot, an image extension. */
const AVATAR_FILE = /^[A-Za-z0-9_-]+\.([a-z0-9]+)$/;

export function avatarContentType(file: string): string | null {
  const ext = AVATAR_FILE.exec(file)?.[1];
  return ext && isImageExt(ext) ? IMAGE_MIME_BY_EXT[ext] : null;
}

/** The stored file name, or null when no picture is set or its file is gone. */
export function coordinatorAvatarFile(): string | null {
  const file = getSetting("coordinator_avatar");
  if (!file || !avatarContentType(file)) return null;
  return fs.existsSync(path.join(AVATAR_DIR, file)) ? file : null;
}

export function coordinatorAvatarUrl(): string | null {
  const file = coordinatorAvatarFile();
  return file ? `/api/coordinator/avatar/${file}` : null;
}

function removeFile(file: string | null): void {
  if (!file || !avatarContentType(file)) return;
  try {
    fs.rmSync(path.join(AVATAR_DIR, file), { force: true });
  } catch {
    // A leftover file is harmless: nothing names it any more.
  }
}

/** Store a new picture and return its URL. Throws with a user-facing message on a bad file. */
export function saveCoordinatorAvatar(fileName: string, mimeType: string, bytes: Buffer): string {
  const ext = uploadExtension(fileName, mimeType);
  if (!isImageExt(ext)) throw new Error("Pick a PNG, JPEG, GIF or WebP image.");
  if (bytes.length === 0) throw new Error("That file is empty.");
  if (bytes.length > AVATAR_MAX_BYTES) throw new Error(`That image is over ${AVATAR_MAX_BYTES / 1024 / 1024} MB.`);
  const previous = getSetting("coordinator_avatar");
  const file = `${nanoid()}.${ext}`;
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
  fs.writeFileSync(path.join(AVATAR_DIR, file), bytes);
  setSetting("coordinator_avatar", file);
  removeFile(previous);
  return `/api/coordinator/avatar/${file}`;
}

export function clearCoordinatorAvatar(): void {
  removeFile(getSetting("coordinator_avatar"));
  setSetting("coordinator_avatar", null);
}

/** Read a picture for serving. Null for any name this module did not mint. */
export function readCoordinatorAvatar(file: string): { bytes: Buffer; contentType: string } | null {
  const contentType = avatarContentType(file);
  if (!contentType) return null;
  try {
    return { bytes: fs.readFileSync(path.join(AVATAR_DIR, file)), contentType };
  } catch {
    return null;
  }
}
