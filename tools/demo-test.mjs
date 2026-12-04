// Written by Thomas Conway.
// demo-test.mjs - headless end-to-end test for Teach. Drives the real
// engine, the real site actions and real peer loading over HTTP, using the
// demo router and auto-approved cards.
// Usage: node tools/demo-test.mjs [base URL, default http://127.0.0.1:8137]
// The local server must be running: node tools/serve.mjs . --port 8137

// The site is browser code; localStorage is the only DOM dependency, so a
// tiny in-memory shim is enough to run the whole stack in Node.
const store = {};
globalThis.localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
};

const BASE = (process.argv[2] || "http://127.0.0.1:8137").replace(/\/$/, "");
const manifest = await (await fetch(`${BASE}/agent-manifest.json`)).json();
const entry = manifest.networks[0];
const network = await (await fetch(new URL(entry.hocon, `${BASE}/`))).json();
const links = await (await fetch(`${BASE}/links.json`)).json();

const { createEngine } = await import("../runtime/engine.js");
const siteActions = await import("../site-actions.js");

const approvals = [];
const engine = createEngine({
  base: BASE, manifest, network, links,
  actions: siteActions.catalog,
  router: { mode: "demo" },
  hooks: {
    consentUI: async ({ peerOrigin }) => { approvals.push(["consent", peerOrigin]); return "once"; },
    confirmUI: async ({ action }) => { approvals.push(["confirm", action]); return true; },
    policyAllows: () => true,
    getPrefs: siteActions.loadPrefs,
    getMcpServers: () => [],
    getBookings: () => JSON.parse(store["teach.bookings.v1"] || "[]"),
    afterAction: () => {},
  },
});

const steps = [
  ["I like quiet places under $130 a night, and I always bring my dog.", "teach"],
  ["What is free for two guests for two nights?", "search"],
  ["Ask the guesthouse peer what it has free, and compare.", "peer"],
  ["Rank the options against my tastes.", "match"],
  ["Draft the cheapest option that takes dogs.", "draft"],
  ["Book it for me.", "book"],
];

let fail = 0;
for (const [say, step] of steps) {
  const out = await engine.chat(say, { demoStep: step });
  console.log(`--- ${step}: ${out.text.slice(0, 160).replace(/\n/g, " | ")}`);
  if (!out.text) { console.log(`EMPTY at ${step}`); fail++; }
}

const prefs = siteActions.loadPrefs();
const bookings = JSON.parse(store["teach.bookings.v1"] || "[]");
const checks = [
  ["prefs taught", prefs.budget_max === 130 && prefs.pets === "dog"],
  ["booking placed with code", bookings.length === 1 && /^TEA-/.test(bookings[0].code || "")],
  ["consent card shown for peer", approvals.some((a) => a[0] === "consent")],
  ["confirmation shown for booking", approvals.some((a) => a[0] === "confirm" && a[1] === "website_place_booking")],
  ["booking total is a number > 0", (bookings[0]?.total || 0) > 0],
];
for (const [name, pass] of checks) {
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}`);
  if (!pass) fail++;
}
console.log(fail ? `\n${fail} problem(s).` : "\nHeadless demo flow: all good.");
process.exit(fail ? 1 : 0);
