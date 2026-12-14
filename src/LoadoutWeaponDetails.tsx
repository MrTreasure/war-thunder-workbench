import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import type { WikiLoadoutOption } from "./models";
import { loadoutParameterValue } from "./loadout-presentation";
import { missileBrief } from "./loadout-weapon-details";
import {
  datamineWeaponSnapshot,
  datamineWeaponRows,
  datamineWeaponNotice,
} from "./datamine-weapon-parameters";
import { loadoutEquipmentEntry, loadoutEquipmentParameters } from "./loadout-equipment";
export function LoadoutWeaponBrief({ option }: { option: WikiLoadoutOption }) {
 useLocale();
  const fields = missileBrief(option.parameters);
  return (
    <dl className="wt-mount-weapon-brief" aria-label={t("武器主要参数")}>
      {fields.map((field) => (
        <div key={field.id}>
          <dt className={field.id === "guidance" ? "sr-only" : undefined}>{field.label}</dt>
          <dd>{field.value ? loadoutParameterValue(field.value) : t("未知")}</dd>
        </div>
      ))}
    </dl>
  );
}
export function LoadoutWeaponDetails({
  option,
  vehicleId = "",
  sourceHash = "",
}: {
  option: Pick<WikiLoadoutOption, "name" | "parameters" | "source"> & { weaponId?: string | null };
  vehicleId?: string;
  sourceHash?: string;
}) {
 useLocale();
  const supplemental = loadoutEquipmentParameters(
    vehicleId,
    option.name,
    sourceHash,
    option.parameters,
  );
  const fields = [...option.parameters, ...supplemental];
  const entry = loadoutEquipmentEntry(vehicleId, option.name, sourceHash);
  const supplement = datamineWeaponSnapshot(option);
  return (
    <>
      <p className="wt-mount-source-name">{t("来源名称：")}{option.name}</p>
      <dl className="wt-mount-weapon-parameters" aria-label={t("完整武器参数")}>
        {fields.map((parameter) => (
          <div key={parameter.id}>
            <dt>{parameter.label}</dt>
            <dd>{loadoutParameterValue(parameter.value)}</dd>
          </div>
        ))}
      </dl>
      {!fields.length && <p>{t("来源未提供详细武器参数。")}</p>}
      {entry && (
        <a
          href={`https://github.com/gszabi99/War-Thunder-Datamine/blob/${entry.commit}/${entry.sourcePath}`}
          target="_blank"
          rel="noopener noreferrer"
        >
          查看游戏配置 ↗
        </a>
      )}
      {option.source && (
        <a href={option.source} target="_blank" rel="noopener noreferrer">{t("查看官方 Wiki 来源 ↗")}</a>
      )}
      {supplement && (
        <section>
          <h4>游戏配置补充</h4>
          <p className="wt-mount-note">{datamineWeaponNotice}</p>
          <dl className="wt-mount-weapon-parameters" aria-label="游戏配置补充参数">
            {datamineWeaponRows(supplement).map((field) => (
              <div key={field.id}>
                <dt>{field.label}</dt>
                <dd>{field.value ?? t("未知")}</dd>
              </div>
            ))}
          </dl>
          <a href={supplement.source.url} target="_blank" rel="noopener noreferrer">
            Datamine · {supplement.gameVersion} · {supplement.source.commit.slice(0, 12)} ↗
          </a>
          <p className="wt-mount-note">采集：{supplement.source.checkedAt.slice(0, 10)}</p>
        </section>
      )}
    </>
  );
}
