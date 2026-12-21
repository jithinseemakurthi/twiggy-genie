import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  MapPin,
  ShoppingBag,
  Compass,
  Sparkles,
  Search,
  Star,
  ArrowUpRight,
  UserRound,
  X,
  Soup,
} from "lucide-react";
import "./style.css";
import { AssistantAccess } from "./AssistantAccess";
import { Genie, Group } from "./Genie";
import { useCommerce } from "./Commerce";
import "./polish.css";
const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
const cuisines = [
  "South Indian",
  "North Indian",
  "Biryani",
  "Street Food",
  "Chinese",
  "Healthy",
  "Seafood",
  "Desserts",
];
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/fraunces";
import "./dining.css";
import { RestaurantMenu } from "./RestaurantMenu";
import { FoodPhoto } from "./FoodPhoto";
import "./kitchen.css";
async function api(path: string, body?: any) {
  const r = await fetch(
    "/api/" + path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : { cache: "no-store" },
  );
  if (r.status === 401 && path === "me") return null;
  const json = await r.json().catch(() => null);
  if (!r.ok) throw Error(json?.error || "Please retry or sign in again.");
  return json;
}
function App() {
  const menuRequest = React.useRef(0);
  const preview = import.meta.env.VITE_CATALOG_ONLY === "true";
  const [user, setUser] = useState<any>(null),
    [demoDiet, setDemoDiet] = useState("veg"),
    [demoBudget, setDemoBudget] = useState("500"),
    [amount, setAmount] = useState(""),
    [budgetRevision, updated] = useState(0),
    [city, setCity] = useState(
      cities.find(
        (c) => c === new URLSearchParams(location.search).get("city"),
      ) || cities[0],
    ),
    [rows, setRows] = useState<any[]>([]),
    [catalogError, catalogFailed] = useState(""),
    [catalogAttempt, retryCatalog] = useState(0),
    [search, setSearch] = useState(""),
    [onlyOpen, setOnlyOpen] = useState(false),
    [sort, setSort] = useState("Featured"),
    [filter, setFilter] = useState("All"),
    [panel, show] = useState(""),
    [error, warn] = useState(""),
    [menuFailed, setMenuFailed] = useState(false),
    [deliveryCity, chooseDelivery] = useState(""),
    [menu, setMenu] = useState<any[]>([]),
    [busy, wait] = useState(false),
    [selected, select] = useState<any>(null);
  function open(name: string, limit?: number) {
    if (name === "profile") chooseDelivery(p.city || city);
    if (name !== "menu") menuRequest.current++;
    if (name === "budget")
      setAmount(String(limit ?? shop.cart?.budget ?? p.budget));
    warn("");
    show(name);
  }
  async function loadMenu(r: any) {
    const ticket = ++menuRequest.current;
    select(r);
    setMenu([]);
    setMenuFailed(false);
    open("menu");
    try {
      const items = preview
        ? await fetch("/catalog/" + r.id + ".json").then((res) => res.json())
        : await api("menu/" + r.id);
      if (ticket === menuRequest.current) setMenu(items);
    } catch (e: any) {
      if (ticket === menuRequest.current) {
        setMenuFailed(true);
        warn(e.message);
      }
    }
  }
  async function refresh() {
    const u = await api("me");
    if (user && u?.id !== user.id) {
      open("");
      resetSearch();
      if (!u) warn("Your session ended. Sign in or start a new demo.");
    }
    setUser((old: any) =>
      JSON.stringify(old) === JSON.stringify(u) ? old : u,
    );
    if (
      u?.profile.city &&
      (u.id !== user?.id || u.profile.city !== user?.profile.city)
    ) {
      if (city !== u.profile.city) resetSearch();
      setCity(u.profile.city);
    }
    return u;
  }
  useEffect(() => {
    if (!preview) refresh().catch((e) => warn(e.message));
  }, []);
  useEffect(() => {
    let live = true;
    setRows([]);
    catalogFailed("");
    (preview
      ? fetch("/catalog/index.json")
          .then((r) => r.json())
          .then((rs) => rs.filter((r: any) => r.city === city))
      : api("restaurants?city=" + city)
    )
      .then((r) => {
        if (live) setRows(r);
      })
      .catch((e) => {
        if (live) catalogFailed(e.message);
      });
    return () => {
      live = false;
    };
  }, [city, catalogAttempt]);
  const results = rows.filter(
    (r) =>
      (!onlyOpen || r.is_open) &&
      (filter === "All" || r.cuisine === filter) &&
      (r.name + " " + r.cuisine)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  if (sort === "Top rated") results.sort((a, b) => b.rating - a.rating);
  if (sort === "Name") results.sort((a, b) => a.name.localeCompare(b.name));
  function resetSearch() {
    setFilter("All");
    setSearch("");
    setOnlyOpen(false);
    setSort("Featured");
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    warn("");
    const form = new FormData(e.currentTarget);
    try {
      if (panel === "budget") {
        await api("budget", { budget: Number(amount) });
        await refresh();
        updated((n) => n + 1);
        open("");
      } else if (panel === "profile") {
        const data: any = Object.fromEntries(form);
        data.budget = Number(data.budget);
        data.allergens = form.getAll("allergens");
        if (data.lat === "" && data.lng === "") {
          delete data.lat;
          delete data.lng;
        } else if (!data.lat || !data.lng)
          throw Error("Enter both coordinates or leave both blank.");
        else {
          data.lat = Number(data.lat);
          data.lng = Number(data.lng);
        }
        await api("profile", data);
        await refresh();
        updated((n) => n + 1);
        open("");
      } else {
        const result = await api(panel, Object.fromEntries(form));
        if (result.verify) {
          open("login");
          warn("Check your email to confirm, then sign in.");
          return;
        }
        const u = await refresh();
        open(u?.profile.city ? "" : "profile");
      }
    } catch (e: any) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const p = user?.profile || {};
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => {
    const target = document.getElementById("explore");
    if (!target) return;
    const observer = new IntersectionObserver(
      ([entry]) => setBrowsing(entry.boundingClientRect.top < 0),
      { threshold: 0 },
    );
    observer.observe(target.querySelector(".browseHead") ?? target);
    return () => observer.disconnect();
  }, [p.city]);
  const shop = useCommerce(api, user, panel, open, warn);
  useEffect(() => {
    if (user?.profile.city && location.hash.startsWith("#group="))
      open("group");
  }, [user?.id, user?.profile.city]);
  async function demo() {
    wait(true);
    try {
      await api("demo", {
        city,
        diet: demoDiet,
        allergens: [],
        budget: Number(demoBudget),
      });
      await refresh();
    } catch (e: any) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <header id="top" tabIndex={-1}>
        <a className="brand" href="#top" aria-label="Twiggy Genie home">
          <img src="/genie.svg" width="52" height="52" alt="" />
          <span>
            Twiggy <em>Genie</em>
          </span>
        </a>
        <div className="links">
          <a href="#explore">
            <Compass size={17} /> Explore restaurants
          </a>
          {p.city && <button onClick={() => open("orders")}>My orders</button>}
        </div>
        <label className="location">
          <MapPin size={17} />
          <select
            aria-label="Browse city"
            value={city}
            onChange={(e) => {
              if (p.city) {
                open("profile");
                chooseDelivery(e.target.value);
                return;
              }
              setCity(e.target.value);
              resetSearch();
            }}
          >
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button
          className="ink account"
          aria-label={preview ? "Preview" : user ? "Profile" : "Sign in"}
          disabled={preview}
          onClick={() => open(user ? "profile" : "login")}
        >
          <UserRound size={17} />
          <span>{preview ? "Preview" : user ? "Profile" : "Sign in"}</span>
        </button>
        {p.city && (
          <button
            className="bagLink"
            aria-label="View cart"
            onClick={() => open("cart")}
          >
            <ShoppingBag size={20} />
            <span>
              {shop.cart?.items.reduce(
                (n: number, d: any) => n + d.quantity,
                0,
              ) ?? 0}
            </span>
          </button>
        )}
      </header>
      <main>
        {p.city && (
          <Genie
            refresh={refresh}
            key={user.id + ":" + budgetRevision + ":" + shop.finished}
            user={user}
            shop={shop}
            api={api}
            open={open}
          />
        )}
        {!p.city && (
          <section className="hero">
            <div>
              <small>
                <Sparkles size={15} />
                {location.hash.startsWith("#group=")
                  ? "YOU’RE INVITED TO A GROUP ORDER"
                  : "TWIGGY GENIE  ·  AI FOOD ASSISTANT"}
              </small>
              <h1>
                A taste of
                <br />
                <em>{city}.</em>
              </h1>
              <p className="intro">
                Tell Genie what you’re craving. Get a pick that fits your taste,
                budget and delivery time.
              </p>
              {!preview && (
                <form
                  className="trial"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (user) open("profile");
                    else demo();
                  }}
                >
                  {!user && (
                    <label className="startDiet">
                      Diet
                      <select
                        aria-label="Demo diet"
                        value={demoDiet}
                        onChange={(e) => setDemoDiet(e.target.value)}
                      >
                        <option value="veg">Vegetarian</option>
                        <option value="nonveg">Non-veg</option>
                        <option value="jain">Jain</option>
                        <option value="eggetarian">Eggetarian</option>
                      </select>
                    </label>
                  )}
                  {!user && (
                    <label className="startDiet demoMoney">
                      Budget (₹)
                      <input
                        aria-label="Demo budget"
                        type="number"
                        min="1"
                        max="1000000"
                        required
                        value={demoBudget}
                        onChange={(e) => setDemoBudget(e.target.value)}
                      />
                    </label>
                  )}
                  <button className="ink" disabled={busy}>
                    {user
                      ? "Finish profile"
                      : location.hash.startsWith("#group=")
                        ? "Join with demo profile"
                        : "Try Genie free"}{" "}
                    <ArrowUpRight size={17} />
                  </button>
                </form>
              )}
              {!preview && !user && (
                <p className="demoNote">
                  1-hour demo · Simulated orders · No payment
                </p>
              )}
            </div>
          </section>
        )}
        <section
          id="explore"
          tabIndex={-1}
          className="exploreArea"
          aria-label="Restaurants"
        >
          <div className="browseHead">
            <h2>
              Explore restaurants{" "}
              <span aria-live="polite">{results.length}</span>
            </h2>
            <label className="search catalog">
              <Search size={18} />
              <input
                type="search"
                aria-label="Search restaurants or cuisines"
                placeholder="Search restaurants or cuisines"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <div className="sortControls">
              <button
                aria-pressed={onlyOpen}
                onClick={() => setOnlyOpen(!onlyOpen)}
              >
                Open now
              </button>
              <select
                value={sort}
                aria-label="Sort restaurants"
                onChange={(e) => setSort(e.target.value)}
              >
                {["Featured", "Top rated", "Name"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              {(search ||
                filter !== "All" ||
                onlyOpen ||
                sort !== "Featured") && (
                <button onClick={resetSearch}>Reset</button>
              )}
            </div>
          </div>
          {shop.bar}
          <nav aria-label="Cuisine">
            {[
              "All",
              ...cuisines.filter((c) => rows.some((r) => r.cuisine === c)),
            ].map((c) => (
              <button
                key={c}
                aria-pressed={filter === c}
                onClick={() => setFilter(c)}
              >
                {c === "All" ? (
                  <Soup size={20} />
                ) : (
                  <FoodPhoto index={cuisines.indexOf(c)} />
                )}
                {c}
              </button>
            ))}
          </nav>
          {!panel && error && (
            <p className="notice" role="alert">
              {error}
              <button aria-label="Dismiss alert" onClick={() => warn("")}>
                <X size={16} />
              </button>
            </p>
          )}
          {catalogError && (
            <div className="emptySearch">
              <p role="alert">{catalogError}</p>
              <button onClick={() => retryCatalog((n) => n + 1)}>
                Retry restaurants
              </button>
            </div>
          )}
          <article>
            {results.map((r) => {
              const i = cuisines.indexOf(r.cuisine);
              const variant = rows
                .filter((x) => x.cuisine === r.cuisine)
                .indexOf(r);
              return (
                <button
                  className={r.is_open ? "card" : "card closed"}
                  key={r.id}
                  onClick={() => loadMenu(r)}
                >
                  <FoodPhoto index={i} variant={variant} />
                  <div>
                    <strong>{r.name}</strong>
                    <p>{r.cuisine}</p>
                    <b>
                      <Star size={14} fill="currentColor" /> {r.rating}
                      <span className="availability">
                        {r.is_open ? "Open" : "Closed"}
                      </span>
                    </b>
                  </div>
                  <ArrowUpRight size={18} />
                </button>
              );
            })}
          </article>
          {results.length > 0 && (
            <p className="disclaimer">
              Cuisine photos are illustrative. Check each menu for dishes,
              prices and listed allergens.
            </p>
          )}
          {!results.length && rows.length > 0 && (
            <div className="emptySearch">
              <strong>No matches in {city}</strong>
              <p>Try another cuisine or clear your filters.</p>
              <button onClick={resetSearch}>Show all restaurants</button>
            </div>
          )}
        </section>
        {browsing && p.city && !panel && (
          <div className="returnBar">
            <button
              onClick={() => {
                location.hash = "top";
                document.getElementById("top")?.focus();
              }}
            >
              <Sparkles size={17} /> Ask Genie
            </button>
            <button onClick={() => open("cart")}>
              <ShoppingBag size={17} /> Cart · ₹{shop.cart?.total ?? 0}
            </button>
          </div>
        )}
        <footer>
          <span>Twiggy Genie</span> Simulated orders · No payments{" "}
          <button
            onClick={() => {
              location.hash = "top";
              document.getElementById("top")?.focus();
            }}
          >
            Back to top ↑
          </button>
        </footer>
      </main>
      {panel && (
        <dialog
          className={panel === "menu" ? "restaurantMenu" : panel + "Panel"}
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onCancel={() => open("")}
        >
          <div className="dialogTitle">
            <button
              className="close"
              aria-label="Close"
              onClick={() => open("")}
            >
              <X />
            </button>
            <h2>
              {
                {
                  profile: "Your preferences",
                  budget: "Set your budget",
                  group: "Group order",
                  cart: "Your cart",
                  orders: "Your orders",
                  review: "Review order",
                  find: "Find dishes",
                  menu: selected?.name,
                  signup: "Create account",
                  login: "Welcome back",
                }[panel]
              }
            </h2>
          </div>
          <div className="dialogScroll" key={panel}>
            {error && <p role="alert">{error}</p>}
            {(panel === "group" ? (
              <Group api={api} rows={rows} />
            ) : (
              shop.content
            )) ??
              (panel === "menu" ? (
                menuFailed ? (
                  <button onClick={() => loadMenu(selected)}>Retry menu</button>
                ) : (
                  <RestaurantMenu
                    key={selected.id}
                    restaurant={selected}
                    dishes={menu.filter((d) => d.restaurant_id === selected.id)}
                    profile={user?.profile}
                    shop={shop}
                    preview={preview}
                  />
                )
              ) : (
                <form key={panel} onSubmit={submit}>
                  {panel === "budget" ? (
                    <>
                      <p>
                        Choose a spending limit for your cart and future orders.
                        This replaces any earlier price limit in chat.
                      </p>
                      <button
                        type="button"
                        className="restoreLimit"
                        onClick={() => setAmount(String(p.budget))}
                      >
                        Use saved budget · ₹{p.budget}
                      </button>
                      <label className="priceInput">
                        Budget per order (₹)
                        <input
                          aria-label="Budget per order"
                          type="number"
                          min="1"
                          max="1000000"
                          required
                          autoFocus
                          value={amount}
                          onChange={(e) => setAmount(e.target.value)}
                        />
                      </label>
                      <div className="presets">
                        {[200, 300, 500, 1000].map((n) => (
                          <button
                            type="button"
                            key={n}
                            aria-pressed={Number(amount) === n}
                            onClick={() => setAmount(String(n))}
                          >
                            ₹{n}
                          </button>
                        ))}
                      </div>
                      <div className="receipt" aria-live="polite">
                        Cart total ₹{shop.cart?.total ?? 0}
                        {Number(amount) > 0 && (
                          <p>
                            {Number(amount) < (shop.cart?.total ?? 0)
                              ? "Keep your items and reduce the total before checkout."
                              : "₹" +
                                (Number(amount) - (shop.cart?.total ?? 0)) +
                                " remaining"}
                          </p>
                        )}
                      </div>
                    </>
                  ) : panel === "profile" ? (
                    <>
                      {user.email && <p>{user.email}</p>}
                      <h3>
                        <MapPin size={17} />
                        Delivery
                      </h3>
                      <label>
                        Home city
                        <select
                          name="city"
                          value={deliveryCity}
                          onChange={(e) => chooseDelivery(e.target.value)}
                        >
                          {cities.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                      {p.city && deliveryCity !== p.city && (
                        <p>
                          Saving switches your menus and delivery city to{" "}
                          {deliveryCity}. Items from the old city can’t be
                          checked out here.
                        </p>
                      )}
                      <label key={deliveryCity}>
                        Delivery address
                        {user.kind === "eval" ? " (optional)" : ""}
                        <input
                          name="address"
                          required={user.kind !== "eval"}
                          placeholder={
                            user.kind === "eval"
                              ? "Use city centre for this demo"
                              : undefined
                          }
                          maxLength={300}
                          defaultValue={
                            p.city === deliveryCity ? p.address : ""
                          }
                        />
                      </label>
                      <details key={"coords" + deliveryCity}>
                        <summary>Coordinates (optional)</summary>Without
                        coordinates we use the city centre for estimates.
                        {["lat", "lng"].map((k) => (
                          <input
                            key={k}
                            name={k}
                            aria-label={k}
                            placeholder={k}
                            type="number"
                            step="any"
                            defaultValue={
                              p.estimated || deliveryCity !== p.city ? "" : p[k]
                            }
                          />
                        ))}
                      </details>
                      <h3>
                        <Soup size={18} />
                        Food preferences
                      </h3>
                      <label>
                        Diet
                        <select name="diet" defaultValue={p.diet}>
                          <option value="veg">Vegetarian</option>
                          <option value="nonveg">Non-vegetarian</option>
                          <option value="jain">Jain</option>
                          <option value="eggetarian">Eggetarian</option>
                        </select>
                      </label>
                      <label>
                        Saved budget (₹)
                        <input
                          type="number"
                          min="1"
                          max="1000000"
                          name="budget"
                          required
                          defaultValue={p.budget ?? 500}
                        />
                      </label>
                      <strong>Allergies</strong>
                      <div className="options">
                        {Array.from(
                          new Set<string>([
                            "dairy",
                            "egg",
                            "gluten",
                            "peanut",
                            "shellfish",
                            "soy",
                            "tree_nut",
                            ...(p.allergens || []),
                          ]),
                        ).map((a) => (
                          <label key={a}>
                            <input
                              type="checkbox"
                              name="allergens"
                              value={a}
                              defaultChecked={p.allergens?.includes(a)}
                            />
                            {a.replace("_", " ")}
                          </label>
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <label>
                        Email
                        <input type="email" name="email" required />
                      </label>
                      <label>
                        Password
                        <input
                          type="password"
                          name="password"
                          minLength={8}
                          maxLength={128}
                          required
                          placeholder="At least 8 characters"
                        />
                      </label>
                    </>
                  )}
                  {panel === "profile" && p.city && user.kind !== "eval" && (
                    <AssistantAccess api={api} />
                  )}
                  <button className="ink" disabled={busy}>
                    {panel === "budget"
                      ? "Save budget"
                      : panel === "profile"
                        ? "Save preferences"
                        : panel === "login"
                          ? "Sign in"
                          : "Create account"}
                  </button>
                  {panel === "budget" ? (
                    <button type="button" onClick={() => open("")}>
                      Cancel
                    </button>
                  ) : panel === "profile" ? (
                    <button
                      type="button"
                      onClick={() =>
                        api("logout", {})
                          .then(() => {
                            setUser(null);
                            open("");
                          })
                          .catch((e) => warn(e.message))
                      }
                    >
                      Sign out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() =>
                        open(panel === "login" ? "signup" : "login")
                      }
                    >
                      {panel === "login" ? "Create account" : "Back to sign in"}
                    </button>
                  )}
                </form>
              ))}
          </div>
        </dialog>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
