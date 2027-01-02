## What you get

The sidebar gets three tabs. **Inbox** lists only the threads that need you. **Threads** keeps bb's full list: pinned threads, custom sections, projects, machines, worktrees and nested child threads. **Archive** lists archived threads, newest first, with search and a Restore button.

An item that needs something from you carries one word:

- **answer**: the agent ended its turn with a question for you, or is waiting on a question form.
- **approve**: the agent is waiting for you to approve a command, a file change, a tool call or a plan.
- **failed**: the turn ended in an error.

Finished work, and threads you marked unread, show only a dot.

Items sit under **New for you** until you open them, then move to **Seen**. Threads that are still working collapse into one running count at the bottom, so they stay out of the list until they need you.

## Clearing items

- Tap an item to open its thread. That marks it read, and finished work leaves the list when you move to another thread.
- Right-click an item (long-press on a phone) for bb's thread menu: mark it unread again, archive it, or choose **Later**.
- **Later** moves an item into a collapsed Later section at the bottom. It returns to the list when the thread has something new, or when you choose **Move back to Inbox**.
- When a child thread asks you something, it gets its own item that names its parent. A child that only reports folds into its parent's item.

## Spotting questions

By default a plain rule decides whether a turn ended with a question for you, and no tokens are spent. In Settings → Installed plugins → Agent Inbox you can pick a model instead. That model reads each turn end through a provider you already signed in to, which spends tokens on that provider. If the model fails or times out, the plain rule decides.

## Setup

Agent Inbox replaces bb's built-in thread list. After you install it, choose **Agent Inbox** under Settings → Appearance → Sidebar. Its layout preferences are kept apart from the built-in list's, so switching back leaves those as they were.
