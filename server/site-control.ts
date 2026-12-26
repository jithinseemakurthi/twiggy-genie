import type { UiAction, UiCity, UiCuisine, UiSort } from "../shared/ui-action.js";

const cityAliases: Record<string, UiCity> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  blr: "Bengaluru",
  chennai: "Chennai",
  madras: "Chennai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  hyd: "Hyderabad",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  pune: "Pune",
  poona: "Pune",
};

const cuisineMap: Record<string, UiCuisine> = {
  "south indian": "South Indian",
  "north indian": "North Indian",
  biryani: "Biryani",
  "street food": "Street Food",
  chinese: "Chinese",
  healthy: "Healthy",
  seafood: "Seafood",
  dessert: "Desserts",
  desserts: "Desserts",
  sweet: "Desserts",
  sweets: "Desserts",
};

const sortPatterns: [RegExp, UiSort][] = [
  [/\b(?:top[- ]rated|highest[- ]rated|best[- ]rated|best reviews?)\b/, "Top rated"],
  [/\b(?:lowest[- ]price|cheapest|low to high|price low)\b/, "Lowest price"],
  [/\b(?:by name|alphabetical|a[- ]to[- ]z|name order)\b/, "Name"],
  [/\b(?:featured|default order|recommended order)\b/, "Featured"],
];

export type ParsedSiteCommand =
  | { kind: "action"; message: string; uiAction: UiAction }
  | { kind: "menu_lookup"; venue: string; menuSearch?: string };

export function parseSiteCommand(
  rawText: string,
  currentCity: string,
  currentBudget: number,
): ParsedSiteCommand | null {
  const cleaned = rawText
    .toLowerCase()
    .replace(
      /^(?:like|okay|ok|alright|sure|please|can you|could you|just|hey genie|genie|bhai|yaar)[,\s]+/i,
      "",
    )
    .replace(/[.!? ]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return null;

  // Never hijack nutrition, comparison, quote, or explicit ordering requests.
  if (
    /\b(?:order|add|remove|delete|cancel|confirm|swap|replace|calories?|kcal|protein|carbs?|fat|macros?|nutrition|allerg\w*|spice|spicy|mild|eta|how many|how much|what is|which is|compare|₹\d+|under \d+|below \d+)\b/.test(
      cleaned,
    ) &&
    !/\b(?:open|view|show|go to|edit|start|create|mute|unmute|turn on|turn off|stop speaking|read replies|voice|scroll|group order|past order|order history|my orders?|mere orders?)\b/.test(
      cleaned,
    )
  ) {
    return null;
  }

  // 1. Voice controls
  if (
    /^(?:turn on|enable|unmute|start)\s+(?:voice|speech|spoken replies|audio|sound|reading)$|^(?:read replies aloud|speak replies|awaz chalu karo)$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message: "Spoken replies turned **on** — I’ll read my next answers aloud!",
      uiAction: { type: "voice", enabled: true },
    };
  if (
    /^(?:turn off|disable|mute|stop)\s+(?:voice|speech|spoken replies|audio|sound|speaking|talking|reading)$|^(?:be quiet|shut up|awaz band karo|mute kar do)$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message: "Spoken replies **muted** — typing works as usual!",
      uiAction: { type: "voice", enabled: false },
    };

  // 2. Navigation / scroll
  if (
    /^(?:go (?:back )?(?:to )?home|back to home|home page|open home)$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message: "Taking you back to the **home** screen!",
      uiAction: { type: "home" },
    };
  if (/^(?:scroll\s+(?:back\s+)?(?:up\s+)?(?:to\s+)?top|back to top|go to top)$/.test(cleaned))
    return {
      kind: "action",
      message: "Scrolled back to the top!",
      uiAction: { type: "scroll", target: "top" },
    };

  // 3. Direct panel controls (orders, cart, profile/allergies, budget, group order)
  if (
    /^(?:open|show|go to|view|check)\s+(?:my\s+)?(?:orders?|order history|past orders?)$|^mere orders? (?:dikhao|kholo)$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message: "Opening **My orders** for you!",
      uiAction: { type: "open_panel", panel: "orders" },
    };
  if (
    /^(?:open|go to|view)\s+(?:my\s+)?(?:cart|bag)(?:\s+page|\s+panel)?$|^cart kholo$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message:
        "Opening **Your cart** right now — nothing is placed until you confirm!",
      uiAction: { type: "open_panel", panel: "cart" },
    };
  if (
    /^(?:open|show|edit|go to|view)\s+(?:my\s+)?(?:profile|preferences|settings|allergies|allergy settings|diet settings|account)$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message: "Opening your **Preferences & allergies** panel!",
      uiAction: { type: "open_panel", panel: "profile" },
    };
  if (
    /^(?:open|edit|show|change|adjust)\s+(?:my\s+)?(?:budget|spending limit|price limit|budget limit|cap)(?:\s+editor|\s+settings)?$|^budget (?:kholo|badlo)$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message: "Opening your **Budget limit** editor!",
      uiAction: {
        type: "open_panel",
        panel: "budget",
        budget: currentBudget,
      },
    };
  if (
    /^(?:open|start|show|create|host)\s+(?:a\s+)?(?:group|shared|party|split)\s+order$|^group order (?:shuru karo|kholo)$|^invite friends to order$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message:
        "Opening **Group order** — pick a restaurant and share the link with friends!",
      uiAction: { type: "open_panel", panel: "group" },
    };

  // 4. City switching (always goes through existing confirmation dialog)
  const cityPattern = Object.keys(cityAliases)
    .sort((a, b) => b.length - a.length)
    .join("|");
  const cityMatch = cleaned.match(
    new RegExp(
      `^(?:switch|change|move|go|set)(?:\\s+(?:my\\s+)?city)?\\s+(?:to|in)\\s+(${cityPattern})$|^(?:browse|open|explore)\\s+(${cityPattern})$`,
    ),
  );
  if (cityMatch) {
    const key = (cityMatch[1] || cityMatch[2]).trim();
    const targetCity = cityAliases[key];
    return {
      kind: "action",
      message:
        targetCity === currentCity
          ? "You’re already browsing **" + targetCity + "**!"
          : "Opening the **city switch** dialog for **" +
            targetCity +
            "** — confirm there so your saved preferences update cleanly!",
      uiAction: { type: "city", city: targetCity },
    };
  }

  // 5. Open a specific restaurant menu (optionally pre-searching a dish inside it!)
  const menuDishMatch = cleaned.match(
    /^(?:open|show|search|find)\s+([a-z][a-z '&]{1,30}?)\s+(?:in|at|inside|on)\s+([a-z][a-z '&]*?\d+)(?:\s+menu)?$/,
  );
  if (menuDishMatch) {
    return {
      kind: "menu_lookup",
      menuSearch: menuDishMatch[1].trim(),
      venue: menuDishMatch[2].trim(),
    };
  }
  const menuMatch = cleaned.match(
    /^(?:open|show|view|browse)\s+(?:the\s+)?(?:menu\s+(?:of|for)\s+|restaurant\s+)?([a-z][a-z '&]*?\d+)\s*(?:menu)?$|^(?:open|show|view)\s+([a-z][a-z '&]+?)\s+menu$/,
  );
  if (menuMatch) {
    return {
      kind: "menu_lookup",
      venue: (menuMatch[1] || menuMatch[2]).trim(),
    };
  }

  // 6. Explore / reset / saved / compound multi-filters
  if (
    /^(?:reset|clear)\s+(?:all\s+)?(?:restaurant\s+)?(?:filters?|search)$|^(?:explore|browse|show all|scroll to|go to|open)\s+restaurants?$|^browse menus?$|^sab restaurants? dikhao$|^show everything$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message:
        "Jumping to **Explore restaurants** in " + currentCity + "!",
      uiAction: { type: "explore", reset: true },
    };
  if (
    /^(?:show|open|filter|view)\s+(?:my\s+)?(?:saved|favou?rites?|starred)(?:\s+(?:restaurants?|places?|list))?$/.test(
      cleaned,
    )
  )
    return {
      kind: "action",
      message: "Showing your **saved restaurants**!",
      uiAction: { type: "explore", savedOnly: true },
    };

  // Compound multi-filter support (e.g. "browse open top rated desserts",
  // "filter cheapest north indian", "show open saved places", "search open places for dosa")
  const hasExploreVerb =
    /^(?:browse|filter|sort|explore|show|open|view|search)\b/.test(cleaned);
  if (hasExploreVerb) {
    const searchFor = cleaned.match(
      /^search(?:\s+restaurants?|\s+menus?|\s+open\s+places?)?\s+(?:for\s+)?([a-z0-9 '&-]{2,40})$/,
    );
    const onlyOpen = /\b(?:open\s+now|only\s+open|open\s+(?:restaurants?|places?|ones?|south|north|biryani|street|chinese|healthy|seafood|desserts?|top|cheapest|lowest))\b/.test(
      cleaned,
    );
    const savedOnly = /\b(?:saved|favou?rites?|starred)\b/.test(cleaned);
    let sort: UiSort | undefined;
    for (const [pat, val] of sortPatterns) {
      if (pat.test(cleaned)) {
        sort = val;
        break;
      }
    }
    const cuisineKey = Object.keys(cuisineMap)
      .sort((a, b) => b.length - a.length)
      .find((k) => new RegExp(`\\b${k}\\b`).test(cleaned));
    const cuisine = cuisineKey ? cuisineMap[cuisineKey] : undefined;

    if (searchFor && !cuisine && !sort) {
      const q = searchFor[1].trim();
      return {
        kind: "action",
        message:
          "Searching **Explore restaurants**" +
          (onlyOpen ? " (open now)" : "") +
          " for **" +
          q +
          "**!",
        uiAction: {
          type: "explore",
          search: q,
          ...(onlyOpen ? { onlyOpen: true } : {}),
        },
      };
    }

    // Only intercept as explore filter when it's clearly a browse/filter/sort command
    // (never swallow "show me spicy chicken" or "show a veg meal"!)
    const isBrowseIntent =
      /^(?:browse|filter|sort|explore)\b/.test(cleaned) ||
      (!!sort && /\b(?:restaurants?|places?|all|list|by|sort|top|lowest|cheapest|featured|name)\b/.test(cleaned)) ||
      (onlyOpen && !/\b(meal|dinner|lunch|breakfast|snack|dish)\b/.test(cleaned)) ||
      savedOnly;
    if (isBrowseIntent && (onlyOpen || savedOnly || sort || cuisine)) {
      const parts = [
        onlyOpen ? "open now" : undefined,
        savedOnly ? "saved" : undefined,
        cuisine,
        sort ? "sorted by " + sort : undefined,
      ].filter(Boolean);
      return {
        kind: "action",
        message:
          "Updated **Explore restaurants** — " +
          parts.join(" · ") +
          " in " +
          currentCity +
          "!",
        uiAction: {
          type: "explore",
          ...(cuisine ? { cuisine } : {}),
          ...(onlyOpen ? { onlyOpen: true } : {}),
          ...(sort ? { sort } : {}),
          ...(savedOnly ? { savedOnly: true } : {}),
        },
      };
    }
  }

  return null;
}
