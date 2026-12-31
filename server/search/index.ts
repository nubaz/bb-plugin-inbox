import { join } from "node:path";
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { threadSearchRpcContract, type SearchHit } from "../../shared/thread-search.js";
import { findThreads } from "./find.js";
import { parseQuery } from "./query.js";

export function registerThreadSearch(bb: BbPluginApi): void {
  const dbPath = join(bb.server.experimental_dataDir, "bb.db");
  bb.rpc.register(threadSearchRpcContract, {
    async searchThreads({ query }) {
      try {
        return { hits: findThreads(dbPath, parseQuery(query)), degraded: false };
      } catch (error) {
        bb.log.warn(`could not read bb's message index: ${String(error)}`);
        return { hits: await searchWithBb(bb, query), degraded: true };
      }
    },
  });
}

async function searchWithBb(bb: BbPluginApi, query: string): Promise<SearchHit[]> {
  const found = await bb.sdk.threads.search({ query, limitPerGroup: "50" });
  return [...found.active.results, ...found.archived.results].map(({ thread }) => ({
    threadId: thread.id,
    title: thread.title || thread.titleFallback || thread.id,
    projectId: thread.projectId,
    archived: thread.archivedAt !== null,
    at: thread.latestAttentionAt,
    match: "thread" as const,
    messageSeq: null,
    snippet: [],
  }));
}
