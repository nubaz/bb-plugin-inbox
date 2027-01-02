import { describe, expect, it } from "vitest";
import { deriveInbox } from "./index.js";
import { makeSidebarThread, snapshot } from "./test-snapshot.js";

describe("deriveInbox: FYI is cleared by opening (ADR 0011)", () => {
  const report = (lastReadAt: number | null, activeThreadId: string | null = null) =>
    deriveInbox(
      snapshot({
        activeThreadId,
        threads: [
          makeSidebarThread({
            id: "thr_r",
            latestAttentionAt: 100,
            lastReadAt,
          }),
        ],
      }),
    );

  it("shows an unopened report as FYI under New for you", () => {
    expect(report(null).newForYou).toMatchObject([
      { threadId: "thr_r", tier: "fyi", word: "fyi" },
    ]);
    expect(report(99).newForYou).toMatchObject([{ tier: "fyi" }]);
  });

  it("clears it once the thread was opened since it reported, never parking it in Seen", () => {
    for (const view of [report(100), report(150)]) {
      expect(view.newForYou).toEqual([]);
      expect(view.seen).toEqual([]);
    }
  });

  it("keeps it as a read, uncounted row while it's on screen, and drops it on leaving", () => {
    const onScreen = report(100, "thr_r");
    expect(onScreen.seen).toMatchObject([{ threadId: "thr_r", tier: "fyi" }]);
    expect(onScreen.newForYou).toEqual([]);
    expect(onScreen.tabCount).toBe(0);
    expect(report(100, "thr_other").seen).toEqual([]);
  });

  it("shows it as new again when it's marked unread while on screen", () => {
    expect(report(null, "thr_r").newForYou).toMatchObject([{ threadId: "thr_r" }]);
  });
});
