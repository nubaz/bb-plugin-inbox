// What was typed, as words. bb's index (FTS5 unicode61) splits on everything
// that is not a letter or a digit and ignores case; the same split is used
// here, so a snippet marks what the index found.
import type { SnippetPart } from "../../shared/thread-search.js";

const WORD = /[\p{L}\p{N}]+/gu;
const QUOTED = /^\s*["“”„«](.*)["“”»]\s*$/su;
const BEFORE = 24;
const AFTER = 100;

export interface SearchQuery {
  words: string[];
  /** In quotes: only the phrase counts, and its last word is complete. */
  quoted: boolean;
}

export function parseQuery(typed: string): SearchQuery {
  const inner = QUOTED.exec(typed)?.[1];
  return {
    words: (inner ?? typed).match(WORD) ?? [],
    quoted: inner !== undefined,
  };
}

// Words hold only letters and digits, so quoting them is all FTS5 needs.
export function phraseMatch({ words, quoted }: SearchQuery): string {
  return `"${words.join(" ")}"${quoted ? "" : " *"}`;
}

export function wordMatches({ words }: SearchQuery): string[] {
  return words.map((word, i) => `"${word}"${i === words.length - 1 ? " *" : ""}`);
}

const wordStart = "(?<![\\p{L}\\p{N}])";
const wordEnd = "(?![\\p{L}\\p{N}])";

function phrasePattern({ words, quoted }: SearchQuery): RegExp {
  const body = words.join("[^\\p{L}\\p{N}]+");
  return new RegExp(`${wordStart}${body}${quoted ? wordEnd : ""}`, "iu");
}

function anyWordPattern({ words }: SearchQuery): RegExp {
  const last = words.length - 1;
  const options = words.map((word, i) => (i === last ? word : `${word}${wordEnd}`));
  return new RegExp(`${wordStart}(?:${options.join("|")})`, "giu");
}

interface Range {
  start: number;
  end: number;
}

export function phraseSnippet(text: string, query: SearchQuery): SnippetPart[] {
  const found = phrasePattern(query).exec(text);
  return cut(
    text,
    found ? [{ start: found.index, end: found.index + found[0].length }] : [],
  );
}

/** The stretch of the message that holds most of the words. */
export function wordsSnippet(text: string, query: SearchQuery): SnippetPart[] {
  const found = [...text.matchAll(anyWordPattern(query))].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    word: match[0].toLowerCase(),
  }));
  let best: Range[] = [];
  let bestCount = 0;
  for (let first = 0, next = 0; first < found.length; first += 1) {
    const from = found[first]!.start;
    while (next < found.length && found[next]!.end <= from + AFTER) next += 1;
    const window = found.slice(first, Math.max(next, first + 1));
    const count = new Set(window.map(({ word }) => word)).size;
    if (count > bestCount) {
      best = window;
      bestCount = count;
    }
    if (bestCount === query.words.length) break;
  }
  return cut(text, best);
}

/** Where to start so that the snippet doesn't open in the middle of a word. */
function wordStartAfter(text: string, wanted: number, limit: number): number {
  if (wanted <= 0) return 0;
  const space = text.slice(wanted, limit).search(/\s\S/u);
  return space === -1 ? wanted : wanted + space + 1;
}

function cut(text: string, hits: readonly Range[]): SnippetPart[] {
  const first = hits[0]?.start ?? 0;
  const last = hits.at(-1)?.end ?? 0;
  const from = wordStartAfter(text, first - BEFORE, first);
  const to = Math.min(text.length, Math.max(last, first + AFTER));
  const parts: SnippetPart[] = [];
  const add = (part: string, hit: boolean) => {
    if (part) parts.push({ text: part.replace(/\s+/gu, " "), hit });
  };
  let at = from;
  for (const { start, end } of hits) {
    add(text.slice(at, start), false);
    add(text.slice(start, end), true);
    at = end;
  }
  add(text.slice(at, to), false);
  if (from > 0) parts.unshift({ text: "…", hit: false });
  if (to < text.length) parts.push({ text: "…", hit: false });
  return parts;
}
