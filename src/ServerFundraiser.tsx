import { useEffect, useState } from "react";
import { statsRequest } from "./player-stats-api";
import { GameButton } from "./components/GameButton";
type Fund = {
  goalCents: number;
  totalCents: number;
  items: { id: number; nickname: string | null; amountCents: number; receivedOn: string }[];
};
const yuan = (n: number) => (n / 100).toLocaleString("zh-CN", { maximumFractionDigits: 2 }) + " 元";
export function ServerFundraiser() {
  const [data, setData] = useState<Fund>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    void statsRequest<Fund>("server-fundraiser", undefined, c.signal)
      .then((v) => {
        if (!c.signal.aborted) setData(v);
      })
      .catch(() => {
        if (!c.signal.aborted) setFailed(true);
      });
    return () => c.abort();
  }, [attempt]);
  return (
    <section className="wt-fund">
      <h3>国内云服务器 · 99 元 / 年</h3>
      {failed ? (
        <GameButton
          onClick={() => {
            setFailed(false);
            retry(attempt + 1);
          }}
        >
          读取失败，重试
        </GameButton>
      ) : !data ? (
        <output>正在读取众筹进度…</output>
      ) : (
        <>
          <p>
            已筹 {yuan(data.totalCents)} / 目标 {yuan(data.goalCents)}{" "}
            {data.totalCents >= 9900 && " · 可续期 " + Math.floor(data.totalCents / 9900) + " 年"}
          </p>
          <progress
            aria-label="服务器众筹进度"
            value={Math.min(data.totalCents, data.goalCents)}
            max={data.goalCents}
          />
          <details>
            <summary>赞助名单（{data.items.length}）</summary>
            {data.items.map((row) => (
              <p key={row.id}>
                {row.receivedOn} · {row.nickname || "匿名"} · {yuan(row.amountCents)}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
