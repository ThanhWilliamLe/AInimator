#!/usr/bin/env node
/**
 * AInimator Test Bridge Server
 *
 * HTTP + WebSocket server that bridges AI agents to the running AInimator
 * Tauri app via CDP (Chrome DevTools Protocol). Uses Playwright to connect
 * to the app's WebView2.
 *
 * Prerequisites:
 *   Launch the app with remote debugging enabled:
 *   WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222" pnpm tauri dev
 *
 * Then start this server:
 *   node scripts/test-bridge.mjs
 *
 * Endpoints:
 *   POST /ipc/:command          — invoke Tauri IPC command
 *   POST /ui/click              — click a CSS selector
 *   POST /ui/type               — type into a CSS selector
 *   POST /ui/screenshot         — take a screenshot
 *   POST /ui/eval               — evaluate JS in page context
 *   POST /ui/wait               — wait for a selector
 *   GET  /ui/info               — page title, URL, viewport, elements
 *   GET  /stores                — all Zustand store snapshots
 *   GET  /stores/:name          — single store snapshot
 *   POST /dialogs/intercept     — queue a dialog intercept
 *   POST /dialogs/reset         — clear dialog intercept queue
 *   GET  /dialogs/pending       — list queued dialog intercepts
 *   GET  /health                — connection status and uptime
 *   WS   /ws                    — real-time store & IPC event stream
 */

import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { WebSocketServer } from "ws";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CDP_URL = "http://127.0.0.1:9222";
const HTTP_PORT = 9333;
const CDP_MAX_RETRIES = 10;
const CDP_RETRY_DELAY_MS = 1000;
const CDP_RECONNECT_DELAY_MS = 2000;
const STORE_POLL_INTERVAL_MS = 200; // ~5 Hz
const EVENT_POLL_INTERVAL_MS = 200; // ~5 Hz

const __dirname = dirname(fileURLToPath(import.meta.url));
const SCREENSHOT_DIR = join(__dirname, "..", "..", "7B-marketing", "assets");

const startTime = Date.now();

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

/** @type {import("playwright").Browser | null} */
let browser = null;
/** @type {import("playwright").Page | null} */
let page = null;
/** @type {boolean} */
let connected = false;
/** @type {boolean} */
let shuttingDown = false;

/** Last store snapshot for diffing. @type {Record<string, any>} */
let lastStoreSnapshot = {};

/** Active WebSocket subscriptions. @type {Set<import("ws").WebSocket>} */
const wsClients = new Set();
/** Per-client subscription sets. @type {Map<import("ws").WebSocket, Set<string>>} */
const wsSubscriptions = new Map();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Read the full JSON body from an incoming HTTP request.
 * Returns an empty object if there is no body or parsing fails.
 */
function readJsonBody(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf-8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

/** Send a JSON response. */
function sendJson(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

/** Parse URL pathname and extract path segments. */
function parsePath(reqUrl) {
  try {
    const parsed = new URL(reqUrl, `http://localhost:${HTTP_PORT}`);
    return { pathname: parsed.pathname, segments: parsed.pathname.split("/").filter(Boolean) };
  } catch {
    return { pathname: "/", segments: [] };
  }
}

/** Guard: ensure CDP page is connected. Returns true if unavailable. */
function guardConnection(res) {
  if (!connected || !page) {
    sendJson(res, 503, { ok: false, error: "CDP not connected — app may be starting or crashed" });
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// CDP Connection
// ---------------------------------------------------------------------------

/** Inject the test harness into the page. */
async function injectHarness(targetPage) {
  await targetPage.evaluate(() => {
    window.__testBridge = {
      invoke: (command, payload) => window.__tauriInvoke(command, payload),
      getStores: () => {
        const stores = window.__zustandStores ?? {};
        const snapshot = {};
        for (const [name, store] of Object.entries(stores)) {
          snapshot[name] = JSON.parse(JSON.stringify(store.getState()));
        }
        return snapshot;
      },
      eventBuffer: [],
      flushEvents: () => {
        const events = [...window.__testBridge.eventBuffer];
        window.__testBridge.eventBuffer = [];
        return events;
      },
    };
  });
}

/** Connect to the Tauri app via CDP with retries. */
async function connectCDP() {
  for (let attempt = 1; attempt <= CDP_MAX_RETRIES; attempt++) {
    try {
      const b = await chromium.connectOverCDP(CDP_URL);
      const contexts = b.contexts();
      if (contexts.length === 0) throw new Error("No browser contexts found");
      const pages = contexts[0].pages();
      if (pages.length === 0) throw new Error("No pages found");

      browser = b;
      page = pages[0];
      connected = true;

      await injectHarness(page);

      // Take initial store snapshot for diffing
      try {
        lastStoreSnapshot = await page.evaluate(() => window.__testBridge.getStores());
      } catch {
        lastStoreSnapshot = {};
      }

      console.log(`CDP connected to ${CDP_URL} (attempt ${attempt}/${CDP_MAX_RETRIES})`);

      // Watch for disconnection
      browser.on("disconnected", () => {
        console.warn("CDP disconnected");
        connected = false;
        page = null;
        browser = null;
        broadcastLifecycle("disconnected");
        if (!shuttingDown) scheduleReconnect();
      });

      return;
    } catch (err) {
      if (attempt < CDP_MAX_RETRIES) {
        console.log(`CDP connect attempt ${attempt}/${CDP_MAX_RETRIES} failed, retrying in ${CDP_RETRY_DELAY_MS}ms...`);
        await delay(CDP_RETRY_DELAY_MS);
      } else {
        throw new Error(
          `Failed to connect to CDP at ${CDP_URL} after ${CDP_MAX_RETRIES} attempts.\n` +
          `Make sure the app is running with:\n` +
          `  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS="--remote-debugging-port=9222" pnpm tauri dev\n\n` +
          `Last error: ${err.message}`
        );
      }
    }
  }
}

/** Schedule a background reconnection attempt. */
function scheduleReconnect() {
  if (shuttingDown) return;
  setTimeout(async () => {
    if (connected || shuttingDown) return;
    console.log("Attempting CDP reconnect...");
    try {
      await connectCDP();
      broadcastLifecycle("reconnected");
    } catch {
      console.warn(`CDP reconnect failed, retrying in ${CDP_RECONNECT_DELAY_MS}ms...`);
      scheduleReconnect();
    }
  }, CDP_RECONNECT_DELAY_MS);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// WebSocket Broadcast
// ---------------------------------------------------------------------------

/** Send a message to all clients subscribed to the given channel. */
function broadcast(channel, message) {
  const payload = JSON.stringify(message);
  for (const ws of wsClients) {
    const subs = wsSubscriptions.get(ws);
    if (subs && (subs.has(channel) || subs.has("all"))) {
      if (ws.readyState === ws.OPEN) {
        ws.send(payload);
      }
    }
  }
}

function broadcastLifecycle(type) {
  const payload = JSON.stringify({ type });
  for (const ws of wsClients) {
    if (ws.readyState === ws.OPEN) {
      ws.send(payload);
    }
  }
}

// ---------------------------------------------------------------------------
// Polling: Store Changes & IPC Events
// ---------------------------------------------------------------------------

let storePollTimer = null;
let eventPollTimer = null;

function startPolling() {
  stopPolling();

  storePollTimer = setInterval(async () => {
    if (!connected || !page) return;
    try {
      const current = await page.evaluate(() => window.__testBridge.getStores());
      // Diff top-level fields per store
      for (const [storeName, storeState] of Object.entries(current)) {
        const prev = lastStoreSnapshot[storeName] || {};
        if (typeof storeState !== "object" || storeState === null) continue;
        for (const [field, value] of Object.entries(storeState)) {
          const prevJson = JSON.stringify(prev[field]);
          const currJson = JSON.stringify(value);
          if (prevJson !== currJson) {
            broadcast("stores", {
              type: "store-change",
              store: storeName,
              field,
              value,
            });
          }
        }
      }
      lastStoreSnapshot = current;
    } catch {
      // Page may have navigated or disconnected; ignore transient errors
    }
  }, STORE_POLL_INTERVAL_MS);

  eventPollTimer = setInterval(async () => {
    if (!connected || !page) return;
    try {
      const events = await page.evaluate(() => window.__testBridge.flushEvents());
      if (events && events.length > 0) {
        for (const evt of events) {
          broadcast("ipc-events", {
            type: "ipc-event",
            event: evt.event,
            payload: evt.payload,
          });
        }
      }
    } catch {
      // Transient — ignore
    }
  }, EVENT_POLL_INTERVAL_MS);
}

function stopPolling() {
  if (storePollTimer) { clearInterval(storePollTimer); storePollTimer = null; }
  if (eventPollTimer) { clearInterval(eventPollTimer); eventPollTimer = null; }
}

// ---------------------------------------------------------------------------
// HTTP Route Handlers
// ---------------------------------------------------------------------------

async function handleIpc(req, res, command) {
  if (guardConnection(res)) return;
  const body = await readJsonBody(req);
  try {
    const result = await page.evaluate(
      ({ cmd, payload }) => window.__testBridge.invoke(cmd, payload),
      { cmd: command, payload: body },
    );
    sendJson(res, 200, { ok: true, result });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleClick(req, res) {
  if (guardConnection(res)) return;
  const { selector } = await readJsonBody(req);
  if (!selector) return sendJson(res, 400, { ok: false, error: "Missing 'selector' in body" });
  try {
    await page.click(selector);
    sendJson(res, 200, { ok: true });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleType(req, res) {
  if (guardConnection(res)) return;
  const { selector, text } = await readJsonBody(req);
  if (!selector || text === undefined) {
    return sendJson(res, 400, { ok: false, error: "Missing 'selector' or 'text' in body" });
  }
  try {
    await page.fill(selector, String(text));
    sendJson(res, 200, { ok: true });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleScreenshot(req, res) {
  if (guardConnection(res)) return;
  const { filename } = await readJsonBody(req);
  const name = filename || `screenshot-${Date.now()}.png`;
  const screenshotPath = name.includes("/") || name.includes("\\") ? name : join(SCREENSHOT_DIR, name);
  try {
    await mkdir(dirname(screenshotPath), { recursive: true });
    await page.screenshot({ path: screenshotPath, fullPage: false });
    sendJson(res, 200, { ok: true, path: screenshotPath });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleEval(req, res) {
  if (guardConnection(res)) return;
  const { expression } = await readJsonBody(req);
  if (!expression) return sendJson(res, 400, { ok: false, error: "Missing 'expression' in body" });
  try {
    const result = await page.evaluate(expression);
    sendJson(res, 200, { ok: true, result });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleWait(req, res) {
  if (guardConnection(res)) return;
  const { selector, timeout } = await readJsonBody(req);
  if (!selector) return sendJson(res, 400, { ok: false, error: "Missing 'selector' in body" });
  try {
    await page.waitForSelector(selector, { timeout: timeout ?? 10000 });
    sendJson(res, 200, { ok: true });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleInfo(_req, res) {
  if (guardConnection(res)) return;
  try {
    const title = await page.title();
    const url = page.url();
    const viewport = page.viewportSize();
    const elements = await page.evaluate(() => {
      const els = document.querySelectorAll("h1, h2, h3, button, [data-testid]");
      return Array.from(els).map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: el.textContent?.trim().slice(0, 60) || "",
        testId: el.getAttribute("data-testid") || undefined,
      }));
    });
    sendJson(res, 200, { title, url, viewport, elements });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleStores(_req, res) {
  if (guardConnection(res)) return;
  try {
    const stores = await page.evaluate(() => window.__testBridge.getStores());
    sendJson(res, 200, { ok: true, stores });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleStoreSingle(_req, res, name) {
  if (guardConnection(res)) return;
  try {
    const stores = await page.evaluate(() => window.__testBridge.getStores());
    if (!(name in stores)) {
      return sendJson(res, 404, { ok: false, error: `Store '${name}' not found` });
    }
    sendJson(res, 200, { ok: true, store: stores[name] });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleDialogIntercept(req, res) {
  if (guardConnection(res)) return;
  const { type, returnValue } = await readJsonBody(req);
  if (!type || returnValue === undefined) {
    return sendJson(res, 400, { ok: false, error: "Missing 'type' or 'returnValue' in body" });
  }
  try {
    await page.evaluate(
      ({ type, returnValue }) => {
        window.__dialogInterceptQueue = window.__dialogInterceptQueue || [];
        window.__dialogInterceptQueue.push({ type, returnValue });
      },
      { type, returnValue },
    );
    sendJson(res, 200, { ok: true });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleDialogReset(_req, res) {
  if (guardConnection(res)) return;
  try {
    await page.evaluate(() => { window.__dialogInterceptQueue = []; });
    sendJson(res, 200, { ok: true });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleDialogPending(_req, res) {
  if (guardConnection(res)) return;
  try {
    const queue = await page.evaluate(() => window.__dialogInterceptQueue || []);
    sendJson(res, 200, { ok: true, queue });
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

async function handleHealth(_req, res) {
  const info = {
    connected,
    appTitle: null,
    uptime: Math.floor((Date.now() - startTime) / 1000),
    stores: 0,
  };
  if (connected && page) {
    try {
      info.appTitle = await page.title();
      const stores = await page.evaluate(() => window.__testBridge.getStores());
      info.stores = Object.keys(stores).length;
    } catch {
      // If page calls fail, report what we have
    }
  }
  sendJson(res, 200, info);
}

// ---------------------------------------------------------------------------
// HTTP Router
// ---------------------------------------------------------------------------

async function route(req, res) {
  const method = req.method?.toUpperCase();
  const { segments } = parsePath(req.url);

  try {
    // POST /ipc/:command
    if (method === "POST" && segments[0] === "ipc" && segments[1]) {
      return await handleIpc(req, res, segments[1]);
    }

    // POST /ui/*
    if (method === "POST" && segments[0] === "ui") {
      switch (segments[1]) {
        case "click":      return await handleClick(req, res);
        case "type":       return await handleType(req, res);
        case "screenshot": return await handleScreenshot(req, res);
        case "eval":       return await handleEval(req, res);
        case "wait":       return await handleWait(req, res);
        default:           return sendJson(res, 404, { ok: false, error: `Unknown UI action: ${segments[1]}` });
      }
    }

    // GET /ui/info
    if (method === "GET" && segments[0] === "ui" && segments[1] === "info") {
      return await handleInfo(req, res);
    }

    // GET /stores, GET /stores/:name
    if (method === "GET" && segments[0] === "stores") {
      if (segments[1]) return await handleStoreSingle(req, res, segments[1]);
      return await handleStores(req, res);
    }

    // POST /dialogs/*
    if (method === "POST" && segments[0] === "dialogs") {
      switch (segments[1]) {
        case "intercept": return await handleDialogIntercept(req, res);
        case "reset":     return await handleDialogReset(req, res);
        default:          return sendJson(res, 404, { ok: false, error: `Unknown dialog action: ${segments[1]}` });
      }
    }

    // GET /dialogs/pending
    if (method === "GET" && segments[0] === "dialogs" && segments[1] === "pending") {
      return await handleDialogPending(req, res);
    }

    // GET /health
    if (method === "GET" && segments[0] === "health") {
      return await handleHealth(req, res);
    }

    sendJson(res, 404, { ok: false, error: `Not found: ${method} /${segments.join("/")}` });
  } catch (err) {
    console.error(`Unhandled error in route ${method} /${segments.join("/")}:`, err);
    sendJson(res, 500, { ok: false, error: err.message });
  }
}

// ---------------------------------------------------------------------------
// WebSocket Server
// ---------------------------------------------------------------------------

const wss = new WebSocketServer({ noServer: true });

wss.on("connection", (ws) => {
  wsClients.add(ws);
  wsSubscriptions.set(ws, new Set());

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString("utf-8"));
    } catch {
      ws.send(JSON.stringify({ error: "Invalid JSON" }));
      return;
    }

    const subs = wsSubscriptions.get(ws);
    if (!subs) return;

    if (msg.subscribe) {
      subs.add(msg.subscribe);
      ws.send(JSON.stringify({ subscribed: msg.subscribe }));
    } else if (msg.unsubscribe) {
      subs.delete(msg.unsubscribe);
      ws.send(JSON.stringify({ unsubscribed: msg.unsubscribe }));
    }
  });

  ws.on("close", () => {
    wsClients.delete(ws);
    wsSubscriptions.delete(ws);
  });

  ws.on("error", () => {
    wsClients.delete(ws);
    wsSubscriptions.delete(ws);
  });
});

// ---------------------------------------------------------------------------
// HTTP Server
// ---------------------------------------------------------------------------

const server = createServer((req, res) => {
  route(req, res);
});

server.on("upgrade", (req, socket, head) => {
  const { pathname } = parsePath(req.url);
  if (pathname === "/ws") {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  } else {
    socket.destroy();
  }
});

// ---------------------------------------------------------------------------
// Graceful Shutdown
// ---------------------------------------------------------------------------

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received, shutting down...`);

  stopPolling();

  // Close all WebSocket clients
  for (const ws of wsClients) {
    try { ws.close(1001, "Server shutting down"); } catch { /* ignore */ }
  }
  wsClients.clear();
  wsSubscriptions.clear();

  // Close HTTP server
  await new Promise((resolve) => server.close(resolve));

  // Close CDP browser connection
  if (browser) {
    try { await browser.close(); } catch { /* ignore */ }
    browser = null;
    page = null;
    connected = false;
  }

  console.log("Shutdown complete.");
  process.exit(0);
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  // Connect to the app via CDP
  await connectCDP();

  // Start the HTTP + WS server
  await new Promise((resolve, reject) => {
    server.on("error", (err) => {
      if (err.code === "EADDRINUSE") {
        console.error(`Port ${HTTP_PORT} is already in use. Is another test-bridge running?`);
        process.exit(1);
      }
      reject(err);
    });
    server.listen(HTTP_PORT, () => resolve());
  });

  // Start background polling for WebSocket subscribers
  startPolling();

  // Signal readiness — agents and test harnesses key on this
  console.log("ready");
  console.log(`Test bridge listening on http://localhost:${HTTP_PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${HTTP_PORT}/ws`);
}

main().catch((err) => {
  console.error("Fatal:", err.message);
  process.exit(1);
});
