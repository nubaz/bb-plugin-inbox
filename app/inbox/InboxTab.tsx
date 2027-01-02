// The Inbox tab in "Paper dots" (ADR 0001): one-line rows (dot, title, and a
// word on what asks or broke) under New for you, then a faded Seen band, then
// a collapsed Later section. Tapping a row opens its thread and marks it read
// (ADR 0011); a helper's permission opens the helper. Everything else is in
// bb's thread menu on right-click or long-press: mark unread, archive, and our
// Later. Running threads are one counted line in a sticky footer, never rows.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ThreadTitle,
  experimental_THREAD_ACTION_GROUPS,
  experimental_ThreadActionsContextMenu as ThreadActionsContextMenu,
  experimental_ThreadStatusGlyph as ThreadStatusGlyph,
  experimental_resolveThreadStatus as resolveThreadStatus,
  useBbNavigate,
  useSdk,
  type PluginSidebarThread,
  type PluginThreadActionsInlineItem,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { useAtomValue } from "jotai";
import { cn } from "@/lib/utils";
import { sidebarShowThreadStatusAtom } from "../preferences/atoms.js";
import { ThreadStatusColumn } from "../rows/ThreadStatusColumn.js";
import { toThreadActionTarget } from "../rows/threadActionTarget.js";
import { holdStill, layoutOf, type HeldLayout } from "./hold-still.js";
import type {
  InboxItem,
  RunningThread,
  Tier,
} from "./model/index.js";
import type { InboxViewState } from "./useInboxView.js";
import { useSignOffActions, type SignOffActions } from "./useSignOffs.js";

/** Phone (drawer) widths get 40px tap targets; desktop keeps bb's row height. */
const ROW_HEIGHT_CLASS = "min-h-[var(--bb-sidebar-row-height)] max-md:min-h-10";
const BUTTON_HEIGHT_CLASS = "h-7 max-md:h-10";

/** After a touch ends, rows hold still this long before they may move. */
const TOUCH_HOLD_MS = 4_000;

export function InboxTab({
  state,
  activeThreadId,
  onNavigate,
}: {
  state: InboxViewState;
  activeThreadId: string | null;
  onNavigate: () => void;
}) {
  const navigate = useBbNavigate();
  const sdk = useSdk();
  const openThread = (threadId: string) => {
    navigate.toThread(threadId);
    onNavigate();
  };
  const [laterExpanded, setLaterExpanded] = useState(false);
  const { view, handlers } = useHeldView(state);
  const actions = useSignOffActions(state.refreshSignOffs);
  const unreadIds = new Set(state.view.newForYou.map((item) => item.threadId));
  const markRead = (threadId: string) => {
    void sdk.threads.markRead({ threadId }).catch(() => {
      // Opening the thread marks it read too; another tap can retry.
    });
  };

  if (!state.ready) return null;
  const empty = view.newForYou.length === 0 && view.seen.length === 0;
  const row = (item: InboxItem, inLater = false) => {
    const thread = state.threadsById.get(item.threadId);
    if (!thread) return null;
    return (
      <ItemRow
        key={item.threadId}
        item={item}
        thread={thread}
        unread={unreadIds.has(item.threadId)}
        inLater={inLater}
        active={item.threadId === activeThreadId}
        onOpen={() => {
          // The helper that waits is where the human can answer.
          const target = item.childPermission?.childThreadId ?? item.threadId;
          // Right away, and also for the thread already on screen, which
          // navigating doesn't open again.
          markRead(target);
          openThread(target);
        }}
        actions={actions}
      />
    );
  };

  return (
    <>
      <div
        data-testid="inbox-list"
        className="flex flex-1 flex-col px-2 pb-2"
        {...handlers}
      >
        {view.newForYou.length > 0 ? (
          <section aria-label="New for you">
            <BandLabel>New for you</BandLabel>
            {view.newForYou.map((item) => row(item))}
          </section>
        ) : null}
        {view.seen.length > 0 ? (
          <section
            aria-label="Seen"
            className="mt-2 rounded-md bg-state-hover/60 pb-1"
          >
            <BandLabel>Seen</BandLabel>
            {view.seen.map((item) => row(item))}
          </section>
        ) : null}
        {empty ? (
          <p className="px-2 py-6 text-center text-xs text-subtle-foreground">
            Nothing needs you.
          </p>
        ) : null}
        {view.later.length > 0 ? (
          <section aria-label="Later" className="mt-2">
            <button
              type="button"
              aria-expanded={laterExpanded}
              onClick={() => setLaterExpanded((expanded) => !expanded)}
              className={cn(
                "flex w-full items-center gap-1.5 rounded-md px-2 text-left text-[11px] text-subtle-foreground hover:text-muted-foreground max-md:text-xs",
                BUTTON_HEIGHT_CLASS,
              )}
            >
              <span>Later</span>
              <span className="tabular-nums">{view.later.length}</span>
              <Icon
                name="ChevronRight"
                className={cn(
                  "size-3 transition-transform",
                  laterExpanded && "rotate-90",
                )}
              />
            </button>
            {laterExpanded
              ? view.later.map((item) => row(item, true))
              : null}
          </section>
        ) : null}
      </div>
      <RunningFooter
        running={view.running}
        threadsById={state.threadsById}
        onOpenThread={openThread}
      />
    </>
  );
}

/** Rows keep their band and place while a pointer or finger is on the list. */
function useHeldView(state: InboxViewState) {
  const [held, setHeld] = useState<HeldLayout | null>(null);
  const live = useRef(state.view);
  live.current = state.view;
  const release = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (release.current) clearTimeout(release.current);
    },
    [],
  );
  const handlers = useMemo(() => {
    const hold = () => {
      if (release.current) clearTimeout(release.current);
      setHeld((current) => current ?? layoutOf(live.current));
    };
    return {
      onPointerEnter: hold,
      onPointerDown: hold,
      onPointerLeave: (event: { pointerType: string }) => {
        if (release.current) clearTimeout(release.current);
        release.current = setTimeout(
          () => setHeld(null),
          event.pointerType === "mouse" ? 0 : TOUCH_HOLD_MS,
        );
      },
    };
  }, []);
  const view = useMemo(
    () => (held ? holdStill(held, state.view) : state.view),
    [held, state.view],
  );
  return { view, handlers };
}

function BandLabel({ children }: { children: ReactNode }) {
  return (
    <div className="px-2 pt-1.5 pb-0.5 text-[11px] text-subtle-foreground max-md:text-xs">
      {children}
    </div>
  );
}

/** Only what needs the human is coloured: amber asks, red is broken. */
function wordTone(tier: Tier): string {
  switch (tier) {
    case "blocked":
      return "text-amber-600 dark:text-amber-400";
    case "broken":
      return "text-destructive";
    default:
      return "text-subtle-foreground";
  }
}

function dotTone(tier: Tier): string {
  switch (tier) {
    case "blocked":
      return "bg-amber-500 dark:bg-amber-400";
    case "broken":
      return "bg-destructive";
    default:
      return "bg-sidebar-foreground";
  }
}

function ItemRow({
  item,
  thread,
  unread,
  inLater,
  active,
  onOpen,
  actions,
}: {
  item: InboxItem;
  thread: PluginSidebarThread;
  /** Live, not the held band: a row opened under the pointer reads as read. */
  unread: boolean;
  /** Already in Later, so the menu offers the way back instead. */
  inLater: boolean;
  active: boolean;
  onOpen: () => void;
  actions: SignOffActions;
}) {
  const sdk = useSdk();
  const [failed, setFailed] = useState(false);
  const putInLater = async () => {
    setFailed(false);
    try {
      // A read FYI item has nothing left to show, so Later keeps it unread.
      if (item.tier === "fyi" && !thread.isUnread) {
        await sdk.threads.markUnread({ threadId: item.threadId });
      }
      // Covers exactly what this row shows, never work it hasn't shown yet.
      await actions.later(item.threadId, item.attentionAt);
    } catch {
      setFailed(true);
    }
  };
  const takeOutOfLater = async () => {
    setFailed(false);
    try {
      await actions.unlater(item.threadId);
    } catch {
      setFailed(true);
    }
  };
  const inline: PluginThreadActionsInlineItem[] = [
    {
      key: "agent-inbox/later",
      group: experimental_THREAD_ACTION_GROUPS.state,
      action: inLater
        ? { label: "Move back to Inbox", icon: "ArrowUp", run: takeOutOfLater }
        : { label: "Later", icon: "Clock", run: putInLater },
    },
  ];
  // What asks or broke is named; finished work only has its dot.
  const word = item.tier === "fyi" ? null : item.word;
  return (
    <div data-inbox-item={item.threadId} data-inbox-unread={unread}>
      <ThreadActionsContextMenu
        thread={toThreadActionTarget(thread)}
        inline={inline}
      >
        <button
          type="button"
          aria-label={`${item.title}: ${item.word}`}
          aria-current={active ? "page" : undefined}
          title={item.reason}
          onClick={onOpen}
          className={cn(
            "flex w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm text-sidebar-foreground hover:bg-sidebar-accent",
            ROW_HEIGHT_CLASS,
            active && "bg-state-active",
            !unread && !active && "opacity-60",
          )}
        >
          <span
            aria-hidden
            className={cn(
              "inline-block size-1.5 shrink-0 rounded-full",
              item.tier === "fyi" && !unread ? "bg-transparent" : dotTone(item.tier),
            )}
          />
          <CacheStatus thread={thread} />
          <span className="bb-thread-title min-w-0 flex-1 truncate">
            <ThreadTitle threadId={item.threadId} />
          </span>
          {word ? (
            <span className={cn("shrink-0 text-xs", wordTone(item.tier))}>
              {word}
            </span>
          ) : null}
        </button>
      </ThreadActionsContextMenu>
      {failed ? (
        <span role="alert" className="block px-2 pb-1 text-xs text-destructive">
          Couldn't save it. Try again.
        </span>
      ) : null}
    </div>
  );
}

function RunningFooter({
  running,
  threadsById,
  onOpenThread,
}: {
  running: readonly RunningThread[];
  threadsById: ReadonlyMap<string, PluginSidebarThread>;
  onOpenThread: (threadId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (running.length === 0) return null;
  return (
    <div className="sticky bottom-0 z-[70] border-t border-border-hairline bg-sidebar px-2 py-1">
      {expanded ? (
        <ul
          aria-label="Running threads"
          className="flex max-h-[40vh] flex-col overflow-y-auto"
        >
          {running.map((entry) => (
            <li key={entry.threadId}>
              <button
                type="button"
                onClick={() => onOpenThread(entry.threadId)}
                className={cn(
                  "flex w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground",
                  ROW_HEIGHT_CLASS,
                )}
              >
                <CacheStatus thread={threadsById.get(entry.threadId)} />
                <span className="bb-thread-title min-w-0 flex-1 truncate">
                  <ThreadTitle threadId={entry.threadId} />
                </span>
                <RunningGlyph thread={threadsById.get(entry.threadId)} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
        className={cn(
          "flex w-full items-center gap-1.5 rounded-md px-2 text-left text-xs text-subtle-foreground hover:text-muted-foreground max-md:text-sm",
          BUTTON_HEIGHT_CLASS,
        )}
      >
        <span className="tabular-nums">{running.length}</span>
        <span>running</span>
        <Icon
          name="ChevronRight"
          className={cn(
            "size-3 transition-transform",
            expanded && "-rotate-90",
          )}
        />
      </button>
    </div>
  );
}

/** The Threads tab's prompt cache icon, under the same preference. */
function CacheStatus({ thread }: { thread: PluginSidebarThread | undefined }) {
  const shown = useAtomValue(sidebarShowThreadStatusAtom);
  if (!shown || !thread) return null;
  return (
    <span className="-mr-1.5 flex shrink-0">
      <ThreadStatusColumn thread={thread} isChild={thread.parentThreadId !== null} />
    </span>
  );
}

/** bb's own status glyph, resolved the way its list resolves it. */
function RunningGlyph({ thread }: { thread: PluginSidebarThread | undefined }) {
  if (!thread) return null;
  const status = resolveThreadStatus({
    thread,
    hiddenThreads: [],
    hasUnsubmittedDraft: false,
    rowStatus: null,
  });
  if (status.indicator === "none" && status.rowStatus === null) return null;
  return (
    <span className="flex size-4 shrink-0 items-center justify-center">
      <ThreadStatusGlyph indicator={status.indicator} rowStatus={status.rowStatus} />
    </span>
  );
}
