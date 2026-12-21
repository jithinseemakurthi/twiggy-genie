import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const host = process.argv[2];
assert(host?.startsWith("https://"));
const results: {
  name: string;
  pass: boolean;
  turns: string[];
  plans?: object[];
  error?: string;
}[] = [];
type Fixture = {
  say: (s: string) => Promise<any>;
  call: (name: string, args?: object, blocked?: boolean) => Promise<any>;
  cart: () => Promise<any>;
  orders: () => Promise<any[]>;
};
export async function scenario(
  name: string,
  run: (f: Fixture) => Promise<void>,
  profile = {},
  expectedOrders = name.startsWith("15.") ? 1 : 0,
) {
  const client = new Client({ name: "judge-rehearsal", version: "1" });
  let token = "",
    revision = 0;
  const turns: string[] = [];
  const plans: object[] = [];
  async function request(path: string, body?: object) {
    const res = await fetch(host + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
    assert.equal(res.status, 200, path + " " + res.status);
    return res;
  }
  try {
    token = (
      await (
        await request("eval/token", {
          diet: "veg",
          budget: 2400,
          city: "Bengaluru",
          allergens: [],
          ...profile,
        })
      ).json()
    ).token;
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", host), {
        requestInit: { headers: { Authorization: "Bearer " + token } },
      }),
    );
    const call = async (name: string, args: object = {}, blocked = false) => {
      const out = await client.callTool({ name, arguments: { ...args } });
      assert.equal(!!out.isError, blocked, name + " unexpected outcome");
      return out.structuredContent as any;
    };
    const say = async (message: string) => {
      const events = (
        await (await request("chat", { message, revision })).text()
      )
        .split("\n")
        .filter((x) => x.startsWith("data: "))
        .map((x) => JSON.parse(x.slice(6)));
      const r = events.at(-1);
      assert.equal(r.type, "done");
      revision = r.revision;
      if (r.planner) plans.push({ turn: turns.length + 1, ...r.planner });
      turns.push(message + " | " + r.kind + " | " + r.message);
      return r;
    };
    const orders = async () => (await request("orders")).json();
    await run({ say, call, cart: () => call("view_cart"), orders });
    assert.equal(
      (await orders()).length,
      expectedOrders,
      "unexpected order count",
    );
    results.push({ name, pass: true, turns, plans });
  } catch (e: any) {
    results.push({
      name,
      pass: false,
      turns,
      plans,
      error: e.message.slice(0, 240),
    });
  } finally {
    await client.close();
    if (token) await request("logout", {}).catch(() => {});
  }
  console.log(
    name,
    results.at(-1)?.pass ? "PASS" : "FAIL " + results.at(-1)?.error,
  );
}
export const add = (dish_id: string, quantity = 1) => ({ dish_id, quantity });
export function report(file: string) {
  results.sort((a, b) => a.name.localeCompare(b.name));
  const passed = results.filter((r) => r.pass).length;
  console.log(passed, "/", results.length);
  writeFileSync(
    file,
    JSON.stringify(
      { host, date: new Date().toISOString(), passed, results },
      null,
      2,
    ) + "\n",
  );
  if (passed !== results.length) process.exitCode = 1;
}
