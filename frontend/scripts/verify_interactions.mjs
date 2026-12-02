import { chromium } from "../node_modules/@playwright/test/index.mjs";

const BASE = "http://127.0.0.1:3000";

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  const consoleErrors = [];
  const pageErrors = [];
  const dialogTriggered = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(`[${page.url()}] ${msg.text()}`);
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(`[${page.url()}] ${err.message}`);
  });
  page.on("dialog", async (dialog) => {
    dialogTriggered.push(`[${page.url()}] ${dialog.type()}: ${dialog.message()}`);
    await dialog.dismiss();
  });

  const results = [];
  const check = async (name, fn) => {
    try {
      await fn();
      results.push({ name, ok: true });
      console.log(`PASS: ${name}`);
    } catch (err) {
      results.push({ name, ok: false, error: err.message });
      console.error(`FAIL: ${name} -> ${err.message}`);
    }
  };

  // 1. Matchday Hub (/): real scoreboard + Yesterday/Today/Tomorrow + Historical date + Scorecard Modal + Global Search
  await check("Matchday Hub (/): live/historical scoreboard + Scorecard Modal + Global Player Search + CSV", async () => {
    await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("h1, h2", { timeout: 10000 });
    await page.waitForSelector("button:has-text('Scorecard')", { timeout: 15000 });

    // Switch day tab (YEST -> TOMO -> TODAY)
    await page.locator("main button", { hasText: /^YEST /i }).first().click();
    await page.waitForTimeout(500);
    await page.locator("main button", { hasText: /^TOMO /i }).first().click();
    await page.waitForTimeout(500);
    // Test historical weekend date (e.g. 2026-11-29) via native date input
    const dateInput = page.locator("main input[type='date']").first();
    await dateInput.fill("2026-11-29");
    await page.waitForSelector("button:has-text('Scorecard')", { timeout: 12000 });

    // Open Scorecard & Lineups modal on historical match
    await page.locator("main button", { hasText: /Scorecard/i }).first().click();
    await page.waitForSelector("button[aria-label='Close scorecard']", { timeout: 10000 });
    await page.locator("button", { hasText: /Team Boxscore/i }).first().click();
    await page.locator("button", { hasText: /Lineups & Player Box/i }).first().click();
    await page.locator("button[aria-label='Close scorecard']").click();

    // Switch back to TODAY and open AI Match Predictor modal directly from a match card
    await page.locator("main button", { hasText: /^TODAY /i }).first().click();
    await page.waitForTimeout(500);
    const aiPredictBtn = page.locator("main button", { hasText: /AI Predict/i }).first();
    if (await aiPredictBtn.count()) {
      await aiPredictBtn.click();
      await page.waitForSelector("button[aria-label='Close match predictor preview']", { timeout: 10000 });
      await page.waitForSelector("text=/Player-to-Player Key Battles/i", { timeout: 10000 });
      await page.locator("button[aria-label='Close match predictor preview']").click();
    }

    // Export CSV
    const exportBtn = page.locator("main button", { hasText: /EXPORT COMPLETE PROP INDEX/i }).first();
    if (await exportBtn.count()) {
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 5000 }),
        exportBtn.click(),
      ]);
      if (!download.suggestedFilename().endsWith(".csv")) {
        throw new Error(`Unexpected export filename: ${download.suggestedFilename()}`);
      }
    }

    // Global Search modal: search a player outside curated 28 (e.g. "Mainoo")
    const searchLogs = [];
    const onReq = (req) => {
      if (req.url().includes("global/search")) searchLogs.push(`REQ ${req.url()}`);
    };
    const onResp = (r) => {
      if (r.url().includes("global/search")) searchLogs.push(`RESP ${r.status()} ${r.url()}`);
    };
    const onReqFail = (req) => {
      if (req.url().includes("global/search")) searchLogs.push(`FAIL ${req.url()} ${req.failure()?.errorText}`);
    };
    page.on("request", onReq);
    page.on("response", onResp);
    page.on("requestfailed", onReqFail);
    await page.locator("header button", { hasText: /Search/i }).first().click();
    const gInput = page.locator("input[placeholder*='Search ANY player']").first();
    await gInput.click();
    await page.waitForTimeout(200);
    await gInput.fill("Mainoo");
    try {
      await page.waitForSelector("text=/Kobbie Mainoo/i", { timeout: 8000 });
    } catch (e) {
      const val = await gInput.inputValue().catch(() => "NO_INPUT");
      const mText = await page.locator("div.max-h-\\[460px\\]").innerText().catch(() => "NO_MODAL");
      page.off("request", onReq);
      page.off("response", onResp);
      page.off("requestfailed", onReqFail);
      throw new Error(`${e.message} | inputVal=${val} | logs=${JSON.stringify(searchLogs)} | modalText=${mText.slice(0, 200)}`);
    }
    page.off("request", onReq);
    page.off("response", onResp);
    page.off("requestfailed", onReqFail);
    await page.keyboard.press("Escape");

    // Props Finder dropdown in Navbar
    const propsBtn = page.locator("nav button", { hasText: /Props Finder/i }).first();
    await propsBtn.click();
    await page.waitForSelector("a[href='/leaderboards']", { timeout: 3000 });
    await propsBtn.click();

    // Footer API status modal
    const statusBtn = page.locator("footer button", { hasText: /API Status/i }).first();
    await statusBtn.click();
    await page.waitForSelector("button:has-text('Close'), svg", { timeout: 4000 });
    const closeFooterModal = page.locator("div.fixed button").first();
    if (await closeFooterModal.count()) await closeFooterModal.click();

    // 1024x768 tablet-landscape Navbar check: hamburger toggle visible and right controls stay inside viewport
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.waitForTimeout(150);
    const navRect = await page.evaluate(() => {
      const searchBtn = document.querySelector("header button:has(span.material-symbols-outlined)");
      const rightEdge = document.documentElement.clientWidth;
      const buttons = Array.from(document.querySelectorAll("header button, header a"));
      const signInBtn = buttons.find((el) => /Sign In/i.test(el.textContent || ""));
      return {
        clientW: rightEdge,
        scrollW: document.documentElement.scrollWidth,
        signInRight: signInBtn ? signInBtn.getBoundingClientRect().right : 0,
      };
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    if (navRect.signInRight > navRect.clientW || navRect.scrollW > navRect.clientW + 2) {
      throw new Error(`1024px navbar overflow detected: ${JSON.stringify(navRect)}`);
    }
  });

  // 2. Auth (/auth)
  await check("Auth (/auth): Terms modal + login persists analyst session", async () => {
    await page.goto(`${BASE}/auth`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("input[type='email']", { timeout: 8000 });
    const termsBtn = page.locator("button", { hasText: /Terms of Service/i }).first();
    await termsBtn.click();
    await page.waitForTimeout(250);
    const closeBtn = page.locator("button", { hasText: /Close/i }).first();
    if (await closeBtn.count()) await closeBtn.click();

    await page.fill("input[type='email']", "analyst@playerstats.ai");
    await page.fill("input[type='password']", "Enterprise2026!");
    await page.locator("button[type='submit']").first().click();
    await page.waitForTimeout(500);
    const session = await page.evaluate(() => window.localStorage.getItem("playerstats_session_v1"));
    if (!session) throw new Error("Analyst session was not saved in localStorage (playerstats_session_v1)");
  });

  // 3. Dugout (/dugout)
  await check("Dugout (/dugout): switch tactical tabs + drawing tools", async () => {
    await page.goto(`${BASE}/dugout`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("button", { timeout: 8000 });
    for (const label of [/Set-Piece Audit/i, /Fatigue & Subs/i, /Opponent Exploits/i, /Tactical Board \(Live\)/i]) {
      const btn = page.locator("button", { hasText: label }).first();
      await btn.click();
      await page.waitForTimeout(200);
    }
    const zoneBtn = page.locator("button", { hasText: /Zone Box/i }).first();
    await zoneBtn.click();
  });

  // 4. In-Play Fouls (/inplay-fouls)
  await check("In-Play Fouls (/inplay-fouls): test Telegram ping + trigger foul event persists", async () => {
    await page.goto(`${BASE}/inplay-fouls`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("button:has-text('Configure Telegram Alerts')", { timeout: 8000 });

    // Open Telegram config modal and dispatch test ping without any window.alert
    await page.locator("button", { hasText: /Configure Telegram Alerts/i }).click();
    await page.waitForSelector("input[placeholder*='123456789']", { timeout: 4000 });
    await page.fill("input[placeholder*='123456789']", "999111222");
    await page.locator("button", { hasText: /Send Test Alert/i }).click();
    await page.waitForTimeout(500);
    await page.keyboard.press("Escape");
    const modalCloseBtn = page.locator("div.modal-overlay button").first();
    if (await modalCloseBtn.count()) await modalCloseBtn.click();

    // Trigger +1 foul event on first match row
    const foulTriggerBtn = page.locator("main button[title*='Simulate +1 foul']").first();
    await foulTriggerBtn.click();
    await page.waitForSelector("text=/Foul event triggered/i", { timeout: 6000 });
  });

  // 5. Comparison (/comparison)
  await check("Comparison (/comparison): preset Compare Head-to-Head button updates comparison", async () => {
    await page.goto(`${BASE}/comparison`, { waitUntil: "networkidle" });
    const cmpBtn = page.locator("button", { hasText: /Compare Head-to-Head/i }).first();
    await cmpBtn.click();
    await page.waitForTimeout(500);
  });

  // 6. Leaderboards (/leaderboards)
  await check("Leaderboards (/leaderboards): category switch + FilterBar Horizon filter", async () => {
    await page.goto(`${BASE}/leaderboards`, { waitUntil: "networkidle" });
    await page.locator("button", { hasText: /^Assists$/i }).first().click();
    await page.waitForTimeout(400);
    const last5Btn = page.locator("button", { hasText: /Last 5/i }).first();
    if (await last5Btn.count()) {
      await last5Btn.click();
      await page.waitForTimeout(500);
    }
  });

  // 7. League (/league/la-liga) -> Player link navigation
  await check("League (/league/la-liga): leader row links to /player/[slug]", async () => {
    await page.goto(`${BASE}/league/la-liga`, { waitUntil: "networkidle" });
    const playerLink = page.locator("a[href^='/player/']").first();
    if (!(await playerLink.count())) throw new Error("No clickable player link found in league leaders");
    await playerLink.click();
    await page.waitForURL(/\/player\//, { timeout: 6000 });
  });

  // 8. Team (/team/chelsea)
  await check("Team (/team/chelsea): metric sidebar + venue + Toggle Totals reflect in header", async () => {
    await page.goto(`${BASE}/team/chelsea`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main button:has-text('Shots on Target')", { timeout: 10000 });
    await page.locator("main button", { hasText: /Shots on Target/i }).first().click();
    await page.locator("label", { hasText: /Toggle Totals/i }).first().click();
    await page.waitForTimeout(400);
    const headerText = await page.locator("text=/Total:/i").count();
    if (!headerText) throw new Error("Toggle Totals did not update summary header");
  });

  // 9. Player (/player/bukayo-saka)
  await check("Player (/player/bukayo-saka): venue toggle + GoalShotMap render", async () => {
    await page.goto(`${BASE}/player/bukayo-saka`, { waitUntil: "networkidle" });
    await page.locator("button", { hasText: /^Home$/i }).first().click();
    await page.waitForTimeout(300);
    await page.locator("button", { hasText: /^Home$/i }).first().click();
    const svgCount = await page.locator("svg").count();
    if (svgCount < 2) throw new Error("Expected radar + GoalShotMap SVG to render");
  });

  // 10. Scouting Studio (/scouting-studio)
  await check("Scouting Studio (/scouting-studio): search auto-selects player", async () => {
    await page.goto(`${BASE}/scouting-studio`, { waitUntil: "networkidle" });
    await page.waitForTimeout(600);
    const searchInput = page.locator("input[placeholder*='Search by player']").first();
    await searchInput.fill("Salah");
    await page.waitForTimeout(500);
    const selectVal = await page.locator("select").first().inputValue();
    if (!selectVal.toLowerCase().includes("salah")) {
      throw new Error(`Expected select value to auto-switch to Salah, got: ${selectVal}`);
    }
  });

  // 11. Referees, Simulation, Match Predictor, Opposition, Transfer Predictor
  await check("Referees, Simulation, Match Predictor, Opposition, Transfer Predictor interactive checks", async () => {
    await page.goto(`${BASE}/referees`, { waitUntil: "domcontentloaded" });
    await page.locator("main button", { hasText: /Michael Oliver/i }).first().click();
    await page.waitForTimeout(200);

    await page.goto(`${BASE}/simulation`, { waitUntil: "domcontentloaded" });
    const simBtn = page.locator("main button", { hasText: /Run|Simulate/i }).first();
    if (await simBtn.count()) await simBtn.click();
    await page.waitForTimeout(400);

    await page.goto(`${BASE}/match-predictor`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("text=/Calibrated 3-Way Probability Matrix/i", { timeout: 8000 });
    const derbyBtn = page.locator("main button", { hasText: /Title Showdown/i }).first();
    if (await derbyBtn.count()) await derbyBtn.click();
    const syncFormBtn = page.locator("main button", { hasText: /Sync Live Table Form/i }).first();
    await syncFormBtn.click();
    await page.waitForTimeout(400);
    const inPlayTab = page.locator("main button", { hasText: /In-Play Live Sim/i }).first();
    await inPlayTab.click();
    await page.waitForSelector("text=/Live Scoreline/i", { timeout: 5000 });
    await page.locator("main button", { hasText: /Pre-Match Forecast/i }).first().click();
    await page.waitForTimeout(300);
    const heatLayerBtn = page.locator("main button", { hasText: /Manchester City Zones/i }).first();
    if (await heatLayerBtn.count()) {
      await heatLayerBtn.click();
      await page.waitForTimeout(250);
    }
    const animBtn = page.locator("main button", { hasText: /Animate Sim/i }).first();
    if (await animBtn.count()) {
      await animBtn.click();
      await page.waitForTimeout(250);
      await page.locator("main button", { hasText: /Pause Sim/i }).first().click();
    }

    await page.goto(`${BASE}/opposition`, { waitUntil: "domcontentloaded" });
    const clubBtn = page.locator("main button", { hasText: /Manchester City/i }).first();
    if (await clubBtn.count()) await clubBtn.click();
    await page.waitForTimeout(300);

    await page.goto(`${BASE}/transfer-predictor`, { waitUntil: "domcontentloaded" });
    const starBtn = page.locator("main button", { hasText: /Erling Haaland/i }).first();
    if (await starBtn.count()) await starBtn.click();
    await page.waitForTimeout(400);
  });

  await browser.close();

  console.log("\n=== SUMMARY ===");
  const failed = results.filter((r) => !r.ok);
  console.log(`Passed: ${results.length - failed.length}/${results.length}`);
  console.log(`Console errors: ${consoleErrors.length}`);
  if (consoleErrors.length) console.log(consoleErrors.join("\n"));
  console.log(`Page errors: ${pageErrors.length}`);
  if (pageErrors.length) console.log(pageErrors.join("\n"));
  console.log(`Window dialogs: ${dialogTriggered.length}`);
  if (dialogTriggered.length) console.log(dialogTriggered.join("\n"));

  if (failed.length > 0 || pageErrors.length > 0 || dialogTriggered.length > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
