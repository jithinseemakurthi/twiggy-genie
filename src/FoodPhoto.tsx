import React from "react";
export function FoodPhoto({
  index,
  variant = 0,
}: {
  index: number;
  variant?: number;
}) {
  const tile = index === 0 && variant % 3 === 2 ? 8 : Math.max(0, index);
  const file = variant % 2 && (tile !== 8 || index === 8) ? "second" : "sheet";
  return (
    <span aria-hidden="true" className="foodPhoto">
      <span
        style={{
          backgroundImage: "url(/food/" + file + ".webp)",
          backgroundPosition:
            [0.55, 50, 99.45][tile % 3] +
            "% " +
            [0.75, 50, 99.25][Math.floor(tile / 3)] +
            "%",
        }}
      />
    </span>
  );
}
