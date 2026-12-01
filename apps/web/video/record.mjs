/**
 * Records the Alat demo video in one take: a real browser on the live site and
 * the QoreChain testnet, driven line by line with the voice-over. Each line
 * waits for its audio to finish (and for its on-chain action), so picture and
 * voice stay in sync. Captions are drawn on screen; timeline.json records when
 * each line starts, for the audio mix and the .srt file.
 *
 *   node apps/web/video/record.mjs <out-dir> <durations.json>
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const [outDir, durationsPath] = process.argv.slice(2);
const root = resolve(import.meta.dirname, "../../..");
const SITE = "https://alat-silk.vercel.app";
const CARD = "file://" + resolve(root, "docs/video/card.html");
const QOREX_LINK_TX = "93A3929BEE2F5220BCA7749FFF43D04824F4BF79ECCF392CF207E1BBBAD72D9C";
const vo = JSON.parse(readFileSync(resolve(root, "docs/video/voiceover.json"), "utf8")).lines;
const durations = JSON.parse(readFileSync(durationsPath, "utf8"));
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined,
});
const context = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  recordVideo: { dir: outDir, size: { width: 1280, height: 720 } },
});
await context.addCookies([{ name: "qore-network", value: "testnet", domain: "explore.qore.network", path: "/" }]);
// The caption bar, on every page.
await context.addInitScript(() => {
  const mount = () => {
    if (document.getElementById("__cap")) return;
    const d = document.createElement("div");
    d.id = "__cap";
    d.style.cssText =
      "position:fixed;left:50%;bottom:26px;transform:translateX(-50%);max-width:1080px;padding:10px 18px;border-radius:12px;" +
      "background:rgba(22,24,29,.88);color:#f5f2ea;font:500 21px/1.35 'Instrument Sans',system-ui,sans-serif;text-align:center;" +
      "z-index:2147483647;pointer-events:none;transition:opacity .2s;opacity:0";
    document.documentElement.appendChild(d);
  };
  window.__cap = (t) => {
    mount();
    const d = document.getElementById("__cap");
    d.textContent = t;
    d.style.opacity = t ? "1" : "0";
  };
  document.addEventListener("DOMContentLoaded", mount);
});

const page = await context.newPage();
const t0 = Date.now();
const timeline = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => (Date.now() - t0) / 1000;

/** Speak line `id` (caption on), run `action` meanwhile, and wait for both. */
async function say(id, action = async () => {}) {
  const line = vo.find((l) => l.id === id);
  const start = now();
  timeline.push({ id, start, duration: durations[id], text: line.text });
  await page.evaluate((t) => window.__cap(t), line.text).catch(() => {});
  await Promise.all([action(), sleep(durations[id] * 1000 + 450)]);
  await page.evaluate(() => window.__cap("")).catch(() => {});
  console.log(`${id} at ${start.toFixed(1)}s, ended ${now().toFixed(1)}s`);
}
const smoothTo = (sel, ms = 1600) =>
  page.evaluate(
    ([s, d]) =>
      new Promise((r) => {
        const el = document.querySelector(s);
        if (!el) return r();
        const y0 = window.scrollY;
        const y1 = el.getBoundingClientRect().top + y0 - 90;
        const t = performance.now();
        const step = (n) => {
          const k = Math.min(1, (n - t) / d);
          window.scrollTo(0, y0 + (y1 - y0) * (0.5 - Math.cos(Math.PI * k) / 2));
          k < 1 ? requestAnimationFrame(step) : r();
        };
        requestAnimationFrame(step);
      }),
    [sel, ms],
  );

// 1. Title card
await page.goto(CARD, { waitUntil: "networkidle" });
await sleep(600);
await say("l01");

// 2. The problem: the homepage, the hero chat plays the scam
await page.goto(SITE + "/", { waitUntil: "networkidle" });
await say("l02", async () => {
  await sleep(durations.l02 * 1000 - 2200);
  await smoothTo("h2", 1800);
});

// 3. How it works
await say("l03", () => smoothTo(".hiw", 1400));

// 4. The live demo on the testnet
await page.goto(SITE + "/demo", { waitUntil: "networkidle" });
await sleep(400);
await say("l04", async () => {
  await sleep(1800);
  await page.getByRole("button", { name: "Get the hacker's message" }).click();
  await page.getByTestId("verdict").waitFor({ timeout: 90_000 });
  await smoothTo('[data-testid="verdict"]', 1000);
});
await say("l05", async () => {
  await page.getByRole("button", { name: /Answer .yes. with the hacker's key/ }).click();
  await page.getByTestId("forged").waitFor({ timeout: 120_000 });
  await smoothTo('[data-testid="forged"]', 900);
});
await say("l06", async () => {
  await smoothTo('[data-testid="verdict"]', 600);
  await page.getByRole("button", { name: "No, that's not me" }).click();
  await page.locator('[data-testid="verdict"][data-verdict="denied"]').waitFor({ timeout: 120_000 });
});
await say("l07", async () => {
  await page.getByRole("button", { name: "A real request from the owner" }).click();
  await page.locator('[data-testid="verdict"][data-verdict="waiting"]').waitFor({ timeout: 90_000 });
  await smoothTo('[data-testid="verdict"]', 700);
  await page.getByRole("button", { name: "Yes, that's me" }).click();
  await page.locator('[data-testid="verdict"][data-verdict="confirmed"]').waitFor({ timeout: 120_000 });
  await smoothTo('[data-testid="verdict"]', 700);
});

// 5. A real link made with the QoreX extension, on the explorer
await page.goto(`https://explore.qore.network/tx/${QOREX_LINK_TX}`, { waitUntil: "networkidle" });
await say("l08", async () => {
  await sleep(Math.max(0, durations.l08 * 1000 * 0.45));
  await page.mouse.wheel(0, 420);
});

// 6. What Alat refuses, and live numbers
await page.goto(SITE + "/demo", { waitUntil: "networkidle" });
await say("l09", async () => {
  await smoothTo("h2:has(+ section table), h2", 10);
  const h = page.getByRole("heading", { name: "What Alat refuses" });
  await h.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -60));
  await sleep(durations.l09 * 1000 * 0.55);
  await page.getByRole("heading", { name: "Live on the testnet" }).scrollIntoViewIfNeeded();
});

// 7. Closing card
await page.goto(CARD + "?end", { waitUntil: "networkidle" });
await sleep(500);
await say("l10");
await sleep(1500);

const total = now();
const video = page.video();
await context.close();
await browser.close();
const videoPath = await video.path();
writeFileSync(resolve(outDir, "timeline.json"), JSON.stringify({ total, video: videoPath, lines: timeline }, null, 2));
console.log("video:", videoPath, "total", total.toFixed(1), "s");
