import React, { useEffect, useRef } from "react";

import { CatalogPhoto } from "./FoodPhoto";
export function Feast({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const hero = ref.current!.closest<HTMLElement>(".landingHero")!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    function reset() {
      cancelAnimationFrame(frame);
      hero.style.removeProperty("--mx");
      hero.style.removeProperty("--my");
    }
    function move(e: PointerEvent) {
      if (motion.matches || e.pointerType === "touch") return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = hero.getBoundingClientRect();
        hero.style.setProperty(
          "--mx",
          String((e.clientX - r.left) / r.width - 0.5),
        );
        hero.style.setProperty(
          "--my",
          String((e.clientY - r.top) / r.height - 0.5),
        );
      });
    }
    hero.addEventListener("pointermove", move);
    hero.addEventListener("pointerleave", reset);
    motion.addEventListener("change", reset);
    return () => {
      reset();
      motion.removeEventListener("change", reset);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", reset);
    };
  }, []);
  return (
    <span ref={ref} className="feast" aria-hidden="true">
      <span className="dishTurn" key={name}>
        {name === "Paneer Butter Masala" ? (
          <img fetchPriority="high" src="/paneer-table.webp" alt="" />
        ) : (
          <CatalogPhoto name={name} />
        )}
      </span>
    </span>
  );
}
