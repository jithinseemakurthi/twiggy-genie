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
  if (!current) return null;
  function step(n: number) {
    change((index + n + picks.length) % picks.length);
  }
  const name = dish(current);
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
      <div className="orbit">
        <svg className="rays" viewBox="0 0 100 100" aria-hidden="true">
          <path
            d="M4 30l-6 -2m11 -4l-6 -8m12 2l-1 -8M91 75q9 3 9 -4t-6 0q-1 8 9 9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <path
            d="M86 1Q87 9 94 10Q87 11 86 19Q85 11 78 10Q85 9 86 1M98 13Q99 18 103 19Q99 20 98 25Q97 20 93 19Q97 18 98 13"
            fill="currentColor"
          />
        </svg>
        <button
          className="plate"
          aria-label={"View " + name + " at " + current.name}
          onClick={() => open(current)}
        >
          <span className="dishTurn" key={current.id}>
            {name === "Paneer Butter Masala" ? (
              <img fetchPriority="high" src="/food/hero.webp" alt="" />
            ) : (
              <CatalogPhoto name={name} />
            )}
          </span>
        </button>
        <span className="score">
          <Star size={15} fill="currentColor" />
          {current.rating}
        </span>
      </div>
      <div className="dial">
        <button aria-label="Previous dish" onClick={() => step(-1)}>
          <ArrowLeft size={19} />
        </button>
        <button
          className="featureMenu"
          onClick={() => open(current)}
          aria-live="polite"
        >
          <span>
            <strong>{name}</strong>
            <small>{current.name}</small>
          </span>
          <ArrowUpRight size={18} />
        </button>
        <button aria-label="Next dish" onClick={() => step(1)}>
          <ArrowRight size={19} />
        </button>
      </div>
    </section>
  );
}
