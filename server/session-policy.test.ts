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
  assert.equal(
    allowBrowserWrite(
      "same-origin",
      "https://example.org",
      "https://example.org",
    ),
    true,
  );
  assert.equal(allowBrowserWrite(undefined, undefined), true);
  for (const site of ["same-site", "cross-site"]) {
    assert.equal(allowBrowserWrite(site, "https://example.org"), false);
  }
  assert.equal(allowBrowserWrite(undefined, "null"), false);
  assert.equal(
    allowBrowserWrite(undefined, "https://other.org", "https://example.org"),
    false,
  );
  assert.equal(
    allowBrowserWrite(undefined, "https://example.org", "https://example.org"),
    true,
  );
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
  await db.exec("set role twiggy_runtime");
  await db.exec(
    "insert into twiggy.quotas values ('test',1,now()) on conflict(bucket) do update set hits=twiggy.quotas.hits+1",
  );
  await db.exec("update twiggy.quotas set hits=2 where bucket='test'");
  assert.deepEqual((await db.query("select hits from twiggy.quotas")).rows, [
    { hits: 2 },
  ]);
  await db.exec("reset role");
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

import { take } from "./quotas.js";
import { connect } from "./db.js";

test("shared quotas admit exactly the budget and reset after expiry", async (t) => {
  const db = await connect(true);
  t.after(() => db.close());
  const results = await Promise.all(
    Array.from({ length: 10 }, () => take(db, ["chat:test", 3])),
  );
  assert.equal(results.filter(Boolean).length, 3);
  assert.equal(await take(db, ["chat:other", 3]), true);
  await db.query("update twiggy.quotas set expires=now()");
  assert.equal(await take(db, ["chat:test", 3]), true);
});
test("retention preserves registered orders, recent demos and active sessions", async (t) => {
  const db = new PGlite("memory://");
  t.after(() => db.close());
  await db.exec(readFileSync("server/schema.sql", "utf8"));
  await db.exec(`
 insert into twiggy.users(id,kind,created_at)
 select gen_random_uuid(),kind,now()-age_days*interval '1 day' from
 (values ('supabase',10),('eval',9),('eval',8),('eval',1)) v(kind,age_days);
 insert into twiggy.sessions select id::text,id,case when created_at between now()-interval '8.5 days' and now()-interval '7.5 days' then now()+interval '1 hour' else now()-interval '1 hour' end from twiggy.users;
 insert into twiggy.dialogues(session_id) select digest from twiggy.sessions;
 insert into twiggy.orders(id,owner,status,total) select gen_random_uuid(),id,'placed',30 from twiggy.users;
 insert into twiggy.carts(id,owner) select gen_random_uuid(),id from twiggy.users;
 insert into twiggy.restaurants(id,name,city,cuisine) values('r','Test','Mumbai','Test');
 insert into twiggy.dishes(id,restaurant_id,name,price) values('d','r','Test',30);
 insert into twiggy.cart_items select id,'d',1 from twiggy.carts;
 insert into twiggy.order_items select id,'d',1,30 from twiggy.orders;
 insert into twiggy.rooms(id,host,restaurant,expires,placed) select gen_random_uuid(),owner,'r',now()-interval '1 hour',id from twiggy.orders;
 `);
  const body = readFileSync("server/retention.sql", "utf8").split("$job$")[1];
  await db.exec(body);
  await db.exec(body);
  const { rows } = await db.query(
    `select kind from twiggy.users u join twiggy.orders o on o.owner=u.id join twiggy.order_items i on i.order_id=o.id join twiggy.carts c on c.owner=u.id join twiggy.cart_items x on x.cart=c.id order by u.created_at`,
  );
  assert.deepEqual(rows, [
    { kind: "supabase" },
    { kind: "eval" },
    { kind: "eval" },
  ]);
  assert.deepEqual(
    (
      await db.query(
        "select (select count(*)::int from twiggy.dialogues) active,(select count(*)::int from twiggy.rooms) rooms",
      )
    ).rows,
    [{ active: 1, rooms: 0 }],
  );
});
