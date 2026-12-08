/** Display-only mirror routing. Source records, evidence URLs and account data stay untouched. */
export const STATIC_ASSET_BASE = "https://assets.mrtreasure.cc/war-thunder";
const mediaExtension = /\.(?:png|svg|jpe?g|webp|gif|avif|mp4|webm|woff2?|ttf|otf)$/i;

/** Retain source directories and names; no browser-side content hashing or foreign fallback. */
export function staticAssetURL<T extends string | null | undefined>(source: T): T {
  if (!source || !source.startsWith("https://")) return source;
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return source;
  }
  if (url.username || url.password || url.port || !mediaExtension.test(url.pathname)) return source;
  let path: string;
  if (
    url.hostname === "static.encyclopedia.warthunder.com" ||
    url.hostname === "staticfiles.warthunder.com" ||
    (url.hostname === "warthunder.com" && url.pathname === "/assets/img/svg/logo-wt.svg") ||
    (url.hostname === "wiki.warthunder.com" && url.pathname.startsWith("/static/"))
  ) {
    path = url.hostname + url.pathname;
  } else if (url.hostname === "cdn.jsdelivr.net") {
    const match = /^\/gh\/([^/]+)\/([^/@]+)@([^/]+)\/(.+)$/.exec(url.pathname);
    if (!match) return source;
    path = `github/${match[1]}/${match[2]}/${match[3]}/${match[4]}`;
  } else if (url.hostname === "raw.githubusercontent.com") {
    const match = /^\/([^/]+)\/([^/]+)\/([^/]+)\/(.+)$/.exec(url.pathname);
    if (!match) return source;
    path = `github/${match[1]}/${match[2]}/${match[3]}/${match[4]}`;
  } else return source;
  return `${STATIC_ASSET_BASE}/${path}${url.search}${url.hash}` as T;
}
