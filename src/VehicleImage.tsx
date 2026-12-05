import { vehicleDisplayName } from "./vehicle-display-name";
import { vehicleMedia } from "./vehicle-media";
import { useState } from "react";
import type { Vehicle } from "./models";
function Image({ unit }: { unit: Vehicle }) {
  const media = vehicleMedia(unit.id, unit.imageUrl, unit.thumbnailUrl);
  const sources = [...new Set([media.imageUrl, media.thumbnailUrl, media.placeholderImageUrl])];
  const [attempt, setAttempt] = useState(0);
  const source = sources[attempt];
  const [loaded, setLoaded] = useState(false);
  if (!source)
    return (
      <span className="vehicle-image-unavailable">
        官方图片暂时无法载入，可点击载具标题查看官方资料。
      </span>
    );
  return (
    <span className="vehicle-image-frame" data-loading={!loaded}>
      {!loaded && <output className="vehicle-image-status">正在载入官方图片…</output>}
      <img
        src={source}
        alt={
          source === media.placeholderImageUrl
            ? "官方图片施工中"
            : `${vehicleDisplayName(unit.name)} 官方载具图片`
        }
        width={1000}
        height={600}
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          setAttempt(attempt + 1);
        }}
      />
      {source === media.thumbnailUrl && source !== media.placeholderImageUrl && loaded && (
        <small className="vehicle-image-status">大图暂不可用，显示官方预览图</small>
      )}
      {source === media.placeholderImageUrl && loaded && (
        <small className="vehicle-image-status">官方图片施工中</small>
      )}
    </span>
  );
}
export function VehicleImage({ unit }: { unit: Vehicle }) {
  return <Image key={`${unit.id}:${unit.imageUrl || ""}:${unit.thumbnailUrl || ""}`} unit={unit} />;
}
