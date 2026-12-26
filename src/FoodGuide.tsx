import React, { useState, useRef } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Star, X } from "lucide-react";
import { portion } from "../shared/nutrition";
import { CatalogPhoto } from "./FoodPhoto";
import { GenieMark } from "./GenieMark";

export function FoodGuide({
  name,
  rating,
  place,
}: {
  name: string;
  rating: number;
  place?: string;
}) {
  const food = portion(name);
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(1);
  React.useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  if (!food) return null;
  const macros = [
    ["Protein", food.protein, 4],
    ["Carbs", food.carbs, 4],
    ["Fat", food.fat, 9],
  ] as const;
  return (
    <>
      <button
        type="button"
        className="foodGuide"
        aria-label={"Nutrition for " + name}
        aria-haspopup="dialog"
        onClick={() => {
          setCount(1);
          setOpen(true);
        }}
      >
        <GenieMark size={23} />
        <span>Nutrition</span>
        <small>~{food.kcal} kcal</small>
        <ArrowUpRight size={17} />
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="foodSheet"
            aria-label={name + " nutrition"}
            onClose={() => setOpen(false)}
            onClick={(e) => {
              if (e.target === dialog.current) dialog.current.close();
            }}
          >
            <div>
              <div className="guidePhoto">
                <CatalogPhoto name={name} />
                <button
                  aria-label="Close nutrition"
                  onClick={() => dialog.current?.close()}
                >
                  <X size={20} />
                </button>
                <div>
                  <span>
                    <Star size={14} fill="currentColor" /> {rating}/5 ·{" "}
                    {place ? "Restaurant" : "Dish"} rating
                  </span>
                  <h2>{name}</h2>
                  {place && <div>{place}</div>}
                </div>
              </div>
              <div className="guideBody">
                <div className="guideTip">
                  <GenieMark size={38} />
                  <div>
                    <strong>Genie’s take</strong>
                    <p>{food.tip}</p>
                  </div>
                </div>
                <div className="guideQuantity">
                  <strong>Estimated nutrition</strong>
                  <div>
                    {[0.5, 1, 2].map((n) => (
                      <button
                        key={n}
                        aria-pressed={n === count}
                        onClick={() => setCount(n)}
                      >
                        {n === 0.5 ? "½" : n}×
                      </button>
                    ))}
                  </div>
                </div>
                <div aria-live="polite">
                  <div className="guideEnergy">
                    <b>~{food.kcal * count} kcal</b> for{" "}
                    {count === 1 ? "" : count === 0.5 ? "½ × " : "2 × "}
                    {food.size}
                  </div>
                  <div className="guideBar" aria-hidden="true">
                    {macros.map(([label, g, factor]) => (
                      <span key={label} style={{ flexGrow: g * factor }} />
                    ))}
                  </div>
                  <div className="guideMacros">
                    {macros.map(([label, g]) => (
                      <div key={label}>
                        <i />
                        {label}
                        <strong>{g * count} g</strong>
                      </div>
                    ))}
                  </div>
                </div>
                <small>
                  Illustrative estimates for a typical serving. Actual recipes,
                  sizes and combo sides vary. The bar shows the share of
                  calories from each nutrient.
                </small>
              </div>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
export function GenieTip({
  name,
  send,
  disabled,
  compact = false,
}: {
  name: string;
  send: (s: string) => void;
  disabled: boolean;
  compact?: boolean;
}) {
  const food = portion(name);
  if (!food) return null;
  return (
    <div className={compact ? "mealTip compactTip" : "mealTip"}>
      {compact ? (
        <span className="macroBadge">
          ~{food.kcal} kcal · {food.protein} g protein
        </span>
      ) : (
        <>
          <strong>Genie’s take</strong> {food.tip}
          <div>
            ~{food.kcal} kcal · {food.protein} g protein per {food.size} (est.)
          </div>
        </>
      )}
      <div className="mealTipActions">
        <button
          type="button"
          disabled={disabled}
          onClick={() => send("Is this healthy? Show nutrition and rating")}
        >
          Full nutrition & rating <ArrowUpRight size={14} />
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => send("Find a healthier alternative")}
        >
          Find a healthier option <ArrowUpRight size={14} />
        </button>
      </div>
    </div>
  );
}
