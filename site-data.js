// Written by Thomas Conway.
// site-data.js - Teach's own stay listings and availability rules.
// The search action reads only this file, so answers stay grounded.

export const STAYS = [
  {
    id: "harbour-loft",
    name: "Harbour Loft, Marrow Point",
    price: 140,
    currency: "USD",
    sleeps: 2,
    dogs: true,
    stepFree: true,
    breakfast: true,
    quiet: true,
    blurb: "A quiet step-free loft above the harbour with breakfast included.",
  },
  {
    id: "fern-cottage",
    name: "Fern Cottage",
    price: 110,
    currency: "USD",
    sleeps: 4,
    dogs: true,
    stepFree: false,
    breakfast: false,
    quiet: true,
    blurb: "A cosy cottage up a flight of steps; breakfast not included.",
  },
  {
    id: "cliff-view-cabin",
    name: "Cliff View Cabin",
    price: 165,
    currency: "USD",
    sleeps: 2,
    dogs: false,
    stepFree: true,
    breakfast: true,
    quiet: false,
    blurb: "Step-free cabin with big views; weekend gulls included, dogs not.",
  },
];

// Fully booked period, shared honestly instead of inventing availability.
export const BLACKOUT = { from: "2026-12-24", to: "2027-01-02", note: "fully booked over the holidays" };

// True when a YYYY-MM-DD date string falls inside the blackout.
export function isBlackout(isoDate) {
  return isoDate >= BLACKOUT.from && isoDate <= BLACKOUT.to;
}
