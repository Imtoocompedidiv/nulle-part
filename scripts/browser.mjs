/** Opens the installed Chrome, or the browser whose path is in CHROME, or another engine by name. */
import * as playwright from "playwright-core";
export function openBrowser(engine = "chromium") {
  const options = engine !== "chromium" ? {} : process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: "chrome" };
  return playwright[engine].launch({ headless: true, ...options });
}
/** Opens the site at a seed and waits for the country to be drawn. */
export async function visit(browser, url, seed, options = {}) {
  const page = await browser.newPage(options);
  page.on("pageerror", (e) => { throw e; });
  await page.goto(`${url}#${encodeURIComponent(seed)}`);
  await page.waitForSelector("html[data-state=ready]", { timeout: 120000 });
  return page;
}
/** Bytes of a Blob returned by an expression evaluated in the page. */
export async function bytes(page, call, args) {
  const url = await page.evaluate(async ([call, args]) => {
    const blob = await window.nullePart[call](...args);
    return new Promise((done) => { const r = new FileReader(); r.onload = () => done(r.result); r.readAsDataURL(blob); });
  }, [call, args]);
  return Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
}
