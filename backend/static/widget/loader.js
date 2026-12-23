// Capture the script URL before an asynchronous load or DOMContentLoaded.
(() => {
  const script = document.currentScript;
  const project = script?.dataset.projectId?.trim();
  if (!project || !script.src) return;

  const url = new URL("./", script.src);
  url.searchParams.set("project_id", project);
  url.searchParams.set("floating", "1");
  url.searchParams.set("v", "2");

  function mount() {
    if (!script.isConnected || document.getElementById("intellifaq-launcher")) return;
    const lifetime = new AbortController();
    const host = document.createElement("div");
    host.id = "intellifaq-launcher";
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <button id="open" type="button" aria-label="Open website FAQ"
              aria-expanded="false" aria-controls="panel" aria-haspopup="dialog">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor"
             stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M6 3h12a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3h-7l-6 4v-4a3 3 0 0 1-2-3V6a3 3 0 0 1 3-3Z"/>
          <path d="M8 9h8m-8 4h5"/>
        </svg>
      </button>
      <section id="panel" role="dialog" aria-labelledby="title" hidden>
        <header>
          <span class="assistant" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m10 3 2.3 5.7L18 11l-5.7 2.3L10 19l-2.3-5.7L2 11l5.7-2.3Z"/><path d="m19 2 1 2.5L22.5 5.5 20 6.5 19 9l-1-2.5-2.5-1L18 4.5Z"/></svg></span>
          <strong id="title">Website FAQ</strong>
          <button id="minimize" type="button" aria-label="Minimize FAQ" title="Minimize"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg></button>
          <button id="close" type="button" aria-label="Close and clear FAQ" title="Close and clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
        </header>
      </section>`;

    if (script.dataset.title?.trim()) root.getElementById("title").textContent = script.dataset.title.trim();

    const styles = document.createElement("link");
    styles.rel = "stylesheet";
    styles.href = new URL("loader.css?v=2", url).href;
    host.hidden = true;
    styles.onload = () => { host.hidden = false; };
    root.prepend(styles);
    document.body.append(host);

    const settingsUrl = new URL("../projects/" + encodeURIComponent(project) + "/widget-settings", url);
    fetch(settingsUrl, { credentials: "omit", cache: "no-store", signal: lifetime.signal }).then(async (response) => {
      if (!response.ok) return;
      const settings = await response.json();
      if (settings.title) root.getElementById("title").textContent = settings.title;
      host.style.setProperty("--faq-accent", settings.accent);
      host.style.setProperty("--faq-on-accent", settings.foreground);
    }).catch(() => { /* The launcher remains usable with installation defaults. */ });

    const launcher = root.getElementById("open");
    const panel = root.getElementById("panel");
    const minimize = root.getElementById("minimize");
    let frame;

    function show(open) {
      panel.hidden = !open;
      launcher.hidden = open;
      launcher.setAttribute("aria-expanded", String(open));
      (open ? minimize : launcher).focus({ preventScroll: true });
    }

    launcher.addEventListener("click", () => {
      if (!frame) {
        frame = document.createElement("iframe");
        frame.title = "Ask a question";
        frame.src = url.href;
        panel.append(frame);
      }
      show(true);
    });
    minimize.addEventListener("click", () => show(false));
    root.getElementById("close").addEventListener("click", () => {
      frame.remove();
      frame = null;
      show(false);
    });
    panel.addEventListener("keydown", (event) => {
      if (event.key === "Escape") show(false);
    });
    // Keyboard events inside a cross-origin iframe cannot bubble to the panel.
    window.addEventListener("message", (event) => {
      if (!panel.hidden && event.origin === url.origin && event.source === frame?.contentWindow
          && event.data === "intellifaq:minimize") show(false);
    }, { signal: lifetime.signal });
    // Allow framework components to dispose only the launcher created by this script.
    script.intellifaqUnmount = () => { lifetime.abort(); host.remove(); };
  }

  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });
})();
