// A narrow column before the provider icon: one live icon for the thread's
// prompt cache, drawn from the badge the Prompt Cache Timer plugin puts in
// bb's row metadata. That plugin marks its badge with `data-cache-state` and
// keeps the countdown in its tooltip; here the clock and the text give way to
// an icon. bb wraps each plugin's item in an element of its own, so items are
// picked by what they contain. The others stay on the metadata line.
import {
  experimental_ThreadRowMetadata as ThreadRowMetadata,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";

/** Render once per list. active: working; reset and none: clean context. */
export const THREAD_STATUS_COLUMN_CSS = `
[data-thread-status-column] [data-thread-row-metadata] { overflow: visible; justify-content: center; }
[data-thread-status-column] [data-thread-row-metadata] > :not(:has([data-cache-state])),
[data-thread-status-column] [data-cache-state] > *,
[data-thread-status-line] [data-cache-state] { display: none; }
[data-thread-status-column] [data-cache-state]::before { display: inline-block; font-size: 12px; line-height: 1; }
[data-thread-status-column] [data-cache-state="active"]::before { content: "⚡"; animation: thread-status-pulse 1.1s ease-in-out infinite; }
[data-thread-status-column] [data-cache-state="warm"]::before { content: "🔥"; transform-origin: 50% 90%; animation: thread-status-flame 2.4s ease-in-out infinite; }
[data-thread-status-column] [data-cache-state="expiring"]::before { content: "⏳"; animation: thread-status-turn 3s ease-in-out infinite; }
[data-thread-status-column] [data-cache-state="expired"]::before { content: "❄️"; opacity: 0.6; }
[data-thread-status-column] [data-cache-state="reset"]::before,
[data-thread-status-column] [data-cache-state="none"]::before { content: "🌱"; transform-origin: 50% 100%; animation: thread-status-sway 3.6s ease-in-out infinite; }
[data-thread-status-column="child"] [data-cache-state="expired"] { visibility: hidden; }
@keyframes thread-status-pulse { 50% { opacity: 0.35; transform: scale(0.85); } }
@keyframes thread-status-flame { 25% { transform: scale(1.08, 1.14) rotate(-3deg); } 60% { transform: scale(0.96, 0.94) rotate(3deg); } }
@keyframes thread-status-turn { 0%, 70% { transform: rotate(0); } 90%, 100% { transform: rotate(180deg); } }
@keyframes thread-status-sway { 50% { transform: rotate(12deg); } }
@media (prefers-reduced-motion: reduce) { [data-thread-status-column] [data-cache-state]::before { animation: none; } }
`;

export function ThreadStatusColumn({
  thread,
  isChild,
}: {
  thread: PluginSidebarThread;
  /** A finished child going cold is no news, so its row shows nothing then. */
  isChild: boolean;
}) {
  return (
    <span
      data-thread-status-column={isChild ? "child" : "top"}
      className="mr-1.5 flex w-4 shrink-0 items-center justify-center"
    >
      <ThreadRowMetadata thread={thread} />
    </span>
  );
}
