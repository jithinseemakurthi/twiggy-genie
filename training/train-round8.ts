import { readFile, writeFile } from "node:fs/promises";
import { intentReplyScores } from "../server/cloud-reply-model.js";
import {
  intents,
  questionTokens,
  stripContrastiveClause,
  type NutritionIntent,
} from "../server/follow-up-tokens.js";
import {
  adaptedScores,
  adapterInput,
  softmaxProbs,
  type OutputAdapter,
} from "../server/reply-adapter-math.js";
import { intentExamples } from "./genie-examples.js";
import { round8Test, round8Train } from "./round8-examples.js";

type Sample = { input: number[]; target: number; question: string };
const argmax = (v: ArrayLike<number>) => {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
};

function stats(rows: Sample[]) {
  const D = rows[0].input.length;
  const mean = Array.from(
    { length: D },
    (_, j) => rows.reduce((s, r) => s + r.input[j], 0) / rows.length,
  );
  const scale = mean.map(
    (m, j) =>
      Math.sqrt(
        rows.reduce((s, r) => s + (r.input[j] - m) ** 2, 0) / rows.length,
      ) + 1e-4,
  );
  return { mean, scale };
}

function trainLinear(
  rows: Sample[],
  labels: readonly string[],
  epochs: number,
  lr: number,
  reg: number,
): OutputAdapter {
  const N = rows.length;
  const K = labels.length;
  const D = rows[0].input.length;
  const { mean, scale } = stats(rows);
  const X = new Float64Array(N * D);
  const Y = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    Y[i] = rows[i].target;
    for (let j = 0; j < D; j++) X[i * D + j] = (rows[i].input[j] - mean[j]) / scale[j];
  }
  const W = new Float64Array(K * D);
  const B = new Float64Array(K);
  const gW = new Float64Array(K * D);
  const gB = new Float64Array(K);
  const scores = new Float64Array(K);
  const probs = new Float64Array(K);
  const invN = 1 / N;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const stepLr = lr * (0.5 + 0.5 * Math.cos((Math.PI * epoch) / epochs));
    gW.fill(0);
    gB.fill(0);
    for (let i = 0; i < N; i++) {
      let maxS = -Infinity;
      for (let k = 0; k < K; k++) {
        let s = B[k];
        for (let j = 0; j < D; j++) s += W[k * D + j] * X[i * D + j];
        scores[k] = s;
        if (s > maxS) maxS = s;
      }
      let denom = 0;
      for (let k = 0; k < K; k++) {
        const e = Math.exp(scores[k] - maxS);
        probs[k] = e;
        denom += e;
      }
      for (let k = 0; k < K; k++) {
        const err = probs[k] / denom - (Y[i] === k ? 1 : 0);
        gB[k] += err;
        for (let j = 0; j < D; j++) gW[k * D + j] += err * X[i * D + j];
      }
    }
    for (let k = 0; k < K; k++) {
      B[k] -= stepLr * gB[k] * invN;
      for (let j = 0; j < D; j++)
        W[k * D + j] -= stepLr * (gW[k * D + j] * invN + reg * W[k * D + j]);
    }
  }
  return {
    mean,
    scale,
    weights: Array.from({ length: K }, (_, k) =>
      Array.from(W.subarray(k * D, (k + 1) * D)),
    ),
    bias: Array.from(B),
    labels: [...labels],
  };
}

async function main() {
  const modelCode = await readFile("server/cloud-reply-model.ts");
  const byTextPath = "data/cloud-replies/intent-features-by-text.json";
  let byText: Record<string, { input: number[]; baseline: number[] }> = {};
  try {
    byText = JSON.parse(await readFile(byTextPath, "utf8"));
  } catch {}

  const trainTexts = intents.flatMap((intent, target) => [
    ...intentExamples[intent].train.map((q) => ({ q, target, intent, origin: "base" })),
    ...round8Train[intent].map((q) => ({ q, target, intent, origin: "r8" })),
  ]);
  const testTexts = intents.flatMap((intent, target) => [
    ...intentExamples[intent].test.map((q) => ({ q, target, intent, origin: "base" })),
    ...round8Test[intent].map((q) => ({ q, target, intent, origin: "r8" })),
  ]);

  // Strict zero-leakage check
  const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
  const trainSet = new Set(trainTexts.map((x) => norm(x.q)));
  for (const t of testTexts) {
    if (trainSet.has(norm(t.q))) throw Error("Train/test leakage: " + t.q);
  }

  console.log(
    `Round 8 Dataset: ${trainTexts.length} train / ${testTexts.length} strictly unseen test (${testTexts.filter((x) => x.origin === "r8").length} brand-new contrastive/slang test!)`,
  );

  let scoredNew = 0;
  const fetchFeat = async (q: string) => {
    const cleanQ = stripContrastiveClause(q);
    const key = modelCode.length + ":" + cleanQ;
    let entry = byText[key];
    if (!entry) {
      const sc = await intentReplyScores(cleanQ);
      if (!sc) throw Error("Failed scoring: " + cleanQ);
      entry = { input: sc.features, baseline: sc.base };
      byText[key] = entry;
      scoredNew++;
      if (scoredNew % 25 === 0) console.log("  Scored new ONNX vectors:", scoredNew);
    }
    return entry;
  };

  const trainRows: Sample[] = [];
  for (const s of trainTexts) {
    const f = await fetchFeat(s.q);
    trainRows.push({ input: adapterInput(s.q, f.input), target: s.target, question: s.q });
  }
  const testRows: (Sample & { origin: string; baseline: number[] })[] = [];
  for (const s of testTexts) {
    const f = await fetchFeat(s.q);
    testRows.push({
      input: adapterInput(s.q, f.input),
      target: s.target,
      question: s.q,
      origin: s.origin,
      baseline: f.baseline,
    });
  }
  await writeFile(byTextPath, JSON.stringify(byText));
  console.log(`ONNX scoring done! Newly scored: ${scoredNew}`);

  // Stratified 5-fold CV sweep over L2 regularization
  const byClass = new Map<number, number[]>();
  trainRows.forEach((r, i) => {
    const list = byClass.get(r.target) ?? [];
    list.push(i);
    byClass.set(r.target, list);
  });
  const foldOf = Array(trainRows.length).fill(0);
  for (const list of byClass.values()) list.forEach((i, p) => (foldOf[i] = p % 5));

  let bestReg = 0.05;
  let bestCv = -1;
  let bestLoss = Infinity;
  for (const reg of [0.005, 0.015, 0.03, 0.05, 0.08, 0.12]) {
    let ok = 0;
    let loss = 0;
    for (let fold = 0; fold < 5; fold++) {
      const fit = trainRows.filter((_, i) => foldOf[i] !== fold);
      const val = trainRows.filter((_, i) => foldOf[i] === fold);
      const m = trainLinear(fit, intents, 350, 0.25, reg);
      for (const r of val) {
        const p = softmaxProbs(adaptedScores(r.input, m));
        if (argmax(p) === r.target) ok++;
        loss -= Math.log(Math.max(1e-6, p[r.target]));
      }
    }
    const avgLoss = loss / trainRows.length;
    console.log(
      `  Linear(reg=${reg})`.padEnd(22) +
        `CV: ${ok}/${trainRows.length} (${((ok / trainRows.length) * 100).toFixed(1)}%, loss=${avgLoss.toFixed(4)})`,
    );
    if (ok > bestCv || (ok === bestCv && avgLoss < bestLoss)) {
      bestCv = ok;
      bestReg = reg;
      bestLoss = avgLoss;
    }
  }

  const bestModel = trainLinear(trainRows, intents, 700, 0.24, bestReg);
  const baseTestOk = testRows.filter((r) => argmax(r.baseline) === r.target).length;
  const testOk = testRows.filter((r) => argmax(adaptedScores(r.input, bestModel)) === r.target).length;
  const r8Only = testRows.filter((r) => r.origin === "r8");
  const r8Ok = r8Only.filter((r) => argmax(adaptedScores(r.input, bestModel)) === r.target).length;

  console.log(`\n=== ROUND 8 FINAL PROMOTION CANDIDATE: Linear(reg=${bestReg}) ===`);
  console.log(`Zero-shot baseline:        ${baseTestOk}/${testRows.length} (${((baseTestOk / testRows.length) * 100).toFixed(1)}%)`);
  console.log(`Stratified 5-fold CV:      ${bestCv}/${trainRows.length} (${((bestCv / trainRows.length) * 100).toFixed(1)}%)`);
  console.log(`ALL Unseen Test (204):     ${testOk}/${testRows.length} (${((testOk / testRows.length) * 100).toFixed(1)}%)`);
  console.log(`NEW Contrastive/Slang (60): ${r8Ok}/${r8Only.length} (${((r8Ok / r8Only.length) * 100).toFixed(1)}%)`);
  for (const r of testRows) {
    const p = argmax(adaptedScores(r.input, bestModel));
    if (p !== r.target) console.log(`  MISS [${intents[r.target]} -> ${intents[p]}] (${r.origin}) "${r.question}"`);
  }

  // Retrain lexical fallback on ALL 445 train examples & test on ALL 204 unseen!
  const counts = Object.fromEntries(
    intents.map((label) => {
      const toks = trainTexts.filter((x) => x.intent === label).flatMap((x) => questionTokens(x.q));
      const words: Record<string, number> = {};
      for (const t of toks) words[t] = (words[t] ?? 0) + 1;
      return [label, { words, total: toks.length }];
    }),
  ) as Record<NutritionIntent, { words: Record<string, number>; total: number }>;
  const vocab = new Set(Object.values(counts).flatMap((r) => Object.keys(r.words)));
  let lexOk = 0;
  let lexR8Ok = 0;
  for (const t of testTexts) {
    const toks = questionTokens(t.q).filter((w) => vocab.has(w));
    const scores = intents.map((intent) =>
      toks.reduce((s, w) => s + Math.log(((counts[intent].words[w] ?? 0) + 1) / (counts[intent].total + vocab.size)), 0),
    );
    if (intents[argmax(scores)] === t.intent) {
      lexOk++;
      if (t.origin === "r8") lexR8Ok++;
    }
  }
  console.log(`Lexical Fallback (204):    ${lexOk}/${testTexts.length} (${((lexOk / testTexts.length) * 100).toFixed(1)}%) | NEW (60): ${lexR8Ok}/${r8Only.length}`);

  // Promote both adapters + lexical weights + updated evaluation report!
  const { genieReplyAdapter } = await import("../server/genie-reply-adapter.js");
  await writeFile(
    "server/genie-reply-adapter.ts",
    "// Generated by training/train-round8.ts + training/score-style.ts (promoted via stratified 5-fold CV).\n" +
      "export const genieReplyAdapter = " +
      JSON.stringify(genieReplyAdapter, null, 2) +
      ";\nexport const genieIntentAdapter = " +
      JSON.stringify(bestModel, null, 2) +
      ";\n",
  );
  await writeFile(
    "server/follow-up-weights.ts",
    "// Generated by training/train-round8.ts\nexport const followUpWeights = " +
      JSON.stringify(counts, null, 2) +
      ";\n",
  );
  const report = JSON.parse(await readFile("training/genie-evaluation.json", "utf8"));
  report.method = "Multi-task supervised output adapters on frozen SmolLM2-135M-Instruct logits + contrastive clause stripping + bilingual slang cues (Round 8, 445 train / 204 unseen test)";
  report.intentTask = {
    intents: intents.length,
    train: trainRows.length,
    test: testRows.length,
    round8ContrastiveTest: r8Only.length,
    round8ContrastiveCorrect: r8Ok,
    baselineCorrect: baseTestOk,
    intentCv: { correct: bestCv, total: trainRows.length, acc: Number((bestCv / trainRows.length).toFixed(4)), logLoss: Number(bestLoss.toFixed(4)) },
    adapterCorrect: testOk,
    perIntent: intents.map((intent, idx) => ({
      intent,
      total: testRows.filter((r) => r.target === idx).length,
      correct: testRows.filter((r) => r.target === idx && argmax(adaptedScores(r.input, bestModel)) === idx).length,
    })),
  };
  await writeFile("training/genie-evaluation.json", JSON.stringify(report, null, 2) + "\n");
  await writeFile(
    "training/follow-up-evaluation.json",
    JSON.stringify({
      intents: intents.length,
      training: trainTexts.length,
      tested: testTexts.length,
      correct: lexOk,
      accuracy: Number((lexOk / testTexts.length).toFixed(4)),
      round8New: { tested: r8Only.length, correct: lexR8Ok },
      perIntent: intents.map((intent) => {
        const sub = testTexts.filter((t) => t.intent === intent);
        const ok = sub.filter((t) => {
          const toks = questionTokens(t.q).filter((w) => vocab.has(w));
          const scores = intents.map((it) =>
            toks.reduce((s, w) => s + Math.log(((counts[it].words[w] ?? 0) + 1) / (counts[it].total + vocab.size)), 0),
          );
          return intents[argmax(scores)] === intent;
        }).length;
        return { intent, total: sub.length, correct: ok };
      }),
    }, null, 2) + "\n",
  );
  console.log("PROMOTED Round 8 intent adapter + lexical fallback + evaluation reports!");
}

main().catch((e) => { console.error(e); process.exit(1); });
