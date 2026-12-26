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
      lead: "Install self-hosted IntelliFAQ with Docker Compose, interactive setup, and bundled authenticated MongoDB 8.0.",
      sections: [
        {
          id: "release-status",
          h: "Prerequisites & release availability",
          html: `<div class="docs-callout"><strong>Release availability:</strong> Prerelease <a href="https://github.com/HariN999/IntelliFAQ/releases/tag/v1.0.0-rc.1"><code>v1.0.0-rc.1</code></a> (<code>ghcr.io/harin999/intellifaq:1.0.0-rc.1</code>) is published and end-to-end tested on Windows AMD64 (Docker Desktop). Official stable <code>v1.0.0</code> is not published yet pending independent Linux AMD64 acceptance (<a href="https://github.com/HariN999/IntelliFAQ/issues/123">issue #123</a>).</div>
<p>Official release users need only Docker Engine / Docker Desktop (Linux containers) and Docker Compose 2.30 or later—no Git clone, Python, Node.js, OpenSSL, or GitHub CLI is required. Verify prerequisites with <code>docker version</code> and <code>docker compose version</code>.</p>`,
        },
        {
          id: "setup-and-start",
          h: "Linux AMD64 installation (Bash)",
          html: `<p>Create an installation directory, download <code>compose.yaml</code> from the published GitHub Release (replace <code>v1.0.0-rc.1</code> with <code>v1.0.0</code> once stable is released), run interactive setup, then start IntelliFAQ.</p>`,
          code: {
            lang: "bash",
            body: `mkdir intellifaq && cd intellifaq\ncurl -fLO https://github.com/HariN999/IntelliFAQ/releases/download/v1.0.0-rc.1/compose.yaml\ndocker compose run --rm setup\ndocker compose up -d --wait`,
          },
          after: `<p>During setup, enter an admin username (press Enter for <code>admin</code>) and a password of <strong>at least 12 characters</strong> (typing is hidden, so no characters appear), then confirm it. IntelliFAQ becomes ready only after <code>docker compose up -d --wait</code> finishes with both <code>app</code> and <code>mongo</code> healthy—not immediately after setup.</p>
<p>Open <code>http://localhost:8080/</code> (which redirects to <code>/admin/</code>), sign in, create your first project, and publish your first FAQ. For remote deployments, use your server’s actual <strong>HTTPS</strong> address.</p>`,
        },
        {
          id: "windows-powershell",
          h: "Windows installation (PowerShell)",
          html: `<p>Install Docker Desktop, switch to <strong>Linux containers</strong> mode, and confirm <code>docker version</code> and <code>docker compose version</code> succeed. Then run these PowerShell commands (do not paste shell commands into the interactive username prompt):</p>`,
          code: {
            lang: "powershell",
            body: `mkdir intellifaq\ncd intellifaq\nInvoke-WebRequest -Uri "https://github.com/HariN999/IntelliFAQ/releases/download/v1.0.0-rc.1/compose.yaml" -OutFile "compose.yaml"\ndocker compose run --rm setup\ndocker compose up -d --wait`,
          },
          after: `<p>Interactive prompts (separate from PowerShell commands): enter your username (or press Enter for <code>admin</code>), enter a hidden password (<strong>minimum 12 characters</strong>), and re-type it to confirm. Once <code>docker compose up -d --wait</code> completes, open <code>http://localhost:8080/</code> (redirects to <code>/admin/</code>).</p>`,
        },
        {
          id: "lifecycle-commands",
          h: "Everyday Docker lifecycle",
          html: `<p>Run these commands from inside your <code>intellifaq</code> installation directory. Closing PowerShell or your terminal does not necessarily stop containers started with <code>-d</code>, and Docker’s <code>unless-stopped</code> restart policy may start them again after Docker Desktop or the host reboots. <strong>Never use <code>docker compose down -v</code> for normal shutdown.</strong></p>`,
          code: {
            lang: "bash",
            body: `docker compose up -d --wait      # Start in the background\ndocker compose stop              # Stop services (preserves DB and credentials)\ndocker compose restart           # Restart running services\ndocker compose ps                # Check container status and health\ndocker compose logs -f app       # Follow app logs (Ctrl+C to exit)\ndocker compose down              # Remove containers/networks (keeps DB volume)`,
          },
        },
        {
          id: "installation-layout",
          h: "Installation directory layout",
          html: `<p>Interactive setup generates unique secrets, records a non-secret installation ID in <code>.env</code> and <code>config/install-id</code>, and keeps administrator and database credentials separated under <code>config/</code> with restrictive permissions.</p>`,
          code: {
            lang: "text",
            body: `intellifaq/\n├── compose.yaml\n├── .env                      # COMPOSE_PROJECT_NAME=intellifaq-<id>\n├── config/                   # mode 0700 (back up separately)\n│   ├── install-id\n│   ├── admin/admin.env       # mode 0600, UID/GID 10001 (app only)\n│   └── mongo/mongo.env       # mode 0600, UID/GID 0 (mongo & maintenance)\n└── backups/                  # mode 0700 (checksummed DB archives)`,
          },
        },
      ],
    },
    {
      id: "installation",
      group: "Getting Started",
      title: "Installation & configuration",
      lead: "Runtime environment variables, persistent installation identity, and advanced external MongoDB configuration verified against deploy/release/compose.yaml.",
      sections: [
        {
          id: "env-vars",
          h: "Environment variables",
          html: `<div class="docs-table-wrap"><table class="docs-table">
<thead><tr><th>Variable</th><th>Required</th><th>Purpose</th></tr></thead>
<tbody>
  <tr><td><code>COMPOSE_PROJECT_NAME</code></td><td>Auto (<code>.env</code>)</td><td>Non-secret persistent installation ID (<code>intellifaq-&lt;8hex&gt;</code>) written by setup so relocating the folder keeps the same database volume.</td></tr>
  <tr><td><code>INTELLIFAQ_IMAGE</code></td><td>No</td><td>Pin a specific release tag or local candidate image (for example <code>intellifaq:local</code>).</td></tr>
  <tr><td><code>INTELLIFAQ_PORT</code></td><td>No</td><td>Loopback host port mapped to container port <code>8000</code> (defaults to <code>8080</code>).</td></tr>
  <tr><td><code>INTELLIFAQ_ENV_FILE</code></td><td>Auto</td><td>Path to the private <code>0600</code> app env file inside the container (<code>/config/admin.env</code> in the release Compose file).</td></tr>
  <tr><td><code>INTELLIFAQ_PUBLIC_WIDGET_ORIGIN</code></td><td>No</td><td>Canonical public HTTPS origin emitted in embed snippets for remote website visitors.</td></tr>
  <tr><td><code>ADMIN_TRUSTED_ORIGINS</code></td><td>No</td><td>Comma-separated exact origins allowed for cross-origin admin CORS (no wildcards).</td></tr>
</tbody>
</table></div>`,
        },
        {
          id: "external-mongo",
          h: "External MongoDB (advanced)",
          html: `<p>To connect to an independently managed authenticated MongoDB instance, use <code>deploy/release/compose.external.yaml</code> alongside <code>compose.yaml</code>, set <code>INTELLIFAQ_EXTERNAL_NETWORK</code> to a Docker network that reaches your MongoDB server, and run setup with <code>--external</code>.</p>`,
          code: {
            lang: "bash",
            body: `export INTELLIFAQ_EXTERNAL_NETWORK=<docker-network-reaching-mongo>\ndocker compose -f compose.yaml -f compose.external.yaml run --rm setup --external\ndocker compose -f compose.yaml -f compose.external.yaml up -d --wait`,
          },
        },
        {
          id: "moving-directory",
          h: "Persistent storage, moving & multiple installs",
          html: `<div class="docs-callout"><strong>Data-loss warning:</strong> MongoDB records live in a named persistent Docker volume (<code>&lt;compose-project&gt;_mongo-data</code>), private credentials live in bind-mounted files under <code>config/</code>, and installation identity lives in <code>.env</code> and <code>config/install-id</code>. Removing the database volume or losing server storage permanently deletes your data. Backups are manual—there is no automatic cloud backup service.</div>
<p>Keep <code>compose.yaml</code>, <code>.env</code>, <code>config/</code>, and <code>backups/</code> together when moving or renaming the installation directory. If <code>.env</code> is accidentally deleted, startup fails closed to prevent attaching an empty database—run <code>docker compose run --rm setup</code> to restore <code>.env</code> from <code>config/install-id</code> without overwriting credentials. Multiple installations on one host receive unique IDs, secrets, and volumes automatically; assign each a distinct <code>INTELLIFAQ_PORT</code> (for example <code>8081</code>).</p>`,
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
          html: `<p>Open <strong>Test Your FAQs</strong> in the sidebar to try real visitor questions against the selected project’s published FAQs before embedding a widget. Test queries show whether a published FAQ matched, the similarity score (matching considers both minimum similarity and separation between top candidates), and the returned answer. Test queries never add records to Unanswered questions or modify FAQs or embeddings.</p>
<figure class="docs-figure">
  <img src="./assets/test-your-faqs.png" alt="Test Your FAQs page showing a matched published FAQ answer and similarity score" loading="lazy">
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
          h: "Standalone project search & localhost warning",
          html: `<p>The installation root (<code>/</code>) redirects to the administrator login at <code>/admin/</code>. Integration includes a copyable standalone URL—<code>https://faq.example.org/widget/?project_id=YOUR_PROJECT_ID</code>—for a full-page, project-scoped search view without a floating launcher.</p>
<p>If generated snippets or URLs use <code>localhost</code>, <code>127.0.0.1</code>, or another loopback address, the dashboard warns you that they only work on this machine. Configure a public HTTPS origin via <code>INTELLIFAQ_PUBLIC_WIDGET_ORIGIN</code> before embedding on live websites.</p>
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
  <tr><td><code>GET /admin/system/updates</code></td><td>JWT</td><td>Installed build metadata, cached release status, notification flag, and update-check preference.</td></tr>
  <tr><td><code>POST /admin/system/updates/check</code></td><td>JWT</td><td>Manual release check against public GitHub Releases (respects single-flight lock and backoff).</td></tr>
  <tr><td><code>PUT /admin/system/updates/preferences</code></td><td>JWT</td><td>Body: <code>{"auto_check_enabled": true|false}</code>. Disabling stops all automatic outbound requests.</td></tr>
  <tr><td><code>POST /admin/system/updates/dismiss</code></td><td>JWT</td><td>Body: <code>{"version": "1.1.0"}</code>. Dismisses the banner for that specific available release.</td></tr>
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
      lead: "Create verified, checksummed database archives and perform complete disaster recovery with matching private configuration.",
      sections: [
        {
          id: "backup-cmd",
          h: "Create a verified backup",
          html: `<p>From your installation directory, stop the application before running <code>maintenance backup</code> so the archive is consistent without requiring Docker socket access. Each run writes a unique <code>backups/backup-&lt;timestamp&gt;-&lt;rand&gt;/</code> directory containing <code>database.archive.gz</code> and verified <code>SHA256SUMS</code>. <strong>Back up <code>./config/</code> and <code>.env</code> separately</strong>—database backups do not contain credentials.</p>`,
          code: {
            lang: "bash",
            body: `docker compose stop app\ndocker compose run --rm maintenance backup\ndocker compose start app`,
          },
        },
        {
          id: "restore-cmd",
          h: "Test restore in a second isolated installation",
          html: `<p><code>maintenance restore</code> validates backup paths, verifies <code>SHA256SUMS</code>, and refuses to restore over a populated database. Never delete your working volume just to test a backup. Instead, restore into a disposable second installation using a separate volume and port (for example <code>8081</code>):</p>
<ol>
  <li>Create a new directory (e.g. <code>intellifaq-restore-test</code>) with a copy of <code>compose.yaml</code> and a <code>.env</code> containing <code>INTELLIFAQ_PORT=8081</code>.</li>
  <li>Run <code>docker compose run --rm setup</code> to initialize independent credentials and a fresh empty volume.</li>
  <li>Copy <code>backups/backup-&lt;timestamp&gt;-&lt;rand&gt;/</code> into <code>intellifaq-restore-test/backups/</code>.</li>
  <li>Run the restore commands below, then sign in at <code>http://localhost:8081/</code> with the <strong>test installation’s</strong> admin credentials and confirm restored FAQs appear.</li>
  <li>When finished, clean up <strong>only</strong> the disposable test directory (<code>docker compose down -v</code> inside <code>intellifaq-restore-test</code>, then delete that folder).</li>
</ol>`,
          code: {
            lang: "bash",
            body: `docker compose up -d --wait mongo\ndocker compose run --rm maintenance restore <backup-dir-name>\ndocker compose up -d --wait`,
          },
          after: `<p><strong>Complete disaster recovery vs database-only restore:</strong> A database-only archive contains projects, FAQs, settings, and unanswered questions—not administrator or MongoDB credentials. To recover your <strong>original</strong> administrator identity on a new host, copy the matching <code>compose.yaml</code>, <code>.env</code>, <code>config/</code>, and backup directory before running restore.</p>`,
        },
      ],
    },
    {
      id: "upgrades",
      group: "Operations",
      title: "Upgrades & safe removal",
      lead: "Optional privacy-preserving update checks, explicit version upgrades, rollback, and safe uninstall.",
      sections: [
        {
          id: "update-checks",
          h: "Software update checks & privacy",
          html: `<p>IntelliFAQ optionally checks public GitHub Releases (<code>HariN999/IntelliFAQ</code>) every 24 hours when an administrator opens the dashboard. No FAQ content, credentials, project IDs, installation IDs, or usage metrics are transmitted; GitHub receives only ordinary network metadata (such as your server’s IP address). Disable automatic checks anytime in <strong>Settings → Software updates</strong>.</p>
<ul>
  <li><strong>Routine patch releases:</strong> Listed in Settings only (no dashboard banner).</li>
  <li><strong>Minor and major releases:</strong> Compact dismissible dashboard banner (major releases advise reviewing compatibility and migration notes).</li>
  <li><strong>Important &amp; security releases:</strong> Marked explicitly by maintainers using <code>&lt;!-- intellifaq-update: {"severity": "security"} --&gt;</code> (or <code>"important"</code>) in release notes; surfaced even if a later routine release exists.</li>
</ul>`,
        },
        {
          id: "upgrade-steps",
          h: "Explicit upgrade & rollback",
          html: `<ol>
  <li>Back up the database (<code>maintenance backup</code>), <code>./config/</code>, and <code>.env</code>.</li>
  <li>Update <code>compose.yaml</code> or <code>INTELLIFAQ_IMAGE</code> to the new pinned stable tag. Do not repeat <code>setup</code>.</li>
  <li>Run <code>docker compose pull &amp;&amp; docker compose up -d --wait</code> and verify <code>/healthz</code>.</li>
  <li>To roll back across compatible versions, restore the previous image tag and run <code>docker compose up -d --wait</code>. If a release made incompatible database changes, restore the pre-upgrade archive onto a fresh empty volume with matching credentials.</li>
</ol>`,
        },
        {
          id: "safe-stop",
          h: "Stopping & uninstalling safely",
          html: `<p>Use <code>docker compose down</code> <strong>without</strong> <code>-v</code> to remove containers while preserving your database volume, <code>config/</code>, and <code>backups/</code>. Only run <code>docker compose down -v</code> and delete the installation directory when permanent data deletion is intended and a verified backup exists.</p>`,
        },
      ],
    },
    {
      id: "troubleshooting",
      group: "Operations",
      title: "Troubleshooting",
      lead: "Common setup, startup, authentication, update-check, and embedding fixes.",
      sections: [
        {
          id: "common-issues",
          h: "Common issues",
          html: `<div class="docs-table-wrap"><table class="docs-table">
<thead><tr><th>Symptom</th><th>Cause &amp; fix</th></tr></thead>
<tbody>
  <tr><td>Password rejected (&lt; 12 characters)</td><td>Administrator passwords require at least 12 characters. Re-run <code>docker compose run --rm setup</code> and enter 12 or more characters; nothing is written until setup succeeds.</td></tr>
  <tr><td>No characters appear while typing password</td><td>Normal security behavior (hidden input). Type your password carefully and press Enter, then confirm it when prompted again.</td></tr>
  <tr><td>Typed a PowerShell command into the username prompt</td><td>Interactive prompts are separate from PowerShell commands. Press <code>Ctrl+C</code> to cancel safely, then re-run <code>docker compose run --rm setup</code> and enter only a username (or press Enter for <code>admin</code>).</td></tr>
  <tr><td>Docker Desktop not running or wrong container mode</td><td>Start Docker Desktop, switch to <strong>Linux containers</strong> mode, and confirm <code>docker version</code> succeeds before running Compose commands.</td></tr>
  <tr><td>Initial image download feels slow</td><td>First pull downloads the full image including the local CPU embedding model. Wait for the pull to finish; subsequent starts reuse the local image.</td></tr>
  <tr><td>Port <code>8080</code> already occupied</td><td>Stop the conflicting service or set <code>INTELLIFAQ_PORT=8081</code> (or another free port) in <code>.env</code>, then run <code>docker compose up -d --wait</code>.</td></tr>
  <tr><td>MongoDB exits with credentials missing</td><td>Setup has not run yet. Run <code>docker compose run --rm setup</code> before starting services.</td></tr>
  <tr><td>Installation identity mismatch or missing <code>.env</code></td><td><code>.env</code> is missing or does not match <code>config/install-id</code>. Restore matching <code>.env</code> or run <code>docker compose run --rm setup</code> (check <code>setup status</code> first).</td></tr>
  <tr><td><code>/healthz</code> returns <code>503</code> or service unhealthy</td><td>Check container health via <code>docker compose ps</code> and logs via <code>docker compose logs -f app</code> (or <code>docker compose logs --tail=80 app mongo</code>).</td></tr>
  <tr><td><code>429</code> on sign-in or <code>/ask</code></td><td>Wait for <code>Retry-After</code> seconds before retrying; rate limits are process-local per single worker.</td></tr>
  <tr><td>Widget works locally but not on live site</td><td>Generated snippets used a <code>localhost</code>/loopback address. Set <code>INTELLIFAQ_PUBLIC_WIDGET_ORIGIN</code> to your public HTTPS origin and ensure CSP allows it.</td></tr>
  <tr><td>Update check shows Offline or Rate limited</td><td>Normal when outbound internet is blocked or GitHub rate limits apply. IntelliFAQ keeps running normally; retry later or disable automatic checks in Settings.</td></tr>
  <tr><td>Stopping, restarting, or uninstalling safely</td><td>Use <code>docker compose stop</code> or <code>docker compose down</code> (without <code>-v</code>) to preserve data. Avoid <code>down -v</code> unless permanent deletion is intended and verified backups exist.</td></tr>
  <tr><td>Lost admin password, rename, or rotate JWT key</td><td>Run <code>docker compose run --rm setup reset-password</code> (or <code>set-username NEW_NAME</code> / <code>rotate-key</code>) on the host machine (or over SSH), then apply immediately with <code>docker compose restart app</code>. Existing sessions are invalidated; projects and FAQs are preserved. See <a href="https://github.com/HariN999/IntelliFAQ/blob/main/docs/admin-recovery.md">admin-recovery.md</a> for source deployments.</td></tr>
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
