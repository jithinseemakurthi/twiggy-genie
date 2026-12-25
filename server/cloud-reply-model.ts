import { access, readFile } from "node:fs/promises";
import { Tokenizer } from "@huggingface/tokenizers";
import type * as ORT from "onnxruntime-node";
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
  "protein",
  "calories",
  "fat",
  "carbs",
  "nutrition",
  "estimated",
  "serving",
  "lighter",
  "healthy",
  "because",
  "why",
  "benefit",
  "choice",
  "compare",
  "rice",
  "fried",
  "steamed",
  "lentils",
  "vegetarian",
  "rating",
];
let loading: ReturnType<typeof load> | undefined;

async function load() {
  const [, vocab, config] = await Promise.all([
    access(directory + "/model_quantized.onnx"),
    readFile(directory + "/tokenizer.json", "utf8"),
    readFile(directory + "/tokenizer_config.json", "utf8"),
  ]);
  const ort = await import("onnxruntime-node");
  const tokenizer = new Tokenizer(JSON.parse(vocab), JSON.parse(config));
  const session = await ort.InferenceSession.create(
    directory + "/model_quantized.onnx",
    {
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
      enableCpuMemArena: false,
    },
  );
  return { ort, tokenizer, session };
}

export async function baseReplyScores(
  question: string,
  candidates: ReplyCandidate[],
) {
  const options = presentCandidates(question, candidates);
  const { ort, tokenizer, session } = await (loading ??= load().catch(
    (error) => {
      loading = undefined;
      throw error;
    },
  ));
  const encode = (text: string) =>
    tokenizer.encode(text, { add_special_tokens: false }).ids;
  const prompt =
    "<|im_start|>system\nChoose the reply that best matches what the guest asked. The choices use the same verified facts but emphasize different details. Respond with the letter only.<|im_end|>\n" +
    "<|im_start|>user\nQuestion: " +
    question.replaceAll("<|", "").slice(0, 300) +
    "\n" +
    options
      .map((option, index) => labels[index] + ". " + option.text)
      .join("\n") +
    "<|im_end|>\n<|im_start|>assistant\n";
  const ids = encode(prompt);
  if (ids.length > 400) return;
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
      const score = (token: string) =>
        Number(logits.data[offset + encode(token)[0]]);
      const base = replyStyles.map((style) =>
        score(labels[options.findIndex((option) => option.style === style)]),
      );
      const features = [
        ...base,
        ...probeWords.map((word) => score(" " + word)),
        ...probeWords.map(score),
      ];
      if (!features.every(Number.isFinite)) return;
      return { base, features };
    } finally {
      logits.dispose();
    }
  } finally {
    Object.values(inputs).forEach((input) => input.dispose());
  }
}
