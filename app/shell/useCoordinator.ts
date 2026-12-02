"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, jget, jsend } from "./api";
import type { CoordinatorInfo } from "./types";

/** Raised by useGlobalEvents for every task lifecycle event on the global feed. */
export const TASK_EVENT = "calandria:task-event";
/** Raised by useGlobalEvents when the coordinator's name, picture or mode changed in any tab. */
export const COORDINATOR_EVENT = "calandria:coordinator";

/**
 * The coordinator chat's identity and settings, plus an unread mark.
 *
 * Its chat is on screen when the shell's selected project is the coordinator's
 * own. A turn that ends while it is not sets `unread`, since the coordinator can speak with nobody
 * watching (a status update when a task it started finishes) and it raises no
 * "Needs you" entry of its own.
 */
export function useCoordinator(selProj: string | null) {
  const [coordinator, setCoordinator] = useState<CoordinatorInfo | null>(null);
  const [unread, setUnread] = useState(false);
  const selected = !!coordinator && selProj === coordinator.project_id;
  const selectedRef = useRef(selected);
  const idRef = useRef<string | null>(null);
  useEffect(() => { selectedRef.current = selected; if (selected) setUnread(false); }, [selected]);
  useEffect(() => { idRef.current = coordinator?.task.id ?? null; }, [coordinator]);

  /** Fetch (and on first call, create) the coordinator. Resolves null when the instance can't serve it. */
  const reload = useCallback(async (): Promise<CoordinatorInfo | null> => {
    try {
      const c = await jget<CoordinatorInfo>("/api/coordinator");
      setCoordinator(c);
      return c;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const onChanged = () => { void reload(); };
    const onTask = (e: Event) => {
      const d = (e as CustomEvent<{ taskId: string; event: string }>).detail;
      if (!d || d.taskId !== idRef.current || d.event !== "turn_end") return;
      if (!selectedRef.current) setUnread(true);
    };
    window.addEventListener(COORDINATOR_EVENT, onChanged);
    window.addEventListener(TASK_EVENT, onTask);
    return () => {
      window.removeEventListener(COORDINATOR_EVENT, onChanged);
      window.removeEventListener(TASK_EVENT, onTask);
    };
  }, [reload]);

  const rename = useCallback(async (name: string) => {
    setCoordinator(await jsend<CoordinatorInfo>("/api/coordinator", "PATCH", { name }));
  }, []);

  const setMode = useCallback(async (mode: CoordinatorInfo["mode"]) => {
    setCoordinator(await jsend<CoordinatorInfo>("/api/coordinator", "PATCH", { mode }));
  }, []);

  /** Upload a new profile picture. Rejects with the server's message on a bad file. */
  const uploadAvatar = useCallback(async (file: File) => {
    const form = new FormData();
    form.append("file", file);
    const res = await apiFetch("/api/coordinator/avatar", { method: "POST", body: form });
    const body = (await res.json().catch(() => ({}))) as { avatar?: string; error?: string };
    if (!res.ok || !body.avatar) throw new Error(body.error || "Upload failed.");
    setCoordinator((c) => (c ? { ...c, avatar: body.avatar! } : c));
  }, []);

  const removeAvatar = useCallback(async () => {
    await jsend("/api/coordinator/avatar", "DELETE");
    setCoordinator((c) => (c ? { ...c, avatar: null } : c));
  }, []);

  return { coordinator, selected, unread, reload, rename, setMode, uploadAvatar, removeAvatar };
}

export type CoordinatorApi = ReturnType<typeof useCoordinator>;
