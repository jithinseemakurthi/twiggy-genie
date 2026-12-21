import React from "react";
const tiles = [
  "chilli paneer",
  "egg fried rice",
  "kung pao chicken",
  "schezwan fried rice",
  "aloo paratha",
  "chole bhature",
  "dal makhani",
  "jeera rice",
  "lemon rice",
  "rava upma",
  "bhel puri",
  "chicken kathi roll",
  "dabeli",
  "vada pav",
  "chocolate brownie",
  "fruit custard",
];
const classic = [
  /dosa/i,
  /paneer butter|kadai paneer/i,
  /veg dum biryani/i,
  /pani puri/i,
  /noodles/i,
  /quinoa salad/i,
  /prawn curry/i,
  /gulab jamun/i,
  /idli/i,
  /medu vada/i,
  /thali/i,
  /chicken biryani/i,
  /pav bhaji/i,
  /manchurian/i,
  /paneer tikka salad/i,
  /fish fry/i,
  /rasmalai/i,
  /butter chicken|chettinad chicken/i,
];
export function DishArt({ name }: { name: string }) {
  const tile = tiles.findIndex((t) => name.toLowerCase().startsWith(t));
  const i = classic.findIndex((re) => re.test(name));
  if (tile < 0 && i < 0) return null;
  const pos = (v: number) => 0.48 + v * 33.01 + "%";
  return (
    <div className="dishArt" title="Illustrative food photo">
      {tile >= 0 ? (
        <span className="foodPhoto" aria-hidden="true">
          <span
            style={{
              width: "max(100cqh,100cqw)",
              height: "max(100cqh,100cqw)",
              backgroundImage: "url(/food/menu.webp)",
              backgroundSize: "406% 406%",
              backgroundPosition:
                pos(tile % 4) + " " + pos(Math.floor(tile / 4)),
            }}
          />
        </span>
      ) : (
        <FoodPhoto index={i % 9} variant={Math.floor(i / 9)} />
      )}
    </div>
  );
}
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
