/**
 * Prints from the published site.
 *   node scripts/print.mjs sheet <seed> <file.png> [pixels per metre] [far]
 *   node scripts/print.mjs strip <seed> <file.png or .jpg> [note]
 * URL overrides the address of the site.
 */
import { writeFileSync } from "node:fs";
import { bytes, openBrowser, visit } from "./browser.mjs";
const [what, seed, file, extra = "", far = ""] = process.argv.slice(2);
if (!file) throw new Error("usage: print.mjs sheet|strip <seed> <file.png> [scale|note]");
const browser = await openBrowser();
try {
  const page = await visit(browser, process.env.URL ?? "https://imtoocompedidiv.github.io/nulle-part/", seed, { locale: "en-GB" });
  const sheet = await page.evaluate(() => window.nullePart.world().sheet);
  const png = what === "sheet" ? await bytes(page, "printSheet", [Number(extra) || 0.16, !!far]) : await bytes(page, "printStrip", [1692, 640, extra || `sheet ${sheet}, 1:25 000`, /\.jpe?g$/.test(file) ? "image/jpeg" : "image/png"]);
  writeFileSync(file, png);
  console.log(`${file}: ${png.length} bytes`);
} finally { await browser.close(); }
