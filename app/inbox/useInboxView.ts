// Feeds the inbox model from the live sidebar: threads, the kinds of their
// pending interactions, the timing the grace and "stuck" need,
// the server's Laters, and the classifier's
// turn-end verdicts.
import { useEffect, useMemo, useRef, useState } from "react";
import {
  experimental_useSidebarThreads,
  useSdk,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import {
  deriveInbox,
  nextChangeAt,
  summarizePendingInteractions,
  trackRuntime,
  type InboxSnapshot,
  type InboxView,
  type PendingInteractionSummary,
  type RuntimeTracking,
} from "./model/index.js";
import { useChildCompletions } from "./useChildCompletions.js";
import { useInboxStart, useSignOffs } from "./useSignOffs.js";
import { useTurnEnds } from "./useTurnEnds.js";

const NO_TRACKING: RuntimeTracking = {
  running: {},
  stoppedAt: {},
  waitingForHostSince: {},
};

export interface InboxViewState {
  ready: boolean;
  view: InboxView;
  threadsById: ReadonlyMap<string, PluginSidebarThread>;
  /** Reads one thread's Later until the server's replaces a prediction. */
  refreshSignOffs(threadId: string, predictedAt: number): Promise<void>;
}

export function useInboxView(activeThreadId: string | null): InboxViewState {
  const { status, threads } = experimental_useSidebarThreads();
  const { interactions, interactionsMissing, interactionsWaitingSince } =
    usePendingInteractions(threads);
  const childCompletions = useChildCompletions(threads);
  const signOffs = useSignOffs(
    useMemo(
      () => threads.filter((t) => !t.isHidden && !t.isArchived).map((t) => t.id),
      [threads],
    ),
  );
  const inboxStartedAt = useInboxStart();
  const { turnEnds, waitingSince: turnEndsWaitingSince } = useTurnEnds(
    threads,
    childCompletions,
    inboxStartedAt,
  );
  const [tick, setTick] = useState(0);

  // Advance the stop/stuck tracking once per new thread list.
  const trackingRef = useRef(NO_TRACKING);
  const runtime = useMemo(() => {
    trackingRef.current = trackRuntime(trackingRef.current, threads, Date.now());
    return trackingRef.current;
  }, [threads]);

  const snapshot = useMemo<InboxSnapshot>(
    () => ({
      threads,
      interactions,
      interactionsMissing,
      interactionsWaitingSince,
      childCompletions,
      turnEnds,
      turnEndsWaitingSince,
      runtime,
      laters: signOffs.laters,
      activeThreadId,
      inboxStartedAt,
      now: Date.now(),
    }),
    // `tick` re-reads the clock when a timed change is due.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [threads, interactions, interactionsMissing, interactionsWaitingSince, childCompletions, turnEnds, turnEndsWaitingSince, runtime, signOffs, activeThreadId, inboxStartedAt, tick],
  );
  const view = useMemo(() => deriveInbox(snapshot), [snapshot]);

  useReadOnScreen(activeThreadId, view);

  // Re-derive when a grace ends or a wait for a machine turns stuck.
  const wakeAt = nextChangeAt(snapshot);
  useEffect(() => {
    if (wakeAt === null) return;
    const timer = setTimeout(
      () => setTick((n) => n + 1),
      Math.max(0, wakeAt - Date.now() + 1),
    );
    return () => clearTimeout(timer);
  }, [wakeAt]);

  const threadsById = useMemo(
    () => new Map(threads.map((thread) => [thread.id, thread])),
    [threads],
  );
  return {
    ready: status !== "loading" && signOffs.loaded,
    view,
    threadsById,
    refreshSignOffs: signOffs.refresh,
  };
}

/**
 * A helper's report folds into its parent's item without making the parent
 * unread in bb, so bb doesn't mark it read while the human looks at that very
 * thread. Do it here, or the item waits for them to open it again.
 */
function useReadOnScreen(activeThreadId: string | null, view: InboxView): void {
  const sdk = useSdk();
  const item = view.newForYou.find((entry) => entry.threadId === activeThreadId);
  const newsAt = item?.tier === "fyi" && item.news ? item.attentionAt : null;
  useEffect(() => {
    if (activeThreadId === null || newsAt === null) return;
    const read = () => {
      if (document.visibilityState !== "visible") return;
      void sdk.threads.markRead({ threadId: activeThreadId }).catch(() => {
        // Opening the row marks it read too.
      });
    };
    read();
    document.addEventListener("visibilitychange", read);
    return () => document.removeEventListener("visibilitychange", read);
  }, [sdk, activeThreadId, newsAt]);
}

/**
 * The interaction each waiting thread is blocked on, fetched only for threads
 * with `hasPendingInteraction`, and again whenever that thread changes. Also
 * the waiting threads whose read failed or found nothing pending, so the
 * model shows them rather than hold them back as loading, and when this client
 * started waiting on each read still open, so the model bounds that wait.
 */
export function usePendingInteractions(
  threads: readonly PluginSidebarThread[],
): Pick<
  InboxSnapshot,
  "interactions" | "interactionsMissing" | "interactionsWaitingSince"
> {
  const sdk = useSdk();
  const [fetched, setFetched] = useState<
    Readonly<Record<string, { version: string; summary: PendingInteractionSummary | null }>>
  >({});
  const waiting = useMemo(
    () =>
      threads
        .filter((t) => t.hasPendingInteraction && !t.isHidden && !t.isArchived)
        .map((t) => ({ id: t.id, version: `${t.updatedAt}:${t.latestAttentionAt}` })),
    [threads],
  );
  const waitingKey = waiting.map((w) => `${w.id}@${w.version}`).join(",");

  useEffect(() => {
    const controller = new AbortController();
    // Forget threads that stopped waiting, so a later ask isn't dated by
    // the one before it.
    const waitingIds = new Set(waiting.map((w) => w.id));
    setFetched((current) =>
      Object.keys(current).every((id) => waitingIds.has(id))
        ? current
        : Object.fromEntries(
            Object.entries(current).filter(([id]) => waitingIds.has(id)),
          ),
    );
    for (const { id, version } of waiting) {
      if (fetched[id]?.version === version) continue;
      sdk.threads.interactions
        .list({ threadId: id, signal: controller.signal })
        .then((list) => {
          const summary = summarizePendingInteractions(list);
          setFetched((current) => ({ ...current, [id]: { version, summary } }));
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          // Show the item on its generic reason; the next change retries.
          setFetched((current) => ({
            ...current,
            [id]: { version, summary: current[id]?.summary ?? null },
          }));
        });
    }
    return () => controller.abort();
    // Keyed on the waiting threads' versions, not on `fetched`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sdk, waitingKey]);

  // First time each still-open read was seen, kept across renders.
  const openSinceRef = useRef<Record<string, number>>({});
  return useMemo(() => {
    const interactions: Record<string, PendingInteractionSummary> = {};
    const interactionsMissing: Record<string, true> = {};
    const interactionsWaitingSince: Record<string, number> = {};
    const now = Date.now();
    for (const { id } of waiting) {
      const entry = fetched[id];
      if (entry?.summary) interactions[id] = entry.summary;
      else if (entry) interactionsMissing[id] = true;
      else interactionsWaitingSince[id] = openSinceRef.current[id] ?? now;
    }
    openSinceRef.current = interactionsWaitingSince;
    return { interactions, interactionsMissing, interactionsWaitingSince };
  }, [waiting, fetched]);
}
