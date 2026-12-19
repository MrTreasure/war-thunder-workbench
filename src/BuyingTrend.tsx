import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { GameSelect } from "./components/GameSelect";
import { statsRequest } from "./player-stats-api";
import { boardNumber, displayDate, measure, metrics, modes } from "./buying-board-model";
import type { MetricName, Mode, Row } from "./buying-board-model";
import type { BuyingCartAction } from "./BuyingBoard";

type Snapshot = { id: string; asOf: string; vehicle: Pick<Row, "owners" | "modes"> | null };

export function BuyingTrend({
  row,
  name,
  metric: initialMetric,
  mode: initialMode,
  close,
  cart,
}: {
  row: Row;
  name: string;
  metric: MetricName;
  mode: Mode;
  close: () => void;
  cart?: ReturnType<BuyingCartAction>;
}) {
  useLocale();
  const [metric, setMetric] = useState(initialMetric);
  const [mode, setMode] = useState(initialMode);
  const [history, setHistory] = useState<Snapshot[]>();
  const [error, setError] = useState("");
  const [cartError, setCartError] = useState("");
  const [adding, setAdding] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    void statsRequest<{ points: Snapshot[] }>(
      `buying-board/vehicles/${encodeURIComponent(row.id)}`,
      undefined,
      request.signal,
    ).then(
      ({ points }) => {
        if (!request.signal.aborted) setHistory(points ?? []);
      },
      (failure: unknown) => {
        if (!request.signal.aborted)
          setError(failure instanceof Error ? failure.message : "趋势暂不可用");
      },
    );
    return () => request.abort();
  }, [row.id, reload]);
  const points = (history ?? []).map(({ id, asOf, vehicle }) => ({
    id,
    asOf,
    value: !vehicle
      ? null
      : metric === "owners"
        ? vehicle.owners
        : (measure(vehicle, mode, metric)?.value ?? null),
  }));
  const known = points.flatMap(({ value }) => (value === null ? [] : [value]));
  const low = Math.min(...known),
    high = Math.max(...known);
  const coordinates = points.map(({ value }, index) =>
    value === null
      ? null
      : {
          x: points.length < 2 ? 160 : 12 + (296 * index) / (points.length - 1),
          y: high === low ? 48 : 84 - (72 * (value - low)) / (high - low),
        },
  );
  const path = coordinates
    .map((point, index) =>
      point ? `${coordinates[index - 1] ? "L" : "M"}${point.x} ${point.y}` : "",
    )
    .join(" ");
  return (
    <Modal title={`${name} · 指标趋势`} close={close} className="wt-buying-modal wt-buying-trend">
      <div className="wt-buying-body">
        <div className="wt-buying-filters">
          <GameSelect
            aria-label={t("趋势指标")}
            value={metric}
            onValueChange={(value) => setMetric(value as MetricName)}
          >
            {Object.entries(metrics).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </GameSelect>
          {metric !== "owners" && (
            <GameSelect
              aria-label={t("战斗模式")}
              value={mode}
              onValueChange={(value) => setMode(value as Mode)}
            >
              {Object.entries(modes).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </GameSelect>
          )}
        </div>
        {!history && !error && <output>{t("正在读取趋势…")}</output>}
        {error && (
          <p role="alert">
            {error}{" "}
            <button
              type="button"
              onClick={() => {
                setError("");
                setReload((value) => value + 1);
              }}
            >
              {t("重试")}
            </button>
          </p>
        )}
        {history &&
          (known.length ? (
            <figure className="wt-buying-curve">
              <figcaption>
                {metrics[metric]} · {boardNumber(low, metric)}–{boardNumber(high, metric)}
              </figcaption>
              <svg viewBox="0 0 320 96" aria-hidden="true">
                <path className="wt-buying-grid-line" d="M12 12H308 M12 48H308 M12 84H308" />
                <path d={path} />
                {coordinates.map(
                  (point, index) =>
                    point && <circle key={points[index].id} cx={point.x} cy={point.y} r={2.5} />,
                )}
              </svg>
            </figure>
          ) : (
            <p>{t("暂无该指标的历史数据。")}</p>
          ))}
        {!!points.length && (
          <ol className="wt-buying-history">
            {points
              .map(({ id, asOf, value }, index) => {
                const prior = points[index - 1]?.value;
                const delta =
                  value !== null && prior != null
                    ? (value - prior).toLocaleString("zh-CN", {
                        signDisplay: "exceptZero",
                        maximumFractionDigits: 2,
                      }) + (metric === "winRate" ? " 个百分点" : "")
                    : "—";
                return (
                  <li key={id}>
                    <time dateTime={asOf}>{displayDate(asOf)}</time>
                    <strong>{value === null ? "—" : boardNumber(value, metric)}</strong>
                    <span>{delta}</span>
                  </li>
                );
              })
              .reverse()}
          </ol>
        )}
        {cart && (
          <button
            type="button"
            disabled={cart.disabled || adding}
            onClick={() => {
              setAdding(true);
              setCartError("");
              void cart
                .add()
                .catch((failure: unknown) =>
                  setCartError(failure instanceof Error ? failure.message : "加入购物车失败"),
                )
                .finally(() => setAdding(false));
            }}
          >
            {adding ? t("正在添加…") : cart.label}
          </button>
        )}
        {cartError && <p role="alert">{cartError}</p>}
      </div>
    </Modal>
  );
}
