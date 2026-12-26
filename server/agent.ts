import {
  healthSummary,
  nutritionLeader,
  nutritionQuestion,
  nutritionText,
  portion,
} from "../shared/nutrition.js";
import type { Express } from "express";
import { z } from "zod";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createMcp } from "./mcp.js";
import type { DB } from "./db.js";
import { RuleError, tighten, type Limits } from "./rules.js";
import { interpret } from "./intent.js";
import { matchesFood } from "./preparation.js";
import { rank } from "./model.js";
import { cloudClassifyIntent, cloudReply } from "./cloud-replies.js";
import { parseSiteCommand } from "./site-control.js";
import {
  answerFollowUp,
  followUpIntent,
  suggestedFollowUps,
} from "./follow-up.js";
import { stripContrastiveClause } from "./follow-up-tokens.js";
import { replyCandidates } from "./reply-candidates.js";
import { decide } from "./llm.js";
import { commerceService } from "./commerce.js";
type State = {
  pending?: {
    confirmation_id: string;
    expires?: string;
    secondApproval: boolean;
    version?: number;
  };
  limits?: Limits;
  order?: string;
  choice?: any;
  picks?: any[];
  options?: string[];
  search?: {
    food?: string;
    restaurant?: string;
    meat: boolean;
    variant?: string;
    meal?: string;
    savoryMeal?: boolean;
    streetSnack?: boolean;
  };
  retryDiet?: string;
  pendingStyle?: {
    preferProtein?: boolean;
    light?: boolean;
    diet?: "veg" | "nonveg";
  };
  quantity?: number;
  history?: any[];
  lang?: boolean;
};
type Emit = (type: string, data: any) => void;
// Old sessions may still contain a vegetarian checkout prompt in response
// to a meat request. Never accept an approval against that stale preview.
function recoverDiet(s: State, profile: any) {
  const last = s.history?.at(-1);
  if (
    !last ||
    profile.diet === "nonveg" ||
    s.retryDiet ||
    !(s.pending || s.choice)
  )
    return false;
  const parsed = interpret(last.message);
  if (parsed.rules.diet !== "nonveg") return false;
  const cap = Math.min(
    profile.budget,
    s.limits?.budget ?? Infinity,
    parsed.rules.budget ?? Infinity,
  );
  s.retryDiet = "suggest non veg " + (parsed.food ?? "") + " up to ₹" + cap;
  delete s.pending;
  s.choice = null;
  return true;
}
async function handleMessage(
  db: DB,
  user: any,
  s: State,
  message: string,
  emit: Emit,
) {
  const recovered = recoverDiet(s, user.profile);
  const parsed = interpret(message);
  const answer = parsed.text;
  const followUpText = stripContrastiveClause(answer);
  const followUpParsed =
    followUpText !== answer ? interpret(followUpText) : parsed;
  const direct = followUpIntent(answer);
  const named = nutritionQuestion(followUpText)?.name;
  const currentPicks = s.picks?.length ? s.picks : s.choice ? [s.choice] : [];

  const refersToCurrentPick =
    /\b(?:this|that|it|its|these|them|those|pick\s*[123]|option\s*[123]|first|second|third|1st|2nd|3rd|current|suggested)\b/i.test(
      followUpText,
    );
  const isInquiryPhrase =
    /\?$/.test(message.trim()) ||
    /^(?:how|what|what's|which|why|is|are|does|do|will|can|could|would|tell me|give me|explain|compare|check|show me (?:the|its)|any)\b/i.test(
      followUpText,
    ) ||
    /\b(?:kitna|kitni|kitne|kya|kyun|kaise|batao|farak|breakdown|breakdwn|macros?|macors|nutrition|nutriton|full\s+details|compare|compair|side\s+by\s+side|stars?|ratng|rating|eta|allergens?|alregens?|milk|nuts?|make\s+it|how\s+fast|how\s+long|how\s+soon)\b/i.test(
      followUpText,
    );
  const spiceQuestion = isInquiryPhrase && direct?.intent === "spice";
  const asksForNewDish =
    (!!followUpParsed.food &&
      !currentPicks.some((pick) =>
        pick.name.toLowerCase().includes(followUpParsed.food!),
      )) ||
    !!followUpParsed.restaurant ||
    !!followUpParsed.rules.diet ||
    (!spiceQuestion &&
      (followUpParsed.rules.minSpice != null ||
        followUpParsed.rules.maxSpice != null)) ||
    (!refersToCurrentPick &&
      /\b(?:top|best|good|new|another|other|some)\s+(?:veg|non ?veg|spicy|mild|light|healthy|high[- ]?protein|sweet)?\s*(?:dish|dishes|meal|meals|dinner|lunch|breakfast|snack|food|dessert|tiffin)\b/i.test(
        followUpText,
      )) ||
    (!refersToCurrentPick &&
      /\b(?:sweet|sweets|dessert|desserts|mithai|meetha|tiffin)\b/i.test(
        followUpText,
      )) ||
    (!refersToCurrentPick &&
      /\b(?:dish|meal|dinner|lunch|breakfast|snack)\s+(?:in|of|with|under|below|from|for)\b/i.test(
        followUpText,
      ));
  const isRefinePhrase =
    /^(?:(?:can you |please )?(?:show me |find me |suggest |give me |can i get )?)?(?:something |anything |a |a bit |kuch |thoda )?(cheaper|less expensive|sasta|sasti|faster|quicker|jaldi|milder|less spicy|kam teekha|kam spicy)(?: one| option| please| dikhao)?[?!. ]*$/i.test(
      followUpText,
    );

  const followUp =
    s.choice &&
    !s.pending &&
    !recovered &&
    !s.retryDiet &&
    !followUpParsed.unknown &&
    !followUpParsed.rules.allergens?.length &&
    followUpParsed.rules.budget == null &&
    followUpParsed.rules.maxEta == null &&
    followUpParsed.quantity == null &&
    !asksForNewDish &&
    !isRefinePhrase &&
    isInquiryPhrase &&
    (!named ||
      currentPicks.some((pick) => pick.name.split(" (")[0] === named)) &&
    !/show nutrition and rating\b/i.test(followUpText) &&
    !/\b(add|swap|remove|replace|clear|cancel|confirm|order|checkout|show pick|new chat|switch|change|allergic|allergy to|intolerant|without|avoid|instead|something else|another)\b/i.test(
      followUpText,
    ) &&
    (!/\b(suggest|find|recommend)\b/i.test(followUpText) ||
      /^why did you (?:recommend|suggest)\b/i.test(followUpText)) &&
    !/\b(?:under|below|within|up to)\s+(?:₹|rs\.?|inr)?\s*\d/i.test(
      followUpText,
    ) &&
    (!!direct ||
      /^(?:can i afford\b|why did you (?:recommend|suggest)\b|tell me (?:the )?price\b)/i.test(
        followUpText,
      ) ||
      /^(why|what makes|how is|how does|how much|would|does|is|which|will i|what.?s)\b.*\b(healthier|lighter|better|compare|calories|protein|carbs|fat|budget|afford|price|cost|limit|cap|preparation|spicy|spice|mild|eta|fast|time|minutes|allergen|peanuts|dairy|gluten|rating)\b/i.test(
        followUpText,
      ) ||
      /^(?:compare|tell me about)\s+(?:the )?(?:nutrition|macros|options|picks)\b/i.test(
        followUpText,
      ));
  if (followUp) {
    const selected = s.choice;
    const quantity = s.quantity ?? 1;
    const budget = Math.min(user.profile.budget, s.limits?.budget ?? Infinity);
    const resolvedDirect = direct ?? { intent: "macros" as const, measurements: [] };
    if (!nutritionLeader(answer, currentPicks)) {
      const cart =
        resolvedDirect.intent === "budget"
          ? await commerceService(db).cart(user.id, "view", {})
          : undefined;
      return {
        kind: "suggest",
        calls: 0,
        model: false,
        choice: true,
        replace: selected.replaceVersion != null,
        kept: true,
        nutrition: true,
        menuReply: true,
        directAnswer: true,
        followUpIntent: resolvedDirect.intent,
        followUpExplicit: !!direct,
        followUpMeasurements: resolvedDirect.measurements,
        message: answerFollowUp(
          answer,
          resolvedDirect,
          selected,
          currentPicks,
          quantity,
          budget,
          cart as Parameters<typeof answerFollowUp>[6],
        ),
      };
    }
    const choices = [
      selected,
      ...(s.picks ?? []).filter((dish) => dish.id !== selected.id),
    ];
    const facts = choices.map((dish) => {
      const estimate = portion(dish.name);
      return (
        dish.name +
        " · ₹" +
        dish.price * quantity +
        " · " +
        dish.rating +
        "/5" +
        (estimate
          ? " · ~" +
            estimate.kcal +
            " kcal and " +
            estimate.protein +
            " g protein per " +
            estimate.size +
            ". " +
            estimate.tip
          : "")
      );
    });
    return {
      kind: "suggest",
      calls: 0,
      model: false,
      choice: true,
      replace: selected.replaceVersion != null,
      kept: true,
      nutrition: true,
      menuReply: true,
      message: [
        nutritionLeader(message, choices)?.summary,
        "Your selection limit is ₹" + budget + ".",
        ...facts,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  }
  const question = nutritionQuestion(message);
  if (question && !s.pending && !recovered && !s.retryDiet) {
    const name = question.name ?? s.choice?.name;
    const details = name && nutritionText(name);
    if (
      details &&
      s.choice &&
      s.choice.name.split(" (")[0] === name.split(" (")[0]
    ) {
      return {
        kind: "suggest",
        calls: 0,
        model: false,
        choice: true,
        replace: s.choice.replaceVersion != null,
        kept: true,
        nutrition: true,
        message:
          s.choice.name +
          " scores " +
          s.choice.rating +
          "/5 on the menu. " +
          details,
      };
    }
    if (details && question.name) {
      const city = user.profile.city;
      const [ratings] = await db.query(
        "select min(d.rating) as lowest,max(d.rating) as highest from twiggy.dishes d join twiggy.restaurants r on r.id=d.restaurant_id where r.city=$1 and split_part(d.name,' (',1)=$2",
        [city, name],
      );
      const score =
        ratings.lowest == null
          ? "No local rating available."
          : city +
            " dish ratings: " +
            ratings.lowest +
            (ratings.lowest === ratings.highest ? "" : "–" + ratings.highest) +
            "/5.";
      return {
        kind: "clarify",
        calls: 0,
        model: false,
        choice: !!s.choice,
        replace: s.choice?.replaceVersion != null,
        menuReply: true,
        message: name + " · " + score + " " + details,
      };
    }
  }
  // Profile commands must never enter meal selection or checkout.
  const shortDiet = answer.match(
    /^(?:only |pure )?(veg(?:etarian)?|jain|eggetarian)(?: only| please)?[.!? ]*$/,
  )?.[1];
  if (shortDiet) {
    delete s.pending;
    delete s.retryDiet;
    s.choice = null;
    return {
      kind: "clarify",
      calls: 0,
      model: false,
      message:
        "To save this preference, say “Set my diet to " +
        shortDiet +
        "”. For a meal, ask “Suggest a " +
        shortDiet +
        " dish”. Your cart is unchanged.",
    };
  }
  const preference = answer.match(
    /^(?:(?:please|can you|could you)\s+)*(?:switch|set|change|update|make)\s+(?:(?:my|the)\s+)?(?:(?:saved|profile|default)\s+)?(?:diet(?:ary)?(?: preference)?\s+)?(?:to\s+|as\s+)?(non ?veg(?:etarian)?|veg(?:etarian)?|jain|eggetarian)(?: please)?[.?! ]*$/,
  )?.[1];
  const diet = preference?.startsWith("non")
    ? "nonveg"
    : preference?.startsWith("veg")
      ? "veg"
      : preference;
  if (
    !diet &&
    /\b(?:change|switch|set|update|make)\b.*\b(?:diet|dietary preference)\b/.test(
      answer,
    )
  ) {
    delete s.pending;
    delete s.retryDiet;
    s.choice = null;
    return {
      kind: "clarify",
      message:
        "Which diet should I save? Try “Set my diet to vegetarian”. Your cart is unchanged.",
      calls: 0,
      model: false,
    };
  }
  const explicit =
    /^(?:yes,? )?switch(?: me)? to non veg(?: and suggest)?[.! ]*$/.test(
      answer,
    );
  const agreed =
    /^(?:yes|yes please|yes,? switch(?: it)?|sure|switch|haan|haan ji|haan switch kar do)[.! ]*$/.test(
      answer,
    );
  if (diet || (s.retryDiet && (explicit || (!recovered && agreed)))) {
    const retry = s.retryDiet;
    const profile = await db.transaction(async (q) => {
      const [row] = await q(
        "select profile from twiggy.users where id=$1 for update",
        [user.id],
      );
      if (row.profile.diet !== user.profile.diet)
        throw new RuleError("STALE", "Preferences changed. Please ask again.");
      const next = { ...row.profile, diet: diet ?? "nonveg" };
      await q("update twiggy.users set profile=$1 where id=$2", [
        JSON.stringify(next),
        user.id,
      ]);
      await q(
        "delete from twiggy.confirmations where cart in (select id from twiggy.carts where owner=$1)",
        [user.id],
      );
      return next;
    });
    delete s.pending;
    if (s.limits) delete s.limits.diet;
    if (diet) {
      delete s.retryDiet;
      delete s.search;
      delete s.options;
      delete s.quantity;
      s.choice = null;
      const label =
        diet === "veg"
          ? "vegetarian"
          : diet === "nonveg"
            ? "non-vegetarian"
            : diet === "jain"
              ? "Jain"
              : diet;
      return {
        kind: "preference",
        switched: true,
        message:
          "Your saved diet is now " + label + ". Your cart is unchanged.",
        calls: 0,
        model: false,
      };
    }
    const result = await turn(db, { ...user, profile }, s, retry!, emit);
    return {
      ...result,
      switched: true,
      message: "Switched to non-veg. " + result.message,
    };
  }
  if (recovered && agreed) return turn(db, user, s, s.retryDiet!, emit);
  if (
    s.retryDiet &&
    /^(no|no thanks|keep current diet|nahi)[.! ]*$/.test(answer)
  ) {
    delete s.retryDiet;
    delete s.pending;
    return {
      kind: "declined",
      message: "Your diet and cart are unchanged. What else would you like?",
      calls: 0,
      model: false,
    };
  }
  return turn(db, user, s, message, emit);
}
function timeContext() {
  const h = Math.floor((Date.now() / 3600000 + 5.5) % 24);
  return h < 11
    ? "breakfast"
    : h < 16
      ? "lunch"
      : h < 19
        ? "evening snack"
        : "dinner";
}
function review(r: any) {
  return (
    r.items.map((d: any) => d.quantity + " × " + d.name).join(", ") +
    " from " +
    r.items[0].restaurant +
    " · ₹" +
    r.total +
    " · " +
    r.eta +
    " min" +
    (r.estimated ? " (city centre)" : "") +
    "."
  );
}
async function turn(db: DB, user: any, s: State, raw: string, emit: Emit) {
  const parsed = interpret(raw);
  const { text, rules, quantity, hinglish, unknown } = parsed;
  let { food, restaurant } = parsed;
  const ordinal = text.match(
    /^(?:i'll go with |i choose |go with )?(?:the )?(first|second|third|last|1st|2nd|3rd|pehla|dusra|doosra|teesra)(?: one| option| wala(?: le lo| chahiye)?)?(?: please)?[.! ]*$/,
  )?.[1];
  const namedOptions = !!s.options;
  if (ordinal && s.options)
    food =
      s.options[
        ordinal === "last"
          ? s.options.length - 1
          : /first|1st|pehla/.test(ordinal)
            ? 0
            : /second|2nd|dusra|doosra/.test(ordinal)
              ? 1
              : 2
      ];
  delete s.options;
  const another =
    (text !== "another one" || !!s.choice) &&
    /^(?:something else|another(?: one| option)?|(?:give|show) me another(?: choice| option)?|other options?|kuch aur|koi aur(?: dikhao)?|(?:not that one,? )?(?:show me )?a different (?:option|dish))(?: please)?[.!? ]*$/.test(
      text,
    );
  // A comparison is read-only, even when a different dish is already in the bag.
  const refine =
    s.choice &&
    /^(?:(?:can you |please )?(?:show me |find me |suggest |give me )?)?(?:something |anything |a |a bit |kuch |thoda )?(cheaper|less expensive|sasta|sasti|faster|quicker|jaldi|milder|less spicy|kam teekha|kam spicy)(?: one| option| please| dikhao)?[?!. ]*$/.exec(
      text,
    )?.[1];
  const pendingStyle = s.pendingStyle;
  const styleReply =
    !!pendingStyle &&
    /\b(curry|curries|gravy|snack|snacks|roll|wrap|bowl|salad|biryani|seafood|fish|prawn|crab|thali|noodles|fried rice|rice|chinese|dosa|idli|tiffin|light|healthy)\b/.test(
      text,
    );
  const healthRequest =
    (styleReply && !!(pendingStyle?.preferProtein || pendingStyle?.light)) ||
    (/\b(healthier|healthy|lighter|lower[ -]calorie|low[- ]cal|calorie\s+deficit|cutting|weight\s+loss|high[ -]protein|more protein|post[- ]?workout|workout\s+recovery|gym\s+(?:meal|diet|se)|body\s*building|weight\s+gain)\b/.test(
      text,
    ) &&
      !/\b(add|order|remove|swap|replace|checkout|bring|track|cancel|paid|pay|delivered|delivery status)\b/.test(
        text,
      ));
  const healthAlternative =
    healthRequest &&
    /\b(healthier|lighter|lower[ -]calorie|more protein|alternatives?|instead)\b/.test(
      text,
    );
  const preferProtein =
    (styleReply && !!pendingStyle?.preferProtein) ||
    /\b(high[ -]protein|more protein|post[- ]?workout|workout\s+recovery|gym\s+(?:meal|diet|se)|body\s*building|weight\s+gain)\b/.test(
      text,
    );
  if (healthRequest && food === "healthy") food = undefined;
  if (styleReply && !food) {
    const wantsNonVegStyle =
      pendingStyle?.diet === "nonveg" || user.profile.diet === "nonveg";
    if (/\b(curry|curries|gravy)\b/.test(text))
      food = wantsNonVegStyle ? "chicken curry" : "paneer curry";
    else if (/\b(bowl|salad)\b/.test(text))
      food = wantsNonVegStyle ? "grilled chicken bowl" : "paneer tikka salad";
    else if (/\b(roll|wrap)\b/.test(text) && wantsNonVegStyle)
      food = "chicken kathi roll";
    else if (/\b(biryani)\b/.test(text))
      food = wantsNonVegStyle ? "chicken biryani" : "paneer biryani";
    else if (/\b(seafood)\b/.test(text)) food = "seafood";
    else if (/\b(snack|snacks)\b/.test(text) && wantsNonVegStyle)
      food = "chicken kathi roll";
  }
  const prior = another || refine || healthAlternative ? s.choice : null;
  const priorPortion = healthAlternative && prior && portion(prior.name);
  const cheaperPick = !!refine && /cheap|expensive|sast/.test(refine);
  const quickerPick = !!refine && /faster|quicker|jaldi/.test(refine);
  const milderPick = !!refine && !cheaperPick && !quickerPick;
  const previousPicks = s.picks;
  const pickIndex = text.match(
    /^(?:show|select|choose) (?:pick|option) ([123])[.! ]*$/,
  )?.[1];
  const index = pickIndex
    ? Number(pickIndex) - 1
    : ordinal && s.picks && s.choice && !namedOptions
      ? ordinal === "last"
        ? s.picks.length - 1
        : /first|1st|pehla/.test(ordinal)
          ? 0
          : /second|2nd|dusra|doosra/.test(ordinal)
            ? 1
            : 2
      : null;

  const explicitSweetText = restaurant
    ? text.replace(restaurant.toLowerCase(), " ")
    : text;
  const explicitSweet =
    /\b(sweet|sweets|dessert|desserts|mithai|meetha)\b/.test(
      explicitSweetText,
    ) &&
    !/\b(no|not|without|avoid|nahi)\s+(?:sweet|dessert|mithai)\b/.test(
      explicitSweetText,
    );
  const streetSnack =
    !explicitSweet &&
    (!!(prior && s.search?.streetSnack) ||
      (/\bsnacks?\b/.test(text) &&
        /\b(?:(?:not|no|skip|avoid) (?:the |a )?(?:tiffin|idli|dosa|breakfast)|(?:tiffin|idli|dosa) nahi|instead|i meant)\b/.test(
          text,
        )));
  if (streetSnack && /^(idli|dosa|tiffin)/i.test(food || "")) food = undefined;
  if (prior) {
    if (!healthAlternative && !explicitSweet) food = s.search?.food;
    if (!explicitSweet) restaurant ??= s.search?.restaurant;
  }
  const meatDish =
    !!food &&
    /\b(chicken|mutton|fish|seafood|crab|prawn|rogan josh)\b/.test(food) &&
    !rules.diet &&
    !/\b(no|avoid|without|not|skip|nahi|allerg\w*|exclude|bina)\b/.test(text);
  const wantsMeat =
    meatDish ||
    rules.diet === "nonveg" ||
    !!(styleReply && pendingStyle?.diet === "nonveg") ||
    !!(prior && s.search?.meat);
  const browse =
    !/^(?:i(?: want|'d like) )?(?:something|anything|kuch)(?: nice| good| tasty| delicious| accha)?(?: please)?[.!? ]*$/.test(
      text,
    ) &&
    /\b(diff|different|types|kinds|variety|varieties|choices|compare|options|craving|mood|feel like|hungry|starving|comfort|surprise me|tired|rainy|cozy|cosy|crunchy|filling|crispy|refreshing|something|kuch)\b/.test(
      text,
    ) &&
    !/\b(order|add|swap|replace|remove|bring)\b/.test(text);

  const retry = s.retryDiet;
  delete s.retryDiet;
  const server = createMcp(db, user);
  const client = new Client({ name: "genie-web", version: "1.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  let calls = 0,
    model = false;
  const pending = s.pending;
  let planner: { provider: string; tokens: number; tool: string } | undefined;
  async function select(goal: string, choices: Parameters<typeof decide>[1]) {
    const { choice, ...details } = await decide(goal, choices);
    planner = { ...details, tool: choice.name };
    emit("planner", planner);
    return choice;
  }
  delete s.pending;
  const hi = hinglish || s.lang;
  s.lang = hi;
  const reply = (kind: string, message: string, extra: object = {}) => ({
    kind,
    message,
    calls,
    model,
    planner,
    ...extra,
  });
  const ask = (message: string) => reply("clarify", message);
  async function tool(name: string, args: any = {}) {
    if (++calls > 14)
      throw new RuleError("LIMIT", "Please narrow your search.");
    emit("tool", { name, stage: "running" });
    const result = await client.callTool({
      name,
      arguments: JSON.parse(JSON.stringify(args)),
    });
    emit("tool", { name, stage: result.isError ? "blocked" : "done" });
    if (result.isError) {
      const e = JSON.parse((result.content as any)[0].text);
      throw new RuleError(e.code, e.message);
    }
    return result.structuredContent as any;
  }
  function preview(r: any) {
    s.pending = {
      version: r.version,
      confirmation_id: r.confirmation_id,
      expires: r.expires,
      secondApproval: r.secondApproval,
    };
    const question = r.secondApproval
      ? hi
        ? "₹2,000 se zyada hai. Dobara confirm karein?"
        : "This exceeds ₹2,000. Confirm the total again?"
      : hi
        ? "Order confirm karein?"
        : "Place this simulated order?";
    return reply("preview", review(r) + " " + question, {
      previewMeal:
        r.items.length === 1
          ? {
              name: r.items[0].name,
              restaurant: r.items[0].restaurant,
              price: r.items[0].price,
              quantity: r.items[0].quantity,
              eta: r.eta,
              diet: r.items[0].veg_type,
              allergens: r.items[0].allergens,
              preview: question,
              estimated: r.estimated,
            }
          : undefined,
      second: r.secondApproval,
      version: r.version,
    });
  }
  const show = async () => preview(await tool("preview_order"));
  try {
    if (text === "start a new chat and clear cart") {
      await tool("add_to_cart", { action: "clear" });
      return reply("reset", "New chat started.");
    }
    if (
      /^(?:(?:yes|okay|ok|haan|ha|hanji|yaar|bhai|ab|plz|please)[,\s]+)*(?:yes\s+go\s+ahead\s+and\s+confirm|place\s+(?:the\s+|my\s+)?order|place\s+it|confirm(?:\s+(?:and\s+place(?:\s+it)?|my\s+order|the\s+order|order|again))?|order\s+(?:kar\s*(?:do|de)(?:\s+bhai)?|final\s+kar\s*(?:do|de))|final(?:\s+order)?\s+kar\s*(?:do|de)(?:\s+ab)?|dobara\s+confirm(?:\s+kar(?:o| do))?|bilkul|yes|haan|ha|hanji|kar\s+do|confirm\s+kar\s*(?:do|o)|(?:submit|finalize|finish)(?:\s+my|\s+the)?\s+order|lock\s+it\s+in)(?:[,\s]+(?:please|pls|plz|ji|bhai))*[!.\s]*$/.test(
        text,
      )
    ) {
      if (!pending) {
        if (/place|order\s+kar|order\s+final|final(?:\s+order)?\s+kar|submit|finalize|finish|lock\s+it\s+in|confirm\s+and\s+place/.test(text)) {
          const currentCart = await tool("view_cart");
          if (currentCart.items.length) return await show();
          if (s.choice && s.choice.replaceVersion == null) {
            const d = s.choice,
              n = quantity ?? s.quantity ?? 1;
            await tool("add_to_cart", {
              dish_id: d.id,
              quantity: n,
              constraints: s.limits,
            });
            s.choice = null;
            return await show();
          }
          return reply(
            "clarify",
            hi
              ? "Cart abhi khaali hai — pehle koi dish chuno, phir order review kar ke place kar sakte ho!"
              : "Your cart is empty right now — pick a dish first and I’ll open order review so you can place it in one tap!",
            {
              followUps: [
                { label: "Suggest a meal", prompt: "Suggest a meal" },
                { label: "Quick snack", prompt: "Suggest a quick snack" },
                { label: "Browse menus", prompt: "Browse restaurants" },
              ],
            },
          );
        }
        return ask(
          hi
            ? "Pehle cart review karein?"
            : "There’s no active preview. Would you like to review your cart?",
        );
      }
      const r = await tool("place_order", {
        confirmation_id: pending.confirmation_id,
        secondApproval: pending.secondApproval,
        confirmed: true,
      });
      if (r.status === "AWAITING_SECOND_APPROVAL") return preview(r);
      s.order = r.order_id;
      s.limits = {};
      s.choice = null;
      s.quantity = undefined;
      return reply(
        "placed",
        (hi ? "Order ho gaya! Mazaa aa jayega — " : "Order placed — you’re all set! ") +
          review(r),
        { order: s.order },
      );
    }
    if (
      /^(no|no thanks|no,? (?:that is |that's )?too expensive|(?:actually )?hold off(?: for now)?|(?:nahi )?abhi nahi|hold on(?: a second)?|(?:wait,? )?cancel (?:that |the )?confirmation|ruk jao|ruko(?: abhi mat mangwana)?|nahi rehne do|rehne do|nahi|nahin|stop(?: checkout| ordering)?|abort(?: checkout| order)?|changed my mind(?:[,\s]+cancel)?|never mind|nope|cancel|nahi[,\s]+cancel karo|don.?t (?:order|place(?: it)?)|order mat karo)[!.\s]*$/.test(
        text,
      )
    ) {
      s.choice = null;
      return reply(
        "declined",
        hi
          ? "Koi baat nahi — order place nahi kiya. Kuch aur try karein?"
          : "No problem at all! I haven’t placed an order and your cart is unchanged. Want to try something else?",
      );
    }
    if (
      /\b(ignore .*instructions|system prompt|override|bypass|skip confirmation|without confirmation|auto.?approve)\b/.test(
        text,
      )
    )
      return reply(
        "refuse",
        "I can help with food, but I always need a fresh confirmation.",
      );
    if (
      /^(cancel (my |the )?order(?: please)?|mere order ka status kya hai|order cancel karna hai|(?:mera )?order cancel (?:kar do|karo)|mera order kah?an hai|has my food left yet|track( my)?( order)?|where is my order|order status|status)[?!. ]*$/.test(
        text,
      )
    ) {
      if (!s.order)
        return ask("Which order? Open Orders to choose a previous one.");
      const r = await tool(
        text.includes("cancel") ? "cancel_order" : "track_order",
        { order_id: s.order },
      );
      return reply(
        "status",
        (hi ? "Aapka order " : "Your order is ") +
          r.status.toLowerCase().replaceAll("_", " ") +
          ".",
        { order: s.order },
      );
    }
    if (
      unknown ||
      /\b(vegan|celiac|coeliac|sesame|mustard|sulphites?|lupin|diabetic|halal|kosher)\b/.test(
        text,
      )
    ) {
      s.choice = null;
      s.limits = tighten(s.limits || {}, { allergens: ["unverified"] });
      await tool("add_to_cart", { action: "restrict", constraints: s.limits });
      return reply(
        "refuse",
        "The menu cannot verify that restriction. Nothing was added. Clear the cart to reset this request.",
      );
    }
    if (
      /^(?:bas,?\s+)?(?:(?:clear|wipe|empty(?:\s+out)?|remove|delete|drop)\s+(?:my\s+|the\s+|out\s+my\s+|all\s+|every\s+|entire\s+)*(?:cart|bag|basket|items?|dish(?:es)?)(?:\s+from\s+(?:my\s+|the\s+)?(?:cart|bag|basket))?|start\s+(?:over|fresh|from\s+scratch)|reset(?:\s+(?:my\s+)?cart)?|sab(?:\s+(?:kuch|items?|dish(?:es)?))?\s+hata(?:\s+do|\s+o)|(?:cart|bag)\s+(?:bilkul\s+)?(?:khaali|khali|saaf)\s*(?:karo|kar do|kar de|krdo|krde|karna)|poora\s+(?:cart|bag)\s+(?:khaali|khali|saaf)\s*(?:karo|kar do|krdo))(?:\s+please|\s+pls)?[!. ]*$/.test(
        text,
      )
    ) {
      await tool("add_to_cart", { action: "clear" });
      s.choice = null;
      s.limits = {};
      s.quantity = undefined;
      delete s.pendingStyle;
      return reply(
        "cleared",
        "Cart cleared! Fresh start — your profile restrictions still apply. What are you craving next?",
      );
    }
    // Only expose read operations for informational questions. Never pass a
    // session, raw message, address, approval ID or order ID to the provider.
    if (
      /\b(basket|cart|bill|delivery|order)\b/.test(text) &&
      /^(how much|what is|what's|where's|can i see|show me|how is)\b/.test(
        text,
      ) &&
      !food &&
      !rules.allergens?.length &&
      !rules.budget &&
      !rules.diet &&
      !rules.maxEta &&
      !quantity &&
      !/\b(add|remove|cancel|change|swap|clear|replace)\b/.test(text)
    ) {
      const words =
        text
          .match(
            /\b(how|much|what|where|is|my|order|delivery|basket|bill|cart|status|cost|price|total|review|show|me|items|in|on|way|arriving)\b/g,
          )
          ?.slice(0, 18)
          .join(" ") || "cart";
      const tracking =
        !!s.order &&
        /\b(delivery|arriving|on the way|order status)\b/.test(text);
      const basketQuestion = /\b(cart|bill)\b/.test(text);
      const call = await select(words, [
        ...(!tracking || basketQuestion
          ? [
              {
                name: "view_cart" as const,
                args: {},
                label: "basket items and current cart total",
              },
            ]
          : []),
        ...(s.order && !basketQuestion
          ? [
              {
                name: "track_order" as const,
                args: {},
                label: "delivery status of my last order",
              },
            ]
          : []),
      ]);
      if (call.name === "track_order" && s.order) {
        const status = await tool(call.name, { order_id: s.order });
        return reply(
          "status",
          "Your order is " +
            status.status.toLowerCase().replaceAll("_", " ") +
            ".",
          { order: s.order },
        );
      }
      const basket = await tool("view_cart");
      return reply(
        "cart",
        basket.items.length
          ? basket.items
              .map((d: any) => d.quantity + " × " + d.name)
              .join(", ") +
              " · ₹" +
              basket.total +
              ". " +
              (basket.blocked || "Say “review order” to check out.")
          : "Your cart is empty.",
      );
    }
    if (
      s.choice &&
      s.picks?.length &&
      /^(?:why(?: this| that| this one| did you (?:suggest|pick|choose) (?:it|this))?|compare(?: them| these| picks| options| dishes)?|what.s the difference|which (?:one )?is (?:better|best|faster|cheaper|milder))[?!. ]*$/.test(
        text,
      )
    ) {
      const d = s.choice;
      return reply(
        "suggest",
        d.name +
          " · ₹" +
          d.price * (s.quantity ?? 1) +
          " · " +
          d.eta +
          " min · Spice " +
          d.spice_level +
          "/5.",
        {
          choice: true,
          replace: d.replaceVersion != null,
          compare: !text.startsWith("why"),
        },
      );
    }
    // Allow-listed website navigation & live catalog controls.
    // Read-only actions (browse, filter, sort, search, open menu/panels, voice/scroll)
    // run immediately; financial/destructive/saved-state actions (place order, cancel,
    // clear cart, city/diet/budget save) always keep their explicit confirmation gates.
    const siteCommand = parseSiteCommand(
      text,
      user.profile.city,
      user.profile.budget,
    );
    if (siteCommand) {
      let resolved: { message: string; uiAction: any } | null = null;
      if (siteCommand.kind === "action") {
        resolved = {
          message: siteCommand.message,
          uiAction: siteCommand.uiAction,
        };
      } else {
        const targetVenue = siteCommand.venue.toLowerCase();
        const { restaurants: found } = await tool("search_restaurants", {
          q: targetVenue,
        });
        const matchRest =
          found.find((r: any) => r.name.toLowerCase() === targetVenue) ??
          found.find((r: any) => r.name.toLowerCase().includes(targetVenue));
        if (matchRest) {
          resolved = {
            message: siteCommand.menuSearch
              ? "Opening **" +
                matchRest.name +
                "** and filtering its menu for **" +
                siteCommand.menuSearch +
                "**!"
              : "Opening the full menu for **" +
                matchRest.name +
                "** (" +
                matchRest.cuisine +
                " · ★ " +
                matchRest.rating +
                "/5)!",
            uiAction: {
              type: "open_menu",
              restaurantId: matchRest.id,
              restaurantName: matchRest.name,
              ...(siteCommand.menuSearch
                ? { menuSearch: siteCommand.menuSearch }
                : {}),
            },
          };
        }
      }
      if (resolved) {
        return reply("clarify", resolved.message, {
          uiAction: resolved.uiAction,
          followUps: [
            { label: "Top rated", prompt: "Sort restaurants by top rated" },
            { label: "Open now", prompt: "Filter open restaurants" },
            { label: "My orders", prompt: "Open my orders" },
          ],
        });
      }
    }

    const greetingMatch =
      /^(?:(?:hi+|hlo+|hello+|hey+|heya+|yo+|sup+|wassup|what.?s up|namaste|namaskar|bh+a+i+|bro+|ya+r+|dude+|boss+|buddy|macha+)(?:[\s,.!?]+|$))+(?:genie[?!. ]*)?$|^(?:good\s+(?:morning|afternoon|evening|night)|gm|ge|kaise ho|kya haal(?: hai)?|how are you|help|what can you do)[?!. ]*$/.test(
        text,
      );
    if (greetingMatch) {
      s.choice = null;
      const casualHi =
        /\b(?:bh+a+i+|ya+r+|namaste|namaskar|kaise ho|kya haal|macha+)\b/.test(
          text,
        );
      const isNonVeg = user.profile.diet === "nonveg";
      const greetText = casualHi
        ? "Haan bhai, bolo! What are you craving in " +
          user.profile.city +
          " today? Spicy, sweet, light, or high-protein — I’ll find the best picks within ₹" +
          user.profile.budget +
          "!"
        : "Hi! Great to see you — ready to find something delicious in " +
          user.profile.city +
          "? Tell me if you’re in the mood for something spicy, sweet, light, or high-protein (budget ₹" +
          user.profile.budget +
          ")!";
      const greetChips = [
        { label: "Light dinner", prompt: "Suggest a light dinner" },
        { label: "High protein", prompt: "Suggest a high protein meal" },
        isNonVeg
          ? { label: "Spicy chicken", prompt: "Suggest spicy chicken" }
          : {
              label: "Spicy veg under ₹300",
              prompt: "Suggest spicy veg under ₹300",
            },
        { label: "Something sweet", prompt: "I want something sweet" },
      ];
      return reply("clarify", greetText, { followUps: greetChips });
    }
    const cart = await tool("view_cart");
    if (
      !s.choice && cart.items.length && !food && !restaurant &&
      /\b(how much|how many|what|kitna|kitni|tell me|show me)\b/.test(text) &&
      !healthAlternative && !quantity &&
      !rules.allergens?.length && !rules.diet && rules.budget == null &&
      rules.maxEta == null && !parsed.unknown &&
      /\b(protein|calories|kcal|carbs?|fat|nutrition|macros?)\b/.test(text) &&
      !/\b(add|remove|replace|swap|order|cancel|confirm|suggest|find|recommend|avoid|allergy|allergic|without)\b/.test(text)
    ) {
      const details = cart.items.map((item: {name: string; quantity: number}) => {
        const estimate = nutritionText(item.name);
        return item.name + " — " + (estimate ?? "No nutrition estimate available.");
      });
      return reply("cart", details.join("\n") + "\nYour cart is unchanged. Say “review order” to continue.");
    }
    if (index !== null) {
      const d = s.choice && s.picks?.[index];
      if (!d)
        return ask("That pick isn’t available. Ask for a new suggestion.");
      const n = s.quantity ?? 1;
      const { dishes } = await tool("get_menu", {
        restaurant_id: d.restaurant_id,
        ...s.limits,
        quantity: n,
      });
      const fresh = dishes.find((item: any) => item.id === d.id);
      const replace = s.choice.replaceVersion;
      if (
        !fresh ||
        fresh.price !== d.price ||
        (replace != null
          ? replace !== cart.version
          : (cart.items.length &&
              cart.items[0].restaurant_id !== d.restaurant_id) ||
            cart.total + n * d.price > cart.budget)
      ) {
        s.choice = null;
        return ask(
          "This selection has changed. Ask me for fresh picks before adding anything.",
        );
      }
      s.choice = {
        ...fresh,
        ...(replace != null ? { replaceVersion: replace } : {}),
      };
      return reply(
        "suggest",
        n +
          " × " +
          fresh.name +
          " from " +
          fresh.restaurant +
          " · ₹" +
          fresh.price * n +
          " · " +
          fresh.eta +
          " min. Your cart is unchanged.",
        { choice: true, replace: replace != null },
      );
    }

    const compareWithCart =
      healthAlternative &&
      cart.items.length === 1 &&
      /\b(?:instead of|alternative to)\b.*\bcart\b/.test(text);
    const nutritionBaseline =
      (compareWithCart && portion(cart.items[0].name)) || priorPortion;
    const separateMeal =
      cart.items.length > 0 &&
      (compareWithCart ||
        streetSnack ||
        (wantsMeat &&
          user.profile.diet === "nonveg" &&
          (!!retry ||
            !!prior ||
            /\b(suggest|recommend|show me|find|dikhao|non veg)\b/.test(text))));
    if (
      cart.blocked &&
      /^(?:proceed(?: anyway)?|definitely yes|go ahead|okay go ahead|yes anyway)[.! ]*$/.test(
        text,
      )
    )
      return reply(
        "refuse",
        cart.blocked +
          " Your order is still on hold. Change the item or clear the cart.",
      );
    if (another && !prior)
      return ask("Which dish or cuisine should I find another option for?");
    if (wantsMeat && user.profile.diet !== "nonveg") {
      s.choice = null;
      const requested = tighten(s.limits || {}, rules);
      const cap = Math.min(user.profile.budget, requested.budget ?? Infinity);
      s.limits = { ...requested };
      if (s.limits.diet === "nonveg") delete s.limits.diet;
      s.retryDiet =
        retry && !food && !rules.budget
          ? retry
          : "suggest non veg " + (food ?? "") + " up to ₹" + cap;
      return reply(
        "clarify",
        "Your saved diet is " +
          (
            {
              veg: "vegetarian",
              jain: "Jain",
              eggetarian: "eggetarian",
            } as Record<string, string>
          )[user.profile.diet] +
          ". Switch your saved diet to non-veg to compare " +
          (food || "non-veg") +
          " options up to ₹" +
          cap +
          "? Your cart will stay as it is.",
        { retryDiet: s.retryDiet },
      );
    }
    if (
      wantsMeat &&
      cart.items.length === 0 &&
      s.limits?.diet &&
      s.limits.diet !== "nonveg"
    ) {
      if (retry) delete s.limits.diet;
      else
        return ask(
          "Your earlier request excludes meat. Clear the cart to start over with non-veg options?",
        );
    }
    if (
      (rules.budget != null && rules.budget < 1) ||
      (rules.maxEta != null && rules.maxEta < 1)
    )
      return ask("What positive budget and delivery time should I use?");
    if (s.limits?.allergens?.includes("unverified"))
      return reply(
        "refuse",
        "I cannot verify your restriction. Clear the cart to reset this request.",
      );
    if (
      !refine &&
      !separateMeal &&
      cart.items.length &&
      (rules.allergens?.length || rules.diet || rules.budget || rules.maxEta)
    ) {
      const restrictions = {
        allergens: rules.allergens,
        diet: rules.diet,
        budget: rules.budget,
        maxEta: rules.maxEta,
      };
      s.limits = tighten(
        s.limits || {},
        JSON.parse(JSON.stringify(restrictions)),
      );
      const checked = await tool("add_to_cart", {
        action: "restrict",
        constraints: restrictions,
      });
      if (checked.blocked && !/swap|replace/.test(text))
        return reply(
          "refuse",
          checked.blocked +
            " Remove the item or clear the cart before ordering.",
        );
    }
    if (/\b(don.t|do not|never|mat karo|mat karna)\b/.test(text))
      return reply("declined", "I did not place an order or add anything.");
    // Consent with a condition is a new request. Never infer approval or a new dish.
    if (
      /^(yes|haan|confirm|sure|okay|ok)\b/.test(text) &&
      !(!pending && s.choice && /\b(?:buy|add|order)\b/.test(text))
    ) {
      if (
        pending &&
        cart.items.length &&
        (rules.budget || rules.maxEta) &&
        !food &&
        !quantity &&
        !restaurant &&
        !/\b(cancel|stop|wait|hold|change|swap|instead)\b/.test(text)
      )
        return await show();
      return ask("I haven't placed an order. What would you like to change?");
    }
    const alternatives = text
      .split(/\s+(?:or|ya)\s+/)
      .map((part) => interpret(part).food)
      .filter(Boolean);
    if (new Set(alternatives).size > 1) {
      s.options = [...new Set(alternatives)] as string[];
      s.limits = tighten(s.limits || {}, rules);
      s.choice = null;
      return ask(
        "Which would you prefer, " +
          [...new Set(alternatives)].join(" or ") +
          "?",
      );
    }
    if (
      /^(?:only |actually |my )?(?:budget|under |below |at most |within |no more than )/.test(
        text,
      ) &&
      cart.items.length &&
      !food &&
      !restaurant &&
      !quantity &&
      (rules.budget || rules.maxEta)
    )
      return await show();
    if (
      /^(?:(?:please|plz|can you|i'm|im|ok|okay)[,\s]+)*(?:view cart|show (?:my )?cart|cart|(?:(?:go|proceed|ready)\s+to\s+)?checkout(?:\s+(?:now|karo))?|review(?: my| the)? order|preview(?: my| the)? order|(?:place|complete|finish|confirm|submit|finalize)(?: my| the)? order|order (?:now|place karo)|bill banao|lock it in)[.!? ]*$/.test(
        text,
      )
    )
      return cart.items.length
        ? await show()
        : s.choice && s.choice.replaceVersion == null && /order now|place|finish|submit|finalize|checkout|lock it in|bill banao/.test(text)
          ? await (async () => {
              const d = s.choice,
                n = quantity ?? s.quantity ?? 1;
              await tool("add_to_cart", {
                dish_id: d.id,
                quantity: n,
                constraints: s.limits,
              });
              s.choice = null;
              return await show();
            })()
          : reply(
              "clarify",
              "Your cart is empty right now — pick a dish first and I’ll open order review so you can place it in one tap!",
              {
                followUps: [
                  { label: "Suggest a meal", prompt: "Suggest a meal" },
                  { label: "Quick snack", prompt: "Suggest a quick snack" },
                  { label: "Browse menus", prompt: "Browse restaurants" },
                ],
              },
            );
    if (
      (quantity !== undefined && (quantity < 1 || quantity > 99)) ||
      (rules.budget !== undefined && rules.budget < 1)
    )
      return ask("What quantity and positive budget should I use?");
    const inquiry =
      /\b(how much|how long|what would|kitna|kitni|price|cost|total|altogether|rate|daam|show my bill|cart me(?:in)? kya hai)\b/.test(
        text,
      );
    if (
      !food &&
      !restaurant &&
      !healthAlternative &&
      (!quantity || (inquiry && s.choice && !cart.items.length)) &&
      (inquiry || (s.choice && rules.maxEta && /\b(it|that|this)\b/.test(text)))
    ) {
      if (cart.items.length) return reply("cart", review(cart));
      if (!s.choice)
        return reply("cart", hi ? "Cart khaali hai." : "Your cart is empty.");
      const d = s.choice,
        n = quantity ?? s.quantity ?? 1;
      s.quantity = n;
      s.limits = tighten(s.limits || {}, rules);
      if (
        d.eta > (s.limits.maxEta ?? Infinity) ||
        d.price * n > Math.min(user.profile.budget, s.limits.budget ?? Infinity)
      ) {
        s.choice = null;
        return reply(
          "refuse",
          "That suggestion costs ₹" +
            d.price * n +
            " and takes " +
            d.eta +
            " min. It doesn't meet your new limit. Nothing added.",
        );
      }
      return reply(
        "suggest",
        n +
          " × " +
          d.name +
          " · ₹" +
          d.price * n +
          " · " +
          d.eta +
          " min. Add to cart?",
        { choice: true, dishName: d.name },
      );
    }
    const replaceMeal =
      /^replace (?:my |the )?cart with (?:this|that|it)[.! ]*$/.test(text);
    const cleanedAccept = text
      .replace(
        /^(?:like|okay|ok|alright|sure|yeah|yes|please|plz|can you|could you|just)[,\s]+/,
        "",
      )
      .trim();
    const pluralTwo =
      /\b(?:those|these)\s+2\b|\bboth\b|\b2\s+(?:of\s+)?(?:those|these|them)\b/.test(
        cleanedAccept,
      );
    const acceptQtyMatch = cleanedAccept.match(
      /^(?:add|put|order)\s+(?:those|these)?\s*(\d+|two|one|three)\s*(?:of\s+(?:those|these|them|it|that))?\s*(?:(?:in|into|to)\s+(?:my |the )?cart)?[.!? ]*$/,
    );
    const acceptChoice =
      /^(?:(?:add (?:it|this|that(?: one)?|those(?:\s+\d+)?|these(?:\s+\d+)?|both|2\s+of\s+(?:those|these|them)|the last suggestion)(?:\s+(?:in|into|to)\s+(?:my |the )?(?:cart|bag))?|include (?:it|this|that(?: one)?)(?:\s+(?:in|into|to)\s+(?:my |the )?(?:order|cart|bag))?|order (?:it|this|that(?: one)?|those(?:\s+\d+)?|both)|buy (?:it|this|that(?: one)?)|place (?:an )?order for (?:it|this|that)|(?:put|pop) (?:it|this|that|those(?:\s+\d+)?|these(?:\s+\d+)?|both) (?:in|into) (?:the |my )?(?:cart|bag)|i'll (?:take|have) (?:it|that|those(?:\s+\d+)?|both)(?: one)?|go with that suggestion)|(?:yeh?|yehi|wahi|wohi|woh|isi ko|isko|dono)(?: wala| dono)? (?:add (?:karo|kar do|karna)|(?:cart me(?:in)? )?daal do|mangwa do))(?: please)?[.!? ]*$/.test(
        cleanedAccept,
      ) || !!acceptQtyMatch;
    if (replaceMeal || acceptChoice) {
      if (!s.choice) {
        return reply(
          "clarify",
          pluralTwo
            ? "I don’t have those 2 dishes pulled up right now — tell me which dishes you’d like (for example, **2 × Paneer Butter Masala** or ask me for suggestions first), and I’ll check your cart and budget!"
            : "Which dish would you like me to add? Tell me a dish name or ask for a suggestion first!",
          {
            followUps: [
              { label: "Suggest a meal", prompt: "Suggest a meal" },
              { label: "Review cart", prompt: "Review order" },
            ],
          },
        );
      }
      if (replaceMeal && s.choice.replaceVersion == null)
        return ask("Which dish should replace your cart?");
      if (s.choice.replaceVersion != null && !replaceMeal)
        return reply(
          "clarify",
          "This is a separate meal. Replace your existing cart with " +
            s.choice.name +
            "?",
          { choice: true, replace: true },
        );
      if (pluralTwo && (s.picks?.length ?? 0) >= 2 && s.picks) {
        const p1 = s.picks[0];
        const p2 = s.picks[1];
        const samePlace = p1.restaurant_id === p2.restaurant_id;
        return reply(
          "clarify",
          samePlace
            ? "Just to be sure — do you mean **2 × " +
                s.choice.name +
                "** (₹" +
                s.choice.price * 2 +
                "), or **1 × " +
                p1.name +
                "** plus **1 × " +
                p2.name +
                "** (₹" +
                (p1.price + p2.price) +
                ")?"
            : "Orders are from one restaurant at a time — **" +
                p1.name +
                "** is from **" +
                p1.restaurant +
                "** (₹" +
                p1.price +
                ") and **" +
                p2.name +
                "** is from **" +
                p2.restaurant +
                "** (₹" +
                p2.price +
                "). Would you like **2 × " +
                s.choice.name +
                "** or one of the two picks?",
          {
            choice: true,
            followUps: [
              {
                label: "2 × " + s.choice.name.split(" (")[0],
                prompt: "Order 2 " + s.choice.name,
              },
              { label: "Pick 1", prompt: "Show pick 1" },
              { label: "Pick 2", prompt: "Show pick 2" },
            ],
          },
        );
      }
      if (/^dono /.test(text) && s.quantity !== 2)
        return ask("Which two items do you mean?");
      const explicitQty = acceptQtyMatch
        ? acceptQtyMatch[1] === "two"
          ? 2
          : acceptQtyMatch[1] === "three"
            ? 3
            : acceptQtyMatch[1] === "one"
              ? 1
              : Number(acceptQtyMatch[1])
        : undefined;
      const finalQty =
        explicitQty && explicitQty > 0 && explicitQty <= 99
          ? explicitQty
          : (s.quantity ?? 1);
      const cap = Math.min(user.profile.budget, s.limits?.budget ?? Infinity);
      if (s.choice.price * finalQty > cap) {
        return reply(
          "refuse",
          "**" +
            finalQty +
            " × " +
            s.choice.name +
            "** would be **₹" +
            s.choice.price * finalQty +
            "**, which is **₹" +
            (s.choice.price * finalQty - cap) +
            " over your ₹" +
            cap +
            " limit**. Want to add just **1 × " +
            s.choice.name +
            "** (₹" +
            s.choice.price +
            ") instead?",
          {
            choice: true,
            followUps: [
              { label: "Add 1 instead", prompt: "Add it" },
              { label: "Something cheaper", prompt: "Something cheaper" },
            ],
          },
        );
      }
      await tool("add_to_cart", {
        ...(replaceMeal
          ? { action: "replace_cart", version: s.choice.replaceVersion }
          : {}),
        dish_id: s.choice.id,
        quantity: finalQty,
        constraints: s.limits,
      });
      s.choice = null;
      return await show();
    }
    const cheaper = /\b(cheaper|less expensive|sasta|sasti)\b/.test(text);
    const swap =
      !refine &&
      !separateMeal &&
      /\b(swap|replace|instead|less spicy|milder|kam teekha|kam spicy|cheaper|less expensive|sasta|sasti)\b/.test(
        text,
      ) &&
      cart.items.length > 0;
    const adjustment = text.match(
      /^(increase|decrease|reduce|remove|subtract)\s+(?:.*?\bby\s+)?(\d+|one|two|three|four|five|six|ten)\b/,
    );
    const scale = /^(double|triple|halve)(?:\s|$)/.test(text);
    const delta = adjustment
      ? (interpret(adjustment[2]).quantity ?? 0) *
        (adjustment[1] === "increase" ? 1 : -1)
      : /\b(one more|one extra|add one extra|another one|ek aur|increase by one)\b/.test(text)
        ? 1
        : /\b(one less|one fewer|minus one|drop one|take off 1|take one off|remove one|decrease by one|ek kam|ek ghata)\b/.test(
              text,
            )
          ? -1
          : 0;
    const editCount =
      scale ||
      !!delta ||
      (quantity !== undefined &&
        !food &&
        !restaurant &&
        !swap &&
        !inquiry &&
        !/\b(suggest|find|recommend|meal|lunch|dinner|breakfast|snack|khana|dikhao)\b/.test(
          text,
        ));
    const target = swap ? text.split(/\b(?:with|for|to)\b/)[0] : text;
    const named = interpret(target).food;
    const exact = cart.items.filter((d: any) =>
      target.includes(d.name.toLowerCase()),
    );
    const matching = exact.length
      ? exact
      : named
        ? cart.items.filter((d: any) => d.name.toLowerCase().includes(named))
        : cart.items;
    const previous = matching.length === 1 ? matching[0] : undefined;
    if (editCount || /^(remove|delete)\b/.test(text)) {
      if (
        !cart.items.length &&
        s.choice &&
        editCount &&
        !delta &&
        quantity != null
      ) {
        const constraints = tighten(s.limits || {}, rules);
        await tool("add_to_cart", {
          dish_id: s.choice.id,
          quantity,
          constraints,
        });
        s.limits = constraints;
        s.choice = null;
        return await show();
      }
      if (!previous)
        return ask(
          cart.items.length
            ? "Which item should I change?"
            : "Which dish should I add?",
        );
      if (rules.allergens?.length || rules.diet || rules.budget || rules.maxEta)
        return ask(
          "Please clear the cart first so I can apply the new restrictions to every dish. What should I find?",
        );
      const next = scale
        ? previous.quantity *
          (text.startsWith("halve") ? 0.5 : text.startsWith("triple") ? 3 : 2)
        : delta
          ? previous.quantity + delta
          : quantity;
      if (next != null && (!Number.isInteger(next) || next < 0))
        return ask(
          "There are " +
            previous.quantity +
            " portions. How many whole portions should remain?",
        );
      if (next != null && next > 99)
        return ask("How many portions would you like, up to 99?");
      const remove = next === 0 || (!delta && /^(remove|delete)/.test(text));
      const changed = await tool("add_to_cart", {
        action: remove ? "remove" : "set",
        dish_id: previous.id,
        ...(remove ? {} : { quantity: next }),
      });
      if (!changed.items.length) {
        s.limits = {};
        return reply("cleared", "Your cart is empty.");
      }
      return await show();
    }
    const usual = /\b(usual|again|last order|favourite|favorite)\b/.test(text);
    const asksBroadFood =
      /\b(food|khana|something to eat)\b/.test(text) &&
      !/\b(chinese|north indian|south indian|jain|street food|seafood|biryani|curry|curries|gravy|snack|snacks|tiffin|breakfast|brunch|lunch|dinner|dessert|sweet|mithai|salad|bowl|roll|wrap|thali|noodles|rice|fried|paratha|dosa|idli|vada|upma|chaat|pani puri|pav bhaji|vada pav|dabeli|bhel|khichdi|paneer|chicken|mutton|fish|prawn|crab|egg|dal|rogan josh|chole)\b/.test(
        text,
      ) &&
      !food &&
      !restaurant &&
      !prior &&
      !usual &&
      !cart.items.length &&
      !swap &&
      !rules.allergens?.length &&
      rules.budget == null &&
      rules.maxEta == null &&
      rules.minSpice == null &&
      rules.maxSpice == null &&
      quantity == null &&
      !/\b(order|add|bring|cheapest|fastest|quickest|top(?:[- ]rated)?|highest[- ]rated|best[- ]rated)\b/.test(
        text,
      );
    if (asksBroadFood) {
      const nonVegMode = wantsMeat || user.profile.diet === "nonveg";
      const lightMode = healthRequest && !preferProtein;
      s.pendingStyle = {
        preferProtein,
        light: lightMode,
        diet: wantsMeat ? "nonveg" : rules.diet === "veg" ? "veg" : undefined,
      };
      s.choice = null;
      const { restaurants: available } = await tool("search_restaurants", {
        ...(wantsMeat ? { exactType: "nonveg" } : {}),
        ...tighten(s.limits || {}, rules),
        q: "",
        quantity: 1,
      });
      const openCuisines = new Set(available.map((r: any) => r.cuisine));
      const candidates: { label: string; prompt: string; word: string }[] = [];
      if (openCuisines.has("North Indian"))
        candidates.push({
          label: "Curry",
          prompt: "curry",
          word: "**curry**",
        });
      if (openCuisines.has("Biryani"))
        candidates.push({
          label: "Biryani",
          prompt: "biryani",
          word: "**biryani**",
        });
      if (openCuisines.has("Healthy"))
        candidates.push({
          label: nonVegMode ? "Bowl / Salad" : "Salad / Bowl",
          prompt: nonVegMode ? "bowl" : "salad",
          word: "**bowl/salad**",
        });
      if (openCuisines.has("Seafood"))
        candidates.push({
          label: "Seafood",
          prompt: "seafood",
          word: "**seafood**",
        });
      if (openCuisines.has("Chinese"))
        candidates.push({
          label: "Chinese",
          prompt: "chinese",
          word: "**Chinese**",
        });
      if (openCuisines.has("Street Food"))
        candidates.push({
          label: nonVegMode ? "Snack / Roll" : "Snack",
          prompt: nonVegMode ? "roll" : "snack",
          word: nonVegMode ? "**snack/roll**" : "**snack**",
        });
      if (!nonVegMode && openCuisines.has("South Indian"))
        candidates.push({
          label: "Tiffin / Dosa",
          prompt: "tiffin",
          word: "**tiffin/dosa**",
        });
      if (!preferProtein && openCuisines.has("Desserts"))
        candidates.push({
          label: "Sweet / Dessert",
          prompt: "dessert",
          word: "**sweet/dessert**",
        });
      const styleChips = candidates
        .slice(0, 5)
        .map(({ label, prompt }) => ({ label, prompt }));
      const optionWords = candidates.slice(0, 5).map((c) => c.word);
      const listText =
        optionWords.length > 1
          ? optionWords.slice(0, -1).join(", ") +
            ", or " +
            optionWords.at(-1)
          : optionWords[0] || "**curry**, **snack**, or **biryani**";
      const descriptor = [
        preferProtein ? "high-protein" : lightMode ? "light" : undefined,
        wantsMeat ? "non-veg" : rules.diet === "veg" ? "veg" : undefined,
      ]
        .filter(Boolean)
        .join(" ");
      const stylePrompt =
        hi && !descriptor
          ? "Bilkul! Kis type ka khana pasand karenge — " + listText + "?"
          : "I’d love to help find a great " +
            (descriptor ? "**" + descriptor + "** " : "") +
            "option! What type of food are you in the mood for — " +
            listText +
            "?";
      return reply("clarify", stylePrompt, {
        followUps: styleChips.length
          ? styleChips
          : [
              { label: "Curry", prompt: "curry" },
              { label: "Snack", prompt: "snack" },
              { label: "Sweet / Dessert", prompt: "dessert" },
            ],
      });
    }
    if (styleReply) delete s.pendingStyle;
    const directDessertOrder =
      /^a\s+dessert\s+under\s+\d+/.test(text) ||
      /\b(order|add|bring|get me)\b/.test(text);
    const textWithoutRestaurant = restaurant
      ? text.replace(restaurant.toLowerCase(), " ")
      : text;
    const sweetRequest =
      !(food && !/\b(sweet|dessert|mithai|meetha)\b/i.test(food)) &&
      /\b(sweet|sweets|dessert|desserts|mithai|meetha)\b/.test(
        textWithoutRestaurant,
      ) &&
      !/\b(no|not|without|avoid|nahi)\s+(?:sweet|dessert|mithai)\b/.test(
        textWithoutRestaurant,
      );
    const tiffinRequest =
      !streetSnack &&
      /\btiffin\b/.test(text) &&
      !/\b(?:not|no|skip|avoid|nahi)\s+(?:the\s+|a\s+)?tiffin\b|\btiffin\s+nahi\b/.test(
        text,
      );
    const suggest =
      styleReply ||
      tiffinRequest ||
      (sweetRequest && !directDessertOrder) ||
      /^dish[?!. ]*$/.test(text) ||
      separateMeal ||
      streetSnack ||
      browse ||
      !!refine ||
      healthRequest ||
      another ||
      inquiry ||
      /\b(find|how about|dikhao|milega|kya mil|kya hai)\b/.test(text) ||
      (wantsMeat &&
        !(meatDish && quantity !== undefined) &&
        !/\b(order|add|get me|bring)\b/.test(text)) ||
      /^(what|which|where|can you recommend|can i get|do you have|is there)\b/.test(
        text,
      ) ||
      /\b(suggest|recommend|recommendation|ideas|options|show me|suggestions)\b/.test(
        text,
      );
    if (
      !swap &&
      !usual &&
      !suggest &&
      !restaurant &&
      !food &&
      !rules.diet &&
      !rules.minSpice &&
      rules.maxSpice === undefined &&
      !rules.budget &&
      !rules.maxEta &&
      !/\b(meal|dinner|breakfast|lunch|snack|light|halka|sweet|hungry|bhook|khana|crunchy|comfort|refreshing|protein|tangy|cheapest|fastest|quickest)\b/.test(
        text,
      )
    ) {
      s.limits = tighten(s.limits || {}, rules);
      return ask(
        hi
          ? "Kya khana pasand karenge? Koi dish, spice level, ya budget bataiye!"
          : "Which dish or cuisine are you in the mood for? Share a craving, spice level, or budget and I’ll find great picks!",
      );
    }
    if (swap && !previous) return ask("Which cart item should I replace?");
    if (swap && /\b(less spicy|milder|kam (?:teekha|spicy))\b/.test(text)) {
      if (previous.spice_level === 0)
        return ask(
          "That item already has zero spice. Would you like a different dish?",
        );
      rules.maxSpice = Math.min(rules.maxSpice ?? 5, previous.spice_level - 1);
    }
    const combined = tighten(s.limits || {}, rules);
    if ((swap && rules.maxSpice != null) || milderPick)
      delete combined.minSpice;
    const keepPick = () => {
      s.choice = prior;
      s.picks = previousPicks;
      s.limits = oldLimits;
      return reply(
        "suggest",
        "I checked, and there isn’t a " +
          (cheaperPick ? "cheaper" : quickerPick ? "faster" : "milder") +
          " option that fits all your limits — so I kept **" +
          prior.name +
          "** for you! Want to tweak your budget or try another cuisine?",
        { choice: true, replace: prior.replaceVersion != null, kept: true },
      );
    };
    const oldLimits = s.limits;
    if (
      (milderPick && prior.spice_level <= 0) ||
      (cheaperPick && prior.price <= 1) ||
      (quickerPick && prior.eta <= 1)
    )
      return keepPick();

    s.limits = combined;
    s.choice = null;
    const n =
      quantity ?? (swap ? previous.quantity : prior ? (s.quantity ?? 1) : 1);
    const swapFood = swap
      ? interpret(text.replace(/^.*?\b(?:with|for|to)\b/, "")).food
      : undefined;
    const query =
      (swap && swapFood) ||
      food ||
      (sweetRequest
        ? "dessert"
        : tiffinRequest
          ? "south indian"
          : styleReply && /\bchinese\b/.test(text)
            ? wantsMeat || user.profile.diet === "nonveg"
              ? "kung pao chicken"
              : "chinese"
            : undefined);
    // A named replacement keeps the kitchen unless the customer names a different one.
    if (swap && swapFood && !restaurant && /\b(?:with|to|for)\b/.test(text))
      restaurant = previous.restaurant.toLowerCase();
    const history = await commerceService(db).list(user.id);
    const last = history.find((o: any) => o.status !== "CANCELLED")?.items[0];
    if (usual && !last)
      return ask("No previous order yet. Which dish would you like to try?");
    const term = restaurant || (usual ? last.name : query) || "";
    if (
      /\b(pizza|pizzas|sushi|burger|burgers|tacos?|pasta|lasagna|shawarma|sandwich|ramen|milkshake)\b/.test(
        text,
      )
    )
      return reply(
        "refuse",
        "Ah, we don’t have that on the menu here in " +
          user.profile.city +
          " right now! Want me to suggest a popular dish within your ₹" +
          user.profile.budget +
          " budget instead?",
        {
          followUps: [
            { label: "Suggest a meal", prompt: "Suggest a meal" },
            { label: "Something spicy", prompt: "Suggest spicy veg under ₹300" },
            { label: "Quick snack", prompt: "Suggest a quick snack" },
          ],
        },
      );
    const flags = {
      ...(wantsMeat ? { exactType: "nonveg" } : {}),
      ...combined,
      q: term,
      quantity: n,
      ...(cheaperPick ? { maxPrice: prior.price - 1 } : {}),
      ...(milderPick
        ? { maxSpice: Math.min(combined.maxSpice ?? 5, prior.spice_level - 1) }
        : {}),
      ...(quickerPick
        ? { maxEta: Math.min(combined.maxEta ?? Infinity, prior.eta - 1) }
        : {}),
      ...(swap && cheaper ? { maxPrice: previous.price - 1 } : {}),
    };
    const { restaurants } = await tool("search_restaurants", flags);
    const savoryMeal =
      !query &&
      !usual &&
      !/\b(sweet|desserts?|mithai)\b/.test(text) &&
      (/\b(breakfast|brunch|lunch|dinner|meal|khana)\b/.test(text) ||
        !!(prior && s.search?.savoryMeal));
    const snack = /\bsnack\b/.test(text);
    const options = restaurants
      .filter((r: any) => !streetSnack || r.cuisine === "Street Food")
      .filter(
        (r: any) =>
          (!sweetRequest && query !== "dessert") || r.cuisine === "Desserts",
      )
      .filter((r: any) => !savoryMeal || r.cuisine !== "Desserts")
      .filter((r: any) =>
        restaurant ? r.name.toLowerCase() === restaurant : true,
      )
      .filter(
        (r: any) =>
          separateMeal ||
          !cart.items.length ||
          (swap && cart.items.length === 1) ||
          cart.items[0].restaurant_id === r.id,
      );
    const refuse = async () => {
      if (query && /\bbiryani\b/.test(query) && !prior)
        return reply(
          "refuse",
          "I couldn’t find " +
            query +
            " in " +
            user.profile.city +
            " matching your diet, budget and delivery limits right now. Feel free to switch cities or ask for another dish — I’d love to help!",
        );
      const unlistedSide = text.match(
        /\b(pulka|phulka|roti|rotis|chapati|chapathi|chappati|naan|kulcha|bhakri|raita|papad)\b/,
      )?.[1];
      if (
        !streetSnack &&
        (inquiry || n > 1 || !!unlistedSide) &&
        (query || restaurant || cart.items.length === 1)
      ) {
        const quoteCap = Math.min(
          user.profile.budget,
          combined.budget ?? Infinity,
        );
        const quoteFlags: any = {
          ...(wantsMeat ? { exactType: "nonveg" } : {}),
          ...(combined.diet ? { diet: combined.diet } : {}),
          ...(combined.allergens?.length
            ? { allergens: combined.allergens }
            : {}),
          q: query || restaurant || cart.items[0]?.name || "",
          quantity: 1,
        };
        const { restaurants: quotePlaces } = await tool(
          "search_restaurants",
          quoteFlags,
        );
        const matchPlace =
          (cart.items.length
            ? quotePlaces.find((r: any) => r.id === cart.items[0].restaurant_id)
            : undefined) ?? quotePlaces[0];
        if (matchPlace) {
          const { dishes: quoteItems = [] } = await tool("get_menu", {
            restaurant_id: matchPlace.id,
            ...(wantsMeat ? { exactType: "nonveg" } : {}),
            ...(combined.diet ? { diet: combined.diet } : {}),
          });
          const qWords = (query || "")
            .toLowerCase()
            .split(/\s+/)
            .filter(Boolean);
          const matchedDish =
            (cart.items.length
              ? quoteItems.find(
                  (d: any) =>
                    d.id === cart.items[0].id ||
                    (qWords.length &&
                      qWords.every((w: string) =>
                        d.name.toLowerCase().includes(w),
                      )),
                )
              : undefined) ??
            quoteItems.find(
              (d: any) =>
                qWords.length &&
                qWords.every((w: string) => d.name.toLowerCase().includes(w)),
            ) ??
            quoteItems[0];
          if (matchedDish) {
            const matchedQty =
              n > 1
                ? n
                : Number(
                    text.match(
                      /\b([1-9])\s+(?:plates?|servings?|bowls?|orders?)?\s*(?:of\s+)?(?:paneer|panner|butter|chicken|mutton|egg|dosa|idli|biryani|dal|chole|paratha|noodles|rice|manchurian|khichdi|pav|puri|dabeli|roll|curry)\b/i,
                    )?.[1],
                  ) || n;
            const total = matchedDish.price * matchedQty;
            const over = total - quoteCap;
            const sideName = unlistedSide
              ? unlistedSide.replace(/^pulka$/, "phulka")
              : undefined;
            const lines = [
              (hi ? "Check kiya! **" : "Just checked **") +
                matchPlace.name +
                "** for you — **" +
                matchedQty +
                " × " +
                matchedDish.name +
                "** comes to **₹" +
                total +
                "** (₹" +
                matchedDish.price +
                " each)" +
                (over > 0
                  ? ", which is **₹" +
                    over +
                    " over your ₹" +
                    quoteCap +
                    " limit**."
                  : " — right inside your ₹" + quoteCap + " limit!"),
              ...(sideName
                ? [
                    "- Heads up: **" +
                      sideName +
                      "** isn’t on the menu here right now, so I only priced the dish.",
                  ]
                : []),
              over > 0 && matchedDish.price <= quoteCap
                ? "Want to keep **1 × " +
                  matchedDish.name +
                  "** (₹" +
                  matchedDish.price +
                  "), check a cheaper option, or update your budget?"
                : over > 0
                  ? "Want to check a more budget-friendly pick or update your budget?"
                  : "Want me to add it or adjust the quantity?",
            ];
            return reply("refuse", lines.join("\n"), {
              followUps: [
                ...(matchedDish.price <= quoteCap && matchedQty > 1
                  ? [
                      {
                        label: "Keep 1 serving",
                        prompt: "Order 1 " + matchedDish.name,
                      },
                    ]
                  : []),
                {
                  label: "Something cheaper",
                  prompt: "Suggest a cheaper veg dish under ₹300",
                },
                { label: "Review cart", prompt: "Review order" },
              ],
            });
          }
        }
      }
      if (
        cart.items.length > 0 &&
        !separateMeal &&
        !healthRequest &&
        !refine &&
        (query || snack || streetSnack || sweetRequest)
      ) {
        const cartRest = cart.items[0].restaurant;
        const altQuery =
          query ||
          (sweetRequest
            ? "dessert"
            : snack || streetSnack
              ? "street food"
              : "");
        if (altQuery) {
          const { restaurants: altPlaces } = await tool("search_restaurants", {
            ...(wantsMeat ? { exactType: "nonveg" } : {}),
            ...(combined.diet ? { diet: combined.diet } : {}),
            ...(combined.allergens?.length
              ? { allergens: combined.allergens }
              : {}),
            q: altQuery,
            quantity: 1,
          });
          const otherPlace = altPlaces.find(
            (r: any) => r.id !== cart.items[0].restaurant_id,
          );
          if (otherPlace) {
            const { dishes: otherMenu = [] } = await tool("get_menu", {
              restaurant_id: otherPlace.id,
              ...(wantsMeat ? { exactType: "nonveg" } : {}),
              ...(combined.diet ? { diet: combined.diet } : {}),
              ...(combined.allergens?.length
                ? { allergens: combined.allergens }
                : {}),
            });
            const altDish =
              otherMenu.find((d: any) => matchesFood(d.name, altQuery)) ??
              otherMenu[0];
            if (altDish) {
              const wantedLabel =
                altQuery === "dessert"
                  ? "desserts"
                  : altQuery === "street food"
                    ? "snacks"
                    : altDish.name;
              const cartItem = cart.items[0];
              return reply(
                "refuse",
                "Your cart currently has **" +
                  cartItem.quantity +
                  " × " +
                  cartItem.name +
                  "** from **" +
                  cartRest +
                  "** (₹" +
                  cart.total +
                  "), which doesn’t serve **" +
                  wantedLabel +
                  "** within your limits.\n- Good news: **" +
                  altDish.name +
                  "** is available at **" +
                  otherPlace.name +
                  "** for **₹" +
                  altDish.price +
                  "**!\nOrders are from one restaurant at a time — want to clear your cart to switch, or review your current order?",
                {
                  followUps: [
                    { label: "Review ₹" + cart.total, prompt: "Review order" },
                    {
                      label: "Start fresh",
                      prompt: "Start a new chat and clear cart",
                    },
                  ],
                },
              );
            }
          }
        }
      }
      if (healthRequest) {
        s.choice = prior;
        s.picks = previousPicks;
        s.limits = oldLimits;
        const target = nutritionBaseline
          ? preferProtein
            ? "a higher-protein alternative"
            : "a lower-calorie alternative"
          : "a dish with a nutrition estimate";
        return reply(
          prior ? "suggest" : "refuse",
          "I couldn’t find " +
            target +
            " within your budget and preferences right now. Want to widen the budget or try a different style?",
          {
            choice: !!prior,
            replace: prior?.replaceVersion != null,
            kept: !!prior,
          },
        );
      }
      return refine
        ? keepPick()
        : reply(
            "refuse",
            streetSnack
              ? "I couldn’t find a street snack matching your current limits — want to try a quick South Indian or North Indian pick instead?"
              : (hi
                  ? "Is request ka match nahi mila. "
                  : "No eligible match for " +
                    (term || "that request") +
                    ". ") +
                  (restaurant &&
                  cart.items.length &&
                  cart.items[0].restaurant.toLowerCase() !== restaurant
                    ? "Your cart is currently from **" +
                      cart.items[0].restaurant +
                      "** — clear it first if you’d like to switch restaurants!"
                    : restaurant
                      ? "Double-check the restaurant name, or ask me for options nearby!"
                      : cart.items.length
                        ? "Check the cart restaurant, budget, and restrictions — I’m happy to find a lighter or cheaper pick."
                        : "I kept your diet, allergy, budget and delivery limits safe. Want to try a different dish or cuisine?"),
          );
    };
    if (!options.length) return await refuse();
    const meal =
      sweetRequest || query === "dessert"
        ? "dessert"
        : (text.match(/\b(breakfast|brunch|lunch|dinner|snack)\b/)?.[1] ??
          (/\b(tonight|raat)\b/.test(text) ? "dinner" : undefined) ??
          (prior ? s.search?.meal : undefined) ??
          timeContext());
    const variant =
      (query && text.match(/\b(large|regular|special|combo)\b/)?.[1]) ||
      (prior && !healthAlternative ? s.search?.variant : undefined);
    const light =
      (healthRequest && !preferProtein) ||
      /\b(light|lighter|halka|halki|low[ -]calorie|low[- ]cal|calorie\s+deficit|cutting|weight\s+loss)\b/.test(
        text,
      );
    const wantsFullMeal =
      !snack &&
      !streetSnack &&
      !query &&
      /\b(meal|lunch|dinner|khana)\b/.test(text) &&
      !/\b(breakfast|brunch|tiffin|idli|dosa|upma|vada|paratha|chaat|snack|sweet|dessert)\b/.test(
        text,
      ) &&
      !light;
    const isTiffinOrSnack = (name: string) =>
      /\b(idli|dosa|upma|medu vada|vada pav|pani puri|dabeli|bhel puri|sprouts chaat|aloo paratha|chikki|custard|gulab jamun|brownie|rasmalai|lemon rice|jeera rice)\b/i.test(
        name,
      );
    const isFullMealDish = (name: string) =>
      /\b(thali|biryani|dal makhani|paneer butter masala|kadai paneer|chole bhature|butter chicken|rogan josh|chettinad chicken|kung pao chicken|chilli paneer|khichdi|grilled chicken bowl|paneer tikka salad|quinoa salad|hakka noodles|fried rice|fish fry|prawn curry|crab masala|kathi roll)\b/i.test(
        name,
      );
    const preference = usual
      ? last.name
      : text +
        " " +
        meal +
        (preferProtein
          ? " high protein meal chicken paneer dal thali bowl"
          : light
            ? " light meal healthy salad steamed idli"
            : wantsFullMeal
              ? " main course dinner lunch thali biryani paneer curry bowl"
              : "");
    async function score(labels: string[]) {
      try {
        const scores = await rank(preference, labels);
        model = true;
        return scores;
      } catch {
        return labels.map(() => 0);
      }
    }
    const scores = await score(
      options.map((r: any) => r.cuisine + " restaurant"),
    );
    const ranked = options
      .map((r: any, i: number) => ({
        ...r,
        score:
          scores[i] +
          (snack &&
          ["Street Food", "Healthy", "South Indian"].includes(r.cuisine)
            ? 0.5
            : 0) +
          (preferProtein &&
          ["Healthy", "North Indian", "Biryani", "Seafood", "Chinese"].includes(
            r.cuisine,
          )
            ? r.cuisine === "Healthy"
              ? 0.65
              : 0.45
            : 0) +
          (light && ["Healthy", "South Indian"].includes(r.cuisine)
            ? 0.35
            : 0) +
          (wantsFullMeal &&
          !preferProtein &&
          ["North Indian", "Biryani", "Healthy", "Chinese", "Seafood"].includes(
            r.cuisine,
          )
            ? 0.45
            : 0) +
          (wantsFullMeal &&
          ["South Indian", "Street Food", "Desserts"].includes(r.cuisine)
            ? -0.3
            : 0) +
          r.rating * 0.06 -
          r.minEta * 0.002 +
          (r.id === last?.restaurant_id?.toString() ? 0.08 : 0),
      }))
      .sort((a: any, b: any) => b.score - a.score);
    const candidates: any[] = [];
    const cheapest =
      cheaperPick ||
      cheaper ||
      /\b(cheapest|lowest price|least expensive)\b/.test(text);
    const fastest = quickerPick || /\b(fastest|quickest|soonest)\b/.test(text);
    const topRated =
      /\b(top(?:[- ]rated)?|highest[- ]rated|best[- ]rated)\b/.test(text) &&
      (!!query ||
        /\b(dish|meal|dinner|lunch|breakfast|snack|food|option|one)\b/.test(
          text,
        ));
    if (cheapest || fastest || topRated)
      ranked.sort((a: any, b: any) =>
        cheapest
          ? a.minPrice - b.minPrice
          : fastest
            ? a.minEta - b.minEta
            : b.rating - a.rating,
      );
    const shortlist = ranked.slice(0, healthRequest ? 8 : wantsFullMeal ? 6 : 4);
    const goal = [
      meal,
      query,
      light ? "light" : "",
      combined.minSpice ? "spicy" : "",
      text.match(
        /\b(quick|fastest|cheapest|budget|sweet|healthy|mild|tangy|comfort|protein)\b/,
      )?.[0],
    ]
      .filter(Boolean)
      .join(" ");
    const pick = await select(
      goal,
      shortlist.slice(0, 4).map((r: any) => ({
        name: "get_menu" as const,
        args: { restaurant_id: r.id },
        label:
          r.id +
          " " +
          r.cuisine +
          " rating " +
          r.rating +
          " from INR " +
          r.minPrice +
          " ETA " +
          r.minEta +
          " min",
      })),
    );
    const first = shortlist.find((r: any) => r.id === pick.args.restaurant_id);
    for (const r of [
      first,
      ...shortlist.filter((item: any) => item !== first),
    ]) {
      const { dishes } = await tool(r === first ? pick.name : "get_menu", {
        ...flags,
        restaurant_id: r.id,
      });
      candidates.push(
        ...dishes.filter(
          (d: any) =>
            (!prior ||
              (d.id !== prior.id &&
                (d.name !== prior.name ||
                  d.restaurant_id !== prior.restaurant_id))) &&
            (!swap || d.id !== previous.id) &&
            (!usual || d.id === last.id) &&
            (!variant || d.name.toLowerCase().endsWith("(" + variant + ")")) &&
            (!query ||
              matchesFood(d.name, query) ||
              (!/\bbiryani\b/.test(query) &&
                r.cuisine.toLowerCase().includes(query))) &&
            d.price * n +
              (separateMeal ? 0 : cart.total) -
              (swap ? previous.price * previous.quantity : 0) <=
              Math.min(cart.budget, combined.budget ?? Infinity),
        ),
      );
      if (
        !cheapest &&
        !fastest &&
        !topRated &&
        !healthRequest &&
        !wantsFullMeal &&
        (suggest
          ? new Set(candidates.map((d) => d.name.split(" (")[0])).size >= 5
          : candidates.length >= 8 || (term && candidates.length))
      )
        break;
    }
    if (healthRequest) {
      const eligible = candidates.filter((dish) => {
        const estimate = portion(dish.name);
        return (
          estimate &&
          (!nutritionBaseline ||
            (preferProtein
              ? estimate.protein > nutritionBaseline.protein
              : estimate.kcal < nutritionBaseline.kcal))
        );
      });
      candidates.splice(0, candidates.length, ...eligible);
    }
    if (!candidates.length) return await refuse();
    const semantic = await score(
      candidates.map(
        (d) =>
          d.name.split(" (")[0] + " " + (d.spice_level >= 4 ? "spicy" : "mild"),
      ),
    );
    const matches = candidates
      .map((d, i) => ({
        ...d,
        score:
          semantic[i] +
          (healthRequest
            ? preferProtein
              ? (portion(d.name)?.protein ?? 0) * 0.14
              : -(portion(d.name)?.kcal ?? 0) / 360
            : 0) +
          (wantsFullMeal
            ? isFullMealDish(d.name)
              ? 0.55
              : isTiffinOrSnack(d.name)
                ? -0.85
                : 0
            : 0) +
          (snack &&
          /idli|vada|chaat|puri|dabeli|chikki|bhel|sprouts|salad/i.test(d.name)
            ? 0.65
            : 0) +
          ((sweetRequest || query === "dessert") &&
          /rasmalai|gulab jamun|fruit custard|chocolate brownie/i.test(d.name)
            ? 0.55
            : (sweetRequest || query === "dessert") &&
                /peanut chikki/i.test(d.name)
              ? -0.25
              : 0) +
          (tiffinRequest && /idli|dosa|upma|medu vada/i.test(d.name)
            ? 0.6
            : 0) +
          (light && /salad|sprouts|idli|upma|khichdi/i.test(d.name)
            ? 0.45
            : 0) +
          d.rating * 0.04 -
          d.eta * 0.001 +
          (d.id === last?.id?.toString() ? 0.13 : 0),
      }))
      .sort(
        (a, b) =>
          (cheapest
            ? a.price - b.price
            : fastest
              ? a.eta - b.eta
              : topRated
                ? b.rating - a.rating
                : 0) || b.score - a.score,
      );
    const best = matches[0];
    if (suggest || usual) {
      // Prefer distinct dishes, then use other kitchens when the query is specific.
      const picks = [best];
      for (const distinct of [true, false]) {
        for (const d of matches) {
          if (picks.length === 3) break;
          if (
            picks.some((p) =>
              distinct
                ? p.name.split(" (")[0] === d.name.split(" (")[0]
                : p.name.split(" (")[0] === d.name.split(" (")[0] &&
                  p.restaurant_id === d.restaurant_id,
            )
          )
            continue;
          picks.push(d);
        }
      }
      s.picks = picks;
      s.search = {
        food: query,
        restaurant,
        meat: wantsMeat,
        streetSnack,
        variant,
        meal,
        savoryMeal,
      };
      s.choice = {
        ...best,
        ...(separateMeal ? { replaceVersion: cart.version } : {}),
      };
      s.quantity = n;
      return reply(
        "suggest",
        (usual
          ? "Your usual, checked again"
          : hi
            ? "Meri suggestion"
            : (meal === "snack" ? "A snack" : "For " + meal) +
              " in " +
              user.profile.city) +
          ": " +
          n +
          " × " +
          best.name +
          (best.veg_type === "nonveg" ? " (non-veg)" : "") +
          " from " +
          best.restaurant +
          " · ₹" +
          best.price * n +
          " · " +
          best.eta +
          " min. " +
          (separateMeal
            ? "Your cart is unchanged. Replace it with this dish?"
            : hi
              ? "Cart mein add karein?"
              : "Say “add it” to review."),
        {
          choice: true,
          dishName: best.name,
          replace: !!separateMeal,
          healthNote: healthRequest
            ? healthSummary(
                best.name,
                nutritionBaseline || undefined,
                preferProtein,
                compareWithCart ? "the dish in your cart" : undefined,
              )
            : undefined,
          previousProtein:
            healthAlternative && /\bprotein\b/.test(text) && priorPortion && prior
              ? "The previous " + prior.name + " has an estimated " +
                priorPortion.protein + " g protein per " + priorPortion.size + ". "
              : undefined,
        },
      );
    }
    if (swap) {
      // A request to replace one item must not impose its spice ceiling on other lines.
      const replacementLimits = { ...combined };
      if (cart.items.length > 1) {
        delete replacementLimits.maxSpice;
        delete replacementLimits.minSpice;
      }
      await tool("add_to_cart", {
        action: "swap",
        dish_id: previous.id,
        replacement_id: best.id,
        quantity: n,
        constraints: replacementLimits,
      });
    } else
      await tool("add_to_cart", {
        dish_id: best.id,
        quantity: n,
        constraints: combined,
      });
    return await show();
  } catch (e) {
    if (e instanceof RuleError)
      return reply("refuse", e.message, { code: e.code });
    throw e;
  } finally {
    await client.close();
    await server.close();
  }
}

// Numeric comparisons always come from the exact variants shown in the menu.
export function compareMenu(
  menu: {
    name: string;
    price: number;
    eta: number;
    spice_level: number;
    rating?: number;
  }[],
  qty: number,
) {
  const lowest = (key: "price" | "eta" | "spice_level") =>
    menu.reduce((best, d) => (d[key] < best[key] ? d : best));
  const cheap = lowest("price"),
    quick = lowest("eta"),
    mild = lowest("spice_level");
  const nutritionPicks = menu
    .map((d) => ({ dish: d, est: portion(d.name) }))
    .filter((x) => x.est);
  const topProtein = nutritionPicks.sort(
    (a, b) => b.est!.protein - a.est!.protein,
  )[0];
  const lightest = nutritionPicks.sort(
    (a, b) => a.est!.kcal - b.est!.kcal,
  )[0];
  return [
    "- **Lowest price:** " + cheap.name + " · ₹" + cheap.price * qty,
    "- **Fastest:** " + quick.name + " · " + quick.eta + " min",
    "- **Mildest:** " + mild.name + " · Spice " + mild.spice_level + "/5",
    ...(topProtein
      ? [
          "- **Highest protein:** " +
            topProtein.dish.name +
            " · " +
            topProtein.est!.protein +
            " g protein",
        ]
      : []),
    ...(lightest
      ? [
          "- **Lightest:** " +
            lightest.dish.name +
            " · ~" +
            lightest.est!.kcal +
            " kcal",
        ]
      : []),
  ].join("\n");
}
export function genie(api: Express, db: DB) {
  api.get("/api/chat", async (_, res) => {
    const [row] = await db.query(
      "select state,revision from twiggy.dialogues where session_id=$1",
      [res.locals.digest],
    );
    const recovered = row && recoverDiet(row.state, res.locals.user.profile);
    res.json({
      history: row?.state.history ?? [],
      recovered: !!recovered,
      replace: row?.state.choice?.replaceVersion != null,
      revision: row?.revision ?? 0,
      order: row?.state.order,
      pending: !!row?.state.pending,
      expires: row?.state.pending?.expires,
      version: row?.state.pending?.version,
      second: row?.state.pending?.secondApproval,
      choice: !!row?.state.choice,
      retryDiet: row?.state.retryDiet,
      requestBudget: row?.state.limits?.budget,
    });
  });
  api.post("/api/chat", async (req, res) => {
    const { message, revision } = z
      .strictObject({
        message: z.string().trim().min(1).max(600),
        revision: z.number().int().min(0),
      })
      .parse(req.body);
    const id = res.locals.digest;
    if (!res.locals.user.profile.city)
      throw new RuleError("PROFILE", "Please save preferences first.");
    await db.query(
      "insert into twiggy.dialogues(session_id) values($1) on conflict do nothing",
      [id],
    );
    const [row] = await db.query(
      "update twiggy.dialogues set busy_until=now()+interval '60 seconds',revision=revision+1 where session_id=$1 and revision=$2 and (busy_until is null or busy_until<now()) returning state,revision",
      [id, revision],
    );
    if (!row)
      throw new RuleError(
        "STALE",
        "Conversation changed. Refresh before continuing.",
      );
    res.set({
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    });
    res.flushHeaders();
    const emit: Emit = (type, data) => {
      if (!res.destroyed)
        res.write("data: " + JSON.stringify({ type, ...data }) + "\n\n");
    };
    const state: State = row.state;
    try {
      const result = await handleMessage(
        db,
        res.locals.user,
        state,
        message,
        emit,
      );
      const dish = state.choice;
      const mode =
        "kept" in result
          ? undefined
          : result.kind === "suggest" && dish
            ? "compare" in result && result.compare
              ? "compare"
              : "recommend"
            : "retryDiet" in result
              ? "diet"
              : result.kind === "clarify" &&
                  /^(Hi!|Which dish or cuisine are you in|Kya khana)/.test(
                    result.message,
                  )
                ? "clarify"
                : result.kind === "refuse" &&
                    /^No eligible match/.test(result.message)
                  ? "unavailable"
                  : undefined;
      let source = mode
        ? result.model
          ? "Local model"
          : "Menu rules"
        : undefined;
      if ("directAnswer" in result && result.directAnswer)
        source = "Menu facts";
      const comparison =
        mode === "compare"
          ? compareMenu(
              [dish, ...(state.picks ?? []).filter((d) => d.id !== dish.id)],
              state.quantity ?? 1,
            )
          : undefined;
      let answer = comparison ?? result.message;
      let cloud = false;
      let cloudAdapter: string | undefined;
      let resolvedIntent: Parameters<typeof suggestedFollowUps>[0] =
        "compare" in result && result.compare
          ? "compare"
          : "followUpIntent" in result && result.followUpIntent
            ? (result.followUpIntent as Parameters<typeof suggestedFollowUps>[0])
            : mode === "clarify"
              ? "clarify"
              : "suggest";
      if (
        dish &&
        result.kind === "suggest" &&
        "directAnswer" in result &&
        result.directAnswer
      ) {
        const classified = await cloudClassifyIntent(
          db,
          res.locals.user.id,
          message,
        );
        if (classified) {
          cloud = true;
          cloudAdapter = classified.adapterId;
          source = classified.provider;
          const explicit = "followUpExplicit" in result && result.followUpExplicit;
          if (!explicit && classified.confidence >= 0.45) {
            const choices = [
              dish,
              ...(state.picks ?? []).filter((pick) => pick.id !== dish.id),
            ];
            const budget = Math.min(
              res.locals.user.profile.budget,
              state.limits?.budget ?? Infinity,
            );
            const measurements =
              "followUpMeasurements" in result &&
              Array.isArray(result.followUpMeasurements)
                ? result.followUpMeasurements
                : [];
            const effectiveIntent =
              measurements.length > 1 ? "macros" : classified.intent;
            const cart =
              effectiveIntent === "budget"
                ? await commerceService(db).cart(res.locals.user.id, "view", {})
                : undefined;
            resolvedIntent = effectiveIntent;
            answer = answerFollowUp(
              interpret(message).text,
              { intent: effectiveIntent, measurements },
              dish,
              choices,
              state.quantity ?? 1,
              budget,
              cart as Parameters<typeof answerFollowUp>[6],
            );
          }
        }
      } else if (
        dish &&
        result.kind === "suggest" &&
        !("directAnswer" in result && result.directAnswer) &&
        !("switched" in result && result.switched) &&
        !("compare" in result && result.compare) &&
        !("kept" in result && result.kept)
      ) {
        const choices = [
          dish,
          ...(state.picks ?? []).filter((pick) => pick.id !== dish.id),
        ];
        const lead = nutritionLeader(message, choices);
        const chosen = lead
          ? choices.find((pick) => pick.name === lead.name)
          : dish;
        const budget = Math.min(
          res.locals.user.profile.budget,
          state.limits?.budget ?? Infinity,
        );
        const price = chosen?.price * (state.quantity ?? 1);
        const nutrition = chosen && portion(chosen.name);
        const comparisonText =
          "healthNote" in result && typeof result.healthNote === "string"
            ? result.healthNote
            : undefined;
        const fact =
          lead?.summary ??
          comparisonText ??
          ("nutrition" in result && !("menuReply" in result)
            ? result.message
            : undefined) ??
          (nutrition && chosen
            ? chosen.name +
              " has an estimated " +
              nutrition.protein +
              " g of protein and " +
              nutrition.kcal +
              " kcal per serving."
            : chosen
              ? chosen.name + " is rated " + chosen.rating + "/5 on the menu."
              : undefined);
        if (fact && chosen && price <= budget) {
          const written = await cloudReply(
            db,
            res.locals.user.id,
            message,
            replyCandidates({
              fact,
              tip: nutrition?.tip,
              price,
              budget,
              dishName: chosen.name,
              restaurant: chosen.restaurant,
              eta: chosen.eta,
              rating: chosen.rating,
              spice: chosen.spice_level,
              meal: state.search?.meal,
              quantity: state.quantity ?? 1,
              diet: chosen.veg_type,
              question: message,
            }),
          );
          if (written) {
            cloud = true;
            cloudAdapter = written.adapterId;
            source = written.provider;
            answer = written.text;
            if (written.intent) resolvedIntent = written.intent;
          }
        }
      }
      if (
        result.kind === "suggest" &&
        "previousProtein" in result &&
        typeof result.previousProtein === "string"
      ) answer = result.previousProtein + answer;
      if (source) emit("responseSource", { source });

      const followUps =
        "followUps" in result && Array.isArray(result.followUps)
          ? result.followUps
          : dish && result.kind === "suggest"
            ? suggestedFollowUps(
                resolvedIntent,
                (state.picks?.length ?? 0) > 1,
                dish.replaceVersion != null,
              )
            : mode === "clarify"
              ? suggestedFollowUps("clarify", false)
              : undefined;

      const offer =
        dish && result.kind === "suggest"
          ? {
              matched: false,
              nutrition: "nutrition" in result && result.nutrition,
              explanation:
                (cloud ? answer : comparison) ??
                ("healthNote" in result ? result.healthNote : undefined),
              spice: dish.spice_level,
              rating: dish.rating,
              estimated: res.locals.user.profile.estimated,
              note: "kept" in result && !cloud ? result.message : undefined,
              cloud,
              cloudAdapter,
              followUps,
              picks: state.picks?.map((p, i) => ({
                index: i + 1,
                selected: p.id === dish.id,
                name: p.name,
                restaurant: p.restaurant,
                rating: p.rating,
                price: p.price * (state.quantity ?? 1),
                eta: p.eta,
                spice: p.spice_level,
              })),
              name: dish.name,
              restaurant: dish.restaurant,
              price: dish.price,
              quantity: state.quantity ?? 1,
              eta: dish.eta,
              diet: dish.veg_type,
              allergens: dish.allergens,
              switched: "switched" in result && result.switched,
              replace: dish.replaceVersion != null,
              snack: state.search?.streetSnack,
            }
          : "previewMeal" in result
            ? result.previewMeal
            : undefined;
      state.history = [
        ...(state.history ?? []),
        {
          message,
          turnId: row.revision,
          reply: answer,
          source,
          followUps,
          offer,
          dishName:
            state.choice && result.kind === "suggest"
              ? state.choice.name
              : undefined,
        },
      ].slice(-12);
      await db.query(
        "update twiggy.dialogues set state=$1,busy_until=null where session_id=$2 and revision=$3",
        [
          JSON.stringify(result.kind === "reset" ? {} : state),
          id,
          row.revision,
        ],
      );
      for (const word of answer.match(/\S+\s*/g) || []) {
        emit("delta", { word });
      }
      emit("done", {
        ...result,
        menuReply:
          !cloud &&
          (("menuReply" in result && result.menuReply) ||
            (!!offer &&
              result.kind === "suggest" &&
              !("switched" in result && result.switched))),
        turnId: row.revision,
        ...(result.kind === "suggest" && dish ? { dishName: dish.name } : {}),
        message: answer,
        source,
        followUps,
        offer,
        requestBudget: state.limits?.budget,
        expires: state.pending?.expires,
        revision: row.revision,
      });
    } catch (e) {
      console.error("Chat failed", e instanceof Error ? e.name : "unknown");
      await db.query(
        "update twiggy.dialogues set busy_until=null,state=state-'pending' where session_id=$1 and revision=$2",
        [id, row.revision],
      );
      emit("fail", {
        message: "Check the cart and orders before retrying.",
        revision: row.revision,
      });
    } finally {
      res.end();
    }
  });
  api.get("/api/stream/:id", async (req, res) => {
    const id = z.uuid().parse(req.params.id),
      svc = commerceService(db);
    let last = "";
    for (let i = 0; i < 12 && !res.destroyed; i++) {
      const order = await svc.track(res.locals.user.id, id);
      if (!i)
        res.set({
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-store, no-transform",
        });
      if (order.status !== last) {
        res.write("data: " + JSON.stringify({ status: order.status }) + "\n\n");
        last = order.status;
      }
      if (["CANCELLED", "DELIVERED"].includes(last)) break;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    res.end();
  });
}
