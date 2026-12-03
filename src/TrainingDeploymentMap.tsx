import { useState } from "react";
import scene from "../previews/cas-training/data/japan-scene.json";
import airport from "../data/cas-airfields.json";
import { useMapCatalog } from "./map-data-store";
import { GroundSvgImage } from "./map-assets";
import { worldToMap } from "./ground-map-projection";
import { GameButton } from "./components/GameButton";

type Point = { id: string; team: number; position: number[]; label: string; kind: string };
export function TrainingDeploymentMap({ difficulty }: { difficulty: string }) {
  const { snapshot, loading, error, retry } = useMapCatalog();
  const [overview, setOverview] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [filters, setFilters] = useState(["friendly", "enemy", "tank", "defense", "airport"]);
  const [selected, setSelected] = useState<Point | null>(null);
  const map = snapshot?.atlas.maps.find((item) => item.id === scene.mapId);
  const count = difficulty === "pressure" ? 14 : 15;
  const defenseCount = difficulty === "pressure" ? 2 : 1;
  const points: Point[] = [1, 2].flatMap((team) => [
    ...scene.groundSpawns
      .filter((p) => p.team === team)
      .slice(0, count)
      .map((p, i) => ({
        ...p,
        kind: "tank",
        label: `${team === 1 ? "M1A1" : "T-80U"} · ${i + 1}`,
      })),
    ...scene.defenseSpawns
      .filter((p) => p.team === team)
      .slice(0, defenseCount)
      .map((p, i) => ({
        ...p,
        kind: "defense",
        label:
          team === 1 ? "M247" : difficulty !== "introduction" && i === 0 ? "Tor-M1" : "ZSU-23-4",
      })),
  ]);
  points.push({
    id: "airport",
    team: 1,
    position: airport.friendly.tm[3],
    kind: "airport",
    label: "友军机场",
  });
  const bounds = map?.bounds;
  const project = (p: number[]) => worldToMap(bounds!, [p[0], p[2]]);
  const air = bounds ? project(airport.friendly.tm[3]) : null;
  const view =
    overview && air ? `-80 -80 1160 ${Math.max(1160, air.y * 1000 + 160)}` : "300 260 420 450";
  return (
    <section className="wt-cas-panel" aria-labelledby="cas-deployment-title">
      <div className="wt-training-section-heading">
        <h3 id="cas-deployment-title">战场部署</h3>
        <GameButton onClick={() => setOverview(!overview)}>
          {overview ? "查看地面战区" : "查看机场与全景"}
        </GameButton>
      </div>
      <div className="wt-training-map-filters">
        {[
          ["friendly", "友军"],
          ["enemy", "敌军"],
          ["tank", "坦克"],
          ["defense", "防空"],
          ["airport", "机场"],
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
              <text key={p.id} x={uv.x * 1000} y={uv.y * 1000} className="wt-training-objective">
                {p.id}
              </text>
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
                  {p.kind === "tank" ? (
                    <rect x={-3} y={-4} width={6} height={8} />
                  ) : p.kind === "defense" ? (
                    <path d="M0 -6 5 4 -5 4Z" />
                  ) : (
                    <>
                      <circle r={35} />
                      <text x={50} y={8} fontSize={40}>
                        友军机场
                      </text>
                    </>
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
        {selected
          ? `${selected.team === 1 ? "友军" : "敌军"} ${selected.label} · X ${selected.position[0]} / Y ${selected.position[1]} / Z ${selected.position[2]}`
          : "点击或聚焦部署标记查看载具。"}
      </p>
    </section>
  );
}
