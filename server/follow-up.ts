import { nutritionLeader, portion } from "../shared/nutrition.js";
import { followUpWeights } from "./follow-up-weights.js";
import {
  intents,
  questionTokens,
  type NutritionIntent,
} from "./follow-up-tokens.js";

const weights: Record<
  NutritionIntent,
  { words: Record<string, number>; total: number }
> = followUpWeights;
const vocabulary = new Set(
  Object.values(weights).flatMap(({ words }) => Object.keys(words)),
);
type Pick = {
  name: string;
  rating: number;
  price: number;
  restaurant_id?: string;
  replaceVersion?: number;
};

export function followUpIntent(question: string) {
  const cues = questionTokens(question).filter((word) =>
    intents.some((intent) => intent === word),
  );
  if (!cues.length) return;
  const measurements = cues.filter((cue) =>
    /^(protein|calories|carbs|fat)$/.test(cue),
  ) as NutritionIntent[];
  if (measurements.length > 1)
    return { intent: "macros" as const, measurements };
  const scores = intents.map((intent) =>
    cues.reduce((sum, word) => {
      const row = weights[intent];
      const count = Object.hasOwn(row.words, word) ? row.words[word] : 0;
      return sum + Math.log((count + 1) / (row.total + vocabulary.size));
    }, 0),
  );
  return { intent: intents[scores.indexOf(Math.max(...scores))], measurements };
}

export function answerFollowUp(
  question: string,
  request: NonNullable<ReturnType<typeof followUpIntent>>,
  selected: Pick,
  picks: Pick[],
  quantity: number,
  budget: number,
  cart?: { total: number; items: { restaurant_id?: string }[] },
) {
  const ordinal = question
    .match(/\b(first|second|third|1st|2nd|3rd)\b/i)?.[1]
    .toLowerCase();
  const ordinalIndex = ordinal
    ? ["first", "second", "third"].indexOf(ordinal)
    : -1;
  const index =
    ordinalIndex >= 0 ? ordinalIndex : ordinal ? Number(ordinal[0]) - 1 : -1;
  const target =
    index >= 0
      ? picks[index]
      : (picks.find((p) =>
          question.toLowerCase().includes(p.name.split(" (")[0].toLowerCase()),
        ) ?? selected);
  if (!target)
    return "I don’t have that many picks to compare. Ask about one of the dishes shown.";
  const estimate = portion(target.name);
  const label = target.name;
  const price = target.price * quantity;
  switch (request.intent) {
    case "budget": {
      const remaining = budget - price;
      const quote =
        label +
        " costs ₹" +
        price +
        (quantity > 1 ? " for " + quantity + " servings" : " for one serving") +
        ". ";
      if (remaining < 0)
        return (
          quote +
          "That’s ₹" +
          -remaining +
          " above your ₹" +
          budget +
          " request limit."
        );
      if (cart?.total && target.replaceVersion != null)
        return (
          quote +
          "It fits the ₹" +
          budget +
          " limit as a replacement for your current cart."
        );
      if (cart?.total && cart.items[0]?.restaurant_id !== target.restaurant_id)
        return (
          quote +
          "It is within the ₹" +
          budget +
          " limit on its own. Your cart is from a different restaurant, so this would need a separate cart."
        );
      if (cart?.total) {
        const total = cart.total + price;
        return (
          quote +
          "With your existing cart, the total would be ₹" +
          total +
          (total <= budget ? ", within" : ", above") +
          " your ₹" +
          budget +
          " limit."
        );
      }
      return (
        quote + "That leaves ₹" + remaining + " of your ₹" + budget + " limit."
      );
    }
    case "rating":
      if (
        /\bwhich\b/i.test(question) &&
        /\b(?:best|highest|top)\b/i.test(question) &&
        index < 0
      ) {
        const highest = Math.max(...picks.map((pick) => pick.rating));
        const names = picks
          .filter((pick) => pick.rating === highest)
          .map((pick) => pick.name);
        if (names.length)
          return (
            names.join(" and ") +
            (names.length > 1 ? " tie at " : " leads at ") +
            highest +
            "/5 in the demo menu."
          );
      }
      return (
        label +
        " has a dish rating of " +
        target.rating +
        "/5 in the demo menu."
      );
    case "preparation":
      return estimate
        ? label +
            ". " +
            estimate.tip +
            " The estimate is " +
            estimate.kcal +
            " kcal per " +
            estimate.size +
            "."
        : "I don’t have preparation details for " + label + ".";
    default: {
      if (index < 0 && /\b(which|most|fewest|higher|lower)\b/i.test(question)) {
        const winner = nutritionLeader(question, picks);
        if (winner) return winner.summary;
        if (request.intent === "carbs" || request.intent === "fat") {
          const field = request.intent;
          const lower = /\b(?:less|least|fewer|fewest|lower|lowest)\b/i.test(
            question,
          );
          const higher = /\b(?:more|most|higher|highest)\b/i.test(question);
          const estimates = picks.flatMap((pick) => {
            const nutrition = portion(pick.name);
            return nutrition
              ? [{ name: pick.name, value: nutrition[field] }]
              : [];
          });
          if ((lower || higher) && estimates.length > 1) {
            const best = (lower ? Math.min : Math.max)(
              ...estimates.map((pick) => pick.value),
            );
            const names = estimates
              .filter((pick) => pick.value === best)
              .map((pick) => pick.name);
            return (
              names.join(" and ") +
              (names.length > 1 ? " tie for the " : " has the ") +
              (lower ? "lowest" : "highest") +
              " estimate at " +
              best +
              " g of " +
              field +
              " per serving."
            );
          }
        }
      }
      if (!estimate)
        return "I don’t have a nutrition estimate for " + label + ".";
      const amounts = {
        protein: estimate.protein + " g protein",
        calories: estimate.kcal + " kcal",
        carbs: estimate.carbs + " g carbs",
        fat: estimate.fat + " g fat",
      };
      const fields =
        request.intent === "macros"
          ? request.measurements.length > 1
            ? request.measurements
            : ["calories", "protein", "carbs", "fat"]
          : [request.intent];
      const details = fields.flatMap((key) =>
        Object.hasOwn(amounts, key)
          ? [amounts[key as keyof typeof amounts]]
          : [],
      );
      return (
        label +
        " has an estimated " +
        details.join(", ") +
        " per " +
        estimate.size +
        "."
      );
    }
  }
}
