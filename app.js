// Written by Thomas Conway.
// app.js - boots the Teach agent site: fetches the published bundle,
// validates it, builds the browser runtime, and wires the chat, teach,
// stays, peers, trace and settings panels plus the guided demo.

import { createEngine } from "./runtime/engine.js";
import { validateManifest } from "./runtime/validate.js";
import * as trace from "./runtime/trace.js";
import { loadProfile, saveProfile, deleteProfile, PROVIDERS, describeActive } from "./runtime/byok.js";
import { resetConsents } from "./runtime/consent.js";
import { loadPeerNetwork } from "./runtime/peer.js";
import { catalog as siteCatalog, loadPrefs, storePrefs, clearPrefs } from "./site-actions.js";
import { STAYS } from "./site-data.js";

// The site base is the folder holding agent-manifest.json (spec 3.2).
const BASE = new URL(".", location.href).toString().replace(/\/$/, "");
const LINKS_OVERRIDE_KEY = "teach.links.override.v1";
const MCP_KEY = "teach.mcp.v1";

let manifest, network, linksDoc;
const liveLinks = { version: 1, networks: { teach_booking: {} } };
const engines = {};
let demoRunning = false;

// Read the published bundle: manifest, resolved network, links.
async function loadBundle() {
  const status = document.getElementById("boot-status");
  try {
    manifest = await (await fetch(`${BASE}/agent-manifest.json`, { credentials: "omit" })).json();
    const entry = manifest.networks?.[0];
    if (!entry) throw new Error("agent-manifest.json lists no networks.");
    network = await (await fetch(new URL(entry.hocon, `${BASE}/`).toString(), { credentials: "omit" })).json();
    try {
      linksDoc = await (await fetch(`${BASE}/links.json`, { credentials: "omit" })).json();
    } catch { linksDoc = { version: 1, networks: {} }; }
    Object.assign(liveLinks.networks.teach_booking, linksDoc.networks?.[entry.name] || {}, loadOverrides());
  } catch (e) {
    status.textContent = `Could not load the agent bundle (${e.message}). Serve this folder over HTTP, not file://.`;
    throw e;
  }
  const m = validateManifest(manifest);
  const badge = document.getElementById("validate-badge");
  const peers = Object.keys(liveLinks.networks.teach_booking || {}).length;
  if (m.ok) {
    badge.textContent = `network validated: ${network.tools.length} agents, ${siteCatalog.length} site actions, ${peers} peer binding${peers === 1 ? "" : "s"}`;
    badge.classList.add("ok");
  } else {
    badge.textContent = `network invalid: ${m.errors.join(" ")}`;
    badge.classList.add("bad");
  }
  const entry = manifest.networks[0];
  addMsg("agent", `${entry.description}\n\nTry: "${entry.sample_queries?.[0] || "What can you do?"}" - or run the guided demo above. No key needed.`);
  document.getElementById("boot-status").textContent = `Serving ${entry.name} (front agent ${entry.front_man}) from ${BASE}.`;
}

// One engine per router configuration; links stay live by reference.
function engineFor(mode, profile) {
  const key = mode === "byok" ? `byok:${profile.baseUrl}|${profile.model}` : "demo";
  if (!engines[key]) {
    engines[key] = createEngine({
      base: BASE, manifest, network, links: liveLinks, actions: siteCatalog,
      router: mode === "byok" ? { mode, profile } : { mode: "demo" },
      hooks: {
        consentUI, confirmUI, policyAllows,
        getPrefs: loadPrefs,
        getMcpServers,
        getBookings: () => {
          try { return JSON.parse(localStorage.getItem("teach.bookings.v1") || "[]"); }
          catch { return []; }
        },
        afterAction: () => { renderPrefs(); renderStays(); renderBookings(); },
      },
    });
  }
  return engines[key];
}

function activeRouter() {
  const profile = loadProfile();
  return profile ? { mode: "byok", profile } : { mode: "demo" };
}

// Peer policy: this origin is always fine; anything else must be https
// (or loopback-http for local development) and gets a consent card.
function policyAllows(origin) {
  try {
    const o = new URL(origin);
    if (o.origin === new URL(BASE).origin) return true;
    if (o.protocol === "https:") return true;
    return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(o.hostname) && o.protocol === "http:";
  } catch { return false; }
}

// Consent and confirmation cards: promise-based modal dialogs.
function consentUI({ peerOrigin, peerLabel, requestText }) {
  document.getElementById("consent-origin").textContent = peerOrigin;
  document.getElementById("consent-purpose").textContent = `Run the peer network "${peerLabel}" in this browser.`;
  document.getElementById("consent-preview").textContent = requestText || "(no preview)";
  const dlg = document.getElementById("consent-dialog");
  return new Promise((resolve) => {
    const done = () => { dlg.removeEventListener("close", done); resolve(dlg.returnValue === "once" ? "once" : dlg.returnValue === "always" ? "always" : "decline"); };
    dlg.addEventListener("close", done);
    dlg.showModal();
  });
}

function confirmUI({ action, origin, arguments: args }) {
  document.getElementById("confirm-action").textContent = action;
  document.getElementById("confirm-origin").textContent = origin;
  // A booking confirms the prepared draft, so show it: the call itself
  // carries no arguments by design (nothing to tamper with).
  let shown = args;
  if (action === "website_place_booking") {
    try {
      const draft = JSON.parse(localStorage.getItem("teach.draft.v1") || "null");
      if (draft) shown = { booking_to_place: draft };
    } catch { /* no draft: the action will refuse, visibly */ }
  }
  document.getElementById("confirm-args").textContent = JSON.stringify(shown, null, 2);
  const dlg = document.getElementById("confirm-dialog");
  return new Promise((resolve) => {
    const done = () => { dlg.removeEventListener("close", done); resolve(dlg.returnValue === "yes"); };
    dlg.addEventListener("close", done);
    dlg.showModal();
  });
}

// --- chat ---
function addMsg(who, text, demo = false) {
  const wrap = document.getElementById("ns-msgs");
  const div = document.createElement("div");
  div.className = `msg ${who}`;
  if (demo && who === "agent") {
    const tag = document.createElement("span");
    tag.className = "demo-tag";
    tag.textContent = "guided demo - no key, no data leaves the browser";
    div.appendChild(tag);
  }
  div.appendChild(document.createTextNode(text));
  wrap.appendChild(div);
  wrap.scrollTop = wrap.scrollHeight;
  return div;
}

async function sendChat(text, opts = {}) {
  const { mode, profile } = opts.router || activeRouter();
  const engine = engineFor(mode, profile);
  const activity = document.getElementById("activity");
  const form = document.getElementById("chat-form");
  form.querySelector("button").disabled = true;
  if (!opts.silent) addMsg("user", text);
  const bubble = addMsg("agent", "");
  if (mode === "demo") {
    const tag = document.createElement("span");
    tag.className = "demo-tag";
    tag.textContent = "guided demo - no key, no data leaves the browser";
    bubble.prepend(tag);
  }
  const body = document.createTextNode("");
  bubble.appendChild(body);
  activity.textContent = mode === "demo" ? "demo router working…" : `asking ${profile.model}…`;
  try {
    const out = await engine.chat(text, {
      demoStep: opts.demoStep,
      onToken: (tok) => { body.textContent += tok; bubble.parentElement.scrollTop = bubble.parentElement.scrollHeight; },
    });
    // Streaming already filled the bubble; replace with the final text.
    body.textContent = out.text;
  } catch (e) {
    body.textContent = `Something went wrong: ${e.message}`;
  }
  activity.textContent = "";
  form.querySelector("button").disabled = false;
  renderPrefs(); renderStays(); renderBookings();
}

// --- the under-90-second guided demo ---
const DEMO_STEPS = [
  { say: "I like quiet places under $130 a night, and I always bring my dog.", step: "teach", note: "Step 1/6 - teaching tastes (stored only here)" },
  { say: "What is free for two guests for two nights?", step: "search", note: "Step 2/6 - searching this site's stays" },
  { say: "Ask the guesthouse peer what it has free, and compare.", step: "peer", note: "Step 3/6 - asking the peer site (watch for the consent card)" },
  { say: "Rank the options against my tastes.", step: "match", note: "Step 4/6 - the matcher sub-agent ranks" },
  { say: "Draft the cheapest option that takes dogs.", step: "draft", note: "Step 5/6 - drafting, not booking yet" },
  { say: "Book it for me.", step: "book", note: "Step 6/6 - booking (watch for the confirmation card)" },
];

async function runDemo() {
  if (demoRunning) return;
  demoRunning = true;
  document.getElementById("demo-run").disabled = true;
  switchTab("chat");
  addMsg("sys", "Guided demo: six short steps, about 90 seconds. You will see one consent card and one booking confirmation - that is the trust boundary working.");
  for (const s of DEMO_STEPS) {
    addMsg("sys", s.note);
    await sendChat(s.say, { router: { mode: "demo" }, demoStep: s.step, silent: false });
    await new Promise((r) => setTimeout(r, 1200));
  }
  let code = null;
  try {
    const bookings = JSON.parse(localStorage.getItem("teach.bookings.v1") || "[]");
    code = bookings[bookings.length - 1]?.code;
  } catch { /* empty ledger */ }
  addMsg("sys", code ? `Demo complete: booking ${code} is in Stays. Everything ran in your browser with no key.` : "Demo complete, but no booking landed - check the trace for what the agent reported.");
  demoRunning = false;
  document.getElementById("demo-run").disabled = false;
}

// --- tabs, panels, lists ---
function switchTab(name) {
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll("[data-panel]").forEach((p) => { p.hidden = p.dataset.panel !== name; });
}

function renderPrefs() {
  const p = loadPrefs();
  document.getElementById("prefs-view").textContent = Object.keys(p).length ? JSON.stringify(p, null, 2) : "(nothing yet)";
  for (const [id, key] of [["f-budget", "budget_max"], ["f-party", "party"], ["f-dates", "dates"], ["f-pets", "pets"], ["f-food", "food"]]) {
    const el = document.getElementById(id);
    if (el && p[key] !== undefined) el.value = p[key];
  }
  if (p.access === "step-free") document.getElementById("f-access").checked = true;
  if (p.quiet) document.getElementById("f-quiet").checked = true;
  if (p.dealbreakers) document.getElementById("f-deal").value = [].concat(p.dealbreakers).join(", ");
}

function renderStays() {
  const p = loadPrefs();
  const list = document.getElementById("stays-list");
  list.innerHTML = "";
  for (const s of STAYS) {
    const fits = (!p.budget_max || s.price <= p.budget_max) && (p.pets !== "dog" || s.dogs) && (p.access !== "step-free" || s.stepFree);
    const card = document.createElement("div");
    card.className = "stay-card";
    const h = document.createElement("h3");
    h.textContent = s.name;
    const price = document.createElement("div");
    price.className = "price";
    price.textContent = `$${s.price}/night ${fits ? "· fits what you taught me" : "· clashes with your tastes"}`;
    const blurb = document.createElement("p");
    blurb.textContent = `${s.blurb} Sleeps ${s.sleeps}. Dogs ${s.dogs ? "welcome" : "not allowed"}. ${s.stepFree ? "Step-free." : "Not step-free."}`;
    card.append(h, price, blurb);
    list.appendChild(card);
  }
}

function renderBookings() {
  const box = document.getElementById("bookings-list");
  let all = [];
  try { all = JSON.parse(localStorage.getItem("teach.bookings.v1") || "[]"); } catch { /* ignore */ }
  box.innerHTML = "";
  if (!all.length) { box.innerHTML = "<p class='muted'>None yet - chat or run the demo to book.</p>"; return; }
  for (const b of all.slice().reverse()) {
    const d = document.createElement("div");
    d.className = "stay-card";
    d.textContent = `${b.code}: ${b.stayName}, ${b.nights} nights, $${b.total} - ${b.status}`;
    box.appendChild(d);
  }
}

function loadOverrides() {
  try { return JSON.parse(localStorage.getItem(LINKS_OVERRIDE_KEY) || "{}"); }
  catch { return {}; }
}

function renderPeers() {
  const box = document.getElementById("peers-list");
  box.innerHTML = "";
  for (const [name, url] of Object.entries(liveLinks.networks.teach_booking || {})) {
    const d = document.createElement("div");
    d.className = "stay-card";
    const h = document.createElement("h3");
    h.textContent = name;
    const u = document.createElement("code");
    u.textContent = url;
    const row = document.createElement("div");
    row.className = "row";
    const test = document.createElement("button");
    test.textContent = "Test binding";
    test.onclick = () => testPeer(name, url, test);
    const del = document.createElement("button");
    del.textContent = "Remove";
    del.onclick = () => {
      delete liveLinks.networks.teach_booking[name];
      const o = loadOverrides();
      delete o[name];
      localStorage.setItem(LINKS_OVERRIDE_KEY, JSON.stringify(o));
      renderPeers();
    };
    const out = document.createElement("span");
    out.className = "muted small";
    row.append(test, del, out);
    d.append(h, u, row);
    box.appendChild(d);
  }
}

async function testPeer(name, url, btn) {
  const out = btn.nextElementSibling.nextElementSibling;
  out.textContent = "contacting… (a consent card appears first)";
  try {
    const loaded = await loadPeerNetwork({
      ref: name, links: liveLinks, networkName: manifest.networks[0].name, callerBase: BASE,
      hooks: {
        consentUI, policyAllows,
        peerLabel: () => network.link_labels?.[name] || name,
        requestPreview: () => "Binding test: read manifest and network definition only.",
      },
    });
    out.textContent = `OK: "${loaded.name}" with front agent ${loaded.manifest.networks.find((n) => n.name === loaded.name)?.front_man}.`;
  } catch (e) {
    out.textContent = `Failed: ${e.message}`;
  }
}

function getMcpServers() {
  try { return JSON.parse(localStorage.getItem(MCP_KEY) || "[]"); }
  catch { return []; }
}

function renderMcp() {
  const box = document.getElementById("mcp-list");
  box.innerHTML = "";
  for (const s of getMcpServers()) {
    const d = document.createElement("div");
    d.className = "stay-card";
    d.textContent = `${s.url} (tools: ${(s.tools || []).join(", ") || "all"}) `;
    const del = document.createElement("button");
    del.textContent = "Remove";
    del.onclick = () => {
      localStorage.setItem(MCP_KEY, JSON.stringify(getMcpServers().filter((x) => x.url !== s.url)));
      renderMcp();
    };
    d.appendChild(del);
    box.appendChild(d);
  }
}

// --- trace panel: every runtime event, secrets already scrubbed ---
function renderTrace(evt) {
  const box = document.getElementById("trace-log");
  const row = document.createElement("div");
  row.className = `trace-row ${evt.kind}`;
  const k = document.createElement("span");
  k.className = "k";
  k.textContent = `${evt.kind} · ${new Date(evt.t).toLocaleTimeString()}`;
  const pre = document.createElement("code");
  pre.textContent = JSON.stringify(evt.detail);
  row.append(k, document.createElement("br"), pre);
  box.prepend(row);
  while (box.children.length > 200) box.lastChild.remove();
}

function updateRouterBadge() {
  const active = describeActive(loadProfile());
  document.getElementById("router-badge").textContent = `router: ${active.label}`;
  document.getElementById("pays-line").textContent = loadProfile()
    ? "A key is saved in this browser. It goes only to your router, never to a peer site."
    : "No key saved: chat runs on the built-in demo router. Add a key to run the same network on your own model.";
}

// --- wire everything up ---
function initSettings() {
  const sel = document.getElementById("s-provider");
  for (const p of PROVIDERS) {
    const o = document.createElement("option");
    o.value = p.id;
    o.textContent = p.label;
    sel.appendChild(o);
  }
  sel.onchange = () => {
    const p = PROVIDERS.find((x) => x.id === sel.value);
    if (p && p.id !== "custom") {
      document.getElementById("s-url").value = p.baseUrl;
      document.getElementById("s-model").value = p.model;
    }
  };
  const saved = loadProfile();
  if (saved) {
    sel.value = saved.provider;
    document.getElementById("s-url").value = saved.baseUrl;
    document.getElementById("s-model").value = saved.model;
  } else { sel.value = "openai"; sel.onchange(); }
  updateRouterBadge();
}

async function boot() {
  document.querySelectorAll(".tabs button").forEach((b) => b.onclick = () => switchTab(b.dataset.tab));
  trace.subscribe(renderTrace);
  try { await loadBundle(); }
  catch { document.getElementById("validate-badge").textContent = "bundle failed to load"; return; }
  initSettings();
  renderPrefs(); renderStays(); renderBookings(); renderPeers(); renderMcp();

  document.getElementById("chat-form").onsubmit = (e) => {
    e.preventDefault();
    const input = document.getElementById("chat-input");
    const text = input.value.trim();
    if (!text) return;
    input.value = "";
    sendChat(text);
  };
  document.getElementById("demo-run").onclick = runDemo;

  document.getElementById("teach-form").onsubmit = (e) => {
    e.preventDefault();
    const patch = {};
    const budget = Number(document.getElementById("f-budget").value);
    if (budget > 0) patch.budget_max = budget;
    for (const [id, key] of [["f-party", "party"], ["f-dates", "dates"], ["f-pets", "pets"], ["f-food", "food"]]) {
      const v = document.getElementById(id).value.trim();
      if (v) patch[key] = v;
    }
    if (document.getElementById("f-access").checked) patch.access = "step-free";
    if (document.getElementById("f-quiet").checked) patch.quiet = true;
    const deal = document.getElementById("f-deal").value.split(",").map((s) => s.trim()).filter(Boolean);
    if (deal.length) patch.dealbreakers = deal;
    const next = storePrefs(patch);
    renderPrefs(); renderStays();
    addMsg("sys", `Remembered: ${JSON.stringify(next)}. Ask me to search and I will use it.`);
    switchTab("chat");
  };
  document.getElementById("forget").onclick = () => {
    clearPrefs(); renderPrefs(); renderStays();
    addMsg("sys", "Forgot everything you taught me on this device.");
  };

  document.getElementById("lookup-form").onsubmit = async (e) => {
    e.preventDefault();
    const code = document.getElementById("lookup-code").value.trim();
    const action = siteCatalog.find((a) => a.name === "website_lookup_booking");
    document.getElementById("lookup-out").textContent = (await action.handler({ code })).text;
  };
  document.getElementById("cancel-booking").onclick = async () => {
    const code = document.getElementById("lookup-code").value.trim();
    if (!code) return;
    const ok = await confirmUI({ action: "website_cancel_booking", origin: BASE, arguments: { code } });
    const action = siteCatalog.find((a) => a.name === "website_cancel_booking");
    const res = ok ? await action.handler({ code }) : { text: "Cancelled nothing: you declined." };
    document.getElementById("lookup-out").textContent = res.text;
    renderBookings();
  };

  document.getElementById("peer-form").onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById("peer-name").value.trim();
    const url = document.getElementById("peer-url").value.trim();
    if (!name || !url) return;
    liveLinks.networks.teach_booking[name] = url;
    const o = loadOverrides();
    o[name] = url;
    localStorage.setItem(LINKS_OVERRIDE_KEY, JSON.stringify(o));
    document.getElementById("peer-name").value = "";
    document.getElementById("peer-url").value = "";
    renderPeers();
  };

  document.getElementById("settings-form").onsubmit = (e) => {
    e.preventDefault();
    try {
      saveProfile({
        provider: document.getElementById("s-provider").value,
        baseUrl: document.getElementById("s-url").value,
        model: document.getElementById("s-model").value,
        key: document.getElementById("s-key").value,
      });
      document.getElementById("s-key").value = "";
      updateRouterBadge();
      addMsg("sys", "Settings saved - new chats now run on your model. Your key stays in this browser.");
    } catch (err) { addMsg("sys", `Could not save: ${err.message}`); }
  };
  document.getElementById("s-delete").onclick = () => {
    deleteProfile(); updateRouterBadge();
    addMsg("sys", "Setup deleted. Chat is back on the demo router.");
  };
  document.getElementById("mcp-form").onsubmit = (e) => {
    e.preventDefault();
    const url = document.getElementById("mcp-url").value.trim();
    const tools = document.getElementById("mcp-tools").value.split(",").map((s) => s.trim()).filter(Boolean);
    if (!url) return;
    const all = getMcpServers();
    all.push({ url, tools });
    localStorage.setItem(MCP_KEY, JSON.stringify(all));
    document.getElementById("mcp-url").value = "";
    document.getElementById("mcp-tools").value = "";
    renderMcp();
  };
  document.getElementById("consent-reset").onclick = () => {
    resetConsents();
    addMsg("sys", "Session peer approvals forgotten. The next peer contact will ask again.");
  };
  document.getElementById("trace-clear").onclick = () => {
    trace.clear();
    document.getElementById("trace-log").innerHTML = "";
  };

  // Handle for checks and debugging from DevTools.
  window.__teach = { engineFor, activeRouter, get manifest() { return manifest; }, get network() { return network; } };
}

boot();
