import React, { useState } from "react";
import { Plus, Search, Star } from "lucide-react";
import { DishArt } from "./FoodPhoto";
import "./menu.css";
import { FoodGuide } from "./FoodGuide";
const suffix = / \((Regular|Large|Combo|Special)\)$/;
const variant = (name: string) => name.match(suffix)?.[1] || "Standard";
type Dish = {
  id: string;
  name: string;
  price: number;
  prep_minutes: number;
  rating: number;
  veg_type: string;
  allergens: string[];
  spice_level: number;
  jain_friendly: boolean;
};
function reason(d: Dish, p: any) {
  if (!p) return "";
  if (p.allergens?.some((a: string) => d.allergens.includes(a)))
    return "Allergy conflict";
  if (
    (p.diet === "veg" && d.veg_type !== "veg") ||
    (p.diet === "jain" && (!d.jain_friendly || d.veg_type !== "veg")) ||
    (p.diet === "eggetarian" && d.veg_type === "nonveg")
  )
    return "Outside your diet";
  return "";
}
export function RestaurantMenu({
  restaurant: r,
  dishes,
  profile,
  shop,
  preview,
  viewCart,
  initialSearch = "",
}: {
  restaurant: any;
  dishes: Dish[];
  profile: any;
  shop: any;
  preview: boolean;
  viewCart: () => void;
  initialSearch?: string;
}) {
  const [q, search] = useState(initialSearch),
    [order, sort] = useState("Recommended"),
    [filter, choose] = useState("All"),
    [selection, select] = useState<Record<string, string>>({});
  const groups = new Map<string, Dish[]>();
  for (const d of dishes) {
    if (
      !d.name.toLowerCase().includes(q.trim().toLowerCase()) ||
      (filter === "Vegetarian" && d.veg_type !== "veg") ||
      (filter === "My diet" && reason(d, profile)) ||
      (filter === "Under ₹300" && d.price >= 300)
    )
      continue;
    const key = d.name.replace(suffix, "");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(d);
  }
  const visible = Array.from(groups, ([name, items]) => {
    items.sort(
      (a, b) =>
        Number(!!reason(a, profile)) - Number(!!reason(b, profile)) ||
        a.price - b.price ||
        a.prep_minutes - b.prep_minutes ||
        b.rating - a.rating,
    );
    const d = items.find((item) => item.id === selection[name]) || items[0];
    return { name, items, d };
  });
  if (order === "Recommended")
    visible.sort(
      (a, b) =>
        Number(!!reason(a.items[0], profile)) -
          Number(!!reason(b.items[0], profile)) ||
        b.items[0].rating - a.items[0].rating,
    );
  if (order === "Fastest")
    visible.sort((a, b) => a.d.prep_minutes - b.d.prep_minutes);
  if (order === "Lowest price") visible.sort((a, b) => a.d.price - b.d.price);
  if (order === "Top rated") visible.sort((a, b) => b.d.rating - a.d.rating);
  return (
    <>
      <div className="menuMeta">
        <b>
          <Star size={14} fill="currentColor" />
          {r.rating}
        </b>{" "}
        {r.cuisine} · {r.is_open ? "Open" : "Closed"} · {r.open_hours}
      </div>
      <div className="menuTools">
        <label>
          <Search size={17} />
          <input
            type="search"
            aria-label="Search this menu"
            placeholder="Search this menu"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div>
          {["All", profile?.diet ? "My diet" : "Vegetarian", "Under ₹300"].map(
            (f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => choose(f)}
              >
                {f}
              </button>
            ),
          )}
        </div>
      </div>
      <div className="menuSort">
        <select
          aria-label="Sort dishes"
          value={order}
          onChange={(e) => sort(e.target.value)}
        >
          {["Recommended", "Lowest price", "Fastest", "Top rated"].map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
        <small className="menuNote" aria-live="polite">
          {groups.size} {groups.size === 1 ? "dish" : "dishes"} · Photos are
          illustrative. Check listed allergens.
        </small>
      </div>
      {!dishes.length ? (
        <p role="status">Loading menu…</p>
      ) : !groups.size ? (
        <p>
          No matching dishes.{" "}
          <button
            onClick={() => {
              search("");
              choose("All");
            }}
          >
            Reset filters
          </button>
        </p>
      ) : null}
      {visible.map(({ name, items, d }) => {
        const blocked = reason(d, profile);
        const quantity = shop.cart?.items.find(
          (i: any) => i.id === d.id,
        )?.quantity;
        return (
          <section className="menuItem" key={name} aria-label={name}>
            <div className="menuPhoto">
              <DishArt name={name} />
              <span>
                <Star size={11} fill="currentColor" /> {d.rating}
              </span>
            </div>
            <div className="dishCopy">
              <small className={"dietTag " + d.veg_type}>
                {d.veg_type === "veg"
                  ? "Vegetarian"
                  : d.veg_type === "egg"
                    ? "Egg"
                    : "Non-veg"}
                {d.jain_friendly && d.veg_type === "veg" ? " · Jain" : ""}
              </small>
              <h3>{name}</h3>
              <div className="dishFacts">
                {d.prep_minutes} min prep · Spice {d.spice_level}/5
              </div>
              <p>
                {d.allergens.length
                  ? "Contains " + d.allergens.join(", ").replaceAll("_", " ")
                  : "No allergens listed"}
              </p>
              <FoodGuide name={d.name} rating={d.rating} />
            </div>
            <div className="dishBuy">
              <strong key={d.id}>₹{d.price}</strong>
              {quantity > 0 && (
                <span className="inBag">{quantity} in cart</span>
              )}
              {!preview && !blocked && (
                <button
                  disabled={!r.is_open || shop.busy}
                  onClick={() => shop.add(d)}
                >
                  {r.is_open ? (
                    <>
                      <Plus size={16} />
                      Add
                    </>
                  ) : (
                    "Closed"
                  )}
                </button>
              )}
              {blocked && <small>{blocked}</small>}
            </div>
            {items.length > 1 && (
              <select
                aria-label={name + " options"}
                value={d.id}
                onChange={(e) =>
                  select({ ...selection, [name]: e.target.value })
                }
              >
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {variant(item.name)} · ₹{item.price} · {item.prep_minutes}{" "}
                    min · ★ {item.rating}
                    {reason(item, profile) ? " · " + reason(item, profile) : ""}
                  </option>
                ))}
              </select>
            )}
            {items.length === 1 && suffix.test(d.name) && (
              <small className="singleOption">{variant(d.name)}</small>
            )}
          </section>
        );
      })}
      {shop.cart?.items.length > 0 && (
        <button className="menuBag" onClick={viewCart} disabled={shop.busy}>
          View cart <span>₹{shop.cart.total} →</span>
        </button>
      )}
    </>
  );
}
