import { useId, useState } from "react";
import scene from "../previews/cas-training/data/japan-scene.json";
import { getCasDeployment } from "./training-builder";
import { useMapCatalog } from "./map-data-store";
import { GroundSvgImage } from "./map-assets";
import { worldToMap } from "./ground-map-projection";
import { GameButton } from "./components/GameButton";

// Same content-addressed native assets and multiply/alpha tint as the replay map.
const replayIconBase = "https://assets.mrtreasure.cc/war-thunder/replay/v1/";
const replayIcons: Record<string, string> = {
  tank: "replay-gnd_medium_tank_radar.b5eaf8a7305f43cf.svg",
  defense: "replay-gnd_spaa_radar.8d523f040f41cd28.svg",
  airport: "replay-spawn_ally.09c23115272799ec.svg",
  spawn: "replay-spawn_ally.09c23115272799ec.svg",
  A: "replay-basezone_small_mark_a.8c7a9428d11e06ec.svg",
  B: "replay-basezone_small_mark_b.524ece8e380a61ce.svg",
  C: "replay-basezone_small_mark_c.f005fbbd8a645df8.svg",
};
type Point = { id: string; team: number; position: number[]; label: string; kind: string };
export function TrainingDeploymentMap({ difficulty }: { difficulty: string }) {
  const filterId = useId().replace(/:/g, "");
  const { snapshot, loading, error, retry } = useMapCatalog();
  const [overview, setOverview] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [filters, setFilters] = useState([
    "friendly",
    "enemy",
    "tank",
    "defense",
    "airport",
    "spawn",
  ]);
  const [selected, setSelected] = useState<Point | null>(null);
  const map = snapshot?.atlas.maps.find((item) => item.id === scene.mapId);
  const deployment = getCasDeployment(difficulty);
  const points: Point[] = deployment.groundUnits.map((unit) => ({
    id: unit.id,
    team: unit.team,
    position: unit.position,
    label: unit.label,
    kind: unit.role === "air-defense" ? "defense" : "tank",
  }));
  points.push({
    id: deployment.airfield.id,
    team: 1,
    position: deployment.airfield.position,
    kind: "airport",
    label: "友军机场",
  });
  points.push({
    id: deployment.airSpawn.id,
    team: 1,
    position: deployment.airSpawn.position,
    kind: "spawn",
    label: "空中出生／复活点",
  });
  const currentSelection = selected ? points.find((point) => point.id === selected.id) : undefined;
  const bounds = map?.bounds;
  const project = (p: number[]) => worldToMap(bounds!, [p[0], p[2]]);
  const extent = bounds
    ? points
        .filter((point) => overview || !["airport", "spawn"].includes(point.kind))
        .map((point) => project(point.position))
    : [];
  const left = Math.min(...extent.map((point) => point.x * 1000), ...(overview ? [0] : [])) - 60;
  const top = Math.min(...extent.map((point) => point.y * 1000), ...(overview ? [0] : [])) - 60;
  const width =
    Math.max(...extent.map((point) => point.x * 1000), ...(overview ? [1000] : [])) - left + 60;
  const height =
    Math.max(...extent.map((point) => point.y * 1000), ...(overview ? [1000] : [])) - top + 60;
  const view = extent.length ? `${left} ${top} ${width} ${height}` : "0 0 1000 1000";
  return (
    <section className="wt-cas-panel" aria-labelledby="cas-deployment-title">
      <div className="wt-training-section-heading">
        <h3 id="cas-deployment-title">战场部署</h3>
        <GameButton onClick={() => setOverview(!overview)}>
          {overview ? "查看地面战区" : "查看机场与全景"}
        </GameButton>
      </div>
      <p className="wt-cas-map-note">双方各16辆 · 每车额外复活2次 · 坦克45秒／防空90秒</p>
      <div className="wt-training-map-filters">
        {[
          ["friendly", "友军"],
          ["enemy", "敌军"],
          ["tank", "坦克"],
          ["defense", "防空"],
          ["airport", "机场"],
          ["spawn", "出生点"],
        ].map(([id, label]) => (
          <label key={id}>
            <input
              type="checkbox"
              checked={filters.includes(id)}
              onChange={() =>
                setFilters((old) => (old.includes(id) ? old.filter((v) => v !== id) : [...old, id]))
              }
            />
            {label}
          </label>
        ))}
      </div>
      {loading && !map && <output>正在加载地图…</output>}
      {(error || (map && !bounds)) && (
        <p role="alert">
          {error || "此地图暂无世界坐标"} <GameButton onClick={retry}>重试</GameButton>
        </p>
      )}
      {map && bounds && (
        <svg className="wt-training-deployment" viewBox={view} aria-label="日本CAS训练原生部署位置">
          <defs>
            {["#527aff", "#ff5a52"].map((color, i) => (
              <filter key={color} id={`${filterId}-${i + 1}`} colorInterpolationFilters="sRGB">
                <feFlood floodColor={color} result="team" />
                <feBlend in="SourceGraphic" in2="team" mode="multiply" />
                <feComposite in2="SourceAlpha" operator="in" />
              </filter>
            ))}
          </defs>
          <GroundSvgImage
            asset={map.base}
            onFailure={() => setImageFailed(true)}
            onLoad={() => setImageFailed(false)}
            x={0}
            y={0}
            width={1000}
            height={1000}
            preserveAspectRatio="none"
          />
          {[...scene.tacticalObjectives, scene.objective].map((p) => {
            const uv = project(p.position);
            return (
              <GroundSvgImage
                key={p.id}
                asset={{ url: replayIconBase + replayIcons[p.id] }}
                x={uv.x * 1000 - 8}
                y={uv.y * 1000 - 8}
                width={16}
                height={16}
              />
            );
          })}
          {/* SVG interactive markers require button semantics. */}
          {/* eslint-disable-next-line jsx-a11y/prefer-tag-over-role */}
          {points
            .filter(
              (p) =>
                filters.includes(p.kind) && filters.includes(p.team === 1 ? "friendly" : "enemy"),
            )
            .map((p) => {
              const uv = project(p.position);
              return (
                <g
                  key={p.id}
                  transform={`translate(${uv.x * 1000} ${uv.y * 1000})`}
                  // SVG groups have no native button equivalent.
                  // eslint-disable-next-line jsx-a11y/prefer-tag-over-role
                  role="button"
                  tabIndex={0}
                  aria-label={`${p.team === 1 ? "友军" : "敌军"} ${p.label}`}
                  className={`wt-training-point is-team-${p.team}`}
                  onClick={() => setSelected(p)}
                  onFocus={() => setSelected(p)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelected(p);
                    }
                  }}
                >
                  <title>{p.label}</title>
                  <GroundSvgImage
                    asset={{ url: replayIconBase + replayIcons[p.kind] }}
                    x={p.kind === "airport" || p.kind === "spawn" ? -30 : -5}
                    y={p.kind === "airport" || p.kind === "spawn" ? -30 : -5}
                    width={p.kind === "airport" || p.kind === "spawn" ? 60 : 10}
                    height={p.kind === "airport" || p.kind === "spawn" ? 60 : 10}
                    filter={`url(#${filterId}-${p.team})`}
                  />
                  {(p.kind === "airport" || p.kind === "spawn") && (
                    <text x={42} y={8} fontSize={36}>
                      {p.label}
                    </text>
                  )}
                </g>
              );
            })}
        </svg>
      )}
      {imageFailed && (
        <p role="alert">地图底图加载失败，部署位置仍按原生坐标展示。请刷新页面重试。</p>
      )}
      {!overview && <p className="wt-cas-hint">机场位于地面战区南侧约14公里，切换全景查看。</p>}
      <p className="wt-training-point-detail" aria-live="polite">
        {currentSelection
          ? `${currentSelection.team === 1 ? "友军" : "敌军"} ${currentSelection.label}`
          : "点击或聚焦部署标记查看载具。"}
      </p>
    </section>
  );
}
