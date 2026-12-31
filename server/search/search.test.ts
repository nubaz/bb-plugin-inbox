import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { SearchHit } from "../../shared/thread-search.js";
import { registerThreadSearch } from "./index.js";
import { parseQuery, phraseSnippet, wordsSnippet } from "./query.js";

const PHRASE = "Обновил файл и код в GitHub";
let dir: string;
let db: DatabaseSync;

// The parts of bb 0.52's tables that the search reads.
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "inbox-search-"));
  db = new DatabaseSync(join(dir, "bb.db"));
  db.exec(`
    CREATE TABLE threads (id TEXT PRIMARY KEY, project_id TEXT, title TEXT, title_fallback TEXT,
      visibility TEXT, archived_at INTEGER, deleted_at INTEGER, latest_attention_at INTEGER);
    CREATE TABLE thread_search_segments (id TEXT PRIMARY KEY, thread_id TEXT, source_kind TEXT,
      source_seq INTEGER, text TEXT);
    CREATE VIRTUAL TABLE thread_search_segments_fts USING fts5(text, tokenize = 'unicode61', prefix = '2 3');
    CREATE TRIGGER seg AFTER INSERT ON thread_search_segments BEGIN
      INSERT INTO thread_search_segments_fts (rowid, text) VALUES (new.rowid, new.text); END;`);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true });
});

function addThread(
  id: string,
  at: number,
  messages: string[],
  extra: { title?: string; visibility?: string; archivedAt?: number; deletedAt?: number } = {},
) {
  const title = extra.title ?? id;
  db.prepare("INSERT INTO threads VALUES (?, 'proj', ?, NULL, ?, ?, ?, ?)").run(
    id, title, extra.visibility ?? "visible", extra.archivedAt ?? null, extra.deletedAt ?? null, at,
  );
  const add = db.prepare("INSERT INTO thread_search_segments VALUES (?, ?, ?, ?, ?)");
  add.run(`${id}-t`, id, "title", null, title);
  messages.forEach((text, i) => add.run(`${id}-${i}`, id, "assistant_message", (i + 1) * 10, text));
}

async function search(query: string, dataDir = dir) {
  const { bb, harness } = createFakePluginHost({
    pluginId: "agent-inbox",
    dataDir,
    sdk: {
      threads: {
        search: async () => ({
          active: { results: [{ thread: {
            id: "thr_bb", title: "From bb", titleFallback: null, projectId: "proj",
            archivedAt: null, latestAttentionAt: 1,
          }, matches: [] }] },
          archived: { results: [] },
        }) as never,
      },
    },
  });
  registerThreadSearch(bb);
  return (await harness.behavior.callRpc("searchThreads", { query })) as {
    hits: SearchHit[];
    degraded: boolean;
  };
}
const ids = async (query: string) => (await search(query)).hits.map(({ threadId }) => threadId);

describe("searchThreads", () => {
  it("puts the exact phrase before newer threads that only have the words", async () => {
    addThread("spread", 90, ["Обновил файл", "код в GitHub и ещё"]);
    addThread("words", 80, ["код и файл в GitHub я обновил, то есть обновил GitHub"]);
    addThread("exact", 10, ["раньше", `Текст:\n${PHRASE}: после проверки`]);
    const { hits, degraded } = await search(PHRASE);
    expect(degraded).toBe(false);
    expect(hits.map(({ threadId, match }) => [threadId, match])).toEqual([
      ["exact", "phrase"],
      ["words", "message"],
    ]);
    expect(hits[0]!.messageSeq).toBe(20);
    expect(hits[0]!.snippet).toContainEqual({ text: PHRASE, hit: true });
  });

  it("offers threads with the words spread over them only when nothing is better", async () => {
    addThread("spread", 90, ["Обновил файл", "код в GitHub"]);
    addThread("part", 95, ["Обновил файл"]);
    const { hits } = await search("обновил github");
    expect(hits).toMatchObject([{ threadId: "spread", match: "thread", messageSeq: null }]);
  });

  it("finds the phrase whatever the case, line breaks and punctuation, and while typing", async () => {
    addThread("exact", 10, ["обновил ФАЙЛ\nи «код» в github"]);
    expect(await ids("Обновил файл и код в Gith")).toEqual(["exact"]);
  });

  it("takes quotes at their word", async () => {
    addThread("exact", 10, ["the red car"]);
    addThread("longer", 20, ["the red cars"]);
    addThread("words", 30, ["car: red, the"]);
    expect(await ids("“red car”")).toEqual(["exact"]);
    expect(await ids("red car")).toEqual(["longer", "exact", "words"]);
  });

  it("puts a title first, opens the newest message, and lists a thread once", async () => {
    addThread("message", 50, ["billing one", "billing two"]);
    addThread("titled", 10, ["billing"], { title: "The billing" });
    const { hits } = await search("billing");
    expect(hits.map(({ threadId, messageSeq }) => [threadId, messageSeq])).toEqual([
      ["titled", null],
      ["message", 20],
    ]);
  });

  it("marks archived threads and leaves out hidden and deleted ones", async () => {
    addThread("archived", 10, ["billing"], { archivedAt: 5 });
    addThread("child", 20, ["billing"], { visibility: "hidden" });
    addThread("deleted", 30, ["billing"], { deletedAt: 5 });
    const { hits } = await search("billing");
    expect(hits).toMatchObject([{ threadId: "archived", archived: true }]);
  });

  it("survives search syntax and a query without words", async () => {
    addThread("a", 10, ["foo AND bar"]);
    expect(await ids('foo" AND (bar*')).toEqual(["a"]);
    expect(await ids("NEAR(")).toEqual([]);
    expect(await ids("?!")).toEqual([]);
  });

  it("falls back to bb's search when the index can't be read", async () => {
    const { hits, degraded } = await search("billing", join(dir, "missing"));
    expect(degraded).toBe(true);
    expect(hits).toMatchObject([{ threadId: "thr_bb", match: "thread" }]);
  });
});

describe("snippets", () => {
  it("never marks a piece inside a word", () => {
    const parts = wordsSnippet("авиакод и код", parseQuery("и код"));
    expect(parts.filter(({ hit }) => hit).map(({ text }) => text)).toEqual(["и", "код"]);
  });

  it("shows the stretch with the most words", () => {
    const text = `red ${"x ".repeat(200)}car is red`;
    const parts = wordsSnippet(text, parseQuery("red car"));
    expect(parts.filter(({ hit }) => hit).map(({ text }) => text)).toEqual(["car", "red"]);
  });

  it("starts at a whole word", () => {
    const parts = phraseSnippet(`${"long ".repeat(20)}red car`, parseQuery("red car"));
    expect(parts.map(({ text }) => text).join("")).toMatch(/^…long /);
  });

  it("cuts around the phrase", () => {
    const parts = phraseSnippet(`${"a ".repeat(100)}red car${" b".repeat(200)}`, parseQuery("red car"));
    expect(parts[0]).toEqual({ text: "…", hit: false });
    expect(parts.at(-1)).toEqual({ text: "…", hit: false });
    expect(parts.map(({ text }) => text).join("").length).toBeLessThan(160);
  });
});
