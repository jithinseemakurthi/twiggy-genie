import type { DB } from "./db.js";
import { take } from "./quotas.js";
import {
  baseReplyScores,
  intentReplyScores,
  labels,
} from "./cloud-reply-model.js";
import {
  adaptedScores,
  adapterInput,
  softmaxProbs,
} from "./reply-adapter-math.js";
import {
  genieIntentAdapter,
  genieReplyAdapter,
} from "./genie-reply-adapter.js";
import {
  intents,
  stripContrastiveClause,
  type NutritionIntent,
} from "./follow-up-tokens.js";
import { replyStyles, type ReplyCandidate } from "./reply-candidates.js";

const provider = "Genie";
const adapterId = "twiggy-menu-v2";
let busy = false;
const intentCache = new Map<
  string,
  { intent: NutritionIntent; confidence: number }
>();

function cloudEnabled() {
  if (process.env.GENIE_CLOUD_DISABLED === "1") return false;
  return (
    process.env.VERCEL === "1" ||
    process.env.GENIE_CLOUD_LOCAL_TEST === "1" ||
    process.env.NODE_ENV !== "test"
  );
}

async function consumeQuota(db: DB, userId: string) {
  const userCap = process.env.VERCEL === "1" ? 20 : 120;
  const hourCap = process.env.VERCEL === "1" ? 45 : 300;
  return (
    (await take(db, ["genie-cloud-user:" + userId, userCap, 3600])) &&
    (await take(db, ["genie-cloud-hour", hourCap, 3600])) &&
    (await take(db, ["genie-cloud-month", 1200, 30 * 24 * 3600]))
  );
}

export async function cloudReply(
  db: DB,
  userId: string,
  question: string,
  options: ReplyCandidate[],
) {
  if (!cloudEnabled() || busy || options.length !== labels.length) return;
  busy = true;
  try {
    if (!(await consumeQuota(db, userId))) return;
    const scored = await baseReplyScores(question, options);
    if (!scored) return;
    const scores = adaptedScores(
      adapterInput(question, scored.features),
      genieReplyAdapter,
    );
    const chosen = replyStyles[scores.indexOf(Math.max(...scores))];
    const reply = options.find((option) => option.style === chosen);
    const intentScores = adaptedScores(
      adapterInput(question, scored.intentFeatures),
      genieIntentAdapter,
    );
    const intentProbs = softmaxProbs(intentScores);
    const bestIntentIndex = intentProbs.indexOf(Math.max(...intentProbs));
    const intent =
      intentProbs[bestIntentIndex] >= 0.35
        ? (intents[bestIntentIndex] as NutritionIntent)
        : undefined;
    return reply
      ? { text: reply.text, provider, adapterId, style: chosen, intent }
      : undefined;
  } catch (error) {
    console.warn(
      "Genie cloud model unavailable",
      error instanceof Error ? error.name : "Error",
    );
  } finally {
    busy = false;
  }
}

export async function cloudClassifyIntent(
  db: DB,
  userId: string,
  question: string,
) {
  if (!cloudEnabled()) return;
  const cacheKey = question.trim().toLowerCase();
  const cached = intentCache.get(cacheKey);
  if (cached) return { ...cached, provider, adapterId };
  if (busy) return;
  busy = true;
  try {
    if (!(await consumeQuota(db, userId))) return;
    const scored = await intentReplyScores(stripContrastiveClause(question));
    if (!scored) return;
    const scores = adaptedScores(
      adapterInput(question, scored.features),
      genieIntentAdapter,
    );
    const probs = softmaxProbs(scores);
    const best = probs.indexOf(Math.max(...probs));
    const entry = {
      intent: intents[best] as NutritionIntent,
      confidence: probs[best],
    };
    if (intentCache.size >= 128) {
      const oldest = intentCache.keys().next().value;
      if (oldest !== undefined) intentCache.delete(oldest);
    }
    intentCache.set(cacheKey, entry);
    return {
      ...entry,
      provider,
      adapterId,
    };
  } catch (error) {
    console.warn(
      "Genie intent model unavailable",
      error instanceof Error ? error.name : "Error",
    );
  } finally {
    busy = false;
  }
}
