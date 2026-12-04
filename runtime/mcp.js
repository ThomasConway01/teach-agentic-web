// Written by Thomas Conway.
// mcp.js - a minimal MCP client (Streamable HTTP + JSON-RPC) used as one
// grounded-capability channel alongside registered site actions.
// Discovery and every call happen only after the visitor approves the
// origin (spec 3.1 "Use grounded capabilities").

import { log } from "./trace.js";

// List the tools an MCP server exposes. The allow-list from the network's
// MCP descriptor filters them; anything else is hidden from the model.
export async function discoverMcp(url, allowedNames) {
  const body = await rpc(url, "tools/list", {});
  const tools = body?.result?.tools || [];
  const names = new Set(allowedNames || []);
  const kept = names.size ? tools.filter((t) => names.has(t.name)) : tools;
  log("mcp", { url, discovered: tools.length, exposed: kept.length });
  return kept.map((t) => ({ name: `mcp:${t.name}`, description: t.description || t.name, inputSchema: t.inputSchema || { type: "object" }, _mcp: { url, tool: t.name } }));
}

// Call one MCP tool. Arguments were already validated and approved by the engine.
export async function callMcp(url, toolName, args) {
  log("mcp", { url, tool: toolName, state: "calling" });
  const body = await rpc(url, "tools/call", { name: toolName, arguments: args || {} });
  if (body?.error) throw new Error(`MCP tool error: ${body.error.message || JSON.stringify(body.error)}`);
  const content = body?.result?.content || [];
  const text = content.map((c) => (typeof c.text === "string" ? c.text : JSON.stringify(c))).join("\n");
  log("mcp", { url, tool: toolName, state: "succeeded" });
  return text || JSON.stringify(body?.result || {});
}

async function rpc(url, method, params) {
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
    });
  } catch (e) {
    throw new Error(`Could not reach MCP server at ${url} (${e.message}).`);
  }
  if (!res.ok) throw new Error(`MCP server answered ${res.status}; is CORS enabled for this origin?`);
  return res.json();
}
