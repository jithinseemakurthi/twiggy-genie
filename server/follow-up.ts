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

export type FollowUpPick = {
  id?: string;
  name: string;
  restaurant?: string;
  rating: number;
  price: number;
  eta?: number;
  spice_level?: number;
  veg_type?: string;
  allergens?: string[];
  restaurant_id?: string;
  replaceVersion?: number;
};

export function followUpIntent(question: string) {
  const tokens = questionTokens(question);
  const cues = tokens.filter((word) =>
    intents.some((intent) => intent === word),
  );
  const activeTokens = cues.length
    ? cues
    : tokens.filter((word) => vocabulary.has(word));
  if (!activeTokens.length) return;
  const measurements = [
    ...new Set(
      cues.filter((cue) => /^(protein|calories|carbs|fat)$/.test(cue)),
    ),
  ] as NutritionIntent[];
  if (measurements.length > 1)
    return { intent: "macros" as const, measurements };
  const scores = intents.map((intent) =>
    activeTokens.reduce((sum, word) => {
      const row = weights[intent];
      const count = Object.hasOwn(row.words, word) ? row.words[word] : 0;
      return sum + Math.log((count + 1) / (row.total + vocabulary.size));
    }, 0),
  );
  return { intent: intents[scores.indexOf(Math.max(...scores))], measurements };
}

function isHinglishQuestion(question: string) {
  return /\b(hai|hain|kya|kitna|kitni|kitne|mein|batao|teekha|tikha|sasta|halka|der|doodh|moongfali|teeno|farak|kaise|kyun)\b/i.test(
    question,
  );
}

export function suggestedFollowUps(
  intent: NutritionIntent | "suggest" | "clarify",
  hasMultiplePicks: boolean,
  isReplace = false,
): { label: string; prompt: string }[] {
  const addAction = isReplace
    ? { label: "Replace cart", prompt: "Replace my cart with this" }
    : { label: "Add it to cart", prompt: "Add it" };
  switch (intent) {
    case "budget":
      return [
        {
          label: "Nutrition & macros",
          prompt: "Show me the full nutrition breakdown",
        },
        ...(hasMultiplePicks
          ? [{ label: "Compare options", prompt: "Compare all three options" }]
          : []),
        { label: "Something cheaper", prompt: "Something cheaper" },
        addAction,
      ];
    case "protein":
    case "calories":
    case "carbs":
    case "fat":
    case "macros":
      return [
        { label: "Why this pick?", prompt: "Why is this a lighter option?" },
        { label: "Check budget", prompt: "Would it fit within my budget?" },
        ...(hasMultiplePicks
          ? [
              {
                label: "More protein",
                prompt: "Which pick has more protein?",
              },
            ]
          : []),
        addAction,
      ];
    case "spice":
    case "eta":
    case "allergens":
      return [
        { label: "Something milder", prompt: "Something milder" },
        {
          label: "Nutrition & macros",
          prompt: "Show me the full nutrition breakdown",
        },
        ...(hasMultiplePicks
          ? [{ label: "Compare options", prompt: "Compare all three options" }]
          : []),
        addAction,
      ];
    case "compare":
      return [
        { label: "Most protein", prompt: "Which pick has more protein?" },
        { label: "Fewest calories", prompt: "Which pick has fewer calories?" },
        { label: "Check budget", prompt: "Would it fit within my budget?" },
        addAction,
      ];
    case "clarify":
      return [
        { label: "Light dinner", prompt: "Suggest a light dinner" },
        { label: "High protein", prompt: "Suggest a high protein meal" },
        { label: "Spicy veg under ₹300", prompt: "Suggest spicy veg under ₹300" },
        { label: "Quick snack", prompt: "Suggest a quick snack" },
      ];
    default:
      return [
        { label: "Order now", prompt: "Add it" },
        { label: "Check budget", prompt: "Would it fit within my budget?" },
        { label: "Something cheaper", prompt: "Something cheaper" },
        { label: "Why this pick?", prompt: "Why is this a lighter option?" },
      ];
  }
}

export function answerFollowUp(
  question: string,
  request: NonNullable<ReturnType<typeof followUpIntent>>,
  selected: FollowUpPick,
  picks: FollowUpPick[],
  quantity: number,
  budget: number,
  cart?: { total: number; items: { restaurant_id?: string }[] },
) {
  const hi = isHinglishQuestion(question);
  const ordinal = question
    .match(/\b(first|second|third|1st|2nd|3rd|pehla|dusra|doosra|teesra)\b/i)?.[1]
    .toLowerCase();
  const ordinalMap: Record<string, number> = {
    first: 0,
    "1st": 0,
    pehla: 0,
    second: 1,
    "2nd": 1,
    dusra: 1,
    doosra: 1,
    third: 2,
    "3rd": 2,
    teesra: 2,
  };
  const index = ordinal ? (ordinalMap[ordinal] ?? -1) : -1;
  const target =
    index >= 0
      ? picks[index]
      : (picks.find((p) =>
          question.toLowerCase().includes(p.name.split(" (")[0].toLowerCase()),
        ) ?? selected);
  if (!target)
    return "I don’t have that many picks right now — feel free to ask about any of the dishes shown!";
  const estimate = portion(target.name);
  const label = target.name;
  const price = target.price * quantity;

  switch (request.intent) {
    case "budget": {
      const remaining = budget - price;
      const quote =
        "**" +
        label +
        "** is **₹" +
        price +
        "**" +
        (quantity > 1 ? " for " + quantity + " servings" : " for one serving") +
        ". ";
      if (remaining < 0)
        return (
          "Heads up — " +
          quote +
          "That’s **₹" +
          -remaining +
          "** over your ₹" +
          budget +
          " limit." +
          (picks.some((p) => p.price * quantity <= budget)
            ? "\n- Good news: another pick shown fits right inside ₹" +
              budget +
              "!"
            : "")
        );
      if (cart?.total && target.replaceVersion != null)
        return (
          "Good news — " +
          quote +
          "It fits nicely within your **₹" +
          budget +
          "** limit as a replacement for your current cart."
        );
      if (cart?.total && cart.items[0]?.restaurant_id !== target.restaurant_id)
        return (
          "Good news — " +
          quote +
          "It fits within your **₹" +
          budget +
          "** limit on its own! Since your cart is from another restaurant, it would need a separate cart."
        );
      if (cart?.total) {
        const total = cart.total + price;
        return (
          quote +
          "With your current cart, the total would come to **₹" +
          total +
          "** — " +
          (total <= budget ? "comfortably within" : "slightly above") +
          " your ₹" +
          budget +
          " limit."
        );
      }
      return hi
        ? "Haan ji! " +
            quote +
            "Yeh aapke ₹" +
            budget +
            " budget mein araam se fit hai — **₹" +
            remaining +
            "** bachega. Cart mein add karein?"
        : "Good news — " +
            quote +
            "You’ll still have **₹" +
            remaining +
            "** left from your ₹" +
            budget +
            " limit. Want to add it?";
    }
    case "rating": {
      if (
        /\b(?:which|sabse)\b/i.test(question) &&
        /\b(?:best|highest|top|zyada)\b/i.test(question) &&
        index < 0
      ) {
        const highest = Math.max(...picks.map((pick) => pick.rating));
        const names = picks
          .filter((pick) => pick.rating === highest)
          .map((pick) => pick.name);
        if (names.length)
          return (
            "Easy crowd favourite here! **" +
            names.join(" and ") +
            "**" +
            (names.length > 1 ? " tie at " : " leads the pack at ") +
            "**" +
            highest +
            "/5** on the menu."
          );
      }
      const bestRated = picks.reduce((a, b) => (b.rating > a.rating ? b : a));
      return (
        (hi ? "People really love this one — **" : "People rate **") +
        label +
        (hi ? "** ki rating **" : "** at **") +
        target.rating +
        "/5** on the menu!" +
        (bestRated.name !== label && bestRated.rating > target.rating
          ? "\n- Want the highest-rated pick shown? Try **" +
            bestRated.name +
            "** (★ " +
            bestRated.rating +
            "/5)."
          : " That’s one of the best-reviewed picks here!")
      );
    }
    case "spice": {
      const spice = target.spice_level ?? 0;
      const level =
        spice === 0
          ? "zero spice (non-spicy)"
          : spice <= 2
            ? "mild"
            : spice === 3
              ? "medium spice"
              : "spicy";
      const intro =
        spice === 0
          ? "Super gentle! "
          : spice <= 2
            ? "Nice and easy! "
            : spice === 3
              ? "Right in the middle — "
              : hi
                ? "Thoda sambhal ke! "
                : "Heads up, it has a real kick! ";
      const mildest = picks.reduce((a, b) =>
        (b.spice_level ?? 5) < (a.spice_level ?? 5) ? b : a,
      );
      return (
        intro +
        "**" +
        label +
        "** has a spice level of **" +
        spice +
        "/5** (" +
        level +
        ")." +
        (mildest.name !== label && (mildest.spice_level ?? 5) < spice
          ? "\n- " +
            (hi
              ? "Mild option chahiye toh **"
              : "Looking for something gentler? Try **") +
            mildest.name +
            "** (Spice " +
            mildest.spice_level +
            "/5)."
          : "")
      );
    }
    case "eta": {
      const eta = target.eta;
      const fastest = picks.reduce((a, b) =>
        (b.eta ?? 999) < (a.eta ?? 999) ? b : a,
      );
      if (eta == null)
        return "You can see the delivery estimate right on the card for **" + label + "**.";
      return (
        (hi
          ? "**" + label + "** lagbhag **" + eta + " min** mein pahunch jayega."
          : "**" + label + "** should reach you in about **" + eta + " min**!") +
        (fastest.name !== label && fastest.eta != null && fastest.eta < eta
          ? "\n- In a hurry? **" +
            fastest.name +
            "** is quickest at **" +
            fastest.eta +
            " min**."
          : "")
      );
    }
    case "allergens": {
      const listed = target.allergens ?? [];
      const dietLabel =
        target.veg_type === "nonveg"
          ? "Non-veg"
          : target.veg_type === "veg"
            ? "Vegetarian"
            : target.veg_type ?? "Menu item";
      return (
        "Good thing you checked! Here’s what the menu lists for **" +
        label +
        "** (" +
        dietLabel +
        "): " +
        (listed.length
          ? "allergens include **" +
            listed.join(", ").replaceAll("_", " ") +
            "**."
          : "**no listed allergens**.") +
        "\n- Just a friendly heads-up: catalog labels can’t guarantee kitchen cross-contamination safety."
      );
    }
    case "compare": {
      const lines = picks.map((pick, i) => {
        const est = portion(pick.name);
        return (
          "- **Pick " +
          (i + 1) +
          " · " +
          pick.name +
          "** — ₹" +
          pick.price * quantity +
          (pick.eta != null ? " · " + pick.eta + " min" : "") +
          (pick.spice_level != null ? " · Spice " + pick.spice_level + "/5" : "") +
          " · ★ " +
          pick.rating +
          "/5" +
          (est ? " · ~" + est.kcal + " kcal, " + est.protein + " g protein" : "")
        );
      });
      const highProtein = picks
        .map((p) => ({ name: p.name, est: portion(p.name) }))
        .filter((x) => x.est)
        .sort((a, b) => b.est!.protein - a.est!.protein)[0];
      const cheapest = picks.reduce((a, b) => (b.price < a.price ? b : a));
      return [
        "Happy to compare! Here’s how your picks stack up (₹" +
          budget +
          " limit):",
        ...lines,
        highProtein
          ? "**My take:** Go with **" +
            highProtein.name +
            "** for the most protein (" +
            highProtein.est!.protein +
            " g), or **" +
            cheapest.name +
            "** to save a little (₹" +
            cheapest.price * quantity +
            "). Which sounds best?"
          : "**Best value:** **" +
            cheapest.name +
            "** at ₹" +
            cheapest.price * quantity +
            ". Which one catches your eye?",
      ].join("\n");
    }
    case "preparation":
      return estimate
        ? "Great question! Here’s the scoop on **" +
            label +
            "**: " +
            estimate.tip +
            "\n- Estimated **" +
            estimate.kcal +
            " kcal** and **" +
            estimate.protein +
            " g protein** per " +
            estimate.size +
            "."
        : "I don’t have preparation notes for **" + label + "** yet, sorry!";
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
              "**" +
              names.join(" and ") +
              "**" +
              (names.length > 1 ? " tie for the " : " has the ") +
              (lower ? "lowest" : "highest") +
              " estimate at **" +
              best +
              " g of " +
              field +
              "** per serving."
            );
          }
        }
      }
      if (!estimate)
        return "I don’t have a nutrition estimate for **" + label + "** yet — try asking about price, spice, or ETA!";
      const amounts = {
        protein: "**" + estimate.protein + " g protein**",
        calories: "**" + estimate.kcal + " kcal**",
        carbs: "**" + estimate.carbs + " g carbs**",
        fat: "**" + estimate.fat + " g fat**",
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
      const proteinLeader =
        request.intent === "protein" && picks.length > 1
          ? picks
              .map((p) => ({ name: p.name, est: portion(p.name) }))
              .filter((x) => x.est && x.name !== label)
              .sort((a, b) => b.est!.protein - a.est!.protein)[0]
          : undefined;
      const tipLine =
        proteinLeader && proteinLeader.est!.protein > estimate.protein
          ? "\n- Want even more protein? **" +
            proteinLeader.name +
            "** has **" +
            proteinLeader.est!.protein +
            " g protein**!"
          : request.intent === "macros"
            ? "\n- **Good to know:** " + estimate.tip + " · Price: **₹" + price + "**."
            : "";
      return (
        (hi
          ? "**" +
            label +
            "** mein lagbhag " +
            details.join(", ") +
            " hai (per " +
            estimate.size +
            ")."
          : request.intent === "macros"
            ? "Here’s the full estimate for **" +
              label +
              "** (per " +
              estimate.size +
              "): " +
              details.join(", ") +
              "."
            : "**" +
              label +
              "** has an estimated " +
              details.join(", ") +
              " per " +
              estimate.size +
              (request.intent === "protein" && estimate.protein >= 20
                ? " — nice and protein-packed!"
                : ".")) + tipLine
      );
    }
  }
}
