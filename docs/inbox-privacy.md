# Inbox privacy and retention

## Data inventory

A fallback search for an existing project stores the visitor question in the
unanswered-question collection. The group key includes a normalized version
of the question and the project ID. Groups contain the original question,
submission count, latest received timestamp and a generation identifier.
Review can retain the last decision, its generation and review time. A link
decision contains a FAQ ID. A draft decision and an interrupted pending draft
can contain question and answer text. Historical per-submission documents
may also remain after import. Visitor IP addresses and bearer tokens are not
stored by the inbox. Treat questions and decisions as potentially sensitive.

The installation administrator can read and review inbox groups across all
projects. Public endpoints do not return inbox contents. Restrict database
access and protect administrator credentials. Avoid entering personal or
confidential information in questions.

## Recommended policy

Start with 90 days since the latest submission for open groups and 30 days
since review for reviewed groups. The operator can choose positive day counts.
There is no automatic deletion or migration on upgrade. Existing records stay
in place until an operator explicitly runs an approved cleanup. Reviewed
groups without a recorded review timestamp and legacy per-submission records
are skipped. Review those separately and approve a migration or deletion
procedure before changing them. Groups imported from legacy records and pending drafts are also skipped so review
recovery can finish.

Preview one project first, then obtain approval for the matching live data.
Run from the repository root with the installation's MONGODB_URI configured.

```sh
python backend/cleanup_inbox.py --project PROJECT_ID --open-days 90 --reviewed-days 30
python backend/cleanup_inbox.py --project PROJECT_ID --open-days 90 --reviewed-days 30 --apply
```

The second command permanently deletes matching live inbox groups. The
preview is a count at the time of the query, so concurrent submissions or
reviews may change the result. Cutoffs use UTC and delete records strictly
older than the cutoff. Repeat submissions refresh the open timestamp and
clear previous review metadata. Cleanup targets only the specified project
and inbox collection. It never deletes linked FAQs. Run periodically through
operator-controlled scheduling only after approving the policy.

## Backups and logs

Database archives may contain visitor text, FAQ data and review decisions.
Deleting live groups does not erase historical backup archives. Restrict
access, encrypt backups, define a separate archive expiry and securely
dispose of expired copies according to your policy. A restore may reintroduce
expired records. Preview and reapply the approved cleanup after restoration.

The application returns generic validation and unexpected-error responses
and logs error types without request content or database exception text.
The packaged server disables access logging. Configure any reverse proxy,
custom server, monitoring and database logs to avoid request bodies,
Authorization headers, credentials and sensitive query strings. Do not enable
verbose driver logging in production.
