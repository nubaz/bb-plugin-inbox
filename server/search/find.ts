// Reads bb's own message index (thread_search_segments in bb.db), read-only.
// The table belongs to bb and may change with an update: the caller falls back
// to bb's search when this throws.
import { DatabaseSync } from "node:sqlite";
import type { SearchHit } from "../../shared/thread-search.js";
import {
  phraseMatch,
  phraseSnippet,
  wordMatches,
  wordsSnippet,
  type SearchQuery,
} from "./query.js";

const MAX_HITS = 50;

// Hidden threads are children and plugins' helpers; the Archive tab lists the
// children apart, so they stay out here too.
const VISIBLE = "t.deleted_at IS NULL AND t.visibility = 'visible'";
const THREAD = `t.id AS threadId, COALESCE(t.title, t.title_fallback, t.id) AS title,
  t.project_id AS projectId, t.archived_at IS NOT NULL AS archived,
  t.latest_attention_at AS at`;

interface ThreadRow {
  threadId: string;
  title: string;
  projectId: string;
  archived: number;
  at: number;
}

interface SegmentRow extends ThreadRow {
  isTitle: number;
  messageSeq: number | null;
  text: string;
}

/** One best segment per thread: its title, else its newest message. */
const SEGMENTS = `
  WITH found AS (
    SELECT s.rowid AS segment, s.thread_id,
      s.source_kind IN ('title', 'title_fallback') AS isTitle,
      ROW_NUMBER() OVER (
        PARTITION BY s.thread_id
        ORDER BY s.source_kind IN ('title', 'title_fallback') DESC, s.source_seq DESC
      ) AS place
    FROM thread_search_segments_fts AS f
    JOIN thread_search_segments AS s ON s.rowid = f.rowid
    JOIN threads AS t ON t.id = s.thread_id
    WHERE thread_search_segments_fts MATCH ? AND ${VISIBLE}
      AND (s.source_kind <> 'title_fallback' OR t.title IS NULL)
  )
  SELECT ${THREAD}, found.isTitle, s.source_seq AS messageSeq, s.text
  FROM found
  JOIN thread_search_segments AS s ON s.rowid = found.segment
  JOIN threads AS t ON t.id = found.thread_id
  WHERE found.place = 1
  ORDER BY found.isTitle DESC, t.latest_attention_at DESC
  LIMIT ${MAX_HITS}`;

const threadsWithWord = `
  SELECT s.thread_id FROM thread_search_segments_fts AS f
  JOIN thread_search_segments AS s ON s.rowid = f.rowid
  WHERE thread_search_segments_fts MATCH ?`;

export function findThreads(dbPath: string, query: SearchQuery): SearchHit[] {
  if (query.words.length === 0) return [];
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const segments = (match: string) =>
      db.prepare(SEGMENTS).all(match) as unknown as SegmentRow[];
    const hits: SearchHit[] = segments(phraseMatch(query)).map((row) =>
      toHit(row, "phrase", row.isTitle ? null : row.messageSeq, phraseSnippet(row.text, query)),
    );
    if (query.quoted || query.words.length === 1) return hits;

    const words = wordMatches(query);
    const seen = new Set(hits.map(({ threadId }) => threadId));
    for (const row of segments(words.join(" AND "))) {
      if (seen.has(row.threadId)) continue;
      hits.push(
        toHit(row, "message", row.isTitle ? null : row.messageSeq, wordsSnippet(row.text, query)),
      );
    }
    // Words spread over a whole thread say little: only when nothing better.
    if (hits.length > 0) return hits.slice(0, MAX_HITS);
    const spread = db
      .prepare(
        `SELECT ${THREAD} FROM threads AS t
         WHERE ${VISIBLE} ${words.map(() => `AND t.id IN (${threadsWithWord})`).join(" ")}
         ORDER BY t.latest_attention_at DESC LIMIT ${MAX_HITS}`,
      )
      .all(...words) as unknown as ThreadRow[];
    return spread.map((row) => toHit(row, "thread", null, []));
  } finally {
    db.close();
  }
}

function toHit(
  row: ThreadRow,
  match: SearchHit["match"],
  messageSeq: number | null,
  snippet: SearchHit["snippet"],
): SearchHit {
  const { threadId, title, projectId, archived, at } = row;
  return { threadId, title, projectId, archived: archived === 1, at, match, messageSeq, snippet };
}
