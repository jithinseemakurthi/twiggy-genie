// Illustrative demo portions, not restaurant measurements. Grams of protein, carbohydrate and fat.
type Portion = [string, number, number, number, string];
const portions: Record<string, Portion> = {
  "Mysore Masala Dosa": [
    "1 dosa",
    8,
    56,
    14,
    "The potato filling adds more starch to the rice batter. Try sambar on the side for lentils.",
  ],
  "Chettinad Chicken": [
    "200 g",
    28,
    9,
    17,
    "Chicken brings protein. Coconut and oil can make the gravy rich, so try a vegetable side.",
  ],
  "Rava Upma": [
    "200 g",
    6,
    36,
    8,
    "Semolina provides most of the carbs. Peas or plain curd can add protein.",
  ],
  "Idli Sambar": [
    "2 idlis + 1 cup sambar",
    10,
    46,
    4,
    "The idlis are steamed. Keep the lentil sambar for extra protein and fibre.",
  ],
  "Medu Vada": [
    "2 vadas",
    9,
    30,
    16,
    "Urad dal adds protein, but frying adds fat. Try one with sambar if you want a smaller snack.",
  ],
  "Masala Dosa": [
    "1 dosa",
    8,
    52,
    12,
    "The rice and potato make this carb-heavy. Pair it with lentil sambar.",
  ],
  "Lemon Rice": [
    "200 g",
    5,
    53,
    9,
    "Mostly rice. Add dal and vegetables for more protein and fibre.",
  ],
  "Veg Manchurian": [
    "180 g",
    6,
    38,
    16,
    "The vegetable balls are often fried. Ask for less sauce to cut back on salt.",
  ],
  "Kung Pao Chicken": [
    "200 g",
    26,
    17,
    17,
    "You get protein from chicken, but the sauce can be salty. Try it with plain rice.",
  ],
  "Chilli Paneer": [
    "180 g",
    19,
    22,
    23,
    "Paneer adds protein and fat. Ask for less sauce if you’re watching salt.",
  ],
  "Schezwan Fried Rice": [
    "250 g",
    7,
    65,
    14,
    "The chilli sauce can add a lot of salt. Try extra vegetables and less sauce.",
  ],
  "Egg Fried Rice": [
    "250 g",
    13,
    60,
    14,
    "Egg adds protein. Ask for extra vegetables and lighter oil.",
  ],
  "Veg Hakka Noodles": [
    "250 g",
    10,
    62,
    14,
    "Noodles do most of the work here. Ask for more vegetables and less soy sauce.",
  ],
  "Paneer Biryani": [
    "300 g",
    17,
    65,
    22,
    "Paneer adds protein, while ghee and cheese contribute fat. Try a cucumber side.",
  ],
  "Egg Biryani": [
    "300 g",
    16,
    67,
    16,
    "Egg adds protein to a rice-heavy meal. Try a side of vegetables.",
  ],
  "Veg Dum Biryani": [
    "300 g",
    9,
    70,
    14,
    "Rice makes up much of the portion. A side of dal can round it out.",
  ],
  "Mutton Biryani": [
    "300 g",
    23,
    64,
    23,
    "Mutton adds protein, but fatty cuts and ghee can make this rich. Try sharing the rice.",
  ],
  "Hyderabadi Chicken Biryani": [
    "300 g",
    25,
    64,
    18,
    "Chicken adds protein. If you want less rice, save part of the serving for later.",
  ],
  "Pav Bhaji": [
    "2 pav + bhaji",
    11,
    65,
    18,
    "The bhaji has vegetables. Ask for less butter on the bread to reduce added fat.",
  ],
  "Vada Pav": [
    "1 piece",
    7,
    43,
    15,
    "The fried potato and bun are both starchy. Try a smaller portion with a fresh side.",
  ],
  "Pani Puri": [
    "6 pieces",
    5,
    34,
    9,
    "Fried shells add fat and the water can be salty. Try more chickpea filling.",
  ],
  Dabeli: [
    "1 piece",
    7,
    47,
    13,
    "Potato and bread are the main carbs. Go easy on the sweet chutney for less sugar.",
  ],
  "Bhel Puri": [
    "1 bowl (120 g)",
    6,
    40,
    7,
    "Try extra tomato and onion with less sev for a less fried topping.",
  ],
  "Chicken Kathi Roll": [
    "1 roll",
    22,
    40,
    17,
    "Chicken supplies protein. Ask for extra vegetables and less oily dressing.",
  ],
  "Sprouts Chaat": [
    "180 g",
    10,
    26,
    4,
    "Sprouts bring fibre and protein. Lemon can add flavour without extra salt.",
  ],
  "Paneer Tikka Salad": [
    "250 g",
    20,
    16,
    19,
    "Paneer adds protein and fat. Ask for dressing on the side.",
  ],
  "Millet Khichdi": [
    "250 g",
    10,
    46,
    8,
    "Millet and lentils bring fibre and protein together. Try extra vegetables.",
  ],
  "Grilled Chicken Bowl": [
    "300 g",
    32,
    39,
    11,
    "Grilled chicken brings protein without a fried coating. Keep creamy dressing on the side.",
  ],
  "Quinoa Salad": [
    "220 g",
    9,
    35,
    10,
    "Quinoa supplies some protein and fibre. Chickpeas can add more of both.",
  ],
  Rasmalai: [
    "2 pieces",
    8,
    32,
    12,
    "The sweetened milk adds sugar. Try one piece with less syrup.",
  ],
  "Fruit Custard": [
    "150 g",
    5,
    30,
    5,
    "Fruit adds fibre, but custard can contain added sugar. Try more fruit and less custard.",
  ],
  "Peanut Chikki": [
    "30 g",
    5,
    16,
    8,
    "Peanuts add protein and fat. Jaggery still counts as added sugar, so consider a small piece.",
  ],
  "Gulab Jamun": [
    "2 pieces (100 g)",
    4,
    48,
    12,
    "Fried dough soaked in syrup makes this a sugary, rich dessert. Share the pair or try one without extra syrup.",
  ],
  "Chocolate Brownie": [
    "80 g",
    4,
    40,
    17,
    "Butter and sugar make this energy-dense. Split a piece if you want a smaller treat.",
  ],
  "Jeera Rice": [
    "200 g",
    5,
    56,
    6,
    "Cumin adds flavour, but rice is the main ingredient. Pair with dal for protein.",
  ],
  "Chole Bhature": [
    "1 bhatura + chole",
    15,
    70,
    22,
    "Chickpeas add fibre and protein. The bread is fried, so try more chole and less bread.",
  ],
  "Dal Makhani": [
    "200 g",
    12,
    32,
    15,
    "Lentils add fibre and protein. Ask for less cream and butter to lighten the gravy.",
  ],
  "Aloo Paratha": [
    "1 paratha",
    7,
    43,
    12,
    "Potato and wheat both add carbs. Try plain curd instead of extra butter.",
  ],
  "Rogan Josh": [
    "200 g",
    24,
    9,
    24,
    "Lamb adds protein, but the gravy can be rich. Pair it with vegetables.",
  ],
  "Butter Chicken": [
    "200 g",
    24,
    13,
    22,
    "Chicken brings protein. Butter and cream add saturated fat, so try less gravy and a vegetable side.",
  ],
  "Paneer Butter Masala": [
    "200 g",
    16,
    16,
    26,
    "Paneer adds protein, while butter and cream add saturated fat. Try lighter gravy.",
  ],
  "Kadai Paneer": [
    "200 g",
    18,
    15,
    21,
    "Paneer adds protein and fat. Ask for extra peppers and less oil.",
  ],
  "Veg Thali": [
    "1 plate (450 g)",
    18,
    90,
    20,
    "Thalis vary a lot. Try more vegetables and dal if your plate has both rice and roti.",
  ],
  "Fish Fry": [
    "150 g",
    26,
    12,
    16,
    "Fish brings protein. Frying adds oil, so grilled fish is a lighter preparation.",
  ],
  "Crab Masala": [
    "150 g edible portion",
    22,
    10,
    12,
    "Crab supplies protein. The sauce can be salty, so taste it before adding salt.",
  ],
  "Prawn Curry": [
    "200 g",
    23,
    11,
    15,
    "Prawns bring protein. Coconut-rich gravy can add saturated fat, so try a smaller ladle.",
  ],
};
export function portion(name: string) {
  const key = name.split(" (")[0].trim();
  if (!Object.hasOwn(portions, key)) return;
  const [size, protein, carbs, fat, tip] = portions[key];
  return {
    size,
    protein,
    carbs,
    fat,
    tip,
    kcal: Math.round(((protein + carbs) * 4 + fat * 9) / 10) * 10,
  };
}

export function nutritionQuestion(message: string) {
  if (
    !/\b(healthy|unhealthy|nutrition(?:al)?|calories|kcal|protein|carbs|fat|macros|ratings?|rated|good for me)\b/i.test(
      message,
    ) ||
    /\b(add|order|remove|swap|suggest|find|show me other|under|below|instead|cheaper|different|change|switch|save|set|clear|new chat|compare|allerg(?:y|ies|ic)|avoid|without|diet|higher|lower|more|less|high|low|top|best)\b/i.test(
      message,
    )
  )
    return;
  const named = Object.keys(portions)
    .filter((n) => message.toLowerCase().includes(n.toLowerCase()))
    .sort((a, b) => b.length - a.length);
  if (named.some((name) => !named[0].includes(name))) return;
  return { name: named[0] as string | undefined };
}
export function nutritionText(name: string) {
  const food = portion(name);
  if (!food) return;
  return (
    food.tip +
    " For " +
    food.size +
    ", I estimate about " +
    food.kcal +
    " kcal, " +
    food.protein +
    " g protein, " +
    food.carbs +
    " g carbs and " +
    food.fat +
    " g fat. Actual portions and recipes vary."
  );
}

export function healthSummary(
  name: string,
  previous: ReturnType<typeof portion>,
  preferProtein: boolean,
  previousLabel = "the previous pick",
) {
  const estimate = portion(name);
  if (!estimate) return;
  const change = previous
    ? preferProtein
      ? `About ${estimate.protein - previous.protein} g more protein per serving than ${previousLabel}. `
      : `About ${previous.kcal - estimate.kcal} fewer kcal per serving than ${previousLabel}. `
    : "";
  return `${change}Estimated ~${estimate.kcal} kcal and ${estimate.protein} g protein per ${estimate.size}. ${estimate.tip}`;
}

export function nutritionLeader(question: string, picks: { name: string }[]) {
  const metric = /\b(?:more|most|higher|highest)\b.*\bprotein\b/i.test(question)
    ? "protein"
    : /\b(?:fewer|fewest|lower|lowest|less|least)\b.*\bcalories\b/i.test(
          question,
        )
      ? "kcal"
      : undefined;
  if (!metric || !/^\s*which\b/i.test(question)) return;
  const options = picks.flatMap(({ name }) => {
    const estimate = portion(name);
    return estimate ? [{ name, estimate }] : [];
  });
  options.sort((a, b) =>
    metric === "protein"
      ? b.estimate.protein - a.estimate.protein
      : a.estimate.kcal - b.estimate.kcal,
  );
  const [best] = options;
  if (!best) return;
  const ties = options.filter(
    (option) => option.estimate[metric] === best.estimate[metric],
  );
  const measure =
    metric === "protein"
      ? best.estimate.protein + " g of estimated protein"
      : best.estimate.kcal + " estimated kcal";
  const description =
    metric === "protein" ? "the most protein" : "the fewest calories";
  const summary =
    options.length === 1
      ? best.name +
        " is the only pick with a nutrition estimate here, at " +
        measure +
        " per serving."
      : ties.length > 1
        ? ties.map(({ name }) => name).join(" and ") +
          " tie for " +
          description +
          " at " +
          measure +
          " per serving."
        : best.name +
          " has " +
          description +
          " at " +
          measure +
          " per serving.";
  return {
    name: best.name,
    summary,
  };
}
