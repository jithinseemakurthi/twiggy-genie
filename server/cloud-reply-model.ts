import { access, readFile } from "node:fs/promises";
import { Tokenizer } from "@huggingface/tokenizers";
import type * as ORT from "onnxruntime-node";
import { intents } from "./follow-up-tokens.js";
import {
  presentCandidates,
  replyStyles,
  type ReplyCandidate,
} from "./reply-candidates.js";

const directory = "data/cloud-replies";
export const labels = ["A", "B", "C"] as const;
export const probeWords = [
  "budget",
  "price",
  "cost",
  "within",
  "fits",
  "afford",
  "cheaper",
  "money",
  "limit",
  "expensive",
  "protein",
  "calories",
  "fat",
  "carbs",
  "nutrition",
  "estimated",
  "serving",
  "grams",
  "macros",
  "lighter",
  "healthy",
  "because",
  "why",
  "benefit",
  "choice",
  "compare",
  "difference",
  "better",
  "rice",
  "fried",
  "steamed",
  "lentils",
  "vegetarian",
  "oil",
  "butter",
  "sugar",
  "spicy",
  "mild",
  "fast",
  "time",
  "minutes",
  "delivery",
  "rating",
  "stars",
  "best",
  "allergy",
  "peanut",
  "dairy",
  "gluten",
  "kitna",
  "sasta",
  "teekha",
  "halka",
] as const;

let loading: ReturnType<typeof load> | undefined;

async function load() {
  const [, vocab, config] = await Promise.all([
    access(directory + "/model_quantized.onnx"),
    readFile(directory + "/tokenizer.json", "utf8"),
    readFile(directory + "/tokenizer_config.json", "utf8"),
  ]);
  const ort = await import("onnxruntime-node");
  const tokenizer = new Tokenizer(JSON.parse(vocab), JSON.parse(config));
  const encodeId = (text: string) =>
    tokenizer.encode(text, { add_special_tokens: false }).ids[0];
  const session = await ort.InferenceSession.create(
    directory + "/model_quantized.onnx",
    {
      intraOpNumThreads: process.env.VERCEL === "1" ? 1 : 4,
      interOpNumThreads: 1,
      enableCpuMemArena: false,
    },
  );
  const labelIds = Object.fromEntries(
    labels.map((label) => [label, encodeId(label)]),
  ) as Record<(typeof labels)[number], number>;
  const spaceProbeIds = probeWords.map((word) => encodeId(" " + word));
  const bareProbeIds = probeWords.map((word) => encodeId(word));
  const intentIds = intents.map((intent) => encodeId(intent));
  const spaceIntentIds = intents.map((intent) => encodeId(" " + intent));
  return {
    ort,
    tokenizer,
    session,
    labelIds,
    spaceProbeIds,
    bareProbeIds,
    intentIds,
    spaceIntentIds,
  };
}

async function runForward(prompt: string) {
  const state = await (loading ??= load().catch((error) => {
    loading = undefined;
    throw error;
  }));
  const { ort, tokenizer, session } = state;
  const ids = tokenizer.encode(prompt, { add_special_tokens: false }).ids;
  if (ids.length > 512) return;
  const tensor = (values: number[]) =>
    new ort.Tensor("int64", BigInt64Array.from(values.map(BigInt)), [
      1,
      values.length,
    ]);
  const inputs: Record<string, ORT.Tensor> = {
    input_ids: tensor(ids),
    attention_mask: tensor(ids.map(() => 1)),
    position_ids: tensor(ids.map((_, index) => index)),
  };
  for (const name of session.inputNames) {
    if (name.startsWith("past_key_values."))
      inputs[name] = new ort.Tensor(
        "float32",
        new Float32Array(0),
        [1, 3, 0, 64],
      );
  }
  try {
    const { logits } = await session.run(inputs, ["logits"]);
    try {
      const vocabSize = logits.dims.at(-1)!;
      const offset = logits.data.length - vocabSize;
      const at = (id: number) => Number(logits.data[offset + id]);
      const rawSpace = state.spaceProbeIds.map(at);
      const rawBare = state.bareProbeIds.map(at);
      const probeMean =
        rawSpace.reduce((sum, value) => sum + value, 0) / rawSpace.length;
      const probeFeatures = [
        ...rawSpace.map((value) => value - probeMean),
        ...rawBare.map((value) => value - probeMean),
      ];
      const intentBase = state.intentIds.map(
        (id, i) => Math.max(at(id), at(state.spaceIntentIds[i])) - probeMean,
      );
      const labelScores = Object.fromEntries(
        labels.map((label) => [label, at(state.labelIds[label])]),
      ) as Record<(typeof labels)[number], number>;
      return {
        labelScores,
        probeFeatures,
        intentBase,
        probeMean,
      };
    } finally {
      logits.dispose();
    }
  } finally {
    Object.values(inputs).forEach((input) => input.dispose());
  }
}

export async function baseReplyScores(
  question: string,
  candidates: ReplyCandidate[],
) {
  const options = presentCandidates(question, candidates);
  const prompt =
    "<|im_start|>system\nChoose the reply that best matches what the guest asked. The choices use the same verified facts but emphasize different details. Respond with the letter only.<|im_end|>\n" +
    "<|im_start|>user\nQuestion: " +
    question.replaceAll("<|", "").slice(0, 300) +
    "\n" +
    options
      .map(
        (option, index) =>
          labels[index] +
          ". " +
          option.text.replaceAll("**", "").replaceAll("\n", " ").slice(0, 240),
      )
      .join("\n") +
    "<|im_end|>\n<|im_start|>assistant\n";
  const result = await runForward(prompt);
  if (!result) return;
  const base = replyStyles.map(
    (style) =>
      result.labelScores[
        labels[options.findIndex((option) => option.style === style)]
      ],
  );
  const baseMean = base.reduce((sum, value) => sum + value, 0) / base.length;
  const features = [
    ...base.map((value) => value - baseMean),
    ...result.probeFeatures,
  ];
  const intentFeatures = [...result.intentBase, ...result.probeFeatures];
  if (!features.every(Number.isFinite) || !intentFeatures.every(Number.isFinite))
    return;
  return { base, features, intentFeatures, intentBase: result.intentBase };
}

export async function warmupCloudModel() {
  try {
    await (loading ??= load().catch((error) => {
      loading = undefined;
      throw error;
    }));
  } catch {}
}

export async function intentReplyScores(question: string) {
  const prompt =
    "<|im_start|>system\nClassify the food question intent into one label: protein, calories, carbs, fat, macros, rating, budget, preparation, spice, eta, allergens, compare. Reply with one word.<|im_end|>\n" +
    "<|im_start|>user\n" +
    question.replaceAll("<|", "").slice(0, 300) +
    "<|im_end|>\n<|im_start|>assistant\n";
  const result = await runForward(prompt);
  if (!result) return;
  const features = [...result.intentBase, ...result.probeFeatures];
  if (!features.every(Number.isFinite)) return;
  return { base: result.intentBase, features };
}
