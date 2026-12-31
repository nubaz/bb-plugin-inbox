// The sidebar's thread search: exact phrase first (docs/thread-search.md).
import { defineRpcContract } from "@get-bb/plugin-sdk";
import { z } from "zod";

export const SEARCH_MIN_CHARS = 2;
export const SEARCH_MAX_CHARS = 500;

const snippetPartSchema = z.object({ text: z.string(), hit: z.boolean() }).strict();

const searchHitSchema = z
  .object({
    threadId: z.string(),
    title: z.string(),
    projectId: z.string(),
    archived: z.boolean(),
    at: z.number(),
    /**
     * phrase: the words stand together, in order. message: one message has
     * them all. thread: they are spread over the thread.
     */
    match: z.enum(["phrase", "message", "thread"]),
    /** The message to open at; null for a title or a spread match. */
    messageSeq: z.number().int().nonnegative().nullable(),
    snippet: z.array(snippetPartSchema),
  })
  .strict();

export type SnippetPart = z.infer<typeof snippetPartSchema>;
export type SearchHit = z.infer<typeof searchHitSchema>;

export const threadSearchRpcContract = defineRpcContract({
  searchThreads: {
    input: z.object({ query: z.string().max(SEARCH_MAX_CHARS) }).strict(),
    output: z
      .object({
        hits: z.array(searchHitSchema),
        /** bb's index was unreadable, so these are bb's own search results. */
        degraded: z.boolean(),
      })
      .strict(),
  },
});
