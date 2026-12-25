import { createHash, randomUUID } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile, unlink } from "node:fs/promises";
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
  const dir = "data/llm";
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
  const fallback = { attempts: 0, reason: "external_inference_disabled" };
  // Never fetch hundreds of MB inside a serverless chat request.
  // Menu choices arrive pre-ranked and all eligible calls are read-only.
  if (process.env.VERCEL || process.env.NODE_ENV === "production")
    return { choice: choices[0], provider: "rules", tokens: 0, ...fallback };
  // Avoid a cold model download for an unambiguous read.
  if (
    choices.length === 1 &&
    ["track_order", "view_cart"].includes(choices[0].name)
  )
    return { choice: choices[0], provider: "rules", tokens: 0, ...fallback };
  // Avoid blocking interactive chat turns on a 365 MB download when absent.
  if (
    !existsSync("data/llm/model_quantized.onnx") &&
    process.env.LOCAL_LLM_DOWNLOAD !== "1"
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
