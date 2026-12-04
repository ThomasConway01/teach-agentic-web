// Written by Thomas Conway.
// trace.js - the observable execution log. Every router choice, contacted
// origin, agent/tool call, consent decision, error and receipt lands here
// (spec 5 "Observable execution"). Secrets are never recorded.

const MAX_EVENTS = 400;
const listeners = new Set();
let events = [];
let seq = 0;

// Redact anything that looks like a credential before it reaches the log.
function scrub(value) {
  if (typeof value === "string") {
    return value.replace(/(sk-[A-Za-z0-9-_]{4})[A-Za-z0-9-_]+/g, "$1…")
      .replace(/("key"\s*:\s*")[^"]+(")/gi, "$1••••$2");
  }
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = /key|token|secret|auth/i.test(k) ? "••••" : scrub(v);
    }
    return out;
  }
  return value;
}

// Record one event and notify subscribers (the trace panel).
export function log(kind, detail = {}) {
  const evt = { seq: ++seq, t: new Date().toISOString(), kind, detail: scrub(detail) };
  events.push(evt);
  if (events.length > MAX_EVENTS) events = events.slice(-MAX_EVENTS);
  for (const fn of listeners) { try { fn(evt); } catch { /* panel errors stay out of the log */ } }
  return evt;
}

// Subscribe to new events; returns an unsubscribe function.
export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

// Read-only snapshot for rendering.
export function snapshot() {
  return events.slice();
}

// Empty the log, e.g. between demo runs.
export function clear() {
  events = [];
}
