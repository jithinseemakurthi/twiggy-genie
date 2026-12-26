import { readFile } from "node:fs/promises";
import { intentReplyScores } from "../server/cloud-reply-model.js";
import { intents, questionTokens, type NutritionIntent } from "../server/follow-up-tokens.js";
import { followUpWeights } from "../server/follow-up-weights.js";
import { genieIntentAdapter } from "../server/genie-reply-adapter.js";
import { adaptedScores, adapterInput, softmaxProbs } from "../server/reply-adapter-math.js";

// Completely fresh, untouched 60-prompt Round 5 Final Exam (5 per intent).
// Zero prompts shared with train, test, or blind-challenge sets.
const finalExam: Record<NutritionIntent, string[]> = {
  protein: [
    "is this protein rich enough after legs day?",
    "grams of protein in one plate",
    "which dish gives the highest protein punch",
    "bodybuilding ke liye konsa better hai",
    "tell me protein count for prawn masala",
  ],
  calories: [
    "roughly how many calories am I eating here?",
    "which dessert has the fewest calories",
    "is this meal calorie dense",
    "dinner ke liye kitne kcal honge",
    "calorie difference between dosa and idli",
  ],
  carbs: [
    "is the rice portion high in carbs?",
    "carb heavy meal hai kya",
    "sugar spikes possible with rasmalai?",
    "how many net carbs roughly",
    "total starch in one paratha",
  ],
  fat: [
    "is the gravy super oily",
    "how much saturated fat am I getting",
    "too buttery or light on grease?",
    "oil content zyada lagega kya",
    "fat grams in paneer curry",
  ],
  macros: [
    "give me the complete macro split",
    "share nutrition summary for this dish",
    "full calories protein carbs fat table",
    "poora macro breakdown dikhao",
    "can you list all nutritional numbers",
  ],
  rating: [
    "is this place rated above 4 stars?",
    "how are the customer reviews for it",
    "which pick has the best rating score",
    "public ko yeh dish pasand hai kya",
    "any popular dish recommendations here",
  ],
  budget: [
    "does ordering two cross my limit?",
    "total price check please",
    "is it pocket friendly under 250",
    "kitne rs kharch honge",
    "staying inside my budget cap?",
  ],
  preparation: [
    "was this steamed or pan fried?",
    "tell me how this recipe is cooked",
    "what makes it a healthier preparation",
    "is the chicken roasted in tandoor",
    "kaise cook karte hain isko",
  ],
  spice: [
    "is it kid friendly or quite spicy?",
    "mirchi level kaisa hoga",
    "rate the spice heat for me",
    "not too hot right?",
    "will this feel mildly spiced",
  ],
  eta: [
    "how quickly can the rider get here?",
    "expected arrival window",
    "kitne mins lagenge delivery mein",
    "which restaurant delivers soonest",
    "will it reach in under half an hour",
  ],
  allergens: [
    "I have celiac, is this wheat free?",
    "any chance of peanut in the sauce?",
    "lactose intolerant friendly hai kya",
    "check if shellfish or soy is inside",
    "is this safe for egg allergy",
  ],
  compare: [
    "put pick 1 and pick 3 side by side",
    "which dish beats the others overall",
    "kiska comparison better hai dono mein",
    "compare both meals on price and nutrition",
    "help me decide between these options",
  ],
};

async function main() {
  const argmax = (v: number[]) => v.indexOf(Math.max(...v));
  const vocab = new Set(
    Object.values(followUpWeights).flatMap((r) => Object.keys(r.words)),
  );
  const samples = intents.flatMap((intent, target) =>
    finalExam[intent].map((q) => ({ intent, target, q })),
  );
  let adapterOk = 0;
  let lexOk = 0;
  const aMisses: string[] = [];
  const lMisses: string[] = [];

  for (const s of samples) {
    const scored = await intentReplyScores(s.q);
    if (!scored) throw Error("Failed scoring: " + s.q);
    const probs = softmaxProbs(
      adaptedScores(adapterInput(s.q, scored.features), genieIntentAdapter),
    );
    const pred = argmax(probs);
    if (pred === s.target) adapterOk++;
    else
      aMisses.push(
        `  [${s.intent} -> ${intents[pred]} (${(probs[pred] * 100).toFixed(0)}%)] "${s.q}"`,
      );

    const tokens = questionTokens(s.q).filter((w) => vocab.has(w));
    const lScores = intents.map((intent) =>
      tokens.reduce(
        (sum, w) =>
          sum +
          Math.log(
            ((followUpWeights[intent].words[w] ?? 0) + 1) /
              (followUpWeights[intent].total + vocab.size),
          ),
        0,
      ),
    );
    const lPred = argmax(lScores);
    if (lPred === s.target) lexOk++;
    else lMisses.push(`  [${s.intent} -> ${intents[lPred]}] "${s.q}"`);
  }

  console.log("=== ROUND 5: UNTOUCHED 60-PROMPT FINAL EXAM ===");
  console.log(
    `SmolLM2-135M Adapter: ${adapterOk}/${samples.length} (${((adapterOk / samples.length) * 100).toFixed(1)}%)`,
  );
  console.log(
    `Lexical Fallback:     ${lexOk}/${samples.length} (${((lexOk / samples.length) * 100).toFixed(1)}%)`,
  );
  if (aMisses.length) {
    console.log("\nAdapter misses:");
    for (const m of aMisses) console.log(m);
  }
  if (lMisses.length) {
    console.log("\nLexical misses:");
    for (const m of lMisses) console.log(m);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
