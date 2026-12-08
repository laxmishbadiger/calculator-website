"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const calculators = require("../js/calculators.js");
const calculator = require("../js/calculator.js");

function loadHistoryModule({ api, state }) {
  const historyItems = [];
  const historyList = {
    children: historyItems,
    get firstChild() {
      return historyItems[0] || null;
    },
    appendChild(element) {
      historyItems.push(element);
      return element;
    },
    removeChild(element) {
      historyItems.splice(historyItems.indexOf(element), 1);
      return element;
    },
  };
  const clearButton = {
    listeners: {},
    addEventListener(event, callback) {
      this.listeners[event] = callback;
    },
  };
  const document = {
    getElementById(id) {
      return id === "historyList" ? historyList : clearButton;
    },
    createElement() {
      return {
        children: [],
        listeners: {},
        setAttribute() {},
        appendChild(element) {
          this.children.push(element);
        },
        addEventListener(event, callback) {
          this.listeners[event] = callback;
        },
      };
    },
    createTextNode(textContent) {
      return { textContent };
    },
  };
  const window = {
    calculatorState: state,
    TrueCalc: api,
    addEventListener() {},
  };
  const source = fs.readFileSync(path.join(__dirname, "../js/history.js"), "utf8");
  vm.runInNewContext(source, { document, window });
  return { historyItems, historyManager: window.historyManager };
}

test("percent button applies to a calculated result", () => {
  calculator.clear();
  assert.equal(calculator.setExpression("200"), true);
  calculator.calculateResult();
  calculator.handleButton("percent");
  calculator.calculateResult();
  assert.equal(calculator.state.result, "2");
});

test("percent button supports relative percentages in an expression", () => {
  calculator.clear();
  assert.equal(calculator.setExpression("50+10"), true);
  calculator.handleButton("percent");
  calculator.calculateResult();
  assert.equal(calculator.state.result, "55");
});

test("expression validation rejects unmatched closing parentheses", () => {
  assert.equal(calculator.isValidExpression("1)"), false);
  assert.equal(calculator.isValidExpression("(1+2))"), false);
  assert.equal(calculator.isValidExpression("(1+2)"), true);
  assert.equal(calculator.isValidExpression("sin(30)"), true);
});

test("unmatched closing parenthesis does not alter the current expression", () => {
  calculator.clear();
  assert.equal(calculator.setExpression("1"), true);
  calculator.handleButton(")");
  assert.equal(calculator.state.expression, "1");
});

test("negate starts a negative operand after a binary operator", () => {
  calculator.clear();
  assert.equal(calculator.setExpression("5+"), true);
  calculator.negate();
  assert.equal(calculator.state.expression, "5+-");
  calculator.appendValue("2");
  calculator.calculateResult();
  assert.equal(calculator.state.result, "3");
});

test("negate refuses to exceed the expression length limit", () => {
  calculator.clear();
  const expression = "1".repeat(50);
  assert.equal(calculator.setExpression(expression), true);
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    calculator.negate();
  } finally {
    console.warn = originalWarn;
  }
  assert.equal(calculator.state.expression, expression);
});

test("history restores calculations through the calculator API", () => {
  const state = {
    expression: "5",
    result: "5",
    hasError: false,
    justEvaluated: true,
  };
  const api = {
    setExpression(expression) {
      state.expression = expression;
      state.result = "0";
      state.hasError = false;
      state.justEvaluated = false;
      return true;
    },
  };
  const { historyItems, historyManager } = loadHistoryModule({ api, state });
  historyManager.addEntry("2+3", "5");
  historyItems[0].listeners.click();
  assert.equal(state.expression, "2+3");
  assert.equal(state.result, "0");
  assert.equal(state.justEvaluated, false);
});

test("percentage calculator applies a percentage to positive and negative amounts", () => {
  assert.equal(calculators.calculate("percentage", { amount: "200", percent: "15" }).results[0].value, "30");
  assert.equal(calculators.calculate("percentage", { amount: "-80", percent: "25" }).results[0].value, "-20");
});

test("percentage calculator rejects missing and out-of-range values", () => {
  assert.throws(() => calculators.calculate("percentage", { amount: "", percent: "15" }), /Amount is required/);
  assert.throws(() => calculators.calculate("percentage", { amount: "1", percent: "-1" }), /at least 0/);
  assert.throws(() => calculators.calculate("percentage", { amount: "1e308", percent: "1000000" }), /too large to calculate/);
});

test("fraction calculator simplifies results and handles negative denominators", () => {
  assert.equal(calculators.calculate("fraction", {
    numerator1: "1", denominator1: "2", operation: "+", numerator2: "1", denominator2: "4",
  }).results[0].value, "3 / 4");
  assert.equal(calculators.calculate("fraction", {
    numerator1: "5", denominator1: "-10", operation: "+", numerator2: "0", denominator2: "1",
  }).results[0].value, "-1 / 2");
});

test("fraction calculator rejects zero denominators and division by zero", () => {
  assert.throws(() => calculators.calculate("fraction", {
    numerator1: "1", denominator1: "0", operation: "+", numerator2: "1", denominator2: "2",
  }), /denominator cannot be zero/);
  assert.throws(() => calculators.calculate("fraction", {
    numerator1: "1", denominator1: "2", operation: "/", numerator2: "0", denominator2: "3",
  }), /Cannot divide by a fraction equal to zero/);
});

test("loan calculator handles zero interest and reports payment details", () => {
  const result = calculators.calculate("loan", { principal: "12000", rate: "0", years: "5" });
  assert.equal(result.results[0].value, "200.00");
  assert.equal(result.results[1].value, "12,000.00");
  assert.equal(result.results[2].value, "0.00");
});

test("loan calculator default inputs produce the standard amortized payment", () => {
  const result = calculators.calculate("loan", { principal: "25000", rate: "6.5", years: "5" });
  assert.equal(result.results[0].value, "489.15");
});

test("loan calculator applies the fixed-rate monthly payment formula", () => {
  const result = calculators.calculate("loan", { principal: "12000", rate: "12", years: "1" });
  assert.equal(result.results[0].value, "1,066.19");
  assert.equal(result.results[2].value, "794.23");
});

test("compound growth calculator handles regular compounding and a zero rate", () => {
  const result = calculators.calculate("compound", {
    principal: "1000", rate: "5", years: "10", frequency: "12",
  });
  assert.equal(result.results[0].value, "1,647.01");
  assert.equal(calculators.calculate("compound", {
    principal: "1000", rate: "0", years: "10", frequency: "1",
  }).results[0].value, "1,000.00");
});

test("compound growth calculator rejects non-finite results", () => {
  assert.throws(() => calculators.calculate("compound", {
    principal: "1000000000000", rate: "1000", years: "100", frequency: "365",
  }), /too large to calculate/);
});

test("BMI calculator reports the formula result and a general adult range", () => {
  const result = calculators.calculate("bmi", { weight: "70", height: "170" });
  assert.equal(result.results[0].value, "24.22145329");
  assert.equal(result.results[1].value, "Standard adult range");
  assert.match(result.note, /not a diagnosis/);
});

test("BMI calculator supports pounds and inches with the same standard-unit result", () => {
  const metric = calculators.calculate("bmi", { units: "metric", weight: "70", height: "170" });
  const imperial = calculators.calculate("bmi", { units: "imperial", weight: "154.3236", height: "66.9291" });
  assert.ok(Math.abs(Number(imperial.results[0].value.replaceAll(",", "")) - 24.22145329) < 0.0001);
  assert.equal(imperial.results[1].value, metric.results[1].value);
  assert.match(imperial.formula, /pounds to kilograms and inches to meters/);
});

test("BMI calculator validates imperial measurements and units", () => {
  assert.throws(() => calculators.calculate("bmi", {
    units: "imperial", weight: "1", height: "66",
  }), /Weight must be at least 2.2/);
  assert.throws(() => calculators.calculate("bmi", {
    units: "other", weight: "70", height: "170",
  }), /Choose metric or imperial/);
});

test("unit converter handles length, temperature, and decimal storage units", () => {
  const groups = calculators.unitGroups;
  assert.equal(calculators.convertUnit(1, "mi", "km", groups.length), 1.609344);
  assert.equal(calculators.convertUnit(32, "f", "c", groups.temperature), 0);
  assert.equal(calculators.convertUnit(100, "c", "f", groups.temperature), 212);
  assert.equal(calculators.convertUnit(1, "gb", "mb", groups.data), 1000);
});

test("unit converter rejects units from another measurement category", () => {
  assert.throws(() => calculators.calculate("conversion", {
    category: "length", amount: "1", from: "kg", to: "m",
  }), /valid units/);
  assert.throws(() => calculators.calculate("conversion", {
    category: "temperature", amount: "-300", from: "c", to: "k",
  }), /below absolute zero/);
});

test("calculator API rejects unknown tools", () => {
  assert.throws(() => calculators.calculate("unknown", {}), /Unknown calculator/);
});

test("analytics starts automatically and sends only random visitor/session IDs", async () => {
  const requests = [];
  const localStorage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  let pagehide;
  let heartbeat;
  let heartbeatDelay;
  localStorage.setItem("easycalc-analytics-consent", "denied");
  const window = {
    TRUECALC_ANALYTICS_CONFIG: { apiUrl: "https://analytics.example.workers.dev" },
    localStorage,
    sessionStorage,
    crypto: require("node:crypto").webcrypto,
    navigator: { userAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/120" },
    location: { pathname: "/calculators/bmi/", search: "?weight=secret" },
    fetch: async (url, options) => {
      requests.push({ url, payload: JSON.parse(options.body) });
      return { ok: true, status: 202 };
    },
    addEventListener(name, callback) {
      if (name === "pagehide") pagehide = callback;
    },
    setInterval(callback, delay) {
      heartbeat = callback;
      heartbeatDelay = delay;
      return 1;
    },
  };
  const document = { getElementById() { return null; } };
  const source = fs.readFileSync(path.join(__dirname, "../js/analytics.js"), "utf8");
  vm.runInNewContext(source, { window, document, console });

  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://analytics.example.workers.dev/events");
  assert.deepEqual(
    Object.keys(requests[0].payload).sort(),
    ["action", "session_id", "visitor_id"].sort(),
  );
  assert.equal(requests[0].payload.action, "start");
  assert.match(requests[0].payload.visitor_id, /^[0-9a-f-]{36}$/);
  assert.match(requests[0].payload.session_id, /^[0-9a-f-]{36}$/);
  assert.equal(heartbeatDelay, 30_000);
  assert.equal(typeof pagehide, "function");

  heartbeat();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests[1].payload.action, "ping");

  pagehide();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests[2].payload.action, "end");
  assert.equal(requests.length, 3);
});

test("public homepage count widget requests and renders only the two aggregate counts", async () => {
  const requests = [];
  const activeCount = { textContent: "—" };
  const uniqueCount = { textContent: "—" };
  const status = { textContent: "Live estimate" };
  const elements = {
    activeVisitorCount: activeCount,
    uniqueVisitorCount: uniqueCount,
    visitorCountStatus: status,
  };
  const window = {
    TRUECALC_ANALYTICS_CONFIG: { apiUrl: "https://analytics.example.workers.dev" },
    fetch: async (url, options) => {
      requests.push({ url, options });
      return {
        ok: true,
        async json() {
          return { active_visitors: 3, unique_visitors: 27 };
        },
      };
    },
    setInterval(callback, delay) {
      this.pollingDelay = delay;
      return 1;
    },
  };
  const document = { getElementById: (id) => elements[id] || null };
  const source = fs.readFileSync(path.join(__dirname, "../js/public-counts.js"), "utf8");
  vm.runInNewContext(source, { window, document, console });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://analytics.example.workers.dev/counts");
  assert.equal(requests[0].options.method, "GET");
  assert.equal(activeCount.textContent, "3");
  assert.equal(uniqueCount.textContent, "27");
  assert.equal(status.textContent, "Live estimate");
  assert.equal(window.pollingDelay, 5_000);
});

test("public homepage count widget reports unavailable counts when the RPC fails", async () => {
  const activeCount = { textContent: "—" };
  const uniqueCount = { textContent: "—" };
  const status = { textContent: "Live estimate" };
  const warnings = [];
  const window = {
    TRUECALC_ANALYTICS_CONFIG: { apiUrl: "https://analytics.example.workers.dev" },
    fetch: async () => ({ ok: false, status: 503 }),
    setInterval() {},
  };
  const document = {
    hidden: false,
    getElementById(id) {
      return {
        activeVisitorCount: activeCount,
        uniqueVisitorCount: uniqueCount,
        visitorCountStatus: status,
      }[id] || null;
    },
  };
  const source = fs.readFileSync(path.join(__dirname, "../js/public-counts.js"), "utf8");
  vm.runInNewContext(source, {
    window,
    document,
    console: { warn: (...args) => warnings.push(args) },
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(activeCount.textContent, "—");
  assert.equal(uniqueCount.textContent, "—");
  assert.equal(status.textContent, "Counts temporarily unavailable");
  assert.equal(warnings.length, 1);
});

test("Cloudflare Worker returns only aggregate counts to the configured site origin", async () => {
  const { default: worker } = await import("../cloudflare/worker.mjs");
  const siteOrigin = "https://truecalc.vercel.app";
  const env = {
    SITE_ORIGIN: siteOrigin,
    DB: {
      prepare(sql) {
        assert.match(sql, /analytics_stats/);
        return {
          async first() {
            return { active_visitors: 2, unique_visitors: 19 };
          },
        };
      },
    },
    COUNTS_RATE_LIMITER: {
      async limit({ key }) {
        assert.equal(key, "192.0.2.1");
        return { success: true };
      },
    },
  };
  const response = await worker.fetch(new Request("https://worker.example/counts", {
    headers: { origin: siteOrigin, "CF-Connecting-IP": "192.0.2.1" },
  }), env);

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("access-control-allow-origin"), siteOrigin);
  assert.deepEqual(await response.json(), { active_visitors: 2, unique_visitors: 19 });

  const rejected = await worker.fetch(new Request("https://worker.example/counts", {
    headers: { origin: "https://attacker.example", "CF-Connecting-IP": "192.0.2.1" },
  }), env);
  assert.equal(rejected.status, 403);
});

test("Cloudflare Worker hashes event IDs before storing and rejects invalid actions", async () => {
  const { default: worker } = await import("../cloudflare/worker.mjs");
  const statements = [];
  const siteOrigin = "https://truecalc.vercel.app";
  const env = {
    SITE_ORIGIN: siteOrigin,
    ANALYTICS_HASH_SECRET: "test-secret-value-that-is-at-least-32-bytes",
    EVENTS_RATE_LIMITER: {
      async limit({ key }) {
        assert.equal(key, "192.0.2.1");
        return { success: true };
      },
    },
    DB: {
      prepare(sql) {
        return {
          bind(...values) {
            return { sql, values };
          },
        };
      },
      async batch(batchStatements) {
        statements.push(...batchStatements);
        return batchStatements.map(() => ({ meta: { changes: 1 } }));
      },
    },
  };
  const visitorId = "8f14e45f-ea5b-4d34-a1b1-42654d239a3e";
  const sessionId = "e4d909c2-68c5-4db4-b27d-08c3d6c9df8a";
  const response = await worker.fetch(new Request("https://worker.example/events", {
    method: "POST",
    headers: {
      origin: siteOrigin,
      "CF-Connecting-IP": "192.0.2.1",
      "content-type": "application/json",
    },
    body: JSON.stringify({ visitor_id: visitorId, session_id: sessionId, action: "start" }),
  }), env);

  assert.equal(response.status, 204);
  const storedIds = statements.flatMap((statement) => statement.values);
  assert.ok(storedIds.every((value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value)));
  assert.ok(!storedIds.includes(visitorId));
  assert.ok(!storedIds.includes(sessionId));

  const invalid = await worker.fetch(new Request("https://worker.example/events", {
    method: "POST",
    headers: {
      origin: siteOrigin,
      "CF-Connecting-IP": "192.0.2.1",
      "content-type": "application/json",
    },
    body: JSON.stringify({ visitor_id: visitorId, session_id: sessionId, action: "forget" }),
  }), env);
  assert.equal(invalid.status, 400);
});

test("Cloudflare Worker rejects over-limit requests before querying D1", async () => {
  const { default: worker } = await import("../cloudflare/worker.mjs");
  let databaseAccessed = false;
  const siteOrigin = "https://truecalc.vercel.app";
  const env = {
    SITE_ORIGIN: siteOrigin,
    COUNTS_RATE_LIMITER: {
      async limit() { return { success: false }; },
    },
    DB: {
      prepare() {
        databaseAccessed = true;
        throw new Error("D1 must not be queried after a rate limit.");
      },
    },
  };
  const response = await worker.fetch(new Request("https://worker.example/counts", {
    headers: { origin: siteOrigin, "CF-Connecting-IP": "192.0.2.1" },
  }), env);

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("access-control-allow-origin"), siteOrigin);
  assert.equal(databaseAccessed, false);
});

test("Cloudflare Worker rate-limits visitor events before writing to D1", async () => {
  const { default: worker } = await import("../cloudflare/worker.mjs");
  let databaseAccessed = false;
  const siteOrigin = "https://truecalc.vercel.app";
  const env = {
    SITE_ORIGIN: siteOrigin,
    EVENTS_RATE_LIMITER: {
      async limit() { return { success: false }; },
    },
    DB: {
      prepare() {
        databaseAccessed = true;
        throw new Error("D1 must not be queried after a rate limit.");
      },
    },
  };
  const response = await worker.fetch(new Request("https://worker.example/events", {
    method: "POST",
    headers: {
      origin: siteOrigin,
      "CF-Connecting-IP": "192.0.2.1",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      visitor_id: "8f14e45f-ea5b-4d34-a1b1-42654d239a3e",
      session_id: "e4d909c2-68c5-4db4-b27d-08c3d6c9df8a",
      action: "start",
    }),
  }), env);

  assert.equal(response.status, 429);
  assert.equal(response.headers.get("access-control-allow-origin"), siteOrigin);
  assert.equal(databaseAccessed, false);
});

test("Cloudflare analytics schema keeps a unique total and indexes active sessions", () => {
  const migration = fs.readFileSync(path.join(__dirname, "../cloudflare/migrations/0001_visitor_counts.sql"), "utf8");
  const config = fs.readFileSync(path.join(__dirname, "../js/analytics-config.js"), "utf8");
  const worker = fs.readFileSync(path.join(__dirname, "../cloudflare/worker.mjs"), "utf8");
  assert.match(migration, /CREATE TABLE analytics_visitors/);
  assert.match(migration, /CREATE TABLE analytics_sessions/);
  assert.match(migration, /CREATE TRIGGER analytics_visitor_inserted/);
  assert.match(migration, /CREATE INDEX analytics_sessions_last_seen_idx/);
  assert.match(worker, /FROM analytics_stats WHERE id = 1/);
  assert.match(worker, /last_seen >= unixepoch\(\) - 90/);
  assert.doesNotMatch(config, /supabase|publishableKey|service.role/i);
});

test("AI discovery files describe the static site and permit requested crawlers", () => {
  const robots = fs.readFileSync(path.join(__dirname, "../robots.txt"), "utf8");
  const llms = fs.readFileSync(path.join(__dirname, "../llms.txt"), "utf8");
  const fullNotes = fs.readFileSync(path.join(__dirname, "../llms-full.txt"), "utf8");
  const homepage = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const schemaScript = homepage.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);

  for (const crawler of [
    "OAI-SearchBot",
    "ChatGPT-User",
    "PerplexityBot",
    "ClaudeBot",
    "Claude-Web",
    "Google-Extended",
    "Applebot-Extended",
  ]) {
    assert.match(robots, new RegExp(`User-agent: ${crawler}\\s+Allow: \\/`));
  }
  assert.match(robots, /Sitemap: https:\/\/truecalc\.vercel\.app\/sitemap\.xml/);
  assert.match(llms, /https:\/\/truecalc\.vercel\.app\/llms-full\.txt/);
  assert.match(fullNotes, /Calculator inputs and results are not sent to analytics/);
  assert.ok(schemaScript, "homepage should expose JSON-LD");

  const schema = JSON.parse(schemaScript[1]);
  const types = schema["@graph"].map((item) => item["@type"]);
  assert.deepEqual(types, ["Organization", "WebSite", "WebPage", "SoftwareApplication"]);
  assert.match(homepage, /id="calculator-tools"/);
});

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
  };
}
