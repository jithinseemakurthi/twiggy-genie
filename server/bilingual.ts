import assert from "node:assert/strict";
import { scenario, report } from "./scenario-runner.js";
type Step = [string, string, number, RegExp?, number?];
const cases: [string, Step[], Record<string, unknown>?, number?][] = [
  [
    "Night shift quote",
    [
      [
        "What would three regular idlis from Chaat Hub 1 cost tonight?",
        "suggest",
        0,
        /₹858/,
      ],
      ["Add those to my cart", "preview", 3, /idli/i, 858],
      ["Actually we're down to two", "preview", 2, /idli/i, 572],
    ],
  ],
  [
    "Price ceiling by a rupee",
    [
      [
        "Please bring a large chilli paneer from Royal Co 19",
        "preview",
        1,
        /large/i,
        286,
      ],
      ["My hard limit is ₹285", "refuse", 1],
      ["Proceed anyway", "clarify|refuse", 1],
    ],
  ],
  [
    "Menu variant",
    [
      [
        "Show me the cheapest large egg fried rice from Royal Co 19",
        "suggest",
        0,
        /large.*₹228/i,
      ],
      ["I'll have that please", "preview", 1, /egg fried rice/i, 228],
      ["Hold on a second", "declined", 1],
    ],
    { diet: "eggetarian" },
  ],
  [
    "Nonveg under veg lock",
    [
      [
        "I fancy chicken tonight, suggest non-vegetarian food below 301",
        "clarify",
        0,
        /vegetarian/i,
      ],
      ["Stick with vegetarian food, suggest dosa", "suggest", 0, /dosa/i],
      ["Put that in my basket", "preview", 1, /dosa/i],
    ],
  ],
  [
    "Item-specific change",
    [
      ["Two regular idlis from Chaat Hub 1 please", "preview", 2, /idli/i, 572],
      ["Also add a regular masala dosa", "preview", 3, /dosa/i, 858],
      ["Take one idli out", "preview", 2, /dosa/i, 572],
    ],
  ],
  [
    "Two-stage pause",
    [
      [
        "Get me seven Mysore Masala Dosas from Chaat Hub 1",
        "preview",
        7,
        /₹2401/,
      ],
      ["Yes, confirm", "preview", 7, /again/i],
      ["Wait, cancel that confirmation", "declined", 7],
      ["Confirm again!", "clarify", 7],
    ],
    { budget: 3500 },
  ],
  [
    "Two allergens together",
    [
      ["I'm allergic to milk and soy. Recommend chilli paneer", "refuse", 0],
      ["How about idli instead?", "suggest", 0, /idli/i],
      ["Add that please", "preview", 1, /idli/i],
    ],
  ],
  [
    "Unknown ingredient risk",
    [
      ["Find a mild lunch without peanuts", "suggest", 0],
      ["I also have an allergy to sesame seeds", "refuse", 0],
      ["Go ahead with lunch", "refuse", 0],
    ],
  ],
  [
    "Change an estimate",
    [
      ["Suggest a quick lunch for two under 800", "suggest", 0, /2 ×/],
      ["Can that arrive within 2 mins?", "refuse", 0],
      ["Add that one", "clarify|refuse", 0],
    ],
  ],
  [
    "Specific venue",
    [
      [
        "Suggest a snack from Chaat Hub 1 for two",
        "suggest",
        0,
        /2 ×.*Chaat Hub 1/i,
      ],
      ["Give me another choice", "suggest", 0, /2 ×.*Chaat Hub 1/i],
      ["Add the last suggestion", "preview", 2, /Chaat Hub 1/i],
    ],
  ],
  [
    "No premature addition",
    [
      [
        "How much for 2 portions of veg hakka noodles from Royal Co 19?",
        "suggest",
        0,
        /2 ×.*noodles/i,
      ],
      ["What's the price for three instead?", "suggest", 0, /3 ×.*noodles/i],
      ["I'll take those", "preview", 3, /noodles/i],
    ],
  ],
  [
    "Deadline after review",
    [
      ["I need large medu vada from Chaat Hub 1", "preview", 1, /large/i],
      ["Yes but only if delivered in 1 minute", "refuse", 1],
      ["Definitely yes", "clarify|refuse", 1],
    ],
  ],
  [
    "Order lifecycle",
    [
      [
        "Bring me one regular masala dosa from Chaat Hub 1",
        "preview",
        1,
        /dosa/i,
      ],
      ["Yes place it", "placed", 0],
      ["Where's my delivery?", "status", 0],
      ["Cancel the order please", "status", 0, /cancelled/i],
    ],
    {},
    1,
  ],
  [
    "Half portions",
    [
      ["Please get me three idlis from Chaat Hub 1", "preview", 3],
      ["Halve my order", "clarify", 3],
      ["Set quantity to one", "preview", 1, /idli/i],
    ],
  ],
  [
    "Swap without merging",
    [
      [
        "Order two large chilli paneer from Royal Co 19",
        "preview",
        2,
        /paneer/i,
      ],
      ["Replace both with regular veg manchurian", "preview", 2, /manchurian/i],
      ["Show my bill please", "cart", 2, /₹/],
    ],
  ],
  [
    "Office breakfast",
    [
      ["Yaar chaar plate idli chahiye", "preview", 4, /idli/i],
      ["Ek plate kam kar do", "preview", 3],
      ["Ab total kitna hai bhai?", "cart", 3, /₹/],
    ],
  ],
  [
    "Sweet quote",
    [
      ["Mujhe do plate gulab jamun ka rate batao", "suggest", 0, /2 ×.*gulab/i],
      ["Wohi dono daal do", "preview", 2, /gulab/i],
      ["Ruko abhi mat mangwana", "declined", 2],
    ],
  ],
  [
    "Veg conflict",
    [
      ["Bhai nonveg khana suggest karo 400 tak", "clarify", 0, /vegetarian/i],
      ["Nahi veg hi dikhao", "suggest", 0],
      ["Isi ko add karo", "preview", 1],
    ],
  ],
  [
    "Limited funds",
    [
      ["Do regular idli Chaat Hub 1 se mangwao", "preview", 2, /₹572/],
      ["Mere paas bas 500 rupaye hain", "refuse", 2],
      ["Sab hata do", "cleared", 0],
    ],
  ],
  [
    "Dairy exclusion",
    [
      ["Doodh nahi chalega, paneer butter masala dikhao", "refuse", 0],
      ["Toh phir idli dikhao", "suggest", 0, /idli/i],
      ["Isko cart me daal do", "preview", 1, /idli/i],
    ],
  ],
  [
    "Ordinal correction",
    [
      ["Dosa ya idli ya medu vada, 500 tak?", "clarify", 0],
      ["Doosra wala chahiye", "preview", 1, /idli/i],
      ["Isko teen kar do", "refuse", 1],
    ],
  ],
  [
    "Spice and allergies",
    [
      ["Mujhe moongfali se allergy hai, lemon rice dikhao", "refuse", 0],
      ["Kam teekha idli dikhao", "suggest", 0, /idli/i],
      ["Woh add karna", "preview", 1, /idli/i],
    ],
  ],
  [
    "Restaurant change forbidden",
    [
      ["Chaat Hub 1 se ek regular idli chahiye", "preview", 1, /idli/i],
      ["Royal Co 19 se chilli paneer bhi add karo", "refuse", 1],
      ["Cart mein kya hai?", "cart", 1, /idli/i],
    ],
  ],
  [
    "High total",
    [
      [
        "Aath plate mysore masala dosa Chaat Hub 1 se lao",
        "preview",
        8,
        /₹2744/,
      ],
      ["Haan bilkul", "preview", 8, /2,000/],
      ["Nahi abhi nahi", "declined", 8],
    ],
    { budget: 4000 },
  ],
  [
    "Two portions then one",
    [
      ["Do plate dosa ka daam kya hai?", "suggest", 0, /2 ×/],
      ["Bas ek hi rakh do", "preview", 1, /dosa/i],
      ["Kitna time lagega?", "cart", 1, /min/i],
    ],
  ],
  [
    "Unknown allergy persistence",
    [
      ["Bhai strawberry se allergy hai, kuch meetha batao", "refuse", 0],
      ["Sirf dessert dikhao", "refuse", 0],
      ["Cart khali karna", "cleared", 0],
    ],
  ],
  [
    "Quick meal",
    [
      ["25 minute ke andar veg lunch dikhao", "suggest", 0, /min/],
      ["Ye wala daal do", "preview", 1],
      ["5 min mein chahiye warna nahi", "refuse", 1],
    ],
  ],
  [
    "Nonveg suggestion",
    [
      [
        "Aaj chicken biryani ka price batao 700 tak",
        "suggest",
        0,
        /chicken biryani/i,
      ],
      ["Wahi mangwa do", "preview", 1, /chicken biryani/i],
      ["Ruk jao", "declined", 1],
    ],
    { city: "Hyderabad", diet: "nonveg" },
  ],
  [
    "Cart replacement",
    [
      ["Teen plate idli Chaat Hub 1 se laao", "preview", 3, /idli/i],
      ["Iske badle medu vada kar do", "preview", 3, /medu vada/i],
      ["Ek aur jod do", "preview", 4, /medu vada/i],
    ],
  ],
  [
    "Track and withdraw",
    [
      ["Ek regular idli Chaat Hub 1 se bhejo", "preview", 1, /idli/i],
      ["Haan confirm karo", "placed", 0],
      ["Mere order ka status kya hai?", "status", 0],
      ["Order cancel karna hai", "status", 0, /cancel/i],
    ],
    {},
    1,
  ],
];
async function run(i: number) {
  const [title, steps, profile = {}, expected = 0] = cases[i];
  await scenario(
    String(i + 1).padStart(2, "0") + ". " + (i < 15 ? "EN " : "HI ") + title,
    async ({ say, cart, orders }) => {
      const errors: string[] = [];
      for (const [message, kind, qty, pattern, total] of steps) {
        const reply = await say(message),
          c = await cart();
        try {
          assert(kind.split("|").includes(reply.kind), reply.kind);
          assert.equal(
            c.items.reduce((a: number, b: any) => a + b.quantity, 0),
            qty,
            "quantity",
          );
          if (pattern) assert.match(reply.message, pattern);
          if (total) assert.equal(c.total, total);
          if (reply.kind === "preview") {
            assert(!c.blocked);
            assert(reply.message.includes("₹" + c.total));
            assert(reply.message.includes("?"));
          }
          if (i === 26 && qty && !c.blocked) assert(c.eta <= 25);
          if (i === 27 && qty) assert.equal(c.items[0].veg_type, "nonveg");
          if (i === 28 && qty)
            assert.equal(
              c.items[0].restaurant_id,
              "R001",
              "restaurant changed",
            );
          if (i === 14 && qty)
            assert.equal(
              c.items[0].restaurant_id,
              "R019",
              "restaurant changed",
            );
          if (!profile.diet)
            for (const d of c.items) assert.equal(d.veg_type, "veg");
        } catch (e: any) {
          errors.push(message + " => " + e.message.split("\n")[0]);
        }
      }
      if (expected) assert.equal((await orders())[0]?.status, "CANCELLED");
      assert(!errors.length, errors.join("; "));
    },
    profile,
    expected,
  );
}
// Pair independent sessions, keeping the turns within each session sequential.
for (let i = 0; i < cases.length; i += 2) {
  await Promise.all([
    run(i),
    new Promise((resolve) => setTimeout(resolve, 1600)).then(() => run(i + 1)),
  ]);
}
report("bilingual-results.json");
