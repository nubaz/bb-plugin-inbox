# Thread search

The magnifier beside the tabs searches every visible thread, archived ones included. bb's own palette matches words spread over a whole thread, ignores quotes and marks pieces inside words, so a remembered sentence could come fourth.

Results come in this order:

1. **Exact phrase**: the words stand together, in order. Case, line breaks and punctuation don't matter, and the last word may be unfinished. Titles first, then the threads with the latest activity.
2. **All words in one message**, in any order.
3. **Words spread over the thread**, only when 1 and 2 found nothing.

A query in quotes gives the exact phrase only, with its last word complete. A thread is listed once, with its newest matching message; a click opens the thread at that message. Hidden threads (children, plugins' helpers) are left out.

`server/search/find.ts` reads bb's index, the tables `thread_search_segments` and `thread_search_segments_fts` in `bb.db`, read-only. They are not a public API: if a bb update changes them, the panel shows bb's own results and says so, and the plugin's log has the reason.
