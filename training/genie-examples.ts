import type { NutritionIntent } from "../server/follow-up-tokens.js";

// Curated synthetic follow-ups in English and Hinglish. Training pairs them with
// exact catalogue prices from Twiggy and the per-serving estimates in shared/nutrition.ts.
export const trainQuestions = {
  budget: [
    "Does this fit my budget?",
    "Can I afford this pick?",
    "Will I stay under my limit?",
    "How much will this cost me?",
    "Is it within the budget I set?",
    "Tell me the price first.",
    "Would this go over my spending cap?",
    "How much of my limit would it use?",
    "Kya yeh mere budget mein aayega?",
    "Kitne rupaye ka padega yeh?",
    "Is it worth the price for my cap?",
    "Will I have budget left after ordering this?",
  ],
  nutrition: [
    "Which pick has more protein?",
    "Which pick has fewer calories?",
    "How many calories in this?",
    "What are the macros per serving?",
    "Tell me the estimated protein.",
    "How much fat and carbs?",
    "What are its nutrition values?",
    "How much protein does it have?",
    "Isme kitna protein aur calories hain?",
    "Give me the nutrition breakdown first.",
    "How heavy is this on calories and fat?",
    "What are the carbs per portion?",
  ],
  reason: [
    "Why is this a lighter option?",
    "What makes this pick healthier?",
    "Why did you recommend it?",
    "How is this better than the previous one?",
    "Why would I choose this dish?",
    "Explain why it is a healthier pick.",
    "What makes this the lighter choice?",
    "What should I know about how this is prepared?",
    "Yeh halka option kyun hai?",
    "Why does this suit a lighter meal?",
    "What's the cooking method trade-off?",
    "Why is this a smarter pick today?",
  ],
} as const;

export const heldOutQuestions = {
  budget: [
    "Would this keep me within what I can spend?",
    "What's the price compared with my cap?",
    "Is there room in my spending limit for it?",
    "Am I going to spend too much on this?",
    "Mere budget ke andar fit hoga kya?",
  ],
  nutrition: [
    "How much protein am I getting per portion?",
    "Tell me its calories and protein numbers.",
    "Which choice is lowest in calories?",
    "How many grams of carbs does this have?",
    "Kitne kcal aur grams protein milenge?",
  ],
  reason: [
    "What's the trade-off if I pick this instead?",
    "How does the preparation make this a lighter choice?",
    "What makes it a better choice for a light meal?",
    "Why is this the healthier suggestion for me?",
    "Yeh wala dish health ke liye kyun better hai?",
  ],
} as const;

// Unseen evaluation questions kept separate from training and development sets.
export const finalQuestions = {
  budget: [
    "Do I have enough in my budget for the recommendation?",
    "What would I pay, and is that under my spending cap?",
    "Will the pick fit what I want to spend?",
    "How does the cost compare to my price limit?",
    "Kya daam mere limit ke andar rahega?",
  ],
  nutrition: [
    "Could you give me the calorie and protein estimates per portion?",
    "What's the amount of fat and carbs per serving?",
    "Which one gives me the most protein in a serving?",
    "I want the numbers for calories and protein.",
    "Serving ke hisaab se protein aur calories batao.",
  ],
  reason: [
    "Why does this make sense as a lighter meal?",
    "What about the cooking method makes this healthier?",
    "Why would you pick this when I ask for a light dish?",
    "Walk me through the preparation trade-off for this choice.",
    "Iski preparation isko light kaise banati hai?",
  ],
} as const;

// Multi-intent conversational training & unseen held-out evaluation examples
// covering English and Hinglish queries across all 12 Genie follow-up intents.
export const intentExamples: Record<
  NutritionIntent,
  { train: string[]; test: string[] }
> = {
  protein: {
    train: [
      "how much protein is in this",
      "which pick has more protein",
      "protein grams per portion",
      "tell me its protein",
      "is this good for gym protein",
      "kitna protein milega isme",
      "which option builds more protein",
      "does this have enough protein",
    ],
    test: [
      "what is the protein per serving",
      "which dish gives me the most protein",
      "protein content kitna hai",
      "is this a high protein pick",
    ],
  },
  calories: {
    train: [
      "how many calories",
      "how much kcal",
      "which pick has fewer calories",
      "calories per serving",
      "is this heavy on calories",
      "kitne calories hain isme",
      "calorie count batao",
      "is this low calorie",
    ],
    test: [
      "what are the estimated calories in this",
      "which one is lowest in kcal",
      "kitna kcal hai ek plate mein",
      "how light is the calorie count",
    ],
  },
  carbs: {
    train: [
      "how many carbs",
      "tell me the carbohydrates",
      "how much carbohydrate per serving",
      "carb grams",
      "is this high in sugar or starch",
      "carbs kitne hain",
      "does it have a lot of carbs",
    ],
    test: [
      "what are the carbs in this option",
      "what is its carbohydrate count",
      "how starchy is this meal",
      "kitne gram carbs milenge",
    ],
  },
  fat: {
    train: [
      "how much fat",
      "grams of fat per serving",
      "tell me the fat content",
      "how fatty is this meal",
      "is this too oily or greasy",
      "isme ghee aur oil zyada hai kya",
      "fat content batao",
    ],
    test: [
      "how many grams of fat are in the second option",
      "what is the fat estimate",
      "is it rich in butter or oil",
      "kitna fat hai is dish mein",
    ],
  },
  macros: {
    train: [
      "show me the macros",
      "full nutrition breakdown",
      "what are the macros per serving",
      "tell me the nutritional values",
      "give me full nutrient info",
      "nutrition details batao",
      "protein carbs fat sab batao",
    ],
    test: [
      "can you give me the complete macros",
      "show its nutrition details",
      "break down the nutritional profile",
      "iska pura nutrition breakdown do",
    ],
  },
  rating: {
    train: [
      "what is its rating",
      "how is it rated",
      "show the dish score",
      "which is best rated",
      "how popular is this dish",
      "iski rating kya hai",
      "do guests rate it well",
    ],
    test: [
      "what rating does it have",
      "how many stars has the dish",
      "is it well reviewed on the menu",
      "sabse zyada rating kiski hai",
    ],
  },
  budget: {
    train: [
      "does this fit my budget",
      "can i afford this",
      "what is its price",
      "how much of my spending limit",
      "what will it cost me",
      "budget mein aayega kya",
      "iska daam kya hai",
      "how much budget remains",
    ],
    test: [
      "would this fit in my budget",
      "how much will the meal cost",
      "kitne rupaye lagenge aur budget bachega",
      "is the price within my cap",
    ],
  },
  preparation: {
    train: [
      "why is it lighter",
      "what makes it healthier",
      "how is this prepared",
      "why did you recommend this",
      "what is the cooking method",
      "yeh healthy kaise hai",
      "is it steamed or fried",
    ],
    test: [
      "how does the preparation make it lighter",
      "why is this a healthier pick",
      "what is the benefit of this dish",
      "isko kaise banaya jata hai",
    ],
  },
  spice: {
    train: [
      "how spicy is this",
      "is it too spicy",
      "what is the spice level",
      "is this mild or hot",
      "kitna teekha hai yeh",
      "mirchi zyada hogi kya",
      "will this be mild",
    ],
    test: [
      "tell me how spicy this pick is",
      "is it mild enough for me",
      "teekha kitna hai",
      "how much heat does this dish have",
    ],
  },
  eta: {
    train: [
      "how long will delivery take",
      "what is the eta",
      "how fast will it arrive",
      "how many minutes to deliver",
      "kitni der lagegi",
      "jaldi aa jayega kya",
      "which pick arrives fastest",
    ],
    test: [
      "when will this reach me",
      "how soon can it be delivered",
      "kitna time lagega aane mein",
      "which option has the quickest delivery",
    ],
  },
  allergens: {
    train: [
      "what allergens does it have",
      "does this contain peanuts",
      "is it safe for dairy allergy",
      "any gluten or nuts in this",
      "isme doodh ya moongfali hai kya",
      "is this jain friendly",
      "check ingredients for allergies",
    ],
    test: [
      "does it have any listed allergens",
      "is there milk or wheat in this pick",
      "kya isme koi allergy wala ingredient hai",
      "is this safe with my restrictions",
    ],
  },
  compare: {
    train: [
      "compare these options",
      "what is the difference between the picks",
      "compare all three dishes",
      "which one is better overall",
      "in teeno mein kya farak hai",
      "compare pick 1 and pick 2",
      "show side by side comparison",
    ],
    test: [
      "can you compare the suggested picks",
      "how do these choices stack up",
      "teeno options ko compare karo",
      "which pick is best between them",
    ],
  },
};
