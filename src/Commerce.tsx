import React, { useState, useEffect } from "react";
import { ShoppingBag, History, SlidersHorizontal, Trash2 } from "lucide-react";
type Call = (path: string, body?: any) => Promise<any>;
export function useCommerce(
  api: Call,
  user: any,
  panel: string,
  open: (name: string) => void,
  warn: (s: string) => void,
) {
  const [cart, setCart] = useState<any>(null),
    [orders, setOrders] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [matches, setMatches] = useState<any[]>([]),
    [limits, setLimits] = useState<any>({}),
    [swap, setSwap] = useState("");
  const profile = user?.profile;
  useEffect(() => {
    let live = true;
    setCart(null);
    setOrders([]);
    setMatches([]);
    setSwap("");
    setLimits({});
    if (profile?.city)
      api("cart")
        .then((c) => {
          if (live) setCart(c);
        })
        .catch((e) => {
          if (live) warn(e.message);
        });
    return () => {
      live = false;
    };
  }, [user]);
  useEffect(() => {
    if (panel !== "orders") return;
    let live = true;
    const refresh = () =>
      api("orders")
        .then((o) => {
          if (live) setOrders(o);
        })
        .catch((e) => {
          if (live) warn(e.message);
        });
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [panel, user]);
  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    warn("");
    try {
      await work();
    } catch (e: any) {
      warn(e.message);
    } finally {
      setBusy(false);
    }
  }
  function edit(body: any) {
    return run(async () => {
      const next = await api("cart", body);
      setCart(next);
      open("cart");
    });
  }
  function add(d: any, constraints = {}) {
    if (!user) return open("login");
    if (!profile?.city) return open("profile");
    return edit({ action: "add", dish: d.id, constraints });
  }
  function review() {
    return run(async () => {
      setCart(await api("orders/preview", {}));
      open("review");
    });
  }
  function place() {
    return run(async () => {
      const r = await api("orders/place", {
        confirmationId: cart.confirmationId,
        confirmed: true,
        secondApproval: cart.secondApproval,
      });
      if (r.secondApproval) {
        setCart(r);
        return;
      }
      setCart(null);
      setOrders([r]);
      open("orders");
    });
  }
  function find(body: any = {}, target = "") {
    return run(async () => {
      const found = await api("search", body);
      setSwap(target);
      setMatches(found);
      setLimits({
        budget: body.budget,
        maxEta: body.maxEta,
        minSpice: body.minSpice,
        maxSpice: body.maxSpice,
      });
      open("find");
    });
  }
  const count =
    cart?.items.reduce((s: number, d: any) => s + d.quantity, 0) || 0;
  const bar = profile?.city && (
    <div className="tools">
      <button onClick={() => find()} disabled={busy}>
        <SlidersHorizontal size={16} />
        Find dishes
      </button>
      <button onClick={() => open("orders")}>
        <History size={16} />
        Orders
      </button>
      <button
        className="ink"
        onClick={() =>
          run(async () => {
            setCart(await api("cart"));
            open("cart");
          })
        }
      >
        <ShoppingBag size={16} />
        Cart · {count}
        {count > 0 ? " · ₹" + cart.total : ""}
      </button>
    </div>
  );
  let content: React.ReactNode = null;
  if (panel === "find")
    content = (
      <>
        <p>
          {profile?.city} · {profile?.diet} · Up to ₹{profile?.budget} · Profile
          restrictions applied
        </p>
        {!swap && (
          <form
            className="filters"
            onSubmit={(e) => {
              e.preventDefault();
              const body: any = {};
              for (const [k, v] of new FormData(e.currentTarget))
                if (v) body[k] = k === "q" ? v : Number(v);
              find(body);
            }}
          >
            <input
              name="q"
              placeholder="Dish, cuisine or restaurant"
              aria-label="Dish, cuisine or restaurant"
            />
            <input
              type="number"
              name="budget"
              min={1}
              placeholder="Max ₹"
              aria-label="Maximum budget"
            />
            <input
              type="number"
              name="maxEta"
              min={1}
              placeholder="Max min"
              aria-label="Maximum ETA"
            />
            <select name="minRating" aria-label="Restaurant rating">
              <option value="">Any rating</option>
              <option value={4}>4+ stars</option>
              <option value={4.5}>4.5+ stars</option>
            </select>
            <select name="minSpice" aria-label="Minimum spice">
              <option value="">Any spice</option>
              <option value={3}>Medium+</option>
              <option value={4}>Spicy</option>
            </select>
            <button disabled={busy} className="ink">
              Apply filters
            </button>
          </form>
        )}
        <p>
          {matches.length} matches ·{" "}
          {profile?.estimated
            ? "ETA from city centre"
            : "ETA from delivery coordinates"}
        </p>
        {matches.map((d) => (
          <div className="dish" key={d.id}>
            <div>
              <strong>{d.name}</strong>
              <p>
                {d.restaurant} · ★ {d.restaurant_rating} · {d.eta} min
              </p>
              <p>
                ₹{d.price} · Spice {d.spice_level}/5{" "}
                {d.allergens.length
                  ? " · Contains " + d.allergens.join(", ")
                  : ""}
              </p>
            </div>
            <button
              disabled={busy}
              onClick={() =>
                swap
                  ? edit({ action: "swap", dish: swap, replacement: d.id })
                  : add(d, limits)
              }
            >
              {swap ? "Swap" : "Add"}
            </button>
          </div>
        ))}
      </>
    );
  if (panel === "orders")
    content = (
      <>
        <p>Simulated delivery · Updates every 5 seconds</p>
        {!orders.length && <p>No orders yet.</p>}
        {orders.map((o) => (
          <section className="receipt" key={o.id}>
            <b>{o.status.replaceAll("_", " ")}</b>
            <p>
              {new Date(o.createdAt).toLocaleString()} · #{o.id.slice(0, 8)}
            </p>
            <strong>
              {o.items[0]?.restaurant} · ₹{o.total}
            </strong>
            <p>
              {o.items.map((d: any) => d.quantity + " × " + d.name).join(", ")}
            </p>
            {["PLACED", "ACCEPTED"].includes(o.status) && (
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const result = await api("orders/" + o.id + "/cancel", {});
                    setOrders((list) =>
                      list.map((r) => (r.id === o.id ? result : r)),
                    );
                  })
                }
              >
                Cancel order
              </button>
            )}
          </section>
        ))}
      </>
    );
  if ((panel === "cart" || panel === "review") && cart)
    content =
      count === 0 ? (
        <p>Your cart is empty. Choose a dish to get started.</p>
      ) : (
        <>
          <strong>{cart.items[0]?.restaurant}</strong>
          <p>
            {cart.address || cart.city} · {cart.eta} min
            {cart.estimated ? " (city-centre estimate)" : ""}
          </p>
          {cart.items.map((d: any) => (
            <div className="dish" key={d.id}>
              <div>
                <strong>
                  {d.quantity} × {d.name}
                </strong>
                {panel === "cart" && (
                  <div className="stepper">
                    {[-1, 1].map((delta) => (
                      <button
                        key={delta}
                        disabled={
                          busy ||
                          d.quantity + delta < 1 ||
                          d.quantity + delta > 99
                        }
                        onClick={() =>
                          edit({
                            action: "set",
                            dish: d.id,
                            quantity: d.quantity + delta,
                          })
                        }
                      >
                        {delta === 1 ? "+" : "−"}
                      </button>
                    ))}
                    <button
                      disabled={busy}
                      onClick={() =>
                        find(
                          { restaurant: d.restaurant_id, quantity: d.quantity },
                          d.id,
                        )
                      }
                    >
                      Swap
                    </button>
                    <button
                      aria-label={"Remove " + d.name}
                      disabled={busy}
                      onClick={() => edit({ action: "remove", dish: d.id })}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>
              ₹{d.price * d.quantity}
            </div>
          ))}
          <div className="receipt">
            <strong>Total ₹{cart.total}</strong>
            <p>Budget ₹{cart.budget} · No payment will be taken.</p>
            {cart.blocked && <p role="alert">{cart.blocked}</p>}
            {panel === "review" && cart.requiresSecondApproval && (
              <p>
                {cart.secondApproval
                  ? "Please confirm again. This order exceeds ₹2,000."
                  : "Orders over ₹2,000 need two confirmations."}
              </p>
            )}
          </div>
          <div className="tools">
            {panel === "cart" ? (
              <>
                <button
                  disabled={busy}
                  onClick={() => edit({ action: "clear" })}
                >
                  Clear cart
                </button>
                <button
                  className="ink"
                  disabled={busy || !!cart.blocked}
                  onClick={review}
                >
                  Review order
                </button>
              </>
            ) : (
              <>
                <button disabled={busy} onClick={() => open("cart")}>
                  Edit cart
                </button>
                <button className="ink" disabled={busy} onClick={place}>
                  {cart.secondApproval
                    ? "Confirm again"
                    : cart.requiresSecondApproval
                      ? "Confirm total"
                      : "Place order"}{" "}
                  · ₹{cart.total}
                </button>
              </>
            )}
          </div>
        </>
      );
  return { bar, content, busy, add,cart,setCart };
}
