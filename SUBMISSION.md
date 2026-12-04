# SUBMISSION — Teach: the booking assistant you teach (Devpost write-up)

## Tagline

A teachable personal booking assistant on the open agentic web: it learns your
tastes in your browser, compares stays, asks peer guesthouses with your approval,
and books — no accounts, no tracking, no server.

## Inspiration

Booking sites remember everything about you on *their* servers and share it with
who knows who. I wanted the opposite: an assistant I teach once — budget, dog,
step-free, breakfast — that keeps it on my device, does the ringing around for
me across independent agentic sites, and asks before every call it makes on my
behalf. The open agentic web spec makes that possible without anyone's platform.

## What it does

- **Teach it.** Type tastes in chat ("under $130, I bring my dog") or use the
  Teach tab. Everything is stored only in your browser.
- **Compare.** It searches its own stays and ranks them against what you taught
  it, ruling out dealbreakers in plain words.
- **Ask around.** It loads peer guesthouse networks (a built-in Tidewhistle
  demo peer ships in the repo; add any URL in the Peers tab) and runs them in
  your browser on your router — after a consent card names the origin and the
  purpose. Your key never goes to the peer; only a `stay_request` summary may,
  and the trace panel shows exactly that.
- **Book.** It drafts first, then places the booking only after your explicit
  confirmation, and reads back the code. Timeouts report unknown outcomes,
  never fake successes.
- **No key? No problem.** The guided demo runs the full flow — teach, search,
  peer consent, rank, draft, confirm, booked — in about 90 seconds with zero
  setup. Add a key in settings any time to run the identical network on your
  own model (OpenAI, OpenRouter, Otari, Ollama, or anything OpenAI-compatible).

## How it meets the challenge

- **Conformance (stage one):** public manifest, resolved data-only networks,
  browser runtime, BYOK UI, `links.json`, CORS headers, HTTPS-by-host, consent
  before third-party contact — mapped file-by-file in `CONFORMANCE.md` and
  verified by the repo's own checker (`node tools/check-site.mjs <url>`,
  13/13 PASS, plus a browser edition at `/checker/`).
- **Technological implementation:** a from-scratch runtime (validation,
  agent loop with delegation, OpenAI-compatible + deterministic routers,
  peer-protocol loader with exact-name matching, MCP client, deny-by-default
  private context, budgets, fail-closed errors, redacted trace) — no copied
  reference runtime.
- **Design:** a complete product, not a demo: five working tabs, empty states,
  guided demo, responsive layout, and a real booking ledger you can look up
  and cancel from.
- **Potential impact:** the checker tool (CLI + page) is open source in the
  same repo for anyone to validate their own site; the runtime is small enough
  to read in an evening and reuse.
- **Idea:** preferences as taught, on-device facts that any agent network can
  use — portability without surveillance.

## Built with

Plain HTML/CSS/JavaScript (ES modules, no framework, no build step, no
dependencies), served as static files. OpenAI-compatible chat-completions APIs
(BYOK), the Neuro SAN HOCON data model (JSON serialization), `localStorage`
for the personal ledger.

## Links

- Live site: https://thomasconway01.github.io/teach-agentic-web/
- Demo video (under 2 min, narrated by me): <paste YouTube URL here>
- Screenshots: attached (see `SCREENSHOTS.md` for the list)

## Checker log (my own site, local)

```text
PASS  agent-manifest.json is public JSON - CORS: *
PASS  agent-manifest.json sends Access-Control-Allow-Origin: *
PASS  manifest names network(s) with front_man and hocon - 1 network(s)
PASS  links.json is a peer-link map - CORS: *
PASS  agent-mcp.json is public - CORS: *
PASS  .well-known/teach.json is public - CORS: *
PASS  .well-known/teach-agent.json is public - CORS: *
PASS  network teach_booking definition is public - ./teach_booking.network.json (CORS: *)
PASS  network teach_booking validates (front agent, refs, schemas) - 2 agent(s)
PASS  network teach_booking is resolved and data-only - no includes or substitutions
PASS  manifest front_man matches network
      (checker auto-approves contact with http://127.0.0.1:8137; browsers must ask the visitor)
PASS  peer "tidewhistle_guesthouse" loads (manifest exact match + valid network)
PASS  network tidewhistle_guesthouse is resolved and data-only - no includes or substitutions

All checks passed.
```
