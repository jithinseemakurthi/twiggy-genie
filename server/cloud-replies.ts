import { readFile } from "node:fs/promises";
import { Tokenizer } from "@huggingface/tokenizers";
import type * as ORT from "onnxruntime-node";
import type { DB } from "./db.js";
import { take } from "./quotas.js";

const directory = "data/cloud-replies";
const provider = "SmolLM2 135M · Cloud";
const labels = ["A", "B", "C"] as const;
let loading: ReturnType<typeof load> | undefined;
let busy = false;

async function load() {
  const [, vocab, config] = await Promise.all([
    // Resolve the native runtime only after confirming the cloud model is packaged.
    import("node:fs/promises").then(({ access }) =>
      access(directory + "/model_quantized.onnx"),
    ),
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

export async function cloudReply(
  db: DB,
  userId: string,
  question: string,
  options: string[],
) {
  if (
    (process.env.VERCEL !== "1" &&
      process.env.GENIE_CLOUD_LOCAL_TEST !== "1") ||
    process.env.GENIE_CLOUD_DISABLED === "1" ||
    busy ||
    options.length < 2 ||
    options.length > labels.length
  )
    return;
  busy = true;
  try {
    if (
      !(await take(db, ["genie-cloud-user:" + userId, 20, 3600])) ||
      !(await take(db, ["genie-cloud-hour", 45, 3600])) ||
      !(await take(db, ["genie-cloud-month", 1200, 30 * 24 * 3600]))
    )
      return;
    const { ort, tokenizer, session } = await (loading ??= load().catch(
      (error) => {
        loading = undefined;
        throw error;
      },
    ));
    const prompt =
      "<|im_start|>system\nYou are a food assistant. Choose the clearest accurate reply to the question. Respond with the letter only.<|im_end|>\n" +
      "<|im_start|>user\nQuestion: " +
      question.replaceAll("<|", "").slice(0, 300) +
      "\n" +
      options.map((option, index) => labels[index] + ". " + option).join("\n") +
      "<|im_end|>\n<|im_start|>assistant\n";
    const encode = (text: string) =>
      tokenizer.encode(text, { add_special_tokens: false }).ids;
    const ids = encode(prompt);
    if (ids.length > 320) return;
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
      if (name.startsWith("past_key_values.")) {
        inputs[name] = new ort.Tensor(
          "float32",
          new Float32Array(0),
          [1, 3, 0, 64],
        );
      }
    }
    try {
      const { logits } = await session.run(inputs, ["logits"]);
      try {
        const vocabSize = logits.dims.at(-1)!;
        const offset = logits.data.length - vocabSize;
        const scores = options.map((_, index) =>
          Number(logits.data[offset + encode(labels[index])[0]]),
        );
        const selected = scores.indexOf(Math.max(...scores));
        return options[selected]
          ? { text: options[selected], provider }
          : undefined;
      } finally {
        logits.dispose();
      }
    } finally {
      Object.values(inputs).forEach((input) => input.dispose());
    }
  } catch (error) {
    console.warn(
      "Genie cloud model unavailable",
      error instanceof Error ? error.name : "Error",
    );
  } finally {
    busy = false;
  }
}
