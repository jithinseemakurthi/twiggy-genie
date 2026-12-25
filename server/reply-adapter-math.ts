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
  /\b(?:budget|afford|spend\w*|price|cost|cap|limit|money|worth|rupees|rs\.?|daam|rate|kitna|kitne|sasta|mehnga)\b/i,
  /\b(?:under|below|within|over|fit\w*|room|left|remaining|mein)\b/i,
  /\b(?:protein|calories|kcal|fat|carbs|macros|nutrition(?:al)?|breakdown)\b/i,
  /\b(?:gram\w*|per serving|per portion|how (?:much|many)|numbers|count)\b/i,
  /\b(?:why|reason|prepare\w*|preparation|trade[- ]?off|method|cooked|cooking|steamed|fried)\b/i,
  /\b(?:healthier|lighter|better|instead|what makes|halka|halki|healthy)\b/i,
  /^\s*(?:why|what makes|how does|how is)\b/i,
  /^\s*which\b/i,
  /\b(?:protein|gym|muscle)\b/i,
  /\b(?:calories|calorie|kcal|heavy|light)\b/i,
  /\b(?:carbs?|carbohydrates?|sugar|starch\w*)\b/i,
  /\b(?:fat|fatty|oily|greasy|ghee|butter|oil)\b/i,
  /\b(?:ratings?|rated|stars?|score|popular)\b/i,
  /\b(?:spic\w*|mild(?:er)?|teekha|tikha|teekhi|hot|chilli|chili|mirchi|heat)\b/i,
  /\b(?:eta|fast\w*|quick\w*|time|minutes?|mins?|delivery|arrive|reach|jaldi|der)\b/i,
  /\b(?:allerg\w*|peanuts?|moongfali|nuts?|dairy|milk|doodh|gluten|egg|soy|shellfish|jain|contain|safe)\b/i,
  /\b(?:compar\w*|difference|vs\.?|versus|between|picks|options|all three|all 3)\b/i,
  /\b(?:hai|hain|kya|mein|kitna|kitni|kitne|wala|batao|dikhao|chahiye|teekha|halka|sasta)\b/i,
] as const;

export function adapterInput(question: string, baseFeatures: number[]) {
  return [
    ...baseFeatures,
    ...questionCues.map((test) => Number(test.test(question))),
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
