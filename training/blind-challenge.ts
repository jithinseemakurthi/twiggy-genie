import { readFile, writeFile } from "node:fs/promises";
import { intentReplyScores } from "../server/cloud-reply-model.js";
import { intents, questionTokens, type NutritionIntent } from "../server/follow-up-tokens.js";
import { followUpWeights } from "../server/follow-up-weights.js";
import { genieIntentAdapter } from "../server/genie-reply-adapter.js";
import { adaptedScores, adapterInput, softmaxProbs } from "../server/reply-adapter-math.js";

// Strictly blind, hard, implicit, slang & typo-heavy real-world evaluation set
// (10 prompts per intent = 120 blind prompts). NEVER used in training Rounds 1-3.
export const blindChallenge: Record<NutritionIntent, string[]> = {
  protein: [
    "good after hitting the gym?",
    "how mch prtien",
    "muscle building ke liye best hai?",
    "protein kitna h bro",
    "enough protein for post workout",
    "which dish keeps me full with protein",
    "high protien dinner option",
    "how much protein in veg thali",
    "does fish fry give good lean protein",
    "protein grams in paneer biryani",
  ],
  calories: [
    "is it too heavy before sleeping?",
    "kitna kcal bro",
    "clories in dabelii",
    "good for weight loss?",
    "light on calories or super heavy?",
    "low cal pick batao",
    "how many cals does this carry",
    "is mutton biryani a calorie bomb",
    "lightest energy dish here",
    "heavy h kya raat ke liye",
  ],
  carbs: [
    "will this spike my sugar?",
    "can I eat this on keto?",
    "bro carbs?",
    "too starchy for night?",
    "meetha kitna hai sugar mein",
    "lowest carb pick",
    "carb count in lemon rice",
    "lots of sugar in gulab jamun?",
    "low carb north indian",
    "how much starch in masala dosa",
  ],
  fat: [
    "how greasy will my fingers get?",
    "fats in chle bhture",
    "too much oil floating on top?",
    "ghee kitna dala hai",
    "is it loaded with butter",
    "low fat dinner pick",
    "oily hai kya bahut",
    "fat content of pav bhaji",
    "saturated fat jyada hai kya",
    "is sprouts chaat zero oil",
  ],
  macros: [
    "full details pls",
    "nutriton breakdwn pls",
    "sab nutritional numbers batao",
    "give me calories protein carbs fat",
    "complete macro sheet for dosa",
    "full health breakdown of thali",
    "pura nutrition profile dikhao",
    "show all macro numbers",
    "protein carbs and fat estimate",
    "macros batao chicken kathi roll ke",
  ],
  rating: [
    "do folks order this a lot?",
    "stars bata",
    "is it a fan favorite",
    "kitni rating mili hai",
    "good reviews on this restaurant?",
    "best reviewed pick here",
    "highest star score among these",
    "log isko pasand karte hain kya",
    "popular choice hai?",
    "ratng of mysore masala dosa",
  ],
  budget: [
    "is it worth paying 400?",
    "2 costly?",
    "kitna bill aayega",
    "within my spending cap?",
    "paisa kitna lagega",
    "cheapest option under 200",
    "will this hurt my wallet",
    "pricey lag raha hai",
    "affordable dinner pick",
    "how much for two servings total",
  ],
  preparation: [
    "how do they make the gravy?",
    "fried h kya",
    "is it cooked in lots of oil or steamed",
    "tawa pe banate hain ya deep fry",
    "tandoor roasted hai kya",
    "why is this healthier than regular",
    "preparation style batao",
    "how is millet khichdi made",
    "is paneer tikka grilled or fried",
    "explain why idli is lighter",
  ],
  spice: [
    "will my stomach burn?",
    "mild hai?",
    "how spcy is chetinad",
    "teekha kam milega kya",
    "safe for low spice tolerance",
    "too much chilli powder?",
    "mirchi kitni tez hai",
    "is dal makhani gentle on spice",
    "heat level of schezwan fried rice",
    "spice check on rogan josh",
  ],
  eta: [
    "oi how fast?",
    "delivry tm for paner",
    "I'm starving, how soon?",
    "kitne minute mein ghar pahunchega",
    "jaldi aa sakta hai kya",
    "quickest kitchen right now",
    "how long till it arrives",
    "can it reach within 25 mins",
    "estimated delivery wait",
    "kab tak aa jayega order",
  ],
  allergens: [
    "my friend can't eat wheat",
    "milk allergy safe?",
    "alrgns in rasmlai",
    "is it peanut free",
    "doodh ya dairy hai kya isme",
    "safe for someone avoiding soy",
    "does it have eggs inside",
    "nut free dessert batao",
    "shellfish warning for crab masala",
    "gluten check on veg hakka noodles",
  ],
  compare: [
    "should I pick 1 or 2?",
    "dono compare",
    "compair both dshes",
    "which one wins overall",
    "compare option A and option B",
    "in dono mein konsa accha hai",
    "side by side difference please",
    "how do all three compare",
    "better choice between these two",
    "paneer vs chicken ka comparison",
  ],
};

async function main() {
  const argmax = (v: number[]) => v.indexOf(Math.max(...v));
  const modelCode = await readFile("server/cloud-reply-model.ts");
  const byTextPath = "data/cloud-replies/intent-features-by-text.json";
  let byText: Record<string, { input: number[]; baseline: number[] }> = {};
  try {
    byText = JSON.parse(await readFile(byTextPath, "utf8"));
  } catch {}

  const samples = intents.flatMap((intent, target) =>
    blindChallenge[intent].map((q) => ({ intent, target, q })),
  );
  let adapterOk = 0;
  let lexOk = 0;
  const adapterMisses: string[] = [];
  const lexMisses: string[] = [];
  const vocab = new Set(
    Object.values(followUpWeights).flatMap((r) => Object.keys(r.words)),
  );

  let scoredNew = 0;
  for (const s of samples) {
    const key = modelCode.length + ":" + s.q;
    let entry = byText[key];
    if (!entry) {
      const scored = await intentReplyScores(s.q);
      if (!scored) throw Error("Failed scoring: " + s.q);
      entry = { input: scored.features, baseline: scored.base };
      byText[key] = entry;
      scoredNew++;
      if (scoredNew % 20 === 0) console.log("Scored blind prompts:", scoredNew);
    }
    const probs = softmaxProbs(
      adaptedScores(adapterInput(s.q, entry.input), genieIntentAdapter),
    );
    const pred = argmax(probs);
    if (pred === s.target) adapterOk++;
    else
      adapterMisses.push(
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
    else lexMisses.push(`  [${s.intent} -> ${intents[lPred]}] "${s.q}"`);
  }

  await writeFile(byTextPath, JSON.stringify(byText));
  console.log("\n=== BLIND 120-PROMPT CHALLENGE RESULTS ===");
  console.log(
    `SmolLM2-135M Adapter: ${adapterOk}/${samples.length} (${((adapterOk / samples.length) * 100).toFixed(1)}%)`,
  );
  console.log(
    `Lexical Fallback:     ${lexOk}/${samples.length} (${((lexOk / samples.length) * 100).toFixed(1)}%)`,
  );
  console.log("\nAdapter misses (" + adapterMisses.length + "):");
  for (const m of adapterMisses) console.log(m);
  console.log("\nLexical misses (" + lexMisses.length + "):");
  for (const m of lexMisses) console.log(m);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
