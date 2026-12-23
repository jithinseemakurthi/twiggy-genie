import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { connect } from "./db.ts";
import { app } from "./app.ts";
import { seed } from "./import.ts";
import { checkMcp } from "./mcp-check.js";
import { checkoutCheck } from "./checkout-check.js";
test("Twiggy Genie integration", async (t) => {
  const db = await connect(true);
  t.after(() => db.close());
  await seed(db);
  await seed(db);
  const server = app(db, true).listen(0, "127.0.0.1");
  await once(server, "listening");
  await t.test("Day 3 MCP", () =>
    checkMcp("http://127.0.0.1:" + (server.address() as any).port),
  );
  await t.test("Day 2 checkout", () =>
    checkoutCheck("http://127.0.0.1:" + (server.address() as any).port),
  );
  t.after(() => {
    server.close();
  });
  const call = (path: string, body?: any, authorization = "", cookie = "") =>
    fetch(
      "http://127.0.0.1:" + (server.address() as any).port + "/api/" + path,
      {
        method: body ? "POST" : "GET",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json", authorization, cookie },
      },
    );
  const profile = {
    city: "Mumbai",
    budget: 450,
    allergens: ["peanut"],
    diet: "veg",
  };
  await t.test(
    "demo sessions use private cookies and same-origin writes",
    async () => {
      const root = "http://127.0.0.1:" + (server.address() as any).port;
      const submit = (site: string) =>
        fetch(root + "/api/demo", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "sec-fetch-site": site,
          },
          body: JSON.stringify(profile),
        });
      assert.equal((await submit("cross-site")).status, 403);
      const demo = await submit("same-origin");
      assert.equal(demo.status, 200);
      assert.equal(demo.headers.get("cache-control"), "no-store");
      const cookie = demo.headers.get("set-cookie")!;
      assert.match(cookie, /HttpOnly; SameSite=Strict/);
      const sid = cookie.split(";")[0];
      assert.equal((await call("me", undefined, "", sid)).status, 200);
      assert.equal((await call("mcp/token", {}, "", sid)).status, 403);
      const logout = await call("logout", {}, "", sid);
      assert.match(
        logout.headers.get("set-cookie")!,
        /HttpOnly; SameSite=Strict/,
      );
      assert.equal((await call("me", undefined, "", sid)).status, 401);
    },
  );
  await t.test("real IDs and catalog", async () => {
    assert.equal((await (await call("menu/R001")).json()).length, 25);
    assert.equal(
      (
        await db.query(
          "select restaurant_id from twiggy.dishes where id='D0001'",
        )
      )[0].restaurant_id,
      "R001",
    );
    assert.equal(
      (await (await call("restaurants?city=Mumbai")).json()).length,
      20,
    );
  });
  await t.test("evaluator isolation and validation", async () => {
    assert.equal((await call("me")).status, 401);
    assert.equal((await call("eval/token", {})).status, 400);
    const mint = async () =>
      "Bearer " + (await (await call("eval/token", profile)).json()).token;
    const a = await mint(),
      b = await mint();
    const me = async (token: string) =>
      (await call("me", undefined, token)).json();
    assert.notEqual((await me(a)).id, (await me(b)).id);
    await call("profile", { ...profile, budget: 100, id: (await me(b)).id }, a);
    assert.equal((await me(a)).profile.budget, 100);
    assert.equal((await me(b)).profile.budget, 450);
    assert.equal((await me(b)).profile.estimated, true);
  });
  await t.test(
    "signup, login, profile persistence and logout revocation",
    async () => {
      const creds = {
        email: "test@example.org",
        password: "demo-password-123",
      };
      const signup = await call("signup", creds);
      assert.deepEqual(await signup.json(), { signIn: true });
      const duplicate = await call("signup", creds);
      assert.equal(duplicate.status, signup.status);
      assert.deepEqual(await duplicate.json(), { signIn: true });
      assert.equal(duplicate.headers.get("set-cookie"), null);
      const cookie = (await call("login", creds)).headers
        .get("set-cookie")!
        .split(";")[0];
      assert.equal((await call("profile", profile, "", cookie)).status, 200);
      const mintAssistant = async () => {
        const r = await call("mcp/token", {}, "", cookie);
        assert.equal(r.status, 200);
        return "Bearer " + (await r.json()).token;
      };
      const checkAssistant = async (authorization: string) => {
        const r = await fetch(
          "http://127.0.0.1:" + (server.address() as any).port + "/mcp",
          {
            method: "POST",
            headers: {
              authorization,
              "Content-Type": "application/json",
              Accept: "application/json, text/event-stream",
            },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/list",
              params: {},
            }),
          },
        );
        return r.status;
      };
      const initial = await mintAssistant();
      assert.equal(await checkAssistant(initial), 200);
      assert.equal((await call("me", undefined, initial)).status, 401);
      const rotated = await mintAssistant();
      assert.equal(await checkAssistant(initial), 401);
      await call("mcp/revoke", {}, "", cookie);
      assert.equal(await checkAssistant(rotated), 401);
      const last = await mintAssistant();
      await call("logout", {}, "", cookie);
      assert.equal(await checkAssistant(last), 401);
      assert.equal((await call("me", undefined, "", cookie)).status, 401);
      assert.equal(
        (await call("login", { ...creds, password: "incorrect" })).status,
        401,
      );
      const login = await call("login", creds);
      assert.equal(
        (
          await (
            await call(
              "me",
              undefined,
              "",
              login.headers.get("set-cookie")!.split(";")[0],
            )
          ).json()
        ).profile.city,
        "Mumbai",
      );
    },
  );
});
