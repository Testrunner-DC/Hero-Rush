import { useFixture } from "./browser/entry.mjs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:5177";
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");

export const openBrowser = () => chromium.launch({ headless: true, executablePath });

export async function battlePage(browser, locale, mobile = false) {
  const context = await browser.newContext({ serviceWorkers: "block", hasTouch: mobile,
    viewport: mobile ? { width: 390, height: 844 } : { width: 1680, height: 1050 } });
  context.setDefaultTimeout(6500);
  const page = await context.newPage();
  const errors = [];
  page.on("console", message => {
    if (message.type() === "error" && /same key|unique "key"|change in the order of Hooks/i.test(message.text())) {
      errors.push(message.text());
    }
  });
  page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
  await context.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
  await useFixture(context, "board.tsx");
  await page.addInitScript(l => localStorage.setItem("hero-rush:locale", l), locale);
  await page.goto(origin + "/battle");
  await page.waitForFunction(() => !!window.show);
  return { context, page, errors };
}
