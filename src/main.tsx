import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  MapPin,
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
    [city, setCity] = useState(
      cities.find(
        (c) => c === new URLSearchParams(location.search).get("city"),
      ) || cities[0],
    ),
    [rows, setRows] = useState<any[]>([]),
    [search, setSearch] = useState(""),
    [onlyOpen, setOnlyOpen] = useState(false),
    [sort, setSort] = useState("Featured"),
    [filter, setFilter] = useState("All"),
    [panel, show] = useState(""),
    [error, warn] = useState(""),
    [menu, setMenu] = useState<any[]>([]),
    [busy, wait] = useState(false),
    [selected, select] = useState<any>(null);
  function open(name: string) {
    warn("");
    show(name);
  }
  async function refresh() {
    const u = await api("me");
    setUser((old: any) =>
      JSON.stringify(old) === JSON.stringify(u) ? old : u,
    );
    if (
      u?.profile.city &&
      (u.id !== user?.id || u.profile.city !== user?.profile.city)
    )
      setCity(u.profile.city);
    return u;
  }
  useEffect(() => {
    if (!preview) refresh().catch((e) => warn(e.message));
  }, []);
  useEffect(() => {
    let live = true;
    setRows([]);
    (preview
      ? fetch("/catalog/index.json")
          .then((r) => r.json())
          .then((rs) => rs.filter((r: any) => r.city === city))
      : api("restaurants?city=" + city)
    )
      .then((r) => {
        if (live) setRows(r);
      })
      .catch((e) => warn(e.message));
    return () => {
      live = false;
    };
  }, [city]);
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
      if (panel === "profile") {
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
  const shop = useCommerce(api, user, panel, open, warn);
  useEffect(() => {
    if (user?.profile.city && location.hash.startsWith("#group="))
      open("group");
  }, [user?.id, user?.profile.city]);
  async function demo() {
    wait(true);
    try {
      await api("demo", { city, diet: demoDiet, allergens: [], budget: 500 });
      await refresh();
    } catch (e: any) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <header>
        <div className="brand">
          <img src="/genie.svg" width="52" height="52" alt="" />
          <span>
            Twiggy <em>Genie</em>
          </span>
        </div>
        <label className="location">
          <MapPin size={17} />
          <select
            aria-label="Browse city"
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setFilter("All");
            }}
          >
            {cities.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <button
          className="ink"
          disabled={preview}
          onClick={() => open(user ? "profile" : "login")}
        >
          <UserRound size={17} />
          {preview ? "Preview" : user ? "Profile" : "Sign in"}
        </button>
      </header>
      <main>
        {p.city && (
          <Genie
            refresh={refresh}
            key={user.id}
            user={user}
            shop={shop}
            api={api}
            open={open}
          />
        )}
        {p.city ? (
          <label className="search catalog">
            <Search />
            <input
              type="search"
              placeholder="Search restaurants or cuisines"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        ) : (
          <section className="hero">
            <div>
              <small>
                {location.hash.startsWith("#group=")
                  ? "YOU’RE INVITED TO A GROUP ORDER"
                  : "THE GENIE KITCHEN  /  AI FOOD ASSISTANT"}
              </small>
              <h1>
                Hungry,
                <br />
                <em>{city}?</em>
              </h1>
              <p className="intro">
                Tell Genie your cravings, allergies and budget. Review every
                order before you confirm.
              </p>
              {!preview && (
                <div className="trial">
                  {!user && (
                    <label className="startDiet">
                      Demo diet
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
                  <button
                    className="ink"
                    disabled={busy}
                    onClick={user ? () => open("profile") : demo}
                  >
                    {user
                      ? "Finish profile"
                      : location.hash.startsWith("#group=")
                        ? "Join with demo profile"
                        : "Try Genie free"}{" "}
                    <ArrowUpRight size={17} />
                  </button>
                  <small>1 hour · ₹500 demo budget</small>
                </div>
              )}
              <label className="search">
                <Search />
                <input
                  type="search"
                  placeholder="Search restaurants or cuisines"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            </div>
            <div aria-hidden="true" className="photoCaption">
              Paneer tikka masala <span>✦</span>
            </div>
          </section>
        )}
        {shop.bar}
        <div className="browseHead" id="explore">
          <h2>
            Explore restaurants <span aria-live="polite">{results.length}</span>
          </h2>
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
        {!panel && error && <p role="alert">{error}</p>}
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
                onClick={async () => {
                  const ticket = ++menuRequest.current;
                  select(r);
                  setMenu([]);
                  open("menu");
                  try {
                    const items = preview
                      ? await fetch("/catalog/" + r.id + ".json").then((r) =>
                          r.json(),
                        )
                      : await api("menu/" + r.id);
                    if (ticket === menuRequest.current) setMenu(items);
                  } catch (e: any) {
                    if (ticket === menuRequest.current) warn(e.message);
                  }
                }}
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
            Cuisine photos are illustrative. Check each menu for dishes, prices
            and listed allergens.
          </p>
        )}
        {!results.length && rows.length > 0 && (
          <div className="emptySearch">
            <strong>No matches in {city}</strong>
            <p>Try another cuisine or clear your filters.</p>
            <button onClick={resetSearch}>Show all restaurants</button>
          </div>
        )}
      </main>
      {panel && (
        <dialog
          className={panel === "menu" ? "restaurantMenu" : undefined}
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
                <RestaurantMenu
                  key={selected.id}
                  restaurant={selected}
                  dishes={menu.filter((d) => d.restaurant_id === selected.id)}
                  profile={user?.profile}
                  shop={shop}
                  preview={preview}
                />
              ) : (
                <form key={panel} onSubmit={submit}>
                  {panel === "profile" ? (
                    <>
                      <p>{user.email}</p>
                      <label>
                        Home city
                        <select name="city" defaultValue={p.city || city}>
                          {cities.map((c) => (
                            <option key={c}>{c}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Delivery address
                        <input
                          name="address"
                          required
                          maxLength={300}
                          defaultValue={p.address}
                        />
                      </label>
                      <details>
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
                            defaultValue={p.estimated ? "" : p[k]}
                          />
                        ))}
                      </details>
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
                        Budget (₹)
                        <input
                          type="number"
                          min="1"
                          max="1000000"
                          name="budget"
                          required
                          defaultValue={p.budget ?? 500}
                        />
                      </label>
                      Allergies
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
                    {panel === "profile"
                      ? "Save preferences"
                      : panel === "login"
                        ? "Sign in"
                        : "Create account"}
                  </button>
                  {panel === "profile" ? (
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
