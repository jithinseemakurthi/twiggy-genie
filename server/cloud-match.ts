import { z } from "zod";

// Use only the current project's Edge Function. It scores already eligible items
// and cannot insert menu data, change preferences or touch the cart.
export async function cloudMatch<
  T extends { name: string; spice_level: number },
>(query: string, menu: T[]) {
  const token = process.env.GENIE_EDGE_TOKEN;
  const origin = process.env.SUPABASE_URL;
  if (!token || !origin || !menu.length) return;
  try {
    const url = new URL("/functions/v1/genie-match", origin);
    if (
      url.protocol !== "https:" ||
      url.hostname !== "xdshwefkglaiflaqgaoq.supabase.co"
    )
      return;
    const response = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(6500),
      headers: {
        Authorization: "Bearer " + token.trim(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query,
        options: menu.map(
          (d) =>
            d.name +
            " " +
            (d.spice_level >= 4
              ? "spicy"
              : d.spice_level <= 2
                ? "mild"
                : "medium spice"),
        ),
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      console.warn("Genie match HTTP", response.status);
      return;
    }
    const { scores } = z
      .object({
        model: z.literal("gte-small"),
        scores: z.array(z.number().min(-1.01).max(1.01)).length(menu.length),
      })
      .parse(await response.json());
    return menu
      .map((dish, i) => ({ dish, score: scores[i] - i * 0.006 }))
      .sort((a, b) => b.score - a.score)
      .map((row) => row.dish);
  } catch {
    console.warn("Genie semantic match unavailable");
  }
}
