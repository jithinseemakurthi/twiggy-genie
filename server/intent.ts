import { refineFood } from "./preparation.js";
import { type Limits } from "./rules.js";
import { fixTypos } from "./spellcheck.js";
const allergyTerms: Record<string, RegExp> = {
  peanut: /\b(peanuts?|groundnuts?|moongfali|mungfali)\b/,
  tree_nut: /\b(tree nuts?|almonds?|cashews?|walnuts?)\b/,
  shellfish: /\b(shellfish|prawns?|shrimp|crabs?)\b/,
  egg: /\beggs?\b/,
  gluten: /\b(gluten|wheat)\b/,
  dairy: /\b(dairy|milk|lactose|doodh)\b/,
  soy: /\b(soy|soya)\b/,
};
const amounts: Record<string, number> = {
  one: 1,
  ek: 1,
  two: 2,
  three: 3,
  teen: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  eleven: 11,
  twelve: 12,
  do: 2,
  chaar: 4,
  char: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  saat: 7,
  aath: 8,
  nau: 9,
  das: 10,
  ten: 10,
};
// Keep the Hindi number "do" separate from the verb in "kar do" and "do not".
const numberToken = "(\\d+|" + Object.keys(amounts).join("|") + ")";
const servingCount = new RegExp(
  "\\b" +
    numberToken +
    "\\s+(?:servings?|portions?|plates?|pieces?|dosas?|idlis?|parathas?|thalis?|biryanis?|vada pav|samosas?|bowl[s]?|meals?)\\b",
);
const absoluteCount = new RegExp(
  "\\b(?:set (?:the |my )?quantity to|make(?: it| that)?|down to|isko|change (?:it )?to|just|only|sirf|bas|keep|quantity|for|need|bring|get me|order|add|would)\\s+" +
    numberToken +
    "\\b(?!\\s*(?:min|rs|ke|rupees|rupaye|tak|not))",
);
const leadingCount = new RegExp(
  "^" +
    numberToken +
    "\\b(?!\\s*(?:min|rs|ke|rupees|rupaye|tak|not|you|i |we |they |please))",
);
function portions(text: string) {
  const phrase = text.replace(
    /^(?:please|bhai|yaar|mujhe|mere liye|actually)[, ]+/,
    "",
  );
  const count =
    absoluteCount.exec(phrase)?.[1] ??
    servingCount.exec(phrase)?.[1] ??
    leadingCount.exec(phrase)?.[1];
  if (count) return amounts[count] ?? Number(count);
  if (
    /\b(?:do kar|double|dono)\b/.test(phrase) &&
    !/\b(?:compar\w*|compair|difference|farak|vs\.?|versus|better|konsa|kya)\b/.test(
      phrase,
    )
  )
    return 2;
}
export function interpret(raw: string) {
  const text = raw
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/[-–]/g, " ")
    .replace(/[’]/g, "'")
    .replace(/\b(?:budget|limit) (?:is |hai )?(?:sirf|bas|only) /g, "budget ")
    .replace(/\bnon ?veg(?:etarian)? (?:nahi|nahin|mat)\b/g, "pure veg")
    .replace(/\b(?:iski|uski|iske|uske) badle\b/g, "replace it with")
    .replace(
      /^take (one|two|three|\d+) (.+?) (?:out|off)[.! ]*$/,
      "remove $1 $2",
    )
    .replace(/\bek (?:plate|piece|portion) (kam|aur)\b/g, "ek $1")
    .replace(/\bchili paneer\b/g, "chilli paneer")
    .replace(/\bkadhai paneer\b/g, "kadai paneer")
    .replace(/\b(?:pani|bhel)\s+poori\b/g, (m) => m.replace("poori", "puri"))
    .replace(/\bpaav\s+bhaji\b/g, "pav bhaji")
    .replace(/\bvada\s+paav\b/g, "vada pav")
    .replace(/\bras\s+malai\b/g, "rasmalai")
    .replace(/\bgulab\s*jamoon\b/g, "gulab jamun")
    .replace(/\bgulabjamun\b/g, "gulab jamun")
    .replace(/\bpanipuri\b/g, "pani puri")
    .replace(/\bbhelpuri\b/g, "bhel puri")
    .replace(/\bpavbhaji\b/g, "pav bhaji")
    .replace(/\bvadapav\b/g, "vada pav")
    .replace(/\brogan\s*josh\b/g, "rogan josh")
    .replace(/\bkung\s*pao\b/g, "kung pao")
    .replace(/\bfish\s+fri\b/g, "fish fry")
    .replace(/\bkati\s+roll\b/g, "kathi roll")
    .replace(/\bchhole\b/g, "chole")
    .replace(/\bparotta\b/g, "paratha")
    .replace(/\bdhosa\b/g, "dosa")
    .replace(/\bidly\b/g, "idli")
    .replace(/\bsambhar\b/g, "sambar")
    .replace(/\bprotien\b/g, "protein")
    .replace(/\bspicey\b/g, "spicy")
    .replace(/\bsome thing\b/g, "something")
    .replace(/\bmeetha\b/g, "dessert")
    .replace(/\b(?:iski|uski|iske|uske) jagah\b/g, "replace it with")
    .replace(/\bswitch (?:both|them|it|that) (?:to|for)\b/g, "replace it with")
    .replace(
      /^(?:please |could you |can you )(?=(?:remove|delete|increase|decrease|replace|swap|empty|clear|add|cancel)\b)/,
      "",
    )
    .replace(/\b(?:basket)\b/g, "cart")
    .replace(/\s+/g, " ")
    .trim();
  const corrected = fixTypos(text);
  const rules: Limits = { allergens: [] };
  const allergy =
    /\b(allerg\w*|intolerant|free|without|avoid|no|bina|mat|nahi|exclude)\b/;
  for (const part of corrected.split(/[;.]/))
    if (allergy.test(part)) {
      for (const [name, pattern] of Object.entries(allergyTerms))
        if (pattern.test(part)) rules.allergens!.push(name);
      if (/\bnuts?\b/.test(part) && !part.includes("tree nut"))
        rules.allergens!.push("peanut", "tree_nut");
    }
  const declared = corrected.match(
    /\b(?:allergic to|allergies(?: are)?[: ]+|intolerant to)\s*([^.;]+)/,
  )?.[1];
  const allergenInquiry =
    /\b(?:what|which|any|check|list|show|does (?:it|this)|is there)\b.*\ballerg\w*/.test(
      corrected,
    ) &&
    !/\b(?:allergic to|intolerant to|have (?:a |an )?[\w ]*allerg\w*|my allerg\w*|forgot to mention)\b/.test(
      corrected,
    );
  const allergenSettingsNav =
    /^(?:(?:like|okay|ok|please|can you|could you|just|hey genie|genie)[,\s]+)*(?:open|show|edit|go to|view)\s+(?:my\s+)?(?:allergies|allergy settings)[.!? ]*$/.test(
      corrected,
    );
  const unknown =
    !allergenInquiry &&
    !allergenSettingsNav &&
    ((/\b(allerg\w*|intolerant)\b/.test(corrected) &&
      !rules.allergens!.length) ||
      !!declared?.split(/,|\band\b|\bor\b|&/).some((raw) => {
        const ingredient = raw
          .trim()
          .split(
            /\b(?:please|under|within|order|get me|suggest|i want|budget)\b/,
          )[0]
          .trim();
        return (
          !!ingredient &&
          !/^(?:tree )?nuts?$/.test(ingredient) &&
          !Object.values(allergyTerms).some((re) => re.test(ingredient))
        );
      }));
  if (/\bjain\b/.test(corrected)) rules.diet = "jain";
  else if (
    /\b(?:no|not|avoid|without) (?:meat|chicken|non ?veg)|pure veg/.test(
      corrected,
    )
  )
    rules.diet = "veg";
  else if (/\beggetarian\b/.test(corrected)) rules.diet = "eggetarian";
  else if (/\bnon ?veg/.test(corrected)) rules.diet = "nonveg";
  else if (/\b(veg|vegetarian|shakahari)\b/.test(corrected)) rules.diet = "veg";
  const money = corrected.replace(
    /\d+\s*(min\w*|mins|minutes|minute|ghante)\b/g,
    "",
  );
  const budget = money.match(
    /(?:under|below|within|less than|no more than|at most|max(?:imum)?|budget(?: of| is)?|up to|₹|rs\.?)\s*(?:₹|rs\.?)?\s*(\d+)|(\d+)\s*(?:rupees|rs|ke andar|se kam|tak|rupaye)/,
  );
  if (budget)
    rules.budget =
      Number(budget[1] || budget[2]) -
      (/\b(under|below|less than|se kam)\b/.test(money) ? 1 : 0);
  const eta = corrected.match(/(\d+)\s*(?:min|minute)/);
  if (eta) rules.maxEta = Number(eta[1]);
  if (/no spice|zero spice|bilkul teekha nahi|spice level 0/.test(corrected))
    rules.maxSpice = 0;
  else if (/less spicy|mild|not spicy|kam (teekha|spicy)/.test(corrected))
    rules.maxSpice = 2;
  else if (/spicy|teekha|tikha|teekhi/.test(corrected)) rules.minSpice = 4;
  const quantity = portions(corrected);
  const cleaned = corrected
    .replace(/\b(?:not|skip|exclude)\s+(?:the )?([a-z ]+?),\s*/g, "")
    .replace(/\bvadas\b/g, "vada")
    .replace(
      /(?:without|no|allergic to|avoid|bina)\s+(?:any )?(peanuts?|tree nuts?|eggs?|soy|milk|dairy|gluten|shellfish|prawns?|chicken)/g,
      "",
    )
    .replace(/(egg|gluten|dairy|peanut|soy) free/g, "")
    .replace(/\b(?:biri?yaani|biriyani|biryani|briyani|biriani)s?\b/g, "biryani")
    .replace(/\bdesserts\b/g, "dessert")
    .replace(/\bsweets\b/g, "sweet")
    .replace(/\bthalis\b/g, "thali")
    .replace(/\bparathas\b/g, "paratha")
    .replace(/\brolls\b/g, "roll")
    .replace(/\bsalads\b/g, "salad")
    .replace(/\bbowls\b/g, "bowl")
    .replace(/\bbrownies\b/g, "brownie")
    .replace(/\bcurries\b/g, "curry")
    .replace(/\bdosas\b/g, "dosa")
    .replace(/\bidlis\b/g, "idli");
  const venue = text.match(
    /\b([a-z]+ (?:hub|cafe|corner|express|junction|house|darbar|point|co|kitchen|haven|grill|palace) \d+) se\b/,
  )?.[1];
  const restaurant =
    venue ??
    cleaned.match(/\bfrom (.+? \d+)\b/)?.[1] ??
    cleaned
      .match(
        /\bfrom (?!my\b|the menu\b)([a-z][a-z '&]{1,58}?)(?=\s+(?:under|within|below|in|please|with|for|without)\b|[,.!?]|$)/,
      )?.[1]
      ?.trim();
  // Restaurant names can contain dish names, e.g. Dosa Junction 7 serves desserts.
  const dishText = restaurant
    ? cleaned.replace(venue ? venue + " se" : "from " + restaurant, "")
    : cleaned;
  const food =
    dishText.match(
      /\b(schezwan fried rice|veg manchurian|chicken kathi roll|medu vada|lemon rice|rava upma|mysore masala dosa|idli sambar|chettinad chicken|kung pao chicken|chilli paneer|kadai paneer|jeera rice|dabeli|bhel puri|sprouts chaat|rogan josh|fish fry|crab masala|paneer tikka salad|millet khichdi|veg hakka noodles|grilled chicken bowl|aloo paratha|quinoa salad|peanut chikki|fruit custard|chocolate brownie)\b/,
    )?.[1] ??
    dishText.match(
      /\b(chicken biryani|veg dum biryani|paneer biryani|egg biryani|mutton biryani|egg fried rice|fried rice|butter chicken|prawn curry|paneer butter masala|masala dosa|north indian|south indian|street food|biryani|paneer|prawn|chicken|egg|dosa|idli|seafood|fish|salad|rice|thali|dessert|chinese|noodles|chaat|gulab jamun|brownie|dal makhani|vada pav|paratha|pav bhaji|khichdi|manchurian|rasmalai|kathi roll|chole bhature|mutton|healthy|pani puri|upma|chikki|biryani|crab|quinoa|custard)\b/,
    )?.[1];
  return {
    text: corrected,
    rules,
    quantity,
    food: refineFood(food, dishText),
    restaurant,
    unknown,
    hinglish:
      /\b(bhai|kuch|chahiye|plate idli|plate dosa|khana|le aao|karo|kar do|haan|nahi|andar|mujhe|bina|rupaye|mangwa|teekha|kitna|kitni|milega|wala|dikhao|mein|wahi|rakhna|mera|kahan|dono)\b/.test(
        corrected,
      ),
  };
}
