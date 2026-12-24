import { browserSessionPolicy } from "./session-policy.js";
import { createHash, randomBytes } from "node:crypto";
import type { Express, Response } from "express";
import { createClient, type Session } from "@supabase/supabase-js";
import { z } from "zod";
import type { DB } from "./db.ts";
import { cities } from "../shared/locations.js";

const callbackPath = "/api/auth/google/callback";
const attempt = z.object({
  city: z.enum(cities),
  group: z
    .string()
    .regex(/^(?:|#group=[A-Za-z0-9_-]{1,128})$/)
    .default(""),
});
const flowCookie = attempt.extend({
  values: z.record(z.string(), z.string()),
});

function configuredOrigin() {
  try {
    const value = new URL(process.env.GOOGLE_AUTH_ORIGIN ?? "");
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(
      value.hostname,
    );
    if (value.protocol === "https:" || (loopback && value.protocol === "http:"))
      return value.origin;
  } catch {
    // Google sign-in is optional.
  }
}

export function googleAuth(
  api: Express,
  db: DB,
  hosted: boolean,
  issue: (
    id: string,
    minutes: number,
    providerToken: string,
  ) => Promise<string>,
) {
  const origin = hosted ? configuredOrigin() : undefined;
  const secure =
    process.env.NODE_ENV === "production" || !!origin?.startsWith("https:");
  const name = secure ? "__Host-twiggy-google" : "twiggy-google";
  const cookie = browserSessionPolicy(secure, true);

  function client(values: Record<string, string>) {
    const storage = new Map(Object.entries(values));
    const { auth } = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_PUBLISHABLE_KEY!,
      {
        auth: {
          flowType: "pkce",
          autoRefreshToken: false,
          detectSessionInUrl: false,
          storage: {
            getItem: (key) => storage.get(key) ?? null,
            setItem: (key, value) => {
              storage.set(key, value);
            },
            removeItem: (key) => {
              storage.delete(key);
            },
          },
        },
      },
    );
    return { auth, storage };
  }

  async function establishSession(res: Response, session: Session) {
    const identity = session.user;
    const email = z.string().email().max(254).safeParse(identity?.email);
    if (!identity || !email.success) return "failed";

    await db.query(
      "insert into twiggy.users(id,email,kind) values($1,$2,'supabase') on conflict do nothing",
      [identity.id, email.data.toLowerCase()],
    );
    const [account] = await db.query(
      "select id from twiggy.users where id=$1 and kind='supabase'",
      [identity.id],
    );
    if (!account) return "conflict";
    res.cookie("sid", await issue(account.id, 60, session.access_token), {
      ...browserSessionPolicy(secure),
      maxAge: 3600000,
    });
    return "ok";
  }

  // Google Identity Services presents the site's own origin. Keep the
  // unhashed challenge in an HttpOnly cookie and let Supabase verify the ID token.
  const nonceName = secure ? "__Host-twiggy-gsi" : "twiggy-gsi";
  const nonceCookie = browserSessionPolicy(secure);
  api.post("/api/auth/google/nonce", (req, res) => {
    if (!origin || req.get("origin") !== origin) return res.sendStatus(403);
    const nonce = randomBytes(32).toString("hex");
    res.cookie(nonceName, nonce, { ...nonceCookie, maxAge: 600000 });
    return res.json({
      nonce: createHash("sha256").update(nonce).digest("hex"),
    });
  });
  api.post("/api/auth/google/credential", async (req, res) => {
    if (!origin || req.get("origin") !== origin) return res.sendStatus(403);
    const nonce = z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .safeParse(req.cookies[nonceName]);
    const token = z.string().min(1).max(12000).safeParse(req.body?.credential);
    res.clearCookie(nonceName, nonceCookie);
    if (!nonce.success || !token.success)
      return res
        .status(400)
        .json({ error: "Google sign-in expired. Reopen the sign-in window." });
    const { auth } = client({});
    const { data, error } = await auth.signInWithIdToken({
      provider: "google",
      token: token.data,
      nonce: nonce.data,
    });
    if (error || !data.session?.user.email_confirmed_at)
      return res
        .status(401)
        .json({
          error: "Google could not verify this sign-in. Please try again.",
        });
    const result = await establishSession(res, data.session);
    if (result !== "ok")
      return res
        .status(409)
        .json({ error: "Use the original sign-in method for this account." });
    return res.json({ ok: true });
  });

  api.post("/api/auth/google", async (req, res) => {
    if (!origin)
      return res
        .status(503)
        .json({
          error:
            "Google sign-in is unavailable here. Use email or try the demo.",
        });
    if (req.get("origin") !== origin) return res.sendStatus(403);
    const context = attempt.parse(req.body);
    const { auth, storage } = client({});
    const { data, error } = await auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: origin + callbackPath, skipBrowserRedirect: true },
    });
    const values = Object.fromEntries(
      [...storage].filter(([key]) => key.endsWith("-code-verifier")),
    );
    if (error || !data.url || !Object.keys(values).length)
      return res
        .status(502)
        .json({ error: "Could not start Google sign-in. Please try again." });
    return res
      .cookie(name, JSON.stringify({ ...context, values }), {
        ...cookie,
        maxAge: 600000,
      })
      .json({ url: data.url });
  });

  api.get(callbackPath, async (req, res) => {
    res.clearCookie(name, cookie);
    res.set("Referrer-Policy", "no-referrer");
    let context: z.infer<typeof flowCookie> | undefined;
    const finish = (result: string) => {
      const params = new URLSearchParams({ google: result });
      if (context) params.set("city", context.city);
      return res.redirect(303, "/?" + params + (context?.group ?? ""));
    };
    if (!origin) return finish("unavailable");
    try {
      context = flowCookie.parse(JSON.parse(req.cookies[name] ?? "null"));
      const code = z.string().min(1).max(512).safeParse(req.query.code);
      const flowId = z.string().uuid().safeParse(req.query.flow_id);
      if (!code.success)
        return finish(req.query.error ? "cancelled" : "failed");
      const { auth } = client(context.values);
      const { data, error } = await auth.exchangeCodeForSession(
        code.data,
        flowId.success ? { flowId: flowId.data } : undefined,
      );
      if (error || !data.session) return finish("failed");
      return finish(await establishSession(res, data.session));
    } catch {
      return finish("failed");
    }
  });
}
