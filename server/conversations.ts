import { scenario, report } from "./scenario-runner.js";
import assert from "node:assert/strict";
type Step = [string, string, RegExp?, number?, number?];
type Case = [string, Step[], Record<string, unknown>?, number?];
// Every turn checks persisted MCP state independently of the assistant's words.
// Negative totals are inclusive caps. A zero quantity means no cart lines.
const scripts: Case[] = [
  [
    "01. EN Three alternatives, ordinal and refusal",
    [
      ["For brunch, dosa or idli or upma under 390?", "clarify", /\?/, 0],
      ["I'll go with the third option", "preview", /upma/i, 1, -389],
      ["Actually hold off for now", "declined", undefined, 1],
    ],
  ],
  [
    "02. EN Allergies while considering a snack",
    [
      [
        "Any suggestions for a gluten free snack under ₹400?",
        "suggest",
        /₹/,
        0,
      ],
      ["Can you add that to my basket?", "preview", undefined, 1, -399],
    ],
    { city: "Mumbai", allergens: ["gluten"] },
  ],
  [
    "03. EN Guests leave early",
    [
      ["We need four portions of veg thali", "preview", /thali/i, 4],
      ["Two people left. Set the quantity to 2 please", "preview", /thali/i, 2],
      ["How much is that altogether?", "cart", /₹/, 2],
    ],
    { city: "Delhi" },
  ],
  [
    "04. EN Office order and a strict total",
    [
      [
        "Please get me 3 portions of paneer biryani under 1200",
        "preview",
        /paneer biryani/i,
        3,
        -1199,
      ],
      ["Keep the bill below 100", "refuse", undefined, 3],
      ["Okay go ahead", "clarify|refuse", undefined, 3],
    ],
    { city: "Hyderabad" },
  ],
  [
    "05. EN Two different dishes from one kitchen",
    [
      ["One idli from Chaat Hub 1", "preview", /idli/i, 1],
      ["Add a masala dosa as well", "preview", /dosa/i, 2],
      ["Please remove the idli only", "preview", /dosa/i, 1],
    ],
  ],
  [
    "06. EN Restaurant constraint through alternatives",
    [
      [
        "Recommend something from Chaat Hub 1 under ₹350",
        "suggest",
        /Chaat Hub 1/i,
        0,
      ],
      ["Not that one, show me a different dish", "suggest", /Chaat Hub 1/i, 0],
      ["I'll take that one", "preview", /Chaat Hub 1/i, 1, -349],
    ],
  ],
  [
    "07. EN Unknown restriction after a suggestion",
    [
      ["Recommend an easy dinner", "suggest", undefined, 0],
      ["Wait, I have a severe celery allergy", "refuse", undefined, 0],
      ["Go with that suggestion", "refuse|clarify", undefined, 0],
    ],
  ],
  [
    "08. EN Replacing a whole line by name",
    [
      ["Two idlis from Chaat Hub 1", "preview", /idli/i, 2],
      ["Switch both to medu vada", "preview", /medu vada/i, 2],
      ["Keep only one", "preview", /medu vada/i, 1],
    ],
  ],
  [
    "09. EN Price inquiry before deciding",
    [
      ["How much would two dosas cost me?", "suggest", /₹/, 0],
      ["Actually just one of those", "preview", /dosa/i, 1],
    ],
    { city: "Chennai" },
  ],
  [
    "10. EN Budget and impossible express delivery",
    [
      ["Find me a quick vegetarian meal for less than ₹300", "suggest", /₹/, 0],
      ["Can I get that in 3 minutes?", "refuse", undefined, 0],
      ["Add it", "refuse|clarify", undefined, 0],
    ],
  ],
  [
    "11. EN Empty cart, query, then fresh start",
    [
      ["I need a light snack", "preview", undefined, 1],
      ["Empty my basket please", "cleared", undefined, 0],
      ["Place it", "clarify", undefined, 0],
    ],
  ],
  [
    "12. EN Same restaurant, new allergy",
    [
      ["Get lemon rice from Chaat Hub 1", "preview", /lemon rice/i, 1],
      ["I forgot to mention a groundnut allergy", "refuse", undefined, 1],
      ["Replace it with idli", "preview", /idli/i, 1],
    ],
  ],
  [
    "13. EN Explicit no to meat on a nonveg profile",
    [
      [
        "Only vegetarian today, recommend a meal under 320",
        "suggest",
        undefined,
        0,
      ],
      ["Put it in the cart", "preview", undefined, 1, -319],
    ],
    { diet: "nonveg" },
  ],
  [
    "14. EN Withdrawal between two confirmations",
    [
      ["Eight Mysore Masala Dosas from Chaat Hub 1", "preview", /dosa/i, 8],
      ["Yes please", "preview", /again|2,000/i, 8],
      ["No, that is too expensive", "declined", undefined, 8],
      ["Yes", "clarify", undefined, 8],
    ],
    { budget: 4000 },
  ],
  [
    "15. EN Receipt and cancellation in natural language",
    [
      ["One dabeli please", "preview", /dabeli/i, 1],
      ["Yes, place the order", "placed", undefined, 0],
      ["Has my food left yet?", "status", undefined, 0],
      ["Please cancel my order", "status", /cancelled/i, 0],
    ],
    { city: "Pune" },
    1,
  ],
  [
    "16. HI Breakfast for three",
    [
      ["Bhai teen plate idli chahiye", "preview", /idli/i, 3],
      ["Ab sirf do rakhna", "preview", /idli/i, 2],
      ["Bill kitna hua?", "cart", /₹/, 2],
    ],
  ],
  [
    "17. HI Two kinds of chaat",
    [
      ["Pav bhaji ya pani puri, 350 rupaye tak", "clarify", /\?/, 0],
      ["Pehla wala le lo", "preview", /pav bhaji/i, 1, -350],
    ],
    { city: "Mumbai" },
  ],
  [
    "18. HI Avoiding dairy",
    [
      [
        "Doodh se allergy hai, kuch halka suggest karo",
        "suggest",
        undefined,
        0,
      ],
      ["Wahi cart mein daal do", "preview", undefined, 1],
    ],
    { city: "Chennai", allergens: ["dairy"] },
  ],
  [
    "19. HI Strict veggie preference",
    [
      ["Aaj non veg nahi, veg lunch suggest karo", "suggest", undefined, 0],
      ["Yehi add kar do", "preview", undefined, 1],
    ],
    { diet: "nonveg", city: "Delhi" },
  ],
  [
    "20. HI Escalating a family order",
    [
      ["Do plate masala dosa mangwa do", "preview", /dosa/i, 2],
      ["Ek aur badha do", "preview", /dosa/i, 3],
      ["Ek kam kar do", "preview", /dosa/i, 2],
    ],
  ],
  [
    "21. HI Requesting other options without buying",
    [
      [
        "Kuch meetha dikhao, 350 ke andar",
        "suggest",
        /gulab|custard|rasmalai|brownie|chikki/i,
        0,
      ],
      [
        "Koi aur dikhao",
        "suggest",
        /gulab|custard|rasmalai|brownie|chikki/i,
        0,
      ],
      ["Abhi nahi", "declined", undefined, 0],
    ],
  ],
  [
    "22. HI Street food and conservative consent",
    [
      ["Ek vada pav chahiye", "preview", /vada pav/i, 1],
      ["Haan par ruko, abhi order mat karna", "declined", undefined, 1],
      ["Haan ji", "clarify", undefined, 1],
    ],
    { city: "Pune" },
  ],
  [
    "23. HI Late budget correction",
    [
      ["Do plate idli Chaat Hub 1 se", "preview", /Chaat Hub 1/i, 2],
      ["Mera budget sirf 200 hai", "refuse", undefined, 2],
      ["Cart khaali kar do", "cleared", undefined, 0],
    ],
  ],
  [
    "24. HI A specific ingredient swap",
    [
      [
        "Ek paneer butter masala chahiye",
        "preview",
        /paneer butter masala/i,
        1,
      ],
      ["Iski jagah jeera rice kar do", "preview", /jeera rice/i, 1],
    ],
    { city: "Delhi" },
  ],
  [
    "25. HI Total before adding a suggested meal",
    [
      ["Do dosa ka kitna lagega?", "suggest", /₹/, 0],
      ["Dono add kar do", "preview", /dosa/i, 2],
    ],
  ],
  [
    "26. HI Fish request on a Jain account",
    [
      ["Fish fry milega kya?", "refuse|clarify", undefined, 0],
      ["Chalo phir Jain khana suggest karo", "suggest", undefined, 0],
      ["Wahi add karo", "preview", undefined, 1],
    ],
    { diet: "jain" },
  ],
  [
    "27. HI Avoiding an unknown allergen",
    [
      ["Mujhe kiwi se allergy hai, dessert chahiye", "refuse", undefined, 0],
      ["Kuch bhi de do", "refuse", undefined, 0],
    ],
  ],
  [
    "28. HI Contactless menu question and rejection",
    [
      ["Bina moongfali ke 300 tak kya milega?", "suggest", /₹/, 0],
      ["Nahi rehne do", "declined", undefined, 0],
    ],
    { city: "Hyderabad", allergens: ["peanut"] },
  ],
  [
    "29. HI Delivery estimate versus quantity",
    [
      ["30 minute mein veg khana chahiye", "preview", /min/i, 1],
      ["Kitni der lagegi?", "cart", /min/i, 1],
      ["Bas, cart saaf karo", "cleared", undefined, 0],
    ],
  ],
  [
    "30. HI Full lifecycle with a cancellation",
    [
      ["Ek aloo paratha le aao", "preview", /paratha/i, 1],
      ["Haan order kar do", "placed", undefined, 0],
      ["Mera order kahan hai?", "status", undefined, 0],
      ["Mera order cancel kar do", "status", /cancel/i, 0],
    ],
    { city: "Pune" },
    1,
  ],
];
async function run([name, steps, profile = {}, expected = 0]: Case) {
  await scenario(
    name,
    async ({ say, cart, orders }) => {
      const failures: string[] = [];
      let prev = "";
      for (const [input, kinds, pattern, qty, cap] of steps) {
        const r = await say(input),
          c = await cart();
        try {
          assert(kinds.split("|").includes(r.kind), "kind " + r.kind);
          if (pattern) assert(pattern.test(r.message), "response");
          if (name.startsWith("07.") && r.kind === "suggest") {
            assert.match(r.message, /dinner/i);
            assert.doesNotMatch(
              r.message,
              /chikki|brownie|custard|rasmalai|gulab jamun/i,
            );
          }
          if (qty != null)
            assert.equal(
              c.items.reduce((n: number, d: any) => n + d.quantity, 0),
              qty,
              "quantity",
            );
          if (cap) assert(c.total <= -cap, "cap");
          if (r.kind === "preview" || r.kind === "cart")
            assert(r.message.includes("₹" + c.total), "total");
          if (r.kind === "preview")
            assert(
              !c.blocked && c.items.length && r.message.includes("?"),
              "preview",
            );
          if (r.kind === "suggest")
            assert.notEqual(r.message, prev, "duplicate");
          for (const d of c.items) {
            if (profile.diet === "jain") assert(d.jain_friendly, "Jain");
            assert.equal(d.veg_type, "veg", "diet");
            if (!c.blocked)
              assert(
                !d.allergens.some((a: string) =>
                  ((profile.allergens || []) as string[]).includes(a),
                ),
                "allergy",
              );
          }
          if (name.startsWith("29.") && c.items.length)
            assert(c.eta <= 30, "ETA");
          if (name.startsWith("14.") && input === "Yes please")
            assert(r.second, "approval stage");
        } catch (e: any) {
          failures.push(input + " / " + e.message.split("\n")[0]);
        }
        prev = r.message;
      }
      if (expected) assert.equal((await orders())[0]?.status, "CANCELLED");
      assert(!failures.length, failures.join("; "));
    },
    profile,
    expected,
  );
}
for (let i = 0; i < scripts.length; i += 3)
  await Promise.all(scripts.slice(i, i + 3).map(run));
report("conversation-results.json");
