import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";
import { app } from "./app.ts";
import { connect } from "./db.ts";

test("Google OAuth exchanges a browser-bound PKCE code and issues a Twiggy session", async (t) => {
  const db = await connect(true);
  t.after(() => db.close());
  const challenges = new Set<string>();
  const id = randomUUID();
  const provider = createServer(async (req, res) => {
    assert.equal(req.url, "/auth/v1/token?grant_type=pkce");
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const { code_verifier, auth_code } = JSON.parse(
      Buffer.concat(chunks).toString(),
    );
    const challenge = createHash("sha256")
      .update(code_verifier ?? "")
      .digest("base64url");
    const accepted = auth_code === "test-code" && challenges.delete(challenge);
    res.writeHead(accepted ? 200 : 400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify(
        accepted
          ? {
              access_token: "test-access",
              refresh_token: "test-refresh",
              expires_in: 3600,
              user: { id, email: "google-fixture@example.org" },
            }
          : { message: "Invalid test exchange" },
      ),
    );
  }).listen(0, "127.0.0.1");
  t.after(() => {
    provider.close();
  });
  await once(provider, "listening");
  const providerOrigin =
    "http://127.0.0.1:" + (provider.address() as AddressInfo).port;
  const origin = "http://localhost:4317";
  Object.assign(process.env, {
    DATABASE_URL: "unused-by-isolated-db",
    SUPABASE_URL: providerOrigin,
    SUPABASE_PUBLISHABLE_KEY: "mock-key",
    GOOGLE_AUTH_ORIGIN: origin,
  });
  const server = app(db).listen(0, "127.0.0.1");
  t.after(() => {
    server.close();
  });
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  const start = (requestOrigin: string) =>
    fetch(base + "/api/auth/google", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: requestOrigin },
      body: JSON.stringify({ city: "Mumbai", group: "#group=test-room" }),
    });
  assert.equal((await start("http://other.example")).status, 403);
  const callback = (cookie = "", query = "code=test-code") =>
    fetch(base + "/api/auth/google/callback?" + query, {
      redirect: "manual",
      headers: { cookie },
    });
  assert.equal((await callback()).headers.get("location"), "/?google=failed");
  async function begin() {
    const response = await start(origin);
    assert.equal(response.status, 200);
    const url = new URL((await response.json()).url);
    assert.equal(url.origin, providerOrigin);
    assert.equal(url.searchParams.get("provider"), "google");
    assert.equal(
      url.searchParams.get("redirect_to"),
      origin + "/api/auth/google/callback",
    );
    assert.equal(url.searchParams.get("code_challenge_method"), "s256");
    challenges.add(url.searchParams.get("code_challenge")!);
    const cookie = response.headers.get("set-cookie")!;
    assert.match(cookie, /HttpOnly; SameSite=Lax/);
    return cookie.split(";")[0];
  }
  const cancelled = await callback(await begin(), "error=access_denied");
  assert.match(cancelled.headers.get("location")!, /google=cancelled/);
  const flow = await begin();
  const result = await callback(flow);
  assert.equal(
    result.headers.get("location"),
    "/?google=ok&city=Mumbai#group=test-room",
  );
  const sid = result.headers
    .getSetCookie()
    .find((cookie) => cookie.startsWith("sid="))!;
  assert.match(sid, /HttpOnly; SameSite=Strict/);
  const me = await fetch(base + "/api/me", {
    headers: { cookie: sid.split(";")[0] },
  });
  assert.deepEqual(await me.json(), {
    id,
    email: "google-fixture@example.org",
    profile: {},
    kind: "supabase",
  });
  assert.match(
    (await callback(flow)).headers.get("location")!,
    /google=failed/,
  );
  await db.query("update twiggy.users set profile=$1 where id=$2", [
    JSON.stringify({ city: "Pune" }),
    id,
  ]);
  const repeat = await callback(await begin());
  assert.match(repeat.headers.get("location")!, /google=ok/);
  assert.deepEqual(await db.query("select id,profile from twiggy.users"), [
    { id, profile: { city: "Pune" } },
  ]);
  const post = (path: string, cookie = "", authorization = "") =>
    fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", cookie, authorization },
      body: JSON.stringify({
        city: "Mumbai",
        diet: "veg",
        budget: 500,
        allergens: [],
      }),
    });
  assert.equal((await post("/api/eval/token")).status, 404);
  const demo = await post("/api/demo");
  assert.equal(demo.status, 200);
  const session = demo.headers.get("set-cookie")!.split(";")[0];
  const auth = "Bearer " + session.slice(4);
  assert.equal((await post("/mcp", "", auth)).status, 401);
  assert.equal((await post("/api/chat", "", auth)).status, 401);
  for (let n = 1; n < 5; n++)
    assert.equal((await post("/api/demo")).status, 200);
  assert.equal((await post("/api/demo")).status, 429);
  for (let n = 0; n < 12; n++)
    assert.equal((await post("/api/chat", session)).status, 400);
  assert.equal((await post("/api/chat", session)).status, 429);
});
