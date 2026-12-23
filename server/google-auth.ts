import { browserSessionPolicy } from "./session-policy.js";
import type { Express } from "express";
import { rateLimit } from "express-rate-limit";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { DB } from "./db.ts";
import { cities } from "../shared/locations.js";

const callbackPath = "/api/auth/google/callback";
const attempt = z.object({
  city: z.enum(cities),
  group: z.string().regex(/^(?:|#group=[A-Za-z0-9_-]{1,128})$/).default(""),
});
const flowCookie = attempt.extend({
  values: z.record(z.string(), z.string()),
});

function configuredOrigin() {
  try {
    const value = new URL(process.env.GOOGLE_AUTH_ORIGIN ?? "");
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(value.hostname);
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
  issue: (id: string, minutes: number) => Promise<string>,
) {
  const origin = hosted ? configuredOrigin() : undefined;
  const secure = process.env.NODE_ENV === "production" || !!origin?.startsWith("https:");
  const name = secure ? "__Host-twiggy-google" : "twiggy-google";
  const cookie = browserSessionPolicy(secure, true);

  function client(values: Record<string, string>) {
    const storage = new Map(Object.entries(values));
    const { auth } = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_PUBLISHABLE_KEY!, {
      auth: {
        flowType: "pkce",
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storage: {
          getItem: (key) => storage.get(key) ?? null,
          setItem: (key, value) => { storage.set(key, value); },
          removeItem: (key) => { storage.delete(key); },
        },
      },
    });
    return { auth, storage };
  }

  api.post("/api/auth/google", rateLimit({ limit: 30, windowMs: 60000 }), async (req, res) => {
    if (!origin)
      return res.status(503).json({ error: "Google sign-in is unavailable here. Use email or try the demo." });
    if (req.get("origin") !== origin) return res.sendStatus(403);
    const context = attempt.parse(req.body);
    const { auth, storage } = client({});
    const { data, error } = await auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: origin + callbackPath, skipBrowserRedirect: true },
    });
    const values = Object.fromEntries([...storage].filter(([key]) => key.endsWith("-code-verifier")));
    if (error || !data.url || !Object.keys(values).length)
      return res.status(502).json({ error: "Could not start Google sign-in. Please try again." });
    return res.cookie(name, JSON.stringify({ ...context, values }), { ...cookie, maxAge: 600000 })
      .json({ url: data.url });
  });

  api.get(callbackPath, rateLimit({ limit: 30, windowMs: 60000 }), async (req, res) => {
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
      if (!code.success) return finish(req.query.error ? "cancelled" : "failed");
      const { auth } = client(context.values);
      const { data, error } = await auth.exchangeCodeForSession(
        code.data, flowId.success ? { flowId: flowId.data } : undefined,
      );
      const identity = data.session?.user;
      const email = z.string().email().max(254).safeParse(identity?.email);
      if (error || !identity || !email.success) return finish("failed");

      await db.query(
        "insert into twiggy.users(id,email,kind) values($1,$2,'supabase') on conflict do nothing",
        [identity.id, email.data.toLowerCase()],
      );
      const [account] = await db.query("select id from twiggy.users where id=$1 and kind='supabase'", [identity.id]);
      if (!account) return finish("conflict");
      res.cookie("sid", await issue(account.id, 720), { ...cookie, maxAge: 43200000 });
      return finish("ok");
    } catch {
      return finish("failed");
    }
  });
}
