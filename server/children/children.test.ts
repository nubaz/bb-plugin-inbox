import { createFakePluginHost, makeThreadResponse } from "@get-bb/plugin-sdk/testing";
import { expect, it, vi } from "vitest";
import { registerChildThreads } from "./index.js";

type Thread = ReturnType<typeof makeThreadResponse>;
const child = (id: string, more: Partial<Thread> = {}) =>
  makeThreadResponse({ id, title: id, parentThreadId: "thr_top", archivedAt: 5, ...more });

const message = (over: Record<string, unknown> = {}) => ({
  seq: 1,
  type: "client/turn/requested",
  data: { source: "tell", initiator: "user", senderThreadId: null, ...over },
});

async function start(threads: Thread[], events: Record<string, unknown[]> = {}) {
  const state = new Map(threads.map((thread) => [thread.id, { ...thread }]));
  const update = vi.fn(async ({ threadId, visibility }: { threadId: string; visibility?: string }) => {
    const thread = state.get(threadId)!;
    Object.assign(thread, { visibility });
    return thread as never;
  });
  const { bb, harness } = createFakePluginHost({
    pluginId: "inbox",
    sdk: {
      threads: {
        list: async (args?: { archived?: boolean; offset?: number }) =>
          args?.offset
            ? []
            : [...state.values()].filter(
                (t) => t.visibility === "visible" && (t.archivedAt !== null) === Boolean(args?.archived),
              ),
        update,
        events: { list: async ({ threadId }: { threadId: string }) => (events[threadId] ?? []) as never },
      },
    },
  });
  registerChildThreads(bb);
  // An event waits behind the start sweep, so after it the sweep is over.
  const emit = (name: "thread.created" | "thread.archived" | "thread.unarchived" | "thread.active", id: string) =>
    harness.behavior.emitThreadEvent(name, { thread: { ...state.get(id)! } });
  const seen = (id: string) => state.get(id)!.visibility;
  return { state, emit, seen, update };
}

it("hides archived children of agents and leaves the user's threads alone", async () => {
  const host = await start(
    [
      makeThreadResponse({ id: "thr_top", archivedAt: 5 }),
      child("thr_agent"),
      child("thr_running", { archivedAt: null }),
      child("thr_wrote"),
      child("thr_told"),
      child("thr_script", { title: "4-1: build" }),
      child("thr_spawned"),
    ],
    {
      thr_wrote: [message()],
      thr_told: [message({ initiator: "agent", senderThreadId: "thr_top" })],
      thr_script: [message()],
      thr_spawned: [message({ source: "spawn" })],
    },
  );
  await host.emit("thread.created", "thr_top");

  for (const id of ["thr_agent", "thr_told", "thr_script", "thr_spawned"]) {
    expect(host.seen(id)).toBe("hidden");
  }
  for (const id of ["thr_top", "thr_running", "thr_wrote"]) {
    expect(host.seen(id)).toBe("visible");
  }
});

it("keeps a thread that began on its own and was nested later", async () => {
  const host = await start([makeThreadResponse({ id: "thr_mine", archivedAt: null })]);
  await host.emit("thread.created", "thr_mine");
  Object.assign(host.state.get("thr_mine")!, { parentThreadId: "thr_top", archivedAt: 9 });
  await host.emit("thread.archived", "thr_mine");
  expect(host.seen("thr_mine")).toBe("visible");
});

it("shows a hidden thread again after a restore, and only its own", async () => {
  const host = await start([child("thr_agent"), child("thr_worker", { visibility: "hidden" })]);
  await host.emit("thread.unarchived", "thr_agent");
  await host.emit("thread.unarchived", "thr_worker");
  expect(host.seen("thr_agent")).toBe("visible");
  expect(host.seen("thr_worker")).toBe("hidden");
});

it("shows a hidden thread once the user writes to it", async () => {
  const events: Record<string, unknown[]> = {};
  const host = await start([child("thr_agent")], events);
  await host.emit("thread.active", "thr_agent");
  expect(host.seen("thr_agent")).toBe("hidden");
  events.thr_agent = [message()];
  await host.emit("thread.active", "thr_agent");
  expect(host.seen("thr_agent")).toBe("visible");
});
