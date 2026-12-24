# Phase 8 closeout assessment

Phase 8 automated staging and package verification are separate from external
deployment and independent human acceptance. Issues #116–122 are merged and
closed. #123 remains open pending independent human verification and approval.

| Issue | Implementation and evidence | Remaining limitation |
|---|---|---|
| [#116](https://github.com/HariN999/intellifaq/issues/116) | Merged [#124](https://github.com/HariN999/intellifaq/pull/124); [trusted local HTTPS](https://github.com/HariN999/intellifaq/actions/runs/50309921104) | Local CA, loopback only; no public DNS or hosting |
| [#117](https://github.com/HariN999/intellifaq/issues/117) | Merged [#125](https://github.com/HariN999/intellifaq/pull/125); [TLS/mTLS, JWT, framing and private port checks](https://github.com/HariN999/intellifaq/actions/runs/50328589507) | No external firewall, public certificate or adversarial traffic validation |
| [#118](https://github.com/HariN999/intellifaq/issues/118) | Merged [#126](https://github.com/HariN999/intellifaq/pull/126); [independent HTML browser evidence](https://github.com/HariN999/intellifaq/actions/runs/50336291156) | Local trusted HTTPS and synthetic site |
| [#119](https://github.com/HariN999/intellifaq/issues/119) | Merged [#127](https://github.com/HariN999/intellifaq/pull/127); [React lifecycle and project isolation](https://github.com/HariN999/intellifaq/actions/runs/50357979426) | Example React integration only |
| [#120](https://github.com/HariN999/intellifaq/issues/120) | Merged [#128](https://github.com/HariN999/intellifaq/pull/128); [browser publication, fallback and inbox evidence](https://github.com/HariN999/intellifaq/actions/runs/50482881896) | Synthetic questions and projects |
| [#121](https://github.com/HariN999/intellifaq/issues/121) | Merged [#129](https://github.com/HariN999/intellifaq/pull/129); [restart and isolated restore evidence](https://github.com/HariN999/intellifaq/actions/runs/50484330408) | Single-node MongoDB rehearsal; operator-specific retention and cutover unverified |
| [#122](https://github.com/HariN999/intellifaq/issues/122) | Merged [#130](https://github.com/HariN999/intellifaq/pull/130); [performance report](../staging-performance.md) | Sustained eight-client traffic rejected 93–95% with HTTP 429; zero unexpected errors does not establish production capacity. 2 vCPU / 4 GiB is an unverified planning estimate |
| [#123](https://github.com/HariN999/intellifaq/issues/123) | Standalone package and automated independent-installation rehearsal passed in [final distribution run 50495837909](https://github.com/HariN999/intellifaq/actions/runs/50495837909); PR review pending | Independent developer acceptance remains outstanding |

## Independent installation friction review

The previous artifact contained only the OCI archive, manifest and image
metadata. Its guide required a matching source checkout to obtain Compose
files and the backup helper. The revised archive includes checksummed
operator files and guides; no checkout is needed for normal installation.
The old prerequisite list included Git and omitted the host Python 3
requirement for integrity verification. The revised guide distinguishes
operator prerequisites from CI browser test tooling. The old bundled
instructions used `--pull never` without an explicit initial MongoDB pull.
The external database address and network example was also incomplete for
an independently managed Docker database. The revised guide describes
the separate network overlay and named storage, authenticated reachability
check, hidden administrator initialization, backup and restore, credential
recovery and safe uninstallation. The preview remains loopback-only; the
controlled HTTPS staging guide describes the separately tested boundary.

The automated rehearsal uses fresh runners to download and verify the same
versioned package. Repository checkout is for test driver scripts only. A
browser driver automates documented dashboard operations and Python drives
the hidden prompts, checks API responses and compares database snapshots.
Neither test driver is required for normal operation. No tester feedback
has been obtained. CI results and unexpected interventions are recorded here and in the PR. Initial distribution run 50494461855 verified package integrity,
credential setup and startup in both modes, then timed out in the browser
driver: the row selector depended on rendered question text that becomes an
input value during editing. The driver now selects the visible editor. No
operator command or application behavior changed to bypass the failure.

## Automated rehearsal evidence

The primary verified installation evidence is
[final distribution run 50495837909](https://github.com/HariN999/intellifaq/actions/runs/50495837909).
It tested merge commit `781ce7f9b504460d45593c5d3eb66c18fe28f821` for PR head
`68bdf95ee1fe090c44fb3fa6d15208b9e42b23ba` and produced the Linux AMD64 preview
image `smartfaq:0.6.0-preview.781ce7f9b504` with manifest digest
`sha256:830864bb06a4509eff898e0b67568a18f799608d1a506c7f84bba77d2086862d` and configuration digest
`sha256:1efa0fd56aacc7d39d85d0cc3296963141b389c8655ea1ea94a63946432f8567`.

The [package artifact 17312727265](https://github.com/HariN999/intellifaq/actions/runs/50495837909/artifacts/17312727265)
is retained for seven days. Both independent Linux AMD64 runners verified
the archive, manifest, configuration digest, image layers, labels, platform
and operator-file checksums before installing. Neither built the app.

[Earlier successful run 50495106836](https://github.com/HariN999/intellifaq/actions/runs/50495106836)
is historical rehearsal evidence for `smartfaq:0.6.0-preview.efb649e865cf`
and [artifact 17312432954](https://github.com/HariN999/intellifaq/actions/runs/50495106836/artifacts/17312432954).
Its manifest digest and artifact differ from the primary verified package.

| Operation | [Bundled](https://github.com/HariN999/intellifaq/actions/runs/50495837909/job/155808894330) | [External](https://github.com/HariN999/intellifaq/actions/runs/50495837909/job/155808894305) |
|---|---|---|
| Secure initialization, authenticated MongoDB, migration, health | Passed | Passed |
| Dashboard, independent project, draft/edit/publish/unpublish | Passed | Passed |
| Widget settings, generated floating and inline embeds | Passed | Passed |
| Published retrieval, fallback and inbox link | Passed | Passed |
| Stop/restart, retained project, FAQ, settings and inbox | Passed | Passed |
| Quiesced backup, checksum and separate restore | Passed | Passed |
| Exact snapshot of documents and indexes, original unchanged, occupied destination rejected | Passed | Passed |
| Hidden password reset, old password and JWT rejected | Passed | Passed |
| Ordinary Compose down retains volume; same package reinstall restores access | Passed | Passed |

The final tested revision passed all 17 CI jobs, including the existing HTTPS
security, integration, persistence, performance and upgrade rehearsals.
The package rehearsal used loopback HTTP and independently generated data,
credentials and storage. Existing local HTTPS evidence remains separate.
There was no undocumented operator intervention on the successful automated
run. The CI harness provisions disposable resources, drives the documented
operator steps and checks results. This does not prove that a first-time
human understands the instructions without assistance.

## Independent human acceptance (outstanding)

Ask a consenting developer who has not built IntelliFAQ to use a clean Linux
AMD64 machine with disposable storage. Give them the verified preview
artifact and its included operator guide. Do not provide undocumented commands
or developer credentials. Record the artifact digest, platform, completed
steps, time, confusing instructions, errors, questions, and every intervention.
Do not record passwords, tokens, private URIs or visitor data.

- [ ] Verify archive and image integrity, prerequisites and local image loading.
- [ ] Install with bundled MongoDB using new private credentials; check health and dashboard.
- [ ] Repeat with independently authenticated MongoDB and separate persistent storage.
- [ ] Create a new project; create, edit, publish and unpublish a FAQ.
- [ ] Save widget settings; integrate floating and inline widgets on a separate local site.
- [ ] Verify published answers, fallback group and inbox resolution.
- [ ] Stop and restart; confirm the projects, FAQs, settings and inbox persist.
- [ ] Back up while writers are stopped; verify checksum and restore into independent empty storage.
- [ ] Recover administrator password with the utility; check new login and rejected old session.
- [ ] Safely uninstall without deleting persistent storage; reinstall and verify data.
- [ ] Review upgrade/rollback, HTTPS/security, limitations and troubleshooting guidance.
- [ ] Record independent acceptance or unresolved blockers and obtain approval before closing #123.

## Readiness

Technical evidence supports a controlled single-worker pilot with the
documented constraints, with the automated package rehearsal successful; independent human
acceptance remains outstanding. Public internet deployment, public certificate management, real
operator data, sustained production capacity and public release readiness
remain unverified. No hosting, domain, stable image publication, release tag
or Phase 9 work is authorized. Phase 8 cannot be declared fully accepted
until #123's independent human requirement is satisfied or explicitly revised
by the project owner.
