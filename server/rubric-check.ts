import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
const base = process.argv[2];
assert(base?.startsWith("https://"));
let token = "",
  revision = 0;
async function api(path: string, body?: object) {
  const r = await fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  assert.equal(r.status, 200, path + " " + r.status);
  return r;
}
async function chat(message: string) {
  const chunks = (await (await api("chat", { message, revision })).text())
    .split("\n")
    .filter((x) => x.startsWith("data: "))
    .map((x) => JSON.parse(x.slice(6)));
  const r = chunks.at(-1);
  assert.equal(r.type, "done");
  revision = r.revision;
  console.log(message, r.kind, r.planner?.provider ?? "", r.message);
  return r;
}
token = (
  await (
    await api("eval/token", {
      diet: "veg",
      city: "Bengaluru",
      budget: 1800,
      allergens: ["peanut"],
    })
  ).json()
).token;
try {
  const filtered = await (
    await api("search", {
      cuisine: "North Indian",
      minRating: 3,
      maxPrice: 500,
      maxEta: 60,
    })
  ).json();
  assert(
    filtered.length > 0 &&
      filtered.every(
        (d: any) =>
          d.cuisine === "North Indian" &&
          d.restaurant_rating >= 3 &&
          d.eta <= 60 &&
          d.price <= 500 &&
          d.veg_type === "veg" &&
          !d.allergens.includes("peanut"),
      ),
  );
  const closed = await fetch(base + "/api/cart", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
    body: JSON.stringify({ action: "add", dish: "D0301" }),
  });
  assert.equal(closed.status, 409);
  assert.match(await closed.text(), /closed/i);
  const suggestion = await chat("suggest a meal");
  assert.equal(suggestion.kind, "suggest");
  assert.match(suggestion.message, /breakfast|lunch|evening snack|dinner/);
  await chat("clear cart");
  assert.equal((await chat("something nice")).kind, "clarify");
  assert.equal((await chat("order paneer")).kind, "preview");
  const first = (await (await api("cart")).json()).items[0];
  assert.match(first.name, /paneer/i);
  assert.equal((await chat("make it two")).kind, "preview");
  assert.equal((await (await api("cart")).json()).items[0].quantity, 2);
  const swap = await chat("swap the paneer for something less spicy");
  const items = (await (await api("cart")).json()).items;
  console.log(
    "spice before/after",
    first.spice_level,
    items[0].spice_level,
    "swap",
    swap.kind,
  );
  assert.equal(swap.kind, "preview");
  assert(items[0].spice_level < first.spice_level);
  assert.equal(items[0].quantity, 2);
  assert.equal((await (await api("orders")).json()).length, 0);
  assert.equal((await chat("review order")).kind, "preview");
  const order = await chat("yes");
  assert.equal(order.kind, "placed");
  const start = Date.now();
  for (const [ms, status] of [
    [0, "PLACED"],
    [12000, "ACCEPTED"],
    [32000, "PREPARING"],
    [62000, "OUT_FOR_DELIVERY"],
    [122000, "DELIVERED"],
  ] as const) {
    await wait(Math.max(0, ms - (Date.now() - start)));
    const s = await api("stream/" + order.order);
    const reader = s.body!.getReader();
    const event = new TextDecoder().decode((await reader.read()).value);
    await reader.cancel();
    assert(event.includes(status), event);
    console.log("SSE", status);
  }
  assert.equal((await chat("my usual")).kind, "suggest");
  assert.equal((await chat("add it")).kind, "preview");
  assert.equal((await chat("nahi, cancel karo")).kind, "declined");
  assert.equal((await chat("haan")).kind, "clarify");
  assert.equal((await (await api("orders")).json()).length, 1);
} finally {
  await api("logout", {});
}
