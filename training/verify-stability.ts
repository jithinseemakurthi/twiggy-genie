import { readFile } from "node:fs/promises";
import { fixTypos } from "../server/spellcheck.js";
import { stripContrastiveClause } from "../server/follow-up-tokens.js";
import { extractOrderFeatures, orderActions, predictOrderAction, type OrderActionAdapter } from "../server/order-action-tokens.js";
import { orderActionExamples } from "./order-action-examples.js";
import { orderBlindExam, orderHardTrain } from "./order-action-blind.js";

type Sample = { input: number[]; target: number };
const argmax = (v: ArrayLike<number>) => { let b = 0; for (let i = 1; i < v.length; i++) if (v[i] > v[b]) b = i; return b; };

function buildVocab(trainTexts: string[], maxSize = 360): string[] {
  const counts = new Map<string, number>();
  for (const raw of trainTexts) {
    const clean = stripContrastiveClause(raw.toLowerCase()).replace(/[^a-z0-9\s']/g, " ");
    const words = clean.split(/\s+/).filter((t) => t.length >= 2);
    for (const w of new Set(words)) counts.set(w, (counts.get(w) ?? 0) + 1);
    for (let i = 0; i + 1 < words.length; i++) counts.set(words[i] + "_" + words[i + 1], (counts.get(words[i] + "_" + words[i + 1]) ?? 0) + 1);
  }
  return [...counts.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, maxSize).map(([w]) => w);
}

function trainLinear(rows: Sample[], epochs: number, lr: number, reg: number): OrderActionAdapter {
  const N = rows.length, K = orderActions.length, D = rows[0].input.length;
  const mean = new Array<number>(D).fill(0);
  for (const r of rows) for (let j = 0; j < D; j++) mean[j] += r.input[j];
  for (let j = 0; j < D; j++) mean[j] /= N;
  const scale = new Array<number>(D).fill(0);
  for (const r of rows) for (let j = 0; j < D; j++) scale[j] += (r.input[j] - mean[j]) ** 2;
  for (let j = 0; j < D; j++) scale[j] = Math.sqrt(scale[j] / N) + 1e-4;
  const X = new Float64Array(N * D), Y = new Int32Array(N);
  for (let i = 0; i < N; i++) { Y[i] = rows[i].target; for (let j = 0; j < D; j++) X[i * D + j] = (rows[i].input[j] - mean[j]) / scale[j]; }
  const W = new Float64Array(K * D), B = new Float64Array(K), gW = new Float64Array(K * D), gB = new Float64Array(K), scores = new Float64Array(K), probs = new Float64Array(K);
  const invN = 1 / N;
  for (let ep = 0; ep < epochs; ep++) {
    const slr = lr * (0.5 + 0.5 * Math.cos((Math.PI * ep) / epochs));
    gW.fill(0); gB.fill(0);
    for (let i = 0; i < N; i++) {
      const xOff = i * D; let maxS = -Infinity;
      for (let k = 0; k < K; k++) { let s = B[k]; const rOff = k * D; for (let j = 0; j < D; j++) s += W[rOff + j] * X[xOff + j]; scores[k] = s; if (s > maxS) maxS = s; }
      let d = 0; for (let k = 0; k < K; k++) { const e = Math.exp(scores[k] - maxS); probs[k] = e; d += e; }
      for (let k = 0; k < K; k++) { const err = probs[k] / d - (Y[i] === k ? 1 : 0); gB[k] += err; const rOff = k * D; for (let j = 0; j < D; j++) gW[rOff + j] += err * X[xOff + j]; }
    }
    for (let k = 0; k < K; k++) { B[k] -= slr * gB[k] * invN; const rOff = k * D; for (let j = 0; j < D; j++) W[rOff + j] -= slr * (gW[rOff + j] * invN + reg * W[rOff + j]); }
  }
  return { mean, scale, weights: Array.from({ length: K }, (_, k) => Array.from(W.subarray(k * D, (k + 1) * D))), bias: Array.from(B), labels: [...orderActions] };
}

async function main() {
  const onnx: Record<string, number[]> = JSON.parse(await readFile("data/cloud-replies/order-action-onnx.json", "utf8"));
  const all: { raw: string; text: string; target: number }[] = [];
  for (let target = 0; target < orderActions.length; target++) {
    const a = orderActions[target];
    for (const raw of [...orderActionExamples[a].train, ...orderHardTrain[a], ...orderActionExamples[a].test, ...orderBlindExam[a]]) {
      all.push({ raw, text: fixTypos(raw.toLowerCase()), target });
    }
  }
  const accs: number[] = [];
  const losses: number[] = [];
  for (let seed = 1; seed <= 10; seed++) {
    let s = seed * 9773 + 17;
    const rand = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 0xffffffff; };
    const idx = all.map((_, i) => i);
    for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    const cut = Math.floor(all.length * 0.8);
    const trRaw = idx.slice(0, cut).map((i) => all[i]);
    const vaRaw = idx.slice(cut).map((i) => all[i]);
    const vocab = buildVocab(trRaw.map((r) => r.text), 360);
    const mk = (r: typeof all[0]): Sample => {
      const clean = stripContrastiveClause(r.text).replace(/[^a-z0-9\s']/g, " ");
      const words = clean.split(/\s+/).filter(Boolean);
      const bag = new Set<string>(words);
      for (let i = 0; i + 1 < words.length; i++) bag.add(words[i] + "_" + words[i + 1]);
      return { target: r.target, input: [...onnx[r.raw], ...extractOrderFeatures(r.text, []).slice(0, 20), ...vocab.map((t) => (bag.has(t) ? 1 : 0))] };
    };
    const m = trainLinear(trRaw.map(mk), 380, 0.85, 0.01);
    const va = vaRaw.map(mk);
    let ok = 0, ls = 0;
    for (const r of va) { const p = predictOrderAction(m, r.input).probs; if (argmax(p) === r.target) ok++; ls += -Math.log(Math.max(1e-9, p[r.target])); }
    const acc = ok / va.length, loss = ls / va.length;
    accs.push(acc); losses.push(loss);
    console.log(`  Seed ${String(seed).padStart(2)}: ${ok}/${va.length} (${(acc * 100).toFixed(1)}%) | loss=${loss.toFixed(4)}`);
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const std = (a: number[]) => Math.sqrt(a.reduce((x, y) => x + (y - mean(a)) ** 2, 0) / a.length);
  console.log(`\n10-Seed 80/20 Stability (732 prompts, 497 fused dims):`);
  console.log(`  Accuracy: ${(mean(accs) * 100).toFixed(2)}% ± ${(std(accs) * 100).toFixed(2)}% (min ${(Math.min(...accs) * 100).toFixed(1)}%, max ${(Math.max(...accs) * 100).toFixed(1)}%)`);
  console.log(`  Log-loss: ${mean(losses).toFixed(4)} ± ${std(losses).toFixed(4)}`);
}
main();
