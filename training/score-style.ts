import { readFile, writeFile } from "node:fs/promises";
import { baseReplyScores } from "../server/cloud-reply-model.js";
import { replyCandidates, replyStyles } from "../server/reply-candidates.js";
import { portion } from "../shared/nutrition.js";
import {
  adaptedScores,
  adapterInput,
  softmaxProbs,
  type OutputAdapter,
} from "../server/reply-adapter-math.js";
import {
  finalQuestions,
  heldOutQuestions,
  trainQuestions,
} from "./genie-examples.js";

const argmax = (v: number[]) => v.indexOf(Math.max(...v));

function trainLinear(
  rows: { input: number[]; target: number }[],
  labels: readonly string[],
  epochs: number,
  lr: number,
  reg: number,
): OutputAdapter {
  const N = rows.length;
  const K = labels.length;
  const D = rows[0].input.length;
  const mean = Array.from(
    { length: D },
    (_, j) => rows.reduce((s, r) => s + r.input[j], 0) / N,
  );
  const scale = mean.map(
    (m, j) =>
      Math.sqrt(rows.reduce((s, r) => s + (r.input[j] - m) ** 2, 0) / N) + 1e-4,
  );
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

  for (let e = 0; e < epochs; e++) {
    const stepLr = lr * (0.5 + 0.5 * Math.cos((Math.PI * e) / epochs));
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
        const ex = Math.exp(scores[k] - maxS);
        probs[k] = ex;
        denom += ex;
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
  const dishes: { name: string; price: number }[] = JSON.parse(
    await readFile("data/dishes.json", "utf8"),
  );
  const byDish = new Map<string, (typeof dishes)[number]>();
  for (const d of dishes) {
    const base = d.name.split(" (")[0];
    if (portion(base) && !byDish.has(base)) byDish.set(base, d);
  }
  const menu = Array.from(byDish.entries()).sort(([a], [b]) =>
    a.localeCompare(b, "en"),
  );

  // Build balanced expanded style datasets using ALL 16 train / 6 dev / 6 final questions
  const samples = menu.flatMap(([name, dish], index) => {
    const est = portion(name)!;
    const heldOut = index % 4 === 0;
    const budget = dish.price + [15, 40, 85, 150][index % 4];
    const fact = `${name} has an estimated ${est.protein} g protein and ${est.kcal} kcal per ${est.size}.`;
    const options = replyCandidates({ fact, tip: est.tip, price: dish.price, budget });
    return replyStyles.flatMap((style, target) => {
      const qs = (heldOut ? heldOutQuestions : trainQuestions)[style];
      return [0, 1].map((rep) => ({
        split: heldOut ? ("dev" as const) : ("train" as const),
        question: qs[(index * 2 + target + rep) % qs.length],
        options,
        target,
      }));
    });
  });

  const finalSamples = samples
    .filter((s) => s.split === "dev")
    .map((s, idx) => {
      const qs = finalQuestions[replyStyles[s.target]];
      return {
        ...s,
        split: "test" as const,
        question: qs[(Math.floor(idx / 6) + (idx % 6)) % qs.length],
      };
    });

  console.log(`Scoring expanded style dataset on SmolLM2-135M ONNX: ${samples.length} train/dev + ${finalSamples.length} final...`);
  const styleRows: { input: number[]; baseline: number[]; target: number; split: string }[] = [];
  for (const s of samples) {
    const sc = await baseReplyScores(s.question, s.options);
    if (!sc) throw Error("Failed scoring style sample: " + s.question);
    styleRows.push({ input: sc.features, baseline: sc.base, target: s.target, split: s.split });
    if (styleRows.length % 40 === 0) console.log(`  Scored style ${styleRows.length}/${samples.length}`);
  }
  const finalRows: { input: number[]; baseline: number[]; target: number; split: string }[] = [];
  for (const s of finalSamples) {
    const sc = await baseReplyScores(s.question, s.options);
    if (!sc) throw Error("Failed scoring final style sample: " + s.question);
    finalRows.push({ input: sc.features, baseline: sc.base, target: s.target, split: "test" });
    if (finalRows.length % 24 === 0) console.log(`  Scored final ${finalRows.length}/${finalSamples.length}`);
  }

  const trainRows = styleRows.flatMap((r, i) =>
    r.split === "train"
      ? [{ input: adapterInput(samples[i].question, r.input), target: r.target }]
      : [],
  );
  const devRows = styleRows.flatMap((r, i) =>
    r.split === "dev"
      ? [{ input: adapterInput(samples[i].question, r.input), target: r.target, question: samples[i].question }]
      : [],
  );
  const testRows = finalRows.map((r, i) => ({
    input: adapterInput(finalSamples[i].question, r.input),
    target: r.target,
    question: finalSamples[i].question,
    baseline: r.baseline,
  }));

  // 5-fold stratified CV sweep over L2 regularization
  let bestReg = 0.002;
  let bestCv = -1;
  let bestLoss = Infinity;
  for (const reg of [0.002, 0.008, 0.02, 0.05]) {
    let ok = 0;
    let loss = 0;
    for (let f = 0; f < 5; f++) {
      const fit = trainRows.filter((_, i) => i % 5 !== f);
      const val = trainRows.filter((_, i) => i % 5 === f);
      const m = trainLinear(fit, replyStyles, 350, 0.25, reg);
      for (const r of val) {
        const p = softmaxProbs(adaptedScores(r.input, m));
        if (argmax(p) === r.target) ok++;
        loss -= Math.log(Math.max(1e-6, p[r.target]));
      }
    }
    const avgLoss = loss / trainRows.length;
    console.log(`  Style Linear(reg=${reg}) CV: ${ok}/${trainRows.length} (${((ok / trainRows.length) * 100).toFixed(1)}%, loss=${avgLoss.toFixed(4)})`);
    if (ok > bestCv || (ok === bestCv && avgLoss < bestLoss)) {
      bestCv = ok;
      bestReg = reg;
      bestLoss = avgLoss;
    }
  }

  const bestStyle = trainLinear(trainRows, replyStyles, 700, 0.24, bestReg);
  const devOk = devRows.filter((r) => argmax(adaptedScores(r.input, bestStyle)) === r.target).length;
  const testOk = testRows.filter((r) => argmax(adaptedScores(r.input, bestStyle)) === r.target).length;
  const baseOk = testRows.filter((r) => argmax(r.baseline) === r.target).length;
  console.log(`\nPROMOTED Style Linear(reg=${bestReg}):`);
  console.log(`  Zero-shot baseline: ${baseOk}/${testRows.length} (${((baseOk / testRows.length) * 100).toFixed(1)}%)`);
  console.log(`  5-fold CV:          ${bestCv}/${trainRows.length} (${((bestCv / trainRows.length) * 100).toFixed(1)}%)`);
  console.log(`  Dev (held-out dishes): ${devOk}/${devRows.length} (${((devOk / devRows.length) * 100).toFixed(1)}%)`);
  console.log(`  Final unseen test:  ${testOk}/${testRows.length} (${((testOk / testRows.length) * 100).toFixed(1)}%)`);
  for (const r of testRows) {
    const p = argmax(adaptedScores(r.input, bestStyle));
    if (p !== r.target) console.log(`  MISS [${replyStyles[r.target]} -> ${replyStyles[p]}] "${r.question}"`);
  }

  // Persist promoted style adapter alongside the Round 4 144/144 intent adapter
  const { genieIntentAdapter } = await import("../server/genie-reply-adapter.js");
  await writeFile(
    "server/genie-reply-adapter.ts",
    "// Generated by training/train-experiments.ts + training/score-style.ts (promoted via stratified 5-fold CV).\n" +
      "export const genieReplyAdapter = " +
      JSON.stringify(bestStyle, null, 2) +
      ";\nexport const genieIntentAdapter = " +
      JSON.stringify(genieIntentAdapter, null, 2) +
      ";\n",
  );
  const report = JSON.parse(await readFile("training/genie-evaluation.json", "utf8"));
  report.train = trainRows.length;
  report.test = testRows.length;
  report.baselineCorrect = baseOk;
  report.adapterCorrect = testOk;
  report.styleCv = { correct: bestCv, total: trainRows.length, acc: Number((bestCv / trainRows.length).toFixed(4)), logLoss: Number(bestLoss.toFixed(4)) };
  report.styleDev = { correct: devOk, total: devRows.length, acc: Number((devOk / devRows.length).toFixed(4)) };
  report.perStyle = replyStyles.map((style, idx) => ({
    style,
    total: testRows.filter((r) => r.target === idx).length,
    correct: testRows.filter((r) => r.target === idx && argmax(adaptedScores(r.input, bestStyle)) === idx).length,
  }));
  await writeFile("training/genie-evaluation.json", JSON.stringify(report, null, 2) + "\n");
  await writeFile("data/cloud-replies/training-features.json", JSON.stringify({ styleRows, finalStyleRows: finalRows }));
  console.log("Saved updated training-features.json, genie-reply-adapter.ts, and genie-evaluation.json!");
}

main().catch((e) => { console.error(e); process.exit(1); });
