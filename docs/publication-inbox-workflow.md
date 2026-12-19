# Publication and inbox workflow

Each website embeds the public widget with its own project ID. Installation owners manage FAQs and unanswered questions in the authenticated dashboard. Website developers only need the public HTTPS origin and project ID.

1. Ask a question through the inline or floating widget. When no published answer meets the retrieval threshold, the widget returns a fallback and the project inbox records the question.
2. Select the matching project in the dashboard and open Unanswered questions. Repeated normalized questions are grouped with a count. Separate projects keep separate groups.
3. Create a draft from the group, edit the question and answer in FAQs, and publish it. Alternatively link a group to an existing FAQ in the same project or dismiss it.
4. Ask again on the website. Published changes are available on the next request without rebuilding the site. Reload the widget to pick up changed display settings. Drafts and unpublished answers remain private.

Review actions may return a conflict if a visitor submits during review. Refresh the inbox and retry. A draft save can be retried using the same group. Linking records a review decision and does not change the linked FAQ. Dismissal removes the group from the open inbox. A later submission can reopen a group.

The widget preserves the question on network failure so a visitor can retry. A retry after the server already accepted a request can increment the count again. No visitor identity or exactly-once delivery is guaranteed. Keep backups and configure retention according to [operations](operations.md).

The disposable HTTPS browser workflow extends the [HTML](independent-html-integration.md) and [React](independent-react-integration.md) checks. It exercises both websites, authenticated review actions and persisted MongoDB state. It uses local test certificates and synthetic data. External deployment and sustained traffic remain unverified.
