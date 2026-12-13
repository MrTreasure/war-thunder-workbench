import { statsRequest } from "./player-stats-api";

export async function gaijinRequest<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const prefix = import.meta.env.VITE_WT_GAIJIN_PREVIEW === "1" ? "gold-preview/" : "";
  const polling =
    body === undefined && /^account\/gaijin\/(status|profile)(?:\?refresh=1)?$/.test(path);
  const deadline = Date.now() + 60_000;
  for (;;) {
    signal?.throwIfAborted();
    const value = await statsRequest<T>(
      prefix + path + (polling ? `${path.includes("?") ? "&" : "?"}async=1` : ""),
      body,
      signal,
    );
    signal?.throwIfAborted();
    if (!polling || !(value as { gaijinQueryPending?: boolean })?.gaijinQueryPending) return value;
    if (Date.now() >= deadline) throw Error("官方查询超时，请稍后再试。");
    await new Promise<void>((resolve, reject) => {
      const abort = () => {
        clearTimeout(timer);
        reject(signal?.reason);
      };
      const timer = setTimeout(() => {
        signal?.removeEventListener("abort", abort);
        resolve();
      }, 1000);
      signal?.addEventListener("abort", abort, { once: true });
    });
  }
}
