import Zip from "adm-zip";
import { createHash } from "node:crypto";
import { readFileSync, mkdirSync, writeFileSync, existsSync } from "node:fs";
import type { DB } from "./db.ts";
const tables = { restaurants: 120, dishes: 3000, intents: 40 };
export async function download() {
  if (!Object.keys(tables).every((t) => existsSync("data/" + t + ".json"))) {
    const res = await fetch(
      "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip",
    );
    const bytes = Buffer.from(await res.arrayBuffer());
    if (
      createHash("sha256").update(bytes).digest("hex") !==
      "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f"
    )
      throw Error("Dataset checksum mismatch");
    const zip = new Zip(bytes);
    mkdirSync("data", { recursive: true });
    for (const t of Object.keys(tables))
      writeFileSync(
        "data/" + t + ".json",
        zip.readFile("twiggy_genie_v1/" + t + ".json")!,
      );
  }
}
export async function seed(db: DB) {
  await download();
  const q = db.query;
  await q("begin");
  try {
    for (const [t, count] of Object.entries(tables)) {
      const rows = JSON.parse(readFileSync("data/" + t + ".json", "utf8"));
      if (
        rows.length !== count ||
        new Set(rows.map((r: any) => r.id)).size !== count
      )
        throw Error("Invalid " + t);
      const columns = (
        await q(
          "select column_name from information_schema.columns where table_schema='twiggy' and table_name=$1 and column_name <> 'id'",
          [t],
        )
      ).map((r) => r.column_name);
      await q(
        "insert into twiggy." +
          t +
          " select * from jsonb_populate_recordset(null::twiggy." +
          t +
          ",$1::jsonb) on conflict(id) do update set " +
          columns.map((c) => c + "=excluded." + c).join(","),
        [JSON.stringify(rows)],
      );
      if (
        Number((await q("select count(*) n from twiggy." + t))[0].n) !== count
      )
        throw Error("Unexpected " + t + " count");
    }
    if (
      (await q("select count(distinct city) n from twiggy.restaurants"))[0].n !=
        6 ||
      (
        await q(
          "select restaurant_id from twiggy.dishes group by restaurant_id having count(*)<>25",
        )
      ).length
    )
      throw Error("Invalid catalog");
    await q("commit");
    console.log("Verified 6 cities, 120 restaurants, 3000 dishes, 40 intents");
  } catch (e) {
    await q("rollback");
    throw e;
  }
}
