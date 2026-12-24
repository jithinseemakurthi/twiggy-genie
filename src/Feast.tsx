import React, { useEffect, useRef } from "react";

// Transparent Blender renders at different depths in the hero's perspective.
export function Feast() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scene = ref.current!;
    const hero = scene.parentElement!;
    const observer = new IntersectionObserver(([entry]) => {
      scene.toggleAttribute("data-paused", !entry.isIntersecting);
    });
    observer.observe(hero);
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
      observer.disconnect();
      reset();
      motion.removeEventListener("change", reset);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", reset);
    };
  }, []);
  return (
    <div className="feast" ref={ref} aria-hidden="true">
      {["pepper", "lime", "basil", "tomato", "onion", "basil", "basil"].map(
        (name, i) => (
          <span key={i}>
            <img
              src={"/food/" + name + ".webp"}
              alt=""
              width="420"
              height="420"
            />
          </span>
        ),
      )}
    </div>
  );
}
