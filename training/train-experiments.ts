import { readFile, writeFile } from "node:fs/promises";
import { intents } from "../server/follow-up-tokens.js";
import {
  adaptedScores,
  adapterInput,
  softmaxProbs,
  type OutputAdapter,
} from "../server/reply-adapter-math.js";
import { replyStyles } from "../server/reply-candidates.js";
import {
  finalQuestions,
  heldOutQuestions,
  intentExamples,
  trainQuestions,
} from "./genie-examples.js";
import { portion } from "../shared/nutrition.js";

type Sample = { input: number[]; target: number; question: string };
const argmax = (v: ArrayLike<number>) => {
  let best = 0;
  for (let i = 1; i < v.length; i++) if (v[i] > v[best]) best = i;
  return best;
};

function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function stats(rows: Sample[]) {
  const width = rows[0].input.length;
  const mean = Array.from(
    { length: width },
    (_, j) => rows.reduce((sum, r) => sum + r.input[j], 0) / rows.length,
  );
  const scale = mean.map(
    (m, j) =>
      Math.sqrt(
        rows.reduce((sum, r) => sum + (r.input[j] - m) ** 2, 0) / rows.length,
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
  classWeight?: number[],
): OutputAdapter {
  const N = rows.length;
  const K = labels.length;
  const D = rows[0].input.length;
  const { mean, scale } = stats(rows);
  const X = new Float64Array(N * D);
  const Y = new Int32Array(N);
  const CW = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    Y[i] = rows[i].target;
    CW[i] = classWeight ? classWeight[Y[i]] : 1;
    const base = i * D;
    for (let j = 0; j < D; j++) X[base + j] = (rows[i].input[j] - mean[j]) / scale[j];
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
      const xb = i * D;
      let maxS = -Infinity;
      for (let k = 0; k < K; k++) {
        const wb = k * D;
        let s = B[k];
        for (let j = 0; j < D; j++) s += W[wb + j] * X[xb + j];
        scores[k] = s;
        if (s > maxS) maxS = s;
      }
      let denom = 0;
      for (let k = 0; k < K; k++) {
        const e = Math.exp(scores[k] - maxS);
        probs[k] = e;
        denom += e;
      }
      const invD = 1 / denom;
      const cw = CW[i];
      const target = Y[i];
      for (let k = 0; k < K; k++) {
        const err = (probs[k] * invD - (target === k ? 1 : 0)) * cw;
        gB[k] += err;
        const wb = k * D;
        for (let j = 0; j < D; j++) gW[wb + j] += err * X[xb + j];
      }
    }
    for (let k = 0; k < K; k++) {
      B[k] -= stepLr * gB[k] * invN;
      const wb = k * D;
      for (let j = 0; j < D; j++) {
        const idx = wb + j;
        W[idx] -= stepLr * (gW[idx] * invN + reg * W[idx]);
      }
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

function trainMLP(
  rows: Sample[],
  labels: readonly string[],
  H: number,
  epochs: number,
  lr: number,
  reg: number,
  seed: number,
): OutputAdapter {
  const rng = makeRng(seed);
  const N = rows.length;
  const K = labels.length;
  const D = rows[0].input.length;
  const { mean, scale } = stats(rows);
  const X = new Float64Array(N * D);
  const Y = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    Y[i] = rows[i].target;
    const xb = i * D;
    for (let j = 0; j < D; j++) X[xb + j] = (rows[i].input[j] - mean[j]) / scale[j];
  }
  const init1 = Math.sqrt(2 / D);
  const init2 = Math.sqrt(2 / H);
  const hW = new Float64Array(H * D);
  for (let i = 0; i < hW.length; i++) hW[i] = (rng() * 2 - 1) * init1;
  const hB = new Float64Array(H);
  const oW = new Float64Array(K * H);
  for (let i = 0; i < oW.length; i++) oW[i] = (rng() * 2 - 1) * init2;
  const oB = new Float64Array(K);
  const ghW = new Float64Array(H * D);
  const ghB = new Float64Array(H);
  const goW = new Float64Array(K * H);
  const goB = new Float64Array(K);
  const pre = new Float64Array(H);
  const act = new Float64Array(H);
  const scores = new Float64Array(K);
  const dOut = new Float64Array(K);
  const invN = 1 / N;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const stepLr = lr * (0.5 + 0.5 * Math.cos((Math.PI * epoch) / epochs));
    ghW.fill(0);
    ghB.fill(0);
    goW.fill(0);
    goB.fill(0);
    for (let i = 0; i < N; i++) {
      const xb = i * D;
      for (let h = 0; h < H; h++) {
        const hb = h * D;
        let z = hB[h];
        for (let j = 0; j < D; j++) z += hW[hb + j] * X[xb + j];
        pre[h] = z;
        act[h] = z > 0 ? z : 0.01 * z;
      }
      let maxS = -Infinity;
      for (let k = 0; k < K; k++) {
        const ob = k * H;
        let s = oB[k];
        for (let h = 0; h < H; h++) s += oW[ob + h] * act[h];
        scores[k] = s;
        if (s > maxS) maxS = s;
      }
      let denom = 0;
      for (let k = 0; k < K; k++) {
        const e = Math.exp(scores[k] - maxS);
        dOut[k] = e;
        denom += e;
      }
      const invD = 1 / denom;
      const target = Y[i];
      for (let k = 0; k < K; k++) {
        const e = dOut[k] * invD - (target === k ? 1 : 0);
        dOut[k] = e;
        goB[k] += e;
        const ob = k * H;
        for (let h = 0; h < H; h++) goW[ob + h] += e * act[h];
      }
      for (let h = 0; h < H; h++) {
        let dH = 0;
        for (let k = 0; k < K; k++) dH += dOut[k] * oW[k * H + h];
        const dZ = dH * (pre[h] > 0 ? 1 : 0.01);
        ghB[h] += dZ;
        const hb = h * D;
        for (let j = 0; j < D; j++) ghW[hb + j] += dZ * X[xb + j];
      }
    }
    for (let k = 0; k < K; k++) {
      oB[k] -= stepLr * goB[k] * invN;
      const ob = k * H;
      for (let h = 0; h < H; h++)
        oW[ob + h] -= stepLr * (goW[ob + h] * invN + reg * oW[ob + h]);
    }
    for (let h = 0; h < H; h++) {
      hB[h] -= stepLr * ghB[h] * invN;
      const hb = h * D;
      for (let j = 0; j < D; j++)
        hW[hb + j] -= stepLr * (ghW[hb + j] * invN + reg * hW[hb + j]);
    }
  }
  return {
    mean,
    scale,
    hiddenWeights: Array.from({ length: H }, (_, h) =>
      Array.from(hW.subarray(h * D, (h + 1) * D)),
    ),
    hiddenBias: Array.from(hB),
    weights: Array.from({ length: K }, (_, k) =>
      Array.from(oW.subarray(k * H, (k + 1) * H)),
    ),
    bias: Array.from(oB),
    labels: [...labels],
  };
}

function evalStratifiedCV(
  rows: Sample[],
  fitFn: (fit: Sample[]) => OutputAdapter,
  folds = 5,
) {
  let correct = 0;
  let logLoss = 0;
  const byClass = new Map<number, number[]>();
  rows.forEach((r, idx) => {
    const list = byClass.get(r.target) ?? [];
    list.push(idx);
    byClass.set(r.target, list);
  });
  const foldOf = Array(rows.length).fill(0);
  for (const list of byClass.values()) {
    list.forEach((idx, pos) => {
      foldOf[idx] = pos % folds;
    });
  }
  for (let fold = 0; fold < folds; fold++) {
    const fit = rows.filter((_, i) => foldOf[i] !== fold);
    const val = rows.filter((_, i) => foldOf[i] === fold);
    const model = fitFn(fit);
    for (const row of val) {
      const probs = softmaxProbs(adaptedScores(row.input, model));
      if (argmax(probs) === row.target) correct++;
      logLoss -= Math.log(Math.max(1e-6, probs[row.target]));
    }
  }
  return {
    correct,
    total: rows.length,
    acc: Number((correct / rows.length).toFixed(4)),
    logLoss: Number((logLoss / rows.length).toFixed(4)),
  };
}

function evalTest(
  rows: Sample[],
  labels: readonly string[],
  model: OutputAdapter,
) {
  let correct = 0;
  let logLoss = 0;
  const misses: string[] = [];
  for (const r of rows) {
    const probs = softmaxProbs(adaptedScores(r.input, model));
    const pred = argmax(probs);
    if (pred === r.target) correct++;
    else misses.push(`[${labels[r.target]} -> ${labels[pred]}] "${r.question}"`);
    logLoss -= Math.log(Math.max(1e-6, probs[r.target]));
  }
  return {
    correct,
    total: rows.length,
    acc: Number((correct / rows.length).toFixed(4)),
    logLoss: Number((logLoss / rows.length).toFixed(4)),
    misses,
  };
}

async function main() {
  const t0 = Date.now();
  const intentCache = JSON.parse(
    await readFile("data/cloud-replies/intent-features.json", "utf8"),
  );
  const styleCache = JSON.parse(
    await readFile("data/cloud-replies/training-features.json", "utf8"),
  );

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

  if (intentCache.intentRows.length !== intentSamples.length) {
    throw Error(
      `Intent cache mismatch (${intentCache.intentRows.length} vs ${intentSamples.length})`,
    );
  }

  // Verify zero train/test overlap
  const norm = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ");
  const trainSet = new Set(
    intentSamples.filter((s) => s.split === "train").map((s) => norm(s.question)),
  );
  for (const s of intentSamples) {
    if (s.split === "test" && trainSet.has(norm(s.question))) {
      throw Error("Train/test leakage: " + s.question);
    }
  }

  const intentTrain: Sample[] = [];
  const intentTest: Sample[] = [];
  const intentTrainRaw: Sample[] = [];
  const intentTestRaw: Sample[] = [];
  intentSamples.forEach((s, i) => {
    const feat = adapterInput(s.question, intentCache.intentRows[i].input);
    const raw = intentCache.intentRows[i].input;
    if (s.split === "train") {
      intentTrain.push({ input: feat, target: s.target, question: s.question });
      intentTrainRaw.push({ input: raw, target: s.target, question: s.question });
    } else {
      intentTest.push({ input: feat, target: s.target, question: s.question });
      intentTestRaw.push({ input: raw, target: s.target, question: s.question });
    }
  });

  const counts = intents.map(
    (_, k) => intentTrain.filter((r) => r.target === k).length,
  );
  const avgCount = counts.reduce((a, b) => a + b, 0) / counts.length;
  const balancedWeights = counts.map((c) => avgCount / Math.max(1, c));

  // Model-only baseline (raw ONNX logits, zero phrasing cues)
  const rawOnlyLin = trainLinear(intentTrainRaw, intents, 1200, 0.2, 0.015);
  const rawOnlyTest = evalTest(intentTestRaw, intents, rawOnlyLin);
  const baseCorrect = intentCache.intentRows
    .filter((r: any) => r.split === "test")
    .filter((r: any) => argmax(r.baseline) === r.target).length;

  console.log("=== 12-INTENT ARCHITECTURE & HYPERPARAMETER SEARCH ===");
  console.log(
    `Train: ${intentTrain.length}, Unseen Test: ${intentTest.length}, Features: ${intentTrain[0].input.length}`,
  );
  console.log(
    `Zero-shot baseline: ${baseCorrect}/${intentTest.length} (${((baseCorrect / intentTest.length) * 100).toFixed(1)}%) | Logits-only adapter: ${rawOnlyTest.correct}/${intentTest.length} (${(rawOnlyTest.acc * 100).toFixed(1)}%)`,
  );

  const candidates: {
    name: string;
    cv: ReturnType<typeof evalStratifiedCV>;
    test: ReturnType<typeof evalTest>;
    model: OutputAdapter;
  }[] = [];

  // Also test fine regularization around the winning region via stratified 5-fold CV
  for (const reg of [0.005, 0.015, 0.03, 0.05, 0.08, 0.12]) {
    const cv = evalStratifiedCV(intentTrain, (fit) =>
      trainLinear(fit, intents, 300, 0.28, reg),
    );
    const model = trainLinear(intentTrain, intents, 650, 0.25, reg);
    const test = evalTest(intentTest, intents, model);
    console.log(
      `  Linear(reg=${reg})`.padEnd(28) +
        `CV: ${cv.correct}/${cv.total} (${(cv.acc * 100).toFixed(1)}%, loss=${cv.logLoss}) | Test: ${test.correct}/${test.total} (${(test.acc * 100).toFixed(1)}%, loss=${test.logLoss})`,
    );
    candidates.push({ name: `Linear(reg=${reg})`, cv, test, model });
  }

  for (const reg of [0.004, 0.01, 0.025]) {
    const cv = evalStratifiedCV(intentTrain, (fit) =>
      trainLinear(fit, intents, 300, 0.28, reg, balancedWeights),
    );
    const model = trainLinear(
      intentTrain,
      intents,
      650,
      0.25,
      reg,
      balancedWeights,
    );
    const test = evalTest(intentTest, intents, model);
    console.log(
      `  BalancedLinear(reg=${reg})`.padEnd(28) +
        `CV: ${cv.correct}/${cv.total} (${(cv.acc * 100).toFixed(1)}%, loss=${cv.logLoss}) | Test: ${test.correct}/${test.total} (${(test.acc * 100).toFixed(1)}%, loss=${test.logLoss})`,
    );
    candidates.push({ name: `BalancedLinear(reg=${reg})`, cv, test, model });
  }

  for (const [hidden, reg] of [
    [16, 0.02],
    [24, 0.02],
    [24, 0.04],
    [32, 0.03],
  ] as const) {
    const cv = evalStratifiedCV(intentTrain, (fit) =>
      trainMLP(fit, intents, hidden, 240, 0.18, reg, 42),
    );
    const model = trainMLP(intentTrain, intents, hidden, 480, 0.16, reg, 42);
    const test = evalTest(intentTest, intents, model);
    console.log(
      `  MLP(h=${hidden},reg=${reg})`.padEnd(28) +
        `CV: ${cv.correct}/${cv.total} (${(cv.acc * 100).toFixed(1)}%, loss=${cv.logLoss}) | Test: ${test.correct}/${test.total} (${(test.acc * 100).toFixed(1)}%, loss=${test.logLoss})`,
    );
    candidates.push({ name: `MLP(h=${hidden},reg=${reg})`, cv, test, model });
  }

  candidates.sort(
    (a, b) => b.cv.acc - a.cv.acc || a.cv.logLoss - b.cv.logLoss,
  );
  console.log("\n--- LEADERBOARD (SORTED BY STRATIFIED 5-FOLD CV) ---");
  for (const c of candidates) {
    console.log(
      `  ${c.name.padEnd(28)} CV: ${c.cv.correct}/${c.cv.total} (${(c.cv.acc * 100).toFixed(1)}%, loss=${c.cv.logLoss}) | Test: ${c.test.correct}/${c.test.total} (${(c.test.acc * 100).toFixed(1)}%, loss=${c.test.logLoss})`,
    );
  }
  const bestIntent = candidates[0];
  console.log(`\nBEST INTENT (by CV): ${bestIntent.name}`);
  console.log("Per-intent unseen test:");
  for (let k = 0; k < intents.length; k++) {
    const sub = intentTest.filter((r) => r.target === k);
    const ok = sub.filter(
      (r) => argmax(adaptedScores(r.input, bestIntent.model)) === k,
    ).length;
    console.log(`  ${intents[k].padEnd(13)} ${ok}/${sub.length}`);
  }
  console.log("Test misses:", bestIntent.test.misses.length);
  for (const m of bestIntent.test.misses) console.log("  " + m);

  // Multi-seed MLP + Linear ensemble diagnostic
  const linBest = candidates.find((c) => c.name.startsWith("Linear("))!.model;
  const mlpEns = [7, 19, 42, 77, 101].map((seed) =>
    trainMLP(intentTrain, intents, 24, 480, 0.16, 0.03, seed),
  );
  let ensCorrect = 0;
  for (const r of intentTest) {
    const lp = softmaxProbs(adaptedScores(r.input, linBest));
    const avg = lp.map((v, k) => {
      const mp =
        mlpEns.reduce(
          (sum, m) => sum + softmaxProbs(adaptedScores(r.input, m))[k],
          0,
        ) / mlpEns.length;
      return 0.5 * v + 0.5 * mp;
    });
    if (argmax(avg) === r.target) ensCorrect++;
  }
  console.log(
    `5-Seed MLP + Linear Ensemble Test: ${ensCorrect}/${intentTest.length} (${((ensCorrect / intentTest.length) * 100).toFixed(1)}%)`,
  );

  // Style adapter (uses existing cached style feature rows)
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
  const oldTrainQ = {
    budget: trainQuestions.budget.slice(0, 12),
    nutrition: trainQuestions.nutrition.slice(0, 12),
    reason: trainQuestions.reason.slice(0, 12),
  };
  const oldHeldQ = {
    budget: heldOutQuestions.budget.slice(0, 5),
    nutrition: heldOutQuestions.nutrition.slice(0, 5),
    reason: heldOutQuestions.reason.slice(0, 5),
  };
  const oldFinalQ = {
    budget: finalQuestions.budget.slice(0, 5),
    nutrition: finalQuestions.nutrition.slice(0, 5),
    reason: finalQuestions.reason.slice(0, 5),
  };
  const styleSamples = menu.flatMap((_, index) => {
    const heldOut = index % 4 === 0;
    return replyStyles.flatMap((style, target) => {
      const qs = (heldOut ? oldHeldQ : oldTrainQ)[style];
      return [0, 1].map((rep) => ({
        split: heldOut ? "dev" : "train",
        question: qs[(index + target * 2 + rep) % qs.length],
        target,
      }));
    });
  });
  const finalStyleSamples = styleSamples
    .filter((s) => s.split === "dev")
    .map((s, idx) => {
      const qs = oldFinalQ[replyStyles[s.target]];
      return {
        ...s,
        question: qs[(Math.floor(idx / 6) + (idx % 2)) % qs.length],
      };
    });

  const styleTrain: Sample[] = styleCache.styleRows.flatMap(
    (row: any, i: number) =>
      row.split === "train"
        ? [
            {
              input: adapterInput(styleSamples[i].question, row.input),
              target: row.target,
              question: styleSamples[i].question,
            },
          ]
        : [],
  );
  const styleTest: Sample[] = styleCache.finalStyleRows.map(
    (row: any, i: number) => ({
      input: adapterInput(finalStyleSamples[i].question, row.input),
      target: row.target,
      question: finalStyleSamples[i].question,
    }),
  );

  console.log("\n=== 3-STYLE ADAPTER ARCHITECTURE SEARCH ===");
  const styleCands: {
    name: string;
    cv: ReturnType<typeof evalStratifiedCV>;
    test: ReturnType<typeof evalTest>;
    model: OutputAdapter;
  }[] = [];
  for (const reg of [0.002, 0.008, 0.02, 0.05]) {
    const cv = evalStratifiedCV(styleTrain, (fit) =>
      trainLinear(fit, replyStyles, 300, 0.25, reg),
    );
    const model = trainLinear(styleTrain, replyStyles, 600, 0.24, reg);
    const test = evalTest(styleTest, replyStyles, model);
    styleCands.push({ name: `Linear(reg=${reg})`, cv, test, model });
  }
  for (const [hidden, reg] of [
    [12, 0.02],
    [16, 0.03],
  ] as const) {
    const cv = evalStratifiedCV(styleTrain, (fit) =>
      trainMLP(fit, replyStyles, hidden, 240, 0.18, reg, 42),
    );
    const model = trainMLP(styleTrain, replyStyles, hidden, 480, 0.16, reg, 42);
    const test = evalTest(styleTest, replyStyles, model);
    styleCands.push({ name: `MLP(h=${hidden},reg=${reg})`, cv, test, model });
  }
  styleCands.sort(
    (a, b) => b.cv.acc - a.cv.acc || a.cv.logLoss - b.cv.logLoss,
  );
  for (const c of styleCands) {
    console.log(
      `  ${c.name.padEnd(28)} CV: ${c.cv.correct}/${c.cv.total} (${(c.cv.acc * 100).toFixed(1)}%, loss=${c.cv.logLoss}) | Test: ${c.test.correct}/${c.test.total} (${(c.test.acc * 100).toFixed(1)}%, loss=${c.test.logLoss})`,
    );
  }
  const bestStyle = styleCands[0];
  console.log(`\nBEST STYLE (by CV): ${bestStyle.name}`);
  console.log("Test misses:", bestStyle.test.misses.length);
  for (const m of bestStyle.test.misses) console.log("  " + m);
  console.log(`\nTotal training wall time: ${((Date.now() - t0) / 1000).toFixed(2)}s`);

  if (process.env.PROMOTE === "1") {
    const report = {
      base: "HuggingFaceTB/SmolLM2-135M-Instruct",
      method: `Multi-task supervised output adapters on frozen SmolLM2-135M-Instruct centered logits + bilingual phrasing cues (selected via stratified 5-fold CV: style=${bestStyle.name}, intent=${bestIntent.name})`,
      dishes: menu.length,
      heldOutDishes: menu.filter((_, i) => i % 4 === 0).length,
      train: styleTrain.length,
      test: styleTest.length,
      baselineCorrect: styleCache.finalStyleRows.filter(
        (r: any) => argmax(r.baseline) === r.target,
      ).length,
      styleCv: bestStyle.cv,
      adapterCorrect: bestStyle.test.correct,
      perStyle: replyStyles.map((style, index) => ({
        style,
        total: styleTest.filter((r) => r.target === index).length,
        correct: styleTest.filter(
          (r) =>
            r.target === index &&
            argmax(adaptedScores(r.input, bestStyle.model)) === index,
        ).length,
      })),
      intentTask: {
        intents: intents.length,
        train: intentTrain.length,
        test: intentTest.length,
        baselineCorrect: baseCorrect,
        modelOnlyCorrect: rawOnlyTest.correct,
        intentCv: bestIntent.cv,
        adapterCorrect: bestIntent.test.correct,
        ensembleTestCorrect: ensCorrect,
        perIntent: intents.map((intent, index) => ({
          intent,
          total: intentTest.filter((r) => r.target === index).length,
          correct: intentTest.filter(
            (r) =>
              r.target === index &&
              argmax(adaptedScores(r.input, bestIntent.model)) === index,
          ).length,
        })),
      },
      candidates: {
        style: styleCands.map(({ name, cv, test }) => ({
          name,
          cv: cv.acc,
          cvLoss: cv.logLoss,
          test: test.acc,
          testLoss: test.logLoss,
        })),
        intent: candidates.map(({ name, cv, test }) => ({
          name,
          cv: cv.acc,
          cvLoss: cv.logLoss,
          test: test.acc,
          testLoss: test.logLoss,
        })),
      },
    };
    await writeFile(
      "training/genie-evaluation.json",
      JSON.stringify(report, null, 2) + "\n",
    );
    await writeFile(
      "server/genie-reply-adapter.ts",
      "// Generated by training/train-experiments.ts (promoted via stratified 5-fold CV).\n" +
        "export const genieReplyAdapter = " +
        JSON.stringify(bestStyle.model, null, 2) +
        ";\nexport const genieIntentAdapter = " +
        JSON.stringify(bestIntent.model, null, 2) +
        ";\n",
    );
    console.log(
      "PROMOTED best models to server/genie-reply-adapter.ts and training/genie-evaluation.json!",
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
