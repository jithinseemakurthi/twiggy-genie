export const intents = [
  "protein",
  "calories",
  "carbs",
  "fat",
  "macros",
  "rating",
  "budget",
  "preparation",
] as const;
export type NutritionIntent = (typeof intents)[number];

export function questionTokens(question: string) {
  const cues = [
    /\bprotein\b/i,
    /\b(?:calories|calorie|kcal)\b/i,
    /\b(?:carbs?|carbohydrates?)\b/i,
    /\b(?:fat|fatty)\b/i,
    /\b(?:macros?|nutrition(?:al)?)\b/i,
    /\b(?:ratings?|rated|stars?|score)\b/i,
    /\b(?:budget|afford|prices?|cost|spending limit)\b/i,
    /\b(?:why|prepar\w*|method|lighter|healthier|cooking)\b/i,
  ];
  const tokens = cues.flatMap((pattern, index) =>
    pattern.test(question) ? [intents[index]] : [],
  );
  return tokens.length
    ? tokens
    : (question.toLowerCase().match(/[a-z]+/g) ?? []);
}
