import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const base = process.argv[2];
if (!base?.startsWith("https://"))
  throw Error("Supply the HTTPS deployment URL");
async function request(
  path: string,
  body?: object,
  token?: string,
  expected = 200,
) {
  const r = await fetch(new URL("/api/" + path, base), {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Cookie: token } : {}),
    },
    body: JSON.stringify(body),
  });
  console.log(path, r.status);
  assert.equal(r.status, expected);
  if (path === "demo")
    return { token: r.headers.get("set-cookie")?.split(";")[0] };
  return r.json().catch(() => null);
}
const health = await request("health");
assert.equal(health.auth, "supabase");
assert.equal(health.restaurants, 120);
assert.equal((await request("restaurants?city=Bengaluru")).length, 20);
assert.equal((await request("menu/R001")).length, 25);
const profile = {
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  budget: 500,
};
const a = (await request("demo", profile)).token;
const b = (await request("demo", profile)).token;
assert.ok(a && b && a !== b);
const first = await request("me", undefined, a);
await request(
  "profile",
  {
    ...profile,
    budget: 300,
    address: "Demo block 7",
    diet: "jain",
    allergens: ["gluten"],
  },
  a,
);
const second = await request("me", undefined, b);
assert.notEqual(first.id, second.id);
assert.equal(second.profile.budget, 500);
const saved = (await request("me", undefined, a)).profile;
assert.equal(saved.budget, 300);
assert.equal(saved.address, "Demo block 7");
assert.equal(saved.diet, "jain");
assert.deepEqual(saved.allergens, ["gluten"]);
assert.notEqual(second.profile.address, saved.address);
for (const t of [a, b]) {
  await request("logout", {}, t);
  await request("me", undefined, t, 401);
}
await request(
  "login",
  { email: randomUUID() + "@example.org", password: randomUUID() },
  undefined,
  401,
);
console.log("Production smoke tests passed");
