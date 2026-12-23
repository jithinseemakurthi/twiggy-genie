import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { download } from "./import.ts";
if (!process.env.DATABASE_URL) {
  await download();
  const read = (name: string): any[] =>
    JSON.parse(readFileSync("data/" + name + ".json", "utf8"));
  const restaurants = read("restaurants")
    .map(({ id, name, cuisine, city, is_open, rating, open_hours }) => ({
      id,
      name,
      cuisine,
      city,
      is_open,
      rating,
      open_hours,
    }))
    .sort(
      (a, b) => Number(b.is_open) - Number(a.is_open) || b.rating - a.rating,
    );
  const dishes = read("dishes");
  mkdirSync("dist/catalog", { recursive: true });
  writeFileSync(
    "dist/catalog/index.json",
    JSON.stringify(
      restaurants.map((r) => {
        const menu = dishes.filter((d) => d.restaurant_id === r.id);
        return {
          ...r,
          dishes: [...new Set(menu.map((d) => d.name.split(" (")[0]))].sort(),
          min_price: menu.length ? Math.min(...menu.map((d) => d.price)) : null,
          veg_count: new Set(
            menu
              .filter((d) => d.veg_type === "veg")
              .map((d) => d.name.split(" (")[0]),
          ).size,
        };
      }),
    ),
  );
  for (const r of restaurants)
    writeFileSync(
      "dist/catalog/" + r.id + ".json",
      JSON.stringify(dishes.filter((d) => d.restaurant_id === r.id)),
    );
}
