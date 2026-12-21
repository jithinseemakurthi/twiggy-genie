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
const market = [
  "Kadai Paneer",
  "Mysore Masala Dosa",
  "Chettinad Chicken",
  "Rogan Josh",
  "Crab Masala",
  "Egg Biryani",
  "Grilled Chicken Bowl",
  "Millet Khichdi",
  "Mutton Biryani",
  "Paneer Biryani",
  "Peanut Chikki",
  "Sprouts Chaat",
  "Masala Dosa",
  "Paneer Butter Masala",
  "Butter Chicken",
  "Hyderabadi Chicken Biryani",
];
const classic = [
  "",
  "",
  "Veg Dum Biryani",
  "Pani Puri",
  "Veg Hakka Noodles",
  "Quinoa Salad",
  "Prawn Curry",
  "Gulab Jamun",
  "Idli Sambar",
  "Medu Vada",
  "Veg Thali",
  "",
  "Pav Bhaji",
  "Veg Manchurian",
  "Paneer Tikka Salad",
  "Fish Fry",
  "Rasmalai",
];
export function photoKey(name: string) {
  const base = name.split(" (")[0].trim().toLowerCase();
  const key = market.findIndex((n) => n.toLowerCase() === base);
  if (key >= 0) return { file: "market.webp", tile: key };
  const tile = tiles.indexOf(base);
  if (tile >= 0) return { file: "menu.webp", tile };
  const i = classic.findIndex((n) => n && n.toLowerCase() === base);
  return i < 0
    ? null
    : { file: i < 9 ? "sheet.webp" : "second.webp", tile: i % 9 };
}
export function DishArt({ name }: { name: string }) {
  return (
    <div className="dishArt" title="Illustrative food photo">
      <CatalogPhoto name={name} />
    </div>
  );
}
export function CatalogPhoto({ name }: { name: string }) {
  const key = photoKey(name);
  if (!key) return null;
  const { tile, file } = key;
  if (file === "sheet.webp" || file === "second.webp")
    return <FoodPhoto index={tile} variant={Number(file === "second.webp")} />;
  const pos = (v: number) => 0.48 + v * 33.01 + "%";
  return (
    <span className="foodPhoto" aria-hidden="true">
      <span
        style={{
          width: "max(100cqh,100cqw)",
          height: "max(100cqh,100cqw)",
          backgroundImage: "url(/food/" + file + ")",
          backgroundSize: "406% 406%",
          backgroundPosition: pos(tile % 4) + " " + pos(Math.floor(tile / 4)),
        }}
      />
    </span>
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
