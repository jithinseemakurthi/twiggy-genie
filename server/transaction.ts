import type pg from "pg";
export type Query = (sql: string, args?: unknown[]) => Promise<any[]>;
export type Work<T> = (q: Query) => Promise<T>;
export async function pgTransaction<T>(
  client: pg.Client | pg.PoolClient,
  work: Work<T>,
) {
  await client.query("BEGIN");
  try {
    const value = await work(
      async (sql, args) => (await client.query(sql, args)).rows,
    );
    await client.query("COMMIT");
    return value;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  }
}
