import express from "express";
import helmet from "helmet";
import cookies from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import {
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { DB } from "./db.ts";
import { commerce, RuleError } from "./commerce.js";
const cities = {
  Bengaluru: [12.972, 77.595],
  Mumbai: [19.076, 72.878],
  Delhi: [28.614, 77.209],
  Hyderabad: [17.385, 78.487],
  Chennai: [13.083, 80.271],
  Pune: [18.52, 73.857],
};
const profile = z
  .object({
    city: z.enum(Object.keys(cities)),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
    allergens: z.array(z.string().trim().min(1).max(50)).max(30),
    budget: z.number().int().positive().max(1000000),
    address: z.string().trim().max(300).default(""),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .transform((p) => {
    const center = cities[p.city as keyof typeof cities];
    const estimated = p.lat == null || p.lng == null;
    return {
      ...p,
      lat: estimated ? center[0] : p.lat,
      lng: estimated ? center[1] : p.lng,
      estimated,
    };
  });
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, maxmem: 67108864 }, (e, b) =>
      e ? reject(e) : resolve(b),
    ),
  );
export function app(db: DB, local = false) {
  const q = db.query;
  const api = express();
  const hosted = !local && !!process.env.SUPABASE_URL;
  if (
    !local &&
    [
      process.env.DATABASE_URL,
      process.env.SUPABASE_URL,
      process.env.SUPABASE_PUBLISHABLE_KEY,
    ].some(Boolean) &&
    ![
      process.env.DATABASE_URL,
      process.env.SUPABASE_URL,
      process.env.SUPABASE_PUBLISHABLE_KEY,
    ].every(Boolean)
  )
    throw Error("Incomplete hosted configuration");
  if (process.env.NODE_ENV === "production" && !hosted && !local)
    throw Error("Hosted database and auth required in production");
  api.use(
    helmet({ strictTransportSecurity: false }),
    cookies(),
    express.json({ limit: "16kb" }),
  );
  api.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method === "POST" && !req.is("application/json"))
      return res.sendStatus(415);
    next();
  });
  api.get("/api/health", async (_, res) => {
    const [r] = await q(
      "select count(*)::int restaurants from twiggy.restaurants",
    );
    res.json({ ...r, auth: hosted ? "supabase" : "local" });
  });
  const issue = async (id: string, minutes: number) => {
    const token = randomBytes(32).toString("hex");
    await q(
      "insert into twiggy.sessions values($1,$2,now()+$3::int * interval '1 minute')",
      [hash(token), id, minutes],
    );
    return token;
  };
  api.post(
    "/api/eval/token",
    rateLimit({ limit: 120, windowMs: 60000 }),
    async (req, res) => {
      const p = profile.parse(req.body);
      const id = randomUUID();
      await q("insert into twiggy.users(id,kind,profile)values($1,'eval',$2)", [
        id,
        JSON.stringify(p),
      ]);
      res.json({ token: await issue(id, 60) });
    },
  );
  api.post(
    ["/api/signup", "/api/login"],
    rateLimit({ limit: 30, windowMs: 60000 }),
    async (req, res) => {
      const { email, password } = z
        .object({
          email: z.string().trim().email().max(254).toLowerCase(),
          password: z.string().min(8).max(128),
        })
        .parse(req.body);
      const signup = req.path === "/api/signup";
      let id: string;
      if (hosted) {
        const { auth } = createClient(
          process.env.SUPABASE_URL!,
          process.env.SUPABASE_PUBLISHABLE_KEY!,
          { auth: { persistSession: false, autoRefreshToken: false } },
        );
        const { data, error } = signup
          ? await auth.signUp({ email, password })
          : await auth.signInWithPassword({ email, password });
        if (error)
          return res
            .status(401)
            .json({ error: "Check your credentials and email verification." });
        if (!data.session) return res.json({ verify: true });
        id = data.session.user.id;
        await q(
          "insert into twiggy.users (id,email,kind) values($1,$2,'supabase') on conflict(id) do nothing",
          [id, email],
        );
      } else if (signup) {
        const salt = randomBytes(16).toString("hex");
        id = randomUUID();
        const created = await q(
          "insert into twiggy.users(id,email,password_hash,kind)values($1,$2,$3,'local') on conflict(email) do nothing returning id",
          [
            id,
            email,
            salt + ":" + (await derive(password, salt)).toString("hex"),
          ],
        );
        if (!created.length)
          return res
            .status(409)
            .json({ error: "Account unavailable. Try signing in." });
      } else {
        const [u] = await q(
          "select * from twiggy.users where email=$1 and kind='local'",
          [email],
        );
        const [salt, key] = u?.password_hash.split(":") || ["missing", ""];
        const test = await derive(password, salt);
        if (!u || !timingSafeEqual(test, Buffer.from(key, "hex")))
          return res
            .status(401)
            .json({ error: "Incorrect email or password." });
        id = u.id;
      }
      res
        .cookie("sid", await issue(id, 720), {
          httpOnly: true,
          sameSite: "strict",
          secure: process.env.NODE_ENV === "production",
          maxAge: 43200000,
        })
        .json({ ok: true });
    },
  );
  api.get("/api/restaurants", async (req, res) => {
    const city = z.enum(Object.keys(cities)).parse(req.query.city);
    const search = z.string().max(80).default("").parse(req.query.q);
    res.json(
      await q(
        "select id,name,cuisine,is_open,rating,open_hours from twiggy.restaurants where city=$1 and strpos(lower(name||' '||cuisine), lower($2))>0 order by is_open desc,rating desc,id",
        [city, search],
      ),
    );
  });
  api.get("/api/menu/:id", async (req, res) => {
    res.json(
      await q(
        "select * from twiggy.dishes where restaurant_id=$1 order by name,id",
        [req.params.id],
      ),
    );
  });
  api.use("/api", async (req, res, next) => {
    const token = req.headers.authorization
      ? req.headers.authorization.match(/^Bearer (.+)$/i)?.[1]
      : req.cookies.sid;
    if (!token) return res.sendStatus(401);
    const [user] = await q(
      "select u.id,u.email,u.profile,u.kind from twiggy.sessions s join twiggy.users u on s.owner=u.id where digest=$1 and expires>now()",
      [hash(token)],
    );
    if (!user) return res.sendStatus(401);
    res.locals = { user, digest: hash(token) };
    next();
  });
  api.get("/api/me", (_, res) => res.json(res.locals.user));
  commerce(api, db);
  api.post("/api/profile", async (req, res) => {
    const p = profile.parse(req.body);
    await db.transaction(async (tx) => {
      await tx("update twiggy.users set profile=$1 where id=$2", [
        JSON.stringify(p),
        res.locals.user.id,
      ]);
      await tx(
        "delete from twiggy.confirmations where cart in (select id from twiggy.carts where owner=$1)",
        [res.locals.user.id],
      );
    });
    res.json(p);
  });
  api.post("/api/logout", async (_, res) => {
    await q("delete from twiggy.sessions where digest=$1", [res.locals.digest]);
    res.clearCookie("sid").json({ ok: true });
  });
  api.use(express.static("dist"));
  api.use(((e: any, _req, res, _next) => {
    if (e instanceof RuleError)
      return res.status(e.status).json({ error: e.message, code: e.code });
    if (e instanceof z.ZodError || e.status === 400)
      return res
        .status(400)
        .json({ error: "Please check the fields and try again." });
    console.error("Request failed", e.code ?? e.name);
    res.status(500).json({ error: "Service unavailable." });
  }) as express.ErrorRequestHandler);
  return api;
}
