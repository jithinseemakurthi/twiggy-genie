export const intents = [
  "protein",
  "calories",
  "carbs",
  "fat",
  "macros",
  "rating",
  "budget",
  "preparation",
  "spice",
  "eta",
  "allergens",
  "compare",
] as const;
export type NutritionIntent = (typeof intents)[number];

export const intentCuePatterns: readonly RegExp[] = [
  /\b(?:protein|proteins|gym|muscle|macro protein)\b/i,
  /\b(?:calories|calorie|kcal|energy|heavy|filling|lightweight)\b/i,
  /\b(?:carbs?|carbohydrates?|sugar|starch)\b/i,
  /\b(?:fat|fats|fatty|oily|greasy|ghee|butter|oil|rich)\b/i,
  /\b(?:macros?|nutrition(?:al)?|nutrients?|breakdown|healthy\s+profile|health\s+info)\b/i,
  /\b(?:ratings?|rated|stars?|score|popular|reviews?)\b/i,
  /\b(?:budget|afford|prices?|cost|spending limit|cap|worth|rupees|rs\.?|daam|rate|kitna|kitne|sasta|mehnga|mehenga|expensive|cheap(?:er)?)\b/i,
  /\b(?:why|prepar\w*|method|lighter|healthier|healthy|cooking|cooked|steamed|fried|grilled|halka|halki|benefit|recommend\w*|reason)\b/i,
  /\b(?:spic\w*|mild(?:er)?|hot|chilli|chili|teekha|tikha|teekhi|mirchi|heat)\b/i,
  /\b(?:eta|fast(?:er|est)?|quick(?:er|est)?|soon|time|minutes?|mins?|delivery|deliver\w*|arrive|long|jaldi|der)\b/i,
  /\b(?:allerg\w*|peanuts?|groundnuts?|moongfali|mungfali|nuts?|dairy|milk|doodh|lactose|gluten|wheat|egg|eggs|soy|soya|shellfish|prawns?|jain|contain|contains|ingredients?|safe)\b/i,
  /\b(?:compar\w*|difference|versus|vs\.?|better|between|options|picks|all\s+three|all\s+3)\b/i,
];

export function questionTokens(question: string) {
  const cues = intentCuePatterns.flatMap((pattern, index) =>
    pattern.test(question) ? [intents[index]] : [],
  );
  const words = (question.toLowerCase().match(/[a-z]{2,}/g) ?? []).filter(
    (word) =>
      ![
        "the",
        "is",
        "are",
        "this",
        "that",
        "it",
        "in",
        "on",
        "for",
        "to",
        "of",
        "and",
        "or",
        "me",
        "my",
        "you",
        "can",
        "does",
        "do",
        "how",
        "what",
        "which",
        "tell",
        "show",
        "give",
        "please",
        "have",
        "has",
        "with",
        "about",
      ].includes(word),
  );
  return cues.length ? [...cues, ...words] : words;
}
