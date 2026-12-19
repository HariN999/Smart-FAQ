# Staging persistence and recovery

Run `python3 scripts/test_staging_recovery.py` on Linux AMD64 with Docker, Compose 2.30+, Python 3 and OpenSSL. The test builds the packaged app and creates two uniquely named loopback HTTPS stacks. Each has its own authenticated MongoDB volume and private configuration. Only test-owned stacks and images are removed.

The rehearsal creates two projects with published and draft FAQs, settings and grouped inbox history. It compares canonical MongoDB documents and indexes after application recreation, database restart and restoration. It checks HTTPS login, public answers and settings on the restored installation. It also checks rejection of incorrect credentials, an invalid archive and a nonempty destination. The source is checked again before it is resumed.

## Operator procedure

Follow the [operator backup and restore guide](operations.md) for the exact commands. Stop all writers before the dump and keep them stopped for a consistent standalone backup. Verify SHA-256 checksums. Store the archive and checksum securely off-host. Restore into a separate empty compatible MongoDB instance with its own storage and credentials. Never restore over a live installation. Verify document counts, project settings, publication states, inbox history, indexes, administrator login and known answers before cutover.

The archive includes application collections and indexes, including visitor questions and stored embeddings. It excludes administrator password hashes, JWT keys, MongoDB account credentials, TLS keys and deployment configuration. Back these up separately in protected secret storage. A restored database needs a correctly configured application and matching administrator configuration.

For rollback, stop writers, retain both databases and the verified archive, and point the previous compatible application configuration at the verified source or recovery instance. Verify health, login and retrieval before resuming traffic. Reconcile writes received after the backup before switching. A failed restore can leave a partial destination. Preserve it for inspection and retry on a fresh empty instance.

The rehearsal covers a standalone MongoDB 8.0 installation. It does not establish point-in-time recovery, replicated or managed database backup guarantees, off-host durability or production recovery time. No external infrastructure is provisioned.
