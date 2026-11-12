import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { loadoutBattleRating } from "./loadout-br";
import type { CSSProperties } from "react";
import type { LoadoutPreview, LoadoutVehicle } from "./loadout-shares";
import { VehicleTile } from "./VehicleTile";
import { GameTip } from "./components/GameTip";
import { GameIcon } from "./components/GameIcon";
import { LoadoutWeaponDetails } from "./LoadoutWeaponDetails";
import { loadoutWeaponName, loadoutWeaponLabelWidth } from "./intl-loadout-presentation";
export function LoadoutSummaryStrip({
  vehicle,
  preview,
}: {
  vehicle?: LoadoutVehicle;
  preview?: LoadoutPreview;
}) {
  useLocale();
  const br =
    vehicle &&
    preview &&
    !preview.sourceChanged &&
    preview.items.every((item) => item.count !== null)
      ? loadoutBattleRating(
          vehicle.id,
          preview.items.map((item) => ({ name: item.name, count: item.count! })),
        )
      : null;
  return (
    <>
      <div className="wt-mount-summary-strip" aria-label={t("机型与挂载列表")}>
        {vehicle && (
          <div className="wt-mount-summary-aircraft">
            <VehicleTile
              unit={br ? { ...vehicle, br: { ...vehicle.br, ...br.baseRanks } } : vehicle}
              showPackPrice={false}
              footerLabel={t("{0} 级{1}", [vehicle.rank, br ? t("· 基础 BR") : ""])}
            />
          </div>
        )}
        {!!preview?.items.length && (
          <ul className="wt-mount-preview-slots">
            {preview.items.map((item, index) => (
              <li
                key={`${item.station}-${index}`}
                style={
                  {
                    "--wt-weapon-label-width": `${loadoutWeaponLabelWidth(item.name)}em`,
                  } as CSSProperties
                }
              >
                <GameTip
                  className="wt-mount-preview-weapon"
                  label={`${item.label} · ${loadoutWeaponName(item.name)}`}
                  triggerLabel={t("查看{0}的挂载详情", [item.label])}
                  icon={
                    <>
                      <span className="wt-mount-preview-top">
                        <span className="wt-mount-preview-label">{item.label}</span>
                        <span>× {item.count ?? t("未知")}</span>
                      </span>
                      {item.imageUrl ? (
                        <img src={item.imageUrl} alt="" width={48} height={40} loading="lazy" />
                      ) : (
                        <GameIcon name="loadout" />
                      )}
                      <span className="wt-mount-preview-name">{loadoutWeaponName(item.name)}</span>
                    </>
                  }
                >
                  <p>
                    {t("数量：")}
                    {item.count ?? t("未知")} ·{" "}
                    {item.weightKg === null
                      ? t("重量未知")
                      : t("{0} 千克", [item.weightKg.toLocaleString()])}
                  </p>
                  <LoadoutWeaponDetails option={item} />
                </GameTip>
              </li>
            ))}
          </ul>
        )}
      </div>
      {br && (
        <p className="wt-mount-note">
          {t("挂载 BR：")}
          {(br.category === "helicopters" ? ["rb"] : ["rb", "trb"])
            .map((key) =>
              br.modes[key]
                ? `${key === "rb" && br.category !== "helicopters" ? t("空战历史") : t("陆战历史")} ${br.modes[key].calculated?.toFixed(1) ?? t("待核对")}`
                : null,
            )
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {preview?.sourceChanged && (
        <p className="wt-mount-warning">{t("来源版本已更新，打开方案后重新核对挂载。")}</p>
      )}
      {!preview?.sourceChanged && !preview?.items.length && (
        <p className="wt-mount-note">{t("挂载明细暂无可用资料，请打开方案核对。")}</p>
      )}
    </>
  );
}
