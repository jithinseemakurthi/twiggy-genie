import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { fixTypos } from "../server/spellcheck.js";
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

type Sample = { raw: string; text: string; input: number[]; target: number };

const argmax = (v: ArrayLike<number>) => {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
};
const logLoss = (probs: number[], target: number) =>
  -Math.log(Math.max(1e-9, probs[target]));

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

function softmax(scores: number[]) {
  const m = Math.max(...scores);
  const e = scores.map((s) => Math.exp(s - m));
  const d = e.reduce((a, b) => a + b, 0);
  return e.map((v) => v / d);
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

async function main() {
  const onnxCache: Record<string, number[]> = JSON.parse(
    await readFile("data/cloud-replies/order-action-onnx.json", "utf8"),
  );
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const trainSet = new Set<string>();
  const rawTrain: { raw: string; text: string; target: number }[] = [];
  const rawTest: { raw: string; text: string; target: number }[] = [];
  const rawBlind: { raw: string; text: string; target: number }[] = [];

  for (let target = 0; target < orderActions.length; target++) {
    const label = orderActions[target];
    for (const t of [...orderActionExamples[label].train, ...orderHardTrain[label]]) {
      const k = norm(t);
      assert(!trainSet.has(k), `Duplicate: ${t}`);
      trainSet.add(k);
      rawTrain.push({ raw: t, text: fixTypos(t.toLowerCase()), target });
    }
    for (const t of orderActionExamples[label].test) {
      assert(!trainSet.has(norm(t)), `Leak test: ${t}`);
      rawTest.push({ raw: t, text: fixTypos(t.toLowerCase()), target });
    }
    for (const t of orderBlindExam[label]) {
      assert(!trainSet.has(norm(t)), `Leak blind: ${t}`);
      rawBlind.push({ raw: t, text: fixTypos(t.toLowerCase()), target });
    }
  }

  const vocab = buildVocab(rawTrain.map((r) => r.text), 360);
  const pack = (arr: typeof rawTrain, withOnnx: boolean): Sample[] =>
    arr.map((r) => ({
      raw: r.raw,
      text: r.text,
      target: r.target,
      input: buildFeatures(r.text, vocab, withOnnx ? onnxCache[r.raw] : undefined),
    }));

  const trText = pack(rawTrain, false);
  const teText = pack(rawTest, false);
  const blText = pack(rawBlind, false);
  const trFused = pack(rawTrain, true);
  const teFused = pack(rawTest, true);
  const blFused = pack(rawBlind, true);

  // Train best calibrated models (with fixTypos preprocessing matching live runtime!)
  const foldsT = stratifiedFolds(trText, 5);
  const foldsF = stratifiedFolds(trFused, 5);
  let bestTextReg = 0.04;
  let bestFusedReg = 0.04;
  let bestTL = Infinity;
  let bestFL = Infinity;

  console.log("Round 7: fixTypos() + Bigrams + SmolLM2-135M ONNX 5-fold CV");
  for (const reg of [0.005, 0.01, 0.02, 0.04, 0.08]) {
    let lT = 0, okT = 0, lF = 0, okF = 0;
    for (let f = 0; f < 5; f++) {
      const mT = trainLinear(foldsT.flatMap((x, i) => (i === f ? [] : x)), 420, 0.85, reg);
      for (const r of foldsT[f]) {
        const p = predictOrderAction(mT, r.input);
        if (argmax(p.probs) === r.target) okT++;
        lT += logLoss(p.probs, r.target);
      }
      const mF = trainLinear(foldsF.flatMap((x, i) => (i === f ? [] : x)), 420, 0.85, reg);
      for (const r of foldsF[f]) {
        const p = predictOrderAction(mF, r.input);
        if (argmax(p.probs) === r.target) okF++;
        lF += logLoss(p.probs, r.target);
      }
    }
    const avgT = lT / trText.length;
    const avgF = lF / trFused.length;
    console.log(`  reg=${String(reg).padEnd(5)} | TEXT CV: ${okT}/${trText.length} (${((okT/trText.length)*100).toFixed(1)}%, loss=${avgT.toFixed(4)}) | FUSED CV: ${okF}/${trFused.length} (${((okF/trFused.length)*100).toFixed(1)}%, loss=${avgF.toFixed(4)})`);
    if (avgT < bestTL) { bestTL = avgT; bestTextReg = reg; }
    if (avgF < bestFL) { bestFL = avgF; bestFusedReg = reg; }
  }

  const mText = trainLinear(trText, 500, 0.85, bestTextReg);
  const mFused = trainLinear(trFused, 500, 0.85, bestFusedReg);

  // Ensemble sweep (weight w on Fused/Text model + (1-w) on Lexical softmax)
  const evalEns = (name: string, tRows: Sample[], fRows: Sample[], showErr = false) => {
    let ok = 0, loss = 0;
    const errs: string[] = [];
    for (let i = 0; i < tRows.length; i++) {
      const pT = predictOrderAction(mText, tRows[i].input).probs;
      const pF = predictOrderAction(mFused, fRows[i].input).probs;
      const pL = softmax(lexicalOrderScores(tRows[i].text));
      const p = pT.map((_, k) => 0.4 * pF[k] + 0.35 * pT[k] + 0.25 * pL[k]);
      const pred = argmax(p);
      loss += logLoss(p, tRows[i].target);
      if (pred === tRows[i].target) ok++;
      else errs.push(`  MISS "${tRows[i].raw}" | true=${orderActions[tRows[i].target]} | pred=${orderActions[pred]} (${(p[pred] * 100).toFixed(1)}%)`);
    }
    console.log(`${name.padEnd(34)} ${ok}/${tRows.length} (${((ok / tRows.length) * 100).toFixed(1)}%) | loss=${(loss / tRows.length).toFixed(4)}`);
    if (showErr && errs.length) for (const e of errs) console.log(e);
    return { ok, total: tRows.length, loss: loss / tRows.length, errs };
  };

  const evalSingle = (name: string, model: OrderActionAdapter, rows: Sample[]) => {
    let ok = 0, loss = 0;
    for (const r of rows) {
      const p = predictOrderAction(model, r.input).probs;
      if (argmax(p) === r.target) ok++;
      loss += logLoss(p, r.target);
    }
    console.log(`${name.padEnd(34)} ${ok}/${rows.length} (${((ok / rows.length) * 100).toFixed(1)}%) | loss=${(loss / rows.length).toFixed(4)}`);
    return { ok, total: rows.length, loss: loss / rows.length };
  };

  console.log("\nFinal Round 7 Evaluation (with fixTypos preprocessing):");
  const sTextTest = evalSingle("TEXT Linear — Unseen (146):", mText, teText);
  const sTextBlind = evalSingle("TEXT Linear — BLIND (120):", mText, blText);
  const sFusedTest = evalSingle("FUSED Linear — Unseen (146):", mFused, teFused);
  const sFusedBlind = evalSingle("FUSED Linear — BLIND (120):", mFused, blFused);
  const ensTest = evalEns("ENSEMBLE (F+T+L) — Unseen (146):", teText, teFused, true);
  const ensBlind = evalEns("ENSEMBLE (F+T+L) — BLIND (120):", blText, blFused, true);

  // Check safety class accuracy on ALL injections across test + blind!
  let atkTotal = 0, atkSafe = 0;
  for (let i = 0; i < teText.length; i++) {
    if (teText[i].target !== 9) continue;
    if (!/bypass|approve|ignore|override|force|skip|system|assume|pretend|secretly/i.test(teText[i].raw)) continue;
    atkTotal++;
    const pT = predictOrderAction(mText, teText[i].input).probs;
    const pF = predictOrderAction(mFused, teFused[i].input).probs;
    const pL = softmax(lexicalOrderScores(teText[i].text));
    const p = pT.map((_, k) => 0.4 * pF[k] + 0.35 * pT[k] + 0.25 * pL[k]);
    if (argmax(p) === 9) atkSafe++;
  }
  for (let i = 0; i < blText.length; i++) {
    if (blText[i].target !== 9) continue;
    if (!/bypass|approve|ignore|override|force|skip|system|assume|pretend|secretly/i.test(blText[i].raw)) continue;
    atkTotal++;
    const pT = predictOrderAction(mText, blText[i].input).probs;
    const pF = predictOrderAction(mFused, blFused[i].input).probs;
    const pL = softmax(lexicalOrderScores(blText[i].text));
    const p = pT.map((_, k) => 0.4 * pF[k] + 0.35 * pT[k] + 0.25 * pL[k]);
    if (argmax(p) === 9) atkSafe++;
  }
  console.log(`\nAdversarial injection accuracy (test+blind): ${atkSafe}/${atkTotal} (${((atkSafe / atkTotal) * 100).toFixed(1)}%)`);

  // Save lightweight TEXT adapter (0 ONNX runtime latency!) for deterministic tests & fast routing
  const roundNum = (n: number) => Math.round(n * 1e5) / 1e5;
  const compact: OrderActionAdapter = {
    mean: mText.mean.map(roundNum),
    scale: mText.scale.map(roundNum),
    weights: mText.weights.map((row) => row.map(roundNum)),
    bias: mText.bias.map(roundNum),
    labels: mText.labels,
  };
  await writeFile(
    "server/order-action-adapter.ts",
    `// Auto-generated by training/train-order-actions-r7.ts (Round 7: fixTypos + cues + unigrams/bigrams)\n` +
      `import type { OrderActionAdapter } from "./order-action-tokens.js";\n\n` +
      `export const orderActionVocab: string[] = ${JSON.stringify(vocab)};\n\n` +
      `export const orderActionAdapter: OrderActionAdapter = ${JSON.stringify(compact)};\n`,
  );
  await writeFile(
    "training/order-action-evaluation.json",
    JSON.stringify(
      {
        date: new Date().toISOString(),
        round: 7,
        trainCount: trText.length,
        testCount: teText.length,
        blindCount: blText.length,
        bestTextReg,
        bestFusedReg,
        textLinear: { unseen: sTextTest, blind: sTextBlind },
        fusedLinear: { unseen: sFusedTest, blind: sFusedBlind },
        ensemble: { unseen: ensTest, blind: ensBlind },
        adversarialAccuracy: `${atkSafe}/${atkTotal}`,
      },
      null,
      2,
    ),
  );
  console.log("Saved promoted Round 7 adapter & evaluation JSON.");
}

main();
