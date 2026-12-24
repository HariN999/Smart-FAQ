// Reproducible widget accessibility, focus-contrast, target-size, reflow, and 200% zoom checks.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");

const service = "https://faq.example/widget/";
const assets = path.join(__dirname, "../static/widget");
const accents = ["#ffffff", "#000000", "#fff1aa", "#1a4d52", "#0f766e"];
const suggestions = [
  "When does support open?",
  "How do I update my account billing details and contact information for my organization?",
];

// Matches backend/app.py PublicWidgetSettings.foreground.
function expectedForeground(accent) {
  const linear = [1, 3, 5].map(i => {
    const c = parseInt(accent.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  return (luminance + 0.05) ** 2 > 0.0525 ? "#000000" : "#ffffff";
}

function contrastRatio(rgbA, rgbB) {
  const lum = value => {
    const [r, g, b] = value.match(/[\d.]+/g).slice(0, 3).map(Number);
    return [r, g, b].map(v => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  };
  const [hi, lo] = [lum(rgbA), lum(rgbB)].sort((a, b) => b - a);
  return (hi + 0.05) / (lo + 0.05);
}

async function routeWidget(page, { accent, hostBg = "#ffffff", inline = true }) {
  const foreground = expectedForeground(accent);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.hostname === "host.example") {
      const embed = inline
        ? `<iframe title="Inline FAQ" src="${service}?project_id=default" style="display:block;width:100%;height:420px;border:0"></iframe>`
        : `<script src="${service}loader.js" data-project-id="default" data-title="Help center"></script>`;
      return route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
          <body style="margin:0;background:${hostBg};color:${hostBg === "#ffffff" ? "#16181a" : "#ffffff"}">
          <main style="padding:12px">${embed}</main></body>`,
      });
    }
    if (url.origin !== "https://faq.example") return route.abort();
    if (url.pathname.endsWith("/widget-settings")) {
      return route.fulfill({
        json: {
          title: "Help center",
          accent,
          foreground,
          welcome: "Welcome! Ask a question about our policies.",
          suggestions,
        },
      });
    }
    if (url.pathname === "/ask") return route.fulfill({ json: { answer: "Open weekdays 9 to 5." } });
    const file = url.pathname === "/widget/" ? "index.html" : path.basename(url.pathname);
    return route.fulfill({ path: path.join(assets, file) });
  });
}

test("inline and floating widgets maintain accent-independent focus contrast across extreme accents and host themes", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const accent of accents) {
    // Inline widget focus & contrast checks
    const page = await browser.newPage({ viewport: { width: 375, height: 667 }, reducedMotion: "reduce" });
    try {
      await routeWidget(page, { accent, inline: true });
      await page.goto("https://host.example/");
      const frame = page.frameLocator('iframe[title="Inline FAQ"]');
      const input = frame.getByLabel("Your question");
      await input.waitFor();
      await input.fill("Hours?");
      const metrics = await input.evaluate(el => {
        const doc = el.ownerDocument;
        const surface = getComputedStyle(doc.querySelector("main")).backgroundColor;
        const btn = doc.querySelector("form button");
        const chip = doc.querySelector("#suggestions button");
        el.focus();
        const is = getComputedStyle(el);
        const inputOutline = { style: is.outlineStyle, width: parseFloat(is.outlineWidth), color: is.outlineColor };
        btn.focus();
        const bs = getComputedStyle(btn);
        const btnMetrics = { fg: bs.color, bg: bs.backgroundColor, outlineColor: bs.outlineColor, outlineWidth: parseFloat(bs.outlineWidth) };
        chip.focus();
        const cs = getComputedStyle(chip);
        const chipMetrics = { outlineColor: cs.outlineColor, outlineWidth: parseFloat(cs.outlineWidth), height: chip.getBoundingClientRect().height };
        return { surface, inputOutline, btn: btnMetrics, chip: chipMetrics };
      });
      assert.equal(metrics.inputOutline.style, "solid", `accent=${accent}`);
      assert.ok(metrics.inputOutline.width >= 2, `accent=${accent}`);
      assert.ok(contrastRatio(metrics.inputOutline.color, metrics.surface) >= 3, `input focus contrast accent=${accent}`);
      assert.ok(contrastRatio(metrics.btn.fg, metrics.btn.bg) >= 4.5, `button text contrast accent=${accent}`);
      assert.ok(contrastRatio(metrics.btn.outlineColor, metrics.surface) >= 3, `button focus contrast accent=${accent}`);
      assert.ok(contrastRatio(metrics.chip.outlineColor, metrics.surface) >= 3, `chip focus contrast accent=${accent}`);
      assert.ok(metrics.chip.height >= 43.5, `suggestion chip target height accent=${accent} got=${metrics.chip.height}`);
    } finally {
      await page.close();
    }

    // Floating launcher dual-ring focus check on both light and dark host backgrounds
    for (const hostBg of ["#ffffff", "#0d1117"]) {
      const fpage = await browser.newPage({ viewport: { width: 375, height: 667 }, reducedMotion: "reduce" });
      try {
        await routeWidget(fpage, { accent, hostBg, inline: false });
        await fpage.goto("https://host.example/");
        const open = fpage.getByRole("button", { name: "Open website FAQ" });
        await open.waitFor();
        await fpage.keyboard.press("Tab");
        const launcher = await open.evaluate(el => {
          const s = getComputedStyle(el);
          return {
            focused: el.matches(":focus-visible"),
            outlineStyle: s.outlineStyle,
            outlineWidth: parseFloat(s.outlineWidth),
            outlineColor: s.outlineColor,
            boxShadow: s.boxShadow,
            surface: getComputedStyle(el.getRootNode().host).getPropertyValue("--faq-surface").trim(),
          };
        });
        assert.equal(launcher.focused, true, `accent=${accent} hostBg=${hostBg}`);
        assert.equal(launcher.outlineStyle, "solid", `accent=${accent} hostBg=${hostBg}`);
        assert.ok(launcher.outlineWidth >= 2, `accent=${accent} hostBg=${hostBg}`);
        // Either the outer ring or the inner surface halo guarantees >= 3:1 against any host background.
        const outerVsHost = contrastRatio(launcher.outlineColor, hostBg === "#ffffff" ? "rgb(255,255,255)" : "rgb(13,17,23)");
        const haloColor = launcher.boxShadow.match(/rgba?\([^)]+\)/)?.[0] || "rgb(255,255,255)";
        const haloVsHost = contrastRatio(haloColor, hostBg === "#ffffff" ? "rgb(255,255,255)" : "rgb(13,17,23)");
        const ringVsHalo = contrastRatio(launcher.outlineColor, haloColor);
        assert.ok(Math.max(outerVsHost, haloVsHost) >= 3 && ringVsHalo >= 3,
          `launcher focus contrast failed accent=${accent} hostBg=${hostBg} outer=${outerVsHost} halo=${haloVsHost} ring=${ringVsHalo}`);
        await open.press("Enter");
        const panelClose = fpage.getByRole("button", { name: "Close and clear FAQ" });
        await panelClose.waitFor();
        const headerFocus = await panelClose.evaluate(el => {
          el.focus();
          const s = getComputedStyle(el);
          return { outlineColor: s.outlineColor, surface: getComputedStyle(el.closest("#panel")).backgroundColor };
        });
        assert.ok(contrastRatio(headerFocus.outlineColor, headerFocus.surface) >= 3, `header focus contrast accent=${accent}`);
        const iframe = fpage.frameLocator("iframe");
        const qInput = iframe.getByLabel("Your question");
        await qInput.waitFor();
        await qInput.evaluate(el => el.focus());
        const formFocus = await iframe.locator("form").evaluate(el => {
          const s = getComputedStyle(el);
          return { outlineColor: s.outlineColor, outlineWidth: parseFloat(s.outlineWidth), surface: getComputedStyle(el.ownerDocument.querySelector("main")).backgroundColor };
        });
        assert.ok(formFocus.outlineWidth >= 2 && contrastRatio(formFocus.outlineColor, formFocus.surface) >= 3,
          `floating form focus contrast accent=${accent}`);
        await qInput.press("Escape");
        assert.ok(await open.evaluate(el => el.matches(":focus")), "Escape must return focus to launcher");
      } finally {
        await fpage.close();
      }
    }
  }
});

test("widgets meet 44px chip targets, zero overflow, and reduced motion at 320px, 640px, and 200% zoom", async t => {
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const [width, height, zoom] of [[320, 640, "1"], [640, 450, "1"], [1280, 900, "2"]]) {
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
    try {
      await routeWidget(page, { accent: "#fff1aa", inline: true });
      await page.goto("https://faq.example/widget/?project_id=default");
      await page.getByLabel("Your question").waitFor();
      if (zoom !== "1") {
        await page.evaluate(z => { document.documentElement.style.zoom = z; }, zoom);
      }
      const layout = await page.evaluate(() => {
        const vw = window.innerWidth;
        const overflow = document.documentElement.scrollWidth - vw;
        const controls = [...document.querySelectorAll("button, input")].filter(el => el.getClientRects().length);
        const clipped = controls.filter(el => {
          const r = el.getBoundingClientRect();
          return r.left < -1.5 || r.right > vw + 1.5;
        }).map(el => el.innerText.trim() || el.tagName);
        const chips = [...document.querySelectorAll("#suggestions button")].map(el => Number(el.getBoundingClientRect().height.toFixed(1)));
        const longAnimations = [...document.getAnimations({ subtree: true })].filter(a => (a.effect?.getComputedTiming?.().duration || 0) > 200).length;
        return { overflow, clipped, chips, longAnimations };
      });
      assert.ok(layout.overflow <= 0, `overflow=${layout.overflow} at ${width}x${height} zoom=${zoom}`);
      assert.deepEqual(layout.clipped, [], `clipped at ${width}x${height} zoom=${zoom}`);
      assert.ok(layout.chips.length === suggestions.length && layout.chips.every(h => h >= 43.5),
        `chip heights=${JSON.stringify(layout.chips)} at ${width}x${height} zoom=${zoom}`);
      assert.equal(layout.longAnimations, 0);
    } finally {
      await page.close();
    }
  }
});
