import { env, pipeline } from "@huggingface/transformers";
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
    const result = await generator(prompt, {
      do_sample: false,
      max_new_tokens: data.prefix ? 16 : 36,
      return_full_text: false,
      repetition_penalty: 1.15,
    });
    const output = result[0]?.generated_text;
    const text = Array.isArray(output) ? output.at(-1)?.content : output;
    self.postMessage({
      kind: "reply",
      text: typeof text === "string" ? text : "",
    });
  } catch {
    self.postMessage({ kind: "error" });
  }
};
