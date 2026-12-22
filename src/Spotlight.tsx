import React, { useRef } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Star } from "lucide-react";
import { CatalogPhoto } from "./FoodPhoto";
import covers from "./covers.json";

type Pick = { id: string; name: string; rating: number; cuisine: string };
export function dish(r: Pick) {
  return covers[r.id as keyof typeof covers];
}
export function highlights(rows: Pick[]) {
  const ordered = [...rows].sort(
    (a, b) =>
      Number(dish(b) === "Paneer Butter Masala") -
      Number(dish(a) === "Paneer Butter Masala"),
  );
  return ordered
    .filter(
      (r, i) =>
        dish(r) && ordered.findIndex((x) => x.cuisine === r.cuisine) === i,
    )
    .slice(0, 6);
}
export function Spotlight({
  picks,
  index,
  change,
  open,
}: {
  picks: Pick[];
  index: number;
  change: (n: number) => void;
  open: (r: Pick) => void;
}) {
  const start = useRef<[number, number] | null>(null);
  const current = picks[index] ?? picks[0];
  if (!current)
    return (
      <div className="spotlight placeholder" aria-hidden="true">
        <div className="fan" />
        <div className="dial" />
      </div>
    );
  function step(n: number) {
    change((index + n + picks.length) % picks.length);
  }
  return (
    <section
      className="spotlight"
      aria-label="Featured dishes"
      aria-roledescription="carousel"
      onTouchStart={(e) => {
        const t = e.touches[0];
        start.current = [t.clientX, t.clientY];
      }}
      onTouchEnd={(e) => {
        if (!start.current) return;
        const t = e.changedTouches[0],
          dx = t.clientX - start.current[0],
          dy = t.clientY - start.current[1];
        start.current = null;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4)
          step(dx < 0 ? 1 : -1);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          step(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="fan">
        <div className="porcelain" aria-hidden="true">
          <i />
          <i />
          <i />
          <svg className="glints" viewBox="0 0 500 500">
            <path
              className="sealLines"
              d="M423 45l10-19m4 27 26-15m-19 29 18-1"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="5"
            />
            <path d="M56 95Q77 93 78 65Q82 92 101 94Q80 98 79 118Q76 97 56 95M430 390Q450 388 451 361Q454 387 474 389Q452 392 451 416Q449 392 430 390" />
            <path d="M49 64Q59 62 60 51Q62 62 71 63Q61 65 60 76Q59 65 49 64M461 355Q470 354 471 342Q473 354 482 355Q472 356 471 368Q470 356 461 355" />
            <path
              d="M73 413l-14 16m5-30-25 12m16-27-16 2"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="5"
            />
          </svg>
        </div>
        <button
          className="plate featureMenu"
          aria-label={"View " + dish(current) + " at " + current.name}
          onClick={() => open(current)}
        >
          <span className="dishLabel">
            <strong>{dish(current)}</strong>
            <span className="dishOrigin">
              <small>{current.name}</small> · {current.cuisine}
            </span>
          </span>
          <span className="dishTurn" key={current.id}>
            {dish(current) === "Paneer Butter Masala" ? (
              <img fetchPriority="high" src="/food/paneer.webp" alt="" />
            ) : (
              <CatalogPhoto name={dish(current)} />
            )}
          </span>
          <span className="score">
            <Star size={14} fill="currentColor" />
            {current.rating}
          </span>
          <span className="openDish">
            <ArrowUpRight size={22} />
          </span>
        </button>
      </div>
      <div className="tastingSeal" aria-hidden="true">
        <svg viewBox="0 0 120 120">
          <defs>
            <path
              id="stampRing"
              d="M60 60m-42 0a42 42 0 1 1 84 0a42 42 0 1 1 -84 0"
            />
          </defs>
          <text>
            <textPath href="#stampRing" textLength="262">
              GENIE’S PICKS • GENIE’S PICKS •{" "}
            </textPath>
          </text>
          <path
            className="smirk"
            d="M37 65Q57 100 84 65M36 61l-4 7M83 61l5 7M48 42v11M71 42v11"
          />
        </svg>
      </div>
      <div className="dial">
        <button aria-label="Previous dish" onClick={() => step(-1)}>
          <ArrowLeft size={19} />
        </button>
        <span aria-live="polite" aria-atomic="true">
          <span className="visuallyHidden">
            {dish(current)} · Dish {index + 1} of {picks.length}
          </span>
          {picks.map((p, i) => (
            <button
              type="button"
              key={p.id}
              className="taste"
              aria-pressed={i === index}
              aria-label={"Show " + dish(p)}
              onClick={() => change(i)}
            >
              <CatalogPhoto name={dish(p)} />
            </button>
          ))}
        </span>
        <button aria-label="Next dish" onClick={() => step(1)}>
          <ArrowRight size={19} />
        </button>
      </div>
    </section>
  );
}
