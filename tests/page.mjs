/** Drives the built site in real browsers: node tests/page.mjs [chromium firefox webkit] */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { preview } from "vite";
import { bytes, openBrowser, visit } from "../scripts/browser.mjs";

const engines = process.argv.slice(2), seed = "42";
const expected = JSON.parse(readFileSync(new URL("./fingerprints.json", import.meta.url), "utf8"))[seed];
const server = await preview({ preview: { port: 4612, strictPort: true } });
const url = "http://localhost:4612/nulle-part/";
try {
  for (const engine of engines.length ? engines : ["chromium"]) {
    const browser = await openBrowser(engine);
    const page = await visit(browser, url, seed, { viewport: { width: 1280, height: 800 }, locale: "en-GB" });
    const run = (f) => page.evaluate(f);

    assert.equal(await run(() => window.nullePart.fingerprint()), expected, `${engine} grew another country`);

    // Plant a signpost with the keyboard, on the main town.
    await run(() => { const n = window.nullePart, t = n.world().places.find((p) => p.kind === "town"); n.table.flyTo(t.x, t.y, 0.3); });
    await page.waitForTimeout(900);
    await page.focus("#map"); await page.keyboard.press("Enter");
    const arms = page.locator("#post .arm");
    assert.ok(await arms.count() >= 2, "the signpost has arms");
    await arms.first().click();
    assert.match(await page.locator("#post .profile p").innerText(), /km, up [\d,]+ m, down [\d,]+ m/);
    assert.equal(await arms.first().getAttribute("aria-pressed"), "true");
    await page.keyboard.press("Escape");
    assert.ok(await page.locator("#post").isHidden());

    // Look a place up in the index.
    await page.click("#open-index");
    const all = await page.locator("#places li").count();
    await page.fill("#filter", "hut");
    const some = await page.locator("#places li").count();
    assert.ok(some > 0 && some < all, `${some} of ${all} places`);
    await page.locator("#places button").first().click();
    assert.ok(await page.locator("#post").isVisible());
    await page.click("#close-index");

    await page.click("#lang");
    assert.equal(await run(() => document.documentElement.lang), "fr");
    assert.equal(await page.locator("#another").innerText(), "Autre pays");

    const png = await bytes(page, "printSheet", [0.05, true]);
    assert.equal(png.readUInt32BE(16), 965, "the printed sheet is as wide as its paper");

    // A phone, in the same engine: nothing sticks out.
    await page.setViewportSize({ width: 390, height: 780 });
    assert.equal(await run(() => document.documentElement.scrollWidth), 390);

    // Another seed gives another country.
    const title = await page.title();
    await page.fill("#seed", "noel"); await page.click("#ask button");
    await page.waitForFunction((t) => document.documentElement.dataset.state === "ready" && document.title !== t, title, { timeout: 120000 });
    console.log(`${engine} ${browser.version()}: ok, ${await run(() => document.documentElement.dataset.ms)} ms for the last country`);
    await browser.close();
  }
} finally { await server.close(); }
