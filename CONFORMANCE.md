# CONFORMANCE — Teach vs the Worldwide Agentic Web MVP Profile 0.3

Spec: `worldwide_agentic_web_mvp_spec.md` (MVP Profile 0.3, 18 Nov 2026).
Checked with the repo's own tool on 4 Dec 2026:

```bash
node tools/check-site.mjs http://127.0.0.1:8137 --deep
# All checks passed. (13 PASS rows, exit 0 — full log in SUBMISSION.md)
```

The same checks run in a browser at `/checker/` (each fetch is one click, so
every cross-origin contact has explicit approval).

## Stage-one conformance map

| Spec requirement | Where Teach satisfies it |
|---|---|
| Public `agent-manifest.json` with network `name`, `front_man`, `hocon` | `/agent-manifest.json` → network `teach_booking`, front `teach_concierge`, hocon `./teach_booking.network.json`. Peer has its own at `/peers/tidewhistle/agent-manifest.json`. |
| Resolved, data-only network definition | `/teach_booking.network.json` (+ peer's). No includes, no `${...}` substitutions, no publisher paths (asserted by the checker). Carries its own `name` + `front_man` per §2.1. |
| Runtime executes the network in the browser in JS | `/runtime/engine.js` + `validate.js`, `llm.js`, `byok.js`, `consent.js`, `peer.js`, `mcp.js`, `trace.js`, wired by `/app.js`. |
| UI for users or agents to interact | `/index.html`: chat, teach form, stays/bookings, peers, trace, settings, one-click guided demo. Agents use the manifest + network files directly. |
| BYOK LLM settings UI; host never pays | Settings tab: provider presets, custom URL/model/key, save/delete, all in origin-scoped `localStorage`. No publisher key exists anywhere in the repo. Mock demo router covers keyless use. |
| `links.json` peer bindings | `/links.json` maps `tidewhistle_guesthouse` → `./peers/tidewhistle/tidewhistle_guesthouse`. Runtime overrides live in browser storage only. |
| CORS on public artefacts | `/_headers` (Cloudflare Pages/Netlify) + `/.htaccess` (Apache) send `Access-Control-Allow-Origin: *` on every manifest, network, links, agent-mcp and `.well-known` file. Verified header-by-header by the CLI. |
| HTTPS | Provided by the host in production (Cloudflare Pages default). Local dev uses the spec's loopback exception (`http://127.0.0.1`). |
| Explicit consent before third-party contact | `runtime/consent.js` + modal in `app.js`: origin, purpose and request preview before every cross-origin manifest fetch, MCP discovery/call and peer hop. `Allow once` / `Always (session)` / `Decline`, session-scoped, resettable. |
| Network interacts with its own site | 8 registered site actions (`site-actions.js`: prefs, search, draft/place/lookup/cancel booking) reading only `site-data.js`. |
| …and optionally other agentic sites | Peer protocol in `runtime/peer.js`: split peer URL → fetch base manifest → exact name match or fail (never substitute) → fetch + validate definition → run locally on the caller's router. Demonstrated against the built-in peer; any https URL works via the Peers tab. |

## Tenet-by-tenet notes

- **Portable representation (§2).** JSON serialization of the Neuro SAN data
  model: named agents, instructions, JSON-Schema invocation parameters,
  mixed tool refs (agents, `website_*` actions, peer names/URLs, MCP
  descriptors). `sly_data` allow-lists are deny-by-default; only
  `stay_request` may flow to `tidewhistle_guesthouse` (§2.1, §5).
- **Browser execution (§3).** Validate-before-run (duplicates, missing refs,
  bad front agent, unknown refs all fail closed with visible errors); bounded
  loop (max steps, depth 3, 4 remote hops, 120 s); no silent repeats;
  unknown-outcome reporting for writes; confirmations owned by the runtime,
  not the model (§3.1, §5). Peer networks inherit the caller's router and
  budgets; their router metadata is logged and ignored (§3.2).
- **Pluggable inference (§4).** BYOK to any OpenAI-compatible router;
  key attached only to router calls, scrubbed from the trace, never in URLs,
  prompts or peer requests; profiles deletable. Demo router `teach-mock-1`
  is declared in the manifest's `demo_router` block and labelled in the UI.
- **Interop checks (§6).** Two-agent networks on both sites; grounded reads
  via site actions + optional MCP client; cross-origin peer load with approval;
  router inheritance shown in the trace (`router: inherit` entries); private
  context absence visible in `sly_data` log rows; invalid network / cycle /
  over-budget / denied-origin each produce a visible, explicit error
  (exercised by the checker and the trace panel).

## Known limits (honest)

- Peer booking completes on the peer's own page (cross-site action transport
  is outside the MVP); Teach deep-links it from the peer reply.
- No publisher-funded default inference: a static page can't hide a key, and
  I'd rather ask for yours than pretend. The demo router keeps everything
  working without one.
- MCP client speaks Streamable HTTP JSON-RPC only, and no MCP server is
  configured by default — it's a second grounded-capability channel, not the
  primary one.
