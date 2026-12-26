import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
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

function buildFeatures(text: string, vocab: string[], onnx?: number[]) {
  const clean = stripContrastiveClause(text.toLowerCase()).replace(/[^a-z0-9\s']/g, " ");
  const words = clean.split(/\s+/).filter(Boolean);
  const bag = new Set<string>(words);
  for (let i = 0; i + 1 < words.length; i++) bag.add(words[i] + "_" + words[i + 1]);
  const base = extractOrderFeatures(text, []).slice(0, 20);
  const bow = vocab.map((tok) => (bag.has(tok) ? 1 : 0));
  return onnx ? [...onnx, ...base, ...bow] : [...base, ...bow];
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
    weights: Array.from({ length: K }, (_, k) => Array.from(W.subarray(k * D, (k + 1) * D))),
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

function evalSet(name: string, rows: Sample[], model: OrderActionAdapter, showErrs = false) {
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
  console.log(`${name.padEnd(32)} ${ok}/${rows.length} (${((ok / rows.length) * 100).toFixed(1)}%) | loss=${(loss / rows.length).toFixed(4)}`);
  if (showErrs && errs.length) for (const e of errs) console.log(e);
  return { ok, total: rows.length, loss: loss / rows.length, errs };
}

async function main() {
  const onnxCache: Record<string, number[]> = JSON.parse(
    await readFile("data/cloud-replies/order-action-onnx.json", "utf8"),
  );
  console.log(`Loaded ONNX cache: ${Object.keys(onnxCache).length} SmolLM2-135M-Instruct feature vectors`);

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const trainSet = new Set<string>();
  const rawTrain: { text: string; target: number }[] = [];
  const rawTest: { text: string; target: number }[] = [];
  const rawBlind: { text: string; target: number }[] = [];
  for (let target = 0; target < orderActions.length; target++) {
    const label = orderActions[target];
    for (const t of [...orderActionExamples[label].train, ...orderHardTrain[label]]) {
      const k = norm(t);
      assert(!trainSet.has(k), `Duplicate: ${t}`);
      trainSet.add(k);
      rawTrain.push({ text: t, target });
    }
    for (const t of orderActionExamples[label].test) {
      assert(!trainSet.has(norm(t)), `Leak test: ${t}`);
      rawTest.push({ text: t, target });
    }
    for (const t of orderBlindExam[label]) {
      assert(!trainSet.has(norm(t)), `Leak blind: ${t}`);
      rawBlind.push({ text: t, target });
    }
  }

  const vocab = buildVocab(rawTrain.map((r) => r.text), 320);
  const pack = (arr: { text: string; target: number }[], mode: "onnx" | "text" | "fused"): Sample[] =>
    arr.map((r) => ({
      text: r.text,
      target: r.target,
      input:
        mode === "onnx"
          ? onnxCache[r.text]
          : mode === "text"
            ? buildFeatures(r.text, vocab)
            : buildFeatures(r.text, vocab, onnxCache[r.text]),
    }));

  // 1. Compare ONNX-only vs Text/Cue/Bigram-only vs FUSED (ONNX + Cues + Bigrams)
  for (const mode of ["onnx", "text", "fused"] as const) {
    const tr = pack(rawTrain, mode);
    const te = pack(rawTest, mode);
    const bl = pack(rawBlind, mode);
    const folds = stratifiedFolds(tr, 5);
    let bestReg = 0.02;
    let bestAcc = -1;
    let bestLoss = Infinity;
    console.log(`\n=== Mode: ${mode.toUpperCase()} (${tr[0].input.length} dims) ===`);
    for (const reg of [0.005, 0.01, 0.02, 0.04, 0.08, 0.15]) {
      let ok = 0;
      let lsum = 0;
      for (let f = 0; f < 5; f++) {
        const val = folds[f];
        const ft = folds.flatMap((x, i) => (i === f ? [] : x));
        const m = trainLinear(ft, 360, 0.85, reg);
        for (const r of val) {
          const p = predictOrderAction(m, r.input);
          if (argmax(p.probs) === r.target) ok++;
          lsum += logLoss(p.probs, r.target);
        }
      }
      const acc = ok / tr.length;
      const loss = lsum / tr.length;
      console.log(`  Linear(reg=${String(reg).padEnd(5)}) CV: ${ok}/${tr.length} (${(acc * 100).toFixed(1)}%) | loss=${loss.toFixed(4)}`);
      if (acc > bestAcc || (acc === bestAcc && loss < bestLoss)) {
        bestAcc = acc;
        bestLoss = loss;
        bestReg = reg;
      }
    }
    const finalM = trainLinear(tr, 450, 0.85, bestReg);
    evalSet(`[${mode}] Unseen test (146):`, te, finalM, false);
    evalSet(`[${mode}] STRICT BLIND (120):`, bl, finalM, mode === "fused");
  }

  // Also check lexical baseline after cue upgrade
  const lexT = rawTest.filter((r) => argmax(lexicalOrderScores(r.text)) === r.target).length;
  const lexB = rawBlind.filter((r) => argmax(lexicalOrderScores(r.text)) === r.target).length;
  console.log(`\nUpdated lexical baseline: unseen=${lexT}/${rawTest.length} (${((lexT / rawTest.length) * 100).toFixed(1)}%) | blind=${lexB}/${rawBlind.length} (${((lexB / rawBlind.length) * 100).toFixed(1)}%)`);
}

main();
