import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { connect } from "./db.ts";
import { app } from "./app.ts";
import { seed } from "./import.ts";
import { checkoutCheck } from "./checkout-check.js";
test("Day 1 integration", async (t) => {
  const db = await connect(true);
  t.after(() => db.close());
  await seed(db);
  await seed(db);
  const server = app(db, true).listen(0, "127.0.0.1");
  await once(server, "listening");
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
      const cookie = signup.headers.get("set-cookie")!.split(";")[0];
      assert.equal((await call("profile", profile, "", cookie)).status, 200);
      await call("logout", {}, "", cookie);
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
