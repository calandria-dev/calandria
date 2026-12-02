// The coordinator's profile picture store: one file beside the database.
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { DB_DIR } from "@/lib/config";
import { getSetting } from "@/lib/store";
import {
  AVATAR_DIR,
  AVATAR_MAX_BYTES,
  clearCoordinatorAvatar,
  coordinatorAvatarFile,
  readCoordinatorAvatar,
  saveCoordinatorAvatar,
} from "@/lib/coordinatorAvatar";

afterEach(() => {
  clearCoordinatorAvatar();
});

const fileOf = (url: string) => url.slice("/api/coordinator/avatar/".length);

describe("coordinator avatar", () => {
  it("stores under the database directory", () => {
    expect(AVATAR_DIR.startsWith(DB_DIR)).toBe(true);
  });

  it("saves a file and reads it back with its content type", () => {
    const url = saveCoordinatorAvatar("me.png", "image/png", Buffer.from([1, 2, 3]));
    expect(url).toMatch(/^\/api\/coordinator\/avatar\/[A-Za-z0-9_-]+\.png$/);
    const got = readCoordinatorAvatar(fileOf(url));
    expect(got?.contentType).toBe("image/png");
    expect([...got!.bytes]).toEqual([1, 2, 3]);
    expect(coordinatorAvatarFile()).toBe(fileOf(url));
  });

  it("removes the previous file when a second picture is saved", () => {
    const first = fileOf(saveCoordinatorAvatar("a.png", "image/png", Buffer.from([1])));
    const second = fileOf(saveCoordinatorAvatar("b.png", "image/png", Buffer.from([2])));
    expect(second).not.toBe(first);
    expect(fs.existsSync(path.join(AVATAR_DIR, first))).toBe(false);
    expect(fs.existsSync(path.join(AVATAR_DIR, second))).toBe(true);
  });

  it("rejects non-image uploads", () => {
    expect(() => saveCoordinatorAvatar("x.svg", "text/html", Buffer.from("<svg/>"))).toThrow();
    expect(() => saveCoordinatorAvatar("x.svg", "image/svg+xml", Buffer.from("<svg/>"))).toThrow();
    expect(() => saveCoordinatorAvatar("x", "text/html", Buffer.from("<html>"))).toThrow();
  });

  it("rejects an empty buffer and an oversized one", () => {
    expect(() => saveCoordinatorAvatar("a.png", "image/png", Buffer.alloc(0))).toThrow();
    expect(() => saveCoordinatorAvatar("a.png", "image/png", Buffer.alloc(AVATAR_MAX_BYTES + 1))).toThrow();
    expect(coordinatorAvatarFile()).toBeNull();
  });

  it("returns null for names it did not mint", () => {
    expect(readCoordinatorAvatar("../x.png")).toBeNull();
    expect(readCoordinatorAvatar("a.b.png")).toBeNull();
    expect(readCoordinatorAvatar("nope.png")).toBeNull();
  });

  it("clear removes the file and the setting", () => {
    const file = fileOf(saveCoordinatorAvatar("a.png", "image/png", Buffer.from([9])));
    clearCoordinatorAvatar();
    expect(fs.existsSync(path.join(AVATAR_DIR, file))).toBe(false);
    expect(getSetting("coordinator_avatar")).toBeFalsy();
    expect(coordinatorAvatarFile()).toBeNull();
  });
});
