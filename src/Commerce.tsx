import React, { useState, useEffect } from "react";
import {
  Clock3,
  Plus,
  MapPin,
  Check,
  ChefHat,
  Bike,
  ShoppingBag,
  History,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { DeliveryMap } from "./DeliveryMap";
import { DishArt } from "./FoodPhoto";
function Expiry({ expires }: { expires: string }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(expires) - now) / 1000));
  return (
    <span className="expiry" role="timer">
      <Clock3 size={14} />
      Review expires in {Math.floor(seconds / 60)}:
      {String(seconds % 60).padStart(2, "0")}
    </span>
  );
}
function OrderProgress({ status }: { status: string }) {
  const stages = [
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
  ];
  const active = stages.indexOf(status);
  if (active < 0) return null;
  return (
    <ol className="orderProgress">
      {[ShoppingBag, Check, ChefHat, Bike, Check].map((Icon, i) => (
        <li
          key={stages[i]}
          className={i <= active ? "reached" : ""}
          aria-current={active === i ? "step" : undefined}
        >
          <Icon size={17} />
          {["Placed", "Accepted", "Cooking", "On route", "Delivered"][i]}
        </li>
      ))}
    </ol>
  );
}
type Call = (path: string, body?: any) => Promise<any>;
export function useCommerce(
  api: Call,
  user: any,
  panel: string,
  open: (name: string) => void,
  warn: (s: string) => void,
  rows: any[],
  loadMenu: (r: any) => void,
) {
  const [cart, setCart] = useState<any>(null),
    [finished, finish] = useState(0),
    [orders, setOrders] = useState<any[]>([]),
    [busy, setBusy] = useState(false),
    [matches, setMatches] = useState<any[]>([]),
    [limits, setLimits] = useState<any>({}),
    [swap, setSwap] = useState("");
  const [loadedOrders, setLoadedOrders] = useState(false);
  const [tracking, setTracking] = useState<string | null>(null);
  function trackOrder(id: string) {
    setTracking(id);
    open("orders");
  }
  const profile = user?.profile;
  useEffect(() => {
    if (panel !== "review" || !cart?.expires) return;
    const timer = setTimeout(
      () => {
        open("cart");
        warn("Review expired. Please check the total again.");
      },
      Math.max(0, Date.parse(cart.expires) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [panel, cart]);
  useEffect(() => {
    if (panel === "cart" && !cart) finish((n) => n + 1);
  }, [panel]);
  useEffect(() => {
    if (panel === "review" && !cart?.confirmationId) {
      open("cart");
      warn("Your previous review is no longer current. Review the cart again.");
    }
  }, [panel, cart]);
  useEffect(() => {
    let live = true;
    setCart(null);
    setTracking(null);
    setLoadedOrders(false);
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
    if (panel !== "orders") {
      setTracking(null);
      return;
    }
    let live = true;
    let refreshing = false;
    const refresh = () => {
      if (refreshing) return;
      refreshing = true;
      return api("orders")
        .then((o) => {
          if (live) {
            setLoadedOrders(true);
            setOrders((previous) =>
              o.map(
                (next: any) =>
                  previous.find(
                    (old) => old.id === next.id && old.status === "CANCELLED",
                  ) ?? next,
              ),
            );
          }
        })
        .catch((e) => {
          if (live) warn(e.message);
        })
        .finally(() => {
          refreshing = false;
        });
    };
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
  function edit(body: any, showCart = true) {
    return run(async () => {
      const next = await api("cart", body);
      setCart(next);
      if (!next.items.length) finish((n) => n + 1);
      if (showCart) open("cart");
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
      finish((n) => n + 1);
      setOrders([r]);
      trackOrder(r.id);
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
  const source = rows.find((r) => r.id === cart?.items[0]?.restaurant_id);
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
  if ((panel === "cart" || panel === "review") && !cart)
    content = <p role="status">Loading cart…</p>;
  if (panel === "find")
    content = (
      <>
        <p>
          {profile?.city} ·{" "}
          {profile?.diet === "nonveg" ? "Non-veg" : profile?.diet} · Up to ₹
          {profile?.budget}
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
              placeholder="Budget (₹)"
              aria-label="Maximum budget"
            />
            <input
              type="number"
              name="maxEta"
              min={1}
              placeholder="Time (min)"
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
        {!matches.length && <p>Try another dish or adjust your filters.</p>}
        {matches.map((d) => (
          <div className="dish" key={d.id}>
            <DishArt name={d.name} />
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
  const eligible = orders.filter((o) => o.status !== "CANCELLED");
  const selected =
    eligible.find((o) => o.id === tracking) ??
    eligible.find((o) => o.status !== "DELIVERED") ??
    eligible[0];
  const sorted = selected
    ? [selected, ...orders.filter((o) => o.id !== selected.id)]
    : orders;
  if (panel === "orders")
    content = (
      <>
        {!orders.length &&
          (loadedOrders ? (
            <div className="sampleTrip">
              <DeliveryMap
                order={{ status: "SAMPLE", city: profile.city, items: rows.slice(0,1) }}
              />
              <div className="receipt">
                <History size={26} />
                <h3>No orders yet</h3>
                <p>
                  Preview the simulated route above. Once you place an order,
                  you can follow it here.
                </p>
                <a
                  href="#explore"
                  onClick={(e) => {
                    e.currentTarget.closest("dialog")?.close();
                    open("");
                  }}
                >
                  Browse restaurants
                </a>
              </div>
            </div>
          ) : (
            <p role="status">Loading orders…</p>
          ))}
        {sorted.map((o) => (
          <div
            key={o.id}
            className={selected === o ? "trackedOrder" : "historyOrder"}
          >
            {selected === o && <DeliveryMap order={o} />}
            <section className="receipt">
              {selected === o && (
                <div className="journeyTitle">
                  <span>{o.city} · Simulated rider</span>
                  <span>Updates every 5s</span>
                </div>
              )}
              {o.items[0] && <DishArt name={o.items[0].name} />}
              <b role="status">{o.status.replaceAll("_", " ")}</b>
              <p>
                {o.createdAt
                  ? new Date(o.createdAt).toLocaleString() + " · "
                  : ""}
                #{o.id.slice(0, 8)}
              </p>
              <strong>
                {o.items[0]?.restaurant} · ₹{o.total}
              </strong>
              <p>
                {o.items
                  .map((d: any) => d.quantity + " × " + d.name)
                  .join(", ")}
              </p>
              {selected === o ? (
                <OrderProgress status={o.status} />
              ) : (
                o.status !== "CANCELLED" && (
                  <button
                    onClick={(e) => {
                      setTracking(o.id);
                      const scroller = e.currentTarget.closest(".dialogScroll");
                      scroller?.scrollTo(0, 0);
                      scroller
                        ?.closest("dialog")
                        ?.querySelector<HTMLButtonElement>(".close")
                        ?.focus();
                    }}
                  >
                    Show route
                  </button>
                )
              )}
              {["PLACED", "ACCEPTED"].includes(o.status) && (
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const result = await api(
                        "orders/" + o.id + "/cancel",
                        {},
                      );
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
          </div>
        ))}
      </>
    );
  if ((panel === "cart" || panel === "review") && cart)
    content =
      count === 0 ? (
        <div className="emptyModal">
          <ShoppingBag size={38} />
          <h3>Your cart is empty</h3>
          <p>Browse nearby menus and choose a dish.</p>
          <a
            href="#explore"
            onClick={(event) => {
              event.currentTarget.closest("dialog")?.close();
              open("");
            }}
          >
            Explore restaurants
          </a>
        </div>
      ) : (
        <>
          <div className="trip">
            <div>
              <strong>{cart.items[0]?.restaurant}</strong>
              <p>
                <MapPin size={14} />
                {cart.address || cart.city} · {cart.eta} min
                {cart.estimated ? " (city-centre estimate)" : ""}
              </p>
            </div>
            <span>
              {count} {count === 1 ? "item" : "items"}
            </span>
          </div>
          {cart.items.map((d: any) => (
            <div className="dish billItem" key={d.id}>
              <DishArt name={d.name} />
              <div>
                <strong>
                  {d.quantity} × {d.name}
                </strong>
                {panel === "cart" && (
                  <div className="stepper">
                    {[-1, 1].map((delta) => (
                      <button
                        key={delta}
                        aria-label={
                          (delta === 1 ? "Increase " : "Decrease ") +
                          d.name +
                          " quantity"
                        }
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
              <b className="linePrice" key={d.quantity}>
                ₹{d.price * d.quantity}
              </b>
            </div>
          ))}
          {panel === "cart" && source && (
            <button
              className="moreDishes"
              disabled={busy}
              onClick={() => loadMenu(source)}
            >
              <Plus size={16} /> Add more dishes
            </button>
          )}
          <div className="receipt billSummary">
            <div className="billTotal" aria-live="polite">
              <strong>Total ₹{cart.total}</strong>
              <span>
                {cart.total > cart.budget
                  ? "₹" + (cart.total - cart.budget) + " over"
                  : "₹" + (cart.budget - cart.total) + " left"}
              </span>
            </div>
            <progress
              aria-label="Cart spending"
              max={cart.budget}
              value={cart.total}
            />
            {panel === "review" && cart.expires && (
              <Expiry expires={cart.expires} />
            )}
            <p>
              Cart limit ₹{cart.budget}
              {profile?.budget !== cart.budget
                ? " · Saved budget ₹" + profile.budget
                : ""}{" "}
              · No payment will be taken.
            </p>
            {panel === "cart" && (
              <button disabled={busy} onClick={() => open("budget")}>
                Change budget
              </button>
            )}
            {cart.blocked && <p role="alert">{cart.blocked}</p>}
            {panel === "review" && cart.requiresSecondApproval && (
              <p>
                {cart.secondApproval
                  ? "Please confirm again. This order exceeds ₹2,000."
                  : "Orders over ₹2,000 need two confirmations."}
              </p>
            )}
          </div>
          <div className="tools checkoutActions">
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
  return {
    trackOrder,
    bar,
    content,
    busy,
    add,
    cart,
    setCart,
    edit,
    review,
    finished,
  };
}
