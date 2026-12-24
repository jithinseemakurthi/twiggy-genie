import { createHash } from "node:crypto";
import type { Request, Response } from "express";
import type { DB } from "./db.js";

export type Budget = [string, number, number?];
// A 24-hour period can overlap at most 25 of these one-hour buckets.
// Cap app-initiated verification attempts at 250 even across a bucket reset.
export function verificationLimits(
  ip: string,
  email: string,
  resend: boolean,
): Budget[] {
  return [
    // Repeated clicks during the cooldown must not consume the hourly send allowance.
    ["verification-address:" + email, 1, 60],
    ...(resend ? [["resend:" + ip, 3, 3600] as Budget] : []),
    ["verification-ip:" + ip, 6, 3600],
    ["verification-global", 10, 3600],
  ];
}
export async function take(db: DB, [key, limit, seconds = 60]: Budget) {
  const bucket = createHash("sha256").update(key).digest("hex");
  const rows = await db.query(
    `insert into twiggy.quotas as q(bucket,hits,expires)
 values($1,1,now()+$2::int*interval '1 second')
 on conflict(bucket) do update set
 hits=case when q.expires<=now() then 1 else q.hits+1 end,
 expires=case when q.expires<=now() then excluded.expires else q.expires end
 where q.expires<=now() or q.hits<$3 returning hits`,
    [bucket, seconds, limit],
  );
  return rows.length === 1;
}
export async function allowed(db: DB, res: Response, ...limits: Budget[]) {
  for (const limit of limits)
    if (!(await take(db, limit))) {
      const [key] = limit;
      if (key.startsWith("verification-") || key.startsWith("resend:")) {
        const bucket = createHash("sha256").update(key).digest("hex");
        const [quota] = await db.query(
          "select ceil(extract(epoch from expires-now()))::int as seconds from twiggy.quotas where bucket=$1",
          [bucket],
        );
        const retryAfter = Math.max(1, quota?.seconds ?? 60);
        res
          .set("Retry-After", String(retryAfter))
          .status(429)
          .json({
            retryAfter,
            error: key.startsWith("verification-address:")
              ? "Check your inbox and spam folder for the latest link. Already verified? Sign in with your password."
              : "Verification emails are temporarily limited. You can still sign in with a verified account or Google.",
          });
        return false;
      }
      res
        .status(429)
        .json({ error: "Usage limit reached. Please try again later." });
      return false;
    }
  return true;
}
export function network(req: Request) {
  const ip =
    (process.env.VERCEL === "1" && req.get("x-vercel-forwarded-for")) ||
    req.socket.remoteAddress ||
    "unknown";
  return ip.split(",")[0].trim();
}
export function accountLimits(
  req: Request,
  id: string,
  digest: string,
  demo: boolean,
): Budget[] {
  const path = req.path.toLowerCase().replace(/\/+$/, "");
  if (path === "/chat" && req.method === "POST")
    return [
      ["session:" + digest, 12],
      ["chat:" + id, demo ? 20 : 100, 3600],
      [demo ? "demo-chat" : "member-chat", demo ? 240 : 1200, 3600],
    ];
  if (path.startsWith("/stream/")) return [["stream:" + id, 8]];
  if (path === "/group" && req.method === "POST")
    return [["rooms:" + id, demo ? 4 : 20, 3600]];
  if (req.method === "POST")
    return [
      ["writes:" + id, 60],
      ...(demo ? [["demo-writes:" + id, 200, 3600] as Budget] : []),
    ];
  return [["reads:" + id, 180]];
}
