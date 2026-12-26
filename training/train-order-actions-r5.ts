import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import {
  extractOrderFeatures,
  lexicalOrderScores,
  orderActions,
  predictOrderAction,
  type OrderActionAdapter,
} from "../server/order-action-tokens.js";
import { stripContrastiveClause } from "../server/follow-up-tokens.js";
import { orderActionExamples } from "./order-action-examples.js";
import { orderBlindExam, orderHardTrain } from "./order-action-blind.js";

type Sample = { text: string; input: number[]; target: number };

const argmax = (v: ArrayLike<number>) => {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
};
const logLoss = (probs: number[], target: number) =>
  -Math.log(Math.max(1e-9, probs[target]));

function buildVocab(trainTexts: string[], maxSize = 320): string[] {
  const counts = new Map<string, number>();
  for (const raw of trainTexts) {
    const clean = stripContrastiveClause(raw.toLowerCase()).replace(/[^a-z0-9\s']/g, " ");
    for (const w of new Set(clean.split(/\s+/).filter((t) => t.length >= 2))) {
      counts.set(w, (counts.get(w) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxSize)
    .map(([w]) => w);
}

function stats(rows: Sample[]) {
  const D = rows[0].input.length;
  const mean = new Array<number>(D).fill(0);
  for (const r of rows) for (let j = 0; j < D; j++) mean[j] += r.input[j];
  for (let j = 0; j < D; j++) mean[j] /= rows.length;
  const scale = new Array<number>(D).fill(0);
  for (const r of rows)
    for (let j = 0; j < D; j++) scale[j] += (r.input[j] - mean[j]) ** 2;
  for (let j = 0; j < D; j++) scale[j] = Math.sqrt(scale[j] / rows.length) + 1e-4;
  return { mean, scale };
}

function trainLinear(rows: Sample[], epochs: number, lr: number, reg: number): OrderActionAdapter {
  const N = rows.length;
  const K = orderActions.length;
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
      const xOff = i * D;
      let maxS = -Infinity;
      for (let k = 0; k < K; k++) {
        let s = B[k];
        const rowOff = k * D;
        for (let j = 0; j < D; j++) s += W[rowOff + j] * X[xOff + j];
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
        const rowOff = k * D;
        for (let j = 0; j < D; j++) gW[rowOff + j] += err * X[xOff + j];
      }
    }
    for (let k = 0; k < K; k++) {
      B[k] -= stepLr * gB[k] * invN;
      const rowOff = k * D;
      for (let j = 0; j < D; j++)
        W[rowOff + j] -= stepLr * (gW[rowOff + j] * invN + reg * W[rowOff + j]);
    }
  }
  return {
    mean,
    scale,
    weights: Array.from({ length: K }, (_, k) =>
      Array.from(W.subarray(k * D, (k + 1) * D)),
    ),
    bias: Array.from(B),
    labels: [...orderActions],
  };
}

function stratifiedFolds(rows: Sample[], k = 5): Sample[][] {
  const folds: Sample[][] = Array.from({ length: k }, () => []);
  const byClass = new Map<number, Sample[]>();
  for (const r of rows) {
    if (!byClass.has(r.target)) byClass.set(r.target, []);
    byClass.get(r.target)!.push(r);
  }
  let idx = 0;
  for (const list of byClass.values()) for (const r of list) folds[idx++ % k].push(r);
  return folds;
}

function evalSet(name: string, rows: Sample[], model: OrderActionAdapter, showErrors = true) {
  let ok = 0;
  let loss = 0;
  const errs: string[] = [];
  for (const r of rows) {
    const p = predictOrderAction(model, r.input);
    const pred = argmax(p.probs);
    loss += logLoss(p.probs, r.target);
    if (pred === r.target) ok++;
    else errs.push(`  MISS "${r.text}" | true=${orderActions[r.target]} | pred=${orderActions[pred]} (${(p.confidence * 100).toFixed(1)}%)`);
  }
  console.log(`${name.padEnd(28)} ${ok}/${rows.length} (${((ok / rows.length) * 100).toFixed(1)}%) | loss=${(loss / rows.length).toFixed(4)}`);
  if (showErrors && errs.length) for (const e of errs) console.log(e);
  return { ok, total: rows.length, loss: loss / rows.length, errs };
}

async function main() {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const trainSet = new Set<string>();
  const rawTrain: { text: string; target: number }[] = [];
  const rawTest: { text: string; target: number }[] = [];
  const rawBlind: { text: string; target: number }[] = [];

  for (let target = 0; target < orderActions.length; target++) {
    const label = orderActions[target];
    for (const t of [...orderActionExamples[label].train, ...orderHardTrain[label]]) {
      const k = norm(t);
      assert(!trainSet.has(k), `Duplicate train prompt: "${t}"`);
      trainSet.add(k);
      rawTrain.push({ text: t, target });
    }
    for (const t of orderActionExamples[label].test) {
      const k = norm(t);
      assert(!trainSet.has(k), `TRAIN/TEST LEAKAGE: "${t}"`);
      rawTest.push({ text: t, target });
    }
    for (const t of orderBlindExam[label]) {
      const k = norm(t);
      assert(!trainSet.has(k), `TRAIN/BLIND LEAKAGE: "${t}"`);
      rawBlind.push({ text: t, target });
    }
  }

  const vocab = buildVocab(rawTrain.map((r) => r.text), 320);
  const pack = (arr: { text: string; target: number }[]): Sample[] =>
    arr.map((r) => ({ text: r.text, target: r.target, input: extractOrderFeatures(r.text, vocab) }));
  const train = pack(rawTrain);
  const test = pack(rawTest);
  const blind = pack(rawBlind);

  console.log(`Round 5 Dataset: ${train.length} train / ${test.length} unseen test / ${blind.length} STRICTLY BLIND | ${vocab.length} vocab + 20 cues = ${train[0].input.length} dims | 0 leakage`);

  const lexTest = test.filter((r) => argmax(lexicalOrderScores(r.text)) === r.target).length;
  const lexBlind = blind.filter((r) => argmax(lexicalOrderScores(r.text)) === r.target).length;
  console.log(`Lexical baseline: unseen=${lexTest}/${test.length} (${((lexTest / test.length) * 100).toFixed(1)}%) | blind=${lexBlind}/${blind.length} (${((lexBlind / blind.length) * 100).toFixed(1)}%)`);

  const folds = stratifiedFolds(train, 5);
  let bestReg = 0.005;
  let bestAcc = -1;
  let bestLoss = Infinity;
  console.log("\n5-fold Stratified CV Sweep (Round 5):");
  for (const reg of [0.001, 0.002, 0.005, 0.01, 0.02, 0.04]) {
    let ok = 0;
    let lossSum = 0;
    for (let f = 0; f < 5; f++) {
      const val = folds[f];
      const tr = folds.flatMap((x, i) => (i === f ? [] : x));
      const m = trainLinear(tr, 420, 0.9, reg);
      for (const r of val) {
        const p = predictOrderAction(m, r.input);
        if (argmax(p.probs) === r.target) ok++;
        lossSum += logLoss(p.probs, r.target);
      }
    }
    const acc = ok / train.length;
    const loss = lossSum / train.length;
    console.log(`  Linear(reg=${reg})`.padEnd(22) + ` CV: ${ok}/${train.length} (${(acc * 100).toFixed(1)}%) | loss=${loss.toFixed(4)}`);
    if (acc > bestAcc || (acc === bestAcc && loss < bestLoss)) {
      bestAcc = acc;
      bestLoss = loss;
      bestReg = reg;
    }
  }

  const finalModel = trainLinear(train, 500, 0.9, bestReg);
  console.log(`\nEvaluating winning Linear(reg=${bestReg}):`);
  const testRes = evalSet("Unseen test (146):", test, finalModel, true);
  const blindRes = evalSet("STRICT BLIND EXAM (120):", blind, finalModel, true);

  // Save compact promoted adapter + vocab to server/order-action-adapter.ts
  const roundNum = (n: number) => Math.round(n * 1e5) / 1e5;
  const compact: OrderActionAdapter = {
    mean: finalModel.mean.map(roundNum),
    scale: finalModel.scale.map(roundNum),
    weights: finalModel.weights.map((row) => row.map(roundNum)),
    bias: finalModel.bias.map(roundNum),
    labels: finalModel.labels,
  };
  await writeFile(
    "server/order-action-adapter.ts",
    `// Auto-generated by training/train-order-actions-r5.ts\n` +
      `import type { OrderActionAdapter } from "./order-action-tokens.js";\n\n` +
      `export const orderActionVocab: string[] = ${JSON.stringify(vocab)};\n\n` +
      `export const orderActionAdapter: OrderActionAdapter = ${JSON.stringify(compact)};\n`,
  );
  await writeFile(
    "training/order-action-evaluation.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        round: 5,
        trainCount: train.length,
        testCount: test.length,
        blindCount: blind.length,
        bestReg,
        cvAcc: bestAcc,
        cvLoss: bestLoss,
        unseenTest: testRes,
        blindExam: blindRes,
      },
      null,
      2,
    ),
  );
  console.log("\nSaved server/order-action-adapter.ts & training/order-action-evaluation.json");
}

main();
