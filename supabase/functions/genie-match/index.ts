// Server-to-server only. The matching random bearer token lives in Vercel's
// encrypted production environment. No database access or NVIDIA key needed.
const verifier =
  "528cf245856e274ffc9e14e5648666ebf533df4e2514e4c7f84a252f10f23b0f";
const model = new Supabase.ai.Session("gte-small");
const cache = new Map<string, number[]>();
async function embed(text: string, remember = false) {
  const hit = cache.get(text);
  if (hit) return hit;
  const values = await model.run(text, { mean_pool: true, normalize: true });
  const vector = Array.from(values as number[]);
  if (vector.length !== 384 || !vector.every(Number.isFinite))
    throw Error("embedding");
  if (remember && cache.size < 256) cache.set(text, vector);
  return vector;
}
function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response(null, { status: 405 });
  const token = req.headers
    .get("authorization")
    ?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!token) return new Response(null, { status: 401 });
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)),
  );
  const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  if (!constantTimeEqual(hex, verifier))
    return new Response(null, { status: 403 });
  try {
    const { query, options } = await req.json();
    if (
      typeof query !== "string" ||
      !query.trim() ||
      query.length > 850 ||
      !Array.isArray(options) ||
      !options.length ||
      options.length > 10 ||
      !options.every(
        (s) => typeof s === "string" && s.length > 0 && s.length <= 140,
      )
    )
      return new Response(null, { status: 400 });
    const desired = await embed(query);
    const scores: number[] = [];
    for (const option of options) {
      const vector = await embed(option, true);
      scores.push(vector.reduce((sum, x, i) => sum + x * desired[i], 0));
    }
    // Return only menu positions and similarity, never private query text or embeddings.
    return Response.json(
      { model: "gte-small", scores },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return new Response(null, { status: 503 });
  }
});
