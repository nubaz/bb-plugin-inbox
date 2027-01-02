// @vitest-environment jsdom

import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PluginThreadListProps } from "@get-bb/plugin-sdk/app";
import {
  loadPluginApp,
  renderSlot,
  type RenderSlotOptions,
} from "@get-bb/plugin-sdk/testing/app";
import { makePluginProject, makeSidebarThread } from "../model/fixtures.js";
import {
  flushPreferenceWritesForTest,
  resetPreferencesSyncForTest,
  setPreferencesMirrorStorageForTest,
} from "../preferences/preferences-sync.js";
import {
  defaultPreferences,
  PREFERENCES_CHANGED_CHANNEL,
  type PreferenceValues,
} from "../../shared/preferences.js";
import { signOffTag } from "../../shared/inbox-verification.js";

const app = await loadPluginApp(() => import("../../app"));
const registration = app.threadLists[0];
if (!registration) throw new Error("thread list slot not registered");

const THREADS = [
  makeSidebarThread({
    id: "thr_ask",
    projectId: "proj_app",
    title: "Grill: billing edge cases",
    hasPendingInteraction: true,
    latestAttentionAt: 30,
    lastReadAt: 0,
  }),
  makeSidebarThread({
    id: "thr_fail",
    projectId: "proj_app",
    title: "Regenerate OpenAPI client",
    status: "error",
    latestAttentionAt: 20,
    lastReadAt: 25,
  }),
  makeSidebarThread({
    id: "thr_run",
    projectId: "proj_app",
    title: "Bump eslint",
    status: "active",
    latestAttentionAt: 10,
  }),
  makeSidebarThread({
    id: "thr_done",
    projectId: "proj_app",
    title: "Add retry to webhook sender",
    latestAttentionAt: 15,
    lastReadAt: 0,
    environment: {
      id: "env_done",
      name: "env_done",
      branchName: "feat/retry",
      path: "/work/retry",
      isWorktree: true,
      providerId: null,
      workspaceDisplayKind: null,
    },
  }),
  makeSidebarThread({
    id: "thr_quiet",
    projectId: "proj_app",
    title: "Quiet thread",
    latestAttentionAt: 5,
    lastReadAt: 5,
  }),
];

const DONE_ROW = "Add retry to webhook sender: fyi";

function props(): PluginThreadListProps {
  return {
    activeThreadId: null,
    activeProjectId: null,
    isCompactViewport: true,
    onNavigate: vi.fn(),
    searchQuery: "",
  };
}

/** The server's Laters, as the plugin's keyed read answers them. */
type Rows = Record<string, Record<string, unknown>>;
type MarkInput = { threadId: string; client: string };

const keysOf = (input: unknown) => (input as { keys: string[] }).keys;

function signOffRpc(laters: Rows) {
  const read = (rows: Rows) => (input: unknown) =>
    Object.fromEntries(keysOf(input).map((key) => [key, rows[key] ?? null]));
  return {
    // Before every fixture's attention, so finished threads can be items.
    inboxStart: () => ({ startedAt: 0 }),
    laters: read(laters),
    // No turn-end verdicts stored: every finished turn is a report.
    turnEnds: read({}),
    later: vi.fn((input: unknown) => {
      const { threadId, client } = input as MarkInput;
      laters[threadId] = { threadId, laterAt: 1_000, client };
      return laters[threadId];
    }),
    unlater: vi.fn((input: unknown) => {
      delete laters[(input as { threadId: string }).threadId];
      return null;
    }),
  };
}

function renderList(
  preferences: Partial<PreferenceValues>,
  listProps = props(),
  options: RenderSlotOptions = {},
  signOffs = signOffRpc({}),
) {
  const setPreference = vi.fn((input: unknown) => input);
  const slot = renderSlot(registration, listProps, {
    sidebarThreads: {
      projects: [makePluginProject({ id: "proj_app", name: "App" })],
      sections: [],
      threads: THREADS,
    },
    rpc: {
      listPreferences: () => ({
        preferences: { ...defaultPreferences(), ...preferences },
      }),
      setPreference,
      ...signOffs,
    },
    sdk: {
      threads: {
        interactions: {
          list: async () => [
            {
              createdAt: 1,
              id: "int_1",
              providerId: "claude-code",
              providerRequestId: "req_1",
              providerThreadId: "pt_1",
              resolution: null,
              resolvedAt: null,
              status: "pending",
              statusReason: null,
              threadId: "thr_ask",
              turnId: "turn_1",
              payload: {
                kind: "user_question",
                questions: [
                  {
                    id: "q1",
                    prompt: "Charge on renewal or on signup?",
                    allowFreeText: true,
                    multiSelect: false,
                    required: true,
                  },
                ],
              },
            },
          ],
        },
      },
    },
    ...options,
  });
  return { slot, setPreference, signOffs };
}

afterEach(() => {
  cleanup();
  resetPreferencesSyncForTest();
  setPreferencesMirrorStorageForTest(undefined);
});

describe("Threads | Inbox tabs", () => {
  it("shows the Threads tab with the thread list, and the Inbox count", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList({ organizationMode: "chronological" });

    expect(await screen.findByRole("tab", { name: "Threads" })).toHaveProperty(
      "ariaSelected",
      "true",
    );
    await screen.findByText("Quiet thread");
    // New for you counts the unopened ask and report; the opened failure is Seen.
    expect(screen.getByRole("tab", { name: /Inbox/ }).textContent).toBe(
      "Inbox2",
    );
  });

  it("shows the Inbox tab: bands, words, and the running count", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList({ activeTab: "inbox" });

    const fresh = await screen.findByRole("region", { name: "New for you" });
    expect(
      within(fresh).getByRole("button", {
        name: "Grill: billing edge cases: answer",
      }),
    ).toBeTruthy();
    const seen = screen.getByRole("region", { name: "Seen" });
    expect(
      within(seen).getByRole("button", {
        name: "Regenerate OpenAPI client: failed",
      }),
    ).toBeTruthy();
    expect(screen.queryByText("Quiet thread")).toBeNull();
    expect(document.querySelector("[data-sidebar-thread-id]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /1\s*running/ }));
    expect(
      within(screen.getByRole("list", { name: "Running threads" })).getByText(
        "Bump eslint",
      ),
    ).toBeTruthy();
  });

  it("opens the thread in one tap, closes the drawer and marks it read", async () => {
    setPreferencesMirrorStorageForTest(null);
    const listProps = props();
    const markRead = vi.fn(async () => undefined as never);
    const { slot } = renderList({ activeTab: "inbox" }, listProps, {
      sdk: { threads: { markRead, interactions: { list: async () => [] } } },
    });

    fireEvent.click(await screen.findByRole("button", { name: DONE_ROW }));

    expect(slot.inspection.navigateCalls).toEqual([
      { method: "toThread", threadId: "thr_done" },
    ]);
    expect(listProps.onNavigate).toHaveBeenCalledOnce();
    expect(markRead).toHaveBeenCalledWith({ threadId: "thr_done" });
    for (const name of ["Verify", "Open", "Later"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
  });

  it("names what asks or broke, and leaves finished work to its dot", async () => {
    setPreferencesMirrorStorageForTest(null);
    renderList({ activeTab: "inbox" });
    const ask = await screen.findByRole("button", { name: "Grill: billing edge cases: answer" });
    expect(ask.textContent).toContain("answer");
    await waitFor(() => expect(ask.title).toBe("Asks: Charge on renewal or on signup?"));
    expect(screen.getByRole("button", { name: DONE_ROW }).textContent).not.toContain("fyi");
  });

  it("opens a running thread from the running count", async () => {
    setPreferencesMirrorStorageForTest(null);
    const listProps = props();
    const { slot } = renderList({ activeTab: "inbox" }, listProps);

    fireEvent.click(await screen.findByRole("button", { name: /1\s*running/ }));
    fireEvent.click(screen.getByRole("button", { name: "Bump eslint" }));

    expect(slot.inspection.navigateCalls).toEqual([
      { method: "toThread", threadId: "thr_run" },
    ]);
    expect(listProps.onNavigate).toHaveBeenCalledOnce();
  });

  it("stores the chosen tab as a synced preference", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { setPreference } = renderList({});

    fireEvent.click(await screen.findByRole("tab", { name: /Inbox/ }));
    await screen.findByRole("region", { name: "New for you" });
    await flushPreferenceWritesForTest();

    await waitFor(() =>
      expect(setPreference).toHaveBeenCalledWith(
        expect.objectContaining({ key: "activeTab", value: "inbox" }),
      ),
    );
  });

  it("follows a tab change made in another client", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { slot } = renderList({});
    await screen.findByText("Quiet thread");

    await slot.behavior.emitRealtime(PREFERENCES_CHANGED_CHANNEL, {
      key: "activeTab",
      value: "inbox",
      origin: "another-client",
    });

    await screen.findByRole("region", { name: "New for you" });
    expect(screen.queryByText("Quiet thread")).toBeNull();
  });
});

describe("Inbox: a row opened under the pointer", () => {
  it("keeps its place but reads as read at once, before the pointer leaves the list", async () => {
    setPreferencesMirrorStorageForTest(null);
    const done = THREADS.find((thread) => thread.id === "thr_done")!;
    const listProps = { ...props(), activeThreadId: "thr_done" };
    const { slot } = renderList({ activeTab: "inbox" }, listProps, {
      sdk: { threads: { interactions: { list: async () => [] } } },
      sidebarThreads: {
        projects: [makePluginProject({ id: "proj_app", name: "App" })],
        sections: [],
        threads: [{ ...done, lastReadAt: 20, isUnread: false }],
      },
    });
    await screen.findByRole("button", { name: DONE_ROW });
    expect(
      slot.container
        .querySelector('[data-inbox-item="thr_done"]')
        ?.getAttribute("data-inbox-unread"),
    ).toBe("false");
    expect(document.querySelector('[aria-label$=" new"]')).toBeNull();
  });
});

describe("Inbox: the row's menu", () => {
  const openMenu = async (name: string) => {
    fireEvent.contextMenu(await screen.findByRole("button", { name }));
  };

  it("puts an item in Later, naming the client", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { signOffs } = renderList({ activeTab: "inbox" });
    await openMenu(DONE_ROW);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Later" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: DONE_ROW })).toBeNull());
    expect(signOffs.later).toHaveBeenCalledWith({
      threadId: "thr_done",
      client: expect.stringMatching(/ · /),
    });
  });

  it("marks a read thread unread first, so Later has something to keep", async () => {
    setPreferencesMirrorStorageForTest(null);
    const markUnread = vi.fn(async () => undefined as never);
    const done = THREADS.find((thread) => thread.id === "thr_done")!;
    const { signOffs } = renderList(
      { activeTab: "inbox" },
      { ...props(), activeThreadId: "thr_done" },
      {
        sdk: { threads: { markUnread, interactions: { list: async () => [] } } },
        sidebarThreads: {
          projects: [makePluginProject({ id: "proj_app", name: "App" })],
          sections: [],
          threads: [{ ...done, lastReadAt: 20, isUnread: false }],
        },
      },
    );
    await openMenu(DONE_ROW);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Later" }));
    await waitFor(() => expect(signOffs.later).toHaveBeenCalledOnce());
    expect(markUnread).toHaveBeenCalledWith({ threadId: "thr_done" });
  });

  it("keeps Later items in a collapsed section and brings one back from its menu", async () => {
    setPreferencesMirrorStorageForTest(null);
    const { signOffs } = renderList(
      { activeTab: "inbox" },
      props(),
      {},
      signOffRpc({ thr_done: { threadId: "thr_done", laterAt: 1_000, client: "test" } }),
    );
    const section = await screen.findByRole("region", { name: "Later" });
    const toggle = within(section).getByRole("button", { name: /Later\s*1/ });
    expect(screen.queryByRole("button", { name: DONE_ROW })).toBeNull();
    fireEvent.click(toggle);
    await openMenu(DONE_ROW);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Move back to Inbox" }));

    await waitFor(() =>
      expect(screen.queryByRole("region", { name: "Later" })).toBeNull(),
    );
    expect(signOffs.unlater).toHaveBeenCalledWith({ threadId: "thr_done" });
    expect(screen.getByRole("button", { name: DONE_ROW })).toBeTruthy();
  });

  it("follows a Later made in another client", async () => {
    setPreferencesMirrorStorageForTest(null);
    const laters: Rows = {};
    const { slot } = renderList({ activeTab: "inbox" }, props(), {}, signOffRpc(laters));
    await screen.findByRole("button", { name: DONE_ROW });
    laters.thr_done = { threadId: "thr_done", laterAt: 1_000, client: "iPhone · browser" };
    await slot.behavior.experimental_invalidateRpc([signOffTag("thr_done")]);
    await waitFor(() => expect(screen.queryByRole("button", { name: DONE_ROW })).toBeNull());
  });
});
