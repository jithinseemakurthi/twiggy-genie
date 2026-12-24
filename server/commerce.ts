import { matchesFood } from "./preparation.js";
import type { Express } from "express";
import type { DB } from "./db.ts";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { RuleError, estimate, issue, limits, tighten, stage } from "./rules.js";
export { RuleError };
const id = z.string().regex(/^D\d{4}$/);
const qty = z.number().int().min(1).max(99);
const edit = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("replace_cart"),
    dish: id,
    quantity: qty,
    version: z.number().int().nonnegative(),
    constraints: limits,
  }),
  z.strictObject({ action: z.literal("restrict"), constraints: limits }),
  z.strictObject({
    action: z.literal("add"),
    dish: id,
    quantity: qty.default(1),
    constraints: limits.optional(),
  }),
  z.strictObject({ action: z.literal("set"), dish: id, quantity: qty }),
  z.strictObject({ action: z.literal("remove"), dish: id }),
  z.strictObject({
    action: z.literal("swap"),
    dish: id,
    replacement: id,
    quantity: qty.optional(),
    constraints: limits.optional(),
  }),
  z.strictObject({ action: z.literal("clear") }),
]);
const search = limits.extend({
  exactType: z.enum(["veg", "egg", "nonveg"]).optional(),
  q: z.string().trim().max(100).default(""),
  restaurant: z
    .string()
    .regex(/^R\d{3}$/)
    .optional(),
  cuisine: z.string().max(60).optional(),
  minRating: z.number().min(0).max(5).default(0),
  minPrice: z.number().min(0).default(0),
  maxPrice: z.number().positive().optional(),
  quantity: qty.default(1),
});
const approval = z.strictObject({
  confirmationId: z.uuid(),
  confirmed: z.literal(true),
  secondApproval: z.boolean().default(false),
});
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
// Only return structured catalog fields. Free-form restaurant descriptions never enter tool responses.
const menu =
  "select d.*,r.city,r.name restaurant,r.cuisine,r.lat,r.lng,r.rating restaurant_rating,r.is_open from twiggy.dishes d join twiggy.restaurants r on r.id=d.restaurant_id ";
const requireProfile = (p: any) => {
  if (!p?.city || !p.diet || !p.budget)
    throw new RuleError("PROFILE", "Save your delivery profile first.");
};
export function commerceService(db: DB) {
  async function find(p: any, body: unknown) {
    requireProfile(p);
    const f = search.parse(body),
      l = tighten(p, f);
    const rows = await db.query(
      menu +
        "where r.city=$1 and r.is_open and r.rating>=$2 order by r.rating desc,d.rating desc,d.id",
      [p.city, f.minRating],
    );
    const matches = rows
      .map((r) => estimate(r, p))
      .filter(
        (d) =>
          (!f.restaurant || d.restaurant_id === f.restaurant) &&
          (!f.exactType || d.veg_type === f.exactType) &&
          (!f.cuisine || d.cuisine.toLowerCase() === f.cuisine.toLowerCase()) &&
          (matchesFood(d.name, f.q.toLowerCase()) ||
            (d.restaurant + " " + d.cuisine)
              .toLowerCase()
              .includes(f.q.toLowerCase())) &&
          d.price >= f.minPrice &&
          d.price <= (f.maxPrice ?? Infinity) &&
          d.price * f.quantity <= l.budget! &&
          !issue(d, p, l),
      );
    return matches;
  }
  // All checkout paths lock the profile first, then the single cart, then the pending preview.
  async function cart(
    owner: string,
    operation: "view" | "edit" | "preview" | "place",
    body: any,
    roomId?: string,
  ) {
    return db.transaction(async (q) => {
      const [user] = await q(
        "select profile from twiggy.users where id=$1 for update",
        [owner],
      );
      const p = user.profile;
      requireProfile(p);
      await q(
        "insert into twiggy.carts(id,owner) values($1,$2) on conflict(owner) do nothing",
        [randomUUID(), owner],
      );
      const [c] = await q(
        "select * from twiggy.carts where owner=$1 for update",
        [owner],
      );
      const cid = c.id;
      // Direct cart edits can end a request outside chat. In-flight turns manage their own state.
      const finishRequest = () =>
        q(
          "update twiggy.dialogues set state=(state #- '{limits,budget}')-'pending' where session_id in (select digest from twiggy.sessions where owner=$1) and (busy_until is null or busy_until<now())",
          [owner],
        );
      const invalidate = async () => {
        await q("delete from twiggy.confirmations where cart=$1", [cid]);
        await q(
          "update twiggy.carts set version=version+1,constraints_json=$2 where id=$1",
          [cid, JSON.stringify(c.constraints_json)],
        );
        c.version++;
      };
      let room;
      if (roomId) {
        [room] = await q(
          "select * from twiggy.rooms where id=$1 and host=$2 and expires>clock_timestamp() and placed is null for update",
          [roomId, owner],
        );
        if (!room)
          throw new RuleError(
            "ROOM",
            "Only the host can check out an active group.",
            403,
          );
        c.constraints_json = {};
      }
      const current = room
        ? []
        : await q("select dish,quantity from twiggy.cart_items where cart=$1", [
            cid,
          ]);
      const counts = new Map<string, number>(
        current.map((i) => [i.dish, i.quantity]),
      );
      if (room)
        for (const line of room.lines)
          counts.set(
            line.dish,
            qty.parse((counts.get(line.dish) ?? 0) + line.quantity),
          );
      let removing = false;
      if (operation === "edit") {
        const e = edit.parse(body);
        removing =
          e.action === "remove" ||
          e.action === "clear" ||
          e.action === "restrict";
        if (e.action === "clear") counts.clear();
        else if (e.action === "replace_cart") {
          if (c.version !== e.version || !counts.size)
            throw new RuleError(
              "STALE",
              "Your cart has changed. Ask for a fresh suggestion.",
            );
          counts.clear();
          counts.set(e.dish, e.quantity);
          // A whole-cart replacement may explicitly adopt the new saved diet.
          if (p.diet === "nonveg" && e.constraints.diet === "nonveg")
            delete c.constraints_json.diet;
          c.constraints_json = tighten(c.constraints_json, e.constraints);
        } else if (e.action === "restrict")
          c.constraints_json = tighten(c.constraints_json, e.constraints);
        else {
          if (e.action !== "add" && !counts.has(e.dish))
            throw new RuleError(
              "MISSING",
              "This dish is not in your cart.",
              404,
            );
          const old = counts.get(e.dish) ?? 0;
          if (e.action === "add") {
            counts.set(e.dish, qty.parse(old + e.quantity));
            c.constraints_json = tighten(
              c.constraints_json,
              e.constraints ?? {},
            );
          } else if (e.action === "set") {
            removing = e.quantity < old;
            counts.set(e.dish, e.quantity);
          } else {
            counts.delete(e.dish);
            if (e.action === "swap") {
              if (counts.size === 0 && e.constraints?.maxSpice != null)
                delete c.constraints_json.minSpice;
              c.constraints_json = tighten(
                c.constraints_json,
                e.constraints ?? {},
              );
              counts.set(
                e.replacement,
                qty.parse(
                  (counts.get(e.replacement) ?? 0) + (e.quantity ?? old),
                ),
              );
            }
          }
        }
        if (!counts.size) c.constraints_json = {};
      }
      const rows = counts.size
        ? await q(menu + "where d.id=any($1::text[]) order by d.id", [
            [...counts.keys()],
          ])
        : [];
      if (rows.length !== counts.size)
        throw new RuleError("MISSING", "Unknown dish.", 404);
      const items = rows.map((d) => ({
        ...estimate(d, p),
        quantity: counts.get(d.id)!,
      }));
      const total = items.reduce((sum, d) => sum + d.price * d.quantity, 0);
      if (room) {
        const members = await q(
          "select id,profile from twiggy.users where id=any($1::uuid[])",
          [room.lines.map((line: any) => line.owner)],
        );
        const subtotals = new Map<string, number>();
        for (const line of room.lines) {
          const person = members.find((m) => m.id === line.owner)?.profile;
          const dish = items.find((d) => d.id === line.dish);
          if (
            !person ||
            !dish ||
            dish.restaurant_id !== room.restaurant ||
            issue(dish, person, person)
          )
            throw new RuleError(
              "MEMBER",
              "A contributor needs to review their restrictions.",
            );
          const amount =
            (subtotals.get(line.owner) || 0) + line.quantity * dish.price;
          if (amount > person.budget)
            throw new RuleError("MEMBER", "A contributor is over budget.");
          subtotals.set(line.owner, amount);
        }
      }
      const rules = tighten(p, c.constraints_json);
      const problem =
        items.map((d) => issue(d, p, rules)).find(Boolean) ??
        (new Set(items.map((d) => d.restaurant_id)).size > 1
          ? new RuleError(
              "RESTAURANT",
              "One restaurant per order. Clear the cart or swap the item.",
            )
          : total > rules.budget!
            ? new RuleError(
                "BUDGET",
                (operation === "edit" && !removing
                  ? "Proposed total ₹"
                  : "Total ₹") +
                  total +
                  " exceeds your ₹" +
                  rules.budget +
                  (operation === "edit" && !removing
                    ? " budget. Cart unchanged. Edit your budget to add more."
                    : " budget. Reduce the quantity or review your budget."),
              )
            : null);
      if (problem && operation !== "view" && !removing) throw problem;
      if (operation === "edit") {
        await q("delete from twiggy.cart_items where cart=$1", [cid]);
        if (items.length)
          await q(
            "insert into twiggy.cart_items(cart,dish,quantity) select $1,id,quantity from jsonb_to_recordset($2::jsonb) as x(id text,quantity int)",
            [cid, JSON.stringify(items)],
          );
        await invalidate();
        if (!items.length) await finishRequest();
      }
      const summary = {
        ...(room ? { groupVersion: room.version, groupId: room.id } : {}),
        items,
        total,
        version: c.version,
        eta: Math.max(0, ...items.map((i) => i.eta)),
        estimated: p.estimated,
        city: p.city,
        address: p.address,
        budget: rules.budget,
        constraints: c.constraints_json,
        blocked: problem?.message ?? null,
        requiresSecondApproval: total > 2000,
      };
      if (operation === "view" || operation === "edit") return summary;
      if (!items.length) throw new RuleError("EMPTY", "Your cart is empty.");
      const snapshot = JSON.stringify(summary);
      async function requestApproval(second: boolean) {
        const confirmationId = randomUUID();
        const [row] = await q(
          "insert into twiggy.confirmations(cart,digest,version,snapshot,expires,second_step) values($1,$2,$3,$4,clock_timestamp()+interval '5 minutes',$5) on conflict(cart) do update set digest=excluded.digest,version=excluded.version,snapshot=excluded.snapshot,expires=excluded.expires,second_step=excluded.second_step returning expires",
          [cid, digest(confirmationId), c.version, snapshot, second],
        );
        return {
          ...summary,
          confirmationId,
          expires: row.expires,
          secondApproval: second,
        };
      }
      if (operation === "preview") return requestApproval(false);
      const a = approval.parse(body);
      const valid = await q(
        "delete from twiggy.confirmations where cart=$1 and digest=$2 and version=$3 and snapshot=$4::jsonb and expires>clock_timestamp() and second_step=$5 returning cart",
        [cid, digest(a.confirmationId), c.version, snapshot, a.secondApproval],
      );
      if (!valid.length)
        throw new RuleError(
          "CONFIRMATION",
          "Preview changed, expired or already used. Review the cart again.",
        );
      if (total > 2000 && !a.secondApproval) return requestApproval(true);
      const orderId = randomUUID();
      const placed = { ...summary, dropoff: [p.lat, p.lng] };
      await q(
        "insert into twiggy.orders(id,owner,status,total,summary)values($1,$2,'PLACED',$3,$4)",
        [orderId, owner, total, JSON.stringify(placed)],
      );
      await q(
        "insert into twiggy.order_items(order_id,dish,quantity,price) select $1,id,quantity,price from jsonb_to_recordset($2::jsonb) as x(id text,quantity int,price int)",
        [orderId, JSON.stringify(items)],
      );
      if (room)
        await q("update twiggy.rooms set placed=$1 where id=$2", [
          orderId,
          room.id,
        ]);
      else {
        await q("delete from twiggy.cart_items where cart=$1", [cid]);
        c.constraints_json = {};
        await invalidate();
        await finishRequest();
      }
      return { id: orderId, status: "PLACED", ...placed };
    });
  }
  const orderSql =
    "select id,summary,created_at,status,extract(epoch from clock_timestamp()-created_at)::float8 age from twiggy.orders where owner=$1 ";
  const serialize = (o: any) => ({
    ...o.summary,
    id: o.id,
    createdAt: o.created_at,
    elapsedSeconds: Math.max(0, Number(o.age)),
    status: o.status === "CANCELLED" ? "CANCELLED" : stage(o.age),
  });
  async function list(owner: string) {
    return (
      await db.query(orderSql + "order by created_at desc limit 30", [owner])
    ).map(serialize);
  }
  async function track(owner: string, id: string) {
    const [o] = await db.query(orderSql + "and id=$2", [
      owner,
      z.uuid().parse(id),
    ]);
    if (!o) throw new RuleError("ORDER", "Order not found.", 404);
    return serialize(o);
  }
  async function cancel(owner: string, id: string) {
    const oid = z.uuid().parse(id);
    return db.transaction(async (q) => {
      const [o] = await q(orderSql + "and id=$2 for update", [owner, oid]);
      if (!o) throw new RuleError("ORDER", "Order not found.", 404);
      if (o.status !== "CANCELLED") {
        const changed = await q(
          "update twiggy.orders set status='CANCELLED' where owner=$1 and id=$2 and created_at>clock_timestamp()-interval '30 seconds' returning id",
          [owner, oid],
        );
        if (!changed.length)
          throw new RuleError(
            "TOO_LATE",
            "Preparation has started. Cancellation is closed.",
          );
      }
      return { ...serialize(o), status: "CANCELLED" };
    });
  }
  return { find, cart, list, track, cancel };
}
export function commerce(api: Express, db: DB) {
  const { find, cart, list, track, cancel } = commerceService(db);
  api.post("/api/search", async (req, res) =>
    res.json(await find(res.locals.user.profile, req.body)),
  );
  api.get("/api/cart", async (_, res) =>
    res.json(await cart(res.locals.user.id, "view", null)),
  );
  for (const [path, op] of [
    ["cart", "edit"],
    ["orders/preview", "preview"],
    ["orders/place", "place"],
  ] as const)
    api.post("/api/" + path, async (req, res) =>
      res.json(await cart(res.locals.user.id, op, req.body)),
    );
  api.get("/api/orders", async (_, res) =>
    res.json(await list(res.locals.user.id)),
  );
  api.get("/api/orders/:id", async (req, res) =>
    res.json(await track(res.locals.user.id, req.params.id)),
  );
  api.post("/api/orders/:id/cancel", async (req, res) =>
    res.json(await cancel(res.locals.user.id, req.params.id)),
  );
}
