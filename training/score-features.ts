import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { intentReplyScores } from "../server/cloud-reply-model.js";
import { intents } from "../server/follow-up-tokens.js";
import { intentExamples } from "./genie-examples.js";

async function main() {
  const modelCode = await readFile("server/cloud-reply-model.ts");
  const intentSamples = intents.flatMap((intent, target) => [
    ...intentExamples[intent].train.map((question) => ({
      split: "train" as const,
      question,
      target,
    })),
    ...intentExamples[intent].test.map((question) => ({
      split: "test" as const,
      question,
      target,
    })),
  ]);

  // Verify zero train/test overlap
  const norm = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ");
  const trainSet = new Set(
    intentSamples.filter((s) => s.split === "train").map((s) => norm(s.question)),
  );
  for (const s of intentSamples) {
    if (s.split === "test" && trainSet.has(norm(s.question))) {
      throw Error("Train/test leakage detected: " + s.question);
    }
  }

  const byTextPath = "data/cloud-replies/intent-features-by-text.json";
  let byText: Record<string, { input: number[]; baseline: number[] }> = {};
  try {
    byText = JSON.parse(await readFile(byTextPath, "utf8"));
  } catch {}

  const intentRows: {
    input: number[];
    baseline: number[];
    target: number;
    split: "train" | "test";
  }[] = [];
  let scoredNew = 0;
  for (const s of intentSamples) {
    const key = modelCode.length + ":" + s.question;
    let entry = byText[key];
    if (!entry) {
      const scored = await intentReplyScores(s.question);
      if (!scored) throw Error("Could not score: " + s.question);
      entry = { input: scored.features, baseline: scored.base };
      byText[key] = entry;
      scoredNew++;
      if (scoredNew % 10 === 0)
        console.log("Scored new intent features:", scoredNew);
    }
    intentRows.push({
      input: entry.input,
      baseline: entry.baseline,
      target: s.target,
      split: s.split,
    });
  }
  const intentSignature = createHash("sha256")
    .update(JSON.stringify(intentSamples))
    .update(modelCode)
    .digest("hex");
  await writeFile(byTextPath, JSON.stringify(byText));
  await writeFile(
    "data/cloud-replies/intent-features.json",
    JSON.stringify({ signature: intentSignature, intentRows }),
  );
  console.log(
    `DONE! Newly scored: ${scoredNew}, Total intent rows: ${intentRows.length} (${intentSamples.filter((s) => s.split === "train").length} train / ${intentSamples.filter((s) => s.split === "test").length} unseen test)`,
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
