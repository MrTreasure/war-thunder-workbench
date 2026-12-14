import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import type { CSSProperties } from "react";
import type { Vehicle } from "./models";
import { supportedLoadoutWeapons, supportedWeaponGroups } from "./supported-loadout-weapons";
import { loadoutWeaponName } from "./loadout-presentation";
import { GameTip } from "./components/GameTip";
import { LoadoutWeaponDetails } from "./LoadoutWeaponDetails";
import { loadoutRevision } from "./loadouts";

export function SupportedLoadoutWeapons({
  unit,
  compact = false,
}: {
  unit: Vehicle;
  compact?: boolean;
}) {
 useLocale();
  const data = unit.wikiDetails?.loadouts;
  const weapons = supportedLoadoutWeapons(data);
  const groups = supportedWeaponGroups(weapons);
  const primary = ["missile", "bomb"].flatMap((id) => groups.filter((group) => group.id === id));
  const secondary = groups.filter((group) => !["missile", "bomb"].includes(group.id));
  const sections = [
    { id: "primary", groups: primary },
    { id: "secondary", groups: secondary },
  ].filter((section) => section.groups.length);

  return (
    <section
      className={`wt-supported-weapons ${compact ? "is-compact" : ""}`}
      aria-label={`${unit.name} 支持挂载的武器`}
    >
      <div className="wt-ground-section-heading">
        <h3>{t("支持挂载的武器与设备")}</h3>
        <span>{weapons.length ? `${weapons.length} 种` : t("资料状态")}</span>
      </div>
      {weapons.length ? (
        <>
          <div className="wt-supported-weapon-groups">
            {sections.map((section) => (
              <div className={`wt-supported-weapon-section is-${section.id}`} key={section.id}>
                {section.groups.map((group) => (
                  <div
                    className="wt-supported-weapon-group"
                    key={group.id}
                    style={
                      {
                        "--wt-weapon-group-weight": Math.max(1, Math.ceil(group.items.length / 6)),
                      } as CSSProperties
                    }
                  >
                    <h4>
                      {group.label}
                      <small>{group.items.length}</small>
                    </h4>
                    <ul>
                      {group.items.map((weapon) => (
                        <li key={weapon.key}>
                          <GameTip
                            label={loadoutWeaponName(weapon.name)}
                            triggerLabel={`查看 ${loadoutWeaponName(weapon.name)} 详细信息`}
                            className="wt-supported-weapon-trigger"
                            icon={
                              <>
                                {weapon.imageUrl && (
                                  <img
                                    src={weapon.imageUrl}
                                    width={28}
                                    height={28}
                                    loading="lazy"
                                    alt=""
                                  />
                                )}
                                <span>{loadoutWeaponName(weapon.name)}</span>
                              </>
                            }
                          >
                            <LoadoutWeaponDetails
                              option={weapon}
                              vehicleId={unit.id}
                              sourceHash={data ? loadoutRevision(data) : ""}
                            />
                          </GameTip>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="wt-dossier-empty">
          {data?.status === "none"
            ? t("来源明确列出无外挂选项。")
            : data?.status === "parse_failed"
              ? t("挂载资料需要核对，暂不展示未验证选项。")
              : t("来源未提供可核验的挂载武器清单。")}
        </p>
      )}
    </section>
  );
}
