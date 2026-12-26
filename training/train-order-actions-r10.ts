import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { fixTypos } from "../server/spellcheck.js";
import {
  extractOrderFeatures,
  orderActions,
  predictOrderAction,
  type OrderActionAdapter,
} from "../server/order-action-tokens.js";
import { stripContrastiveClause } from "../server/follow-up-tokens.js";
import { orderActionExamples } from "./order-action-examples.js";
import { orderBlindExam, orderHardTrain } from "./order-action-blind.js";

type Sample = { raw: string; text: string; input: number[]; target: number };
const argmax = (v: ArrayLike<number>) => {
  let b = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[b]) b = i;
  return b;
};
const logLoss = (p: number[], y: number) => -Math.log(Math.max(1e-9, p[y]));

function ece(probs: number[][], targets: number[], bins = 10) {
  let err = 0;
  for (let b = 0; b < bins; b++) {
    const lo = b / bins;
    const hi = (b + 1) / bins;
    const idxs: number[] = [];
    for (let i = 0; i < probs.length; i++) {
      const conf = Math.max(...probs[i]);
      if (conf >= lo && (conf < hi || (b === bins - 1 && conf === 1))) idxs.push(i);
    }
    if (!idxs.length) continue;
    const avgConf = idxs.reduce((s, i) => s + Math.max(...probs[i]), 0) / idxs.length;
    const avgAcc = idxs.reduce((s, i) => s + (argmax(probs[i]) === targets[i] ? 1 : 0), 0) / idxs.length;
    err += (idxs.length / probs.length) * Math.abs(avgAcc - avgConf);
  }
  return err;
}

function buildVocab(trainTexts: string[], maxSize = 360): string[] {
  const counts = new Map<string, number>();
  for (const raw of trainTexts) {
    const clean = stripContrastiveClause(raw.toLowerCase()).replace(/[^a-z0-9\s']/g, " ");
    const words = clean.split(/\s+/).filter((t) => t.length >= 2);
    for (const w of new Set(words)) counts.set(w, (counts.get(w) ?? 0) + 1);
    for (let i = 0; i + 1 < words.length; i++) {
      const bg = words[i] + "_" + words[i + 1];
      counts.set(bg, (counts.get(bg) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, maxSize)
    .map(([w]) => w);
}

function buildFeatures(text: string, vocab: string[], onnx: number[]) {
  const clean = stripContrastiveClause(text.toLowerCase()).replace(/[^a-z0-9\s']/g, " ");
  const words = clean.split(/\s+/).filter(Boolean);
  const bag = new Set<string>(words);
  for (let i = 0; i + 1 < words.length; i++) bag.add(words[i] + "_" + words[i + 1]);
  const base = extractOrderFeatures(text, []).slice(0, 20);
  const bow = vocab.map((tok) => (bag.has(tok) ? 1 : 0));
  return [...onnx, ...base, ...bow];
}

function stats(rows: Sample[]) {
  const D = rows[0].input.length;
  const mean = new Array<number>(D).fill(0);
  for (const r of rows) for (let j = 0; j < D; j++) mean[j] += r.input[j];
  for (let j = 0; j < D; j++) mean[j] /= rows.length;
  const scale = new Array<number>(D).fill(0);
  for (const r of rows) for (let j = 0; j < D; j++) scale[j] += (r.input[j] - mean[j]) ** 2;
  for (let j = 0; j < D; j++) scale[j] = Math.sqrt(scale[j] / rows.length) + 1e-4;
  return { mean, scale };
}

function trainLinear(rows: Sample[], epochs: number, lr: number, reg: number, classWeights?: number[]): OrderActionAdapter {
  const N = rows.length, K = orderActions.length, D = rows[0].input.length;
  const { mean, scale } = stats(rows);
  const X = new Float64Array(N * D);
  const Y = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    Y[i] = rows[i].target;
    for (let j = 0; j < D; j++) X[i * D + j] = (rows[i].input[j] - mean[j]) / scale[j];
  }
  const W = new Float64Array(K * D), B = new Float64Array(K);
  const gW = new Float64Array(K * D), gB = new Float64Array(K);
  const scores = new Float64Array(K), probs = new Float64Array(K);
  const invN = 1 / N;
  for (let epoch = 0; epoch < epochs; epoch++) {
    const stepLr = lr * (0.5 + 0.5 * Math.cos((Math.PI * epoch) / epochs));
    gW.fill(0);
    gB.fill(0);
    for (let i = 0; i < N; i++) {
      const cw = classWeights ? classWeights[Y[i]] : 1;
      const xOff = i * D;
      let maxS = -Infinity;
      for (let k = 0; k < K; k++) {
        let s = B[k];
        const rOff = k * D;
        for (let j = 0; j < D; j++) s += W[rOff + j] * X[xOff + j];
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
        const err = cw * (probs[k] / denom - (Y[i] === k ? 1 : 0));
        gB[k] += err;
        const rOff = k * D;
        for (let j = 0; j < D; j++) gW[rOff + j] += err * X[xOff + j];
      }
    }
    for (let k = 0; k < K; k++) {
      B[k] -= stepLr * gB[k] * invN;
      const rOff = k * D;
      for (let j = 0; j < D; j++) W[rOff + j] -= stepLr * (gW[rOff + j] * invN + reg * W[rOff + j]);
    }
  }
  return {
    mean,
    scale,
    weights: Array.from({ length: K }, (_, k) => Array.from(W.subarray(k * D, (k + 1) * D))),
    bias: Array.from(B),
    labels: [...orderActions],
  };
}

function trainMLP(rows: Sample[], hidden: number, epochs: number, lr: number, reg: number) {
  const N = rows.length, K = orderActions.length, D = rows[0].input.length;
  const { mean, scale } = stats(rows);
  const X = new Float64Array(N * D);
  const Y = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    Y[i] = rows[i].target;
    for (let j = 0; j < D; j++) X[i * D + j] = (rows[i].input[j] - mean[j]) / scale[j];
  }
  let seed = 1337;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff - 0.5) * 0.14;
  };
  const W1 = Float64Array.from({ length: hidden * D }, rand), B1 = new Float64Array(hidden);
  const W2 = Float64Array.from({ length: K * hidden }, rand), B2 = new Float64Array(K);
  const gW1 = new Float64Array(hidden * D), gB1 = new Float64Array(hidden);
  const gW2 = new Float64Array(K * hidden), gB2 = new Float64Array(K);
  const h = new Float64Array(hidden), dh = new Float64Array(hidden);
  const scores = new Float64Array(K), probs = new Float64Array(K);
  const invN = 1 / N;
  for (let epoch = 0; epoch < epochs; epoch++) {
    const stepLr = lr * (0.5 + 0.5 * Math.cos((Math.PI * epoch) / epochs));
    gW1.fill(0); gB1.fill(0); gW2.fill(0); gB2.fill(0);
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
        for (let m = 0; m < hidden; m++) { gW2[wOff + m] += err * h[m]; dh[m] += err * W2[wOff + m]; }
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
      for (let m = 0; m < hidden; m++) W2[wOff + m] -= stepLr * (gW2[wOff + m] * invN + reg * W2[wOff + m]);
    }
    for (let m = 0; m < hidden; m++) {
      B1[m] -= stepLr * gB1[m] * invN;
      const wOff = m * D;
      for (let j = 0; j < D; j++) W1[wOff + j] -= stepLr * (gW1[wOff + j] * invN + reg * W1[wOff + j]);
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
    for (let k = 0; k < K; k++) { const e = Math.exp(scores[k] - maxS); probs[k] = e; denom += e; }
    return Array.from(probs, (e) => e / denom);
  };
}

function stratifiedFolds(rows: Sample[], k = 5): Sample[][] {
  const folds: Sample[][] = Array.from({ length: k }, () => []);
  const byClass = new Map<number, Sample[]>();
  for (const r of rows) { if (!byClass.has(r.target)) byClass.set(r.target, []); byClass.get(r.target)!.push(r); }
  let idx = 0;
  for (const list of byClass.values()) for (const r of list) folds[idx++ % k].push(r);
  return folds;
}

async function main() {
  const onnxCache: Record<string, number[]> = JSON.parse(await readFile("data/cloud-replies/order-action-onnx.json", "utf8"));
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const seen = new Set<string>();
  const rawTrain: { raw: string; text: string; target: number }[] = [];
  const rawTest: { raw: string; text: string; target: number }[] = [];
  const rawBlind: { raw: string; text: string; target: number }[] = [];
  for (let target = 0; target < orderActions.length; target++) {
    const label = orderActions[target];
    for (const t of [...orderActionExamples[label].train, ...orderHardTrain[label]]) {
      const k = norm(t); assert(!seen.has(k)); seen.add(k);
      rawTrain.push({ raw: t, text: fixTypos(t.toLowerCase()), target });
    }
    for (const t of orderActionExamples[label].test) { assert(!seen.has(norm(t))); rawTest.push({ raw: t, text: fixTypos(t.toLowerCase()), target }); }
    for (const t of orderBlindExam[label]) { assert(!seen.has(norm(t))); rawBlind.push({ raw: t, text: fixTypos(t.toLowerCase()), target }); }
  }
  const vocab = buildVocab(rawTrain.map((r) => r.text), 360);
  const pack = (arr: typeof rawTrain): Sample[] =>
    arr.map((r) => ({ raw: r.raw, text: r.text, target: r.target, input: buildFeatures(r.text, vocab, onnxCache[r.raw]) }));
  const train = pack(rawTrain), test = pack(rawTest), blind = pack(rawBlind);
  const folds = stratifiedFolds(train, 5);

  // Class-balanced weights
  const counts = new Array<number>(orderActions.length).fill(0);
  for (const r of train) counts[r.target]++;
  const avgC = train.length / orderActions.length;
  const cw = counts.map((c) => avgC / Math.max(1, c));

  console.log(`Round 10 Multi-Architecture Benchmark (${train[0].input.length} fused dims: SmolLM2-135M + cues + bigrams):`);
  const configs: { name: string; run: (tr: Sample[]) => (x: number[]) => number[] }[] = [
    { name: "Linear(reg=0.01)", run: (tr) => { const m = trainLinear(tr, 400, 0.85, 0.01); return (x) => predictOrderAction(m, x).probs; } },
    { name: "Linear(reg=0.02)", run: (tr) => { const m = trainLinear(tr, 400, 0.85, 0.02); return (x) => predictOrderAction(m, x).probs; } },
    { name: "Linear(reg=0.04)", run: (tr) => { const m = trainLinear(tr, 400, 0.85, 0.04); return (x) => predictOrderAction(m, x).probs; } },
    { name: "Linear-Bal(reg=0.02)", run: (tr) => { const m = trainLinear(tr, 400, 0.85, 0.02, cw); return (x) => predictOrderAction(m, x).probs; } },
    { name: "MLP(h=24, reg=0.02)", run: (tr) => trainMLP(tr, 24, 300, 0.55, 0.02) },
    { name: "MLP(h=32, reg=0.04)", run: (tr) => trainMLP(tr, 32, 300, 0.55, 0.04) },
  ];

  const results: any[] = [];
  for (const cfg of configs) {
    let ok = 0, ls = 0;
    const valProbs: number[][] = [], valTargets: number[] = [];
    for (let f = 0; f < 5; f++) {
      const pred = cfg.run(folds.flatMap((x, i) => (i === f ? [] : x)));
      for (const r of folds[f]) {
        const p = pred(r.input);
        valProbs.push(p); valTargets.push(r.target);
        if (argmax(p) === r.target) ok++;
        ls += logLoss(p, r.target);
      }
    }
    const cal = ece(valProbs, valTargets);
    const fullPred = cfg.run(train);
    const testOk = test.filter((r) => argmax(fullPred(r.input)) === r.target).length;
    const blindOk = blind.filter((r) => argmax(fullPred(r.input)) === r.target).length;
    const row = { name: cfg.name, cv: `${ok}/${train.length}`, cvLoss: +(ls / train.length).toFixed(4), ece: +cal.toFixed(4), unseen: `${testOk}/${test.length}`, blind: `${blindOk}/${blind.length}` };
    results.push(row);
    console.log(`  ${cfg.name.padEnd(22)} CV=${row.cv} (${((ok / train.length) * 100).toFixed(1)}%) loss=${row.cvLoss} ECE=${row.ece} | Unseen=${row.unseen} | BLIND=${row.blind}`);
  }

  // Per-class F1 on STRICT BLIND EXAM using Linear(reg=0.02)
  const best = trainLinear(train, 480, 0.85, 0.02);
  console.log("\nPer-class Precision / Recall / F1 on STRICT BLIND EXAM (120 prompts):");
  const preds = blind.map((r) => argmax(predictOrderAction(best, r.input).probs));
  const perClass: Record<string, { p: number; r: number; f1: number }> = {};
  for (let k = 0; k < orderActions.length; k++) {
    let tp = 0, fp = 0, fn = 0;
    for (let i = 0; i < blind.length; i++) {
      if (preds[i] === k && blind[i].target === k) tp++;
      else if (preds[i] === k && blind[i].target !== k) fp++;
      else if (preds[i] !== k && blind[i].target === k) fn++;
    }
    const p = tp / Math.max(1, tp + fp);
    const r = tp / Math.max(1, tp + fn);
    const f1 = (2 * p * r) / Math.max(1e-9, p + r);
    perClass[orderActions[k]] = { p: +p.toFixed(3), r: +r.toFixed(3), f1: +f1.toFixed(3) };
    console.log(`  ${orderActions[k].padEnd(22)} P=${(p * 100).toFixed(0).padStart(3)}%  R=${(r * 100).toFixed(0).padStart(3)}%  F1=${(f1 * 100).toFixed(1).padStart(5)}%`);
  }

  await writeFile("training/order-action-r10-benchmark.json", JSON.stringify({ date: new Date().toISOString(), results, perClass }, null, 2));
  console.log("\nSaved training/order-action-r10-benchmark.json");
}

main();
