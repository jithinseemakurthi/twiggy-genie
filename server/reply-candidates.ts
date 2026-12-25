export const replyStyles = ["budget", "nutrition", "reason"] as const;
export type ReplyStyle = (typeof replyStyles)[number];
export type ReplyCandidate = { style: ReplyStyle; text: string };

export function replyCandidates({
  fact,
  tip,
  price,
  budget,
  dishName,
  restaurant,
  eta,
  rating,
  spice,
  meal,
  quantity = 1,
  diet,
}: {
  fact: string;
  tip?: string;
  price: number;
  budget: number;
  dishName?: string;
  restaurant?: string;
  eta?: number;
  rating?: number;
  spice?: number;
  meal?: string;
  quantity?: number;
  diet?: string;
}): ReplyCandidate[] {
  const remaining = budget - price;
  const cost = dishName
    ? "The listed selection (" +
      (quantity > 1 ? quantity + " × " : "") +
      dishName +
      (restaurant ? " from " + restaurant : "") +
      ") is **₹" +
      price +
      "** — " +
      (remaining >= 0
        ? "₹" + remaining + " under your ₹" + budget + " limit"
        : "within your ₹" + budget + " limit") +
      "."
    : "The listed selection is ₹" + price + " within your ₹" + budget + " limit.";
  const reason = tip ?? "";
  const nutrition = reason ? fact.replace(reason, "").trim() : fact;
  const contextLine = dishName
    ? [
        diet === "nonveg" ? "non-veg pick" : undefined,
        eta != null ? eta + " min" : undefined,
        rating != null ? "★ " + rating + "/5" : undefined,
        spice != null ? "Spice " + spice + "/5" : undefined,
      ]
        .filter(Boolean)
        .join(" · ")
    : "";

  if (!dishName) {
    return [
      {
        style: "budget",
        text: [cost, nutrition, reason].filter(Boolean).join(" "),
      },
      {
        style: "nutrition",
        text: [nutrition, cost, reason].filter(Boolean).join(" "),
      },
      {
        style: "reason",
        text: [reason, nutrition, cost].filter(Boolean).join(" "),
      },
    ];
  }

  const label = (quantity > 1 ? quantity + " × " : "") + "**" + dishName + "**";
  const fromText = restaurant ? " from " + restaurant : "";
  const mealText = meal ? " for **" + meal + "**" : "";
  const detailsText = contextLine ? " (" + contextLine + ")" : "";
  const cleanedNutrition = nutrition
    .replace(
      new RegExp("^" + dishName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s+has\\s+", "i"),
      "",
    )
    .replace(/^an estimated\s+/i, "About ")
    .replace(/^estimated\s+/i, "About ");

  const budgetHeader =
    "Great pick" +
    mealText +
    "! " +
    label +
    fromText +
    " is **₹" +
    price +
    "**" +
    detailsText +
    ".";
  const nutritionHeader =
    "Here’s a delicious pick" +
    mealText +
    ": " +
    label +
    fromText +
    " — **₹" +
    price +
    "**" +
    detailsText +
    ".";
  const reasonHeader =
    "You might really enjoy " +
    label +
    fromText +
    mealText +
    " — **₹" +
    price +
    "**" +
    detailsText +
    ".";

  const budgetBullet =
    "- **Budget check:** ₹" +
    price +
    (remaining >= 0
      ? ", leaving you **₹" + remaining + "** to spare from your ₹" + budget + " limit."
      : " (limit ₹" + budget + ").");
  const nutritionBullet = cleanedNutrition
    ? "- **Nutrition:** " + cleanedNutrition
    : "";
  const reasonBullet = reason ? "- **Good to know:** " + reason : "";
  const prompt =
    "Want to add it, compare the other picks, or tweak spice or budget?";

  return [
    {
      style: "budget",
      text: [budgetHeader, budgetBullet, nutritionBullet, reasonBullet, prompt]
        .filter(Boolean)
        .join("\n"),
    },
    {
      style: "nutrition",
      text: [
        nutritionHeader,
        nutritionBullet,
        budgetBullet,
        reasonBullet,
        prompt,
      ]
        .filter(Boolean)
        .join("\n"),
    },
    {
      style: "reason",
      text: [reasonHeader, reasonBullet, nutritionBullet, budgetBullet, prompt]
        .filter(Boolean)
        .join("\n"),
    },
  ];
}

// Rotate the candidates to keep a letter from always representing one style.
export function presentCandidates(question: string, options: ReplyCandidate[]) {
  let hash = 0;
  for (const character of question)
    hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  const index = hash % options.length;
  return [...options.slice(index), ...options.slice(0, index)];
}
