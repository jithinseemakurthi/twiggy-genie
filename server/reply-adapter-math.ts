export type OutputAdapter = {
  mean: number[];
  scale: number[];
  weights: number[][];
  bias: number[];
};

// The learned projection can use phrasing cues alongside the frozen model scores.
// These features do not choose an answer or override the verified menu facts.
const questionCues = [
  /\b(?:budget|afford|spend\w*|price|cost|cap|limit|money)\b/i,
  /\b(?:under|within|over|fit\w*|room)\b/i,
  /\b(?:protein|calories|kcal|fat|carbs|macros|nutrition)\b/i,
  /\b(?:gram\w*|per serving|per portion|how (?:much|many)|numbers)\b/i,
  /\b(?:why|reason|prepare\w*|preparation|trade[- ]?off|method)\b/i,
  /\b(?:healthier|lighter|better|instead|what makes)\b/i,
  /^\s*(?:why|what makes|how does)\b/i,
  /^\s*which\b/i,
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
  return adapter.weights.map((weights, label) =>
    weights.reduce(
      (sum, weight, index) => sum + weight * normalized[index],
      adapter.bias[label],
    ),
  );
}
