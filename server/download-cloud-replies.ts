import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";

const revision = "12fd25f77366fa6b3b4b768ec3050bf629380bac";
const directory = "data/cloud-replies";
const files = {
  "tokenizer.json":
    "9ca9acddb6525a194ec8ac7a87f24fbba7232a9a15ffa1af0c1224fcd888e47c",
  "tokenizer_config.json":
    "4ec77d44f62efeb38d7e044a1db318f6a939438425312dfa333b8382dbad98df",
  "onnx/model_quantized.onnx":
    "ecc1a19eece6494e2963cf74f78ace35916e8d0b803168ddd41db00979f18e39",
};
async function verify(path: string, expected: string) {
  const hash = createHash("sha256");
  try {
    for await (const bytes of createReadStream(path)) hash.update(bytes);
    return hash.digest("hex") === expected;
  } catch {
    return false;
  }
}
await mkdir(directory, { recursive: true });
for (const [file, expected] of Object.entries(files)) {
  const target = directory + "/" + file.split("/").at(-1);
  if (await verify(target, expected)) continue;
  const response = await fetch(
    "https://huggingface.co/HuggingFaceTB/SmolLM2-135M-Instruct/resolve/" +
      revision +
      "/" +
      file,
    { signal: AbortSignal.timeout(180_000) },
  );
  if (!response.ok || !response.body)
    throw Error("Could not download model asset " + file);
  const temp = target + "." + randomUUID();
  try {
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      createWriteStream(temp),
    );
    if (!(await verify(temp, expected)))
      throw Error("Model integrity check failed for " + file);
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}
