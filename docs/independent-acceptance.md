# Independent installation and recovery rehearsal

A developer who did not implement IntelliFAQ should run this rehearsal using the public documentation alone. Record what actually happened in [issue #123](https://github.com/HariN999/IntelliFAQ/issues/123). Keep passwords, JWTs, private environment files, full database URIs and customer questions out of evidence.

**Target candidate baseline:** `edefe0c0ade5b3efe04348427f10f9fad5abeab4` (PR `#173` merge; tree `d676350466a7d40b74c1cc9d78c3d0591538d660`). If a later Stage 6 verification commit is merged before rehearsal, record that exact commit and image digest below.

**Prerequisites:** Clean **Linux AMD64** host with Docker Engine (BuildKit enabled), **Docker Compose 2.30+**, at least **4 GiB RAM** available to Docker (2 vCPU / 4 GiB is an unverified pilot estimate; 8 GiB gives more headroom), sufficient disk for the ~2.3 GB image and MongoDB volumes, `curl`, `sha256sum`, `python3`, and `openssl` (1.1.1+ if testing controlled HTTPS staging). A modern desktop browser is required. No external AI API key or public domain is required.

| Record before starting | Actual value |
| --- | --- |
| Tester, date, OS and CPU architecture | |
| CPU, RAM, free disk, Docker and Compose versions | |
| Source commit or package run, image digest and checksum result | |
| MongoDB version and bundled or external topology | |
| Two disposable host origins, service origin, browser | |

1. **Install.** Start on a clean Linux AMD64 host. Use the [README Quick Start](../README.md) for a source checkout or the [operator guide](operations.md) for a versioned package. Use a new Compose project, storage and private configuration directory. Record build/download time, disk use and the first confusing step. Initialize your own administrator password, configure the database and run the fresh-install index command. Check health and sign in at `/admin/`. Confirm onboarding shows zero projects. Before creating anything, inspect the project, FAQ and unanswered-question collections for zero documents. Embeddings are stored inside FAQ documents.
2. **Publish.** Create two projects. Give each a different question and a distinctive answer. Ask each draft question publicly before publishing and record the fallback. Publish both. Ask a paraphrase in each widget and verify the intended answer. Ask the other site's question and verify its private project data stays isolated.
3. **Embed once.** In Integration copy the first project's floating HTML and the second project's inline HTML. Place each in a separate test site. Include an ordinary host navigation link. Record the two dashboard snippets, original host URLs and SHA-256 of each host file. Serve the files from separate origins and keep the host servers running through the remaining steps.
4. **Update centrally.** Edit a published answer. Add and publish another FAQ with a distinct topic, then unpublish the original. Ask again after each action. Change the floating widget's title, accent, greeting and suggestions and save. Reload the original host page. Verify all four changes and verify the other project's answers and appearance. Repeat the same content and appearance changes on the inline project and verify the floating project still shows its saved values. Compare both snippets and host file hashes with the originals. Record any host edit or redeploy that was necessary.
5. **Inspect the inbox.** Send a unique unmatched visitor question and find it only in its project's inbox. Record the group count. Edit an unsaved dashboard preview, try its disabled search controls, discard the edit and confirm both inboxes are unchanged.
6. **Exercise an outage.** With only rehearsal traffic, stop the application and the rehearsal database. Open both hosts while the service is unavailable and use each site's own navigation. Restart the same services on the original storage. Reload both pages and verify retrieval, settings, inbox groups and draft/publication status.
7. **Restore separately.** Follow the [backup and restore procedure](operations.md#back-up-and-restore-the-application-database). Stop writers, checksum the archive and keep the original volume and configuration. Restore into a separate empty database with its own storage, network and credentials. Compare documents, indexes and both projects' behavior. Restart the original installation if validation fails. Record where the archive and private configuration are retained, without including credentials.
8. **Recover access.** On the rehearsal installation follow [administrator recovery](admin-recovery.md). Verify the old password and an old session fail after recreation, the new password succeeds, and projects still work. For rollback use the original image, configuration and retained database as described in the [operator guide](operations.md). Record the commands or documentation sections that required help.

| Step | Expected result | Actual result and evidence | Time or friction | Pass, fail or blocked |
| --- | --- | --- | --- | --- |
| Install and empty state | Empty database and healthy sign-in | | | |
| Publish and isolate | Draft fallback and correct published answers | | | |
| Integrate and update | Same snippets and file hashes | | | |
| Inbox and preview | Correct project and counts | | | |
| Outage and restart | Hosts usable, data retained, widgets recover | | | |
| Archive and restore | Independent destination matches source | | | |
| Credential recovery | Fresh session works with original data | | | |

## Evidence submission template

Copy and complete this block in [issue #123](https://github.com/HariN999/IntelliFAQ/issues/123) with all secrets, tokens, full URIs, and personal questions redacted:

```text
Tester role / date:
OS / architecture / CPU / RAM / free disk:
Docker / Compose versions:
Tested commit SHA / package artifact URL / image digest / SHA256SUMS result:
Topology (bundled or external MongoDB version):
Browser:
Steps passed / failed / blocked:
First confusing documentation step or command needing help:
Backup checksum verified & restore snapshot matched (yes/no):
Admin password reset invalidated old password & old JWT (yes/no):
Rollback outcome (if exercised):
Additional limitations or unexpected behavior observed:
```

## Known limitations to expect during rehearsal

- **Root URL redirects to `/admin/`:** There is no unauthenticated standalone search page at `/`; project-scoped visitor search lives at `/widget/?project_id=YOUR_PROJECT_ID`.
- **Single-worker rate limiters:** Public `/ask` enforces `60` requests/minute and `2` concurrent searches per process (`HTTP 429` with `Retry-After`); admin login throttles `5` failures/`60s`.
- **Retrieval scope:** `all-MiniLM-L6-v2` (`qa_v1`, `384`-dim, `256`-token window, English-focused) with `0.425` similarity threshold and `0.06` confidence margin (bypassed when a project has 1 published FAQ). Synthetic evaluation recorded `5.30%` incorrect-answer rate (`7/132`) vs an aspirational `<5%` target.
- **Embedding format compatibility:** Older `Q-only` cached vectors are lazily regenerated as `qa_v1` on public `/ask` (admin `test-search` is strictly read-only). Rollback to older `Q-only` builds lazily regenerates `Q-only` vectors.
- **Sizing and infrastructure:** `2 vCPU / 4 GiB RAM` is an unverified planning estimate. Target-infrastructure TLS, DNS, reverse proxy, and off-host backup durability remain deployment-specific.
- **Widget focus ring and chip height:** With very pale custom accents (e.g., `#ffffff`, `#fff1aa`), widget focus outlines inherit `--faq-accent` instead of a neutral high-contrast color; suggestion chips have `min-height: 34px` (`>= 24px` WCAG 2.5.8 AA, below `44px` target).

Attach redacted evidence, limitations, assistance received and the rollback outcome. Leave the issue open for maintainer review of the independent developer's results.
