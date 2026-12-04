// Written by Thomas Conway.
// peer-actions.js - the Tidewhistle demo peer's only site action: a read of
// its published room facts. Peer networks loaded by a caller get no site
// tools, so this action serves the peer's own booking page, not callers.

export const catalog = [
  {
    name: "website_get_room_facts",
    description: "Read the guesthouse's published room facts.",
    effect: "read",
    schema: { type: "object", properties: {} },
    handler: async () => ({
      ok: true,
      text: "Lantern Room $120/night (dogs yes, step-free yes). Garden Room $95/night (dogs yes, step-free no). Attic Suite $150/night (dogs no, step-free no). Breakfast +$12 unless included. Check-in 4pm-8pm. Booked out 24 Dec 2026 - 2 Jan 2027.",
    }),
  },
];
