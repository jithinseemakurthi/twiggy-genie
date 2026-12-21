import assert from "node:assert/strict";
export async function checkoutCheck(base: string) {
  let token = "";
  async function request(path: string, body?: object, expected = 200) {
    const response = await fetch(base + "/api/" + path, {
      headers: {
        "Content-Type": "application/json",
        Authorization: token ? "Bearer " + token : "",
      },
      method: body ? "POST" : "GET",
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(
      response.status,
      expected,
      path + " returned " + response.status + " " + (data.error || ""),
    );
    return data;
  }
  const profile = {
    city: "Bengaluru",
    diet: "veg",
    allergens: ["peanut"],
    budget: 2500,
  };
  token = (await request("eval/token", profile)).token;
  try {
    const matches = await request("search", {
      restaurant: "R001",
      maxPrice: 350,
    });
    assert(matches.some((d: any) => d.id === "D0001"));
    assert(
      matches.every(
        (d: any) =>
          d.veg_type === "veg" &&
          !d.allergens.includes("peanut") &&
          d.eta >= d.prep_minutes &&
          !("description" in d),
      ),
    );
    for (const [dish, quantity, code] of [
      ["D0002", 1, "DIET"],
      ["D0010", 1, "ALLERGEN"],
      ["D0001", 8, "BUDGET"],
      ["D0301", 1, "CLOSED"],
    ]) {
      assert.equal(
        (await request("cart", { action: "add", dish, quantity }, 409)).code,
        code,
      );
    }
    await request("cart", { action: "add", dish: "D0001" });
    const preview = () => request("orders/preview", {});
    const confirm = (p: any) => ({
      confirmed: true,
      confirmationId: p.confirmationId,
      secondApproval: p.secondApproval,
    });
    const stale = await preview();
    const cart = await request("cart", {
      action: "set",
      dish: "D0001",
      quantity: 6,
    });
    assert.equal(cart.total, 2058);
    await request("orders/place", confirm(stale), 409);
    const first = await preview();
    const second = await request("orders/place", confirm(first));
    assert.equal(second.secondApproval, true);
    assert.notEqual(first.confirmationId, second.confirmationId);
    assert.equal((await request("orders")).length, 0);
    const results = await Promise.all(
      [1, 2].map(() =>
        fetch(base + "/api/orders/place", {
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
          },
          method: "POST",
          body: JSON.stringify(confirm(second)),
        }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const orders = await request("orders");
    assert.equal(orders.length, 1);
    assert.equal((await request("cart")).items.length, 0);
    const path = "orders/" + orders[0].id;
    assert.equal((await request(path + "/cancel", {})).status, "CANCELLED");
    assert.equal((await request(path)).status, "CANCELLED");
    console.log("Checkout safety and cancellation passed");
  } finally {
    await request("logout", {});
  }
}
