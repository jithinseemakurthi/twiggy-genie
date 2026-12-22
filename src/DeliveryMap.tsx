import { pickupSeconds, deliverySeconds } from "../shared/delivery";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Maximize2,
  Minimize2,
  Crosshair,
  House,
  Pause,
  Play,
  RotateCcw,
  Store,
  Route,
} from "lucide-react";
import "./delivery.css";

function Scooter() {
  return (
    <g
      className="scooter"
      stroke="#202023"
      strokeWidth="2.3"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <ellipse
        cx="0"
        cy="3"
        rx="35"
        ry="4.5"
        fill="#17281c"
        opacity=".18"
        stroke="none"
      />
      {[-21, 22].map((x) => (
        <g key={x} transform={`translate(${x} -6)`}>
          <circle r="9" fill="#25262a" />
          <circle r="5" fill="#eae9df" stroke="none" />
          <path className="spokes" d="M-4 0H4M0 -4V4" strokeWidth="1.8" />
        </g>
      ))}
      <g className="suspension">
        <path
          d="M-32 -10Q-30 -23 -18 -23H-6L1 -11H11L14 -26H21L25 -15Q14 -15 13 -6H-5L-11 -12Z"
          fill="#ff673f"
        />
        <path d="M14 -12Q21 -21 31 -11L30 -9L14 -10Z" fill="#ff673f" />
        <path d="M17 -24L13 -32H7" fill="none" />
        <path d="M16 -28L22 -30V-24H17Z" fill="#fff4b4" />
        <rect x="-27" y="-25" width="27" height="5" rx="2.5" fill="#272633" />
        <rect x="-35" y="-44" width="19" height="21" rx="4" fill="#e3fc35" />
        <path
          d="M-34 -38H-17M-28 -33L-25 -30L-21 -34"
          fill="none"
          strokeWidth="1.7"
        />
        <path
          d="M-8 -28L5 -24L2 -14L7 -13V-10H-3V-20H-10Q-15 -21 -12 -29Z"
          fill="#35334b"
        />
        <path d="M-13 -27Q-12 -44 -4 -44Q3 -44 3 -28Z" fill="#f55c37" />
        <path
          d="M-5 -38L2 -31H11"
          stroke="#1c1b23"
          strokeWidth="6"
          fill="none"
        />
        <path
          d="M-5 -38L2 -31H10"
          stroke="#ff9261"
          strokeWidth="3"
          fill="none"
        />
        <path d="M-5 -52H6V-45Q2 -39 -5 -44Z" fill="#fcc69a" />
        <path
          d="M-10 -46C-16 -58 -3 -65 5 -58L10 -52H1L-1 -46Z"
          fill="#ff7047"
        />
        <path d="M-7 -55L-4 -57" stroke="#fff2ce" />
      </g>
    </g>
  );
}

function useMotionPreference() {
  const [reduced, set] = useState(
    () => matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const m = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => set(m.matches);
    m.addEventListener("change", update);
    return () => m.removeEventListener("change", update);
  }, []);
  return reduced;
}

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { cityCenters } from "../shared/locations";
import sampleRoad from "./bengaluru-route.json";
import { createPortal } from "react-dom";
type Point = [number, number];
type Road = { coordinates: number[][]; steps: (string | number)[][] };
type Trip = {
  status: string;
  city: string;
  items: { restaurant?: string; name?: string; lat: number; lng: number }[];
  estimated?: boolean;
  dropoff?: Point;
  elapsedSeconds?: number;
  createdAt?: string;
};
const cache = new Map<string, Promise<Road>>();
let nextRequest = 0;
// Bengaluru sample and on-demand routes: OSRM / FOSSGIS, © OpenStreetMap contributors (ODbL).
function directions(key: string) {
  if (key === "77.61355,13.04221;77.595,12.972")
    return Promise.resolve(sampleRoad);
  const hit = cache.get(key);
  if (hit) return hit;
  const wait = Math.max(0, nextRequest - Date.now());
  nextRequest = Date.now() + wait + 1100;
  const request = new Promise<void>((resolve) => setTimeout(resolve, wait))
    .then(async () => {
      const r = await fetch(
        "https://routing.openstreetmap.de/routed-car/route/v1/driving/" +
          key +
          "?overview=full&geometries=geojson&steps=true",
        {
          signal: AbortSignal.timeout(12000),
          credentials: "omit",
          cache: "no-store",
        },
      );
      if (!r.ok) throw Error();
      const road = (await r.json()).routes[0];
      if (!road.distance || road.geometry.coordinates.length < 2) throw Error();
      return {
        coordinates: road.geometry.coordinates,
        steps: road.legs[0].steps.map(
          (s: { name: string; distance: number }) => [s.name, s.distance],
        ),
      };
    })
    .catch((e) => {
      cache.delete(key);
      throw e;
    });
  if (cache.size >= 20) cache.delete(cache.keys().next().value!);
  cache.set(key, request);
  return request;
}
export function DeliveryMap({ order }: { order: Trip }) {
  const sample = order.status === "SAMPLE";
  const item =
    sample && order.city === "Bengaluru"
      ? { restaurant: "Chaat Hub 1", lat: 13.04221, lng: 77.61355 }
      : order.items[0];
  const stop =
    order.dropoff ?? cityCenters[order.city as keyof typeof cityCenters];
  const [allowed, allow] = useState(false);
  if (!item || !stop || item.lat == null || item.lng == null)
    return <p role="status">Waiting for restaurant coordinates…</p>;
  if (!sample && !order.estimated && !order.dropoff)
    return (
      <p className="routeNotice">No delivery pin saved for this older order.</p>
    );
  if (!sample && !order.estimated && !allowed)
    return (
      <div className="routeNotice">
        To show your route, Twiggy shares the pickup and delivery pins with{" "}
        <a
          href="https://routing.openstreetmap.de/about.html"
          target="_blank"
          rel="noreferrer"
        >
          FOSSGIS
        </a>{" "}
        for directions and loads OpenStreetMap tiles.
        <button onClick={() => allow(true)}>Show my route</button>
      </div>
    );
  const key =
    [item.lng, item.lat].join(",") + ";" + [stop[1], stop[0]].join(",");
  return (
    <Ride
      key={key}
      order={order}
      restaurant={item.restaurant || item.name || "Restaurant"}
      routeKey={key}
      estimated={sample || !!order.estimated}
    />
  );
}
function Ride({
  order,
  restaurant,
  routeKey,
  estimated,
}: {
  order: Trip;
  restaurant: string;
  routeKey: string;
  estimated: boolean;
}) {
  const [route, setRoute] = useState<Road>();
  const [error, fail] = useState(false),
    [attempt, retry] = useState(0);
  const [street, setStreet] = useState(""),
    [distance, setDistance] = useState("");
  const holder = useRef<HTMLDivElement>(null),
    rider = useRef<SVGSVGElement>(null);
  const pins = useMemo(
    () => [document.createElement("div"), document.createElement("div")],
    [],
  );
  const scene = useRef<{
    map: L.Map;
    trail: L.Polyline;
    fit: () => void;
  } | null>(null);
  const [from, to] = useMemo(
    () =>
      routeKey
        .split(";")
        .map((pair) => pair.split(",").reverse().map(Number) as Point),
    [routeKey],
  );
  useEffect(() => {
    let active = true;
    fail(false);
    directions(routeKey)
      .then((data) => {
        if (active) setRoute(data);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [routeKey, attempt]);
  const path = useMemo(() => {
    const points = (route?.coordinates || []).map(([lng, lat]) =>
      L.latLng(lat, lng),
    );
    let total = 0;
    const lengths = points.map(
      (p, i) => (total += i ? p.distanceTo(points[i - 1]) : 0),
    );
    return { points, lengths, total };
  }, [route]);
  useEffect(() => {
    const map = L.map(holder.current!, {
      zoomControl: false,
      zoomSnap: 0.25,
      zoomDelta: 1,
      zoomAnimation: false,
      fadeAnimation: false,
      markerZoomAnimation: false,
      maxZoom: 19,
      minZoom: 3,
    });
    map.attributionControl.setPrefix(false);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener">OSRM</a> · <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener">Fix the map</a>',
    }).addTo(map);
    L.control.zoom({ position: "bottomright" }).addTo(map);
    const bounds = L.latLngBounds([from, to, ...path.points]);
    const fit = () =>
      map.fitBounds(bounds, {
        paddingTopLeft: [59, 82],
        paddingBottomRight: [62, 48],
        maxZoom: 17,
        animate: false,
      });
    fit();
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      fit();
      setFollow(false);
    });
    observer.observe(holder.current!);
    const line = (color: string, weight: number) =>
      L.polyline(path.points, {
        weight,
        color,
        interactive: false,
        smoothFactor: 0,
        opacity: 1,
      }).addTo(map);
    line("#ffffff", 11);
    line("#202224", 8);
    line("#dcfc27", 4.5);
    const trail = line("#ff6639", 4.5);
    trail.setLatLngs([]);
    [from, to].forEach((p, i) => {
      const road = path.points[i ? path.points.length - 1 : 0];
      if (road)
        L.polyline([p, road], {
          dashArray: "2 5",
          color: "#282932",
          weight: 3,
        }).addTo(map);
      const name = i
        ? estimated
          ? order.city + " centre"
          : "Delivery pin"
        : restaurant;
      L.marker(p, {
        title: name,
        icon: L.divIcon({
          className: "stopPin stop" + i,
          html: pins[i],
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        }),
      })
        .addTo(map)
        .bindTooltip(
          Object.assign(document.createElement("span"), { textContent: name }),
          { direction: "top", offset: [0, -18] },
        );
    });
    scene.current = { map, trail, fit };
    map.on("dragstart", () => setFollow(false));
    return () => {
      observer.disconnect();
      map.remove();
      scene.current = null;
    };
  }, [path, from, to, pins, restaurant, estimated, order.city]);

  const [expanded, expand] = useState(false);
  const [follow, setFollow] = useState(false),
    [paused, freeze] = useState(false),
    [preview, play] = useState(false);
  const reduced = useMotionPreference();
  const [previewLeft, setPreviewLeft] = useState(8);
  const [age, setAge] = useState(0);
  const clock = useRef({ at: performance.now(), age: 0 });
  const previewTime = useRef(0),
    position = useRef(0);
  const sample = order.status === "SAMPLE";
  const delivered = order.status === "DELIVERED",
    travel = order.status === "OUT_FOR_DELIVERY";
  useEffect(() => {
    const elapsed =
      order.elapsedSeconds ??
      (order.createdAt ? (Date.now() - Date.parse(order.createdAt)) / 1000 : 0);
    clock.current = { age: Math.max(0, elapsed), at: performance.now() };
    const update = () =>
      setAge(
        Math.floor(
          clock.current.age + (performance.now() - clock.current.at) / 1000,
        ),
      );
    update();
    if (delivered || sample) return;
    const t = setInterval(update, 1000);
    return () => clearInterval(t);
  }, [order.elapsedSeconds, order.createdAt, delivered, sample]);
  useEffect(() => {
    if (!route || !scene.current) return;
    const { map, trail } = scene.current;
    const { points, lengths, total } = path;
    const bike = rider.current!;
    const steps = route.steps;
    const metres = steps.reduce((n, s) => n + Number(s[1]), 0);
    let current = points[0];
    let lastIndex = -1;
    const locate = () => {
      const p = map
        .project(current)
        .subtract(map.getPixelOrigin())
        .add(map.layerPointToContainerPoint(L.point(0, 0)));
      // Lift the scooter clear of the endpoint badges when parked.
      const nearest = Math.min(
        ...[from, to].map((pin) =>
          map.latLngToContainerPoint(pin).distanceTo(p),
        ),
      );
      p.y -= Math.max(0, 23 - nearest * 0.65);
      bike.style.transform = "translate3d(" + p.x + "px," + p.y + "px,0)";
    };
    map.on("move resize", locate);

    let zoomIn = follow;
    function draw(t: number) {
      const target = t * total;
      let i = 1;
      while (i < points.length - 1 && lengths[i] < target) i++;
      const a = points[i - 1],
        b = points[i],
        ratio = (target - lengths[i - 1]) / (lengths[i] - lengths[i - 1] || 1);
      current = L.latLng(
        a.lat + (b.lat - a.lat) * ratio,
        a.lng + (b.lng - a.lng) * ratio,
      );
      bike.dataset.position = current.lat + "," + current.lng;
      if (lastIndex !== i) {
        const delta = points[Math.min(points.length - 1, i + 2)].lng - a.lng;
        if (Math.abs(delta) > 0.00003)
          bike.style.setProperty("--face", delta < 0 ? "-1" : "1");
        lastIndex = i;
      }
      trail.setLatLngs([...points.slice(0, i), current]);
      if (follow) {
        if (zoomIn) {
          map.setView(
            current,
            Math.min(
              18,
              map.getBoundsZoom(
                L.latLngBounds([from, to, ...points]),
                false,
                L.point(121, 130),
              ) + 2,
            ),
            { animate: false },
          );
          zoomIn = false;
        } else map.panTo(current, { animate: false });
      }
      locate();
      let offset = t * metres,
        name = "";
      for (const [label, meters] of steps) {
        if (label) name = String(label);
        if (offset <= Number(meters)) break;
        offset -= Number(meters);
      }
      const left = (1 - t) * metres;
      setStreet(t === 1 ? "Arrived" : name || "On the way");
      setDistance(
        (left >= 1000
          ? (left / 1000).toFixed(1) + " km"
          : Math.round(left) + " m") + (t > 0 ? " left" : ""),
      );
    }

    let remaining = -1;
    let frame = 0,
      last = performance.now();
    function paint(now: number) {
      const elapsed = clock.current.age + (now - clock.current.at) / 1000;
      const moving = !paused && (!reduced || preview);
      if (preview && moving) previewTime.current += Math.min(100, now - last);
      last = now;
      if (preview) {
        const next = Math.max(
          0,
          Math.ceil((8000 - previewTime.current) / 1000),
        );
        if (next !== remaining) {
          setPreviewLeft(next);
          remaining = next;
        }
      }
      if (preview && previewTime.current >= 8800) {
        play(false);
        return;
      }
      if (!paused || (!preview && delivered)) {
        position.current = preview
          ? Math.min(1, previewTime.current / 8000)
          : delivered
            ? 1
            : travel
              ? Math.min(
                  0.98,
                  Math.max(
                    0,
                    (elapsed - pickupSeconds) /
                      (deliverySeconds - pickupSeconds),
                  ),
                )
              : 0;
      }
      const t = position.current;

      draw(t);
      if (moving && (preview || (travel && t < 0.98)))
        frame = requestAnimationFrame(paint);
    }
    paint(last);
    return () => {
      cancelAnimationFrame(frame);
      map.off("move resize", locate);
    };
  }, [
    route,
    travel,
    delivered,
    preview,
    paused,
    follow,
    reduced,
    order.elapsedSeconds,
  ]);
  const seconds = Math.max(0, deliverySeconds - age);
  const eta = delivered
    ? "Delivered"
    : seconds
      ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
      : "Arriving";
  return (
    <div className="deliveryMap" data-expanded={expanded}>
      <div className="streetFrame">
        <div
          className="streetCanvas"
          role="region"
          aria-label={"Street route from " + restaurant}
          ref={holder}
        />
        {createPortal(<Store size={18} />, pins[0])}
        {createPortal(<House size={18} />, pins[1])}
        {route && (
          <svg
            width="60"
            height="55"
            viewBox="-40 -65 80 73"
            ref={rider}
            aria-label="Simulated delivery bike"
            className={
              !paused && (preview || (travel && !reduced))
                ? "bikeMarker riding"
                : "bikeMarker"
            }
          >
            <Scooter />
          </svg>
        )}
        {!route && (
          <div role="status" className="routeLoad">
            {error ? (
              <button onClick={() => retry(attempt + 1)}>
                Route unavailable · Retry
              </button>
            ) : (
              "Finding the street route…"
            )}
          </div>
        )}

        <div className="routeClock">
          <small>
            {preview
              ? "Ride preview"
              : sample
                ? "Sample route"
                : delivered
                  ? "Complete"
                  : "Demo ETA"}
          </small>
          <strong>
            {preview
              ? previewLeft
                ? previewLeft + " sec"
                : "Finish"
              : sample
                ? "Demo"
                : eta}
          </strong>
        </div>
        <button
          disabled={!route}
          className="followBike"
          aria-label="Follow delivery bike"
          aria-pressed={follow}
          title={follow ? "Show full route" : "Follow bike"}
          onClick={() => {
            if (follow) scene.current?.fit();
            setFollow(!follow);
          }}
        >
          <Crosshair size={21} />
        </button>
        <button
          className="followBike expandMap"
          aria-label={expanded ? "Collapse map" : "Expand map"}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <Minimize2 size={19} /> : <Maximize2 size={19} />}
        </button>
      </div>
      <div className="streetInfo">
        <div>
          <strong>{street || restaurant}</strong>
          <small>
            {restaurant} → {estimated ? order.city + " centre" : "Delivery pin"}
          </small>
        </div>
        <b>{distance}</b>
      </div>
      <div className="mapActions">
        <button
          disabled={!route}
          onClick={() => {
            previewTime.current = 0;
            freeze(false);
            play(!preview);
          }}
        >
          {preview ? <RotateCcw size={16} /> : <Route size={17} />}
          {preview
            ? "Exit preview"
            : delivered
              ? "Replay ride"
              : "Preview ride"}
        </button>
        {(preview || (travel && !reduced)) && (
          <button onClick={() => freeze(!paused)}>
            {paused ? <Play size={16} /> : <Pause size={16} />}
            {paused ? "Resume" : "Pause"}
          </button>
        )}
      </div>
    </div>
  );
}
