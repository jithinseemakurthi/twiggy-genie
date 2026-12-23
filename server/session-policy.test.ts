import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  allowBrowserWrite,
  browserSessionPolicy,
  sessionCredential,
} from "./session-policy.js";

test("strict browser cookies and the OAuth callback exception", () => {
  assert.deepEqual(browserSessionPolicy(true), {
    secure: true,
    httpOnly: true,
    path: "/",
    sameSite: "strict",
  });
  assert.deepEqual(browserSessionPolicy(true, true), {
    secure: true,
    httpOnly: true,
    path: "/",
    sameSite: "lax",
  });
});
test("only canonical session credentials are accepted", () => {
  const sid = "a".repeat(64);
  const bearer = "b".repeat(64);
  assert.equal(sessionCredential(undefined, sid), sid);
  assert.equal(sessionCredential("Bearer " + bearer, sid), bearer);
  assert.equal(sessionCredential("Bearer invalid", sid), undefined);
  assert.equal(sessionCredential(undefined, { sid }), undefined);
  assert.equal(sessionCredential(undefined, sid.slice(1)), undefined);
});
test("browser writes honor fetch metadata and preserve native clients", () => {
  assert.equal(allowBrowserWrite("same-origin", "https://example.org"), true);
  assert.equal(allowBrowserWrite(undefined, undefined), true);
  for (const site of ["same-site", "cross-site"]) {
    assert.equal(allowBrowserWrite(site, "https://example.org"), false);
  }
  assert.equal(allowBrowserWrite(undefined, "null"), false);
});
test("private schema stays server-only after repeated grants", async (t) => {
  const db = new PGlite("memory://");
  t.after(() => db.close());
  await db.exec(
    "create role anon; create role authenticated; create role twiggy_runtime;",
  );
  await db.exec(readFileSync("server/schema.sql", "utf8"));
  await db.exec(`
    create sequence twiggy.test_ids;
    create function twiggy.test_value() returns integer language sql as 'select 1';
    grant usage on sequence twiggy.test_ids to anon;
    grant execute on function twiggy.test_value() to authenticated;
    alter default privileges in schema twiggy grant select on tables to authenticated;
    alter default privileges in schema twiggy grant usage on sequences to anon;
  `);
  const sql = readFileSync("server/runtime.sql", "utf8");
  await db.exec(sql);
  await db.exec(sql);
  await db.exec("create table twiggy.next_table(id serial);");
  const { rows } = await db.query(`
    select has_sequence_privilege('anon','twiggy.test_ids','usage') as old_ids,
           has_function_privilege('authenticated','twiggy.test_value()','execute') as routine,
           has_table_privilege('authenticated','twiggy.next_table','select') as next_table,
           has_sequence_privilege('anon','twiggy.next_table_id_seq','usage') as new_ids,
           has_schema_privilege('anon','twiggy','usage') as guest,
           has_schema_privilege('authenticated','twiggy','usage') as client,
           has_table_privilege('twiggy_runtime','twiggy.restaurants','select') as catalog,
           has_table_privilege('twiggy_runtime','twiggy.restaurants','update') as change_catalog,
           has_column_privilege('twiggy_runtime','twiggy.users','profile','update') as edit_profile,
           has_column_privilege('twiggy_runtime','twiggy.users','password_hash','select') as secrets
  `);
  assert.deepEqual(rows, [
    {
      old_ids: false,
      routine: false,
      next_table: false,
      new_ids: false,
      guest: false,
      client: false,
      catalog: true,
      change_catalog: false,
      edit_profile: true,
      secrets: false,
    },
  ]);
});
