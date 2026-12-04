// Written by Thomas Conway.
// llm.js - model calls. Two routers, one interface:
//  - "byok": OpenAI-compatible /chat/completions against the visitor's
//    router, key attached only here, streamed back as server-sent events.
//  - "demo": teach-mock-1, a deterministic built-in router that needs no
//    key and sends nothing anywhere. It drives the same validated tool
//    pipeline, so the demo exercises the real agent loop.

import { log } from "./trace.js";

// Shape every tool into an OpenAI function tool, whatever the model is.
export function toFunctionTools(toolDefs) {
  return toolDefs.map((t) => ({
    type: "function",
    function: {
      name: t.name,
      description: t.function?.description || t.description || t.name,
      parameters: t.function?.parameters || t.parameters || { type: "object", properties: {} },
    },
  }));
}

// Read a streaming SSE chat-completions body into text + tool calls.
async function readStream(res, onToken) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "", text = "", calls = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const parts = buf.split("\n\n");
    buf = parts.pop();
    for (const part of parts) {
      for (const line of part.split("\n")) {
        const s = line.trim();
        if (!s.startsWith("data:")) continue;
        const data = s.slice(5).trim();
        if (data === "[DONE]") continue;
        let json;
        try { json = JSON.parse(data); } catch { continue; }
        const delta = json.choices?.[0]?.delta;
        if (!delta) continue;
        if (typeof delta.content === "string") { text += delta.content; onToken?.(delta.content); }
        for (const tc of delta.tool_calls || []) {
          const i = tc.index ?? 0;
          calls[i] = calls[i] || { id: tc.id || `call_${i}`, name: tc.function?.name || "", argsText: "" };
          if (tc.id) calls[i].id = tc.id;
          if (tc.function?.name) calls[i].name = tc.function.name;
          if (typeof tc.function?.arguments === "string") calls[i].argsText += tc.function.arguments;
        }
      }
    }
  }
  return { text, calls: calls.filter(Boolean).map((c) => ({ id: c.id, name: c.name, args: safeArgs(c.argsText) })) };
}

function safeArgs(s) {
  try { return s ? JSON.parse(s) : {}; } catch { return { _raw: s }; }
}

// One BYOK chat turn. Throws a plain-English setup error when no key or
// no model is configured (static BYOK rule), and surfaces HTTP failures.
export async function byokChat({ baseUrl, model, key }, messages, toolDefs, onToken) {
  if (!baseUrl || !model) throw new Error("Add a provider URL and model in AI model settings first.");
  const url = `${baseUrl}/chat/completions`;
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model, messages, tools: toFunctionTools(toolDefs), tool_choice: "auto", stream: true }),
    });
  } catch (e) {
    throw new Error(`Could not reach the model router at ${baseUrl}. Check the URL and your connection. (${e.message})`);
  }
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Router refused the call (${res.status}). ${body.slice(0, 200) || "Check the key and model name."}`);
  }
  if (!res.body) {
    const json = await res.json();
    const msg = json.choices?.[0]?.message;
    return { text: msg?.content || "", calls: (msg?.tool_calls || []).map((tc) => ({ id: tc.id, name: tc.function?.name, args: safeArgs(tc.function?.arguments) })) };
  }
  return readStream(res, onToken);
}

// --- teach-mock-1: the deterministic demo router. ---
// It looks at the latest user text plus a little context and answers by
// calling the same tools a real model would call. Every reply is labelled
// as demo output by the chat UI.
export async function mockChat(userText, ctx, onToken) {
  const say = async (text) => {
    // Stream word-by-word so the chat feels alive even without a model.
    for (const w of text.split(/(?<=\s)/)) { onToken?.(w); await sleep(12); }
    return text;
  };
  const t = userText.toLowerCase();
  const call = (name, args = {}) => ({ id: `mock_${Date.now()}_${name}`, name, args });
  const prefs = ctx.prefs || {};

  // The guided demo drives explicit steps; free chat falls through to keywords.
  if (ctx.demoStep) return mockDemoStep(ctx, say, call);

  // A loaded peer network answers from its own published facts only.
  if (ctx.peerFacts) {
    const answer = answerFromFacts(userText, ctx.peerFacts);
    return { text: await say(answer), calls: [], after: {} };
  }

  const readsPrefs = Object.keys(prefs).length > 0;
  if (/teach|remember|i like|i want|budget|dog|pet|vegetarian|vegan|breakfast|quiet|step-free|dealbreaker/.test(t)) {
    const taught = extractPrefs(userText);
    if (Object.keys(taught).length) {
      return { text: "", calls: [call("website_save_preferences", { preferences: taught })], after: { announce: "teach" } };
    }
  }
  if (/peer|guesthouse|tidewhistle|other site|compare/.test(t)) {
    return {
      text: "", calls: [call("tidewhistle_guesthouse", {
        request: `What is free for ${prefs.party || "2 guests"} around ${prefs.dates || "flexible dates"}, and what does each option cost?`,
      })], after: {},
    };
  }
  if (/match|rank|best|cheapest|option|shortlist/.test(t)) {
    return { text: "", calls: [call("stay_matcher", { options: "latest search results" })], after: {} };
  }
  if (/draft/.test(t)) {
    return { text: "", calls: [call("website_draft_booking", { stay: prefs._draftStay || "cheapest fitting stay" })], after: {} };
  }
  if (/book|confirm|reserve/.test(t) && !/rebook/.test(t)) {
    return { text: "", calls: [call("website_place_booking", {})], after: { announce: "booked" } };
  }
  if (/search|free|available|find|stay|cottage|room|night/.test(t)) {
    return { text: "", calls: [call("website_search_stays", {})], after: {} };
  }
  if (!readsPrefs) {
    return { text: await say("Tell me a little about the trip first - roughly what budget per night, how many guests, any dates, and dealbreakers like pets or step-free access. I will remember everything on this device only."), calls: [], after: {} };
  }
  return { text: await say("Got it. Say the word and I will search stays, ask our guesthouse peer to compare, then draft a booking for you to approve."), calls: [], after: {} };
}

// Scripted steps for the one-click guided demo (each returns text + calls).
async function mockDemoStep(ctx, say, call) {
  const step = ctx.demoStep;
  if (step === "teach") {
    return { text: "", calls: [call("website_save_preferences", { preferences: { budget_max: 130, currency: "USD", party: "2 guests", pets: "dog", dates: "flexible next month", dealbreakers: ["over budget", "no dogs"] } })], after: { announce: "teach" } };
  }
  if (step === "search") return { text: "", calls: [call("website_search_stays", {})], after: {} };
  if (step === "peer") {
    return { text: "", calls: [call("tidewhistle_guesthouse", { request: "What is free for 2 guests for 2 nights, and what does each option cost?" })], after: {} };
  }
  if (step === "match") return { text: "", calls: [call("stay_matcher", { options: "latest search results" })], after: {} };
  if (step === "draft") return { text: "", calls: [call("website_draft_booking", { stay: "cheapest fitting stay" })], after: {} };
  if (step === "book") {
    return { text: "", calls: [call("website_place_booking", {})], after: { announce: "booked" } };
  }
  return { text: await say("Demo step done."), calls: [], after: {} };
}

// Pick the fact lines that mention the visitor's keywords, so the peer
// answers from its published data and never invents anything.
export function answerFromFacts(userText, facts) {
  const words = userText.toLowerCase().split(/[^a-z0-9$-]+/).filter((w) => w.length > 2 && !STOP.has(w));
  const lines = facts.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("-") || /^(POLICIES|AVAILABILITY)/.test(l));
  const scored = lines.map((l) => ({ l, s: words.filter((w) => l.toLowerCase().includes(w)).length }));
  const best = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.l);
  const picked = best.length ? best : lines.slice(0, 2);
  return `From the guesthouse's published facts:\n${picked.join("\n")}\nBookings finish on the guesthouse booking page.`;
}

const STOP = new Set(["what", "which", "with", "for", "and", "the", "are", "has", "have", "does", "cost", "much", "there", "any", "can", "guests", "guest", "nights", "night", "free", "about", "tell", "please", "want", "need", "room", "rooms", "stay"]);

// Tiny keyword preference reader for the mock router and the teach form.
export function extractPrefs(text) {
  const out = {};
  const m = text.match(/under\s*\$?\s*(\d+)/i) || text.match(/\$?\s*(\d+)\s*(a|per)?\s*night/i);
  if (m) { out.budget_max = Number(m[1]); out.currency = "USD"; }
  if (/dog|pets?|puppy/i.test(text)) out.pets = "dog";
  if (/step-?free|wheelchair|stairs.*no|lift/i.test(text)) out.access = "step-free";
  if (/vegetarian|vegan|breakfast/i.test(text)) out.food = text.match(/vegan/i) ? "vegan options" : text.match(/vegetarian/i) ? "vegetarian options" : "breakfast wanted";
  if (/quiet/i.test(text)) out.quiet = true;
  const g = text.match(/(\d+)\s*(guests?|people|adults?)/i);
  if (g) out.party = `${g[1]} guests`;
  const d = text.match(/(next month|december|january|february|flexible[^.]*)/i);
  if (d) out.dates = d[1];
  if (/no dogs|not.*dog/i.test(text)) out.dealbreakers = ["no dogs"];
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Log which router answered, without ever logging the key.
export function logRouter(mode, label) {
  log("router", { mode, label });
}
