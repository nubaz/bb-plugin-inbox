import { describe, expect, it } from "vitest";
import { deriveInbox } from "./index.js";
import {
  makeSidebarThread,
  QUESTION,
  snapshot,
} from "./test-snapshot.js";

const START = 500;

/** A finished thread unopened since its attention. */
const finished = (latestAttentionAt: number, id = "thr_old") =>
  makeSidebarThread({
    id,
    latestAttentionAt,
    lastReadAt: 0,
  });

describe("deriveInbox: the Inbox starts at install (ADR 0010)", () => {
  it("makes no item for work finished before the Inbox started", () => {
    const view = deriveInbox(
      snapshot({
        threads: [
          finished(400),
          finished(START, "thr_at_start"),
          makeSidebarThread({ id: "thr_report", latestAttentionAt: 400 }),
        ],
        inboxStartedAt: START,
      }),
    );
    expect(view.newForYou).toEqual([]);
    expect(view.seen).toEqual([]);
  });

  it("makes the same thread an item once it finishes new work", () => {
    const view = deriveInbox(
      snapshot({
        threads: [finished(600)],
        inboxStartedAt: START,
      }),
    );
    expect(view.newForYou).toMatchObject([{ threadId: "thr_old", tier: "fyi" }]);
  });

  it("still shows an old thread that is Blocked on you or Broken", () => {
    const view = deriveInbox(
      snapshot({
        threads: [
          makeSidebarThread({ id: "thr_ask", hasPendingInteraction: true, latestAttentionAt: 100 }),
          makeSidebarThread({ id: "thr_err", status: "error", latestAttentionAt: 100 }),
        ],
        interactions: { thr_ask: QUESTION },
        inboxStartedAt: START,
      }),
    );
    expect(view.newForYou.map((i) => [i.threadId, i.tier])).toEqual([
      ["thr_ask", "blocked"],
      ["thr_err", "broken"],
    ]);
  });

  it("holds back FYI while the start time loads", () => {
    const view = deriveInbox(
      snapshot({
        threads: [
          finished(600),
          makeSidebarThread({ id: "thr_report", latestAttentionAt: 600 }),
          makeSidebarThread({ id: "thr_err", status: "error", latestAttentionAt: 600 }),
        ],
        inboxStartedAt: null,
      }),
    );
    expect(view.newForYou.map((i) => i.threadId)).toEqual(["thr_err"]);
  });
});
