// Written by Thomas Conway.
// byok.js - Bring-Your-Own-Key profiles. The key lives in this origin's
// localStorage only, is attached solely to model requests sent to the
// selected router, and is never placed in URLs, prompts, peer requests,
// analytics or the trace log (spec 4 "Credential handling").

const STORE_KEY = "teach.byok.v1";

// Built-in provider presets: pick one and the URL/model boxes fill in.
export const PROVIDERS = [
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", model: "openai/gpt-4o-mini" },
  { id: "otari", label: "Otari (hosted)", baseUrl: "https://api.otari.ai/api/v1", model: "alibaba/qwen3.8-flash" },
  { id: "ollama", label: "Ollama (this machine)", baseUrl: "http://localhost:11434/v1", model: "llama3.1" },
  { id: "custom", label: "Custom OpenAI-compatible…", baseUrl: "", model: "" },
];

// Load the saved profile, or null when the visitor never saved one.
export function loadProfile() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || typeof p.baseUrl !== "string" || typeof p.model !== "string") return null;
    return { provider: p.provider || "custom", baseUrl: p.baseUrl, model: p.model, key: p.key || "" };
  } catch { return null; }
}

// Save a profile. The key stays in this origin's storage, nowhere else.
export function saveProfile({ provider, baseUrl, model, key }) {
  const clean = {
    provider: String(provider || "custom"),
    baseUrl: String(baseUrl || "").trim().replace(/\/+$/, ""),
    model: String(model || "").trim(),
    key: String(key || ""),
  };
  if (!clean.baseUrl || !clean.model) throw new Error("Provider URL and model are both needed.");
  localStorage.setItem(STORE_KEY, JSON.stringify(clean));
  return clean;
}

// Forget the profile entirely.
export function deleteProfile() {
  localStorage.removeItem(STORE_KEY);
}

// A profile counts as active when it names a router and a model.
// A missing key only blocks routers that demand one (static BYOK rule).
export function describeActive(profile) {
  if (!profile) return { mode: "demo", label: "Guided demo (no key)" };
  return { mode: "byok", label: `${profile.model} via ${profile.baseUrl}` };
}
