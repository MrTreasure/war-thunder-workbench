import { staticAssetURL } from "./static-asset-url";
import { battleBoosters } from "./battle-boosters";
import assets from "../data/battle-booster-assets.json";

export function BattleBoosters({ ids }: { ids: readonly string[] }) {
  const boosters = battleBoosters(ids);
  if (!boosters.length) return null;
  return (
    <section className="wt-battle-section">
      <h3>加成卡</h3>
      <ul className="wt-battle-boosters">
        {boosters.map((booster, index) => (
          <li
            key={`${booster.id}:${index}`}
            aria-label={`${booster.personal ? "个人" : "团队"} ${booster.label}`}
          >
            <span className={`wt-battle-booster-icon is-${booster.kind}`} aria-hidden="true">
              <img
                className="wt-battle-booster-base"
                src={staticAssetURL(booster.baseIcon)}
                alt=""
                width={84}
                height={84}
              />
              <img
                className="wt-battle-booster-effect"
                src={staticAssetURL(booster.effectIcon)}
                alt=""
                width={24}
                height={24}
              />
              <span className="wt-battle-booster-value">
                {[...`+${Math.max(booster.rpPercent, booster.slPercent)}%`].map(
                  (char, position) => (
                    <img
                      key={position}
                      className={char === "+" ? "is-plus" : char === "%" ? "is-percent" : ""}
                      src={staticAssetURL(assets.glyphs[char as keyof typeof assets.glyphs].url)}
                      alt=""
                      width={11}
                      height={17}
                      style={{ transform: `translateY(${-1.4 * position}px)` }}
                    />
                  ),
                )}
              </span>
            </span>
            <span className="wt-battle-booster-caption">
              {booster.kind === "rp" ? "研发点" : booster.kind === "sl" ? "银狮" : "研发点 · 银狮"}(
              {booster.personal ? "个人" : "团队"})
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
