// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginSidebarThread, PluginThreadListProps } from "@get-bb/plugin-sdk/app";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { makePluginProject, makeSidebarThread } from "../model/fixtures.js";
import {
  resetPreferencesSyncForTest,
  setPreferencesMirrorStorageForTest,
} from "../preferences/preferences-sync.js";
import { defaultPreferences } from "../../shared/preferences.js";

const app = await loadPluginApp(() => import("../../app"));
const registration = app.threadLists[0];
if (!registration) throw new Error("thread list slot not registered");

const PARENT = makeSidebarThread({
  id: "thr_parent",
  projectId: "proj_app",
  title: "Build billing",
  latestAttentionAt: 50,
  lastReadAt: 50,
});
const child = (id: string, title: string, overrides = {}) =>
  makeSidebarThread({
    id,
    projectId: "proj_app",
    title,
    parentThreadId: "thr_parent",
    latestAttentionAt: 100,
    lastReadAt: 0,
    ...overrides,
  });

const interaction = (threadId: string, payload: Record<string, unknown>) => ({
  createdAt: 1,
  id: `int_${threadId}`,
  providerId: "claude-code",
  providerRequestId: "req_1",
  providerThreadId: "pt_1",
  resolution: null,
  resolvedAt: null,
  status: "pending",
  statusReason: null,
  threadId,
  turnId: "turn_1",
  payload,
});
const PERMISSION_PAYLOAD = {
  kind: "approval",
  availableDecisions: ["allow_once", "deny"],
  reason: null,
  subject: { itemId: "i1", kind: "command", command: "npm run migrate", cwd: null, sessionGrant: null },
};

function props(): PluginThreadListProps {
  return {
    activeThreadId: null,
    activeProjectId: null,
    isCompactViewport: true,
    onNavigate: vi.fn(),
    searchQuery: "",
  };
}

function renderInbox(
  threads: PluginSidebarThread[],
  payloads: Record<string, Record<string, unknown>> = {},
  completions?: Record<string, number | null>,
  activeThreadId: string | null = null,
  showThreadStatus = false,
) {
  const markRead = vi.fn(async () => undefined as never);
  const output = vi.fn(async ({ threadId }: { threadId: string }) => ({
    output: `Report from ${threadId}`,
  }));
  const listEvents = vi.fn(async ({ threadId }: { threadId: string }) => {
    const at = completions ? completions[threadId] : threads.find((t) => t.id === threadId)!.latestAttentionAt;
    return (at == null ? [] : [{ type: "turn/completed", createdAt: at }]) as never;
  });
  const keysOf = (input: unknown) => (input as { keys: string[] }).keys;
  const none = (input: unknown) =>
    Object.fromEntries(keysOf(input).map((key) => [key, null]));
  const slot = renderSlot(registration, { ...props(), activeThreadId }, {
    sidebarThreads: {
      projects: [makePluginProject({ id: "proj_app", name: "App" })],
      sections: [],
      threads,
    },
    rpc: {
      listPreferences: () => ({
        preferences: { ...defaultPreferences(), activeTab: "inbox", showThreadStatus },
      }),
      setPreference: (input: unknown) => input,
      inboxStart: () => ({ startedAt: 0 }),
      laters: none,
      // No turn-end verdicts stored: every finished turn is a report.
      turnEnds: none,
    },
    sdk: {
      threads: {
        output,
        markRead,
        events: { list: listEvents },
        interactions: {
          list: async ({ threadId }: { threadId: string }) =>
            (payloads[threadId]
              ? [interaction(threadId, payloads[threadId])]
              : []) as never,
        },
      },
    },
  });
  return { slot, output, listEvents, markRead };
}

afterEach(() => {
  cleanup();
  resetPreferencesSyncForTest();
  setPreferencesMirrorStorageForTest(undefined);
});

describe("Inbox: a child's news on its parent's row", () => {
  it("folds children's reports into the parent's row, never their own rows, and opens the parent", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { slot, markRead } = renderInbox([
      PARENT,
      child("thr_r1", "Research: Stripe"),
      child("thr_r2", "Research: Paddle"),
    ]);
    const row = await screen.findByRole("button", { name: "Build billing: fyi" });
    expect(screen.queryByRole("button", { name: /^Research/ })).toBeNull();
    expect(row.title).toBe("2 helpers reported");

    fireEvent.click(row);
    expect(markRead).toHaveBeenCalledWith({ threadId: "thr_parent" });
    expect(slot.inspection.navigateCalls).toEqual([
      { method: "toThread", threadId: "thr_parent" },
    ]);
  });

  it("marks the parent read by itself when a report folds into the thread on screen", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { markRead, slot } = renderInbox([
      { ...PARENT, lastReadAt: 70 }, // Opened after report one at 60.
      child("thr_r1", "Research: Stripe", { latestAttentionAt: 1, updatedAt: 101 }),
    ], {}, { thr_r1: 100 }, "thr_parent");
    await waitFor(() => expect(markRead).toHaveBeenCalledWith({ threadId: "thr_parent" }));
    expect(slot.inspection.navigateCalls).toEqual([]);
  });

  it("leaves it new when another thread is on screen", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { markRead } = renderInbox([
      { ...PARENT, lastReadAt: 70 },
      child("thr_r1", "Research: Stripe", { latestAttentionAt: 1, updatedAt: 101 }),
    ], {}, { thr_r1: 100 }, "thr_elsewhere");
    await screen.findByRole("button", { name: "Build billing: fyi" });
    expect(markRead).not.toHaveBeenCalled();
  });

  it("reads authoritative completion events for child reports, never treating a newer sidebar updatedAt as a finish", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { listEvents } = renderInbox([
      PARENT,
      child("thr_r1", "Research: Stripe", { latestAttentionAt: 1, updatedAt: 150 }),
      child("thr_r2", "Renamed old research", { latestAttentionAt: 1, updatedAt: 200 }),
    ], {}, { thr_r1: 100, thr_r2: 1 });
    const row = await screen.findByRole("button", { name: "Build billing: fyi" });
    await waitFor(() => expect(row.title).toBe("1 helper reported"));
    expect(listEvents).toHaveBeenCalledWith(expect.objectContaining({
      threadId: "thr_r1", types: ["turn/completed"], order: "desc", limit: "1",
    }));
    expect(listEvents).not.toHaveBeenCalledWith(expect.objectContaining({ threadId: "thr_parent" }));
  });

  it("opens the waiting helper when the parent's row asks to approve", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { slot, markRead } = renderInbox(
      [PARENT, child("thr_perm", "Run migrations", { hasPendingInteraction: true })],
      { thr_perm: PERMISSION_PAYLOAD },
    );
    const row = await screen.findByRole("button", { name: "Build billing: approve" });
    expect(row.title).toBe("A helper waits on you: Wants to run npm run migrate");
    fireEvent.click(row);
    expect(slot.inspection.navigateCalls).toEqual([
      { method: "toThread", threadId: "thr_perm" },
    ]);
    expect(markRead).not.toHaveBeenCalledWith({ threadId: "thr_parent" });
  });
});

describe("Inbox: prompt cache icon", () => {
  const threads = [
    { ...PARENT, latestAttentionAt: 100, lastReadAt: 0 },
    makeSidebarThread({
      id: "thr_run",
      projectId: "proj_app",
      title: "Still working",
      status: "active",
    }),
  ];

  it("shows the Threads tab's icon column on items and running threads", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { slot } = renderInbox(threads, {}, undefined, null, true);
    await screen.findByRole("button", { name: /^Build billing:/ });
    const item = slot.container.querySelector('[data-inbox-item="thr_parent"]');
    expect(
      item?.querySelector('[data-thread-status-column="top"] [data-thread-row-metadata]'),
    ).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /running/ }));
    expect(
      screen
        .getByRole("list", { name: "Running threads" })
        .querySelector("[data-thread-status-column]"),
    ).not.toBeNull();
  });

  it("leaves the column out while the preference is off", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { slot } = renderInbox(threads);
    await screen.findByRole("button", { name: /^Build billing:/ });
    expect(slot.container.querySelector("[data-thread-status-column]")).toBeNull();
  });
});
