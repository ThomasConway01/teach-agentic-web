// Written by Thomas Conway.
// serve.mjs - local static server that honours the site's _headers file,
// so CORS behaviour can be checked before deploying. Usage:
//   node tools/serve.mjs [root] [--port 8137]

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { join, extname, normalize } from "node:path";

const root = normalize(process.argv[2] || process.cwd());
const portArg = process.argv.indexOf("--port");
const port = portArg >= 0 ? Number(process.argv[portArg + 1]) : 8137;

// Parse the _headers file into path -> {header: value}.
function loadHeaders() {
  const table = new Map();
  const file = join(root, "_headers");
  if (!existsSync(file)) return table;
  let current = null;
  for (const raw of (await0(file)).split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { current = line.trim(); table.set(current, {}); }
    else if (current) {
      const i = line.indexOf(":");
      if (i > 0) table.get(current)[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
    }
  }
  return table;
}
import { readFileSync } from "node:fs";
function await0(f) { return readFileSync(f, "utf8"); }

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
};

const headers = loadHeaders();
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith("/")) path += "index.html";
    const file = join(root, normalize(path).replace(/^(\.\.[/\\])+/, ""));
    if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("Not found");
      return;
    }
    const body = await readFile(file);
    const out = { "content-type": MIME[extname(file)] || "application/octet-stream" };
    // _headers routes are site-rooted ("/links.json"); match them as a
    // suffix so the same file also works when the site sits under a subpath.
    for (const [route, extra] of headers) {
      const bare = route.endsWith("*") ? route.slice(0, -1) : route;
      if (route.endsWith("*") ? path.startsWith(bare) || path.endsWith(bare) : path === route || path.endsWith(route)) Object.assign(out, extra);
    }
    if (req.method === "OPTIONS") {
      out["access-control-allow-methods"] = "GET, OPTIONS";
      out["access-control-allow-headers"] = "content-type, authorization";
      res.writeHead(204, out);
      res.end();
      return;
    }
    res.writeHead(200, out);
    res.end(body);
    console.log(`${req.method} ${path} -> 200`);
  } catch (e) {
    res.writeHead(500, { "content-type": "text/plain" });
    res.end("Server error");
  }
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Teach local server: http://127.0.0.1:${port}/ (root ${root})`);
});
