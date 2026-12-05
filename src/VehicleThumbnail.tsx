import { t } from "./i18n/core";
import { useState } from "react";
type ThumbnailVehicle = { id: string; imageUrl?: string; thumbnailUrl?: string };
import { vehicleMedia } from "./vehicle-media";
function Thumbnail({ unit }: { unit: ThumbnailVehicle }) {
  const media = vehicleMedia(unit.id, unit.imageUrl, unit.thumbnailUrl);
  const sources = [...new Set([media.thumbnailUrl, media.imageUrl, media.placeholderThumbnailUrl])];
  const [attempt, setAttempt] = useState(0);
  const source = sources[attempt];
  if (!source)
    return (
      <span className="unit-art-unavailable" aria-label={t("图片暂缺")}>
        —
      </span>
    );
  return (
    <img
      className="unit-art"
      src={source}
      width={116}
      height={68}
      alt={source === media.placeholderThumbnailUrl ? t("官方图片施工中") : ""}
      draggable={false}
      loading="lazy"
      decoding="async"
      onError={() => {
        setAttempt(attempt + 1);
      }}
    />
  );
}
export function VehicleThumbnail({ unit }: { unit: ThumbnailVehicle }) {
  return (
    <Thumbnail key={`${unit.id}:${unit.imageUrl || ""}:${unit.thumbnailUrl || ""}`} unit={unit} />
  );
}
