# Independent installation and recovery acceptance

A first-time user or developer who did not implement IntelliFAQ should run this checklist using the official published release assets and public documentation alone (no repository clone required). Record results in [issue #123](https://github.com/HariN999/IntelliFAQ/issues/123). **Never share passwords, JWTs, MongoDB credentials, private `.env` contents, full database URIs, or private visitor questions.**

**Current release status:**

- **Published prerelease:** [`v1.0.0-rc.1`](https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.0-rc.1) (`ghcr.io/harin999/intellifaq:1.0.0-rc.1`, digest `sha256:f4f5179a6a85bbfd0d3e21cc230429098a43211f97c9002954ede9cab79c5156`).
- **Supporting Windows AMD64 test:** Real-user end-to-end testing of `v1.0.0-rc.1` succeeded on Windows AMD64 (Docker Desktop `4.103.0`, Docker Engine `29.10.2`), including clean install, setup, FAQ search, floating/inline widgets, password reset, backup/checksum, and isolated restore into a second installation on port `8081`.
- **Remaining gate:** Windows user testing is supporting evidence, **not** a substitute for independent **Linux AMD64** human acceptance and optional public HTTPS verification. Record the exact release tag (`v1.0.0-rc.2` once published, or newer) and image digest you test below. **Leave issue #123 open** until independent acceptance criteria are met.

**Prerequisites:** Clean **Linux AMD64** host with Docker Engine, **Docker Compose 2.30+**, at least **4 GiB RAM** available to Docker (2 vCPU / 4 GiB is an unverified pilot estimate; 8 GiB gives more headroom), sufficient disk for the ~2.3 GB image and MongoDB volume, `curl`, `sha256sum`, and a modern desktop browser. No Git clone, Python, Node.js, OpenSSL, `gh` CLI, or paid AI API key is required.

| Record before starting | Actual value |
| --- | --- |
| Tester, date, OS and CPU architecture | |
| CPU, RAM, free disk, Docker and Compose versions | |
| Release tag / asset URL, image digest and `SHA256SUMS` result | |
| MongoDB version and bundled or external topology | |
| Access URL (local `http://localhost:8080/` or public HTTPS), browser | |

## Acceptance Checklist

1. **Prerequisites & download.** On a clean Linux AMD64 host without cloning the repo, download `compose.yaml` and `SHA256SUMS` from the official GitHub Release and verify the checksum (`grep '  compose\.yaml$' SHA256SUMS | sha256sum -c -`). Record download time and any missing prerequisite details.
2. **Setup & login.** Run `docker compose run --rm setup`. Confirm the prompt states the **minimum 12 characters** requirement before password entry and hides typing. Run `docker compose up -d --wait`, wait for both `app` and `mongo` to report healthy, open `http://localhost:8080/` (confirm redirect to `/admin/`), and sign in. Confirm a fresh installation starts with zero projects and no demo data.
3. **Project & FAQ creation.** Create two isolated projects (or at minimum one project with both a draft and a published FAQ). Verify drafts are not returned by public search and published FAQs match paraphrased visitor queries. Verify project boundaries stay isolated.
4. **Floating & inline integration.** Copy both snippets from **Integration** into a separate HTML test page (using local or test HTTPS origins). Confirm the floating panel header has no decorative sparkle icon, the inline widget does not display a hardcoded `Inline FAQ` label, both keep accessible labels (`title="Website FAQ"` on inline iframe), and edits to FAQ text or widget appearance apply centrally without changing the snippets.
5. **Restart & persistence.** Run `docker compose restart`, then `docker compose down` (without `-v`) followed by `docker compose up -d --wait`. Confirm projects, FAQs, widget settings, and login still work.
6. **Administrator password recovery.** Click **Forgot credentials?** on the login screen and follow the displayed terminal commands (`docker compose run --rm setup reset-password` then `docker compose restart app`). Confirm the old password and any prior session fail, the new password signs in, and existing projects/FAQs remain intact.
7. **Backup & isolated restore.** Stop `app`, run `docker compose run --rm maintenance backup`, restart `app`, and verify the backup directory contains `database.archive.gz` and passing `SHA256SUMS`. Create a **second isolated installation** (new directory, separate volume, `INTELLIFAQ_PORT=8081` in `.env`, independent `setup`), restore the archive into that empty database, and confirm restored projects/FAQs are visible while signing in with the second installation's own credentials. Clean up **only** the disposable test installation.
8. **Updates UI check.** Open **Settings → Software updates** and verify prerelease vs stable status wording accurately reflects whether a stable release exists (never claiming a misleading "Up to date" when no stable release is published).
9. **Optional public HTTPS verification** (when infrastructure exists). Configure a reverse proxy with TLS and `INTELLIFAQ_PUBLIC_WIDGET_ORIGIN`, confirm remote browser access and cross-origin widget embeds work, and verify `localhost` warnings disappear in **Integration**.
10. **Friction & error reporting.** Record every confusing command, slow download, error message, or documentation gap.

| Step | Expected result | Actual result and evidence | Friction / notes | Pass, fail or blocked |
| --- | --- | --- | --- | --- |
| Prerequisites & checksum | Clean download, valid `SHA256SUMS` | | | |
| Setup & login | 12-char hint, healthy startup, empty onboarding | | | |
| Project & FAQ retrieval | Draft excluded, published matched, isolated | | | |
| Floating & inline widgets | Clean headers, central updates, unchanged snippets | | | |
| Restart & persistence | Data intact after `restart` and `down` / `up` | | | |
| Password recovery | Old password/JWT rejected, data preserved | | | |
| Backup & isolated restore | Verified archive restores into port `8081` test install | | | |
| Updates UI wording | Accurate prerelease / no-stable status | | | |
| Public HTTPS (optional) | TLS access and remote embeds succeed | | | |

## Redacted Evidence Template

Post in [issue #123](https://github.com/HariN999/IntelliFAQ/issues/123) after removing all secrets, tokens, full URIs, and private questions:

```text
Tester role / date:
OS / architecture / CPU / RAM / free disk:
Docker / Compose versions:
Release tag / image digest / SHA256SUMS result:
Topology (bundled or external MongoDB version):
Browser:
Steps passed / failed / blocked:
First confusing step or documentation friction:
Backup checksum verified & isolated restore matched (yes/no):
Password reset invalidated old password & old JWT (yes/no):
Public HTTPS tested (yes/no + outcome):
Redacted log excerpts or unexpected behavior:
```

## Known Limitations to Expect

- **Root URL redirects to `/admin/`:** There is no unauthenticated search page at `/`; project-scoped visitor search lives at `/widget/?project_id=YOUR_PROJECT_ID`.
- **Server-side password recovery:** Intentionally terminal-based (no email reset, OTP, or public reset endpoint).
- **Single-worker rate limiters:** Public `/ask` enforces `60` requests/minute and `2` concurrent searches per process (`HTTP 429` with `Retry-After`); admin login throttles `5` failures/`60s`.
- **Retrieval scope:** `all-MiniLM-L6-v2` (`qa_v1`, `384`-dim, `256`-token window, English-focused) with `0.425` similarity threshold and `0.06` confidence margin (bypassed when a project has 1 published FAQ).
- **Manual backups:** Database archives do not contain `./config/` or `.env`; preserve both separately.
- **Sizing:** `2 vCPU / 4 GiB RAM` is an unverified planning estimate.
