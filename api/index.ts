import pg from "pg";
import express from "express";
import { app } from "../server/app.js";
import { pgTransaction } from "../server/transaction.js";
function service() {
  if (!process.env.DATABASE_URL) {
    const preview = express();
    preview.get("/api/health", (_, res) => res.json({ auth: "preview" }));
    preview.use((_, res) =>
      res.status(503).json({ error: "Account services are not configured." }),
    );
    return preview;
  }
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 10000,
  });
  pool.on("error", (e) => console.error("Database connection lost", e.name));
  return app({
    async transaction(work) {
      const client = await pool.connect();
      try {
        return await pgTransaction(client, work);
      } finally {
        client.release();
      }
    },
    query: async (sql, args) => (await pool.query(sql, args)).rows,
    close: () => pool.end(),
  });
}
export default service();
