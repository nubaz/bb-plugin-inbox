// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { getDefaultStore } from "jotai";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { makePluginProject } from "../model/fixtures.js";
import {
  resetPreferencesSyncForTest,
  setPreferencesMirrorStorageForTest,
} from "../preferences/preferences-sync.js";
import { defaultPreferences } from "../../shared/preferences.js";
import type { SearchHit } from "../../shared/thread-search.js";
import { searchTextAtom } from "./SearchPanel.js";

const app = await loadPluginApp(() => import("../../app"));
const registration = app.threadLists[0]!;

const hit = (threadId: string, extra: Partial<SearchHit>): SearchHit => ({
  threadId, title: threadId, projectId: "proj_app", archived: false, at: 1,
  match: "phrase", messageSeq: 7, snippet: [], ...extra,
});
const HITS = [
  hit("Exact", { snippet: [{ text: "so ", hit: false }, { text: "red car", hit: true }] }),
  hit("Loose", { match: "message", messageSeq: null, archived: true }),
];

function renderSearch(searchThreads: (input: unknown) => unknown = () => ({ hits: HITS, degraded: false })) {
  setPreferencesMirrorStorageForTest(null);
  const onNavigate = vi.fn();
  const rpc = vi.fn(searchThreads);
  const slot = renderSlot(
    registration,
    { activeThreadId: null, activeProjectId: null, isCompactViewport: false, onNavigate, searchQuery: "" },
    {
      sidebarThreads: {
        projects: [makePluginProject({ id: "proj_app", name: "App" })], sections: [], threads: [],
      },
      rpc: {
        listPreferences: () => ({ preferences: { ...defaultPreferences(), activeTab: "inbox" } }),
        setPreference: (input: unknown) => input,
        inboxStart: () => ({ startedAt: 0 }),
        verifications: () => ({}), laters: () => ({}), turnEnds: () => ({}),
        status: () => ({}), pullRequests: () => ({}),
        searchThreads: rpc,
      },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "Search threads" }));
  return { slot, rpc, onNavigate };
}
const type = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox"), { target: { value } });

afterEach(() => {
  cleanup();
  getDefaultStore().set(searchTextAtom, null);
  resetPreferencesSyncForTest();
  setPreferencesMirrorStorageForTest(undefined);
});

it("groups the exact phrase first, marks it, and opens at the message", async () => {
  const { slot, rpc, onNavigate } = renderSearch();
  type("red car");
  const exact = await screen.findByRole("region", { name: "Exact phrase" });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc.mock.calls[0]![0]).toEqual({ query: "red car" });
  expect(within(exact).getByText("red car").tagName).toBe("MARK");
  expect(screen.getAllByRole("region").map((group) => group.getAttribute("aria-label"))).toEqual([
    "Exact phrase", "All words in one message",
  ]);
  expect(screen.getByText("App · Archived")).toBeTruthy();
  fireEvent.click(screen.getByText("Exact"));
  expect(slot.inspection.navigateCalls).toMatchObject([{ method: "toThread", threadId: "Exact" }]);
  expect(onNavigate).toHaveBeenCalledOnce();
  // Still open, for a look at the next result.
  expect(screen.getByRole("searchbox")).toHaveProperty("value", "red car");
});

it("opens the first result on Enter and closes on Escape", async () => {
  const { slot } = renderSearch();
  type("red car");
  await screen.findByText("Exact");
  fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Enter" });
  expect(slot.inspection.navigateCalls).toMatchObject([{ threadId: "Exact" }]);
  fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" });
  expect(screen.queryByRole("searchbox")).toBeNull();
});

it("closes when a tab is chosen", () => {
  renderSearch();
  fireEvent.click(screen.getByRole("tab", { name: "Threads" }));
  expect(screen.queryByRole("searchbox", { name: "Search threads" })).toBeNull();
  expect(screen.getByRole("tab", { name: "Threads" }).getAttribute("aria-selected")).toBe("true");
});

it("says when nothing is found, and waits for two characters", async () => {
  const { rpc } = renderSearch(() => ({ hits: [], degraded: false }));
  type("r");
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(rpc).not.toHaveBeenCalled();
  type("red");
  await screen.findByText("Nothing found.");
});

it("says when only bb's own results are there", async () => {
  renderSearch(() => ({ hits: HITS, degraded: true }));
  type("red");
  expect((await screen.findByRole("status")).textContent).toContain("bb's own results");
});

it("offers another try after a failure", async () => {
  let fail = true;
  renderSearch(() => {
    if (fail) throw new Error("offline");
    return { hits: HITS, degraded: false };
  });
  type("red");
  await screen.findByRole("alert");
  fail = false;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await screen.findByText("Exact");
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
});
