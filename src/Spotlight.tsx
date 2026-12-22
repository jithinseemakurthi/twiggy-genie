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
        </div>
        {[-1, 0, 1].map((offset) => {
          const i = (index + offset + picks.length) % picks.length;
          const pick = picks[i],
            name = dish(pick);
          const side = offset !== 0;
          return (
            <button
              key={offset}
              className={side ? "peek" : "plate featureMenu"}
              data-offset={offset}
              aria-label={
                side ? "Show " + name : "View " + name + " at " + pick.name
              }
              onClick={() => (side ? step(offset) : open(current))}
            >
              <span className="dishLabel">
                <strong>{side ? pick.cuisine : name}</strong>
                {!side && (
                  <span className="dishOrigin">
                    <small>{pick.name}</small> · {pick.cuisine}
                  </span>
                )}
              </span>
              <span className="dishTurn" key={pick.id}>
                {name === "Paneer Butter Masala" ? (
                  <img fetchPriority="high" src="/food/hero.webp" alt="" />
                ) : (
                  <CatalogPhoto name={name} />
                )}
              </span>
              <span className="score">
                <Star size={14} fill="currentColor" />
                {pick.rating}
              </span>
              {!side && (
                <span className="openDish">
                  <ArrowUpRight size={22} />
                </span>
              )}
            </button>
          );
        })}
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
            <i
              aria-hidden="true"
              key={p.id}
              className={index === i ? "current" : ""}
            />
          ))}
        </span>
        <button aria-label="Next dish" onClick={() => step(1)}>
          <ArrowRight size={19} />
        </button>
      </div>
    </section>
  );
}
