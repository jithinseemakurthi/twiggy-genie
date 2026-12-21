import { type Limits } from "./rules.js";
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
  ten: 10,
};
export function interpret(raw: string) {
  const text = raw
    .toLowerCase()
    .replace(/(\d),(\d{3})/g, "$1$2")
    .replace(/[-–]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const rules: Limits = { allergens: [] };
  const allergy =
    /\b(allerg\w*|intolerant|free|without|avoid|no|bina|mat|nahi|exclude)\b/;
  for (const part of text.split(/[;.]/))
    if (allergy.test(part)) {
      for (const [name, pattern] of Object.entries(allergyTerms))
        if (pattern.test(part)) rules.allergens!.push(name);
      if (/\bnuts?\b/.test(part) && !part.includes("tree nut"))
        rules.allergens!.push("peanut", "tree_nut");
    }
  const declared = text.match(
    /\b(?:allergic to|allergies(?: are)?[: ]+|intolerant to)\s*([^.;]+)/,
  )?.[1];
  const unknown =
    (/\b(allerg\w*|intolerant)\b/.test(text) && !rules.allergens!.length) ||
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
    });
  if (/\bjain\b/.test(text)) rules.diet = "jain";
  else if (
    /\b(?:no|not|avoid|without) (?:meat|chicken|non ?veg)|pure veg/.test(text)
  )
    rules.diet = "veg";
  else if (/\beggetarian\b/.test(text)) rules.diet = "eggetarian";
  else if (/\bnon ?veg/.test(text)) rules.diet = "nonveg";
  else if (/\b(veg|vegetarian|shakahari)\b/.test(text)) rules.diet = "veg";
  const money = text.replace(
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
  const eta = text.match(/(\d+)\s*(?:min|minute)/);
  if (eta) rules.maxEta = Number(eta[1]);
  if (/no spice|zero spice|bilkul teekha nahi|spice level 0/.test(text))
    rules.maxSpice = 0;
  else if (/less spicy|mild|not spicy|kam (teekha|spicy)/.test(text))
    rules.maxSpice = 2;
  else if (/spicy|teekha|tikha|teekhi/.test(text)) rules.minSpice = 4;
  const count = text.match(
    /(?:\b(?:make (?:it |that )?|quantity |for |order |add |get me |bring |change to |need )|^)(\d+|one|two|three|four|five|six|ten|ek|teen)\b(?!\s*(min|rs|ke|rupees|rupaye|tak))/,
  )?.[1];
  const quantity = count
    ? (amounts[count] ?? Number(count))
    : /\b(do kar|do plate|do piece|do biryani|double|do dosa|do idli)\b/.test(
          text,
        )
      ? 2
      : undefined;
  const cleaned = text
    .replace(/\b(?:not|skip|exclude)\s+(?:the )?([a-z ]+?),\s*/g, "")
    .replace(/\bvadas\b/g, "vada")
    .replace(
      /(?:without|no|allergic to|avoid|bina)\s+(?:any )?(peanuts?|tree nuts?|eggs?|soy|milk|dairy|gluten|shellfish|prawns?|chicken)/g,
      "",
    )
    .replace(/(egg|gluten|dairy|peanut|soy) free/g, "")
    .replace(/\bbiryanis\b/g, "biryani")
    .replace(/\bdosas\b/g, "dosa")
    .replace(/\bidlis\b/g, "idli");
  const restaurant =
    cleaned.match(/\bfrom (.+? \d+)\b/)?.[1] ??
    cleaned
      .match(
        /\bfrom (?!my\b|the menu\b)([a-z][a-z '&]{1,58}?)(?=\s+(?:under|within|below|in|please|with|for|without)\b|[,.!?]|$)/,
      )?.[1]
      ?.trim();
  // Restaurant names can contain dish names, e.g. Dosa Junction 7 serves desserts.
  const dishText = restaurant
    ? cleaned.replace("from " + restaurant, "")
    : cleaned;
  const food =
    dishText.match(
      /\b(medu vada|lemon rice|rava upma|mysore masala dosa|idli sambar|chettinad chicken|kung pao chicken|chilli paneer|kadai paneer|jeera rice|dabeli|bhel puri|sprouts chaat|rogan josh|fish fry|crab masala|paneer tikka salad|millet khichdi|veg hakka noodles|grilled chicken bowl|aloo paratha|quinoa salad|peanut chikki|fruit custard|chocolate brownie)\b/,
    )?.[1] ??
    dishText.match(
      /\b(chicken biryani|veg dum biryani|paneer biryani|egg biryani|mutton biryani|egg fried rice|fried rice|butter chicken|prawn curry|paneer butter masala|masala dosa|north indian|south indian|street food|biryani|paneer|prawn|chicken|egg|dosa|idli|seafood|fish|salad|rice|thali|dessert|chinese|noodles|chaat|gulab jamun|brownie|dal makhani|vada pav|paratha|pav bhaji|khichdi|manchurian|rasmalai|kathi roll|chole bhature|mutton|healthy|pani puri|upma|chikki|biryani|crab|quinoa|custard)\b/,
    )?.[1];
  return {
    text,
    rules,
    quantity,
    food,
    restaurant,
    unknown,
    hinglish:
      /\b(bhai|kuch|chahiye|karo|kar do|haan|nahi|andar|mujhe|bina|rupaye|mangwa|teekha)\b/.test(
        text,
      ),
  };
}
