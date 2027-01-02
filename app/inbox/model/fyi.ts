// FYI: finished work. Opening the thread clears it (ADR 0011).
import type { PluginSidebarThread } from "@get-bb/plugin-sdk/app";
import { item, type InboxSnapshot, type Outcome } from "./types.js";

/**
 * Runs last, so the thread has finished and asks nothing. Once opened it stays
 * as a read row while it's on screen, so it can still be marked unread or put
 * in Later, and goes when the human moves to another thread.
 */
export function fyi(
  thread: PluginSidebarThread,
  { activeThreadId }: InboxSnapshot,
): Outcome | null {
  const opened = (thread.lastReadAt ?? 0) >= thread.latestAttentionAt;
  if (opened && thread.id !== activeThreadId) return { kind: "none" };
  return item({ tier: "fyi", word: "fyi", reason: "Finished" });
}
