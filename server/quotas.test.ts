import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { app } from "./app.js";
import { connect } from "./db.js";
import { seed } from "./import.js";

test("two HTTP instances share production quotas and serve recommendations offline", async (t) => {
  const db = await connect(true);
  t.after(() => db.close());
  await seed(db);
  const original = { ...process.env };
  t.after(() => {
    process.env = original;
  });
  Object.assign(process.env, {
    NODE_ENV: "production",
    VERCEL: "1",
    DATABASE_URL: "isolated",
    SUPABASE_URL: "https://xdshwefkglaiflaqgaoq.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "mock",
    GENIE_EDGE_TOKEN: "mock",
    NVIDIA_API_KEY: "mock",
  });
  // Only demo sessions exist in this fixture. No provider account should be trusted.
  await db.query(
    "create function twiggy.session_active(text) returns boolean language sql as 'select false'",
  );
  const bases: string[] = [];
  for (let i = 0; i < 2; i++) {
    const server = app(db).listen(0, "127.0.0.1");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    await once(server, "listening");
    bases.push("http://127.0.0.1:" + (server.address() as AddressInfo).port);
  }
  const send = globalThis.fetch;
  const external = t.mock.method(globalThis, "fetch", async () => {
    throw Error("Outbound requests disabled for test");
  });
  let n = 0;
  const request = (
    path: string,
    body?: object,
    cookie = "",
    ip = "192.0.2.1",
  ) =>
    send(bases[n++ % 2] + path, {
      method: body ? "POST" : "GET",
      headers: {
        cookie,
        "content-type": "application/json",
        "x-vercel-forwarded-for": ip,
      },
      body: JSON.stringify(body),
    });
  const burst = async (
    size: number,
    fn: () => Promise<Response>,
    ok: number,
    limit: number,
  ) => {
    const codes = await Promise.all(
      Array.from({ length: size }, async () => {
        const r = await fn();
        await r.text();
        return r.status;
      }),
    );
    assert.equal(
      codes.filter((c) => c === ok).length,
      limit,
      JSON.stringify(codes),
    );
    assert.equal(codes.filter((c) => c === 429).length, size - limit);
  };
  const profile = {
    city: "Bengaluru",
    diet: "veg",
    allergens: [],
    budget: 900,
  };
  const demo = await request("/api/demo", profile);
  assert.equal(demo.status, 200);
  const cookie = demo.headers.get("set-cookie")!.split(";")[0];
  const chat = await request(
    "/api/chat",
    { message: "suggest a masala dosa", revision: 0 },
    cookie,
  );
  const stream = await chat.text();
  assert.match(stream, /"kind":"suggest"/);
  assert.match(stream, /"model":true/);
  assert.doesNotMatch(stream, /nemotron|gte-small/i);
  assert.equal(external.mock.callCount(), 0);
  await burst(12, () => request("/api/demo", profile), 200, 4);
  const second = await request("/api/demo", profile, "", "192.0.2.2");
  assert.equal(second.status, 200);
  const other = second.headers.get("set-cookie")!.split(";")[0];
  // Count invalid requests too. They exercise admission without running tools.
  await burst(20, () => request("/api/chat", {}, cookie), 400, 11);
  assert.equal((await request("/api/chat", {}, other)).status, 400);
  await db.query(
    "update twiggy.quotas set expires=now() where expires<now()+interval '2 minutes'",
  );
  await burst(13, () => request("/api/chat", {}, cookie), 400, 8);
  await burst(10, () => request("/api/group", {}, cookie), 400, 4);
  await burst(
    12,
    () => request("/api/stream/" + randomUUID(), undefined, cookie),
    404,
    8,
  );
  await burst(75, () => request("/api/cart", {}, cookie), 400, 60);
  await burst(36, () => request("/api/login", {}), 400, 30);
  await burst(
    66,
    () => request("/api/health", undefined, "", "192.0.2.3"),
    200,
    66,
  );
  for (let i = 0; i < 4; i++)
    await burst(
      55,
      () => request("/api/health", undefined, "", "192.0.2.3"),
      200,
      55,
    );
  await burst(
    25,
    () => request("/api/health", undefined, "", "192.0.2.3"),
    200,
    14,
  );
  // Start one below each shared ceiling, then let two different clients race for the last slot.
  const { take } = await import("./quotas.js");
  for (const [key, limit] of [
    ["demo-global", 60],
    ["demo-chat", 240],
  ] as const) {
    await db.query("delete from twiggy.quotas");
    for (let i = 1; i < limit; i++)
      assert.equal(await take(db, [key, limit, 3600]), true);
    const clients = [cookie, other];
    const codes = await Promise.all(
      clients.map(async (session, i) => {
        const r =
          key === "demo-global"
            ? await request("/api/demo", profile, "", "192.0.2." + (i + 1))
            : await request("/api/chat", {}, session, "192.0.2." + (i + 1));
        await r.text();
        return r.status;
      }),
    );
    assert.deepEqual(codes.sort(), [key === "demo-global" ? 200 : 400, 429]);
  }
  assert.equal(external.mock.callCount(), 0);
});

test("signup and resend share a global ceiling and a per-address cooldown", async (t) => {
  const db = await connect(true);
  t.after(() => db.close());
  await seed(db);
  const { take, verificationLimits } = await import("./quotas.js");
  const attempt = async (n: number, resend: boolean, address = String(n)) => {
    for (const limit of verificationLimits(
      "test-" + n,
      address + "@example.test",
      resend,
    ))
      if (!(await take(db, limit))) return false;
    return true;
  };
  assert(await attempt(1, false));
  assert.equal(await attempt(2, true, "1"), false);
  const results = await Promise.all(
    Array.from({ length: 12 }, (_, i) => attempt(i + 3, i % 2 === 0)),
  );
  assert.equal(results.filter(Boolean).length, 9);
});
