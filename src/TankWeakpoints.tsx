import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useEffect, useRef, useState } from "react";
import { useSearch } from "@tanstack/react-router";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { LoadingStatus } from "./components/LoadingStatus";
import { statsRequest } from "./player-stats-api";
import "./tank-weakpoints.css";
import { weakpointShellDocument, weakpointDisplayResources } from "./weakpoint-shell";
import { VideoAnalysisLibrary } from "./VideoAnalysisLibrary";
import { ProtectionAnalysisEntry } from "./ProtectionAnalysisEntry";

type Payload = { schema: number; models: { id: string }[] };
export function TankWeakpoints() {
  const locale = useLocale();
  const account = useWorkbenchAccount();
  const identity = account.user?.id;
  const allowed = Boolean(identity);
  const manager =
    account.user?.isSuperAdmin === true ||
    account.user?.applicationRole === "admin";
  const { vehicle, video } = useSearch({ from: "/_workbench/weakpoints" });
  const [loaded, setLoaded] = useState<{
    key: string;
    payload: Payload | null;
    error: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [height, setHeight] = useState(1000);
  const [entry, setEntry] = useState<{ key: string; vehicleId: string; requestId: string } | null>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const requestKey = `${identity || "guest"}:${account.identityVersion}:${attempt}`;
  const analysisVehicle = entry?.key === requestKey ? entry.vehicleId : null;
  const payload = loaded?.key === requestKey ? loaded.payload : null;
  const error = loaded?.key === requestKey ? loaded.error : "";
  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    void statsRequest<Payload>(
      import.meta.env.VITE_WT_CATALOG_SOURCE === "preview"
        ? "feedback-preview/weakpoints/data"
        : "weakpoints/data",
      undefined,
      controller.signal,
    )
      .then((value) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(value.models) || value.models.length > 500)
          throw Error(t("弱点资料格式不正确"));
        setLoaded({ key: requestKey, payload: weakpointDisplayResources(value), error: "" });
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted)
          setLoaded({
            key: requestKey,
            payload: null,
            error: failure instanceof Error ? failure.message : t("弱点资料加载失败"),
          });
      });
    return () => controller.abort();
  }, [allowed, requestKey]);
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === "wt-protection-request") {
        const { vehicleId, requestId } = event.data;
        if (typeof requestId !== "string" || !/^[a-f0-9-]{36}$/.test(requestId)) return;
        if (payload?.models.some((model) => model.id === vehicleId))
          setEntry((current) => current?.key === requestKey ? current : { key: requestKey, vehicleId, requestId });
        else frame.current?.contentWindow?.postMessage({ type: "wt-protection-settled", requestId }, location.origin);
      }
      if (event.data?.type === "wt-weakpoints-ready" && payload)
        frame.current?.contentWindow?.postMessage(
          { type: "wt-weakpoints-data", payload },
          location.origin,
        );
      if (event.data?.type === "wt-weakpoints-height" && Number.isFinite(event.data.height))
        setHeight(Math.max(500, Math.min(24000, event.data.height)));
    };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) setEntry(null); };
    window.addEventListener("message", listener);

    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("message", listener);
      window.removeEventListener("pageshow", restore);
    };
  }, [payload, requestKey]);
  if (!allowed && account.initializing) return <LoadingStatus label={t("正在检查访问权限…")} />;
  if (!allowed)
    return (
      <section className="weakpoints-access">
        <h2>{t("坦克弱点")}</h2>
        <p>{t("登录账号后查看坦克弱点资料。")}</p>
        <button type="button" disabled={account.busy} onClick={() => void account.login()}>
          {t("登录账号")}
        </button>
      </section>
    );
  const library = manager && (
    <VideoAnalysisLibrary
      key={`${identity}:${account.identityVersion}:${video ?? ""}`}
      video={video}
    />
  );
  if (error)
    return (
      <>
        {library}
        <section className="weakpoints-access" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => setAttempt((value) => value + 1)}>
            {t("重试加载")}
          </button>
        </section>
      </>
    );

  if (!payload) return <LoadingStatus label={t("正在加载资料…")} />;

  return (
    <>
      {library}
      {analysisVehicle && entry && (
        <ProtectionAnalysisEntry
          key={`${identity}:${entry.requestId}`}
          vehicleId={analysisVehicle}
          close={() => {
            frame.current?.contentWindow?.postMessage({ type: "wt-protection-settled", requestId: entry.requestId }, location.origin);
            setEntry(null);
          }}
        />
      )}
      <iframe
        key={`${requestKey}:${locale}`}
        className="tank-weakpoints-frame"
        ref={frame}
        title={t("坦克弱点与绿色区域清单")}
        srcDoc={weakpointShellDocument(vehicle)}
        style={{ height }}
        onLoad={() =>
          frame.current?.contentWindow?.postMessage(
            { type: "wt-weakpoints-data", payload },
            location.origin,
          )
        }
      />
    </>
  );
}
