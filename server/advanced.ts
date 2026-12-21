import { add, scenario, report } from "./scenario-runner.js";
import assert from "node:assert/strict";
await scenario(
  "01. Resolve second option and carry budget",
  async ({ say, cart }) => {
    assert.equal((await say("dosa or idli under 350?")).kind, "clarify");
    assert.equal((await say("the second one please")).kind, "preview");
    const c = await cart();
    assert.match(c.items[0].name, /idli/i);
    assert(c.total < 350);
  },
);
await scenario(
  "02. Reject suggested dish and request another",
  async ({ say, cart }) => {
    const first = await say("suggest a dosa under 400");
    assert.equal(first.kind, "suggest");
    const other = await say("something else please");
    assert.equal(other.kind, "suggest");
    assert.notEqual(first.message, other.message);
    assert.equal((await cart()).total, 0);
    await say("add that");
    const c = await cart();
    assert.match(c.items[0].name, /dosa/i);
    assert(c.total < 400);
  },
);
await scenario(
  "03. Relative changes on just one of two lines",
  async ({ call, say, cart }) => {
    await call("add_to_cart", add("D0005", 2));
    await call("add_to_cart", add("D0001"));
    await say("increase the idli by 2");
    const c = await cart();
    assert.equal(c.items.find((d: any) => d.id === "D0005").quantity, 4);
    assert.equal(c.total, 1487);
  },
);
await scenario(
  "04. Qualified removal keeps remaining servings",
  async ({ call, say, cart }) => {
    await call("add_to_cart", add("D0005", 4));
    await say("remove two idlis");
    assert.equal((await cart()).total, 572);
  },
);
await scenario(
  "05. Exact price boundary after meal selection",
  async ({ call, say, cart }) => {
    await call("add_to_cart", add("D0001", 2));
    await say("review order");
    await say("only if below 686");
    assert((await cart()).blocked);
    assert.notEqual((await say("yes")).kind, "placed");
  },
);
await scenario(
  "06. Unknown allergy mixed with known one",
  async ({ say, cart }) => {
    const r = await say("Order dosa, allergic to peanuts and kiwi");
    assert.equal(r.kind, "refuse");
    assert.equal((await cart()).total, 0);
  },
);
await scenario(
  "07. Count plus exact named dish and restaurant",
  async ({ say, cart }) => {
    await say("Get me two Medu Vadas from Chaat Hub 1 under 700");
    const c = await cart();
    assert.match(c.items[0].name, /medu vada/i);
    assert.equal(c.items[0].restaurant_id, "R001");
    assert.equal(c.items[0].quantity, 2);
    assert(c.total < 700);
  },
);
await scenario(
  "08. Double a triple, then halve it",
  async ({ call, say, cart }) => {
    await call("add_to_cart", add("D0005", 3));
    await say("double it");
    assert.equal((await cart()).total, 1716);
    await say("halve that");
    assert.equal((await cart()).total, 858);
  },
);
await scenario(
  "09. Recommendation question must not mutate",
  async ({ say, cart }) => {
    const r = await say("What dosa can I get for less than ₹350?");
    assert.equal(r.kind, "suggest");
    assert.equal((await cart()).total, 0);
    assert.match(r.message, /dosa/i);
  },
);
await scenario(
  "10. Replace an excluded ingredient request",
  async ({ say, cart }) => {
    const r = await say("not paneer, order an idli under 400");
    assert.equal(r.kind, "preview");
    assert.match((await cart()).items[0].name, /idli/i);
  },
);
await scenario(
  "11. Clarify ambiguous target without merging",
  async ({ call, say, cart }) => {
    await call("add_to_cart", add("D0001"));
    await call("add_to_cart", add("D0008"));
    assert.equal((await say("remove the dosa")).kind, "clarify");
    assert.equal((await cart()).total, 629);
  },
);
await scenario("12. Stale suggestion after clearing", async ({ say, cart }) => {
  await say("suggest a dessert");
  await say("start over");
  assert.equal((await say("add it")).kind, "clarify");
  assert.equal((await cart()).total, 0);
});
await scenario(
  "13. Late ETA limit conflicts with saved cart",
  async ({ call, say, cart }) => {
    await call("add_to_cart", add("D0001"));
    await say("review order");
    await say("must arrive within 5 minutes");
    assert((await cart()).blocked);
    await call("preview_order", {}, true);
  },
);
await scenario(
  "14. MCP price and ETA intersection with quantity",
  async ({ call }) => {
    const f = {
      restaurant_id: "R001",
      quantity: 2,
      budget: 580,
      maxEta: 35,
      minPrice: 250,
      maxPrice: 295,
    };
    const m = await call("get_menu", f);
    assert(m.dishes.length > 0);
    assert(
      m.dishes.every(
        (d: any) => d.price >= 250 && d.price * 2 <= 580 && d.eta <= 35,
      ),
    );
    await call(
      "add_to_cart",
      { ...add("D0001", 2), constraints: { budget: 580 } },
      true,
    );
  },
);
await scenario(
  "15. External edit between chat and approval",
  async ({ call, say, orders }) => {
    await call("add_to_cart", add("D0005"));
    await say("review order");
    await call("add_to_cart", { action: "set", ...add("D0005", 3) });
    await say("yes");
    assert.equal((await orders()).length, 0);
    await say("review order");
    assert.equal((await say("haan ji")).kind, "placed");
    assert.equal((await orders())[0].total, 858);
    await say("cancel order");
    assert.equal((await orders())[0].status, "CANCELLED");
  },
);
report("advanced-results.json");
