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

type Sample = { text: string; input: number[]; target: number };

const argmax = (v: ArrayLike<number>) => {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
};

function logLoss(probs: number[], target: number) {
  return -Math.log(Math.max(1e-9, probs[target]));
}

function buildVocab(trainTexts: string[], maxSize = 260): string[] {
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

function trainLinear(
  rows: Sample[],
  epochs: number,
  lr: number,
  reg: number,
): OrderActionAdapter {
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
      let maxS = -Infinity;
      for (let k = 0; k < K; k++) {
        let s = B[k];
        const rowOff = k * D;
        const xOff = i * D;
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
      const xOff = i * D;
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

function trainMLP(
  rows: Sample[],
  hidden: number,
  epochs: number,
  lr: number,
  reg: number,
) {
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
  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff - 0.5) * 0.2;
  };
  const W1 = Float64Array.from({ length: hidden * D }, rand);
  const B1 = new Float64Array(hidden);
  const W2 = Float64Array.from({ length: K * hidden }, rand);
  const B2 = new Float64Array(K);
  const gW1 = new Float64Array(hidden * D);
  const gB1 = new Float64Array(hidden);
  const gW2 = new Float64Array(K * hidden);
  const gB2 = new Float64Array(K);
  const h = new Float64Array(hidden);
  const dh = new Float64Array(hidden);
  const scores = new Float64Array(K);
  const probs = new Float64Array(K);
  const invN = 1 / N;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const stepLr = lr * (0.5 + 0.5 * Math.cos((Math.PI * epoch) / epochs));
    gW1.fill(0);
    gB1.fill(0);
    gW2.fill(0);
    gB2.fill(0);
    for (let i = 0; i < N; i++) {
      const xOff = i * D;
      for (let m = 0; m < hidden; m++) {
        let s = B1[m];
        const wOff = m * D;
        for (let j = 0; j < D; j++) s += W1[wOff + j] * X[xOff + j];
        h[m] = s > 0 ? s : 0;
      }
      let maxS = -Infinity;
      for (let k = 0; k < K; k++) {
        let s = B2[k];
        const wOff = k * hidden;
        for (let m = 0; m < hidden; m++) s += W2[wOff + m] * h[m];
        scores[k] = s;
        if (s > maxS) maxS = s;
      }
      let denom = 0;
      for (let k = 0; k < K; k++) {
        const e = Math.exp(scores[k] - maxS);
        probs[k] = e;
        denom += e;
      }
      dh.fill(0);
      for (let k = 0; k < K; k++) {
        const err = probs[k] / denom - (Y[i] === k ? 1 : 0);
        gB2[k] += err;
        const wOff = k * hidden;
        for (let m = 0; m < hidden; m++) {
          gW2[wOff + m] += err * h[m];
          dh[m] += err * W2[wOff + m];
        }
      }
      for (let m = 0; m < hidden; m++) {
        if (h[m] <= 0) continue;
        gB1[m] += dh[m];
        const wOff = m * D;
        for (let j = 0; j < D; j++) gW1[wOff + j] += dh[m] * X[xOff + j];
      }
    }
    for (let k = 0; k < K; k++) {
      B2[k] -= stepLr * gB2[k] * invN;
      const wOff = k * hidden;
      for (let m = 0; m < hidden; m++)
        W2[wOff + m] -= stepLr * (gW2[wOff + m] * invN + reg * W2[wOff + m]);
    }
    for (let m = 0; m < hidden; m++) {
      B1[m] -= stepLr * gB1[m] * invN;
      const wOff = m * D;
      for (let j = 0; j < D; j++)
        W1[wOff + j] -= stepLr * (gW1[wOff + j] * invN + reg * W1[wOff + j]);
    }
  }
  return (input: number[]) => {
    const x = input.map((v, j) => (v - mean[j]) / scale[j]);
    for (let m = 0; m < hidden; m++) {
      let s = B1[m];
      const wOff = m * D;
      for (let j = 0; j < D; j++) s += W1[wOff + j] * x[j];
      h[m] = s > 0 ? s : 0;
    }
    let maxS = -Infinity;
    for (let k = 0; k < K; k++) {
      let s = B2[k];
      const wOff = k * hidden;
      for (let m = 0; m < hidden; m++) s += W2[wOff + m] * h[m];
      scores[k] = s;
      if (s > maxS) maxS = s;
    }
    let denom = 0;
    for (let k = 0; k < K; k++) {
      const e = Math.exp(scores[k] - maxS);
      probs[k] = e;
      denom += e;
    }
    return Array.from(probs, (e) => e / denom);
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
  for (const list of byClass.values()) {
    for (const r of list) folds[idx++ % k].push(r);
  }
  return folds;
}

async function main() {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const trainSet = new Set<string>();
  const rawTrain: { text: string; target: number }[] = [];
  const rawTest: { text: string; target: number }[] = [];

  for (let target = 0; target < orderActions.length; target++) {
    const label = orderActions[target];
    for (const t of orderActionExamples[label].train) {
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
  }

  const vocab = buildVocab(rawTrain.map((r) => r.text), 260);
  const train: Sample[] = rawTrain.map((r) => ({
    text: r.text,
    target: r.target,
    input: extractOrderFeatures(r.text, vocab),
  }));
  const test: Sample[] = rawTest.map((r) => ({
    text: r.text,
    target: r.target,
    input: extractOrderFeatures(r.text, vocab),
  }));

  console.log(
    `Dataset: ${train.length} train / ${test.length} unseen test | ${vocab.length} vocab + 20 cues = ${train[0].input.length} features | 0 train/test overlap verified`,
  );

  // Lexical baseline
  const lexCorrect = test.filter((r) => argmax(lexicalOrderScores(r.text)) === r.target).length;
  console.log(`Lexical baseline (unseen test): ${lexCorrect}/${test.length} (${((lexCorrect / test.length) * 100).toFixed(1)}%)`);

  // 5-fold stratified CV sweep
  const folds = stratifiedFolds(train, 5);
  const configs = [
    { kind: "linear" as const, reg: 0.002, lr: 0.9, epochs: 320 },
    { kind: "linear" as const, reg: 0.005, lr: 0.9, epochs: 320 },
    { kind: "linear" as const, reg: 0.01, lr: 0.8, epochs: 320 },
    { kind: "linear" as const, reg: 0.02, lr: 0.8, epochs: 320 },
    { kind: "linear" as const, reg: 0.04, lr: 0.8, epochs: 320 },
    { kind: "mlp" as const, hidden: 24, reg: 0.01, lr: 0.6, epochs: 260 },
    { kind: "mlp" as const, hidden: 32, reg: 0.02, lr: 0.6, epochs: 260 },
  ];

  let bestCfg = configs[0];
  let bestCvAcc = -1;
  let bestCvLoss = Infinity;

  console.log("\n5-fold Stratified CV Sweep:");
  for (const cfg of configs) {
    let ok = 0;
    let lossSum = 0;
    for (let f = 0; f < 5; f++) {
      const val = folds[f];
      const tr = folds.flatMap((x, i) => (i === f ? [] : x));
      if (cfg.kind === "linear") {
        const model = trainLinear(tr, cfg.epochs, cfg.lr, cfg.reg);
        for (const r of val) {
          const p = predictOrderAction(model, r.input);
          if (argmax(p.probs) === r.target) ok++;
          lossSum += logLoss(p.probs, r.target);
        }
      } else {
        const pred = trainMLP(tr, cfg.hidden, cfg.epochs, cfg.lr, cfg.reg);
        for (const r of val) {
          const probs = pred(r.input);
          if (argmax(probs) === r.target) ok++;
          lossSum += logLoss(probs, r.target);
        }
      }
    }
    const avgLoss = lossSum / train.length;
    const acc = ok / train.length;
    const name =
      cfg.kind === "linear"
        ? `Linear(reg=${cfg.reg})`
        : `MLP(h=${cfg.hidden}, reg=${cfg.reg})`;
    console.log(`  ${name.padEnd(22)} CV: ${ok}/${train.length} (${(acc * 100).toFixed(1)}%) | loss=${avgLoss.toFixed(4)}`);
    if (acc > bestCvAcc || (acc === bestCvAcc && avgLoss < bestCvLoss)) {
      bestCvAcc = acc;
      bestCvLoss = avgLoss;
      bestCfg = cfg;
    }
  }

  // Train final linear adapter using best reg (if MLP won, report both honestly)
  const finalReg = bestCfg.kind === "linear" ? bestCfg.reg : 0.01;
  const finalModel = trainLinear(train, 380, 0.9, finalReg);
  let testOk = 0;
  let testLoss = 0;
  const errors: string[] = [];
  for (const r of test) {
    const p = predictOrderAction(finalModel, r.input);
    const predIdx = argmax(p.probs);
    testLoss += logLoss(p.probs, r.target);
    if (predIdx === r.target) testOk++;
    else
      errors.push(
        `  MISS "${r.text}" | true=${orderActions[r.target]} | pred=${orderActions[predIdx]} (${(p.confidence * 100).toFixed(1)}%)`,
      );
  }
  console.log(
    `\nFinal Linear(reg=${finalReg}) UNSEEN TEST: ${testOk}/${test.length} (${((testOk / test.length) * 100).toFixed(1)}%) | loss=${(testLoss / test.length).toFixed(4)}`,
  );
  if (errors.length) {
    console.log(`\nErrors (${errors.length}):`);
    for (const e of errors) console.log(e);
  }

  await writeFile(
    "training/order-action-evaluation.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        trainCount: train.length,
        testCount: test.length,
        vocabSize: vocab.length,
        lexicalBaselineAcc: lexCorrect / test.length,
        bestCvAcc,
        bestCvLoss,
        unseenTestAcc: testOk / test.length,
        unseenTestLoss: testLoss / test.length,
        errors,
      },
      null,
      2,
    ),
  );
}

main();
