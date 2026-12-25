import {
  env,
  LogitsProcessor,
  LogitsProcessorList,
  pipeline,
  type Tensor,
} from "@huggingface/transformers";
import wasmURL from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";
import factoryURL from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";

env.allowLocalModels = false;
env.useBrowserCache = true;
env.useWasmCache = false;
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.numThreads = 1;
  env.backends.onnx.wasm.wasmPaths = { wasm: wasmURL, mjs: factoryURL };
  env.backends.onnx.wasm.proxy = false;
}

const model = "HuggingFaceTB/SmolLM2-135M-Instruct";
const revision = "12fd25f77366fa6b3b4b768ec3050bf629380bac";

type Request =
  { kind: "load" } | { kind: "prompt"; facts: string; prefix?: string };

let generator: Awaited<ReturnType<typeof load>>;
const budgetWording = {
  fits: "fits your budget.",
  stays: "stays within your budget.",
  is: "is within your budget.",
} as const;

class BudgetWording extends LogitsProcessor {
  private readonly ids = Object.keys(budgetWording).flatMap((word) => {
    const ids = generator.tokenizer.encode(" " + word, {
      add_special_tokens: false,
    });
    return ids.length === 1 ? ids : [];
  });

  _call(_inputIds: bigint[][], logits: Tensor) {
    // The model picks phrasing while the application supplies the verified facts.
    const scores = logits.data as Float32Array;
    const allowed = this.ids.map((id) => scores[id]);
    scores.fill(-Infinity);
    this.ids.forEach((id, index) => {
      scores[id] = allowed[index];
    });
    return logits;
  }
}

function load() {
  return pipeline("text-generation", model, {
    device: "wasm",
    dtype: "q8",
    revision,
    progress_callback(event) {
      if (event.status === "progress" && event.file.endsWith(".onnx")) {
        self.postMessage({
          kind: "progress",
          percent: Math.round(event.progress),
        });
      }
    },
  });
}

self.onmessage = async ({ data }: MessageEvent<Request>) => {
  try {
    if (data.kind === "load") {
      generator = await load();
      self.postMessage({ kind: "ready" });
      return;
    }
    const messages = [
      {
        role: "system",
        content:
          "You are Genie, a food menu assistant. Answer in one or two short sentences using the supplied menu facts. Keep dish names and numbers exact. Say that nutrition values are estimates. If the facts do not answer the question, say so. Do not invent dishes, health benefits, or actions.",
      },
      { role: "user", content: data.facts },
    ];
    const prompt = data.prefix
      ? String(
          generator.tokenizer.apply_chat_template(messages, {
            tokenize: false,
            add_generation_prompt: true,
          }),
        ) + data.prefix
      : messages;
    const processors = new LogitsProcessorList();
    if (data.prefix) processors.push(new BudgetWording());
    const result = await generator(prompt, {
      do_sample: false,
      max_new_tokens: data.prefix ? 1 : 36,
      return_full_text: false,
      repetition_penalty: 1.15,
      logits_processor: processors,
    });
    const output = result[0]?.generated_text;
    const text = Array.isArray(output) ? output.at(-1)?.content : output;
    const wording = typeof text === "string" ? text.trim() : "";
    self.postMessage({
      kind: "reply",
      text: data.prefix
        ? (budgetWording[wording as keyof typeof budgetWording] ?? "")
        : wording,
    });
  } catch {
    self.postMessage({ kind: "error" });
  }
};
