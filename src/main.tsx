import { GoogleEntry } from "./GoogleEntry";
import { OrderArt } from "./OrderArt";
import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Dices,
  House,
  Heart,
  Sparkles, ChefHat,
  ChevronDown,
  ArrowDown,
  ArrowLeft,
  Clock3,
  MapPin,
  ShoppingBag,
  Compass,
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
import type { UiAction } from "../shared/ui-action";
import { useCommerce } from "./Commerce";
import "./polish.css";
import {
  addressCityMismatch,
  cities,
  cityStates,
  nearestCity,
  pinOutsideCity,
} from "../shared/locations.js";
import { LocationPicker } from "./LocationPicker";
import "./location.css";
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

import "./kitchen.css";
import "./market.css";
import "./landing.css";
import "./ordering.css";
import "./studio.css";
import "./delivery.css";
import "./feast.css";
import "./spice.css";
import "@fontsource/anton/latin-400.css";
import "./poster.css";
import "./ordering-poster.css";
import "./explore.css";
import "./food-guide.css";
import { FoodGuide } from "./FoodGuide";
import { Feast } from "./Feast";
import { Spotlight, highlights } from "./Spotlight";
import { GenieMark } from "./GenieMark";
import covers from "./covers.json";
import { CatalogPhoto, photoKey } from "./FoodPhoto";

const cuisineArt: Record<string, string> = {
  All: "Veg Thali",
  "North Indian": "Paneer Butter Masala",
  "South Indian": "Idli Sambar",
  Biryani: "Egg Biryani",
  "Street Food": "Pani Puri",
  Chinese: "Veg Hakka Noodles",
  Healthy: "Quinoa Salad",
  Seafood: "Fish Fry",
  Desserts: "Rasmalai",
};

async function readList(
  load: Promise<unknown>,
  message: string,
): Promise<any[]> {
  const result = await load;
  if (!Array.isArray(result)) throw Error(message);
  return result;
}

async function previewJson(path: string): Promise<unknown> {
  const response = await fetch(path);
  if (!response.ok) throw Error("Catalog unavailable. Please retry.");
  return response.json().catch(() => {
    throw Error("Catalog unavailable. Please retry.");
  });
}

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
  const json = await r.json().catch(() => {
    throw Error("Service unavailable. Please retry.");
  });
  if (!r.ok)
    throw Object.assign(
      Error(json?.error || "Please retry or sign in again."),
      { retryAfter: json?.retryAfter },
    );
  return json;
}
function accountName(user: any): string {
  if (user?.kind === "eval") return "Demo guest";
  const name = user?.displayName?.trim();
  if (name) return name;
  const handle = user?.email
    ?.split("@")[0]
    .split("+")[0]
    .replace(/[._-]+/g, " ")
    .trim();
  return handle
    ? handle.charAt(0).toUpperCase() + handle.slice(1)
    : "My account";
}

function Portrait({ user }: { user: any }) {
  const [failed, setFailed] = useState("");
  const names = accountName(user).split(/\s+/);
  const initials = (
    names[0][0] + (names.length > 1 ? names[names.length - 1][0] : "")
  ).toUpperCase();
  return (
    <span className="accountPortrait" aria-hidden="true">
      {user.avatarUrl && failed !== user.avatarUrl ? (
        <img
          src={user.avatarUrl}
          referrerPolicy="no-referrer"
          alt=""
          onError={() => setFailed(user.avatarUrl)}
        />
      ) : (
        initials
      )}
    </span>
  );
}

function App() {
  const [authEmail, setAuthEmail] = useState("");
  const [emailWait, setEmailWait] = useState(0);
  useEffect(() => {
    if (!emailWait) return;
    const timer = setTimeout(() => setEmailWait(emailWait - 1), 1000);
    return () => clearTimeout(timer);
  }, [emailWait]);
  const signupLink = React.useRef<{
    access_token: string;
    refresh_token: string;
  } | null>(null);
  const [choosePassword, setChoosePassword] = useState(false);
  const [craving, ask] = useState("");
  const [firstTurn, startTurn] = useState<{
    id: string;
    message: string;
  } | null>(null);
  const [slide, setSlide] = useState(0);
  const [savedOnly, setSavedOnly] = useState(false);
  const [saved, setSaved] = useState<string[]>(() => {
    try {
      const list = JSON.parse(localStorage.getItem("twiggy.saved") || "[]");
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  });
  function toggleSaved(id: string) {
    const ids = saved.includes(id)
      ? saved.filter((x) => x !== id)
      : [...saved, id];
    setSaved(ids);
    try {
      localStorage.setItem("twiggy.saved", JSON.stringify(ids));
    } catch {
      /* session only */
    }
  }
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
    [loadingCatalog, setLoadingCatalog] = useState(true),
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
    [deliveryAddress, setDeliveryAddress] = useState(""),
    [deliveryLat, setDeliveryLat] = useState(""),
    [deliveryLng, setDeliveryLng] = useState(""),
    [menu, setMenu] = useState<any[]>([]),
    [busy, wait] = useState(false),
    [selected, select] = useState<any>(null);
  function open(name: string, limit?: number) {
    signupLink.current = null;
    setChoosePassword(false);
    if (name === "profile") {
      const targetCity = p.city || city;
      chooseDelivery(targetCity);
      setDeliveryAddress(p.city === targetCity ? p.address || "" : "");
      setDeliveryLat(p.estimated || p.lat == null ? "" : String(p.lat));
      setDeliveryLng(p.estimated || p.lng == null ? "" : String(p.lng));
    }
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
      const items = await readList(
        preview
          ? previewJson("/catalog/" + r.id + ".json")
          : api("menu/" + r.id),
        "Menu unavailable. Please retry.",
      );
      if (ticket === menuRequest.current) setMenu(items);
    } catch (e: any) {
      if (ticket === menuRequest.current) {
        setMenuFailed(true);
        warn(e.message);
      }
    }
  }
  const [sessionReady, setSessionReady] = useState(preview);
  useEffect(() => {
    const splash = document.getElementById("welcome");
    if (!splash || splash.classList.contains("done")) return;
    function reveal() {
      document.getElementById("root")?.removeAttribute("inert");
      splash!.classList.add("done");
      setTimeout(() => splash?.remove(), 220);
    }
    if (sessionReady && !loadingCatalog) return reveal();
    // The menu has its own loading and retry UI on slow connections.
    const timer = setTimeout(reveal, Math.max(0, 2600 - performance.now()));
    return () => clearTimeout(timer);
  }, [sessionReady, loadingCatalog]);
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
    if (preview) return;
    function handleVerification() {
      const url = new URL(location.href);
      const fragment = new URLSearchParams(url.hash.slice(1));
      const confirmation =
        fragment.get("type") === "signup" && fragment.has("access_token");
      const expired = fragment.has("error") || url.searchParams.has("error_code");
      if (confirmation || expired || fragment.has("access_token")) {
        // Never use a URL fragment as a Twiggy session. Require normal sign-in.
        url.hash = "";
        for (const key of ["error", "error_code", "error_description"])
          url.searchParams.delete(key);
        history.replaceState(history.state, "", url);
        open("login");
        if (confirmation && !expired && fragment.get("refresh_token")) {
          signupLink.current = {
            access_token: fragment.get("access_token")!,
            refresh_token: fragment.get("refresh_token")!,
          };
        }
        warn(
          expired
            ? "This verification link is invalid or expired. Enter your email and request a fresh link."
            : "Sign in to finish. Use the email address that received the link.",
        );
      }
    }
    handleVerification();
    window.addEventListener("hashchange", handleVerification);
    const url = new URL(location.href);
    const google = url.searchParams.get("google");
    if (google) {
      url.searchParams.delete("google");
      history.replaceState(history.state, "", url);
    }
    refresh()
      .then((account) => {
        if (!google) return;
        if (google === "ok" && account) {
          if (!account.profile.city) open("profile");
          return;
        }
        open("login");
        warn(
          google === "cancelled"
            ? "Google sign-in didn't finish. You can try again or use email."
            : google === "conflict"
              ? "This email belongs to an existing account. Sign in with your original method."
              : "Google sign-in is unavailable or the attempt expired. Please try again or use email.",
        );
      })
      .catch((e) => warn(e.message))
      .finally(() => setSessionReady(true));
    return () => window.removeEventListener("hashchange", handleVerification);
  }, []);
  useEffect(() => {
    let live = true;
    setSlide(0);
    setLoadingCatalog(true);
    setRows([]);
    catalogFailed("");
    readList(
      preview
        ? previewJson("/catalog/index.json")
        : api("restaurants?city=" + city),
      "Restaurant list unavailable. Please retry.",
    )
      .then((r) => {
        if (live) setRows(preview ? r.filter((row) => row.city === city) : r);
      })
      .catch((e) => {
        if (live) catalogFailed(e.message);
      })
      .finally(() => {
        if (live) setLoadingCatalog(false);
      });
    return () => {
      live = false;
    };
  }, [city, catalogAttempt]);
  const openRestaurants = rows.filter((r) => r.is_open);
  const picks = highlights(openRestaurants);
  const cityCuisines = [
    "All",
    ...cuisines.filter((c) => rows.some((r) => r.cuisine === c)),
  ];
  const term = search.trim().toLowerCase();
  const matchDish = (r: any): string | undefined =>
    term
      ? r.dishes?.find((name: string) => name.toLowerCase().includes(term))
      : undefined;
  const results = rows.filter(
    (r) =>
      (!savedOnly || saved.includes(r.id)) &&
      (!onlyOpen || r.is_open) &&
      (filter === "All" || r.cuisine === filter) &&
      ((r.name + " " + r.cuisine).toLowerCase().includes(term) || matchDish(r)),
  );
  if (sort === "Top rated") results.sort((a, b) => b.rating - a.rating);
  if (sort === "Lowest price")
    results.sort((a, b) => a.min_price - b.min_price);
  if (sort === "Name") results.sort((a, b) => a.name.localeCompare(b.name));
  function resetSearch() {
    setSavedOnly(false);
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
        data.city = deliveryCity;
        data.address = deliveryAddress.trim();
        const mismatch = addressCityMismatch(data.address, deliveryCity);
        if (mismatch) {
          throw Error(
            `Your address mentions ${mismatch}, but your selected city is ${deliveryCity}. Switch city to ${mismatch} or update the address.`,
          );
        }
        const latStr = deliveryLat.trim();
        const lngStr = deliveryLng.trim();
        if (latStr === "" && lngStr === "") {
          delete data.lat;
          delete data.lng;
        } else if (!latStr || !lngStr) {
          throw Error("Enter both coordinates or leave both blank.");
        } else {
          const latNum = Number(latStr);
          const lngNum = Number(lngStr);
          if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) {
            throw Error("Coordinates must be valid numbers.");
          }
          const check = pinOutsideCity(deliveryCity, latNum, lngNum);
          if (check.outside) {
            const closest = nearestCity(latNum, lngNum);
            throw Error(
              `That delivery pin is ~${check.distance} km from ${deliveryCity}. Clear the pin, or switch to ${closest}.`,
            );
          }
          data.lat = latNum;
          data.lng = lngNum;
        }
        await api("profile", data);
        await refresh();
        updated((n) => n + 1);
        open("");
      } else {
        const result = await api(panel, {
          ...Object.fromEntries(form),
          ...(panel === "login" && choosePassword && signupLink.current
            ? { confirmation: signupLink.current }
            : {}),
        });
        if (result.verify || result.signIn) {
          setAuthEmail(String(form.get("email") ?? ""));
          if (result.verify) setEmailWait(60);
          open("login");
          warn(
            result.signIn
              ? "Sign in with your email and password."
              : "Check your inbox and spam folder. Open the newest verification link, then sign in here.",
          );
          return;
        }
        const u = await refresh();
        open(u?.profile.city ? "" : "profile");
        setAuthEmail("");
      }
    } catch (e: any) {
      if (panel === "signup" && e.retryAfter) {
        setAuthEmail(String(form.get("email") ?? ""));
        setEmailWait(e.retryAfter);
        open("login");
      }
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  const p = user?.profile || {};
  const [homeFor, setHomeFor] = useState<string | null>(null);
  const onHome = !p.city || homeFor === user?.id;
  function switchView(home: boolean) {
    setHomeFor(home ? user?.id : null);
    history.replaceState(history.state, "", "#top");
    document.getElementById("top")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => {
    const target = document.querySelector(
      onHome ? ".landingHero" : ".desk .compose",
    );
    if (!target) return;
    const observer = new IntersectionObserver(
      ([entry]) =>
        setBrowsing(!entry.isIntersecting && entry.boundingClientRect.top < 0),
      // Allow for the restaurant section’s scroll margin at the anchor.
      { rootMargin: onHome ? "-24px 0px 0px" : "0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [onHome]);
  const shop = useCommerce(api, user, panel, open, warn, rows, loadMenu);
  async function signInWithGoogle(credential: string) {
    wait(true);
    warn("");
    try {
      await api("auth/google/credential", { credential });
      const params = new URLSearchParams({ google: "ok", city });
      location.replace(
        "/?" +
          params +
          (location.hash.startsWith("#group=") ? location.hash : ""),
      );
    } finally {
      wait(false);
    }
  }
  async function selectCity(
    name: string,
    coords?: { lat: number; lng: number },
  ) {
    if (name === city && !coords) {
      open("");
    } else if (user?.kind === "eval") {
      // Demo accounts have optional addresses, so switching city in the picker
      // updates their active catalog & delivery city immediately in one tap!
      wait(true);
      warn("");
      try {
        await api("profile", {
          city: name,
          diet: p.diet || "veg",
          allergens: p.allergens || [],
          budget: p.budget || 500,
          address: p.city === name ? p.address || "" : "",
          ...(coords ? { lat: coords.lat, lng: coords.lng } : {}),
        });
        await refresh();
        updated((n) => n + 1);
        setCity(name as typeof city);
        resetSearch();
        open("");
      } catch (e: any) {
        warn(e.message);
      } finally {
        wait(false);
      }
    } else if (user) {
      open("profile");
      chooseDelivery(name);
      setDeliveryAddress(p.city === name ? p.address || "" : "");
      setDeliveryLat(
        coords
          ? String(coords.lat)
          : p.city === name && !p.estimated && p.lat != null
            ? String(p.lat)
            : "",
      );
      setDeliveryLng(
        coords
          ? String(coords.lng)
          : p.city === name && !p.estimated && p.lng != null
            ? String(p.lng)
            : "",
      );
      warn("");
    } else {
      setCity(name as typeof city);
      resetSearch();
      open("");
    }
  }
  function controlSite(action: UiAction) {
    if (action.type === "home") {
      switchView(true);
      return;
    }
    if (action.type === "scroll") {
      if (action.target === "top") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      } else {
        location.hash = "explore";
        requestAnimationFrame(() => {
          document.getElementById("explore")?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
        });
      }
      return;
    }
    if (action.type === "open_panel") {
      open(action.panel, action.budget);
      return;
    }
    if (action.type === "city") {
      selectCity(action.city);
      return;
    }
    if (action.type === "open_menu") {
      const target =
        rows.find((r) => r.id === action.restaurantId) ??
        rows.find(
          (r) => r.name.toLowerCase() === action.restaurantName.toLowerCase(),
        );
      if (target) loadMenu({ ...target, menuSearch: action.menuSearch || "" });
      return;
    }
    if (action.type === "explore") {
      if (action.reset) resetSearch();
      if (action.cuisine) setFilter(action.cuisine);
      if (action.search !== undefined) setSearch(action.search);
      if (action.onlyOpen !== undefined) setOnlyOpen(action.onlyOpen);
      if (action.sort) setSort(action.sort);
      if (action.savedOnly !== undefined) setSavedOnly(action.savedOnly);
      location.hash = "explore";
      requestAnimationFrame(() => {
        document.getElementById("explore")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    }
  }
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
      const guest = await refresh();
      if (!craving.trim()) window.scrollTo({ top: 0, behavior: "instant" });
      if (guest?.kind === "eval" && craving.trim())
        startTurn({ id: guest.id, message: craving.trim() });
      ask("");
    } catch (e: any) {
      warn(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <a className="skipMain" href="#main">
        Skip to main content
      </a>
      <header
        className={onHome ? "discoveryHeader" : undefined}
        id="top"
        tabIndex={-1}
      >
        <a
          className="brand"
          href="#top"
          onClick={(event) => {
            if (!onHome) {
              event.preventDefault();
              switchView(true);
            }
          }}
          aria-label="Twiggy Genie home"
        >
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
        <button
          type="button"
          className="location cityTrigger"
          aria-label={"Browse city, current city " + city}
          aria-haspopup="dialog"
          onClick={() => open("location")}
        >
          <MapPin size={17} aria-hidden="true" />
          {city} <ChevronDown size={15} aria-hidden="true" />
        </button>
        <button
          className={user ? "ink account hasIdentity" : "ink account"}
          title={user ? accountName(user) : undefined}
          aria-haspopup="dialog"
          aria-label={preview ? "Preview" : user ? "Profile" : "Sign in"}
          disabled={preview}
          onClick={() => open(user ? "profile" : "login")}
        >
          {user ? (
            <>
              <Portrait user={user} />
              <span className="accountFirstName">
                {accountName(user).split(/\s+/)[0]}
              </span>
              <ChevronDown size={15} aria-hidden="true" />
            </>
          ) : (
            <>
              <UserRound size={17} />
              <span>{preview ? "Preview" : "Sign in"}</span>
            </>
          )}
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
      <main
        id="main"
        tabIndex={-1}
        className={onHome ? "discovery" : undefined}
      >
        {p.city && (
          <div hidden={onHome}>
            <button
              type="button"
              className="genieHome"
              onClick={() => switchView(true)}
            >
              <ArrowLeft size={18} aria-hidden="true" /> Back to home
            </button>
            <Genie
              active={!onHome && !panel}
              firstMessage={
                firstTurn && firstTurn.id === user.id
                  ? firstTurn.message
                  : undefined
              }
              onStarted={() => startTurn(null)}
              refresh={refresh}
              key={user.id + ":" + budgetRevision + ":" + shop.finished}
              user={user}
              shop={shop}
              api={api}
              open={open}
              control={controlSite}
            />
          </div>
        )}
        {onHome && (
          <section className="landingHero poster" data-flavor={slide % 3}>
            <Feast />
            <div className="sunset" aria-hidden="true">
              <div />
            </div>
            <div className="landingCopy">
              <div className="landingTitle">
                {location.hash.startsWith("#group=") && (
                  <small>You're invited to a group order</small>
                )}
                <div className="kicker">
                  <ChefHat size={19} aria-hidden="true" />
                  {preview ? "Restaurant guide" : "Your personal food guide"}
                </div>
                <h1>
                  <span className="hungry">
                    Hungry,
                    <span aria-hidden="true" className="mascot">
                      <img alt="" src="/genie-chat.svg" />
                      <svg viewBox="0 0 110 95">
                        <path d="M20 24 7 14M34 15 30 3M11 39 1 38M89 63 103 70M86 75 96 86M72 80 75 93" />
                      </svg>
                    </span>
                  </span>{" "}
                  <em>
                    {city}?
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 328 18"
                      preserveAspectRatio="none"
                    >
                      <path
                        d="M4 14Q102 -2 322 9M95 14Q246 7 301 14"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="5"
                        strokeLinecap="round"
                      />
                    </svg>
                  </em>
                </h1>
                <p className="intro">
                  {preview
                    ? "Browse local restaurants and explore their menus."
                    : "Tell Genie your craving in English or Hinglish. Get local picks within your budget."}
                </p>
              </div>
              <div className="landingActions">
                {!preview && (
                  <form
                    className="trial"
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (p.city) switchView(false);
                      else if (user) open("profile");
                      else demo();
                    }}
                  >
                    {!user && !location.hash.startsWith("#group=") && (
                      <label className="askBox">
                        <Sparkles size={21} />
                        <input
                          type="text"
                          maxLength={600}
                          value={craving}
                          onChange={(e) => ask(e.target.value)}
                          disabled={busy}
                          placeholder="Try “Something spicy under ₹300”"
                          aria-label="Ask Genie about food"
                        />
                      </label>
                    )}
                    {!user && (
                      <label className="startDiet">
                        Diet preference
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
                      {p.city
                        ? "Open Genie"
                        : user
                          ? "Finish profile"
                          : location.hash.startsWith("#group=")
                            ? "Join with demo profile"
                            : busy
                              ? "Starting…"
                              : craving.trim()
                                ? "Ask Genie"
                                : "Try Genie free"}{" "}
                      <ArrowUpRight size={17} />
                    </button>
                  </form>
                )}
                {openRestaurants.length > 0 && (
                  <button
                    className="surprise"
                    aria-label="Surprise me with an open restaurant menu"
                    onClick={() =>
                      loadMenu(
                        openRestaurants[
                          Math.floor(Math.random() * openRestaurants.length)
                        ],
                      )
                    }
                  >
                    <Dices size={18} /> Surprise me
                  </button>
                )}
                <a className="landingBrowse" href="#explore">
                  Browse menus <ArrowDown size={16} aria-hidden="true" />
                </a>
                {!preview && !user && (
                  <p className="demoNote">
                    1-hour demo · Simulated orders · No payment
                  </p>
                )}
              </div>
            </div>
            <Spotlight
              picks={picks}
              index={slide}
              change={setSlide}
              open={loadMenu}
            />
          </section>
        )}
        <section
          id="explore"
          tabIndex={-1}
          className="exploreArea"
          aria-label="Restaurants"
        >
          {!loadingCatalog && rows.length > 0 && (
            <div className="cityPulse">
              <span />
              {city} <i /> {openRestaurants.length} open now
            </div>
          )}
          <div className="browseHead">
            <h2>
              Explore <em>restaurants</em>
            </h2>
            <label className="search catalog">
              <Search size={18} />
              <input
                type="search"
                aria-label="Search restaurants or cuisines, or find a dish"
                placeholder="Search dishes, places or cuisines"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
          </div>
          <nav aria-label="Cuisine">
            <select
              aria-label="Filter by cuisine"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              {cityCuisines.map((c) => (
                <option key={c} value={c}>
                  {c === "All" ? "All cuisines" : c}
                </option>
              ))}
            </select>
            {cityCuisines.map((c) => (
              <button
                key={c}
                aria-pressed={filter === c}
                onClick={(e) => {
                  setFilter(c);
                  e.currentTarget.scrollIntoView({
                    block: "nearest",
                    inline: "nearest",
                  });
                }}
              >
                <CatalogPhoto name={cuisineArt[c]} />
                <span className="categoryName">{c}</span>
              </button>
            ))}
          </nav>
          <div className="marketActions">
            <span role="status" className="resultCount">
              {loadingCatalog
                ? "Loading…"
                : results.length +
                  " " +
                  (results.length === 1 ? "place" : "places")}
            </span>
            <div className="sortControls">
              <button
                aria-pressed={onlyOpen}
                onClick={() => setOnlyOpen(!onlyOpen)}
              >
                <Clock3 size={15} aria-hidden="true" /> Open now
              </button>
              <select
                value={sort}
                aria-label="Sort restaurants"
                onChange={(e) => setSort(e.target.value)}
              >
                {[
                  "Featured",
                  "Top rated",
                  "Name",
                  ...(rows.length &&
                  rows.every((r) => Number.isFinite(r.min_price))
                    ? ["Lowest price"]
                    : []),
                ].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              {(search ||
                filter !== "All" ||
                savedOnly ||
                onlyOpen ||
                sort !== "Featured") && (
                <button onClick={resetSearch}>Reset</button>
              )}
            </div>
            <button
              className="savedFilter"
              aria-pressed={savedOnly}
              onClick={() => setSavedOnly(!savedOnly)}
            >
              <Heart size={16} fill={savedOnly ? "currentColor" : "none"} />{" "}
              Saved ({rows.filter((r) => saved.includes(r.id)).length})
            </button>
            {shop.bar}
          </div>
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
          {loadingCatalog && (
            <div role="status" className="catalogStatus">
              Finding restaurants in {city}…
            </div>
          )}
          {!loadingCatalog && !catalogError && !rows.length && (
            <div role="status" className="emptySearch">
              No restaurants listed in {city}. Try another city.
            </div>
          )}
          <article>
            {results.map((r) => {
              const match = matchDish(r);
              const feature =
                match || covers[r.id as keyof typeof covers] || r.cuisine;
              return (
                <div className="restaurantTile" key={r.id}>
                  <button
                    className={r.is_open ? "card" : "card closed"}
                    onClick={() =>
                      loadMenu({ ...r, menuSearch: match ? term : "" })
                    }
                  >
                    {r.id === "R112" && !match ? (
                      <span className="foodPhoto seafoodPair">
                        <CatalogPhoto name="Prawn Curry" />
                        <CatalogPhoto name="Fish Fry" />
                      </span>
                    ) : (
                      <CatalogPhoto
                        name={
                          photoKey(feature)
                            ? feature
                            : covers[r.id as keyof typeof covers]
                        }
                      />
                    )}
                    <div>
                      <strong>{r.name}</strong>
                      <p className="coverDish">{feature}</p>
                      <small className="foodCuisine">{r.cuisine}</small>
                      {Number.isFinite(r.min_price) && (
                        <span className="menuStats">
                          <span>From ₹{r.min_price}</span>
                          {Number.isInteger(r.veg_count) && (
                            <span>
                              {r.veg_count} veg{" "}
                              {r.veg_count === 1 ? "dish" : "dishes"}
                            </span>
                          )}
                        </span>
                      )}
                      <b>
                        <Star size={14} fill="currentColor" /> {r.rating}
                        <span className="availability">
                          {r.is_open ? "Open" : "Closed"}
                        </span>
                      </b>
                    </div>
                  </button>
                  <FoodGuide name={feature} rating={r.rating} place={r.name} />
                  <button
                    className="savePlace"
                    aria-label={"Save " + r.name}
                    aria-pressed={saved.includes(r.id)}
                    onClick={() => toggleSaved(r.id)}
                  >
                    <Heart
                      size={18}
                      fill={saved.includes(r.id) ? "currentColor" : "none"}
                    />
                  </button>
                </div>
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
              <p>
                {savedOnly
                  ? "Tap a heart to save a restaurant on this device, or clear your filters."
                  : "Try another cuisine or clear your filters."}
              </p>
              <button onClick={resetSearch}>Show all restaurants</button>
            </div>
          )}
        </section>
        {onHome && !panel && (
          <div
            className="mobileDock"
            data-browsing={browsing}
            role="navigation"
            aria-label="Quick navigation"
          >
            <a
              href="#top"
              aria-current={!browsing ? "location" : undefined}
              aria-label="Home"
            >
              <House />
            </a>
            <button
              aria-label="Browse all restaurants"
              aria-pressed={browsing && !savedOnly}
              onClick={() => {
                resetSearch();
                location.hash = "explore";
                document.getElementById("explore")?.focus();
              }}
            >
              <Compass />
            </button>
            <button
              aria-label="Your favorites"
              aria-pressed={savedOnly && browsing}
              onClick={() => {
                resetSearch();
                setSavedOnly(true);
                location.hash = "explore";
                document.getElementById("explore")?.focus();
              }}
            >
              <Heart />
            </button>
            {!preview && (
              <button
                aria-label={user ? "Account settings" : "Account sign in"}
                onClick={() => open(user ? "profile" : "login")}
              >
                <UserRound />
              </button>
            )}
          </div>
        )}
        {browsing && !onHome && !panel && (
          <div
            className="returnBar"
            role="navigation"
            aria-label="Ordering shortcuts"
          >
            <button
              onClick={() => {
                location.hash = "top";
                document.getElementById("top")?.focus();
              }}
            >
              <GenieMark size={23} /> Back to Genie
            </button>
            <button onClick={() => open("cart")}>
              <ShoppingBag size={17} /> Cart · ₹{shop.cart?.total ?? 0}
            </button>
          </div>
        )}
        <footer>
          <span>Twiggy Genie</span> Simulated orders · No payments{" "}
          <a
            href="/privacy.html"
            style={{ color: "var(--pine)", paddingBlock: 12 }}
          >
            Privacy policy
          </a>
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
          aria-labelledby="app-dialog-title"
          className={panel === "menu" ? "restaurantMenu" : panel + "Panel"}
          ref={(d) => {
            if (d && !d.open) d.showModal();
          }}
          onCancel={() => open("")}
        >
          <div className="dialogTitle">
            {(panel === "menu" || panel === "cart" || panel === "review") && (
              <OrderArt stage={panel} />
            )}
            {["cart", "review", "menu", "orders"].includes(panel) && (
              <div className="stageTitle">
                {panel === "menu" ? (
                  <>
                    <Soup size={16} /> Restaurant menu
                  </>
                ) : panel === "orders" ? (
                  <>
                    <Clock3 size={16} /> Simulated delivery
                  </>
                ) : (
                  <>
                    <ShoppingBag size={16} />{" "}
                    {panel === "cart"
                      ? "1 of 2 · Your selection"
                      : "2 of 2 · Final check"}
                  </>
                )}
              </div>
            )}
            <button
              className="close"
              aria-label="Close"
              onClick={() => open("")}
            >
              <X />
            </button>
            <h2 id="app-dialog-title">
              {(panel === "login" || panel === "signup") && (
                <img src="/genie-chat.svg" width="46" height="46" alt="" />
              )}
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
                  location: "Choose a city",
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
              (panel === "location" ? (
                <LocationPicker city={city} onChoose={selectCity} />
              ) : panel === "menu" ? (
                menuFailed ? (
                  <button onClick={() => loadMenu(selected)}>Retry menu</button>
                ) : (
                  <RestaurantMenu
                    viewCart={() => open("cart")}
                    key={selected.id + ":" + (selected.menuSearch || "")}
                    restaurant={selected}
                    initialSearch={selected.menuSearch}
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
                      <div className="accountSummary">
                        <Portrait user={user} />
                        <div>
                          <strong>{accountName(user)}</strong>
                          <div className="accountEmail">
                            {user.email || "Temporary demo account"}
                          </div>
                        </div>
                      </div>
                      <h3>
                        <MapPin size={17} />
                        Delivery
                      </h3>
                      <label>
                        Home city / state
                        <select
                          name="city"
                          value={deliveryCity}
                          onChange={(e) => {
                            const nextCity = e.target.value;
                            chooseDelivery(nextCity);
                            // Keep the user's address editable so they can fix mismatches cleanly.
                            setDeliveryLat(
                              p.city === nextCity && !p.estimated && p.lat != null
                                ? String(p.lat)
                                : "",
                            );
                            setDeliveryLng(
                              p.city === nextCity && !p.estimated && p.lng != null
                                ? String(p.lng)
                                : "",
                            );
                            warn("");
                          }}
                        >
                          {cities.map((c) => (
                            <option key={c} value={c}>
                              {c} ({cityStates[c]})
                            </option>
                          ))}
                        </select>
                      </label>
                      {p.city && deliveryCity !== p.city && (
                        <p className="locationHint">
                          Saving switches your menus and delivery city to{" "}
                          {deliveryCity} ({cityStates[deliveryCity]}). Items
                          from {p.city} can’t be checked out here.
                        </p>
                      )}
                      <label>
                        Delivery address
                        {user.kind === "eval" ? " (optional)" : ""}
                        <input
                          name="address"
                          required={user.kind !== "eval"}
                          placeholder={
                            user.kind === "eval"
                              ? "Use city centre for this demo"
                              : `Street, area in ${deliveryCity}`
                          }
                          maxLength={300}
                          value={deliveryAddress}
                          onChange={(e) => {
                            setDeliveryAddress(e.target.value);
                            warn("");
                          }}
                        />
                      </label>
                      {(() => {
                        const mismatch = addressCityMismatch(
                          deliveryAddress,
                          deliveryCity,
                        );
                        if (!mismatch) return null;
                        return (
                          <div className="locationMismatch" role="alert">
                            <span>
                              This address mentions <strong>{mismatch}</strong>,
                              not {deliveryCity}.
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                chooseDelivery(mismatch);
                                setDeliveryLat("");
                                setDeliveryLng("");
                                warn("");
                              }}
                            >
                              Switch to {mismatch}
                            </button>
                          </div>
                        );
                      })()}
                      <details>
                        <summary>Delivery pin (optional)</summary>
                        Without a pin, tracking uses the {deliveryCity} city
                        centre. Street addresses are not geocoded.
                        <div className="pinActions">
                          <button
                            type="button"
                            className="pinLocation"
                            onClick={() => {
                              if (!navigator.geolocation)
                                return warn(
                                  "Location unavailable. Enter your coordinates below.",
                                );
                              navigator.geolocation.getCurrentPosition(
                                ({ coords }) => {
                                  const latStr = coords.latitude.toFixed(6);
                                  const lngStr = coords.longitude.toFixed(6);
                                  setDeliveryLat(latStr);
                                  setDeliveryLng(lngStr);
                                  const check = pinOutsideCity(
                                    deliveryCity,
                                    coords.latitude,
                                    coords.longitude,
                                  );
                                  if (check.outside) {
                                    warn(
                                      `Your GPS pin is ~${check.distance} km from ${deliveryCity}. Switch city to ${nearestCity(coords.latitude, coords.longitude)} or clear the pin.`,
                                    );
                                  } else {
                                    warn("");
                                  }
                                },
                                () =>
                                  warn(
                                    "Location unavailable. Enter your coordinates below.",
                                  ),
                                { timeout: 10000 },
                              );
                            }}
                          >
                            Use my current location
                          </button>
                          {(deliveryLat || deliveryLng) && (
                            <button
                              type="button"
                              className="clearPin"
                              onClick={() => {
                                setDeliveryLat("");
                                setDeliveryLng("");
                                warn("");
                              }}
                            >
                              Clear pin
                            </button>
                          )}
                        </div>
                        <input
                          name="lat"
                          aria-label="lat"
                          placeholder="Latitude"
                          type="number"
                          step="any"
                          value={deliveryLat}
                          onChange={(e) => {
                            setDeliveryLat(e.target.value);
                            warn("");
                          }}
                        />
                        <input
                          name="lng"
                          aria-label="lng"
                          placeholder="Longitude"
                          type="number"
                          step="any"
                          value={deliveryLng}
                          onChange={(e) => {
                            setDeliveryLng(e.target.value);
                            warn("");
                          }}
                        />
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
                      <GoogleEntry
                        api={api}
                        busy={busy}
                        onCredential={signInWithGoogle}
                      />
                      <p className="authHelp">
                        Google shares your email and basic profile with Supabase
                        to sign you in to Twiggy Genie.{" "}
                        <a
                          href="/privacy.html"
                          target="_blank"
                          rel="noreferrer"
                        >
                          Privacy policy
                        </a>
                      </p>
                      <div className="emailDivider">
                        {panel === "signup"
                          ? "Or create an account with email"
                          : "Or sign in with email"}
                      </div>
                      {panel === "signup" && (
                        <small>
                          We’ll send a verification link. Check your spam folder
                          if it doesn’t arrive.
                        </small>
                      )}
                      <label>
                        Email
                        <input
                          type="email"
                          name="email"
                          required
                          defaultValue={authEmail}
                          autoComplete="email"
                          onChange={(e) => {
                            if (
                              e.target.value.trim().toLowerCase() !==
                              authEmail.trim().toLowerCase()
                            )
                              setEmailWait(0);
                          }}
                        />
                      </label>
                      {panel === "login" && signupLink.current && (
                        <label className="passwordChoice">
                          <input
                            type="checkbox"
                            checked={choosePassword}
                            onChange={(e) =>
                              setChoosePassword(e.target.checked)
                            }
                          />
                          Choose a new password for this account
                        </label>
                      )}
                      <label>
                        {choosePassword ? "New password" : "Password"}
                        <input
                          key={String(choosePassword)}
                          autoComplete={
                            choosePassword || panel === "signup"
                              ? "new-password"
                              : "current-password"
                          }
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
                          ? choosePassword
                            ? "Set password and sign in"
                            : "Sign in"
                          : "Create account"}
                  </button>
                  {panel === "login" && (
                    <button
                      type="button"
                      disabled={busy || emailWait > 0}
                      onClick={async (event) => {
                        const input =
                          event.currentTarget.form?.elements.namedItem(
                            "email",
                          ) as HTMLInputElement;
                        if (!input.reportValidity()) return;
                        wait(true);
                        try {
                          await api("resend", { email: input.value });
                          setAuthEmail(input.value);
                          setEmailWait(60);
                          warn(
                            "If your address is eligible, check your inbox and spam folder for the newest link.",
                          );
                        } catch (e: any) {
                          if (e.retryAfter) {
                            setAuthEmail(input.value);
                            setEmailWait(e.retryAfter);
                          }
                          warn(e.message);
                        } finally {
                          wait(false);
                        }
                      }}
                    >
                      {emailWait
                        ? "Resend in " +
                          Math.floor(emailWait / 60) +
                          ":" +
                          String(emailWait % 60).padStart(2, "0")
                        : "Resend verification email"}
                    </button>
                  )}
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
