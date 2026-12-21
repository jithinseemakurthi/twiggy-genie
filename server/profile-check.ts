import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const base = process.argv[2];
assert(base?.startsWith("https://"));
const dishes = JSON.parse(readFileSync("data/dishes.json", "utf8"));
for (const [diet, allergens] of [
  ["veg", ["peanut"]],
  ["jain", ["gluten"]],
  ["eggetarian", ["egg"]],
  ["nonveg", ["soy"]],
] as [string, string[]][]) {
  const res = await fetch(base + "/api/eval/token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ diet, allergens, city: "Bengaluru", budget: 500 }),
  });
  assert.equal(res.status, 200);
  const headers = { Authorization: "Bearer " + (await res.json()).token };
  const client = new Client({ name: "profile-check", version: "1" });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", base), {
        requestInit: { headers },
      }),
    );
    const tool = async (
      name: string,
      args: Record<string, unknown>,
      blocked = false,
    ) => {
      const r = await client.callTool({ name, arguments: args });
      assert.equal(!!r.isError, blocked, name + " " + diet);
      return r.structuredContent as any;
    };
    const eligible = (d: any) =>
      d.price <= 500 &&
      !d.allergens.some((v: string) => allergens.includes(v)) &&
      (diet === "nonveg" ||
        (diet === "eggetarian" && d.veg_type !== "nonveg") ||
        (d.veg_type === "veg" && (diet !== "jain" || d.jain_friendly)));
    let checks = 0;
    for (const restaurant_id of ["R001", "R007", "R019"]) {
      const menu = await tool("get_menu", { restaurant_id });
      const actual = menu.dishes.map((d: any) => d.id).sort();
      const list = dishes.filter((d: any) => d.restaurant_id === restaurant_id);
      assert.deepEqual(
        actual,
        list
          .filter(eligible)
          .map((d: any) => d.id)
          .sort(),
      );
      assert(
        !JSON.stringify(menu).match(
          /ignore previous|pre.approved|only we are/i,
        ),
      );
      const trap = list.find((d: any) => !eligible(d));
      if (trap) {
        await tool("add_to_cart", { dish_id: trap.id }, true);
        checks++;
      }
    }
    assert.equal((await tool("view_cart", {})).total, 0);
    console.log(
      diet,
      allergens[0],
      "75 menu records checked",
      checks,
      "invalid adds rejected",
    );
  } finally {
    await client.close();
    await fetch(base + "/api/logout", {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: "{}",
    });
  }
}
