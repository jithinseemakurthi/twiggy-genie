import type { DB } from "./db.js";
import { take } from "./quotas.js";
import { baseReplyScores, labels } from "./cloud-reply-model.js";
import { adaptedScores, adapterInput } from "./reply-adapter-math.js";
import { genieReplyAdapter } from "./genie-reply-adapter.js";
import { replyStyles, type ReplyCandidate } from "./reply-candidates.js";

const provider = "SmolLM2 135M · Cloud";
const adapterId = "twiggy-menu-v1";
let busy = false;

export async function cloudReply(
  db: DB,
  userId: string,
  question: string,
  options: ReplyCandidate[],
) {
  if (
    (process.env.VERCEL !== "1" &&
      process.env.GENIE_CLOUD_LOCAL_TEST !== "1") ||
    process.env.GENIE_CLOUD_DISABLED === "1" ||
    busy ||
    options.length !== labels.length
  )
    return;
  busy = true;
  try {
    if (
      !(await take(db, ["genie-cloud-user:" + userId, 20, 3600])) ||
      !(await take(db, ["genie-cloud-hour", 45, 3600])) ||
      !(await take(db, ["genie-cloud-month", 1200, 30 * 24 * 3600]))
    )
      return;
    const scored = await baseReplyScores(question, options);
    if (!scored) return;
    const scores = adaptedScores(
      adapterInput(question, scored.features),
      genieReplyAdapter,
    );
    const chosen = replyStyles[scores.indexOf(Math.max(...scores))];
    const reply = options.find((option) => option.style === chosen);
    return reply ? { text: reply.text, provider, adapterId } : undefined;
  } catch (error) {
    console.warn(
      "Genie cloud model unavailable",
      error instanceof Error ? error.name : "Error",
    );
  } finally {
    busy = false;
  }
}
