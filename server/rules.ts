import { pickupSeconds, deliverySeconds } from "../shared/delivery.ts";
import { z } from "zod";
export class RuleError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export const limits = z.strictObject({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
  allergens: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
  budget: z.number().int().positive().optional(),
  maxEta: z.number().int().positive().optional(),
  minSpice: z.number().int().min(0).max(5).optional(),
  maxSpice: z.number().int().min(0).max(5).optional(),
});
export type Limits = z.infer<typeof limits>;
const diets = ["jain", "veg", "eggetarian", "nonveg"];
export function tighten(a: Limits, b: Limits): Limits {
  const out = { ...a, ...b };
  if (a.diet && b.diet && diets.indexOf(a.diet) < diets.indexOf(b.diet))
    out.diet = a.diet;
  out.allergens = [
    ...new Set([...(a.allergens || []), ...(b.allergens || [])]),
  ];
  for (const k of ["budget", "maxEta", "maxSpice"] as const)
    if (a[k] != null && b[k] != null) out[k] = Math.min(a[k], b[k]);
  if (a.minSpice != null && b.minSpice != null)
    out.minSpice = Math.max(a.minSpice, b.minSpice);
  return out;
}
const aliases: Record<string, string[]> = {
  milk: ["dairy"],
  lactose: ["dairy"],
  peanuts: ["peanut"],
  eggs: ["egg"],
  soya: ["soy"],
  tree_nuts: ["tree_nut"],
  nuts: ["tree_nut", "peanut"],
  nut: ["tree_nut", "peanut"],
  prawn: ["shellfish"],
  shrimp: ["shellfish"],
};
function normalize(s: string) {
  return s.trim().toLowerCase().replace(/[ -]+/g, "_");
}
export function issue(d: any, p: any, l: Limits) {
  if (!d.is_open) return new RuleError("CLOSED", "This restaurant is closed.");
  if (d.city !== p.city)
    return new RuleError("CITY", "Choose a restaurant in your delivery city.");
  if (
    !["veg", "egg", "nonveg"].includes(d.veg_type) ||
    !Array.isArray(d.allergens) ||
    !(d.price > 0) ||
    !Number.isFinite(d.eta)
  )
    return new RuleError("UNKNOWN", "Missing menu information.");
  const restricted = (l.allergens || []).flatMap((v) => {
    const a = normalize(v);
    return Object.hasOwn(aliases, a) ? aliases[a] : [a];
  });
  const unknown = restricted.find(
    (a) =>
      ![
        "peanut",
        "tree_nut",
        "egg",
        "dairy",
        "soy",
        "shellfish",
        "gluten",
      ].includes(a),
  );
  if (unknown)
    return new RuleError(
      "UNVERIFIED",
      "The menu cannot verify all your allergy restrictions.",
    );
  const clash = restricted.find((a) => d.allergens.map(normalize).includes(a));
  if (clash)
    return new RuleError(
      "ALLERGEN",
      "Contains " + clash.replace("_", " ") + ". Choose a different dish.",
    );
  if (
    (l.diet === "jain" && (!d.jain_friendly || d.veg_type !== "veg")) ||
    (l.diet === "veg" && d.veg_type !== "veg") ||
    (l.diet === "eggetarian" && d.veg_type === "nonveg")
  )
    return new RuleError("DIET", "This dish conflicts with your diet.");
  if (d.eta > (l.maxEta ?? Infinity))
    return new RuleError("ETA", "Delivery would take longer than requested.");
  if (
    !Number.isInteger(d.spice_level) ||
    d.spice_level < (l.minSpice ?? 0) ||
    d.spice_level > (l.maxSpice ?? 5)
  )
    return new RuleError("SPICE", "This dish is outside your spice range.");
}
export function estimate(d: any, p: any) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((d.lat - p.lat) * rad) / 2) ** 2 +
    Math.cos(p.lat * rad) *
      Math.cos(d.lat * rad) *
      Math.sin(((d.lng - p.lng) * rad) / 2) ** 2;
  const km = 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
  return {
    ...d,
    distanceKm: Math.round(km * 10) / 10,
    eta: d.prep_minutes + Math.ceil((km * 60) / 25),
  };
}
export function stage(age: number) {
  return ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"][
    age >= deliverySeconds
      ? 4
      : age >= pickupSeconds
        ? 3
        : age >= 30
          ? 2
          : age >= 10
            ? 1
            : 0
  ];
}
