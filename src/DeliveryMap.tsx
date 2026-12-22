import { pickupSeconds, deliverySeconds } from "../shared/delivery";
import React, { useEffect, useId, useRef, useState } from "react";
import {
  Crosshair,
  House,
  Pause,
  Play,
  RotateCcw,
  Store,
  Route,
} from "lucide-react";
import "./delivery.css";

const path =
  "M72 201 L147 201 Q159 201 159 189 V146 Q159 134 171 134 H257 Q269 134 269 122 V91 Q269 79 281 79 H361 Q373 79 373 91 V124 Q373 136 385 136 H438";
const avenues = [
  "M-15 201H536 M-10 134H530 M-10 79H530 M-10 253H540",
  "M72 -10V290 M159 -10V295 M269 -10V297 M373 -10V295 M438 -10V295",
  "M-12 6L96 79L159 79 M159 250L269 201L351 291 M373 201L521 244",
];
function Streets({ pattern }: { pattern: string }) {
  return (
    <>
      <defs>
        <pattern
          id={pattern}
          patternUnits="userSpaceOnUse"
          width="86"
          height="56"
        >
          <rect width="86" height="56" fill="#f7f6f2" />
          <g fill="#e5e3de">
            <rect x="2" y="2" width="34" height="23" rx="4" />
            <rect x="2" y="29" width="34" height="25" rx="4" />
            <rect x="40" y="2" width="44" height="52" rx="4" />
          </g>
          <path d="M48 10H76V45H48Z" fill="#eceae6" />
        </pattern>
      </defs>
      <rect width="520" height="283" fill={`url(#${pattern})`} />
      <path
        d="M180 -16Q246 40 214 112T247 201T226 305"
        fill="none"
        stroke="#f8fcff"
        strokeWidth="35"
      />
      <path
        d="M180 -16Q246 40 214 112T247 201T226 305"
        fill="none"
        stroke="#b9dfec"
        strokeWidth="26"
      />
      <g fill="#cfe3bf">
        <rect x="278" y="143" width="87" height="49" rx="9" />
        <rect x="82" y="87" width="69" height="39" rx="8" />
        <rect x="383" y="8" width="47" height="60" rx="6" />
      </g>
      <path
        d="M320 143L303 192M278 170H365M83 111L150 96"
        stroke="#eef6de"
        strokeWidth="4"
      />
      {[
        [292, 156],
        [302, 159],
        [344, 183],
        [334, 182],
        [132, 112],
        [121, 116],
        [99, 96],
        [398, 36],
        [410, 28],
        [399, 20],
      ].map(([x, y]) => (
        <g key={x}>
          <circle cx={x + 1} cy={y + 2} r="6" fill="#84ad78" />
          <circle cx={x} cy={y} r="5" fill="#abd29a" />
        </g>
      ))}
      {avenues.map((d, i) => (
        <path
          key={i}
          d={d}
          stroke="white"
          strokeWidth={i === 2 ? 7 : 12}
          fill="none"
        />
      ))}
      <g
        fontFamily="DM Sans Variable,sans-serif"
        fontSize="10"
        fontWeight="650"
        fill="#78776e"
        textAnchor="middle"
      >
        <text x="329" y="205">
          Park Road
        </text>
        <text x="113" y="257">
          South Street
        </text>
        <text transform="translate(442,51) rotate(-90)">Lake Rd</text>
      </g>
    </>
  );
}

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

export function DeliveryMap({
  order,
}: {
  order: {
    status: string;
    createdAt?: string;
    elapsedSeconds?: number;
    city: string;
    items: { restaurant: string }[];
  };
}) {
  const pattern = useId().replace(/[^a-z0-9]/gi, "");
  const road = useRef<SVGPathElement>(null),
    rider = useRef<SVGGElement>(null),
    scene = useRef<SVGGElement>(null),
    trail = useRef<SVGPathElement>(null);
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
    const route = road.current!,
      bike = rider.current!,
      canvas = scene.current!,
      line = trail.current!;
    const length = route.getTotalLength();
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
      const pt = route.getPointAtLength(length * t);
      const x = pt.x,
        y = pt.y;
      bike.setAttribute("transform", `translate(${x} ${y})`);
      line.style.strokeDashoffset = String(1 - t);
      const scale = follow ? 1.65 : 1;
      canvas.setAttribute(
        "transform",
        follow
          ? `translate(${Math.min(0, Math.max(520 * (1 - scale), 260 - x * scale))} ${Math.min(0, Math.max(283 * (1 - scale), 160 - y * scale))}) scale(${scale})`
          : "",
      );
      if (moving && (preview || (travel && t < 0.98)))
        frame = requestAnimationFrame(paint);
    }
    paint(last);
    return () => cancelAnimationFrame(frame);
  }, [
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
    <div className="deliveryMap">
      <div className="streetFrame">
        <svg
          className="streetCanvas"
          viewBox="0 0 520 283"
          role="img"
          aria-label={`Illustrative route from ${order.items[0]?.restaurant ?? "sample pickup"} to your drop-off in ${order.city}. ${preview ? "Route preview" : order.status.replaceAll("_", " ")}`}
        >
          <g ref={scene}>
            <Streets pattern={pattern} />
            <path
              d={path}
              fill="none"
              stroke="#22231c"
              strokeWidth="10"
              strokeLinecap="round"
            />
            <path
              ref={road}
              d={path}
              fill="none"
              stroke="#edfc59"
              strokeWidth="5"
              strokeDasharray="6 6"
              strokeLinecap="round"
            />
            <path
              ref={trail}
              d={path}
              fill="none"
              stroke="#dfff2f"
              pathLength="1"
              strokeWidth="6"
              strokeDasharray="1"
              strokeDashoffset="1"
            />
            <g transform="translate(72 201)">
              <circle r="10" fill="#1a1919" stroke="white" strokeWidth="3" />
              <g transform="translate(-5 28)">
                <rect
                  x="-43"
                  y="-13"
                  width="86"
                  height="26"
                  rx="13"
                  fill="#222"
                />
                <Store x="-35" y="-8" size={15} color="#e3fc35" />
                <text x="-14" y="5" fontSize="14" fontWeight="700" fill="white">
                  Pickup
                </text>
              </g>
            </g>
            <g transform="translate(438 136)">
              <circle r="11" fill="#ff6739" stroke="white" strokeWidth="4" />
              <g transform="translate(0 30)">
                <rect
                  x="-47"
                  y="-13"
                  width="94"
                  height="26"
                  rx="13"
                  fill="#222"
                />
                <House x="-39" y="-8" size={15} color="#e3fc35" />
                <text x="-18" y="5" fontSize="14" fontWeight="700" fill="white">
                  Drop-off
                </text>
              </g>
            </g>
            <g
              ref={rider}
              className={
                !paused && (preview || (travel && !reduced))
                  ? "bikeMarker riding"
                  : "bikeMarker"
              }
            >
              <Scooter />
            </g>
          </g>
        </svg>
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
          className="followBike"
          aria-label="Follow delivery bike"
          aria-pressed={follow}
          title={follow ? "Show full route" : "Follow bike"}
          onClick={() => setFollow(!follow)}
        >
          <Crosshair size={21} />
        </button>
      </div>
      <div className="mapActions">
        <button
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
