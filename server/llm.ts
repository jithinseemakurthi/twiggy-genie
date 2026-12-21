import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, writeFile, unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Tokenizer } from "@huggingface/tokenizers";
import type * as ORT from "onnxruntime-node";
import { z } from "zod";

const revision = "a10cc1512eabd3dde888204e902eca88bddb4951";
const sha = {
  "tokenizer_config.json":
    "4ec77d44f62efeb38d7e044a1db318f6a939438425312dfa333b8382dbad98df",
  "tokenizer.json":
    "9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c",
  "model_quantized.onnx":
    "57987a3a24dc34ad2cb5e7e566840ccaece095e35a24ae4fc5b3086c7ddd6918",
};
async function load() {
  const dir = process.env.VERCEL
    ? join(tmpdir(), "smol-" + revision)
    : "data/llm";
  await mkdir(dir, { recursive: true });
  for (const [file, hash] of Object.entries(sha)) {
    const path = join(dir, file);
    const valid = async (p: string) => {
      const h = createHash("sha256");
      for await (const chunk of createReadStream(p)) h.update(chunk);
      return h.digest("hex") === hash;
    };
    if (await valid(path).catch(() => false)) continue;
    const url =
      "https://huggingface.co/HuggingFaceTB/SmolLM2-360M-Instruct/resolve/" +
      revision +
      "/" +
      (file.endsWith("onnx") ? "onnx/" : "") +
      file;
    const res = await fetch(url, { signal: AbortSignal.timeout(22000) });
    if (!res.ok || !res.body) throw Error("download");
    const temp = path + "." + randomUUID();
    try {
      await writeFile(temp, res.body as any);
      if (!(await valid(temp))) throw Error("integrity");
      await rename(temp, path);
    } finally {
      await unlink(temp).catch(() => {});
    }
  }
  const read = async (f: string) =>
    JSON.parse(await readFile(join(dir, f + ".json"), "utf8"));
  const tokenizer = new Tokenizer(
    await read("tokenizer"),
    await read("tokenizer_config"),
  );
  const ort = await import("onnxruntime-node");
  const session = await ort.InferenceSession.create(
    join(dir, "model_quantized.onnx"),
    { intraOpNumThreads: 2, interOpNumThreads: 1, enableCpuMemArena: false },
  );
  return { tokenizer, session, ort };
}
let loading: ReturnType<typeof load> | undefined;
let active = 0;
type Choice = {
  name: "get_menu" | "view_cart" | "preview_order" | "track_order";
  args: { restaurant_id?: string };
  label: string;
};
const nvModel =
  process.env.NVIDIA_MODEL || "nvidia/nemotron-3.5-lightning-30b-a3b";
export function validateCall(value: unknown, choices: Choice[]) {
  const fn = z
    .object({ name: z.string(), arguments: z.string().max(256) })
    .parse(value);
  const args = z
    .strictObject({ restaurant_id: z.string().optional() })
    .parse(JSON.parse(fn.arguments));
  const match = choices.find(
    (c) => c.name === fn.name && c.args.restaurant_id === args.restaurant_id,
  );
  if (!match) throw Error("unavailable call");
  return match;
}
class ProviderFailure extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter: number,
  ) {
    super("provider " + status);
  }
}
export function retryDelay(value: string | null, now = Date.now()) {
  if (!value) return 0;
  const ms = Number.isFinite(Number(value))
    ? Number(value) * 1000
    : Date.parse(value) - now;
  return Number.isFinite(ms) ? Math.max(0, Math.ceil(ms)) : 0;
}
let nextSlot = 0;
async function nvidia(goal: string, choices: Choice[], timeout: number) {
  const tools = [...new Set(choices.map((c) => c.name))].map((name) => ({
    type: "function",
    function: {
      name,
      description:
        name === "get_menu"
          ? "Read a matching restaurant menu"
          : choices.find((c) => c.name === name)!.label,
      parameters: {
        type: "object",
        additionalProperties: false,
        properties:
          name === "get_menu"
            ? {
                restaurant_id: {
                  type: "string",
                  enum: choices.map((c) => c.args.restaurant_id),
                },
              }
            : {},
        required: name === "get_menu" ? ["restaurant_id"] : [],
      },
    },
  }));
  const response = await fetch(
    "https://integrate.api.nvidia.com/v1/chat/completions",
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(timeout),
      headers: {
        Authorization: "Bearer " + process.env.NVIDIA_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: nvModel,
        temperature: 0,
        chat_template_kwargs: { enable_thinking: false },
        max_tokens: 256,
        stream: false,
        tools,
        tool_choice: "auto",
        messages: [
          {
            role: "system",
            content:
              "Select exactly one available function for the food ordering request. Prefer matching cuisine, rating and lower ETA. No prose.",
          },
          {
            role: "user",
            content:
              goal +
              "\nAvailable options: " +
              choices.map((c) => c.label).join("; "),
          },
        ],
      }),
    },
  );
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new ProviderFailure(
      response.status,
      retryDelay(response.headers.get("retry-after")),
    );
  }
  const data = await response.json();
  const calls = data.choices?.[0]?.message?.tool_calls;
  if (calls?.length !== 1) throw Error("missing call");
  return {
    choice: validateCall(calls[0].function, choices),
    provider: nvModel,
    tokens: Number(data.usage?.total_tokens) || 0,
  };
}
// Constrained decoding. Each legal function + argument tuple has a single-token alias.
async function local(goal: string, choices: Choice[]) {
  if (active >= 2) throw Error("busy");
  active++;
  try {
    const { tokenizer, session, ort } = await (loading ??= load().catch((e) => {
      loading = undefined;
      throw e;
    }));
    const labels = choices.map((_, i) => String.fromCharCode(65 + i));
    const prompt =
      "<|im_start|>system\nChoose the best tool for a food assistant. Reply with one letter.<|im_end|>\n<|im_start|>user\n" +
      goal +
      "\n" +
      choices
        .map((c, i) => labels[i] + ". " + c.name + " " + c.label)
        .join("\n") +
      "<|im_end|>\n<|im_start|>assistant\n";
    const ids = tokenizer.encode(prompt, { add_special_tokens: false }).ids;
    if (ids.length > 400) throw Error("too long");
    const tensor = (v: number[]) =>
      new ort.Tensor("int64", BigInt64Array.from(v.map(BigInt)), [1, v.length]);
    const input: Record<string, ORT.Tensor> = {
      input_ids: tensor(ids),
      attention_mask: tensor(ids.map(() => 1)),
      position_ids: tensor(ids.map((_, i) => i)),
    };
    for (const name of session.inputNames)
      if (name.startsWith("past_key_values."))
        input[name] = new ort.Tensor(
          "float32",
          new Float32Array(0),
          [1, 5, 0, 64],
        );
    const { logits } = await session.run(input, ["logits"]);
    const scores = labels.map((l) => {
      const id = tokenizer.encode(l, { add_special_tokens: false }).ids[0];
      return Number(logits.data[logits.data.length - 49152 + id]);
    });
    logits.dispose();
    const choice = choices[scores.indexOf(Math.max(...scores))];
    if (!choice) throw Error("invalid scores");
    return {
      choice,
      provider: "SmolLM2-360M-Instruct",
      tokens: ids.length + 1,
    };
  } finally {
    active--;
  }
}
export async function decide(goal: string, choices: Choice[]) {
  if (!choices.length || choices.length > 4) throw Error("invalid options");
  let attempts = 0,
    reason = "unconfigured";
  const deadline = Date.now() + 6500;
  if (process.env.NVIDIA_API_KEY) {
    while (attempts < 2) {
      const now = Date.now();
      const slot = Math.max(now, nextSlot);
      if (slot > deadline - 800) {
        reason = "cooldown";
        break;
      }
      if (process.env.NODE_ENV !== "test") nextSlot = slot + 1450;
      if (slot > now)
        await new Promise((resolve) => setTimeout(resolve, slot - now));
      if (Date.now() >= deadline) {
        reason = "timeout";
        break;
      }
      attempts++;
      try {
        const result = await nvidia(
          goal,
          choices,
          Math.max(1, deadline - Date.now()),
        );
        return {
          ...result,
          attempts,
          ...(attempts > 1 ? { recoveredFrom: reason } : {}),
        };
      } catch (e) {
        const failure = e instanceof ProviderFailure ? e : null;
        reason = failure
          ? "http_" + failure.status
          : e instanceof Error && e.name === "TimeoutError"
            ? "timeout"
            : e instanceof TypeError
              ? "network"
              : "invalid_response";
        const transient = failure
          ? [429, 500, 502, 503, 504].includes(failure.status)
          : reason === "network";
        if (!transient || attempts === 2) break;
        const delay = Math.max(
          failure?.retryAfter ?? 0,
          (failure?.status === 429 ? 1600 : 350) +
            Math.floor(Math.random() * 300),
        );
        if (process.env.NODE_ENV !== "test" && failure?.status === 429)
          nextSlot = Math.max(nextSlot, Date.now() + Math.min(delay, 60000));
        if (Date.now() + delay > deadline - 800) break;
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
    console.warn("NVIDIA fallback", reason, attempts);
  }
  const fallback = { attempts, reason };
  // Never fetch hundreds of MB inside a serverless chat request.
  // Menu choices arrive pre-ranked and all eligible calls are read-only.
  if (process.env.VERCEL)
    return { choice: choices[0], provider: "rules", tokens: 0, ...fallback };
  // Avoid a cold model download for an unambiguous read.
  if (
    choices.length === 1 &&
    ["track_order", "view_cart"].includes(choices[0].name)
  )
    return { choice: choices[0], provider: "rules", tokens: 0, ...fallback };
  try {
    return { ...(await local(goal, choices)), ...fallback };
  } catch (e) {
    console.warn(
      "Local planner unavailable",
      e instanceof Error ? e.name : "error",
    );
    return { choice: choices[0], provider: "rules", tokens: 0, ...fallback };
  }
}
