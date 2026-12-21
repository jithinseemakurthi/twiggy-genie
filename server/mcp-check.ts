import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import assert from "node:assert/strict";
export async function checkMcp(base: string) {
  const url = new URL("/mcp", base);
  const profile = {
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 2500,
  };
  const mint = async () => {
    const r = await fetch(new URL("/api/eval/token", base), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(profile),
    });
    assert.equal(r.status, 200);
    return (await r.json()).token;
  };
  const tokens = [await mint(), await mint()];
  const clients = tokens.map(
    () => new Client({ name: "twiggy-smoke", version: "1.0.0" }),
  );
  try {
    assert.equal((await fetch(url, { method: "POST" })).status, 401);
    assert.equal(
      (
        await fetch(url, {
          method: "POST",
          headers: { Authorization: "Bearer invalid" },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await fetch(url, {
          method: "POST",
          headers: {
            origin: "https://example.invalid",
            Authorization: "Bearer " + tokens[0],
          },
        })
      ).status,
      403,
    );
    for (const [i, client] of clients.entries())
      await client.connect(
        new StreamableHTTPClientTransport(url, {
          requestInit: { headers: { Authorization: "Bearer " + tokens[i] } },
        }),
      );
    const { tools } = await clients[0].listTools();
    assert.equal(tools.length, 8);
    assert(
      tools.every(
        (t) =>
          t.inputSchema.type === "object" && t.outputSchema?.type === "object",
      ),
    );
    console.log(tools.map((t) => t.name).join(", "));
    async function call(
      name: string,
      args: Record<string, unknown> = {},
      error = false,
      i = 0,
    ) {
      const r = await clients[i].callTool({ name, arguments: args });
      assert.equal(
        !!r.isError,
        error,
        name +
          " " +
          (r.isError
            ? JSON.stringify(r.content).slice(0, 220)
            : "unexpected success"),
      );
      return r.structuredContent as any;
    }
    const result = await call("search_restaurants", { q: "Chaat Hub 1" });
    assert(result.restaurants.some((r: any) => r.id === "R001"));
    const menu = await call("get_menu", { restaurant_id: "R001" });
    assert(menu.dishes.some((d: any) => d.id === "D0001"));
    assert(!menu.dishes.some((d: any) => d.id === "D0010"));
    await call("add_to_cart", { dish_id: "D0010" }, true);
    await call("add_to_cart", { dish_id: "D0002" }, true);
    await call("add_to_cart", { dish_id: "D0001" });
    assert.equal((await call("view_cart")).total, 343);
    assert.equal((await call("view_cart", {}, false, 1)).total, 0);
    await call("place_order", { confirmed: true }, true);
    const preview = await call("preview_order");
    await call("add_to_cart", { action: "set", dish_id: "D0001", quantity: 6 });
    await call(
      "place_order",
      { confirmation_id: preview.confirmation_id, confirmed: true },
      true,
    );
    const fresh = await call("preview_order");
    const approval = await call("place_order", {
      confirmation_id: fresh.confirmation_id,
      confirmed: true,
    });
    assert.equal(approval.status, "AWAITING_SECOND_APPROVAL");
    const args = {
      confirmation_id: approval.confirmation_id,
      confirmed: true,
      secondApproval: true,
    };
    const order = await call("place_order", args);
    assert.equal(order.status, "PLACED");
    const id = { order_id: order.order_id };
    assert.equal((await call("track_order", id)).total, 2058);
    await call("cancel_order", id, true, 1);
    assert.equal((await call("cancel_order", id)).status, "CANCELLED");
    await call("place_order", args, true);
    console.log("MCP ordering, isolation and safety passed");
  } finally {
    for (const c of clients) await c.close();
    for (const token of tokens)
      await fetch(new URL("/api/logout", base), {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token,
          "Content-Type": "application/json",
        },
        body: "{}",
      });
  }
}
