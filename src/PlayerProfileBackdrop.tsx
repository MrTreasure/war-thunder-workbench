import { useLocale } from "./i18n/react";
import { useState } from "react";

const profileBackgroundPattern = /^profile_header_[a-z0-9_]{1,100}$/;

export function PlayerProfileBackdrop({ backgroundKey }: { backgroundKey?: string | null }) {
  useLocale();
  const [failedKey, setFailedKey] = useState<string | null>(null);
  if (
    !backgroundKey ||
    backgroundKey === failedKey ||
    !profileBackgroundPattern.test(backgroundKey)
  )
    return null;

  return (
    <img
      key={backgroundKey}
      className="wt-record-player-backdrop"
      src={`https://avatars.warthunder.com/header/${backgroundKey}.png`}
      alt=""
      aria-hidden="true"
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedKey(backgroundKey)}
    />
  );
}
