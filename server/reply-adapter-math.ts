import { maskDishNameTraps } from "./follow-up-tokens.js";

export type OutputAdapter = {
  mean: number[];
  scale: number[];
  weights: number[][];
  bias: number[];
  hiddenWeights?: number[][];
  hiddenBias?: number[];
  labels?: readonly string[];
};

// The learned projection combines frozen SmolLM2-135M logits with phrasing cues.
// These features never fabricate facts or override verified menu/cart rules.
const questionCues = [
  // Budget & price
  /\b(?:budget|bduget|afford\w*|spend\w*|price|pricey|overpriced|costs?|costly|costes|coastes|cap|limit|money|wallet|pocket|bill|paisa|vasool|kharcha|salary|worth|rupees?|rupaye|rs\.?|daam|rate|sasta|mehnga|cheap\w*|expensive)\b/i,
  /\b(?:under|below|within|over|fit\w*|room|left|remaining|mein)\b/i,
  // General nutrition & macros
  /\b(?:protein|protien|prtien|prot|calories?|clories|kcal|cals|cal|fat|carbs?|keto|macros?|macors|nutrition(?:al)?|nutriton|nutr|breakdown|breakdwn)\b/i,
  /\b(?:gram\w*|per serving|per portion|how (?:much|many)|numbers|count|values?|profile|sheet|pura|poora|complete|full\s+(?:details|info|macro|health|nutr))\b/i,
  // Preparation & reasoning
  /\b(?:why|reason|prepar\w*|prepration|method|cooked|cooking|steam(?:ed|ing)?|fried(?!\s+rice)|deep[- ]?fried|deep\s+fry|grilled|baked|roasted|tandoor|tawa|pan[- ]?fried|air[- ]?fried|oven\s+baked|coconut\s+base|cream|kyun|kaise|banaya|banayi|banati|banate|banta|made|make\s+the|recipe|benefit\w*)\b/i,
  /\b(?:healthier|lighter|better|instead|what makes|halka|halki|healthy|trade[- ]?off)\b/i,
  /^\s*(?:why|what makes|how does|how is|how do (?:they|chefs)|isko kaise)\b/i,
  /^\s*which\b/i,
  // Per-intent specialist cues
  /\b(?:protein|protien|prtien|prot|gym|muscle|lean|high[- ]protein|post[- ]?workout|workout\s+recovery|body\s*building|weight\s+gain)\b/i,
  /\b(?:calories?|calori\w*|clories|kcal|cals|cal|energy|heavy|light|weight\s*loss|calorie\s+deficit|cutting|low[- ]cal\w*|before\s+sleeping)\b/i,
  /\b(?:carbs?|carbohydrates?|sugar|sugary|starch\w*|keto|diabetic|sugar\s+patient|low[- ]carb|net\s+carbs)\b/i,
  /\b(?:fat|fatty|oily|greasy|ghee|oil|rich|saturated|zero\s+oil|heart\s+friendly|dil\s+ke\s+liye)\b/i,
  /\b(?:macros?|macors|breakdown|breakdwn|full\s+details|full\s+info|complete\s+nutrition|nutrition\s+values?|pura\s+nutrition|poora\s+nutrition|nutriton|nutr\s+sheet|nutr\s+profile|macro\s+sheet|macro\s+stats|protein[,\s]+carbs|calories\s+(?:and|aur)\s+protein)\b/i,
  /\b(?:ratings?|ratng|rated|stars?|score|popular|reviews?|reviewed|feedback|happy|crowd\s+favou?rite|fan\s+favou?rite|bestseller|well[- ]liked|liked\s+by|customers?|loved|regulars|pasand|order\s+this\s+a\s+lot|best[- ]rated|top[- ]rated)\b/i,
  /\b(?:spic\w*|spciy|spcy|spicey|mild(?:er|est)?|teekha|tikha|teekhi|hot|chilli|chili|mirchi|mirch|heat|burn|fiery|peppery|chatpata|bache|bacho|kid[- ]friendly)\b/i,
  /\b(?:eta|fast\w*|quick\w*|time|minutes?|mins?|delivery|delivry|del\b|arrive|arrival|reach|rider|wait\s+time|starving|late|before\s+\d+|kab\s+tak|jaldi|der|how\s+long|how\s+soon)\b/i,
  /\b(?:allerg\w*|alreg\w*|alrgn\w*|allg|peanuts?|groundnuts?|moongfali|kaju|nuts?|dairy|milk|doodh|gluten|cashews?|mayonnaise|mayo|egg|soy|soya|shellfish|jain|contain|safe|suitable|intoleran\w*|can'?t\s+eat)\b/i,
  /\b(?:compar\w*|compair|cmp|difference|farak|vs\.?|versus|between|stack\s+up|side[- ]by[- ]side|choices|picks|options|all three|all 3|winner|pros\s+and\s+cons|which\s+one|pick\s+[123]\s+or\s+[123]|option\s+[ab12]\s+or\s+[ab12])\b/i,
  /\b(?:fewer|fewest|lower|lowest|more|most|higher|highest|less|least)\b/i,
  /\b(?:hai|hain|kya|mein|kitna|kitni|kitne|wala|batao|dikhao|chahiye|teekha|halka|sasta|kaise|kyun|pura|poora|farak|kab|banate|banati|banaya|banayi|pasand|paisa|kharcha|bache|bacho)\b/i,
  // Preparation disambiguation
  /\b(?:steam(?:ed|ing)?|grilled|baked|roasted|deep[- ]?fried|deep\s+fry|oven\s+baked|coconut\s+base|make\s+(?:it|this|the\s+gravy)|how\s+do\s+(?:they|chefs)\s+make)\b/i,
] as const;

export function adapterInput(question: string, baseFeatures: number[]) {
  const masked = maskDishNameTraps(question);
  return [
    ...baseFeatures,
    ...questionCues.map((test) => Number(test.test(masked))),
  ];
}

export function adaptedScores(features: number[], adapter: OutputAdapter) {
  const normalized = features.map(
    (value, index) => (value - adapter.mean[index]) / adapter.scale[index],
  );
  if (adapter.hiddenWeights?.length && adapter.hiddenBias?.length) {
    const hidden = adapter.hiddenWeights.map((row, i) => {
      const z = row.reduce(
        (sum, weight, j) => sum + weight * normalized[j],
        adapter.hiddenBias![i],
      );
      return z > 0 ? z : 0.01 * z;
    });
    return adapter.weights.map((weights, label) =>
      weights.reduce(
        (sum, weight, index) => sum + weight * hidden[index],
        adapter.bias[label],
      ),
    );
  }
  return adapter.weights.map((weights, label) =>
    weights.reduce(
      (sum, weight, index) => sum + weight * normalized[index],
      adapter.bias[label],
    ),
  );
}

export function softmaxProbs(scores: number[]) {
  const max = Math.max(...scores);
  const exp = scores.map((value) => Math.exp(value - max));
  const denom = exp.reduce((sum, value) => sum + value, 0) || 1;
  return exp.map((value) => value / denom);
}
