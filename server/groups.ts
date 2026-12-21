import type { DB } from "./db.js";
import type { Express } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { commerceService, RuleError } from "./commerce.js";
import { issue, estimate } from "./rules.js";
export function groups(api: Express, db: DB) {
  const service = commerceService(db);
  api.post("/api/group", async (req, res) => {
    const restaurant = z
      .string()
      .regex(/^R\d{3}$/)
      .parse(req.body.restaurant);
    const u = res.locals.user;
    if (!(await service.find(u.profile, { restaurant })).length)
      throw new RuleError(
        "ROOM",
        "Choose an open restaurant in your delivery city with eligible dishes.",
      );
    const id = randomUUID();
    await db.query(
      "insert into twiggy.rooms(id,host,restaurant) values($1,$2,$3)",
      [id, u.id, restaurant],
    );
    res.json({ id });
  });
  api.post("/api/group/:id/:op", async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      op = z.enum(["read", "edit", "preview", "place"]).parse(req.params.op);
    const u = res.locals.user;
    if (op === "preview" || op === "place")
      return res.json(await service.cart(u.id, op, req.body, id));
    res.json(
      await db.transaction(async (q) => {
        const [room] = await q(
          "select * from twiggy.rooms where id=$1 and expires>now()" +
            (op === "edit" ? " for update" : ""),
          [id],
        );
        if (!room)
          throw new RuleError("ROOM", "Invite expired or invalid.", 404);
        const [host] = await q("select profile from twiggy.users where id=$1", [
          room.host,
        ]);
        const [r] = await q(
          "select id,name,city,lat,lng,is_open from twiggy.restaurants where id=$1",
          [room.restaurant],
        );
        const rows = await q(
          "select * from twiggy.dishes where restaurant_id=$1 order by name,id",
          [room.restaurant],
        );
        const menu = rows.map((d) =>
          estimate(
            { ...d, city: r.city, is_open: r.is_open, lat: r.lat, lng: r.lng },
            host.profile,
          ),
        );
        const safe = (d: any) =>
          !issue(d, u.profile, u.profile) &&
          !issue(d, host.profile, host.profile);
        const cost = (l: any) =>
          menu.find((d) => d.id === l.dish).price * l.quantity;
        let lines: any[] = room.lines;
        if (op === "edit") {
          if (room.placed)
            throw new RuleError("PLACED", "This group order is complete.");
          const { dish, quantity } = z
            .strictObject({
              dish: z.string(),
              quantity: z.number().int().min(0).max(30),
            })
            .parse(req.body);
          const d = menu.find((x) => x.id === dish);
          if (!d || (quantity && !safe(d)))
            throw new RuleError(
              "RESTRICTED",
              "This item is unavailable for your group.",
            );
          lines = lines.filter((l) => l.owner !== u.id || l.dish !== dish);
          if (quantity) lines.push({ owner: u.id, dish, quantity });
          if (
            lines.length > 60 ||
            lines
              .filter((l) => l.dish === dish)
              .reduce((a, l) => a + l.quantity, 0) > 99
          )
            throw new RuleError("LIMIT", "Group limit reached.");
          if (
            quantity &&
            (lines.reduce((a, l) => a + cost(l), 0) > host.profile.budget ||
              lines
                .filter((l) => l.owner === u.id)
                .reduce((a, l) => a + cost(l), 0) > u.profile.budget)
          )
            throw new RuleError(
              "BUDGET",
              "This exceeds your individual or group budget.",
            );
          await q(
            "update twiggy.rooms set lines=$1,version=version+1 where id=$2",
            [JSON.stringify(lines), id],
          );
          room.version++;
        }
        const owners = [...new Set(lines.map((l) => l.owner))];
        return {
          host: room.host === u.id,
          restaurant: r.name,
          city: r.city,
          version: room.version,
          placed: !!room.placed,
          expires: room.expires,
          menu: menu
            .filter(safe)
            .map(({ name, price, id, allergens }) => ({
              name,
              price,
              id,
              allergens,
            })),
          lines: lines.map((l) => ({
            mine: l.owner === u.id,
            label:
              l.owner === room.host
                ? "Host"
                : "Guest " + (owners.indexOf(l.owner) + 1),
            dish: l.dish,
            name: menu.find((d) => d.id === l.dish).name,
            quantity: l.quantity,
            subtotal: cost(l),
          })),
          total: lines.reduce((a, l) => a + cost(l), 0),
        };
      }),
    );
  });
}
