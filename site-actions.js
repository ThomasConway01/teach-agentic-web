// Written by Thomas Conway.
// site-actions.js - Teach's registered site actions. Each entry gives the
// runtime its name, purpose, JSON Schema, effect classification and
// handler (spec 3.1 "Handle local site actions"). Reads run silently,
// writes return receipts, irreversible writes are confirmed by the page
// before they run. Availability and prices come only from site-data.js.

import { STAYS, BLACKOUT } from "./site-data.js";

const PREFS_KEY = "teach.prefs.v1";
const DRAFT_KEY = "teach.draft.v1";
const BOOKINGS_KEY = "teach.bookings.v1";

// Visitor preferences live only in this browser's localStorage.
export function loadPrefs() {
  try { return JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"); }
  catch { return {}; }
}

export function storePrefs(patch) {
  const next = { ...loadPrefs(), ...patch };
  localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  return next;
}

export function clearPrefs() {
  localStorage.removeItem(PREFS_KEY);
}

function loadBookings() {
  try { return JSON.parse(localStorage.getItem(BOOKINGS_KEY) || "[]"); }
  catch { return []; }
}

function nightsOf(prefs, args) {
  if (Number.isFinite(args?.nights) && args.nights > 0) return Math.min(30, Math.floor(args.nights));
  return 2;
}

function fittingStays(prefs) {
  return STAYS.filter((s) => {
    if (prefs.budget_max && s.price > prefs.budget_max) return false;
    if (prefs.pets === "dog" && !s.dogs) return false;
    if (prefs.access === "step-free" && !s.stepFree) return false;
    return true;
  });
}

function stayText(s, nights) {
  const total = nights * s.price;
  return `${s.name} - $${s.price}/night, $${total} for ${nights} nights. Sleeps ${s.sleeps}. Dogs ${s.dogs ? "welcome" : "not allowed"}. ${s.stepFree ? "Step-free." : "Not step-free."} ${s.blurb}`;
}

// The catalog the engine validates calls against and shows to the model.
export const catalog = [
  {
    name: "website_get_preferences",
    description: "Read what the visitor has taught Teach so far (budget, dates, party, pets, access, food, dealbreakers).",
    effect: "read",
    schema: { type: "object", properties: {} },
    handler: async () => {
      const p = loadPrefs();
      const keys = Object.keys(p);
      return { ok: true, text: keys.length ? `Taught preferences: ${JSON.stringify(p)}.` : "No preferences taught yet." };
    },
  },
  {
    name: "website_save_preferences",
    description: "Remember taught preferences on this device. Merges the given fields into the stored profile.",
    effect: "write",
    schema: {
      type: "object",
      properties: {
        preferences: { type: "object", description: "Preference fields such as budget_max, party, dates, pets, access, food, quiet, dealbreakers." },
      },
      required: ["preferences"],
    },
    handler: async (args) => {
      const next = storePrefs(args.preferences || {});
      return { ok: true, text: `Saved: ${JSON.stringify(next)}. Stored only in this browser.` };
    },
  },
  {
    name: "website_search_stays",
    description: "Search Teach's own stay listings. Results are filtered by taught preferences unless the call gives explicit filters.",
    effect: "read",
    schema: {
      type: "object",
      properties: {
        max_price: { type: "number" }, dogs: { type: "boolean" }, step_free: { type: "boolean" }, guests: { type: "number" },
      },
    },
    handler: async (args, ctx) => {
      const prefs = { ...loadPrefs(), ...(ctx?.prefs || {}) };
      const max = args.max_price ?? prefs.budget_max;
      const needDogs = args.dogs ?? (prefs.pets === "dog");
      const needStepFree = args.step_free ?? (prefs.access === "step-free");
      const nights = nightsOf(prefs, args);
      const stays = STAYS.filter((s) => {
        if (max && s.price > max) return false;
        if (needDogs && !s.dogs) return false;
        if (needStepFree && !s.stepFree) return false;
        if (args.guests && s.sleeps < args.guests) return false;
        return true;
      });
      if (!stays.length) return { ok: true, stays, text: "No stays on this site match. Try the guesthouse peer." };
      return {
        ok: true, stays,
        text: `Matching stays (${BLACKOUT.note} ${BLACKOUT.from} to ${BLACKOUT.to}):\n` + stays.map((s) => `- ${stayText(s, nights)}`).join("\n"),
      };
    },
  },
  {
    name: "website_draft_booking",
    description: "Draft (but do not place) a booking for a fitting stay. Returns a draft with the total for review.",
    effect: "write",
    schema: {
      type: "object",
      properties: {
        stay: { type: "string", description: "Stay name, stay id, or 'cheapest fitting stay'." },
        nights: { type: "number" },
        dates: { type: "string", description: "Arrival dates in plain words." },
      },
    },
    handler: async (args, ctx) => {
      const prefs = { ...loadPrefs(), ...(ctx?.prefs || {}) };
      const options = fittingStays(prefs).sort((a, b) => a.price - b.price);
      if (!options.length) return { ok: false, reason: "nothing fitting to draft", text: "Nothing fits the taught preferences, so there is nothing to draft." };
      const want = String(args.stay || "cheapest fitting stay").toLowerCase();
      const stay = options.find((s) => s.name.toLowerCase().includes(want) || s.id === want) || options[0];
      const nights = nightsOf(prefs, args);
      const draft = {
        id: `draft-${Date.now().toString(36)}`, stayId: stay.id, stayName: stay.name,
        nights, dates: args.dates || prefs.dates || "flexible", party: prefs.party || "2 guests",
        total: nights * stay.price, currency: stay.currency,
      };
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
      return { ok: true, draft, text: `Draft ${draft.id}: ${stay.name}, ${nights} nights (${draft.dates}), ${draft.party}, total $${draft.total}. Confirm exact stay, dates and total before booking.` };
    },
  },
  {
    name: "website_place_booking",
    description: "Place the current draft booking. Irreversible: the page confirms first. Returns the booking code.",
    effect: "irreversible",
    schema: { type: "object", properties: {} },
    handler: async () => {
      let draft;
      try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); }
      catch { draft = null; }
      if (!draft) return { ok: false, reason: "no draft", text: "There is no draft booking to place. Draft one first." };
      const code = `TEA-${Date.now().toString(36).slice(-4).toUpperCase()}`;
      const booking = { ...draft, code, status: "confirmed", placedAt: new Date().toISOString() };
      const all = loadBookings();
      all.push(booking);
      localStorage.setItem(BOOKINGS_KEY, JSON.stringify(all));
      localStorage.removeItem(DRAFT_KEY);
      return { ok: true, booking, text: `Booked ${draft.stayName} for ${draft.nights} nights (${draft.dates}), total $${draft.total}. Booking code ${code}. Free cancellation within 7 days of arrival.` };
    },
  },
  {
    name: "website_lookup_booking",
    description: "Look up a Teach booking by its code.",
    effect: "read",
    schema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
    handler: async (args) => {
      const found = loadBookings().find((b) => b.code === String(args.code).toUpperCase());
      if (!found) return { ok: false, reason: "unknown code", text: `No booking with code ${args.code}.` };
      return { ok: true, text: `Booking ${found.code}: ${found.stayName}, ${found.nights} nights, $${found.total}, status ${found.status}.` };
    },
  },
  {
    name: "website_cancel_booking",
    description: "Cancel a Teach booking by its code. Irreversible: the page confirms first.",
    effect: "irreversible",
    schema: { type: "object", properties: { code: { type: "string" } }, required: ["code"] },
    handler: async (args) => {
      const all = loadBookings();
      const i = all.findIndex((b) => b.code === String(args.code).toUpperCase());
      if (i < 0) return { ok: false, reason: "unknown code", text: `No booking with code ${args.code}, so nothing was cancelled.` };
      all[i].status = "cancelled";
      localStorage.setItem(BOOKINGS_KEY, JSON.stringify(all));
      return { ok: true, text: `Booking ${all[i].code} is cancelled. No charge was made.` };
    },
  },
];
