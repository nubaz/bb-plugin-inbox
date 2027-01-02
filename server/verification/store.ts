// Laters in the plugin's own SQLite database: the latest per thread. The
// verifications table is from before ADR 0011 and no longer read.
import type { BbPluginApi } from "@get-bb/plugin-sdk";
import type { Later } from "../../shared/inbox-verification.js";

type Database = ReturnType<BbPluginApi["storage"]["database"]>;

/** Append-only: never edit or reorder a shipped statement. */
const MIGRATIONS = [
  `CREATE TABLE IF NOT EXISTS verifications (
    thread_id TEXT PRIMARY KEY,
    verified_at INTEGER NOT NULL,
    client TEXT NOT NULL,
    diff_base TEXT,
    pr_checks_state TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS laters (
    thread_id TEXT PRIMARY KEY,
    later_at INTEGER NOT NULL,
    client TEXT NOT NULL
  )`,
];

interface LaterRow {
  thread_id: string;
  later_at: number;
  client: string;
}

export function createSignOffStore(bb: BbPluginApi) {
  let db: Database | null = null;
  function open(): Database {
    if (!db) {
      db = bb.storage.database();
      bb.storage.migrate(db, MIGRATIONS);
    }
    return db;
  }

  function placeholders(count: number): string {
    return Array.from({ length: count }, () => "?").join(",");
  }

  function readLaters(threadIds: readonly string[]): Record<string, Later | null> {
    const result: Record<string, Later | null> = {};
    for (const id of threadIds) result[id] = null;
    if (threadIds.length === 0) return result;
    const rows = open()
      .prepare(
        `SELECT * FROM laters WHERE thread_id IN (${placeholders(threadIds.length)})`,
      )
      .all(...threadIds) as LaterRow[];
    for (const row of rows) {
      result[row.thread_id] = {
        threadId: row.thread_id,
        laterAt: row.later_at,
        client: row.client,
      };
    }
    return result;
  }

  function writeLater(later: Later): void {
    open()
      .prepare(
        `INSERT INTO laters (thread_id, later_at, client) VALUES (?, ?, ?)
         ON CONFLICT (thread_id) DO UPDATE SET
           later_at = excluded.later_at,
           client = excluded.client`,
      )
      .run(later.threadId, later.laterAt, later.client);
  }

  function deleteLater(threadId: string): void {
    open().prepare(`DELETE FROM laters WHERE thread_id = ?`).run(threadId);
  }

  return { readLaters, writeLater, deleteLater };
}
