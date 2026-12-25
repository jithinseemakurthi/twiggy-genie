import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { download } from "../server/import.js";
import { portion } from "../shared/nutrition.js";
import { baseReplyScores } from "../server/cloud-reply-model.js";
import { replyCandidates, replyStyles } from "../server/reply-candidates.js";
import {
  adaptedScores,
  adapterInput,
  type OutputAdapter,
} from "../server/reply-adapter-math.js";
import {
  trainQuestions,
  heldOutQuestions,
  finalQuestions,
} from "./genie-examples.js";

type Row = {
  input: number[];
  baseline: number[];
  target: number;
  split: "train" | "test";
};
const styles = replyStyles;
const argmax = (values: number[]) => values.indexOf(Math.max(...values));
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
const samples = menu.flatMap(([name, dish], index) => {
  const estimate = portion(name)!;
  const test = index % 4 === 0;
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
    const questions = (test ? heldOutQuestions : trainQuestions)[style];
    return [0, 1].map((repeat) => ({
      split: test ? ("test" as const) : ("train" as const),
      question: questions[(index + target * 2 + repeat) % questions.length],
      options,
      target,
    }));
  });
});
const signature = createHash("sha256")
  .update(JSON.stringify(samples))
  .update(await readFile("server/cloud-reply-model.ts"))
  .digest("hex");
const cachePath = "data/cloud-replies/training-features.json";
let rows: Row[] = [];
try {
  const cache = JSON.parse(await readFile(cachePath, "utf8"));
  if (cache.signature === signature) rows = cache.rows;
} catch {}
if (!rows.length) {
  for (const sample of samples) {
    const scores = await baseReplyScores(sample.question, sample.options);
    if (!scores) throw Error("Training sample could not be scored");
    rows.push({
      input: scores.features,
      baseline: scores.base,
      target: sample.target,
      split: sample.split,
    });
    if (rows.length % 30 === 0)
      console.log("Scored", rows.length, "/", samples.length, "examples");
  }
  await writeFile(cachePath, JSON.stringify({ signature, rows }));
}
const train = rows.flatMap((row, i) =>
  row.split === "train"
    ? [{ ...row, input: adapterInput(samples[i].question, row.input) }]
    : [],
);
const finalSamples = samples
  .filter((sample) => sample.split === "test")
  .map((sample, index) => {
    const questions = finalQuestions[styles[sample.target]];
    return {
      ...sample,
      question:
        questions[(Math.floor(index / 6) + (index % 2)) % questions.length],
    };
  });
const width = train[0].input.length;
const mean = Array.from(
  { length: width },
  (_, j) => train.reduce((sum, row) => sum + row.input[j], 0) / train.length,
);
const scale = mean.map(
  (value, j) =>
    Math.sqrt(
      train.reduce((sum, row) => sum + (row.input[j] - value) ** 2, 0) /
        train.length,
    ) + 1e-5,
);
const adapter: OutputAdapter = {
  mean,
  scale,
  weights: styles.map(() => Array(width).fill(0)),
  bias: styles.map(() => 0),
};
const x = train.map((row) =>
  row.input.map((value, j) => (value - mean[j]) / scale[j]),
);
const epochs = 650;
const learningRate = 0.15;
const regularization = 0.015;
for (let epoch = 0; epoch < epochs; epoch++) {
  const gradients = styles.map(() => Array(width).fill(0));
  const biasGradients = styles.map(() => 0);
  for (let i = 0; i < train.length; i++) {
    const scores = adapter.weights.map((weights, label) =>
      weights.reduce(
        (sum, weight, j) => sum + weight * x[i][j],
        adapter.bias[label],
      ),
    );
    const max = Math.max(...scores);
    const exp = scores.map((value) => Math.exp(value - max));
    const denom = exp.reduce((sum, value) => sum + value, 0);
    for (let label = 0; label < styles.length; label++) {
      const error = exp[label] / denom - Number(train[i].target === label);
      biasGradients[label] += error;
      for (let j = 0; j < width; j++) gradients[label][j] += error * x[i][j];
    }
  }
  for (let label = 0; label < styles.length; label++) {
    adapter.bias[label] -= (learningRate * biasGradients[label]) / train.length;
    for (let j = 0; j < width; j++)
      adapter.weights[label][j] -=
        learningRate *
        (gradients[label][j] / train.length +
          regularization * adapter.weights[label][j]);
  }
}
const test: Row[] = [];
for (const sample of finalSamples) {
  const scores = await baseReplyScores(sample.question, sample.options);
  if (!scores) throw Error("Final held-out sample could not be scored");
  test.push({
    input: adapterInput(sample.question, scores.features),
    baseline: scores.base,
    target: sample.target,
    split: "test",
  });
  if (test.length % 24 === 0)
    console.log(
      "Scored",
      test.length,
      "/",
      finalSamples.length,
      "final held-out examples",
    );
}
const report = {
  base: "HuggingFaceTB/SmolLM2-135M-Instruct",
  method:
    "Supervised output projection on frozen SmolLM2 token logits and question phrasing cues",
  dishes: menu.length,
  heldOutDishes: menu.filter((_, i) => i % 4 === 0).length,
  train: train.length,
  test: test.length,
  baselineCorrect: test.filter((row) => argmax(row.baseline) === row.target)
    .length,
  adapterCorrect: test.filter(
    (row) => argmax(adaptedScores(row.input, adapter)) === row.target,
  ).length,
  perStyle: styles.map((style, index) => ({
    style,
    total: test.filter((row) => row.target === index).length,
    correct: test.filter(
      (row) =>
        row.target === index &&
        argmax(adaptedScores(row.input, adapter)) === index,
    ).length,
  })),
};
console.log(JSON.stringify(report, null, 2));
if (report.adapterCorrect <= report.baselineCorrect)
  throw Error("Adapter did not improve on held-out examples");
await mkdir("training", { recursive: true });
await writeFile(
  "training/genie-evaluation.json",
  JSON.stringify(report, null, 2) + "\n",
);
await writeFile(
  "server/genie-reply-adapter.ts",
  "// Generated by training/train-genie.ts.\nexport const genieReplyAdapter = " +
    JSON.stringify(adapter, null, 2) +
    ";\n",
);
