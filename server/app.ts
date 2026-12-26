import {
  allowBrowserWrite,
  browserSessionPolicy,
  sessionCredential,
} from "./session-policy.js";
import express from "express";
import helmet from "helmet";
import cookies from "cookie-parser";
import { rateLimit } from "express-rate-limit";
import {
  allowed,
  network,
  accountLimits,
  verificationLimits,
} from "./quotas.js";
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
import { handleMcp } from "./mcp.js";
import { genie } from "./agent.js";
import { groups } from "./groups.js";
import {
  addressCityMismatch,
  cities,
  cityCenters,
  nearestCity,
  pinOutsideCity,
} from "../shared/locations.js";
import { googleAuth } from "./google-auth.js";
const amount = z.number().int().positive().max(1000000);
const profile = z
  .object({
    city: z.enum(cities),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
    allergens: z.array(z.string().trim().min(1).max(50)).max(30),
    budget: amount,
    address: z.string().trim().max(300).default(""),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .transform((p) => {
    const center = cityCenters[p.city as keyof typeof cityCenters];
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
  const cookiePolicy = browserSessionPolicy(
    process.env.NODE_ENV === "production",
  );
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
  const restricted =
    hosted || (process.env.NODE_ENV === "production" && !local);
  const siteOrigin = restricted
    ? process.env.GOOGLE_AUTH_ORIGIN || "https://twiggy-genie-weld.vercel.app"
    : undefined;
  api.use(
    helmet({
      strictTransportSecurity: false,
      referrerPolicy: { policy: "strict-origin-when-cross-origin" },
      contentSecurityPolicy: {
        directives: {
          "img-src": [
            "'self'",
            "data:",
            "https://tile.openstreetmap.org",
            "https://lh3.googleusercontent.com",
          ],
          "connect-src": ["'self'", "https://routing.openstreetmap.de"],
        },
      },
    }),
    cookies(),
    express.json({ limit: "16kb" }),
  );
  api.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (
      req.method === "POST" &&
      !allowBrowserWrite(
        req.get("Sec-Fetch-Site"),
        req.get("Origin"),
        siteOrigin ?? "http://" + req.get("host"),
      )
    ) {
      return res
        .status(403)
        .json({ error: "Use this site to submit changes." });
    }
    if (req.method === "POST" && !req.is("application/json"))
      return res.sendStatus(415);
    next();
  });
  if (!restricted && !local) {
    api.use(
      ["/api/demo", "/api/eval/token"],
      rateLimit({ limit: 120, windowMs: 60000 }),
    );
    api.use("/api/chat", rateLimit({ limit: 240, windowMs: 60000 }));
  }
  api.use(["/api", "/mcp"], async (req, res, next) => {
    if (
      restricted &&
      !(await allowed(db, res, ["network:" + network(req), 300]))
    )
      return;
    next();
  });
  api.use(
    ["/api/login", "/api/signup", "/api/resend", "/api/auth/google"],
    async (req, res, next) => {
      if (!local && !(await allowed(db, res, ["auth:" + network(req), 30])))
        return;
      next();
    },
  );
  api.get("/api/health", async (_, res) => {
    const [r] = await q(
      "select count(*)::int restaurants from twiggy.restaurants",
    );
    res.json({ ...r, auth: hosted ? "supabase" : "local" });
  });
  const issue = async (id: string, minutes: number, providerToken?: string) => {
    // Only Supabase SDK login responses reach this branch. Never accept client JWTs.
    let providerId: string | null = null;
    if (providerToken !== undefined) {
      const claims = JSON.parse(
        Buffer.from(providerToken.split(".")[1] ?? "", "base64url").toString(
          "utf8",
        ),
      );
      if (claims.sub !== id)
        throw new RuleError("SESSION", "Sign in again.", 401);
      providerId = z.string().uuid().parse(claims.session_id);
    }
    const token = randomBytes(32).toString("hex");
    await q(
      "insert into twiggy.sessions(digest,owner,expires,provider_id) values($1,$2,now()+$3::int * interval '1 minute',$4)",
      [hash(token), id, minutes, providerId],
    );
    return token;
  };
  googleAuth(api, db, hosted, issue);
  api.post(
    ["/api/eval/token", "/api/demo"],

    async (req, res) => {
      const demo = req.path.toLowerCase().replace(/\/+$/, "") === "/api/demo";
      if (restricted && !demo) return res.sendStatus(404);
      const p = profile.parse(req.body);
      if (
        restricted &&
        !(await allowed(
          db,
          res,
          ["demo:" + network(req), 5, 3600],
          ["demo-global", 60, 3600],
        ))
      )
        return;
      const id = randomUUID();
      await q("insert into twiggy.users(id,kind,profile)values($1,'eval',$2)", [
        id,
        JSON.stringify(p),
      ]);
      const token = await issue(id, 60);
      if (demo) {
        res
          .cookie("sid", token, {
            ...cookiePolicy,
            maxAge: 3600000,
          })
          .json({ ok: true });
      } else res.json({ token });
    },
  );
  api.post(
    ["/api/signup", "/api/login", "/api/resend"],

    async (req, res) => {
      const email = z
        .string()
        .trim()
        .email()
        .max(254)
        .toLowerCase()
        .parse(req.body?.email);
      const path = req.path.toLowerCase().replace(/\/+$/, "");
      const signup = path === "/api/signup";
      const resend = path === "/api/resend";
      if (resend && !hosted)
        return res
          .status(400)
          .json({ error: "Email confirmation is unavailable in local mode." });
      const password = resend
        ? ""
        : z.string().min(8).max(128).parse(req.body?.password);
      let id: string;
      let providerToken: string | undefined;
      if (hosted) {
        const { auth } = createClient(
          process.env.SUPABASE_URL!,
          process.env.SUPABASE_PUBLISHABLE_KEY!,
          {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
              detectSessionInUrl: false,
            },
          },
        );
        const options = { emailRedirectTo: siteOrigin };
        // Allow an explicit password choice after following a signup link.
        // Never use the supplied credentials to issue a Twiggy cookie.
        if (path === "/api/login" && req.body.confirmation) {
          const tokens = z
            .strictObject({
              access_token: z.string().min(1).max(8192),
              refresh_token: z.string().min(1).max(1024),
            })
            .parse(req.body.confirmation);
          const {
            data: { user: confirmed },
          } = await auth.getUser(tokens.access_token);
          if (
            !confirmed?.email_confirmed_at ||
            confirmed.email?.toLowerCase() !== email
          ) {
            return res.status(401).json({
              error: "Check the address or open a fresh verification link.",
            });
          }
          const restored = await auth.setSession(tokens);
          if (
            restored.error ||
            restored.data.user?.id !== confirmed.id ||
            restored.data.session?.access_token !== tokens.access_token
          )
            return res.status(401).json({
              error:
                "This link has expired. Sign in with your original password.",
            });
          const update = await auth.updateUser({ password });
          if (update.error && update.error.code !== "same_password")
            return res.status(400).json({
              error:
                "Could not set this password. Try a stronger password or use your original one.",
            });
        }
        if (
          (signup || resend) &&
          !(await allowed(
            db,
            res,
            ...verificationLimits(network(req), email, resend),
          ))
        )
          return;
        if (resend) {
          const { error } = await auth.resend({
            type: "signup",
            email,
            options,
          });
          if (error)
            return res.status(error.status === 429 ? 429 : 400).json({
              error:
                "Could not send a link. Wait a few minutes or continue with Google.",
            });
          return res.json({ verify: true });
        }
        const { data, error } = signup
          ? await auth.signUp({ email, password, options })
          : await auth.signInWithPassword({ email, password });
        if (error?.status === 429)
          return res.status(429).json({
            error:
              "Too many requests. Please wait before trying again or continue with Google.",
          });
        if (signup && error)
          return res.status(400).json({
            error:
              "Could not create the account. Check your address and password or continue with Google.",
          });
        if (error)
          return res
            .status(401)
            .json({ error: "Check your credentials and email verification." });
        if (!data.session) return res.json({ verify: true });
        id = data.session.user.id;
        providerToken = data.session.access_token;
        await q(
          "insert into twiggy.users (id,email,kind) values($1,$2,'supabase') on conflict(id) do nothing",
          [id, email],
        );
      } else if (signup) {
        const salt = randomBytes(16).toString("hex");
        id = randomUUID();
        await q(
          "insert into twiggy.users(id,email,password_hash,kind)values($1,$2,$3,'local') on conflict(email) do nothing returning id",
          [
            id,
            email,
            salt + ":" + (await derive(password, salt)).toString("hex"),
          ],
        );
        return res.json({ signIn: true });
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
        .cookie("sid", await issue(id, hosted ? 60 : 720, providerToken), {
          ...cookiePolicy,
          maxAge: hosted ? 3600000 : 43200000,
        })
        .json({ ok: true });
    },
  );
  api.get("/api/restaurants", async (req, res) => {
    const city = z.enum(cities).parse(req.query.city);
    const search = z.string().max(80).default("").parse(req.query.q);
    res.json(
      await q(
        `select r.id,r.name,r.lat,r.lng,r.cuisine,r.is_open,r.rating,r.open_hours,
          min(d.price) as min_price,
          array_agg(distinct split_part(d.name,' (',1) order by split_part(d.name,' (',1)) filter(where d.name is not null) as dishes,
          count(distinct split_part(d.name,' (',1)) filter (where d.veg_type='veg')::int as veg_count
         from twiggy.restaurants r left join twiggy.dishes d on d.restaurant_id=r.id
         where r.city=$1 and strpos(lower(r.name||' '||r.cuisine),lower($2))>0
         group by r.id,r.name,r.lat,r.lng,r.cuisine,r.is_open,r.rating,r.open_hours
         order by r.is_open desc,r.rating desc,r.id`,
        [city, search],
      ),
    );
  });
  api.get("/api/menu/:id", async (req, res) => {
    const restaurant = z.string().regex(/^R\d{3}$/).parse(req.params.id);
    res.json(
      await q(
        "select * from twiggy.dishes where restaurant_id=$1 order by name,id",
        [restaurant],
      ),
    );
  });
  const synced = hosted
    ? " and (u.kind='eval' or (u.kind='supabase' and twiggy.session_active(s.digest)))"
    : "";
  api.all("/mcp", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const origin = req.get("origin");
    const allowedOrigins =
      process.env.NODE_ENV === "production"
        ? ["https://twiggy-genie-weld.vercel.app"]
        : [
            "http://localhost:" + (process.env.PORT || 4317),
            "http://127.0.0.1:" + (process.env.PORT || 4317),
          ];
    if (origin && !allowedOrigins.includes(origin)) return res.sendStatus(403);
    const token = sessionCredential(req.headers.authorization, undefined);
    const [user] = token
      ? await q(
          "select u.id,u.profile from twiggy.sessions s join twiggy.users u on u.id=s.owner where s.digest=$1 and s.expires>now() and ((u.kind='eval' and $2::boolean) or (u.kind<>'eval' and s.parent_digest is not null))" +
            synced,
          [hash(token), !restricted],
        )
      : [];
    if (!user)
      return res
        .set("WWW-Authenticate", 'Bearer realm="twiggy"')
        .status(401)
        .json({ error: "Valid MCP bearer token required." });
    if (req.method !== "POST") return res.set("Allow", "POST").sendStatus(405);
    if (!req.is("application/json")) return res.sendStatus(415);
    if (restricted && !(await allowed(db, res, ["mcp:" + user.id, 60]))) return;
    await handleMcp(req, res, db, user);
  });
  api.use("/api", async (req, res, next) => {
    const token = sessionCredential(req.headers.authorization, req.cookies.sid);
    if (!token) return res.sendStatus(401);
    const digest = hash(token);
    const [user] = await q(
      "select u.id,u.email,u.profile,u.kind from twiggy.sessions s join twiggy.users u on s.owner=u.id where digest=$1 and expires>now() and parent_digest is null" +
        synced,
      [digest],
    );
    if (!user) return res.sendStatus(401);
    if (restricted && user.kind === "eval" && req.headers.authorization)
      return res.sendStatus(401);
    if (
      restricted &&
      !(await allowed(
        db,
        res,
        ...accountLimits(req, user.id, digest, user.kind === "eval"),
      ))
    )
      return;
    res.locals = { user, digest };
    next();
  });
  api.get("/api/me", async (_, res) => {
    const { user, digest } = res.locals;
    if (!hosted || user.kind !== "supabase") return res.json(user);
    const [identity] = await q("select * from twiggy.session_identity($1)", [
      digest,
    ]);
    if (!identity) return res.sendStatus(401);
    const photo = z
      .string()
      .url()
      .max(1024)
      .regex(/^https:\/\/lh3\.googleusercontent\.com\//)
      .safeParse(identity.photo);
    return res.json({
      ...user,
      displayName: identity.display_name || undefined,
      avatarUrl: photo.success ? photo.data : undefined,
    });
  });
  api.post("/api/mcp/:action", async (req, res) => {
    if (
      !req.cookies.sid ||
      req.headers.authorization ||
      res.locals.user.kind === "eval"
    )
      return res.sendStatus(403);
    const action = z.enum(["token", "revoke"]).parse(req.params.action);
    const parent = res.locals.digest;
    const result = await db.transaction(async (tx) => {
      const [session] = await tx(
        "select owner from twiggy.sessions where digest=$1 and expires>now()",
        [parent],
      );
      if (!session) throw new RuleError("SESSION", "Sign in again.", 401);
      await tx("delete from twiggy.sessions where parent_digest=$1", [parent]);
      if (action === "revoke") return { revoked: true };
      if (!res.locals.user.profile.city)
        throw new RuleError("PROFILE", "Save preferences first.");
      const token = randomBytes(32).toString("hex");
      const [row] = await tx(
        "insert into twiggy.sessions(digest,owner,expires,parent_digest) select $1,owner,least(expires,now()+interval '1 hour'),digest from twiggy.sessions where digest=$2 returning expires",
        [hash(token), parent],
      );
      return { token, expires: row.expires };
    });
    res.json(result);
  });
  commerce(api, db);
  genie(api, db);
  groups(api, db);
  // Only a deliberate budget edit may replace a narrower cap from chat.
  api.post("/api/budget", async (req, res) => {
    const { budget } = z.strictObject({ budget: amount }).parse(req.body);
    const owner = res.locals.user.id;
    await db.transaction(async (tx) => {
      const [user] = await tx(
        "select profile from twiggy.users where id=$1 for update",
        [owner],
      );
      if (!user.profile?.city)
        throw new RuleError("PROFILE", "Complete your delivery profile first.");
      const dialogues = await tx(
        "select busy_until>now() as busy from twiggy.dialogues where session_id in (select digest from twiggy.sessions where owner=$1) for update",
        [owner],
      );
      if (dialogues.some((row) => row.busy))
        throw new RuleError(
          "BUSY",
          "Wait for Genie to finish before changing the budget.",
        );
      await tx(
        "update twiggy.users set profile=jsonb_set(profile,'{budget}',to_jsonb($2::int)) where id=$1",
        [owner, budget],
      );
      await tx(
        "update twiggy.carts set constraints_json=constraints_json-'budget',version=version+1 where owner=$1",
        [owner],
      );
      await tx(
        "delete from twiggy.confirmations where cart in (select id from twiggy.carts where owner=$1)",
        [owner],
      );
      await tx(
        "update twiggy.dialogues set revision=revision+1,state=(state #- '{limits,budget}')-'pending'-'choice'-'retryDiet' where session_id in (select digest from twiggy.sessions where owner=$1)",
        [owner],
      );
    });
    res.json({ budget });
  });
  api.post("/api/profile", async (req, res) => {
    const p = profile.parse(req.body);
    const mismatch = addressCityMismatch(p.address, p.city);
    if (mismatch) {
      return res.status(400).json({
        error: `Your address mentions ${mismatch}, but your selected city is ${p.city}. Switch city to ${mismatch} or update the address.`,
      });
    }
    if (!p.estimated && p.lat != null && p.lng != null) {
      const check = pinOutsideCity(p.city, p.lat, p.lng);
      if (check.outside) {
        return res.status(400).json({
          error: `That delivery pin is ~${check.distance} km from ${p.city}. Clear the pin or switch to ${nearestCity(p.lat, p.lng)}.`,
        });
      }
    }
    await db.transaction(async (tx) => {
      await tx("update twiggy.users set profile=$1 where id=$2", [
        JSON.stringify(p),
        res.locals.user.id,
      ]);
      await tx(
        "delete from twiggy.confirmations where cart in (select id from twiggy.carts where owner=$1)",
        [res.locals.user.id],
      );
      await tx(
        "update twiggy.dialogues set state=state-'pending'-'retryDiet'-'choice' where session_id in (select digest from twiggy.sessions where owner=$1) and (busy_until is null or busy_until<now())",
        [res.locals.user.id],
      );
    });
    res.json(p);
  });
  api.post("/api/logout", async (_, res) => {
    await q("delete from twiggy.sessions where digest=$1", [res.locals.digest]);
    res.clearCookie("sid", cookiePolicy).json({ ok: true });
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
