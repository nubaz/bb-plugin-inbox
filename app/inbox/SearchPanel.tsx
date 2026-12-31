// Search over every visible thread, archived ones included, exact phrase first
// (docs/thread-search.md). A row opens the thread at the message it shows.
import { useEffect, useState } from "react";
import {
  experimental_useRpcQuery,
  experimental_useSidebarThreads,
  useBbNavigate,
} from "@get-bb/plugin-sdk/app";
import { atom, useAtom } from "jotai";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  SEARCH_MAX_CHARS,
  SEARCH_MIN_CHARS,
  threadSearchRpcContract,
  type SearchHit,
} from "../../shared/thread-search.js";

const SEARCH_DELAY_MS = 200;

// bb 0.52 opens a thread at a message; the pinned SDK's types are older.
interface NavigateToMessage {
  toThread(threadId: string, options?: { split?: boolean; messageSeq?: number }): void;
}

const GROUPS: readonly { match: SearchHit["match"]; label: string }[] = [
  { match: "phrase", label: "Exact phrase" },
  { match: "message", label: "All words in one message" },
  { match: "thread", label: "Words spread over the thread" },
];

/** The text of an open search; null when it is closed. Kept across the phone drawer. */
export const searchTextAtom = atom<string | null>(null);

export function SearchPanel({
  activeThreadId,
  onNavigate,
}: {
  activeThreadId: string | null;
  onNavigate: () => void;
}) {
  const [stored, setText] = useAtom(searchTextAtom);
  const text = stored ?? "";
  const typed = text.trim();
  const query = useSettled(typed.length >= SEARCH_MIN_CHARS ? typed : "");
  const navigate: NavigateToMessage = useBbNavigate();
  const { projects } = experimental_useSidebarThreads();
  const { data, error, refetch } = experimental_useRpcQuery({
    contract: threadSearchRpcContract,
    method: "searchThreads",
    input: { query },
    enabled: query !== "",
  });
  const answer = query ? data : undefined;
  const hits = answer?.hits ?? [];

  const open = ({ threadId, messageSeq }: SearchHit) => {
    navigate.toThread(threadId, messageSeq === null ? undefined : { messageSeq });
    onNavigate();
  };

  const renderHit = (hit: SearchHit) => {
    const project = projects.find(({ id }) => id === hit.projectId)?.name;
    return (
      <li key={hit.threadId}>
        <button
          type="button"
          onClick={() => open(hit)}
          className={cn(
            "flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-sidebar-accent",
            hit.threadId === activeThreadId && "bg-state-active",
          )}
        >
          <span className="flex w-full items-baseline gap-2 text-sm text-sidebar-foreground">
            <span className="min-w-0 flex-1 truncate">{hit.title}</span>
            <span className="shrink-0 text-xs text-subtle-foreground">
              {new Date(hit.at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
            </span>
          </span>
          {hit.snippet.length > 0 ? (
            <span className="line-clamp-3 text-xs text-muted-foreground [overflow-wrap:anywhere]">
              {hit.snippet.map((part, i) =>
                part.hit ? (
                  <mark key={i} className="rounded-xs bg-amber-500/25 text-sidebar-foreground">
                    {part.text}
                  </mark>
                ) : (
                  part.text
                ),
              )}
            </span>
          ) : null}
          {project || hit.archived ? (
            <span className="truncate text-xs text-subtle-foreground">
              {[project, hit.archived && "Archived"].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </button>
      </li>
    );
  };

  return (
    <div className="flex flex-1 flex-col px-2 pb-2">
      <Input
        type="search"
        autoFocus
        aria-label="Search threads"
        placeholder="Search threads and messages"
        maxLength={SEARCH_MAX_CHARS}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            setText(null);
          } else if (event.key === "Enter" && hits[0] && query === typed) {
            open(hits[0]);
          }
        }}
        className="my-1.5 h-7 text-xs max-md:h-10 max-md:text-base"
      />
      {error && query ? (
        <div role="alert" className="flex items-center gap-2 px-2 py-1 text-xs text-destructive">
          <span className="flex-1">Couldn't search.</span>
          <button type="button" className="underline" onClick={() => void refetch()}>
            Try again
          </button>
        </div>
      ) : null}
      {answer?.degraded ? (
        <p role="status" className="px-2 py-1 text-xs text-subtle-foreground">
          Exact phrases can't be found right now. These are bb's own results.
        </p>
      ) : null}
      {answer && hits.length === 0 ? (
        <p className="px-2 py-6 text-center text-xs text-subtle-foreground">Nothing found.</p>
      ) : null}
      {GROUPS.map(({ match, label }) => {
        const group = hits.filter((hit) => hit.match === match);
        if (group.length === 0) return null;
        return (
          <section key={match} aria-label={label}>
            {answer?.degraded ? null : (
              <h3 className="px-2 pt-2 pb-1 text-xs font-medium text-subtle-foreground">{label}</h3>
            )}
            <ul>{group.map(renderHit)}</ul>
          </section>
        );
      })}
    </div>
  );
}

/** The value once typing pauses; an emptied field counts at once. */
function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [value]);
  return value === "" ? "" : settled;
}
