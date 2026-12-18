# Concurrent operations and recovery

FAQ and inbox operations use single-document atomic MongoDB updates.
The supported deployment includes standalone MongoDB. Multi-document
transactions are not required.

## Inbox reviews

A review captures the current submission count and checks it again when
closing the group. A submission arriving before the closing write causes a
conflict (HTTP 409), preserving the count. Refresh the inbox and retry after
reviewing the updated count. A submission arriving after closure reopens the
group with a new generation. Draft saves reserve the decision and use the
generation as the FAQ ID. Retry the same pending draft after an interruption.
Concurrent retries reuse that ID. A different decision cannot replace a
pending draft.

A draft can exist before the inbox update completes. The next matching retry
finishes the review. There is no transaction spanning the two collections.
An administrator deleting the draft while a save is in flight can affect
recovery. Avoid deleting pending drafts. Linked FAQ references can become
dangling if the FAQ is deleted concurrently or later.

## FAQ edits and retrieval

Question edits clear cached embeddings in the same write. Embedding cache
writes match the project, FAQ ID and original question. A late cache write
cannot attach to a changed question or recreate a deleted FAQ. Concurrent
edits use last-write-wins semantics. Searches already in progress may return
a snapshot that predates an edit or deletion.

## Outages and cleanup

A failed write can have an unknown outcome after a connection loss. Review
retries reuse the generation and decision while the result is retained.
Visitor submissions have no idempotency key. Retrying an acknowledged or
ambiguous submission can increase the count again. If recording a fallback
fails, the visitor still receives the fallback response and the inbox entry
may be missing. Operators should monitor the sanitized warning and restore
MongoDB availability.

Cleanup rechecks age and state in each delete query. A concurrent submission
that refreshes an open group before deletion protects it from the old cutoff.
Pending drafts and legacy-imported groups are excluded. Cleanup can win a
race against a review of an expired group, in which case the review may return
404. Preview counts can change before apply. Pause traffic and reviews when
an exact cleanup set is required. Legacy-imported groups need a separately
approved migration before deletion so interrupted imports cannot resurrect
deleted records.

These guards work across application workers sharing the same MongoDB
collections. They do not provide distributed transactions or exactly-once
delivery. Test with the deployment's MongoDB topology before scaling.
