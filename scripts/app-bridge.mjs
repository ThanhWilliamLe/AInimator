#!/usr/bin/env node
/**
 * AInimator App Bridge — connects to the Tauri WebView2 via CDP.
 *
 * Prerequisites:
 *   Launch the app with remote debugging enabled:
 *   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222" pnpm tauri dev
 *
 * Usage:
 *   node scripts/app-bridge.mjs screenshot [filename]
 *   node scripts/app-bridge.mjs click <selector>
 *   node scripts/app-bridge.mjs type <selector> <text>
 *   node scripts/app-bridge.mjs eval <js-expression>
 *   node scripts/app-bridge.mjs wait <selector>
 *   node scripts/app-bridge.mjs info
 */

import { chromium } from "@playwright/test";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const CDP_URL = "http://127.0.0.1:9222";
const __dirname = dirname(fileURLToPath(import.meta.url));
const SCREENSHOT_DIR = join(__dirname, "..", "..", "7B-marketing", "assets");

async function connect() {
  try {
    const browser = await chromium.connectOverCDP(CDP_URL);
    const contexts = browser.contexts();
    if (contexts.length === 0) throw new Error("No browser contexts found");
    const pages = contexts[0].pages();
    if (pages.length === 0) throw new Error("No pages found");
    return { browser, page: pages[0] };
  } catch (e) {
    console.error(
      `Failed to connect to CDP at ${CDP_URL}.\n` +
      `Make sure the app is running with:\n` +
      `  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222" pnpm tauri dev\n\n` +
      `Error: ${e.message}`
    );
    process.exit(1);
  }
}

const [, , command, ...args] = process.argv;

if (!command) {
  console.log(
    "Usage:\n" +
    "  node scripts/app-bridge.mjs screenshot [filename]\n" +
    "  node scripts/app-bridge.mjs click <selector>\n" +
    "  node scripts/app-bridge.mjs type <selector> <text>\n" +
    "  node scripts/app-bridge.mjs eval <js-expression>\n" +
    "  node scripts/app-bridge.mjs wait <selector>\n" +
    "  node scripts/app-bridge.mjs info\n"
  );
  process.exit(0);
}

const { browser, page } = await connect();

try {
  switch (command) {
    case "screenshot": {
      const filename = args[0] || `screenshot-${Date.now()}.png`;
      const path = filename.includes("/") || filename.includes("\\")
        ? filename
        : `${SCREENSHOT_DIR}/${filename}`;
      await page.screenshot({ path, fullPage: false });
      console.log(`Screenshot saved: ${path}`);
      break;
    }

    case "click": {
      const selector = args[0];
      if (!selector) { console.error("Usage: click <selector>"); break; }
      await page.click(selector);
      console.log(`Clicked: ${selector}`);
      break;
    }

    case "type": {
      const selector = args[0];
      const text = args.slice(1).join(" ");
      if (!selector || !text) { console.error("Usage: type <selector> <text>"); break; }
      await page.fill(selector, text);
      console.log(`Typed "${text}" into ${selector}`);
      break;
    }

    case "eval": {
      const expr = args.join(" ");
      if (!expr) { console.error("Usage: eval <js-expression>"); break; }
      const result = await page.evaluate(expr);
      console.log(JSON.stringify(result, null, 2));
      break;
    }

    case "wait": {
      const selector = args[0];
      if (!selector) { console.error("Usage: wait <selector>"); break; }
      await page.waitForSelector(selector, { timeout: 10000 });
      console.log(`Found: ${selector}`);
      break;
    }

    case "info": {
      const title = await page.title();
      const url = page.url();
      const viewport = page.viewportSize();
      console.log(`Title: ${title}`);
      console.log(`URL: ${url}`);
      console.log(`Viewport: ${JSON.stringify(viewport)}`);
      // List visible text content summary
      const body = await page.evaluate(() => {
        const els = document.querySelectorAll("h1, h2, h3, button, [data-testid]");
        return Array.from(els).map(el => ({
          tag: el.tagName,
          text: el.textContent?.trim().slice(0, 60),
          testId: el.getAttribute("data-testid"),
        }));
      });
      console.log(`\nVisible elements (${body.length}):`);
      body.forEach(el => console.log(`  <${el.tag.toLowerCase()}> ${el.text}${el.testId ? ` [data-testid="${el.testId}"]` : ""}`));
      break;
    }

    default:
      console.error(`Unknown command: ${command}`);
  }
} finally {
  await browser.close();
}
