import React, { useRef } from "react";
import { ArrowLeft, ArrowRight, ArrowUpRight, Star } from "lucide-react";
import { CatalogPhoto } from "./FoodPhoto";
import { Feast } from "./Feast";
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
      className="showcase"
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
      <button
        className="plate featureMenu"
        aria-label={"View " + dish(current) + " at " + current.name}
        onClick={() => open(current)}
      >
        <Feast name={dish(current)} />
        <span className="caption">
          <span className="rating">
            <Star size={14} fill="currentColor" />
            {current.rating}
          </span>
          <span className="dishText">
            <strong>{dish(current)}</strong>
            <span>
              <small>{current.name}</small> · {current.cuisine}
            </span>
          </span>
          <ArrowUpRight size={21} />
        </span>
      </button>
      <div className="switcher">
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
