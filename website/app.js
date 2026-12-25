(() => {
  const DEMO_PROJECTS = {
    docs: {
      label: "IntelliFAQ Docs",
      code: "docs",
      entries: [
        {
          keywords: ["move", "migrate", "backup", "archive", "restore", "export", "server"],
          question: "Can I back up and migrate my FAQs?",
          answer: "Run the checksummed backup command, back up your private config directory and .env, then restore onto your target host.",
        },
        {
          keywords: ["paid", "api", "openai", "free", "cost", "fee", "subscription", "local"],
          question: "Does IntelliFAQ require a paid AI API?",
          answer: "No. IntelliFAQ bundles SentenceTransformers (all-MiniLM-L6-v2) for local CPU inference with zero per-query API fees.",
        },
        {
          keywords: ["embed", "widget", "floating", "inline", "website", "install", "react"],
          question: "How do I embed IntelliFAQ on my website?",
          answer: "Paste one stable floating <script> tag or inline <iframe> snippet per project. Routine FAQ and appearance edits apply without redeploying your host site.",
        },
      ],
    },
    library: {
      label: "Public Library",
      code: "library",
      entries: [
        {
          keywords: ["open", "hours", "when", "time", "weekend", "sunday"],
          question: "When does the library open?",
          answer: "Monday through Saturday from 9:00 am to 6:00 pm. Closed on public holidays.",
        },
        {
          keywords: ["card", "borrow", "renew", "book", "membership"],
          question: "How do I borrow or renew a book?",
          answer: "Present your library card at the desk or sign in to the member portal to renew eligible items once.",
        },
      ],
    },
  };

  const NO_MATCH = {
    matched: false,
    question: "No confident match in this project",
    answer: "Sorry, I couldn't find a confident answer. Try rephrasing your question. In a real installation, unmatched queries are grouped in this project's Unanswered questions inbox for administrator review.",
  };

  function matchIllustrative(projectKey, query) {
    const project = DEMO_PROJECTS[projectKey] || DEMO_PROJECTS.docs;
    const words = query.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length > 2);
    let best = null;
    let bestScore = 0;
    for (const entry of project.entries) {
      let score = 0;
      for (const word of words) {
        if (entry.keywords.some((kw) => kw.includes(word) || word.includes(kw))) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
    return best ? { matched: true, question: best.question, answer: best.answer } : NO_MATCH;
  }

  document.addEventListener("DOMContentLoaded", () => {
    const projectSelect = document.getElementById("demo-project");
    const form = document.getElementById("demo-form");
    const input = document.getElementById("demo-input");
    const suggestions = document.getElementById("demo-suggestions");
    const badge = document.getElementById("demo-badge");
    const projLabel = document.getElementById("demo-proj-label");
    const qOut = document.getElementById("demo-q");
    const aOut = document.getElementById("demo-a");

    function renderSuggestions() {
      const proj = DEMO_PROJECTS[projectSelect.value] || DEMO_PROJECTS.docs;
      suggestions.replaceChildren();
      proj.entries.forEach((entry) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.textContent = entry.question;
        chip.addEventListener("click", () => {
          input.value = entry.question;
          runQuery(entry.question);
        });
        suggestions.append(chip);
      });
    }

    function runQuery(raw) {
      const q = raw.trim();
      if (!q) return;
      const projKey = projectSelect.value;
      const proj = DEMO_PROJECTS[projKey] || DEMO_PROJECTS.docs;
      const result = matchIllustrative(projKey, q);
      badge.textContent = result.matched ? "Matched published FAQ" : "No confident match";
      badge.className = result.matched ? "badge badge-ok" : "badge badge-warn";
      projLabel.textContent = proj.code;
      qOut.textContent = result.question;
      aOut.textContent = result.answer;
    }

    if (form && projectSelect) {
      projectSelect.addEventListener("change", () => {
        renderSuggestions();
        runQuery(DEMO_PROJECTS[projectSelect.value].entries[0].question);
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        runQuery(input.value);
      });
      renderSuggestions();
    }

    document.querySelectorAll("[data-copy-target]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const target = document.getElementById(btn.dataset.copyTarget);
        const msg = document.getElementById(btn.dataset.copyStatus);
        if (!target) return;
        try {
          await navigator.clipboard.writeText(target.textContent.trim());
          if (msg) msg.textContent = "Copied.";
        } catch {
          if (msg) msg.textContent = "Select the snippet to copy manually.";
        }
      });
    });

    const tabs = [...document.querySelectorAll('.showcase-tabs [role="tab"]')];
    if (tabs.length) {
      function selectTab(target, focus = false) {
        tabs.forEach((tab) => {
          const active = tab === target;
          tab.setAttribute("aria-selected", String(active));
          tab.tabIndex = active ? 0 : -1;
          const panel = document.getElementById(tab.getAttribute("aria-controls"));
          if (panel) panel.hidden = !active;
        });
        if (focus) target.focus();
      }
      tabs.forEach((tab, index) => {
        tab.addEventListener("click", () => selectTab(tab));
        tab.addEventListener("keydown", (event) => {
          let next = null;
          if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
          else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
          else if (event.key === "Home") next = 0;
          else if (event.key === "End") next = tabs.length - 1;
          if (next !== null) {
            event.preventDefault();
            selectTab(tabs[next], true);
          }
        });
      });
    }
  });
})();
