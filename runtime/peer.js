// Written by Thomas Conway.
// peer.js - the agent-site-to-agent-site protocol (spec 3.2):
// reference -> consent -> fetch manifest from the site base -> exact
// name match (else fail, never substitute) -> fetch the network
// definition -> validate -> run locally in the caller's browser on the
// caller's router. Private context crosses only for explicitly allowed
// fields; the visitor's key never leaves the caller.

import { validateNetwork, validateManifest } from "./validate.js";
import { requestConsent, assertAllowedScheme } from "./consent.js";
import { log } from "./trace.js";

// Split "https://peer.example/agents/transit" into site base + network name.
// The base keeps a trailing slash while resolving, so a relative binding
// such as ./peers/x stays under a project subpath instead of dropping it.
export function splitPeerUrl(peerUrl, callerBase) {
  const baseWithSlash = callerBase.endsWith("/") ? callerBase : `${callerBase}/`;
  let abs;
  try { abs = new URL(peerUrl, baseWithSlash).toString(); }
  catch { throw new Error(`Not a usable peer URL: ${peerUrl}.`); }
  const u = new URL(abs);
  const segs = u.pathname.split("/").filter(Boolean);
  if (segs.length === 0) throw new Error(`Peer URL ${abs} names no network (want <base>/<network>).`);
  const name = segs.pop();
  const base = `${u.origin}${segs.length ? "/" + segs.join("/") : ""}`;
  return { base, name, origin: u.origin };
}

// Resolve a symbolic reference through links.json, else treat it as a URL.
export function resolvePeerRef(ref, links, networkName, callerBase) {
  const bound = links?.networks?.[networkName]?.[ref];
  const raw = typeof bound === "string" ? bound : ref;
  return splitPeerUrl(raw, callerBase);
}

// Fetch JSON with a plain CORS read: no credentials, no private headers.
async function publicGet(url) {
  let res;
  try {
    res = await fetch(url, { method: "GET", mode: "cors", credentials: "omit" });
  } catch (e) {
    throw new Error(`Could not fetch ${url}. The peer must allow this origin via CORS. (${e.message})`);
  }
  if (!res.ok) throw new Error(`Peer answered ${res.status} for ${url}.`);
  try { return await res.json(); }
  catch { throw new Error(`Peer file at ${url} is not JSON.`); }
}

// Load and validate a peer network. `hooks.consentUI` renders the consent
// card; `hooks.policyAllows(origin)` enforces the caller peer policy.
export async function loadPeerNetwork({ ref, links, networkName, callerBase, hooks, slyFields }) {
  const { base, name, origin } = resolvePeerRef(ref, links, networkName, callerBase);
  assertAllowedScheme(base);
  if (hooks?.policyAllows && !hooks.policyAllows(origin)) {
    log("peer", { ref, origin, state: "denied-by-policy" });
    throw new Error(`Peer origin ${origin} is not in this site's allowed_peers.`);
  }

  // Consent precedes every third-party contact, including the manifest fetch.
  const decision = await requestConsent(
    { peerOrigin: origin, peerLabel: hooks?.peerLabel?.(ref, name) || name, requestText: hooks?.requestPreview?.() || "" },
    hooks.consentUI
  );
  if (decision === "decline") {
    log("peer", { ref, origin, state: "declined" });
    const err = new Error("The user declined contact with the peer.");
    err.code = "declined";
    throw err;
  }

  // The manifest is the site's published bundle; pick the exact name.
  const manifestUrl = `${base}/agent-manifest.json`;
  const manifest = await publicGet(manifestUrl);
  const m = validateManifest(manifest);
  if (!m.ok) throw new Error(`Peer manifest invalid: ${m.errors.join(" ")}`);
  const entry = manifest.networks.find((n) => n.name === name);
  if (!entry) {
    log("peer", { ref, origin, state: "no-exact-match" });
    throw new Error(`Peer has no network named "${name}". Refusing to substitute another.`);
  }

  // The peer's router metadata is informational only: it can never
  // replace the caller's router or receive the visitor's key.
  if (manifest.llm_router) {
    log("router", { mode: "inherit", note: `Peer ${name} suggests ${manifest.llm_router.base_url}; caller router kept.` });
  }

  const hoconUrl = new URL(entry.hocon, `${base}/`).toString();
  const network = await publicGet(hoconUrl);
  const peerLinks = await publicGet(`${base}/links.json`).catch(() => ({ version: 1, networks: {} }));
  const v = validateNetwork(network, peerLinks, name);
  if (!v.ok) throw new Error(`Peer network invalid: ${v.errors.join(" ")}`);
  if ((network.front_man || network.frontMan) !== entry.front_man) {
    throw new Error(`Peer manifest front_man does not match its network definition.`);
  }
  log("peer", { ref, origin, network: name, state: "loaded", definition: hoconUrl });
  return { base, name, origin, manifest, network, links: peerLinks, slyFields };
}
