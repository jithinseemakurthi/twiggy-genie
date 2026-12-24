import { readFileSync } from "node:fs";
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
  const providerId = randomUUID();
  for (const sql of [
    "create schema auth",
    "create role anon",
    "create role authenticated",
    "create role twiggy_runtime",
    "create table auth.users(id uuid primary key,banned_until timestamptz,deleted_at timestamptz, raw_user_meta_data jsonb)",
    "create table auth.sessions(id uuid primary key,user_id uuid,not_after timestamptz)",
    ...readFileSync("server/session-sync.sql", "utf8")
      .trim()
      .split(/;\r?\n(?=[a-z])/),
  ])
    await db.query(sql);
  await db.query("insert into auth.users(id) values($1)", [id]);
  await db.query("insert into auth.sessions(id,user_id) values($1,$2)", [
    providerId,
    id,
  ]);
  const accessToken =
    "test." +
    Buffer.from(JSON.stringify({ sub: id, session_id: providerId })).toString(
      "base64url",
    ) +
    ".test";
  const verified = {
    id,
    email: "google-fixture@example.org",
    email_confirmed_at: new Date().toISOString(),
  };
  const signupToken =
    "eyJhbGciOiJIUzI1NiJ9." +
    Buffer.from(
      JSON.stringify({
        sub: id,
        session_id: providerId,
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString("base64url") +
    ".dGVzdA";
  let passwordChanges = 0;
  const provider = createServer(async (req, res) => {
    if (req.url === "/auth/v1/token?grant_type=id_token") {
      const body = [];
      for await (const part of req) body.push(part);
      const { provider, id_token, nonce } = JSON.parse(
        Buffer.concat(body).toString(),
      );
      const ok =
        provider === "google" &&
        id_token === createHash("sha256").update(nonce).digest("hex");
      res.writeHead(ok ? 200 : 400, { "Content-Type": "application/json" });
      return res.end(
        JSON.stringify(
          ok
            ? {
                access_token: accessToken,
                refresh_token: "test-refresh",
                expires_in: 3600,
                user: verified,
              }
            : { message: "Invalid token" },
        ),
      );
    }
    if (req.url === "/auth/v1/user") {
      res.setHeader("Content-Type", "application/json");
      if (req.headers.authorization !== "Bearer " + signupToken) {
        res.writeHead(401);
        return res.end(JSON.stringify({ message: "Invalid token" }));
      }
      if (req.method === "PUT") passwordChanges++;
      return res.end(JSON.stringify(verified));
    }
    if (req.url === "/auth/v1/token?grant_type=password") {
      res.setHeader("Content-Type", "application/json");
      return res.end(
        JSON.stringify({
          access_token: accessToken,
          refresh_token: "test-refresh",
          expires_in: 3600,
          user: verified,
        }),
      );
    }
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
              access_token: accessToken,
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
  await t.test(
    "Google browser credentials require the originating browser challenge and Supabase verification",
    async () => {
      const post = (
        path: string,
        cookie = "",
        credential = "",
        source = origin,
      ) =>
        fetch(base + "/api/auth/google/" + path, {
          method: "POST",
          headers: {
            Origin: source,
            cookie,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ credential }),
        });
      const start = await post("nonce");
      assert.equal(start.status, 200);
      const challenge = (await start.json()).nonce;
      const cookie = start.headers.get("set-cookie")!.split(";")[0];
      assert.match(
        start.headers.get("set-cookie")!,
        /HttpOnly; SameSite=Strict/,
      );
      assert.equal((await post("credential", "", challenge)).status, 400);
      assert.equal(
        (await post("credential", cookie, challenge, "https://wrong.example"))
          .status,
        403,
      );
      assert.equal((await post("credential", cookie, "other")).status, 401);
      const done = await post("credential", cookie, challenge);
      assert.equal(done.status, 200);
      assert.match(done.headers.get("set-cookie")!, /sid=.*HttpOnly/);
      assert.deepEqual(await done.json(), { ok: true });
    },
  );
  await t.test(
    "duplicate signup returns the actual cooldown without spending hourly sends",
    async () => {
      const { take, verificationLimits } = await import("./quotas.js");
      const email = "cooldown@example.org";
      const limits = verificationLimits("127.0.0.1", email, false);
      for (const limit of limits) assert(await take(db, limit));
      for (let i = 0; i < 7; i++) {
        const response = await fetch(base + "/api/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin },
          body: JSON.stringify({ email, password: "dummy-password" }),
        });
        assert.equal(response.status, 429);
        const data = await response.json();
        assert.match(data.error, /inbox/);
        assert(data.retryAfter > 0 && data.retryAfter <= 60);
        assert.equal(
          response.headers.get("retry-after"),
          String(data.retryAfter),
        );
      }
      assert(await take(db, ["verification-ip:127.0.0.1", 6, 3600]));
    },
  );
  await t.test(
    "password choice requires the verified email and a valid link before normal sign-in",
    async () => {
      const login = (email: string, token: string) =>
        fetch(base + "/api/login", {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: origin },
          body: JSON.stringify({
            email,
            password: "test-password",
            confirmation: {
              access_token: token,
              refresh_token: "test-refresh",
            },
          }),
        });
      assert.equal(
        (await login("another@example.org", signupToken)).status,
        401,
      );
      assert.equal((await login(verified.email, "invalid")).status, 401);
      assert.equal(passwordChanges, 0);
      const signedIn = await login(verified.email, signupToken);
      assert.equal(signedIn.status, 200);
      assert.equal(passwordChanges, 1);
      assert.match(signedIn.headers.get("set-cookie") ?? "", /sid=.*HttpOnly/);
    },
  );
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
  await db.query("update auth.users set raw_user_meta_data=$1 where id=$2", [
    JSON.stringify({
      full_name: "Anu Kumar",
      picture: "https://lh3.googleusercontent.com/a/test",
      unrelated: "private",
    }),
    id,
  ]);
  const me = await fetch(base + "/api/me", {
    headers: { cookie: sid.split(";")[0] },
  });
  assert.deepEqual(await me.json(), {
    displayName: "Anu Kumar",
    avatarUrl: "https://lh3.googleusercontent.com/a/test",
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
  await t.test(
    "provider revocation blocks both the browser and its MCP child",
    async (subtest) => {
      const cookie = sid.split(";")[0];
      const current = () => fetch(base + "/api/me", { headers: { cookie } });
      const minted = await post("/api/mcp/token", cookie);
      assert.equal(minted.status, 200);
      const token = (await minted.json()).token;
      const mcp = () =>
        fetch(base + "/mcp", { headers: { authorization: "Bearer " + token } });
      assert.equal((await mcp()).status, 405);
      await subtest.test(
        "MCP shares its 60-request budget across simultaneous requests",
        async () => {
          const statuses = await Promise.all(
            Array.from({ length: 64 }, async () => {
              const r = await fetch(base + "/mcp", {
                method: "POST",
                headers: {
                  authorization: "Bearer " + token,
                  "content-type": "application/json",
                  accept: "application/json, text/event-stream",
                },
                body: JSON.stringify({
                  jsonrpc: "2.0",
                  id: 1,
                  method: "tools/list",
                  params: {},
                }),
              });
              await r.text();
              return r.status;
            }),
          );
          assert.equal(statuses.filter((s) => s === 200).length, 60);
          assert.equal(statuses.filter((s) => s === 429).length, 4);
        },
      );
      await db.query(
        "update auth.users set banned_until=now()+interval '10 minutes'",
      );
      assert.equal((await current()).status, 401);
      assert.equal((await mcp()).status, 401);
      await db.query(
        "update auth.users set banned_until=null,deleted_at=now()",
      );
      assert.equal((await current()).status, 401);
      await db.query("update auth.users set deleted_at=null");
      await db.query("update auth.sessions set not_after=now()");
      assert.equal((await current()).status, 401);
      await db.query(
        "update auth.sessions set not_after=null,user_id=gen_random_uuid()",
      );
      assert.equal((await current()).status, 401);
      await db.query("update auth.sessions set user_id=$1", [id]);
      assert.equal((await current()).status, 200);
      await db.query("delete from auth.sessions");
      assert.equal((await current()).status, 401);
      assert.equal((await mcp()).status, 401);
    },
  );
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
