# Inbox

A sidebar tab that queues the agent work needing the human, so they always know what agents are doing. The Threads tab is for browsing; the Inbox is for triage.

## Language

**Item**:
The one inbox entry for a thread, kept current as the thread changes. A running thread is never an item.
_Avoid_: notification, card, task

**Running count**:
The single counted line that stands in for every running thread.
_Avoid_: working shelf, active list

**Tier**:
An item's priority: Blocked on you, Broken, FYI, in that order. The first two show as one word on the row (answer / approve / failed); FYI is only a dot.

**Blocked on you**:
The tier for a thread that can't continue without the human: a question (a question form, or a turn that ended with a plain-text question), a permission, a plan to review.

**Broken**:
The tier for a thread that stopped on an error or got stuck.

**FYI**:
The tier for finished work, including a parent's summary of its `parent`-audience children. Opening it clears it; the row stays, read, until the human moves to another thread (ADR 0011).

**Marked unread**:
A thread the human marked unread by hand. It is an Item until it is opened, also when it is older than the Inbox start or a child.

**Inbox start**:
When the plugin first ran. FYI items only cover work whose latest attention is after it, and a plain-text question is Blocked on you only if its turn ended after it. Pending question forms, plans and permissions show however old (ADR 0010).

**Audience**:
Who a child thread answers to, inferred from what the child does, never declared at spawn (rules in ADR 0008). A `human` child gets its own item; a `parent` child folds into its parent's FYI item.

**Later**:
Moves an item into the collapsed Later section, uncounted, until its thread has something new (finishes, asks or fails). It is in the row's menu, and so is the way back.
_Avoid_: snooze, dismiss

**New for you / Seen**:
The two bands of the Inbox tab. An item moves to Seen once its thread has been opened; it stays until it's settled (or, for FYI, until another thread is opened). The number on the Inbox tab counts only New for you.
