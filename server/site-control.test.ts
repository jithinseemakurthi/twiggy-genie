import assert from "node:assert/strict";
import test from "node:test";
import { parseSiteCommand } from "./site-control.js";
import { interpret } from "./intent.js";

test("parseSiteCommand accurately routes panels, compound filters, cities, voice, menus, and rejects ordering queries", () => {
  const act = (q: string) => parseSiteCommand(q, "Bengaluru", 500);

  // Panels
  assert.deepEqual(
    (act("Open my orders") as any)?.uiAction,
    { type: "open_panel", panel: "orders" },
  );
  assert.deepEqual(
    (act("mere orders dikhao") as any)?.uiAction,
    { type: "open_panel", panel: "orders" },
  );
  assert.deepEqual(
    (act("view order history") as any)?.uiAction,
    { type: "open_panel", panel: "orders" },
  );
  assert.deepEqual(
    (act("open my cart") as any)?.uiAction,
    { type: "open_panel", panel: "cart" },
  );
  assert.deepEqual(
    (act("cart kholo") as any)?.uiAction,
    { type: "open_panel", panel: "cart" },
  );
  assert.deepEqual(
    (act("open allergies") as any)?.uiAction,
    { type: "open_panel", panel: "profile" },
  );
  assert.deepEqual(
    (act("edit preferences") as any)?.uiAction,
    { type: "open_panel", panel: "profile" },
  );
  assert.deepEqual(
    (act("open spending limit") as any)?.uiAction,
    { type: "open_panel", panel: "budget", budget: 500 },
  );
  assert.deepEqual(
    (act("budget badlo") as any)?.uiAction,
    { type: "open_panel", panel: "budget", budget: 500 },
  );
  assert.deepEqual(
    (act("start a party order") as any)?.uiAction,
    { type: "open_panel", panel: "group" },
  );
  assert.deepEqual(
    (act("group order shuru karo") as any)?.uiAction,
    { type: "open_panel", panel: "group" },
  );

  // Voice & navigation
  assert.deepEqual(
    (act("mute voice") as any)?.uiAction,
    { type: "voice", enabled: false },
  );
  assert.deepEqual(
    (act("awaz band karo") as any)?.uiAction,
    { type: "voice", enabled: false },
  );
  assert.deepEqual(
    (act("turn on spoken replies") as any)?.uiAction,
    { type: "voice", enabled: true },
  );
  assert.deepEqual(
    (act("back to home") as any)?.uiAction,
    { type: "home" },
  );
  assert.deepEqual(
    (act("scroll to top") as any)?.uiAction,
    { type: "scroll", target: "top" },
  );

  // City aliases (all 6 cities)
  const cities: [string, string][] = [
    ["switch to bangalore", "Bengaluru"],
    ["open blr", "Bengaluru"],
    ["change city to bombay", "Mumbai"],
    ["browse hyd", "Hyderabad"],
    ["switch to madras", "Chennai"],
    ["move to new delhi", "Delhi"],
    ["open poona", "Pune"],
  ];
  for (const [q, expected] of cities) {
    assert.deepEqual((act(q) as any)?.uiAction, { type: "city", city: expected }, q);
  }

  // Menus (including pre-searched dish inside menu!)
  assert.deepEqual(act("open menu of Chaat Hub 1"), {
    kind: "menu_lookup",
    venue: "chaat hub 1",
  });
  assert.deepEqual(act("search dosa in Chaat Hub 1"), {
    kind: "menu_lookup",
    menuSearch: "dosa",
    venue: "chaat hub 1",
  });
  assert.deepEqual(act("open Tadka Cafe 73 menu"), {
    kind: "menu_lookup",
    venue: "tadka cafe 73",
  });

  // Single & compound multi-filters
  assert.deepEqual((act("browse desserts") as any)?.uiAction, {
    type: "explore",
    cuisine: "Desserts",
  });
  assert.deepEqual((act("browse open top rated desserts") as any)?.uiAction, {
    type: "explore",
    cuisine: "Desserts",
    onlyOpen: true,
    sort: "Top rated",
  });
  assert.deepEqual((act("filter cheapest north indian") as any)?.uiAction, {
    type: "explore",
    cuisine: "North Indian",
    sort: "Lowest price",
  });
  assert.deepEqual((act("show my saved places") as any)?.uiAction, {
    type: "explore",
    savedOnly: true,
  });
  assert.deepEqual((act("reset all filters") as any)?.uiAction, {
    type: "explore",
    reset: true,
  });
  assert.deepEqual((act("sort restaurants by name") as any)?.uiAction, {
    type: "explore",
    sort: "Name",
  });
  assert.deepEqual((act("search open places for paneer") as any)?.uiAction, {
    type: "explore",
    search: "paneer",
    onlyOpen: true,
  });
  assert.deepEqual((act("sab restaurants dikhao") as any)?.uiAction, {
    type: "explore",
    reset: true,
  });

  // Negative safety guards: ordering, suggestions, nutrition MUST return null!
  const nonActions = [
    "order biryani",
    "suggest desserts under 300",
    "I want spicy chinese",
    "find me a cheap dosa",
    "compare paneer and chicken",
    "how many calories in dosa",
    "show me a veg meal",
    "does this contain peanuts",
    "add it to cart",
    "cancel my order",
    "review order",
    "gym se aya hun high prot meal",
    "like add those 2 in the cart",
    "Panner masala",
    "I want 2 panner masala with 2 pulka how much does it coastes",
  ];
  for (const q of nonActions) {
    assert.equal(act(q), null, `Should NOT hijack ordering/AI query: "${q}"`);
  }

  // Opening allergy settings must NOT trip unknown-allergen session lock,
  // while actual unknown allergen declarations MUST still trip it!
  assert.equal(interpret("open allergies").unknown, false);
  assert.equal(interpret("edit my allergy settings").unknown, false);
  assert.equal(interpret("open allergies, I am allergic to kiwi").unknown, true);
});
