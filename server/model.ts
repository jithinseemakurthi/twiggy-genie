import { readFileSync } from "node:fs";
import { Tokenizer } from "@huggingface/tokenizers";
import type * as ORT from "onnxruntime-node";
let session: Promise<ORT.InferenceSession> | undefined;
let tokenizer: Tokenizer;
const cache = new Map<string, number[]>();
async function embed(text: string, remember = false) {
  if (remember && cache.has(text)) return cache.get(text)!;
  const ort = await import("onnxruntime-node");
  const read = (key: string) =>
    JSON.parse(readFileSync("data/model/" + key + ".json", "utf8"));
  tokenizer ??= new Tokenizer(read("tokenizer"), read("tokenizer_config"));
  session ??= ort.InferenceSession.create("data/model/model_quantized.onnx", {
    intraOpNumThreads: 1,
    interOpNumThreads: 1,
  });
  const ids = tokenizer.encode(text).ids.slice(0, 96);
  const tensor = (values: number[]) =>
    new ort.Tensor("int64", BigInt64Array.from(values.map(BigInt)), [
      1,
      ids.length,
    ]);
  const output = await (
    await session
  ).run({
    input_ids: tensor(ids),
    attention_mask: tensor(ids.map(() => 1)),
    token_type_ids: tensor(ids.map(() => 0)),
  });
  const data = output.last_hidden_state.data as Float32Array;
  const mean = new Array<number>(384).fill(0);
  for (let i = 0; i < data.length; i++) mean[i % 384] += data[i] / ids.length;
  const norm = Math.hypot(...mean) || 1;
  const vector = mean.map((v) => v / norm);
  if (remember && cache.size < 512) cache.set(text, vector);
  return vector;
}
export async function rank(query: string, labels: string[]) {
  const v = await embed(query);
  const scores: number[] = [];
  for (const label of labels) {
    const candidate = await embed(label, true);
    scores.push(candidate.reduce((sum, x, i) => sum + x * v[i], 0));
  }
  return scores;
}
