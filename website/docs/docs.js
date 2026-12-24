(() => {
  const GROUPS = ["Getting Started", "User Guide", "Integration", "API Reference", "Operations"];

  const PAGES = [
    {
      id: "introduction",
      group: "Getting Started",
      title: "Introduction",
      lead: "IntelliFAQ is an open-source (MIT), self-hosted semantic FAQ platform built with FastAPI, React, MongoDB 8.0, and local SentenceTransformers embeddings.",
      sections: [
        {
          id: "what-intellifaq-is",
          h: "What IntelliFAQ is",
          html: `<p>IntelliFAQ retrieves answers strictly from administrator-approved, published FAQs rather than generating unverified replies. Semantic embeddings run locally on CPU using <code>all-MiniLM-L6-v2</code>—no paid AI APIs, subscriptions, or external inference accounts are required.</p>
<ul>
  <li><strong>Install once:</strong> One self-hosted Docker deployment serves multiple isolated website projects.</li>
  <li><strong>Embed once:</strong> Stable HTML, React, and Next.js snippets contain only your service origin and public project ID.</li>
  <li><strong>Manage centrally:</strong> Routine FAQ edits, publications, and widget appearance updates take effect without redeploying host websites.</li>
  <li><strong>Own your data:</strong> FAQs, embeddings, widget settings, and unanswered-question groups live in your own MongoDB instance.</li>
</ul>`,
        },
        {
          id: "clean-install-contract",
          h: "Clean-install contract",
          html: `<p>Every fresh IntelliFAQ installation starts with zero projects, zero FAQs, zero embeddings, zero unanswered questions, and no seeded demonstration records. After initializing indexes and signing in at <code>/admin/</code>, you create your first project explicitly.</p>`,
        },
        {
          id: "architecture",
          h: "Request flow",
          code: {
            lang: "text",
            body: `Host Website (floating loader.js or inline iframe)\n        ↓  POST /ask { project_id, question }\nFastAPI Service (public limits + JWT admin routes)\n        ↓  all-MiniLM-L6-v2 local CPU embedding\nMongoDB 8.0 (projects, faqs, embeddings, unanswered_questions)`,
          },
        },
      ],
    },
    {
      id: "quick-start",
      group: "Getting Started",
      title: "Quick Start",
      lead: "Deploy a self-hosted IntelliFAQ installation with bundled MongoDB 8.0 using Docker Compose and private owner-only environment files.",
      sections: [
        {
          id: "clone",
          h: "1. Clone the repository",
          html: `<p>Use Linux AMD64, Docker Engine, Compose 2.30 or later, Git, OpenSSL and curl. The source build downloads dependencies and the pinned model. The resulting image runs inference locally. For a prebuilt package and sizing guidance, see the <a href="https://github.com/HariN999/IntelliFAQ/blob/main/docs/operations.md">operator guide</a>.</p>`,
          code: {
            lang: "bash",
            body: `git clone https://github.com/HariN999/IntelliFAQ.git\ncd IntelliFAQ`,
          },
        },
        {
          id: "configure-env",
          h: "2. Initialize private environment files",
          html: `<p><code>compose.yaml</code> and <code>compose.mongo.yaml</code> read two owner-only (<code>0600</code>) files stored outside Git via <code>INTELLIFAQ_ENV_FILE</code> and <code>INTELLIFAQ_MONGO_ENV_FILE</code>.</p>`,
          code: {
            lang: "bash",
            body: `set -e\nconfig_dir="$HOME/.config/intellifaq"\nmkdir -p "$HOME/.config" && mkdir -m 700 "$config_dir"\nexport INTELLIFAQ_ENV_FILE="$config_dir/admin.env"\nexport INTELLIFAQ_MONGO_ENV_FILE="$config_dir/mongo.env"\nexport COMPOSE_PROJECT_NAME=intellifaq-pilot\n\ndocker build --platform linux/amd64 -t intellifaq:local .\ndocker run --rm -it --user "$(id -u):$(id -g)" \\\n  --mount "type=bind,src=$config_dir,dst=/config" \\\n  intellifaq:local python setup_admin.py --env-file /config/admin.env init\n\n(\n  umask 077\n  mongo_password="$(openssl rand -hex 32)"\n  printf 'MONGO_INITDB_ROOT_USERNAME=intellifaq\\nMONGO_INITDB_ROOT_PASSWORD=%s\\n' "$mongo_password" > "$INTELLIFAQ_MONGO_ENV_FILE"\n  printf 'MONGODB_URI=mongodb://intellifaq:%s@mongo:27017/intellifaq?authSource=admin\\n' "$mongo_password" >> "$INTELLIFAQ_ENV_FILE"\n)`,
          },
        },
        {
          id: "init-and-start",
          h: "3. Initialize indexes & start",
          html: `<p>Use <code>--indexes-only</code> on a fresh installation so MongoDB indexes are created without inserting a default project or sample data.</p>`,
          code: {
            lang: "bash",
            body: `docker compose -f compose.yaml -f compose.mongo.yaml up -d --wait mongo\ndocker compose -f compose.yaml -f compose.mongo.yaml run --rm app python migrate_default_project.py --indexes-only\ndocker compose -f compose.yaml -f compose.mongo.yaml up -d --wait\ncurl --fail http://127.0.0.1:8080/healthz`,
          },
          after: `<p>Open <code>http://127.0.0.1:8080/admin/</code> to sign in, create your first project, publish an FAQ, and copy your widget snippet from <strong>Integration</strong>.</p>`,
        },
      ],
    },
    {
      id: "installation",
      group: "Getting Started",
      title: "Installation & configuration",
      lead: "Supported Compose overlays, database modes, and runtime environment variables verified against compose.yaml and backend/settings.py.",
      sections: [
        {
          id: "env-vars",
          h: "Environment variables",
          html: `<div class="docs-table-wrap"><table class="docs-table">
<thead><tr><th>Variable</th><th>Required</th><th>Purpose</th></tr></thead>
<tbody>
  <tr><td><code>INTELLIFAQ_ENV_FILE</code></td><td>Yes</td><td>Private <code>0600</code> app env file containing admin credentials, <code>JWT_SECRET_KEY</code>, and <code>MONGODB_URI</code>.</td></tr>
  <tr><td><code>INTELLIFAQ_MONGO_ENV_FILE</code></td><td>Bundled</td><td>Private <code>0600</code> MongoDB env file with root username and password.</td></tr>
  <tr><td><code>INTELLIFAQ_IMAGE</code></td><td>No</td><td>Container image tag (defaults to <code>intellifaq:local</code>).</td></tr>
  <tr><td><code>INTELLIFAQ_PORT</code></td><td>No</td><td>Loopback host port mapped to container port <code>8000</code> (defaults to <code>8080</code>).</td></tr>
  <tr><td><code>INTELLIFAQ_PUBLIC_WIDGET_ORIGIN</code></td><td>No</td><td>Canonical public HTTPS origin emitted in embed snippets for split-host setups.</td></tr>
  <tr><td><code>ADMIN_TRUSTED_ORIGINS</code></td><td>No</td><td>Comma-separated exact origins allowed for cross-origin admin CORS (no wildcards).</td></tr>
</tbody>
</table></div>`,
        },
        {
          id: "external-mongo",
          h: "External MongoDB",
          html: `<p>To connect to a separately managed MongoDB server, add its <code>MONGODB_URI</code> (plain <code>KEY=value</code> without quotes) to <code>INTELLIFAQ_ENV_FILE</code>, run <code>migrate_default_project.py --indexes-only</code> once, and start using <code>compose.yaml</code> alone (or with <code>compose.external.yaml</code> for a dedicated Docker network).</p>`,
        },
      ],
    },
    {
      id: "projects",
      group: "User Guide",
      title: "Managing projects",
      lead: "Each website gets its own isolated project inside one IntelliFAQ installation.",
      sections: [
        {
          id: "onboarding",
          h: "First-project onboarding",
          html: `<p>When no projects exist, <code>/admin/</code> opens the first-project creation form directly. Enter a display name and choose <strong>Create project</strong>. Display names can differ from the immutable <code>_id</code> used as the public routing identifier.</p>
<figure class="docs-figure">
  <img src="./assets/projects-onboarding.png" alt="IntelliFAQ first-project onboarding screen showing the Create your first website project form" loading="lazy">
  <figcaption>A fresh installation starts empty and guides you directly to creating your first website project.</figcaption>
</figure>`,
        },
        {
          id: "switching",
          h: "Switching & edit protection",
          html: `<p>Use the sidebar project switcher (accessible popover listbox with keyboard arrow navigation) to switch contexts. Unsaved FAQ edits, inbox review drafts, or widget settings changes trigger a confirmation prompt before leaving the active project or logging out.</p>`,
        },
      ],
    },
    {
      id: "faqs",
      group: "User Guide",
      title: "Authoring & publishing FAQs",
      lead: "Control exactly what visitors can retrieve through an explicit draft and publish workflow.",
      sections: [
        {
          id: "lifecycle",
          h: "Draft, publish, edit & unpublish",
          html: `<ul>
  <li>New FAQs are saved as <strong>drafts</strong> and excluded from public search.</li>
  <li>Choosing <strong>Publish</strong> makes the FAQ searchable immediately on the next visitor query.</li>
  <li>Editing a published question or answer updates its persisted embedding so retrieval stays accurate.</li>
  <li>Choosing <strong>Unpublish</strong> removes the answer from public search immediately without deleting it.</li>
</ul>`,
        },
        {
          id: "filtering",
          h: "Searching & filtering",
          html: `<p>Combine text search (matching questions and answers) with the publication status filter (<strong>All</strong>, <strong>Published</strong>, <strong>Draft</strong>) within the selected project. Filters apply client-side without redundant API reads.</p>
<figure class="docs-figure">
  <img src="./assets/faqs-management.png" alt="IntelliFAQ FAQs page showing search input, status filter, and published and draft FAQ entries" loading="lazy">
  <figcaption>Review drafts, filter by publication status, and publish approved answers in one place.</figcaption>
</figure>`,
        },
        {
          id: "test-your-faqs",
          h: "Test Your FAQs",
          html: `<p>Open <strong>Test Your FAQs</strong> in the sidebar to try real visitor questions against the selected project’s published FAQs before embedding a widget. Test queries show the matched FAQ, returned answer, and confidence score, and never add records to Unanswered questions or modify FAQs or embeddings.</p>
<figure class="docs-figure">
  <img src="./assets/test-your-faqs.png" alt="Test Your FAQs page showing a matched published FAQ answer and confidence score" loading="lazy">
  <figcaption>Check how published FAQs respond to paraphrased questions before integrating on your site.</figcaption>
</figure>`,
        },
      ],
    },
    {
      id: "inbox",
      group: "User Guide",
      title: "Unanswered-question inbox",
      lead: "Systematically close knowledge gaps using grouped unmatched visitor queries.",
      sections: [
        {
          id: "master-detail",
          h: "Reviewing grouped queries",
          html: `<p>When <code>POST /ask</code> returns the fallback response for an existing project, the unmatched question is normalized and grouped by capitalization, whitespace, and trailing question marks. Repeated queries increment the group count and sort highest-frequency first.</p>
<ul>
  <li><strong>Create draft FAQ:</strong> Write an answer and save it as a draft under FAQs.</li>
  <li><strong>Link existing FAQ:</strong> Associate the group with an existing FAQ in the same project without altering search ranking.</li>
  <li><strong>Dismiss:</strong> Remove duplicate or out-of-scope questions from the open inbox.</li>
</ul>
<figure class="docs-figure">
  <img src="./assets/unanswered-inbox.png" alt="Unanswered questions master-detail inbox showing grouped visitor questions and review actions" loading="lazy">
  <figcaption>Grouped unmatched questions sorted by repeat count, with draft, link, and dismiss actions.</figcaption>
</figure>`,
        },
        {
          id: "pending-drafts",
          h: "Pending-draft recovery",
          html: `<p>If a draft-creation request cannot be confirmed after a network interruption, the inbox highlights the group with a <strong>Pending draft</strong> badge so you can safely resume the save without duplicating FAQs.</p>`,
        },
      ],
    },
    {
      id: "floating-widget",
      group: "Integration",
      title: "Floating widget",
      lead: "Drop one stable script tag before the closing body tag to mount an isolated Shadow DOM launcher.",
      sections: [
        {
          id: "floating-snippet",
          h: "Stable HTML snippet",
          html: `<p>Notice there are no editable appearance attributes (such as <code>data-title</code> or colors) in the snippet. Title, accent, contrast foreground, welcome message, and suggested questions are fetched dynamically with <code>Cache-Control: no-store</code>.</p>`,
          code: {
            lang: "html",
            body: `<script async src="https://faq.example.org/widget/loader.js?v=2" data-project-id="YOUR_PROJECT_ID"></script>`,
          },
        },
        {
          id: "floating-behavior",
          h: "Runtime & CSP behavior",
          html: `<ul>
  <li>Only the first configured launcher per page is mounted (duplicate tags are safely ignored).</li>
  <li>Minimize or press <code>Escape</code> to preserve the open conversation; Close clears the iframe state.</li>
  <li>Styles live inside an open Shadow DOM root, isolating the launcher from host-page CSS.</li>
  <li>If your host site uses a strict Content Security Policy, allow your IntelliFAQ origin in <code>script-src</code>, <code>style-src</code>, <code>connect-src</code>, and <code>frame-src</code>.</li>
</ul>
<figure class="docs-figure">
  <img src="./assets/integration-floating.png" alt="Integration page showing widget customization controls and a floating button widget preview on a sample website" loading="lazy">
  <figcaption>Preview the floating launcher and dialog live inside Integration before copying the snippet.</figcaption>
</figure>`,
        },
      ],
    },
    {
      id: "inline-widget",
      group: "Integration",
      title: "Inline widget",
      lead: "Embed semantic FAQ search directly inside any page section using a responsive iframe.",
      sections: [
        {
          id: "inline-snippet",
          h: "Stable iframe snippet",
          code: {
            lang: "html",
            body: `<iframe src="https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID" title="Website FAQ" width="100%" height="340" loading="lazy" style="border:0;"></iframe>`,
          },
        },
        {
          id: "standalone-link",
          h: "Standalone project search",
          html: `<p>The installation root (<code>/</code>) redirects to the administrator login at <code>/admin/</code>. To share or embed a direct, project-scoped full-page search experience without a floating launcher, use <code>https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID</code>.</p>
<figure class="docs-figure">
  <img src="./assets/integration-inline.png" alt="Integration page showing an inline FAQ embed card preview with custom title, welcome message, chips, and Ask button" loading="lazy">
  <figcaption>The inline widget renders with your project title, accent color, welcome message, and suggested questions.</figcaption>
</figure>`,
        },
      ],
    },
    {
      id: "react-integration",
      group: "Integration",
      title: "React & Next.js",
      lead: "Clean mount and unmount hooks prevent duplicate launchers during client-side route transitions.",
      sections: [
        {
          id: "react-floating",
          h: "React floating component",
          code: {
            lang: "jsx",
            body: `import { useEffect } from "react";\n\nexport function FloatingFAQ({ origin, projectId }) {\n  useEffect(() => {\n    const script = document.createElement("script");\n    script.async = true;\n    script.src = origin + "/widget/loader.js?v=2";\n    script.dataset.projectId = projectId;\n    document.body.append(script);\n    return () => {\n      script.intellifaqUnmount?.();\n      script.remove();\n    };\n  }, [origin, projectId]);\n  return null;\n}`,
          },
        },
        {
          id: "nextjs-floating",
          h: "Next.js App Router component",
          html: `<p>Mark the wrapper with <code>"use client";</code> so SSR never executes <code>document</code> APIs and navigation cleans up cleanly via <code>script.intellifaqUnmount?.()</code>.</p>`,
          code: {
            lang: "jsx",
            body: `"use client";\n\nimport { useEffect } from "react";\n\nexport function FloatingFAQ({ origin, projectId }) {\n  useEffect(() => {\n    const script = document.createElement("script");\n    script.async = true;\n    script.src = origin + "/widget/loader.js?v=2";\n    script.dataset.projectId = projectId;\n    document.body.append(script);\n    return () => {\n      script.intellifaqUnmount?.();\n      script.remove();\n    };\n  }, [origin, projectId]);\n  return null;\n}`,
          },
        },
      ],
    },
    {
      id: "api-reference",
      group: "API Reference",
      title: "REST API Reference",
      lead: "Verified against backend/app.py and backend/public_limits.py. FastAPI serves the live OpenAPI schema at /openapi.json and Swagger UI at /docs.",
      sections: [
        {
          id: "openapi",
          h: "Authoritative OpenAPI contract",
          html: `<div class="docs-callout"><strong>Single source of truth:</strong> FastAPI generates <code>/openapi.json</code> and interactive Swagger UI at <code>/docs</code> directly from the Pydantic models in <code>backend/app.py</code>. Use Swagger UI rather than maintaining a duplicate explorer.</div>`,
        },
        {
          id: "post-ask",
          h: "POST /ask",
          html: `<p>Public semantic search over published FAQs for one project. Max body: <code>8192</code> bytes (<code>413</code>). Max question: <code>1000</code> chars. Max <code>project_id</code>: <code>128</code> chars (default <code>"default"</code>). Process-local budget: <code>60</code> requests / <code>60s</code> and <code>2</code> concurrent inferences (<code>429</code> + <code>Retry-After</code>).</p>`,
          code: {
            lang: "json",
            body: `POST /ask\n{ "question": "How do I get started?", "project_id": "docs" }\n\n200 OK\n{ "answer": "Clone the repo and configure env files.", "confidence": 0.92 }`,
          },
        },
        {
          id: "routes",
          h: "Routes & authentication",
          html: `<div class="docs-table-wrap"><table class="docs-table">
<thead><tr><th>Route</th><th>Auth</th><th>Notes</th></tr></thead>
<tbody>
  <tr><td><code>GET /healthz</code></td><td>Public</td><td>Readiness probe (HTTP <code>503</code> if MongoDB is unavailable).</td></tr>
  <tr><td><code>POST /admin/login</code></td><td>Public (throttled)</td><td>Issues HS256 bearer JWT (2h expiry). 5 fails / 60s → <code>429</code>.</td></tr>
  <tr><td><code>GET /projects/{project_id}/widget-settings</code></td><td>Public</td><td>Returns saved settings + computed WCAG <code>foreground</code> (<code>Cache-Control: no-store</code>).</td></tr>
  <tr><td><code>GET / POST /admin/projects</code></td><td>JWT</td><td>List or create projects.</td></tr>
  <tr><td><code>DELETE /admin/projects/{project_id}</code></td><td>JWT</td><td>Permanently delete a project and all its FAQs, embeddings, unanswered questions, and widget settings.</td></tr>
  <tr><td><code>POST /admin/projects/{project_id}/test-search</code></td><td>JWT</td><td>Read-only retrieval test against published FAQs (same <code>qa_v1</code> question+answer embeddings, <code>0.425</code> min similarity, <code>0.06</code> top-two margin when &ge;2 FAQs exist, <code>256</code>-token embedding window, English-focused scope, and <code>search_budget</code> limits as <code>/ask</code>). Body: <code>{"question": "..."}</code> (&le;1000 chars). Returns <code>{"answer", "confidence", "matched", "matched_question"}</code>; never writes to FAQs, embeddings, settings, or the inbox.</td></tr>
  <tr><td><code>PUT /admin/projects/{project_id}/widget-settings</code></td><td>JWT</td><td><code>title</code> ≤80, <code>accent</code> <code>#RRGGBB</code>, <code>welcome</code> ≤300, ≤5 <code>suggestions</code> (≤200 chars each).</td></tr>
  <tr><td><code>GET / POST /admin/faqs</code></td><td>JWT</td><td>Scoped by <code>?project_id=</code>; <code>POST</code> creates a draft.</td></tr>
  <tr><td><code>PUT / DELETE /admin/faqs/{faq_id}</code></td><td>JWT</td><td>Scoped by <code>?project_id=</code>.</td></tr>
  <tr><td><code>PATCH /admin/faqs/{faq_id}/publication</code></td><td>JWT</td><td>Body: <code>{"published": true|false}</code>.</td></tr>
  <tr><td><code>GET /admin/unanswered-questions</code></td><td>JWT</td><td>Grouped unmatched queries scoped by <code>?project_id=</code>.</td></tr>
  <tr><td><code>POST /admin/unanswered-questions/{group_id}/review</code></td><td>JWT</td><td>Discriminated union <code>action</code>: <code>"draft"</code>, <code>"link"</code>, or <code>"dismiss"</code>.</td></tr>
</tbody>
</table></div>`,
        },
        {
          id: "errors",
          h: "Standard status codes",
          html: `<p><code>400</code> Invalid FAQ ID or Content-Length · <code>401</code> Invalid/expired credentials or token · <code>404</code> Project or FAQ not found · <code>413</code> Body exceeds 8,192 bytes · <code>422</code> Validation error · <code>429</code> Rate or capacity limit (respect <code>Retry-After</code>) · <code>500</code> / <code>503</code> Database or service unavailable.</p>`,
        },
      ],
    },
    {
      id: "security",
      group: "Operations",
      title: "Security boundaries",
      lead: "Explicit separation between public project content, protected admin operations, and private secrets.",
      sections: [
        {
          id: "visibility",
          h: "Public vs protected data",
          html: `<ul>
  <li><strong>Public:</strong> Published FAQ answers returned by <code>POST /ask</code> and project widget configuration from <code>GET /projects/{id}/widget-settings</code>. Project IDs are routing identifiers, never secrets.</li>
  <li><strong>Protected (JWT required):</strong> Draft FAQs, unanswered-question inbox, project creation, FAQ edits, and widget settings writes.</li>
  <li><strong>Headers:</strong> Admin responses enforce <code>X-Frame-Options: DENY</code> and <code>frame-ancestors 'none'</code>. Widget documents permit <code>frame-ancestors http: https:</code>. Public widget settings set <code>Cache-Control: no-store</code> and <code>X-Content-Type-Options: nosniff</code>.</li>
</ul>`,
        },
        {
          id: "auth-details",
          h: "Authentication & rate limits",
          html: `<p>Single-admin passwords use PBKDF2 hashes; sessions issue HS256 JWTs stored in tab-scoped <code>sessionStorage</code> (2-hour expiry). Rotate <code>JWT_SECRET_KEY</code> to revoke outstanding tokens. Login allows 5 failures per 60 seconds before returning <code>429</code>. Run one worker or enforce shared rate limits at a trusted reverse proxy.</p>`,
        },
      ],
    },
    {
      id: "backups",
      group: "Operations",
      title: "Backup & restoration",
      lead: "Verified archive and restore drill using backend/mongo_archive.sh inside the MongoDB 8.0 image.",
      sections: [
        {
          id: "backup-cmd",
          h: "Create a verified archive",
          html: `<p>From the checkout or extracted package, use the same Compose project, env files and network as the running installation. Create a mode-700 private backup directory and a mode-600 <code>source.json</code> inside it with a single <code>uri</code> field pointing to the authenticated MongoDB server without a database path. The source account needs read access to all application collections and their metadata. These commands use the bundled Quick Start network and database. Stop all IntelliFAQ writers while leaving MongoDB running. Store <code>admin.env</code>, <code>mongo.env</code>, and TLS material separately in your secrets backup.</p>`,
          code: {
            lang: "bash",
            body: `set -e\numask 077\nprivate="$HOME/.intellifaq/backups"\nmkdir -p -m 700 "$private"\ntest -f "$private/source.json"\narchive_dir=$(mktemp -d "$private/backup.XXXXXXXX")\ndocker compose -f compose.yaml -f compose.mongo.yaml stop app\ndocker run --rm -i --network intellifaq-pilot_default \\\n  -v "$PWD/backend/mongo_archive.sh:/run/archive.sh:ro" \\\n  -v "$private/source.json:/run/tools.json:ro" mongo:8.0 \\\n  sh /run/archive.sh backup intellifaq /run/tools.json > "$archive_dir/database.partial"\nmv "$archive_dir/database.partial" "$archive_dir/database.archive.gz"\n(cd "$archive_dir" && sha256sum database.archive.gz > SHA256SUMS)\ndocker compose -f compose.yaml -f compose.mongo.yaml up -d --wait app`,
          },
        },
        {
          id: "restore-cmd",
          h: "Restore into an empty database",
          html: `<p>In the same shell, set <code>TARGET_NET</code> to a Docker network that can reach a separate, empty MongoDB server. Prepare a private mode-600 <code>target.json</code> in the backup directory with a single <code>uri</code> field for that server, without a database path. The target account needs to list and create collections, insert documents and create indexes. Use the same database name as the backup. Verify the target is reachable on that network before restoring. Keep the app and migrations off the target until restoration completes. See the <a href="https://github.com/HariN999/IntelliFAQ/blob/main/docs/operations.md">operator guide</a> for permissions, verification and rollback.</p>`,
          code: {
            lang: "bash",
            body: `set -e\ntest -f "$private/target.json"\n(cd "$archive_dir" && sha256sum -c SHA256SUMS)\ndocker run --rm -i --network "$TARGET_NET" \\\n  -v "$PWD/backend/mongo_archive.sh:/run/archive.sh:ro" \\\n  -v "$private/target.json:/run/tools.json:ro" mongo:8.0 \\\n  sh /run/archive.sh restore intellifaq /run/tools.json < "$archive_dir/database.archive.gz"`,
          },
        },
      ],
    },
    {
      id: "upgrades",
      group: "Operations",
      title: "Upgrades & safe removal",
      lead: "Rehearse upgrades on isolated storage before switching production traffic.",
      sections: [
        {
          id: "upgrade-steps",
          h: "Standard upgrade sequence",
          html: `<ol>
  <li>Stop writers, create a checksummed backup, and verify it restores onto an empty copy.</li>
  <li>For standalone MongoDB 7.0 → 8.0, stop cleanly, start 8.0 with FCV kept at 7.0, and verify health before scheduling FCV changes.</li>
  <li>Run <code>python migrate_default_project.py</code> with the new image to ensure indexes (only migrates legacy unscoped FAQs if present).</li>
  <li>Start with <code>up -d --wait</code> and verify <code>/healthz</code>, project counts, and answers across isolated projects before reopening traffic.</li>
</ol>`,
        },
        {
          id: "safe-stop",
          h: "Stopping & uninstalling safely",
          html: `<p>Use <code>docker compose &lt;files&gt; down</code> <strong>without</strong> <code>-v</code> to remove containers while preserving the MongoDB volume. Never pass <code>down -v</code> unless permanent data deletion is explicitly intended and a verified backup exists.</p>`,
        },
      ],
    },
    {
      id: "troubleshooting",
      group: "Operations",
      title: "Troubleshooting",
      lead: "Quick checks for common deployment, authentication, and embedding issues.",
      sections: [
        {
          id: "common-issues",
          h: "Common issues",
          html: `<div class="docs-table-wrap"><table class="docs-table">
<thead><tr><th>Symptom</th><th>Cause &amp; fix</th></tr></thead>
<tbody>
  <tr><td><code>/healthz</code> returns <code>503</code></td><td>Check <code>MONGODB_URI</code>, container network reachability, and MongoDB health via <code>docker compose ps</code>.</td></tr>
  <tr><td><code>429</code> on sign-in or <code>/ask</code></td><td>Wait for <code>Retry-After</code> seconds before retrying; never run automatic retry loops.</td></tr>
  <tr><td>Widget blocked by CSP</td><td>Add your IntelliFAQ HTTPS origin to the host site's <code>script-src</code>, <code>style-src</code>, <code>connect-src</code>, and <code>frame-src</code> directives.</td></tr>
  <tr><td>Stale widget appearance</td><td>Confirm proxy does not strip <code>Cache-Control: no-store</code> on <code>/projects/{id}/widget-settings</code>; reload the host tab.</td></tr>
  <tr><td>Lost admin password</td><td>Run <code>python setup_admin.py --env-file /config/admin.env reset-password</code> inside a container mounting your private config directory (<code>--user "$(id -u):$(id -g)"</code>, <code>--mount "type=bind,src=$config_dir,dst=/config"</code>, installed image) to reset the password and rotate <code>JWT_SECRET_KEY</code>. Then recreate the app container so it loads the updated env file (a plain restart keeps the old environment), for example <code>docker compose -f compose.yaml -f compose.mongo.yaml up -d --no-build --pull never --no-deps --force-recreate --wait app</code>. See <a href="https://github.com/HariN999/IntelliFAQ/blob/main/docs/admin-recovery.md">admin-recovery.md</a> for source, external MongoDB, and secret-manager steps.</td></tr>
</tbody>
</table></div>`,
        },
      ],
    },
  ];

  const byId = Object.fromEntries(PAGES.map((p) => [p.id, p]));
  let activeId = "introduction";

  function escapeHtml(value) {
    return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  }

  let searchIndex = null;

  function textFromHtml(html) {
    if (!html) return "";
    const template = document.createElement("template");
    template.innerHTML = html.replace(/<\/(?:p|li|td|th|tr|div|figcaption|h[1-6])>|<br\s*\/?>/gi, " ");
    return template.content.textContent || "";
  }

  function getSearchIndex() {
    if (!searchIndex) {
      searchIndex = Object.fromEntries(
        PAGES.map((p) => {
          const parts = [p.title, p.lead];
          for (const s of p.sections) {
            parts.push(s.h, textFromHtml(s.html), s.code?.body || "", textFromHtml(s.after));
          }
          return [p.id, parts.join(" ").replace(/\s+/g, " ").toLowerCase()];
        }),
      );
    }
    return searchIndex;
  }

  function renderNav(filter = "") {
    const q = filter.trim().toLowerCase();
    const index = q ? getSearchIndex() : null;
    const nav = document.getElementById("docs-nav");
    nav.replaceChildren();
    let count = 0;

    for (const group of GROUPS) {
      const matches = PAGES.filter(
        (p) => p.group === group && (!q || index[p.id].includes(q)),
      );
      if (!matches.length) continue;
      count += matches.length;
      const box = document.createElement("div");
      box.className = "docs-nav-group";
      const h = document.createElement("div");
      h.className = "docs-nav-heading";
      h.textContent = group;
      box.append(h);
      for (const page of matches) {
        const a = document.createElement("a");
        a.href = `#${page.id}`;
        a.className = "docs-nav-link";
        a.textContent = page.title;
        if (page.id === activeId) a.setAttribute("aria-current", "page");
        a.addEventListener("click", () => closeDrawer());
        box.append(a);
      }
      nav.append(box);
    }

    if (!count) {
      const empty = document.createElement("p");
      empty.className = "docs-no-results";
      empty.textContent = `No docs matched "${filter.trim()}".`;
      nav.append(empty);
    }
  }

  function renderPage(id) {
    const page = byId[id] || PAGES[0];
    activeId = page.id;
    document.title = `${page.title} — IntelliFAQ Docs`;

    const idx = PAGES.findIndex((p) => p.id === page.id);
    const prev = idx > 0 ? PAGES[idx - 1] : null;
    const next = idx < PAGES.length - 1 ? PAGES[idx + 1] : null;

    const sectionsHtml = page.sections
      .map((s) => {
        const codeHtml = s.code
          ? `<div class="docs-code"><div class="docs-code-head"><span>${escapeHtml(s.code.lang)}</span><button type="button" class="docs-code-copy" data-copy>Copy</button></div><pre><code>${escapeHtml(s.code.body)}</code></pre></div>`
          : "";
        return `<section class="docs-section" id="${page.id}-${s.id}"><h2>${escapeHtml(s.h)} <a class="docs-anchor" href="#${page.id}-${s.id}" aria-label="Link to ${escapeHtml(s.h)}">#</a></h2>${s.html || ""}${codeHtml}${s.after || ""}</section>`;
      })
      .join("");

    const pagerHtml = `<nav class="docs-pager" aria-label="Documentation pagination">${
      prev
        ? `<a href="#${prev.id}"><span class="docs-pager-dir">← Previous</span><span class="docs-pager-title">${escapeHtml(prev.title)}</span></a>`
        : "<span></span>"
    }${
      next
        ? `<a class="docs-pager-next" href="#${next.id}"><span class="docs-pager-dir">Next →</span><span class="docs-pager-title">${escapeHtml(next.title)}</span></a>`
        : ""
    }</nav>`;

    const article = document.getElementById("docs-article");
    article.innerHTML = `<div class="docs-breadcrumb">Docs / ${escapeHtml(page.group)} / ${escapeHtml(page.title)}</div><h1>${escapeHtml(page.title)}</h1><p class="docs-lead">${escapeHtml(page.lead)}</p>${sectionsHtml}${pagerHtml}`;

    article.querySelectorAll("[data-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const code = btn.closest(".docs-code")?.querySelector("code")?.textContent || "";
        try {
          await navigator.clipboard.writeText(code);
          btn.textContent = "Copied";
          setTimeout(() => { btn.textContent = "Copy"; }, 1800);
        } catch {
          btn.textContent = "Select manually";
        }
      });
    });

    const toc = document.getElementById("docs-toc-list");
    toc.replaceChildren();
    for (const s of page.sections) {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = `#${page.id}-${s.id}`;
      a.textContent = s.h;
      li.append(a);
      toc.append(li);
    }

    renderNav(document.getElementById("docs-search").value);
  }

  function routeFromHash() {
    const raw = location.hash.replace(/^#/, "");
    if (!raw) {
      renderPage("introduction");
      return;
    }
    if (byId[raw]) {
      renderPage(raw);
      window.scrollTo(0, 0);
      return;
    }
    const page = PAGES.find((p) => raw.startsWith(`${p.id}-`));
    renderPage(page ? page.id : "introduction");
    const target = document.getElementById(raw);
    if (target) target.scrollIntoView();
  }

  const sidebar = document.getElementById("docs-sidebar");
  const backdrop = document.getElementById("docs-backdrop");
  const menuBtn = document.getElementById("docs-menu-btn");
  const closeBtn = document.getElementById("docs-close-btn");

  function openDrawer() {
    sidebar.classList.add("is-open");
    backdrop.hidden = false;
    menuBtn.setAttribute("aria-expanded", "true");
    closeBtn.focus();
  }
  function closeDrawer(restore = false) {
    if (!sidebar.classList.contains("is-open")) return;
    sidebar.classList.remove("is-open");
    backdrop.hidden = true;
    menuBtn.setAttribute("aria-expanded", "false");
    if (restore) menuBtn.focus();
  }

  document.addEventListener("DOMContentLoaded", () => {
    menuBtn.addEventListener("click", openDrawer);
    closeBtn.addEventListener("click", () => closeDrawer(true));
    backdrop.addEventListener("click", () => closeDrawer(true));
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && sidebar.classList.contains("is-open")) {
        e.preventDefault();
        closeDrawer(true);
      }
    });
    document.getElementById("docs-search").addEventListener("input", (e) => renderNav(e.target.value));
    window.addEventListener("hashchange", routeFromHash);
    routeFromHash();
  });
})();
