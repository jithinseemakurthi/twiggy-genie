export const replyStyles = ["budget", "nutrition", "reason"] as const;
export type ReplyStyle = (typeof replyStyles)[number];
export type ReplyCandidate = { style: ReplyStyle; text: string };

function isHinglish(text?: string) {
  return (
    !!text &&
    /\b(bhai|yaar|hai|hain|kya|kitna|kitni|kitne|mein|batao|teekha|tikha|sasta|halka|halki|chahiye|dikhao|kuch|khana|milega|bhook|meetha|raat|jaldi)\b/i.test(
      text,
    )
  );
}

function pickVariant(seed: string, options: string[]) {
  let hash = 0;
  for (const ch of seed) hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
  return options[hash % options.length];
}

function cleanFact(fact: string, dishName: string) {
  return fact
    .replace(
      new RegExp(
        "^" + dishName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s+has\\s+",
        "i",
      ),
      "",
    )
    .replace(/^an estimated\s+~?/i, "~")
    .replace(/^estimated\s+~?/i, "~")
    .replace(/\.$/, "")
    .trim();
}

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
  question,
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
  question?: string;
}): ReplyCandidate[] {
  const remaining = budget - price;
  const hi = isHinglish(question);
  const cost = dishName
    ? (quantity > 1 ? quantity + " × " : "") +
      dishName +
      (restaurant ? " from " + restaurant : "") +
      " is **₹" +
      price +
      "**" +
      (remaining >= 0
        ? " — ₹" + remaining + " under your ₹" + budget + " limit."
        : " within your ₹" + budget + " limit.")
    : "The listed selection is ₹" + price + " within your ₹" + budget + " limit.";
  const reason = (tip ?? "").replace(/\.$/, "").trim();
  const rawNutrition = reason ? fact.replace(tip ?? "", "").trim() : fact;

  if (!dishName) {
    return [
      {
        style: "budget",
        text: [cost, rawNutrition, reason].filter(Boolean).join(" "),
      },
      {
        style: "nutrition",
        text: [rawNutrition, cost, reason].filter(Boolean).join(" "),
      },
      {
        style: "reason",
        text: [reason, rawNutrition, cost].filter(Boolean).join(" "),
      },
    ];
  }

  const label = (quantity > 1 ? quantity + " × " : "") + "**" + dishName + "**";
  const fromText = restaurant ? " · " + restaurant : "";
  const mealLabel = meal ? meal : "pick";
  const seed = dishName + "|" + (meal ?? "") + "|" + (question ?? "");
  const nutritionNote = cleanFact(rawNutrition, dishName)
    .replace(/\s+per\s+\d+\s*(?:g|ml|piece|bowl|plate|serving).*$/i, "")
    .replace(/\s+and\s+/i, ", ");
  const dietTag = diet === "nonveg" ? " (non-veg)" : "";
  const savingNote =
    remaining > 0
      ? hi
        ? "₹" + remaining + " bachega"
        : "₹" + remaining + " under your ₹" + budget + " limit"
      : remaining === 0
        ? hi
          ? "exact budget fit"
          : "right on your ₹" + budget + " limit"
        : "";
  const shortTip = reason.split(".")[0]?.trim();

  const budgetLine = hi
    ? pickVariant(seed + "b", [
        "Best " + mealLabel + " value: " + label + dietTag + fromText + " — **₹" + price + "**" + (savingNote ? " (" + savingNote + ")" : "") + ".",
        "Sasta aur mast " + mealLabel + ": " + label + dietTag + fromText + " — **₹" + price + "**" + (savingNote ? " (" + savingNote + ")" : "") + ".",
      ])
    : pickVariant(seed + "b", [
        "Best value " + mealLabel + ": " + label + dietTag + fromText + " — **₹" + price + "**" + (savingNote ? " (" + savingNote + ")" : "") + ".",
        "Great " + mealLabel + " deal: " + label + dietTag + fromText + " — **₹" + price + "**" + (savingNote ? " (" + savingNote + ")" : "") + ".",
      ]);

  const nutritionLine = hi
    ? "Badhiya " +
      mealLabel +
      ": " +
      label +
      dietTag +
      fromText +
      " — **₹" +
      price +
      "**" +
      (nutritionNote ? " · " + nutritionNote : "") +
      "."
    : "Great " +
      mealLabel +
      " pick: " +
      label +
      dietTag +
      fromText +
      " — **₹" +
      price +
      "**" +
      (nutritionNote ? " · " + nutritionNote : "") +
      ".";

  const reasonLine = hi
    ? "Top " +
      mealLabel +
      ": " +
      label +
      dietTag +
      fromText +
      " — **₹" +
      price +
      "**" +
      (shortTip ? ". " + shortTip + "." : ".")
    : "Top " +
      mealLabel +
      " pick: " +
      label +
      dietTag +
      fromText +
      " — **₹" +
      price +
      "**" +
      (shortTip ? ". " + shortTip + "." : ".");

  return [
    { style: "budget", text: budgetLine },
    { style: "nutrition", text: nutritionLine },
    { style: "reason", text: reasonLine },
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
