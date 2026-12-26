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

// Strips dismissed contrastive clauses ("ignore the price, what's the rating?",
// "not asking about fat, how many carbs?", "even though it's spicy, how fast?")
// and masks ingredient words inside dish names so cues focus on the real ask.
export function stripContrastiveClause(question: string) {
  const q = question.toLowerCase();
  const stripped = q.replace(
    /\b(?:ignore|forget|skip|not asking (?:about|for)|even though(?: it'?s| its)?|regardless of)\b[^,;?.!]+[,;]\s*/g,
    "",
  );
  return stripped.trim().length >= 3 ? stripped : q;
}

export function maskDishNameTraps(question: string) {
  let q = stripContrastiveClause(question);

  const explicitAllergy =
    /\b(?:allerg\w*|alreg\w*|alrgn\w*|allg|intoleran\w*|safe|contain\w*|avoid|without|free|doodh|moongfali|kaju|soy|soya|gluten|dairy|lactose|shellfish|nut\s+free|egg\s+free|can'?t\s+eat)\b/.test(
      q,
    );
  const explicitFat =
    /\b(?:fat|fatty|oily|greasy|ghee|oil|rich|saturated|heart\s+friendly)\b/.test(
      q,
    );
  const explicitPrep =
    /\b(?:prepar\w*|method|cooked|cooking|steamed|steam|deep[- ]?fried|grilled|baked|roasted|tandoor|banaya|banayi|banati|banate|banta|recipe|kaise|how\s+do\s+(?:they|chefs)\s+make)\b/.test(
      q,
    );
  q = q.replace(/\bcoconut\s+milk\b/g, "coconut base");
  if (!explicitPrep) q = q.replace(/\bfried\s+rice\b/g, "rice dish");
  if (!explicitAllergy) {
    q = q
      .replace(/\bpeanut\s+chikki\b/g, "chikki sweet")
      .replace(/\begg\s+(?:fried\s+)?(?:rice|biryani)\b/g, "rice dish")
      .replace(/\bprawn\s+curry\b/g, "curry dish")
      .replace(/\bcrab\s+masala\b/g, "masala dish");
  }
  if (!explicitFat) {
    q = q.replace(/\bbutter\s+(?:chicken|naan\s+or|masala)\b/g, "curry dish");
  }
  return q;
}

export const intentCuePatterns: readonly RegExp[] = [
  // protein
  /\b(?:protein|proteins|protien|prtien|proten|prot|gym|muscle|macro\s+protein|high[- ]protein|lean|post[- ]?workout|workout\s+recovery|body\s*building|weight\s+gain)\b/i,
  // calories
  /\b(?:calories?|calori\w*|clories|calores|kcal|cals|cal|energy|heavy|filling|lightweight|weight\s*loss|calorie\s+deficit|cutting|low[- ]cal\w*|before\s+sleeping)\b/i,
  // carbs
  /\b(?:carbs?|carbohydrates?|sugar|sugary|starch\w*|glycemic|sweetness|keto|diabetic|sugar\s+patient|low[- ]carb|net\s+carbs)\b/i,
  // fat
  /\b(?:fat|fats|fatty|oily|greasy|ghee|butter|oil|deep[- ]oil|saturated|zero\s+oil|heart\s+friendly|dil\s+ke\s+liye)\b/i,
  // macros
  /\b(?:macros?|macors|nutrition(?:al)?|nutriton|nutr|nutrients?|breakdown|breakdwn|full\s+details|full\s+info|complete\s+nutrition|nutrition\s+values?|pura\s+nutrition|poora\s+nutrition|overall\s+nutrition|sab\s+batao|calorie[s]?\s+(?:and|aur)\s+protein|protein[,\s]+carbs|macro\s+sheet|macro\s+stats)\b/i,
  // rating
  /\b(?:ratings?|ratng|rated|stars?|score|popular|reviews?|reviewed|feedback|crowd\s+favou?rite|fan\s+favou?rite|bestseller|well[- ]liked|liked\s+by|customers?|loved|regulars|pasand|order\s+this\s+a\s+lot|happy|best[- ]rated|top[- ]rated)\b/i,
  // budget
  /\b(?:budget|bduget|afford\w*|prices?|pricey|overpriced|costs?|costly|costes|coastes|spending\s+limit|limit|cap|worth|money|wallet|pocket|bill|paisa|vasool|kharcha|salary|rupees?|rupaye|rs\.?|daam|rate|sasta|mehnga|mehenga|expensive|cheap(?:er|est)?|below\s+\d+|under\s+\d+|within\s+(?:my\s+)?₹?\d+|₹\s*\d+)\b/i,
  // preparation
  /\b(?:why|prepar\w*|prepration|method|lighter|healthier|healthy|cooking|cooked|steam(?:ed|ing)?|deep[- ]?fried|deep\s+fry|fried(?!\s+rice)|grilled|baked|roasted|tandoor|tawa|pan[- ]?fried|air[- ]?fried|oven\s+baked|coconut\s+base|uses?\s+cream|cream\s+use|halka|halki|benefit\w*|recommend\w*|reason|kyun|kaise|banaya|banayi|banati|banate|banta|recipe|how\s+(?:is|do\s+(?:they|chefs))\s+(?:this|it|the\s+\w+)\s+(?:made|make)|make\s+(?:it|this|the\s+gravy))\b/i,
  // spice
  /\b(?:spic\w*|spciy|spcy|spicey|mild(?:er|est)?|hot|chilli|chili|teekha|tikha|teekhi|mirchi|mirch|heat|burn|fiery|peppery|chatpata|bache|bacho|kid[- ]friendly|spicy\s+level|spice\s+level|spice\s+tolerance)\b/i,
  // eta
  /\b(?:eta|fast(?:er|est)?|quick(?:er|est)?|soon|starving|late|rider|wait\s+time|time|minutes?|mins?|delivery|delivry|deliver\w*|del\b|arrive|arrival|reach|how\s+long|before\s+\d+|kab\s+tak|kitni\s+der|kitna\s+time|jaldi|der)\b/i,
  // allergens
  /\b(?:allerg\w*|alreg\w*|alrgn\w*|allg|peanuts?|groundnuts?|moongfali|mungfali|kaju|nuts?|dairy|milk|doodh|lactose|gluten|gluten[- ]?free|wheat|can'?t\s+eat|egg|eggs|mayonnaise|mayo|soy|soya|shellfish|prawns?|cashews?|almonds?|walnuts?|jain|contain|contains|ingredients?|safe|suitable|intoleran\w*|avoid\s+(?:soy|dairy|nuts|peanuts|gluten|egg))\b/i,
  // compare
  /\b(?:compar\w*|compair|cmp|difference|farak|versus|vs\.?|between|stack\s+up|side[- ]by[- ]side|both|choices|options|picks|all\s+three|all\s+3|winner|pros\s+and\s+cons|which\s+(?:one\s+)?is\s+better|pick\s+[123]\s+or\s+[123]|option\s+[ab12]\s+or\s+[ab12])\b/i,
];

export function questionTokens(question: string) {
  const masked = maskDishNameTraps(question);
  const cues = intentCuePatterns.flatMap((pattern, index) =>
    pattern.test(masked) ? [intents[index]] : [],
  );
  if (!cues.length && /\b(?:kitna|kitne|kitni)\b/i.test(masked)) {
    cues.push("budget");
  }
  const words = (masked.match(/[a-z]{2,}/g) ?? []).filter(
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
