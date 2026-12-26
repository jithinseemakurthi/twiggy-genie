import { mkdir, readFile, writeFile } from "node:fs/promises";
import { intentReplyScores } from "../server/cloud-reply-model.js";
import { orderActions } from "../server/order-action-tokens.js";
import { orderActionExamples } from "./order-action-examples.js";
import { orderBlindExam, orderHardTrain } from "./order-action-blind.js";

const cachePath = "data/cloud-replies/order-action-onnx.json";

async function main() {
  await mkdir("data/cloud-replies", { recursive: true });
  let cache: Record<string, number[]> = {};
  try {
    cache = JSON.parse(await readFile(cachePath, "utf8"));
  } catch {}

  const all: string[] = [];
  for (const a of orderActions) {
    all.push(
      ...orderActionExamples[a].train,
      ...orderHardTrain[a],
      ...orderActionExamples[a].test,
      ...orderBlindExam[a],
    );
  }
  const unique = [...new Set(all)];
  const missing = unique.filter((q) => !cache[q]);
  console.log(`ONNX cache: ${unique.length - missing.length}/${unique.length} cached | ${missing.length} to extract`);

  const t0 = Date.now();
  let done = 0;
  for (const q of missing) {
    const res = await intentReplyScores(q);
    if (res?.features?.length) cache[q] = res.features.map((v) => Math.round(v * 1e4) / 1e4);
    done++;
    if (done % 50 === 0 || done === missing.length) {
      await writeFile(cachePath, JSON.stringify(cache));
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      const rate = (done / Math.max(0.1, (Date.now() - t0) / 1000)).toFixed(2);
      console.log(`  extracted ${done}/${missing.length} (${elapsed}s, ${rate} prompts/s)`);
    }
  }
  console.log(`Done! Cached ${Object.keys(cache).length} prompts in ${cachePath}`);
}

main();
