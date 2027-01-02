# One tap opens a thread, and opening clears finished work

Supersedes ADRs 0003, 0005 and 0007 (its storage of Laters stays), and widens 0004 from reports to all finished work.

The Verify tier asked for a sign-off on every thread that finished with a changed file or a pull request. The user doesn't read diffs in the sidebar: the sign-off cost a tap each time, told them nothing, and came back with every new turn. Rows also opened in place first, with buttons, so reaching a thread took two taps.

Now a row is a link to its thread. Tapping it marks the thread read at once, and finished work leaves the Inbox when the user moves to another thread. Until then it stays as a read row, so a thread opened by mistake can be marked unread again. Later moved to bb's thread menu (right-click, or long-press on a phone), next to Mark unread, and has its own way back. Questions, permissions and failures keep their tiers and stay under Seen until they are settled.

A helper's report folded into the thread on screen is marked read without a tap: bb doesn't do it, since the report doesn't make the parent unread.

## Consequences

- The Inbox no longer reads git or pull request state, which it did for every finished thread's environment.
- Failing PR checks no longer show in the Inbox.
- The `verifications` table stays in the database, unread, because shipped migrations are never edited.
