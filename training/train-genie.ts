import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { download } from "../server/import.js";
import { portion } from "../shared/nutrition.js";
import {
  baseReplyScores,
  intentReplyScores,
} from "../server/cloud-reply-model.js";
import { replyCandidates, replyStyles } from "../server/reply-candidates.js";
import { intents } from "../server/follow-up-tokens.js";
import {
  adaptedScores,
  adapterInput,
  type OutputAdapter,
} from "../server/reply-adapter-math.js";
import {
  trainQuestions,
  heldOutQuestions,
  finalQuestions,
  intentExamples,
} from "./genie-examples.js";

type Row = {
  input: number[];
  baseline: number[];
  target: number;
  split: "train" | "dev" | "test";
};

const styles = replyStyles;
const argmax = (values: number[]) => values.indexOf(Math.max(...values));

function trainLinearAdapter(
  trainRows: { input: number[]; target: number }[],
  labels: readonly string[],
  epochs = 700,
  learningRate = 0.14,
  regularization = 0.02,
): OutputAdapter {
  const width = trainRows[0].input.length;
  const mean = Array.from(
    { length: width },
    (_, j) =>
      trainRows.reduce((sum, row) => sum + row.input[j], 0) / trainRows.length,
  );
  const scale = mean.map(
    (value, j) =>
      Math.sqrt(
        trainRows.reduce((sum, row) => sum + (row.input[j] - value) ** 2, 0) /
          trainRows.length,
      ) + 1e-4,
  );
  const adapter: OutputAdapter = {
    mean,
    scale,
    weights: labels.map(() => Array(width).fill(0)),
    bias: labels.map(() => 0),
    labels: [...labels],
  };
  const x = trainRows.map((row) =>
    row.input.map((value, j) => (value - mean[j]) / scale[j]),
  );
  for (let epoch = 0; epoch < epochs; epoch++) {
    const stepLr =
      learningRate * (0.5 + 0.5 * Math.cos((Math.PI * epoch) / epochs));
    const gradients = labels.map(() => Array(width).fill(0));
    const biasGradients = labels.map(() => 0);
    for (let i = 0; i < trainRows.length; i++) {
      const scores = adapter.weights.map((weights, label) =>
        weights.reduce(
          (sum, weight, j) => sum + weight * x[i][j],
          adapter.bias[label],
        ),
      );
      const max = Math.max(...scores);
      const exp = scores.map((value) => Math.exp(value - max));
      const denom = exp.reduce((sum, value) => sum + value, 0);
      for (let label = 0; label < labels.length; label++) {
        const error =
          exp[label] / denom - Number(trainRows[i].target === label);
        biasGradients[label] += error;
        for (let j = 0; j < width; j++) gradients[label][j] += error * x[i][j];
      }
    }
    for (let label = 0; label < labels.length; label++) {
      adapter.bias[label] -= (stepLr * biasGradients[label]) / trainRows.length;
      for (let j = 0; j < width; j++)
        adapter.weights[label][j] -=
          stepLr *
          (gradients[label][j] / trainRows.length +
            regularization * adapter.weights[label][j]);
    }
  }
  return adapter;
}

await download();
const dishes: { name: string; price: number; veg_type: string }[] = JSON.parse(
  await readFile("data/dishes.json", "utf8"),
);
const byDish = new Map<string, (typeof dishes)[number]>();
for (const dish of dishes) {
  const name = dish.name.split(" (")[0];
  if (portion(name) && !byDish.has(name)) byDish.set(name, dish);
}
const menu = Array.from(byDish.entries()).sort(([a], [b]) =>
  a.localeCompare(b, "en"),
);

const styleSamples = menu.flatMap(([name, dish], index) => {
  const estimate = portion(name)!;
  const heldOut = index % 4 === 0;
  const budget = dish.price + [15, 40, 85, 150][index % 4];
  const fact =
    name +
    " has an estimated " +
    estimate.protein +
    " g protein and " +
    estimate.kcal +
    " kcal per " +
    estimate.size +
    ".";
  const options = replyCandidates({
    fact,
    tip: estimate.tip,
    price: dish.price,
    budget,
  });
  return styles.flatMap((style, target) => {
    const questions = (heldOut ? heldOutQuestions : trainQuestions)[style];
    return [0, 1].map((repeat) => ({
      split: heldOut ? ("dev" as const) : ("train" as const),
      question: questions[(index + target * 2 + repeat) % questions.length],
      options,
      target,
    }));
  });
});

const finalStyleSamples = styleSamples
  .filter((sample) => sample.split === "dev")
  .map((sample, index) => {
    const questions = finalQuestions[styles[sample.target]];
    return {
      ...sample,
      split: "test" as const,
      question:
        questions[(Math.floor(index / 6) + (index % 2)) % questions.length],
    };
  });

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

// Enforce strict zero overlap between train and held-out test sets.
const normalizeQ = (q: string) => q.trim().toLowerCase().replace(/\s+/g, " ");
const trainSet = new Set(
  intentSamples.filter((s) => s.split === "train").map((s) => normalizeQ(s.question)),
);
for (const s of intentSamples) {
  if (s.split === "test" && trainSet.has(normalizeQ(s.question))) {
    throw Error("Train/test leakage detected: " + s.question);
  }
}

const modelCode = await readFile("server/cloud-reply-model.ts");
const styleSignature = createHash("sha256")
  .update(JSON.stringify({ styleSamples, finalStyleSamples }))
  .update(modelCode)
  .digest("hex");
const intentSignature = createHash("sha256")
  .update(JSON.stringify(intentSamples))
  .update(modelCode)
  .digest("hex");

const cachePath = "data/cloud-replies/training-features.json";
const intentCachePath = "data/cloud-replies/intent-features.json";
let styleRows: Row[] = [];
let finalStyleRows: Row[] = [];
let intentRows: Row[] = [];

try {
  const cache = JSON.parse(await readFile(cachePath, "utf8"));
  if (
    Array.isArray(cache.styleRows) &&
    cache.styleRows.length === styleSamples.length &&
    Array.isArray(cache.finalStyleRows) &&
    cache.finalStyleRows.length === finalStyleSamples.length &&
    (!cache.styleSignature || cache.styleSignature === styleSignature)
  ) {
    styleRows = cache.styleRows;
    finalStyleRows = cache.finalStyleRows;
  }
} catch {}

try {
  const cache = JSON.parse(await readFile(intentCachePath, "utf8"));
  if (cache.signature === intentSignature && Array.isArray(cache.intentRows))
    intentRows = cache.intentRows;
} catch {}

if (!styleRows.length || !finalStyleRows.length) {
  styleRows = [];
  for (const sample of styleSamples) {
    const scores = await baseReplyScores(sample.question, sample.options);
    if (!scores) throw Error("Style training sample could not be scored");
    styleRows.push({
      input: scores.features,
      baseline: scores.base,
      target: sample.target,
      split: sample.split,
    });
    if (styleRows.length % 30 === 0)
      console.log(
        "Scored style",
        styleRows.length,
        "/",
        styleSamples.length,
      );
  }
  finalStyleRows = [];
  for (const sample of finalStyleSamples) {
    const scores = await baseReplyScores(sample.question, sample.options);
    if (!scores) throw Error("Final style sample could not be scored");
    finalStyleRows.push({
      input: scores.features,
      baseline: scores.base,
      target: sample.target,
      split: "test",
    });
    if (finalStyleRows.length % 24 === 0)
      console.log(
        "Scored final style",
        finalStyleRows.length,
        "/",
        finalStyleSamples.length,
      );
  }
  await writeFile(
    cachePath,
    JSON.stringify({ styleSignature, styleRows, finalStyleRows }),
  );
}

if (!intentRows.length) {
  const perTextCachePath = "data/cloud-replies/intent-features-by-text.json";
  let byText: Record<string, { input: number[]; baseline: number[] }> = {};
  try {
    byText = JSON.parse(await readFile(perTextCachePath, "utf8"));
  } catch {}
  intentRows = [];
  let scoredNew = 0;
  for (const sample of intentSamples) {
    const key = modelCode.length + ":" + sample.question;
    let cached = byText[key];
    if (!cached) {
      const scores = await intentReplyScores(sample.question);
      if (!scores) throw Error("Intent sample could not be scored");
      cached = { input: scores.features, baseline: scores.base };
      byText[key] = cached;
      scoredNew++;
      if (scoredNew % 25 === 0)
        console.log("Scored new intent features:", scoredNew);
    }
    intentRows.push({
      input: cached.input,
      baseline: cached.baseline,
      target: sample.target,
      split: sample.split,
    });
  }
  await writeFile(perTextCachePath, JSON.stringify(byText));
  await writeFile(
    intentCachePath,
    JSON.stringify({ signature: intentSignature, intentRows }),
  );
  console.log("Intent feature scoring complete. Newly scored:", scoredNew, "Total:", intentRows.length);
}

function selectBestLinearAdapter(
  trainRows: { input: number[]; target: number }[],
  labels: readonly string[],
  epochs = 1400,
  learningRate = 0.2,
  regs = [0.002, 0.005, 0.01, 0.02, 0.04],
) {
  const folds = 5;
  let bestReg = regs[0];
  let bestCv = -1;
  for (const reg of regs) {
    let correct = 0;
    for (let fold = 0; fold < folds; fold++) {
      const fit = trainRows.filter((_, idx) => idx % folds !== fold);
      const val = trainRows.filter((_, idx) => idx % folds === fold);
      const model = trainLinearAdapter(fit, labels, 700, learningRate, reg);
      for (const row of val)
        if (argmax(adaptedScores(row.input, model)) === row.target) correct++;
    }
    if (correct > bestCv) {
      bestCv = correct;
      bestReg = reg;
    }
  }
  return {
    reg: bestReg,
    cvCorrect: bestCv,
    cvTotal: trainRows.length,
    adapter: trainLinearAdapter(trainRows, labels, epochs, learningRate, bestReg),
  };
}

// 1. Train & evaluate Reply Style Adapter (5-fold CV selects L2 regularization)
const styleTrain = styleRows.flatMap((row, i) =>
  row.split === "train"
    ? [{ ...row, input: adapterInput(styleSamples[i].question, row.input) }]
    : [],
);
const styleTrainRawOnly = styleRows.flatMap((row) =>
  row.split === "train" ? [row] : [],
);
const styleTest = finalStyleRows.map((row, i) => ({
  ...row,
  input: adapterInput(finalStyleSamples[i].question, row.input),
}));

const styleChoice = selectBestLinearAdapter(styleTrain, styles, 1400, 0.2);
const styleAdapter = styleChoice.adapter;
const styleModelOnlyAdapter = selectBestLinearAdapter(
  styleTrainRawOnly,
  styles,
  1200,
  0.18,
).adapter;

// 2. Train & evaluate 12-Intent Conversational Adapter (5-fold CV selects L2 regularization)
const intentTrain = intentRows.flatMap((row, i) =>
  row.split === "train"
    ? [{ ...row, input: adapterInput(intentSamples[i].question, row.input) }]
    : [],
);
const intentTrainRawOnly = intentRows.flatMap((row) =>
  row.split === "train" ? [row] : [],
);
const intentTest = intentRows.flatMap((row, i) =>
  row.split === "test"
    ? [{ ...row, input: adapterInput(intentSamples[i].question, row.input) }]
    : [],
);
const intentTestRawOnly = intentRows.flatMap((row) =>
  row.split === "test" ? [row] : [],
);

const intentChoice = selectBestLinearAdapter(intentTrain, intents, 1600, 0.22);
const intentAdapter = intentChoice.adapter;
const intentModelOnlyAdapter = selectBestLinearAdapter(
  intentTrainRawOnly,
  intents,
  1400,
  0.2,
).adapter;
console.log(
  "Selected L2 regularization via 5-fold CV:",
  JSON.stringify({
    style: {
      reg: styleChoice.reg,
      cv: styleChoice.cvCorrect + "/" + styleChoice.cvTotal,
    },
    intent: {
      reg: intentChoice.reg,
      cv: intentChoice.cvCorrect + "/" + intentChoice.cvTotal,
    },
  }),
);

const report = {
  base: "HuggingFaceTB/SmolLM2-135M-Instruct",
  method:
    "Multi-task supervised output adapters on frozen SmolLM2-135M-Instruct centered token logits and bilingual phrasing cues",
  dishes: menu.length,
  heldOutDishes: menu.filter((_, i) => i % 4 === 0).length,
  train: styleTrain.length,
  test: styleTest.length,
  baselineCorrect: styleTest.filter(
    (row) => argmax(row.baseline) === row.target,
  ).length,
  modelOnlyCorrect: finalStyleRows.filter(
    (row) => argmax(adaptedScores(row.input, styleModelOnlyAdapter)) === row.target,
  ).length,
  adapterCorrect: styleTest.filter(
    (row) => argmax(adaptedScores(row.input, styleAdapter)) === row.target,
  ).length,
  perStyle: styles.map((style, index) => ({
    style,
    total: styleTest.filter((row) => row.target === index).length,
    correct: styleTest.filter(
      (row) =>
        row.target === index &&
        argmax(adaptedScores(row.input, styleAdapter)) === index,
    ).length,
  })),
  intentTask: {
    intents: intents.length,
    train: intentTrain.length,
    test: intentTest.length,
    baselineCorrect: intentTest.filter(
      (row) => argmax(row.baseline) === row.target,
    ).length,
    modelOnlyCorrect: intentTestRawOnly.filter(
      (row) =>
        argmax(adaptedScores(row.input, intentModelOnlyAdapter)) === row.target,
    ).length,
    adapterCorrect: intentTest.filter(
      (row) => argmax(adaptedScores(row.input, intentAdapter)) === row.target,
    ).length,
    perIntent: intents.map((intent, index) => ({
      intent,
      total: intentTest.filter((row) => row.target === index).length,
      correct: intentTest.filter(
        (row) =>
          row.target === index &&
          argmax(adaptedScores(row.input, intentAdapter)) === index,
      ).length,
    })),
  },
};

console.log(JSON.stringify(report, null, 2));
if (report.adapterCorrect <= report.baselineCorrect)
  throw Error("Style adapter did not improve on held-out examples");
if (report.intentTask.adapterCorrect <= report.intentTask.baselineCorrect)
  throw Error("Intent adapter did not improve on held-out examples");

await mkdir("training", { recursive: true });
await writeFile(
  "training/genie-evaluation.json",
  JSON.stringify(report, null, 2) + "\n",
);
await writeFile(
  "server/genie-reply-adapter.ts",
  "// Generated by training/train-genie.ts.\nexport const genieReplyAdapter = " +
    JSON.stringify(styleAdapter, null, 2) +
    ";\nexport const genieIntentAdapter = " +
    JSON.stringify(intentAdapter, null, 2) +
    ";\n",
);
