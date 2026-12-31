// Archived child threads that only agents worked in are set to hidden, so bb's
// search shows the threads the user knows. bb has no field for "the user's own", so a
// thread counts as his when it was ever seen without a parent (he may nest it
// later) or when he wrote to it himself. Hiding is undone on restore, and when
// a hidden thread runs again and turns out to be his.
import type { BbPluginApi } from "@get-bb/plugin-sdk";

const TOP_LEVEL_KEY = "children:seenTopLevel";
const HIDDEN_KEY = "children:hiddenByUs";
const LIST_PAGE = 200;
const EVENTS_PAGE = 100;

// The build scripts post outside a thread, so bb records their messages as the
// user's. Their threads carry these names: "4-1: build", "join: pre-review 6".
const SCRIPT_TITLE = /: (build|(pre-)?review \d+)$/;

interface Facts {
  id: string;
  title: string | null;
  parentThreadId: string | null;
  archivedAt: number | null;
  visibility: string;
}

function isOwnMessage(data: unknown): boolean {
  if (typeof data !== "object" || data === null) return false;
  const { source, initiator, senderThreadId } = data as Record<string, unknown>;
  // The first prompt ("spawn") carries the user even when an agent sent it.
  return source === "tell" && initiator === "user" && !senderThreadId;
}

export function registerChildThreads(bb: BbPluginApi): void {
  // One step at a time: both lists are read, changed and written back.
  let queue: Promise<void> = Promise.resolve();
  const run = (what: string, step: () => Promise<void>): Promise<void> => {
    queue = queue.then(step).catch((error) => {
      bb.log.warn(`child threads, ${what}: ${String(error)}`);
    });
    return queue;
  };

  const read = async (key: string) => new Set((await bb.storage.kv.get<string[]>(key)) ?? []);
  const write = (key: string, ids: Set<string>) => bb.storage.kv.set(key, [...ids]);

  async function userWrote(thread: Facts): Promise<boolean> {
    if (SCRIPT_TITLE.test(thread.title ?? "")) return false;
    let afterSeq = 0;
    for (;;) {
      const events = await bb.sdk.threads.events.list({
        threadId: thread.id,
        types: ["client/turn/requested"],
        order: "asc",
        limit: String(EVENTS_PAGE),
        afterSeq: String(afterSeq),
      });
      if (events.some((event) => isOwnMessage(event.data))) return true;
      if (events.length < EVENTS_PAGE) return false;
      afterSeq = Math.max(...events.map((event) => event.seq));
    }
  }

  async function hide(thread: Facts): Promise<void> {
    if (!thread.parentThreadId || thread.archivedAt === null) return;
    if (thread.visibility !== "visible") return;
    if ((await read(TOP_LEVEL_KEY)).has(thread.id) || (await userWrote(thread))) return;
    // Noted first: a hidden thread nobody remembers could not be brought back.
    const hidden = await read(HIDDEN_KEY);
    await write(HIDDEN_KEY, hidden.add(thread.id));
    await bb.sdk.threads.update({ threadId: thread.id, visibility: "hidden" });
  }

  async function show(threadId: string): Promise<void> {
    const hidden = await read(HIDDEN_KEY);
    if (!hidden.has(threadId)) return;
    await bb.sdk.threads.update({ threadId, visibility: "visible" });
    hidden.delete(threadId);
    await write(HIDDEN_KEY, hidden);
  }

  async function noteTopLevel(ids: string[]): Promise<void> {
    const seen = await read(TOP_LEVEL_KEY);
    const before = seen.size;
    for (const id of ids) seen.add(id);
    if (seen.size > before) await write(TOP_LEVEL_KEY, seen);
  }

  async function sweep(): Promise<void> {
    const threads: Facts[] = [];
    for (let offset = 0; ; offset += LIST_PAGE) {
      const page = await bb.sdk.threads.list({ limit: LIST_PAGE, offset });
      threads.push(...page);
      if (page.length < LIST_PAGE) break;
    }
    for (let offset = 0; ; offset += LIST_PAGE) {
      const page = await bb.sdk.threads.list({ archived: true, limit: LIST_PAGE, offset });
      threads.push(...page);
      if (page.length < LIST_PAGE) break;
    }
    await noteTopLevel(threads.filter((t) => !t.parentThreadId).map((t) => t.id));
    for (const thread of threads) await hide(thread);
  }

  bb.events.on("thread.created", ({ thread }) =>
    run("created", async () => {
      if (!thread.parentThreadId) await noteTopLevel([thread.id]);
    }),
  );
  bb.events.on("thread.archived", ({ thread }) => run("archived", () => hide(thread)));
  bb.events.on("thread.unarchived", ({ thread }) => run("restored", () => show(thread.id)));
  bb.events.on("thread.active", ({ thread }) =>
    run("active", async () => {
      if (thread.visibility === "hidden" && (await userWrote(thread))) await show(thread.id);
    }),
  );
  void run("start", sweep);
}
