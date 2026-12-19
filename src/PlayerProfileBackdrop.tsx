import { useLocale } from "./i18n/react";
import { useState } from "react";

import { useStoreCatalog } from "./store-catalog";
import { STATIC_ASSET_BASE } from "./static-asset-url";
const profileBackgroundPattern = /^profile_header_[a-z0-9_]{1,100}$/;

export function PlayerProfileBackdrop({ backgroundKey }: { backgroundKey?: string | null }) {
  useLocale();
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const id = backgroundKey || "profile_header_default";
  const commit = useStoreCatalog(true)?.profileBackgrounds?.[id];
  const mirror =
    commit && /^[a-f0-9]{40}$/.test(commit)
      ? STATIC_ASSET_BASE +
        "/github/gszabi99/War-Thunder-Datamine/" +
        commit +
        "/images.vromfs.bin_u/images/profile_headers/" +
        id +
        ".png"
      : "";
  const [failedMirror, setFailedMirror] = useState("");
  const useMirror = mirror && mirror !== failedMirror;
  if ((!useMirror && id === failedKey) || !profileBackgroundPattern.test(id)) return null;

  return (
    <img
      key={backgroundKey}
      className="wt-record-player-backdrop"
      src={useMirror ? mirror : `https://avatars.warthunder.com/header/${id}.png`}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => (useMirror ? setFailedMirror(mirror) : setFailedKey(id))}
    />
  );
}
