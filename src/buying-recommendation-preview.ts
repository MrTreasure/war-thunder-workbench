import type { Row } from "./buying-board-model";

type RecommendationPreviewRow = Pick<Row, "id" | "country" | "category" | "owners" | "channel">;

const branches = {
  ground: /陆[军战]|坦克|地面/,
  aviation: /空[军战]|飞机|喷气|螺旋桨/,
  helicopters: /直升机/,
  ships: /远洋|大型舰艇/,
  boats: /近岸|鱼雷艇/,
};

let accessToken = "";

export function configureRecommendationPreview() {
  if (window.location.origin !== "https://render.mrtreasure.cc") return;
  const match = /^#(?:\/buying\?)?preview-ai=([a-f0-9]{64})$/.exec(window.location.hash);
  if (!match) return;
  accessToken = match[1];
  window.history.replaceState(window.history.state, "", "#/buying");
}

export const hasRecommendationPreview = () => Boolean(accessToken);

export function previewCandidateIds(
  question: string,
  rows: readonly RecommendationPreviewRow[],
  countryNames: Record<string, string>,
) {
  const countries = Object.entries(countryNames).filter(([, name]) => question.includes(name));
  const categories = Object.entries(branches)
    .filter(([, pattern]) => pattern.test(question))
    .map(([category]) => category);
  if (!categories.length && /海[军战]|高级舰/.test(question)) categories.push("ships", "boats");
  const channel =
    /金鹰/.test(question) && !/礼包|GJN/i.test(question)
      ? "ge"
      : /礼包/.test(question) && !/金鹰|GJN/i.test(question)
        ? "pack"
        : /GJN/i.test(question) && !/金鹰|礼包/.test(question)
          ? "market"
          : undefined;
  const scoped = Boolean(countries.length || categories.length || channel);
  if (!scoped) return [];
  return rows
    .filter(
      (row) =>
        (!countries.length || countries.some(([country]) => country === row.country)) &&
        (!categories.length || categories.includes(row.category)) &&
        (!channel || channel === row.channel),
    )
    .sort((left, right) => right.owners - left.owners || left.id.localeCompare(right.id))
    .slice(0, 12)
    .map((vehicle) => vehicle.id);
}

export type PreviewChatEvent<Card> =
  | { type: "accepted" }
  | { type: "tool"; name: string }
  | { type: "draft"; markdown: string }
  | { type: "done"; markdown: string; vehicles: Card[] | null }
  | { type: "error"; message: string };

export class RecommendationInputError extends Error {}

export async function requestRecommendationPreview<Card>(
  question: string,
  rows: readonly RecommendationPreviewRow[],
  countryNames: Record<string, string>,
  signal: AbortSignal,
  thread = "",
  previousQuestion = "",
  onEvent: (event: PreviewChatEvent<Card>) => void = () => undefined,
): Promise<void> {
  if (!accessToken) throw new Error("请使用专用预览链接");
  const relevant = previewCandidateIds(question, rows, countryNames);
  const vehicles = relevant.length
    ? relevant
    : previewCandidateIds(previousQuestion, rows, countryNames);
  const response = await fetch(
    "https://api.mrtreasure.cc/wt-stats/v1/gold-preview/buying-board/recommendations/preview/stream",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ question, vehicles, thread }),
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal,
    },
  );
  if (!response.ok || !response.body) {
    const result = await response.json().catch(() => undefined);
    if (result?.code === "RECOMMENDATION_INPUT_REJECTED") {
      throw new RecommendationInputError("输入内容非法");
    }
    throw new Error(result?.message ?? result?.error?.message ?? "智能推荐暂时无法完成分析");
  }
  await readRecommendationStream(response.body, onEvent);
}

export async function readRecommendationStream<Card>(
  stream: ReadableStream<Uint8Array>,
  onEvent: (event: PreviewChatEvent<Card>) => void,
) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      for (let boundary = pending.indexOf("\n"); boundary >= 0; boundary = pending.indexOf("\n")) {
        const line = pending.slice(0, boundary);
        pending = pending.slice(boundary + 1);
        if (!line.trim()) continue;
        if (line.length > 16000) throw new Error("智能推荐返回异常");
        const event = JSON.parse(line) as PreviewChatEvent<Card>;
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "done" && typeof event.markdown !== "string") {
          throw new Error("智能推荐返回异常");
        }
        onEvent(event);
        if (event.type === "done") return;
      }
      if (pending.length > 16000) throw new Error("智能推荐返回异常");
      if (done) throw new Error("连接中断，请重新发送");
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
