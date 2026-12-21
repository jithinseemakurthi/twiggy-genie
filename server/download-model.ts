import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
const hashes = {
  "tokenizer.json":
    "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
  "tokenizer_config.json":
    "9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3",
  "onnx/model_quantized.onnx":
    "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
};
mkdirSync("data/model", { recursive: true });
for (const [path, hash] of Object.entries(hashes)) {
  const file = "data/model/" + path.split("/").pop();
  const buf = existsSync(file)
    ? readFileSync(file)
    : Buffer.from(
        await (
          await fetch(
            "https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/" +
              path,
          )
        ).arrayBuffer(),
      );
  if (createHash("sha256").update(buf).digest("hex") !== hash)
    throw Error("Could not verify " + path);
  if (!existsSync(file)) writeFileSync(file, buf);
}
