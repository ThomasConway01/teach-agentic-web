// Written by Thomas Conway.
// validate.js - checks a resolved agent network before the runtime runs it.
// Rejects malformed networks, duplicate or missing agent references, an
// invalid front agent, and unsupported executable definitions, all before
// any model call (spec 3.1 "Parse and validate").

// The small set of tool reference shapes this runtime understands.
export const TOOL_REF_KINDS = ["agent", "site-action", "peer", "mcp"];

// Work out what kind of tool reference a string or object is.
// Internal agents and site actions are bare names; peers are symbolic
// names found in links.json or absolute/relative peer-network URLs;
// MCP descriptors are {url, tools[]} objects.
export function classifyToolRef(ref, links, networkName) {
  if (typeof ref === "object" && ref !== null && typeof ref.url === "string") return "mcp";
  if (typeof ref !== "string") return "unknown";
  if (ref.startsWith("website_")) return "site-action";
  if (/^https?:\/\//.test(ref) || ref.startsWith("./") || ref.startsWith("/")) return "peer";
  if (links?.networks?.[networkName]?.[ref]) return "peer";
  return "agent";
}

// Validate a resolved network document. Returns {ok, errors[], warnings[]}.
export function validateNetwork(doc, links, networkName) {
  const errors = [];
  const warnings = [];
  if (!doc || typeof doc !== "object") return { ok: false, errors: ["Network is not a JSON object."], warnings };

  // Every tool entry needs a unique name, a function description and instructions.
  const tools = Array.isArray(doc.tools) ? doc.tools : null;
  if (!tools || tools.length === 0) errors.push("Network has no tools array, or it is empty.");
  const names = new Set();
  for (const t of tools || []) {
    if (!t || typeof t.name !== "string" || !t.name) { errors.push("A tool entry is missing its name."); continue; }
    if (names.has(t.name)) errors.push(`Duplicate agent name: ${t.name}.`);
    names.add(t.name);
    if (!t.function || typeof t.function.description !== "string") errors.push(`Agent ${t.name} is missing function.description.`);
    if (typeof t.instructions !== "string" || !t.instructions.trim()) errors.push(`Agent ${t.name} has no instructions.`);
    // Invocation schemas must be JSON-Schema-like objects when present.
    const params = t.function?.parameters;
    if (params !== undefined && (typeof params !== "object" || params.type !== "object")) {
      errors.push(`Agent ${t.name} has a malformed parameters schema (want {type:"object",...}).`);
    }
    if (!Array.isArray(t.tools)) errors.push(`Agent ${t.name} must list a tools array (possibly empty).`);
  }

  // The front agent must name an agent that exists.
  const front = doc.front_man || doc.frontMan;
  if (typeof front !== "string" || !front) errors.push("Network has no front_man.");
  else if (!names.has(front)) errors.push(`front_man "${front}" does not match any agent.`);

  // Every tool reference must resolve to something runnable.
  for (const t of tools || []) {
    for (const ref of t.tools || []) {
      const kind = classifyToolRef(ref, links, networkName);
      if (kind === "unknown") { errors.push(`Agent ${t.name} has an unreadable tool reference ${JSON.stringify(ref)}. Only bare names, peer URLs/paths, links.json names and {url, tools} MCP descriptors are supported.`); continue; }
      if (kind === "agent" && !names.has(ref)) errors.push(`Agent ${t.name} calls unknown agent "${ref}".`);
      if (kind === "mcp" && (!Array.isArray(ref.tools) || ref.tools.length === 0)) {
        errors.push(`Agent ${t.name} has an MCP descriptor without a tools allow-list.`);
      }
    }
  }

  // Model settings are hints; warn rather than fail when they look odd.
  if (doc.llm_config && typeof doc.llm_config.model_name !== "string") {
    warnings.push("llm_config.model_name is not a string; the active router default will be used.");
  }
  if (doc.sly_data !== undefined) {
    const sd = doc.sly_data;
    if (typeof sd !== "object" || sd === null) errors.push("sly_data must be an object with downstream/upstream maps.");
    else for (const k of ["downstream", "upstream"]) {
      if (sd[k] !== undefined && typeof sd[k] !== "object") errors.push(`sly_data.${k} must be an object.`);
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

// Validate a manifest entry triple: name, front_man and hocon location.
export function validateManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== "object") return { ok: false, errors: ["Manifest is not a JSON object."] };
  if (!Array.isArray(manifest.networks) || manifest.networks.length === 0) {
    errors.push("Manifest lists no networks.");
  }
  for (const n of manifest.networks || []) {
    if (!n.name) errors.push("A network entry is missing its name.");
    if (!n.front_man) errors.push(`Network ${n.name || "?"} is missing front_man.`);
    if (!n.hocon) errors.push(`Network ${n.name || "?"} is missing its hocon location.`);
  }
  return { ok: errors.length === 0, errors };
}
