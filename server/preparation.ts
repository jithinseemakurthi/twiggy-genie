// Supervised nearest-centroid classifier for preparation styles. Fit once per
// process on curated examples only. No customer conversations enter training.
const examples = {
  curry: [
    "curry",
    "curries",
    "gravy",
    "gravy wali",
    "masala gravy",
    "tari wala",
    "kari",
    "curry style",
  ],
  roll: ["roll", "wrap", "rolls", "kathi", "wraps", "frankie"],
  bowl: ["bowl", "bowls", "grilled bowl", "grilled", "protein bowl"],
  biryani: ["biryani", "biriyani", "biryani rice", "briyani", "biriani"],
  general: [
    "different types",
    "varieties",
    "options",
    "any",
    "spicy",
    "meal",
    "dinner",
    "lunch",
    "cheap",
    "mild",
    "snack",
    "crispy",
    "chinese",
  ],
};
type Vector = Map<string, number>;
function features(text: string) {
  const result: Vector = new Map();
  for (const word of text.match(/[a-z]+/g) ?? []) {
    const padded = "^" + word + "$";
    for (let i = 0; i + 3 <= padded.length; i++)
      result.set(padded.slice(i, i + 3), 1);
  }
  return result;
}
function unit(v: Vector) {
  const length = Math.hypot(...v.values());
  v.forEach((weight, key) => v.set(key, weight / length));
  return v;
}
const centroids = Object.entries(examples).map(([style, samples]) => {
  const weights: Vector = new Map();
  for (const sample of samples)
    unit(features(sample)).forEach((x, k) =>
      weights.set(k, (weights.get(k) ?? 0) + x),
    );
  return { style, weights: unit(weights) };
});

const dishes: Record<string, Record<string, string>> = {
  chicken: {
    curry: "chicken curry",
    roll: "chicken kathi roll",
    bowl: "grilled chicken bowl",
    biryani: "chicken biryani",
  },
  paneer: { curry: "paneer curry", biryani: "paneer biryani" },
};
export function refineFood(food: string | undefined, text: string) {
  if (
    !food ||
    !Object.hasOwn(dishes, food) ||
    /\b(no|avoid|not|without|except|skip|bina) (?:any )?(?:chicken|paneer|curry|gravy|roll|bowl|biryani|wrap)\b|\bnahi\b/.test(
      text,
    )
  )
    return food;
  const vectors = text
    .split(/[^a-z]+/)
    .filter((w) => w && w !== food)
    .map((w) => unit(features(w)));
  // Ignore filler words, retain ambiguity when two preparations are requested.
  const scores = centroids
    .map(({ style, weights }) => {
      let score = 0;
      for (const vector of vectors) {
        let similarity = 0;
        vector.forEach((x, k) => (similarity += x * (weights.get(k) ?? 0)));
        score = Math.max(score, similarity);
      }
      return { style, score };
    })
    .sort((a, b) => b.score - a.score);
  const [best, next] = scores;
  return best.score >= 0.34 && best.score - next.score > 0.06
    ? (dishes[food][best.style] ?? food)
    : food;
}

export function matchesFood(name: string, query: string) {
  const base = name.split(" (")[0].toLowerCase();
  if (query === "chicken curry")
    return ["butter chicken", "chettinad chicken"].includes(base);
  if (query === "paneer curry")
    return ["paneer butter masala", "kadai paneer"].includes(base);
  return name.toLowerCase().includes(query);
}
