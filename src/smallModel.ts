type WorkerResult =
  | { kind: "progress"; percent: number }
  | { kind: "ready" }
  | { kind: "reply"; text: string }
  | { kind: "error" };

export function createSmallModel() {
  const worker = new Worker(new URL("./genie-model.ts", import.meta.url), {
    type: "module",
  });
  function request(
    message:
      { kind: "load" } | { kind: "prompt"; facts: string; prefix?: string },
    expected: "ready" | "reply",
    timeout: number,
    progress?: (percent: number) => void,
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const finish = (error?: Error, reply = "") => {
        clearTimeout(timer);
        worker.removeEventListener("message", onMessage);
        worker.removeEventListener("error", onError);
        if (error) reject(error);
        else resolve(reply);
      };
      const onError = () => finish(new Error("Small model unavailable"));
      const onMessage = ({ data }: MessageEvent<WorkerResult>) => {
        if (data.kind === "progress") progress?.(data.percent);
        if (data.kind === "error") onError();
        if (data.kind === expected)
          finish(undefined, data.kind === "reply" ? data.text : "");
      };
      const timer = setTimeout(() => {
        worker.terminate();
        finish(new Error("Small model timed out"));
      }, timeout);
      worker.addEventListener("message", onMessage);
      worker.addEventListener("error", onError);
      worker.postMessage(message);
    });
  }

  return {
    load: (progress: (percent: number) => void) =>
      request({ kind: "load" }, "ready", 480_000, progress),
    prompt: async ({
      prompt: facts,
      dish,
      prefix,
    }: {
      prompt: string;
      dish?: string;
      prefix?: string;
    }) => {
      const reply = (
        await request({ kind: "prompt", facts, prefix }, "reply", 45_000)
      ).trim();
      if (prefix) {
        const budget = facts.match(/Budget limit: ₹([0-9]+(?:\.[0-9]+)?)/)?.[1];
        const sentence = reply.match(
          /^(fits(?: comfortably)?(?: within)?|is well within|is within|is under|is below|stays within|falls within) (?:your|the) (?:₹([0-9]+(?:\.[0-9]+)?) )?(?:budget|spending limit|limit)\b/i,
        );
        return sentence && (!sentence[2] || sentence[2] === budget)
          ? prefix + sentence[0] + "."
          : undefined;
      }
      const knownNumbers = new Set(facts.match(/\d+(?:[.,]\d+)*/g));
      // Preserve the server's exact prices and estimates when the small model adds a new number.
      if (
        reply.length > 900 ||
        (dish && !reply.toLowerCase().includes(dish.toLowerCase())) ||
        reply
          .match(/\d+(?:[.,]\d+)*/g)
          ?.some((value) => !knownNumbers.has(value))
      )
        return undefined;
      return reply || undefined;
    },
    close: () => worker.terminate(),
  };
}
