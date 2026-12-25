import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { app } from "./app.js";
import { connect } from "./db.js";
import { seed } from "./import.js";

test("trained SmolLM2-135M-Instruct handles recommendations, interactive follow-ups, and refinements", async (t) => {
  if (!existsSync("data/cloud-replies/model_quantized.onnx"))
    return t.skip("cloud-replies model not downloaded");
  const before = process.env.GENIE_CLOUD_LOCAL_TEST;
  process.env.GENIE_CLOUD_LOCAL_TEST = "1";
  t.after(() => {
    if (before === undefined) delete process.env.GENIE_CLOUD_LOCAL_TEST;
    else process.env.GENIE_CLOUD_LOCAL_TEST = before;
  });

  const db = await connect(true);
  t.after(() => db.close());
  await seed(db);

  const server = app(db, true).listen(0, "127.0.0.1");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await once(server, "listening");

  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const { token } = await (
    await fetch(base + "/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        city: "Bengaluru",
        diet: "veg",
        allergens: ["peanut"],
        budget: 500,
      }),
    })
  ).json();

  let revision = 0;
  const say = async (message: string) => {
    const res = await fetch(base + "/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ message, revision }),
    });
    assert.equal(res.status, 200);
    const events = (await res.text())
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));
    const done = events.at(-1);
    assert.equal(done.type, "done");
    revision = done.revision;
    return done;
  };

  const suggestion = await say("Suggest a light dinner");
  assert.equal(suggestion.kind, "suggest");
  assert.equal(suggestion.source, "SmolLM2 135M · Trained");
  assert.equal(suggestion.offer.cloud, true);
  assert.equal(suggestion.offer.cloudAdapter, "twiggy-menu-v2");
  assert.match(suggestion.message, /dinner/i);
  assert(Array.isArray(suggestion.followUps) && suggestion.followUps.length >= 3);

  const spice = await say("How spicy is this?");
  assert.equal(spice.kind, "suggest");
  assert.equal(spice.source, "SmolLM2 135M · Trained");
  assert.match(spice.message, /spice level/i);

  const protein = await say("Kitna protein milega isme?");
  assert.equal(protein.kind, "suggest");
  assert.equal(protein.source, "SmolLM2 135M · Trained");
  assert.match(protein.message, /g protein/i);

  const compared = await say("Compare all three options");
  assert.equal(compared.kind, "suggest");
  assert.equal(compared.source, "SmolLM2 135M · Trained");
  assert.match(compared.message, /Pick 1/i);

  const allergens = await say("Does it contain peanuts?");
  assert.equal(allergens.kind, "suggest");
  assert.equal(allergens.source, "SmolLM2 135M · Trained");
  assert.match(allergens.message, /allergens|Catalog labels/i);

  const cart = await (
    await fetch(base + "/api/cart", {
      headers: { Authorization: "Bearer " + token },
    })
  ).json();
  assert.equal(cart.items.length, 0);

  const cheaper = await say("Something cheaper");
  assert.equal(cheaper.kind, "suggest");
  assert(cheaper.offer.price <= suggestion.offer.price);

  const proteinMeal = await say("Like I want an high protein meal");
  assert.equal(proteinMeal.kind, "suggest");
  assert.doesNotMatch(
    proteinMeal.offer.name,
    /\b(idli|dosa|upma|medu vada|vada pav|pani puri|dabeli|bhel puri)\b/i,
  );

  // Asking for a top chicken dish after a veg suggestion must trigger diet switch, never reuse the veg pick.
  const chickenSwitch = await say("Give me some top dish in chicken");
  assert.equal(chickenSwitch.kind, "clarify");
  assert.match(chickenSwitch.message, /vegetarian|non-veg/i);
  assert.doesNotMatch(chickenSwitch.message, /\b(dabeli|idli|dosa)\b/i);
});

test("high-protein meal and top chicken dish select proper meals", async (t) => {
  const before = process.env.GENIE_CLOUD_LOCAL_TEST;
  process.env.GENIE_CLOUD_LOCAL_TEST = "1";
  t.after(() => {
    if (before === undefined) delete process.env.GENIE_CLOUD_LOCAL_TEST;
    else process.env.GENIE_CLOUD_LOCAL_TEST = before;
  });

  const db = await connect(true);
  t.after(() => db.close());
  await seed(db);
  const server = app(db, true).listen(0, "127.0.0.1");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const { token } = await (
    await fetch(base + "/api/eval/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        city: "Bengaluru",
        diet: "nonveg",
        allergens: [],
        budget: 600,
      }),
    })
  ).json();

  let revision = 0;
  const say = async (message: string) => {
    const res = await fetch(base + "/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + token,
      },
      body: JSON.stringify({ message, revision }),
    });
    const events = (await res.text())
      .split("\n")
      .filter((line) => line.startsWith("data: "))
      .map((line) => JSON.parse(line.slice(6)));
    const done = events.at(-1);
    revision = done.revision;
    return done;
  };

  const meal = await say("Suggest a meal");
  assert.equal(meal.kind, "suggest");
  assert.doesNotMatch(
    meal.offer.name,
    /\b(idli|dosa|upma|medu vada|vada pav|pani puri|dabeli|bhel puri)\b/i,
  );

  const highProtein = await say("Like I want an high protein meal");
  assert.equal(highProtein.kind, "suggest");
  assert.match(
    highProtein.offer.name,
    /grilled chicken bowl|chettinad chicken|kung pao chicken|fish fry|chicken biryani|paneer tikka salad/i,
  );

  const topChicken = await say("Give me some top dish in chicken");
  assert.equal(topChicken.kind, "suggest");
  assert.match(topChicken.offer.name, /chicken/i);
  assert.equal(topChicken.offer.diet, "nonveg");

  // Broad food requests should interactively ask for the style (curry, biryani, bowl, snack, seafood) first.
  const styleAsk = await say("Like I want an high protien non veg food");
  assert.equal(styleAsk.kind, "clarify");
  assert.match(styleAsk.message, /curry/i);
  assert.match(styleAsk.message, /biryani/i);
  assert(Array.isArray(styleAsk.followUps) && styleAsk.followUps.length >= 4);

  const curryPick = await say("curry");
  assert.equal(curryPick.kind, "suggest");
  assert.match(curryPick.offer.name, /butter chicken|chettinad chicken/i);
  assert.equal(curryPick.offer.diet, "nonveg");

  // Typos in requests and follow-ups should still work seamlessly.
  const typoAsk = await say("is it spciy?");
  assert.equal(typoAsk.kind, "suggest");
  assert.match(typoAsk.message, /spice level/i);

  const typoBudget = await say("does this fit my bduget?");
  assert.equal(typoBudget.kind, "suggest");
  assert.match(typoBudget.message, /₹/);
});

test("spellcheck handles food/follow-up typos without altering unknown allergens or venues", async () => {
  const { fixTypos } = await import("./spellcheck.js");
  assert.equal(fixTypos("high protien chiken curyr"), "high protein chicken curry");
  assert.equal(fixTypos("sugegst bryiani under 300"), "suggest biryani under 300");
  assert.equal(fixTypos("comapre clories and bduget"), "compare calories and budget");
  assert.equal(fixTypos("sanck or sald"), "snack or salad");
  assert.equal(fixTypos("i am alergic to celery"), "i am allergic to celery");
  assert.equal(fixTypos("i have a kiwi alergy"), "i have a kiwi allergy");
  assert.equal(fixTypos("order from Dosa Junction 7"), "order from Dosa Junction 7");
});
