import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { readFileSync } from "node:fs";
import { pgTransaction, type Work } from "./transaction.js";
export async function connect(memory = false, initialize = false) {
  const url = memory ? undefined : process.env.DATABASE_URL;
  const db = url
    ? new pg.Client({ connectionString: url })
    : new PGlite(memory ? "memory://" : ".local");
  if (db instanceof pg.Client) await db.connect();
  const schema = readFileSync("server/schema.sql", "utf8");
  if (db instanceof pg.Client) {
    if (initialize) await db.query(schema);
  } else await db.exec(schema);
  async function query(sql: string, args: unknown[] = []): Promise<any[]> {
    if (db instanceof pg.Client) return (await db.query(sql, args)).rows;
    return (await db.query(sql, args)).rows;
  }
  return {
    query,
    async transaction<T>(work: Work<T>): Promise<T> {
      if (db instanceof pg.Client) {
        const client = new pg.Client({ connectionString: url });
        await client.connect();
        try {
          return await pgTransaction(client, work);
        } finally {
          await client.end();
        }
      }
      return db.transaction((tx) =>
        work(async (sql, args) => (await tx.query(sql, args)).rows),
      );
    },
    close: () => (db instanceof pg.Client ? db.end() : db.close()),
  };
}
export type DB = Awaited<ReturnType<typeof connect>>;
