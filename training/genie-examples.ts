// These are synthetic follow-ups. The training script pairs them with exact dish prices
// from Twiggy's catalogue and the same per-serving estimates used in Genie.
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
  ],
} as const;

export const heldOutQuestions = {
  budget: [
    "Would this keep me within what I can spend?",
    "What's the price compared with my cap?",
    "Is there room in my spending limit for it?",
    "Am I going to spend too much on this?",
  ],
  nutrition: [
    "How much protein am I getting per portion?",
    "Tell me its calories and protein numbers.",
    "Which choice is lowest in calories?",
    "How many grams of carbs does this have?",
  ],
  reason: [
    "What's the trade-off if I pick this instead?",
    "How does the preparation make this a lighter choice?",
    "What makes it a better choice for a light meal?",
    "Why is this the healthier suggestion for me?",
  ],
} as const;

// Kept separate from the development questions after the first adapter was scored.
export const finalQuestions = {
  budget: [
    "Do I have enough in my budget for the recommendation?",
    "What would I pay, and is that under my spending cap?",
    "Will the pick fit what I want to spend?",
    "How does the cost compare to my price limit?",
  ],
  nutrition: [
    "Could you give me the calorie and protein estimates per portion?",
    "What's the amount of fat and carbs per serving?",
    "Which one gives me the most protein in a serving?",
    "I want the numbers for calories and protein.",
  ],
  reason: [
    "Why does this make sense as a lighter meal?",
    "What about the cooking method makes this healthier?",
    "Why would you pick this when I ask for a light dish?",
    "Walk me through the preparation trade-off for this choice.",
  ],
} as const;
