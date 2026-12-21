import React, { useState } from "react";
import { Clock3, Plus, Search, Star, Flame } from "lucide-react";
import { DishArt } from "./FoodPhoto";
import "./menu.css";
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
}: {
  restaurant: any;
  dishes: Dish[];
  profile: any;
  shop: any;
  preview: boolean;
}) {
  const [q, search] = useState(""),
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
      <small className="menuNote">
        {groups.size} {groups.size === 1 ? "dish" : "dishes"} · Photos are
        illustrative. Check listed allergens.
      </small>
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
      {Array.from(groups, ([name, items]) => {
        items.sort(
          (a, b) =>
            Number(!!reason(a, profile)) - Number(!!reason(b, profile)) ||
            a.price - b.price ||
            a.prep_minutes - b.prep_minutes ||
            b.rating - a.rating,
        );
        const d = items.find((item) => item.id === selection[name]) || items[0],
          blocked = reason(d, profile);
        return (
          <section className="menuItem" key={name} aria-label={name}>
            <DishArt name={name} />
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
                <Clock3 size={13} />
                {d.prep_minutes} min prep <Flame size={13} />
                Spice {d.spice_level}/5
              </div>
              <p>
                {d.allergens.length
                  ? "Contains " + d.allergens.join(", ").replaceAll("_", " ")
                  : "No allergens listed"}
              </p>
            </div>
            <div className="dishBuy">
              <strong>₹{d.price}</strong>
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
                    min · ★ {item.rating} · Spice {item.spice_level}/5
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
    </>
  );
}
