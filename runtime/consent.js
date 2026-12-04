// Written by Thomas Conway.
// consent.js - explicit user consent before contacting third-party origins.
// The default policy identifies the destination origin and the purpose,
// and asks before EVERY contact. "Always allow" is scoped to the origin
// for the current session only (spec 5 "Consent before contact").

import { log } from "./trace.js";

// Session-scoped remember-allow map: origin -> true. Never persisted.
const alwaysAllow = new Map();

// Has the visitor already approved this origin for this session?
export function isAllowed(origin) {
  return alwaysAllow.has(origin);
}

// Forget all session approvals (called on demand and on demo reset).
export function resetConsents() {
  alwaysAllow.clear();
}

// Ask the visitor. Resolves "once", "always" or "decline".
// `ui` is injected by the app: ({peerOrigin, peerLabel, requestText}) => Promise<string>.
export async function requestConsent({ peerOrigin, peerLabel, requestText }, ui) {
  if (alwaysAllow.has(peerOrigin)) {
    log("consent", { peerOrigin, decision: "remembered-always", note: "Session approval reused; no new card shown." });
    return "always";
  }
  log("consent", { peerOrigin, purpose: peerLabel, asked: true });
  const decision = await ui({ peerOrigin, peerLabel, requestText: String(requestText || "").slice(0, 140) });
  log("consent", { peerOrigin, decision });
  if (decision === "always") alwaysAllow.set(peerOrigin, true);
  return decision;
}

// The loopback exception: plain http is only ever allowed on local hosts.
export function isLoopbackOrigin(origin) {
  try {
    const u = new URL(origin);
    return u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  } catch { return false; }
}

// Refuse anything that is neither https nor loopback-http, fail closed.
export function assertAllowedScheme(origin) {
  let u;
  try { u = new URL(origin); } catch { throw new Error(`Not a usable origin: ${origin}.`); }
  if (u.protocol === "https:") return true;
  if (u.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) return true;
  throw new Error(`Refused ${origin}: peers must use https (plain http is only for local development).`);
}
