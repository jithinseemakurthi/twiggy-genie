export const replyStyles = ["budget", "nutrition", "reason"] as const;
export type ReplyStyle = (typeof replyStyles)[number];
export type ReplyCandidate = { style: ReplyStyle; text: string };

export function replyCandidates({
  fact,
  tip,
  price,
  budget,
}: {
  fact: string;
  tip?: string;
  price: number;
  budget: number;
}): ReplyCandidate[] {
  const cost =
    "The listed selection is ₹" + price + " within your ₹" + budget + " limit.";
  const reason = tip ?? "";
  const nutrition = reason ? fact.replace(reason, "").trim() : fact;
  return [
    {
      style: "budget",
      text: [cost, nutrition, reason].filter(Boolean).join(" "),
    },
    {
      style: "nutrition",
      text: [nutrition, cost, reason].filter(Boolean).join(" "),
    },
    {
      style: "reason",
      text: [reason, nutrition, cost].filter(Boolean).join(" "),
    },
  ];
}

// Rotate the candidates to keep a letter from always representing one style.
export function presentCandidates(question: string, options: ReplyCandidate[]) {
  let hash = 0;
  for (const character of question)
    hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  const index = hash % options.length;
  return [...options.slice(index), ...options.slice(0, index)];
}
