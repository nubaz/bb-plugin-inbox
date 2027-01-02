// The Threads | Inbox | Archive switch and the search button at the top of the plugin's scroll area. The
// Threads tab is upstream's list, untouched; the Inbox tab is ours.
import type { ReactNode } from "react";
import { useAtom } from "jotai";
import { Icon } from "@/components/ui/icon";
import { cn } from "@/lib/utils";
import { activeTabAtom } from "./atoms.js";
import { ArchiveTab } from "./ArchiveTab.js";
import { InboxTab } from "./InboxTab.js";
import type { InboxView } from "./model/index.js";
import { SearchPanel, searchTextAtom } from "./SearchPanel.js";
import { THREAD_STATUS_COLUMN_CSS } from "../rows/ThreadStatusColumn.js";
import { useInboxView } from "./useInboxView.js";
import type { SidebarTab } from "../../shared/inbox-preferences.js";

// Upstream's sticky headers (host CSS, `[data-sidebar-sticky-stack]`) stick
// at the top of the scroll area; move them below the tab bar. Unlayered, so
// it wins over the host's `@layer components` rules.
const THREADS_TAB_STICKY_OFFSET_CSS = `
[data-inbox-tabs] [data-sidebar-sticky-stack] {
  --bb-sidebar-sticky-label-top: calc(var(--inbox-tabs-height) + var(--bb-sidebar-sticky-stack-padding-top));
}
[data-inbox-tabs] [data-sidebar-sticky-stack] [data-sidebar-sticky-header=false] {
  --bb-sidebar-sticky-project-top: calc(var(--inbox-tabs-height) + var(--bb-sidebar-sticky-stack-padding-top));
}
[data-inbox-tabs] [data-sidebar-sticky-stack]::before {
  top: var(--inbox-tabs-height);
}
`;

export function InboxTabs({
  activeThreadId,
  onNavigate,
  threadsTab,
}: {
  activeThreadId: string | null;
  /** Closes the phone drawer; call after opening a thread. */
  onNavigate: () => void;
  threadsTab: ReactNode;
}) {
  const [tab, setTab] = useAtom(activeTabAtom);
  const [searchText, setSearchText] = useAtom(searchTextAtom);
  const searching = searchText !== null;
  const inbox = useInboxView(activeThreadId);
  return (
    <div
      data-inbox-tabs=""
      className="flex min-h-full flex-col [--inbox-tabs-height:2.5rem] max-md:[--inbox-tabs-height:3.25rem]"
    >
      <style>{THREADS_TAB_STICKY_OFFSET_CSS + THREAD_STATUS_COLUMN_CSS}</style>
      <TabBar
        tab={searching ? null : tab}
        onSelect={(next) => {
          setSearchText(null);
          setTab(next);
        }}
        onToggleSearch={() => setSearchText(searching ? null : "")}
        view={inbox.view}
      />
      {searching ? (
        <SearchPanel activeThreadId={activeThreadId} onNavigate={onNavigate} />
      ) : tab === "inbox" ? (
        <InboxTab
          state={inbox}
          activeThreadId={activeThreadId}
          onNavigate={onNavigate}
        />
      ) : tab === "archive" ? (
        <ArchiveTab activeThreadId={activeThreadId} onNavigate={onNavigate} />
      ) : (
        threadsTab
      )}
    </div>
  );
}

function TabBar({
  tab,
  onSelect,
  onToggleSearch,
  view,
}: {
  /** null while the search is open. */
  tab: SidebarTab | null;
  onSelect: (tab: SidebarTab) => void;
  onToggleSearch: () => void;
  view: InboxView;
}) {
  return (
    <div className="sticky top-0 z-[70] flex h-[var(--inbox-tabs-height)] shrink-0 items-center gap-1 bg-sidebar px-2">
      <div
        role="tablist"
        aria-label="Sidebar"
        className="flex min-w-0 flex-1 gap-0.5 rounded-lg bg-state-hover p-0.5 text-xs max-md:text-sm"
      >
        <TabButton
          active={tab === "threads"}
          onClick={() => onSelect("threads")}
        >
          Threads
        </TabButton>
        <TabButton active={tab === "inbox"} onClick={() => onSelect("inbox")}>
          Inbox
          {view.tabCount > 0 ? (
            <span
              aria-label={`${view.tabCount} new`}
              className={cn("ml-1.5 tabular-nums", countTone(view))}
            >
              {view.tabCount}
            </span>
          ) : null}
        </TabButton>
        <TabButton
          active={tab === "archive"}
          onClick={() => onSelect("archive")}
        >
          Archive
        </TabButton>
      </div>
      <button
        type="button"
        aria-label={tab === null ? "Close search" : "Search threads"}
        title={tab === null ? "Close search" : "Search threads"}
        aria-pressed={tab === null}
        onClick={onToggleSearch}
        className="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground max-md:size-10"
      >
        <Icon name={tab === null ? "X" : "Search"} aria-hidden className="size-4" />
      </button>
    </div>
  );
}

/** The count takes the colour of the most urgent New for you item. */
function countTone(view: InboxView): string {
  const first = view.newForYou[0];
  if (first?.tier === "blocked") return "text-amber-600 dark:text-amber-400";
  if (first?.tier === "broken") return "text-destructive";
  return "text-subtle-foreground";
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "flex h-7 flex-1 items-center justify-center rounded-md font-medium transition-colors max-md:h-10",
        active
          ? "bg-sidebar text-sidebar-foreground shadow-xs"
          : "text-muted-foreground hover:text-sidebar-foreground",
      )}
    >
      {children}
    </button>
  );
}
