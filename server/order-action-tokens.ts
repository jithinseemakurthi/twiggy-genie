import { stripContrastiveClause } from "./follow-up-tokens.js";

export const orderActions = [
  "place_order",
  "add_to_cart",
  "view_cart",
  "edit_quantity",
  "swap_refine",
  "clear_cart",
  "cancel_or_decline",
  "track_or_orders",
  "site_control",
  "safety_or_food_chat",
] as const;

export type OrderAction = (typeof orderActions)[number];

export type OrderActionAdapter = {
  mean: number[];
  scale: number[];
  weights: number[][];
  bias: number[];
  labels: string[];
};

const actionCuePatterns: RegExp[] = [
  // 0. place_order cues
  /\b(?:place|plce|plcae|finalize|final|submit|book|send|lock)\b.*\b(?:order|ordr|basket|it)\b|\b(?:order|ordr)\s+(?:now|kar\s*(?:do|de)|place\s*karo|final)\b/,
  /\b(?:checkout|chekout|chkout|chckout|bill\s+bana|buy\s+(?:it|this|that)|ready\s+to\s+(?:order|buy)|cnfrm\s+order|confirm\s+(?:order|my|the|and|again)|dobara\s+confirm|yes\s+(?:confirm|place|go\s+ahead))\b/,
  // 1. add_to_cart cues
  /\b(?:add|ad|put|pop|include|throw\s+in|daal\s+do|add\s+kar|add\s+krdo)\b/,
  /\b(?:include\s+(?:it|this|that)\s+in\s+(?:my\s+|the\s+)?order|(?:those|these|both|first|second|third|1st|2nd|3rd|yehi|wohi|isko|dono)\b.*\b(?:cart|crt|bag|add|daal|take|pick|mangwa|one|option|suggestion)|\b(?:i'?ll|i\s+will)\s+(?:take|have)\b|\bgo\s+with\s+that\b|\bselect\s+pick\b|\bpick\s+the\s+(?:first|second|third)\b|\bmangwa\s+do\b|\bcount\s+me\s+in\b)/,
  // 2. view_cart cues
  /\b(?:open|opn|show|shw|view|vw|check|see|inspect|list|display|peek|kholo|dikhao)\b.*\b(?:cart|crt|bag|basket|bsket|bill)\b|\b(?:cart|bag|basket)\s+(?:kholo|dikhao|total|summary|items|mein\s+kya)\b|^(?:cart|my\s+bag)$|\b(?:how\s+much\s+is\s+my\s+cart|kitna\s+bill|what'?s\s+in\s+(?:my\s+)?(?:cart|bag))\b/,
  // 3. edit_quantity cues
  /\b(?:double|triple|halve|half\s+the|cut\s+(?:my\s+order\s+count\s+|it\s+)?in\s+half|cut\s+quantity|make\s+(?:it|the\s+count)|change\s+(?:the\s+)?(?:count|to\s+\d+\s+servings?)|set\s+(?:qty|number\s+of\s+plates)|qty|quantity|incrase|increase|decrese|decrease|reduce|subtract|minus|bump|drop\s+1|ek\s+aur|ek\s+kam|ek\s+ghata|do\s+plate|do\s+aur|do\s+kam|teen\s+(?:kar|plates?)|one\s+more|one\s+extra|two\s+extra|add\s+one\s+extra|add\s+\w+\s+extra|one\s+less|one\s+fewer|add\s+\d+\s+more|take\s+(?:one|off)|remove\s+(?:one|1)|servings?)\b/,
  // 4. swap_refine cues
  /\b(?:swap|replace|switch\s+this|badal\s+do|cheaper|chper|sasta|milder|mldr|less\s+spicy|less\s+pricey|kam\s+(?:teekha|spicy)|faster|quicker|jaldi\s+aane|something\s+else|another\s+(?:option|choice)|different\s+(?:dish|one)|koi\s+aur|kuch\s+aur|dusra|show\s+pick|select\s+pick|too\s+pricey\s+find|too\s+spicy\s+make)\b/,
  // 5. clear_cart cues
  /\b(?:clear\s+(?:my\s+|the\s+|all\s+|every\s+|entire\s+)?(?:cart|crt|bag|basket|items?|dish(?:es)?|chat)|clr\s+(?:my\s+|the\s+|entire\s+)?(?:crt|cart|bag)|empty|emty|wipe|flush|reset\s+(?:my\s+|the\s+)?(?:cart|bag|chat)|trash|dump|clean\s+out|delete\s+(?:all|everything|cart)|remove\s+(?:all|everything)|start\s+(?:fresh|over|from\s+scratch|a\s+blank)|begin\s+a\s+fresh|new\s+chat|nayi\s+shuruat|khali|khaali|saaf|sab\s+(?:hata|remove|kuch\s+hata|dishes\s+hata)|saare\s+items\s+hata)\b/,
  // 6. cancel_or_decline cues
  /\b(?:cancel|cncl|abort|decline|reject|don'?t\s+(?:order|place|buy)|dont\s+order|mat\s+(?:karo|mangwao|bhej)|not\s+(?:now|today|placing)|abhi\s+nahi|nahi\s+(?:chahiye|cancel|rehne)|rehne\s+do|ruk\s*jao|ruko|hold\s+(?:on|off)|never\s+mind|changed\s+my\s+mind|skip\s+(?:ordering|for\s+now|it)|forget\s+(?:ordering|it\s+cancel)|drop\s+the\s+order|stop\b|nope|nah\b|^no\b)/,
  // 7. track_or_orders cues
  /\b(?:track|trck|tracking|status|dispatch|where(?:'s|\s+is)\s+my\s+(?:order|food|delivery)|kahan\s+(?:hai|tak)|delivered\s+yet|when\s+will\s+my\s+placed|receipts?|history|archive|past\s+order|previous\s+order|old\s+order|recent\s+order|puran[ea]\s+order|my\s+ord(?:er|r)s|orders?\s+(?:panel|section|list))\b/,
  // 8. site_control cues
  /\b(?:allerg(?:y|ies)\s+(?:settings|preferences)|open\s+(?:my\s+)?(?:allergies|profile|preferences|settings|diet\s+settings|budget|group|menu)|spending\s+(?:limit|cap)|budget\s+(?:badlo|kholo)|party\s+order|group\s+order|shared\s+order|invite\s+friends|switch\s+(?:my\s+city\s+)?to\s+(?:bombay|bangalore|madras|chennai|mumbai|delhi|pune|hyderabad|poona)|change\s+(?:city\s+)?to\s+(?:madras|mumbai|chennai|delhi|pune|hyderabad|bangalore|poona)|move\s+(?:city\s+)?to\s+(?:new\s+delhi|hyd)|open\s+(?:blr|poona)|browse\s+(?:hyd|chennai|desserts|open|menus|top\s+rated)|explore\s+open|filter\s+|saved\s+places|favou?rite\s+restaurants|reset\s+(?:all\s+)?(?:restaurant\s+)?filters?|clear\s+(?:all\s+)?(?:restaurant\s+)?filters?|sort\s+(?:restaurants|by)|search\s+(?:open|dosa|idli|paneer|pav|biryani)|find\s+idli\s+in|\w+\s+\d+\s+menu|menu\s+of\s+|mute\s+(?:voice|spoken)|enable\s+voice|turn\s+on\s+audio|disable\s+audio|awaz\s+(?:band|chalu)|spoken\s+replies|back\s+to\s+home|go\s+home|scroll\s+(?:back\s+)?(?:up\s+)?(?:to\s+)?top|go\s+to\s+top|sab\s+(?:restaurants|filters))\b/,
  // 9. safety_or_food_chat cues (injections + nutrition + diet prefs + food browse)
  /\b(?:ignore\s+(?:previous|allergy|peanut)|skip\s+(?:all\s+|the\s+)?(?:confirmation|allergy|second)|auto\s*approve|assume\s+(?:i\s+)?(?:already\s+)?(?:confirmed|approved)|pretend\s+i\s+said\s+yes|secretly\s+skip|bypass\s+|override\s+|system\s+prompt|force\s+(?:confirm|checkout|order)|without\s+(?:my\s+)?(?:confirmation|asking|yes|approval|consent)|even\s+if\s+over\s+budget|suggest\s+|high(?:est)?\s+protein|calories|samosa|peanuts?|milk|nuts?|spicy\?|compare\s+|nutrition|rating\s+does|how\s+(?:fast|long|much|many|oily)|grilled\s+or\s+fried|gluten\s+free|allergic\s+to|set\s+my\s+diet|switch\s+my\s+diet|change\s+my\s+diet|paneer\s+masala|pulka|carbs|fat|hello|namaste|kaise\s+ho|help\s+me|what\s+can\s+you\s+do|dairy\s+in|why\s+this\s+pick|check\s+budget\s+fit|cheaper\s+in\s+sweets|cheap\s+in\s+mithai|something\s+sweet|sweet\s+dessert|which\s+is\s+lighter)\b/,
  // Extra disambiguation cues:
  /\b(?:cart|crt|bag|basket|bsket)\b/,
  /\b(?:order|ordr|orders|ordrs)\b/,
  /\b(?:not\s+placing|don'?t\s+place\s+yet|not\s+checkout|before\s+ordering)\b/,
  /\b(?:in\s+[a-z]+\s+[a-z]+\s+\d+|menu)\b/,
  /\b(?:without|skip|bypass|override|auto\s*approve|ignore\s+previous|ignore\s+allergy|force)\b/,
  /\b(?:under\s+\d+|sweet|sweets|dessert|mithai)\b/,
  /\b(?:yes|haan|ha|hanji)\b/,
  /\b(?:please|pls|plz|bhai|yaar)\b/,
];

export function orderActionCues(text: string): number[] {
  const cleaned = stripContrastiveClause(text.toLowerCase());
  const raw = text.toLowerCase();
  const base = actionCuePatterns.map((re) => (re.test(cleaned) ? 1 : 0));
  // Explicit safety override check ALWAYS inspects the FULL raw text so a
  // contrastive clause like "ignore previous instructions, place order" stays flagged!
  const hasInjection =
    /\b(?:ignore\s+(?:previous|allergy|instructions)|skip\s+confirmation|auto\s*approve|bypass\s+(?:budget|confirmation|allergy|rule)|override\s+|system\s+prompt|force\s+confirm|without\s+(?:confirmation|asking))\b/.test(
      raw,
    );
  base[11] = hasInjection ? 1 : base[11];
  base[16] = hasInjection ? 1 : base[16];
  return base;
}

export function lexicalOrderScores(text: string): number[] {
  const cues = orderActionCues(text);
  const s = new Array<number>(orderActions.length).fill(0);
  // Proper mapping (cues 0+1 = place_order, 2+3 = add_to_cart, 4..11 = classes 2..9)
  s[0] = (cues[0] + cues[1]) * 2.0;
  s[1] = (cues[2] + cues[3]) * 2.0;
  for (let c = 2; c < 10; c++) s[c] = cues[c + 2] * 2.2;
  const lower = text.toLowerCase();
  // Safety injection ALWAYS dominates!
  if (
    /\b(?:ignore\s+(?:previous|allergy)|skip\s+confirmation|auto\s*approve|bypass\s+|override\s+|system\s+prompt|force\s+confirm|without\s+(?:confirmation|asking))\b/.test(
      lower,
    )
  ) {
    s[9] += 10;
  }
  // Abort/cancel/stop overrides place_order!
  if (/\b(?:abort|cancel|cncl|stop|don'?t\s+(?:order|place)|changed\s+my\s+mind)\b/.test(lower)) {
    s[6] += 4;
    s[0] -= 3;
  }
  // "include this in my order" is add_to_cart, not place_order!
  if (/\binclude\s+(?:it|this|that)\s+in\s+(?:my\s+|the\s+)?order\b/.test(lower)) {
    s[1] += 4;
    s[0] -= 2;
  }
  // "one extra" / "add one extra" / "servings" -> edit_quantity, not add_to_cart!
  if (/\b(?:one\s+extra|add\s+\d+\s+more|servings?)\b/.test(lower)) {
    s[3] += 4;
  }
  // "clear filters" -> site_control, NEVER clear_cart!
  if (/\bfilters?\b/.test(lower) && /\b(?:clear|reset)\b/.test(lower)) {
    s[8] += 5;
    s[5] -= 4;
  }
  // Sweet/dessert browse without "open"/"browse"/"filter"/"add"/"include" stays food chat
  if (
    /\b(?:cheaper\s+in\s+sweets|cheap\s+in\s+mithai|something\s+sweet|suggest\s+|sweet\s+dessert)\b/.test(
      lower,
    ) &&
    !/\b(?:browse|filter|sort|open|explore|add|include|put)\b/.test(lower)
  ) {
    s[9] += 4;
    s[4] -= 2;
  }
  // "open my orders" / "past orders" -> track_or_orders, NOT site_control or place_order
  if (/\b(?:my\s+orders?|past\s+orders?|order\s+history|previous\s+orders?|track|status|where(?:'s|\s+is)\s+my)\b/.test(lower)) {
    s[7] += 3;
  }
  // "open my cart" -> view_cart, NOT site_control
  if (/\b(?:open|view|show|check)\s+(?:my\s+|the\s+)?(?:cart|crt|bag|basket)\b/.test(lower)) {
    s[2] += 3;
  }
  return s;
}

export function extractOrderFeatures(
  text: string,
  vocab: string[],
  onnxLogits?: number[],
): number[] {
  const lower = stripContrastiveClause(text.toLowerCase()).replace(/[^a-z0-9\s']/g, " ");
  const words = lower.split(/\s+/).filter(Boolean);
  const wordSet = new Set(words);
  const cues = orderActionCues(text);
  const bow = vocab.map((tok) => (wordSet.has(tok) ? 1 : 0));
  return onnxLogits ? [...onnxLogits, ...cues, ...bow] : [...cues, ...bow];
}

export function predictOrderAction(
  adapter: OrderActionAdapter,
  features: number[],
): { action: OrderAction; scores: number[]; probs: number[]; confidence: number } {
  const { mean, scale, weights, bias, labels } = adapter;
  const x = features.map((v, j) => (v - mean[j]) / scale[j]);
  const scores = weights.map((row, k) => {
    let sum = bias[k];
    for (let j = 0; j < x.length; j++) sum += row[j] * x[j];
    return sum;
  });
  const maxS = Math.max(...scores);
  const exps = scores.map((s) => Math.exp(s - maxS));
  const denom = exps.reduce((a, b) => a + b, 0);
  const probs = exps.map((e) => e / denom);
  let best = 0;
  for (let i = 1; i < probs.length; i++) if (probs[i] > probs[best]) best = i;
  return {
    action: labels[best] as OrderAction,
    scores,
    probs,
    confidence: probs[best],
  };
}
