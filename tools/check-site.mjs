// Written by Thomas Conway.
// check-site.mjs - conformance checker for open agentic web sites.
// Usage: node tools/check-site.mjs <site base URL> [--deep]
// Verifies the MVP profile's public bundle the way a caller runtime reads
// it: manifest -> exact name match -> resolved data-only network ->
// links.json -> peer loading, plus CORS headers on every public artefact.
// Exit 0 when everything passes, 1 otherwise.

import { validateManifest, validateNetwork } from "../runtime/validate.js";
import { loadPeerNetwork } from "../runtime/peer.js";

const base = (process.argv[2] || "").replace(/\/$/, "");
const deep = process.argv.includes("--deep");
if (!base) {
  console.error("Usage: node tools/check-site.mjs <site base URL> [--deep]");
  process.exit(2);
}

const rows = [];
function row(name, pass, detail = "") {
  rows.push({ name, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? ` - ${detail}` : ""}`);
}

// Plain CORS read, mirroring the browser runtime: no credentials.
async function publicGet(url) {
  const res = await fetch(url, { redirect: "follow" });
  const cors = res.headers.get("access-control-allow-origin");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  let json;
  try { json = await res.json(); }
  catch { throw new Error("not JSON"); }
  return { json, cors, raw: JSON.stringify(json) };
}

// The resolved network must be data-only: no HOCON includes, file paths
// or environment substitutions left unexpanded.
function checkDataOnly(raw, name) {
  const problems = [];
  if (/"include"\s*:/.test(raw)) problems.push("contains an include directive");
  if (/\$\{[^}]+\}/.test(raw)) problems.push("contains an unexpanded ${...} substitution");
  // Windows drive paths (a letter, a colon and a backslash that is not a
  // JSON escape) or unix system paths left in by mistake.
  if (/[A-Za-z]:\\(?![nrt"\\/])/.test(raw)) problems.push("contains a publisher-only file path");
  if (/(^|["\s>])\/(etc|home|root|var)\//.test(raw)) problems.push("contains a publisher-only file path");
  row(`network ${name} is resolved and data-only`, problems.length === 0, problems.join("; ") || "no includes or substitutions");
  return problems.length === 0;
}

let ok = true;
try {
  // 1. Manifest: public, CORS-enabled, names its networks.
  const { json: manifest, cors } = await publicGet(`${base}/agent-manifest.json`);
  row("agent-manifest.json is public JSON", true, `CORS: ${cors || "(missing)"}`);
  if (cors !== "*") { row("agent-manifest.json sends Access-Control-Allow-Origin: *", false, `got ${cors || "nothing"}`); ok = false; }
  else row("agent-manifest.json sends Access-Control-Allow-Origin: *", true);
  const m = validateManifest(manifest);
  row("manifest names network(s) with front_man and hocon", m.ok, m.errors.join(" ") || `${manifest.networks.length} network(s)`);
  if (!m.ok) ok = false;

  // 2. Links: publisher-owned default bindings, well-formed.
  let links = { version: 1, networks: {} };
  try {
    const l = await publicGet(`${base}/links.json`);
    links = l.json;
    const shape = links && typeof links === "object" && links.networks && typeof links.networks === "object";
    row("links.json is a peer-link map", !!shape, `CORS: ${l.cors || "(missing)"}`);
    if (!shape) ok = false;
    if (l.cors !== "*") { row("links.json CORS", false, `got ${l.cors || "nothing"}`); ok = false; }
  } catch (e) { row("links.json is a peer-link map", false, e.message); ok = false; }

  // 3. agent-mcp.json + discovery files.
  for (const f of ["agent-mcp.json", ".well-known/teach.json", ".well-known/teach-agent.json"]) {
    try {
      const r = await publicGet(`${base}/${f}`);
      row(`${f} is public`, true, `CORS: ${r.cors || "(missing)"}`);
    } catch (e) { row(`${f} is public`, false, e.message); ok = false; }
  }

  // 4. Every published network: fetch the hocon location, validate.
  for (const entry of manifest.networks || []) {
    const hoconUrl = new URL(entry.hocon, `${base}/`).toString();
    const { json: net, cors: ncors, raw } = await publicGet(hoconUrl);
    row(`network ${entry.name} definition is public`, true, `${entry.hocon} (CORS: ${ncors || "(missing)"})`);
    if (ncors !== "*") { row(`network ${entry.name} CORS`, false, `got ${ncors || "nothing"}`); ok = false; }
    const v = validateNetwork(net, links, entry.name);
    row(`network ${entry.name} validates (front agent, refs, schemas)`, v.ok, v.errors.join(" ") || `${net.tools.length} agent(s)`);
    if (!v.ok) ok = false;
    if (!checkDataOnly(raw, entry.name)) ok = false;
    if (entry.front_man !== (net.front_man || net.frontMan)) {
      row(`manifest front_man matches network`, false, "manifest and definition disagree");
      ok = false;
    } else row("manifest front_man matches network", true);

    // 5. Peer bindings: load each through the real protocol path.
    const bindings = links.networks?.[entry.name] || {};
    if (Object.keys(bindings).length === 0) {
      row(`network ${entry.name} has peer bindings`, true, "none declared (optional)");
    }
    for (const [symbol, url] of Object.entries(bindings)) {
      try {
        const loaded = await loadPeerNetwork({
          ref: symbol, links, networkName: entry.name, callerBase: base,
          hooks: {
            consentUI: async ({ peerOrigin }) => { console.log(`      (checker auto-approves contact with ${peerOrigin}; browsers must ask the visitor)`); return "once"; },
            policyAllows: () => true,
            peerLabel: () => symbol,
            requestPreview: () => "conformance check",
          },
        });
        const pv = validateNetwork(loaded.network, loaded.links, loaded.name);
        row(`peer "${symbol}" loads (manifest exact match + valid network)`, pv.ok, `${loaded.name} via ${url}`);
        if (!pv.ok) ok = false;
        if (deep) checkDataOnly(JSON.stringify(loaded.network), loaded.name);
      } catch (e) {
        row(`peer "${symbol}" loads (manifest exact match + valid network)`, false, e.message);
        ok = false;
      }
    }
  }
} catch (e) {
  row("site bundle readable", false, e.message);
  ok = false;
}

console.log(ok ? "\nAll checks passed." : "\nSome checks failed.");
process.exit(ok ? 0 : 1);
