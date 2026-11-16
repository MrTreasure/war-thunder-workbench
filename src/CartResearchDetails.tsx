import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { Modal } from "./Modal";
import { ResearchPoints } from "./ResearchPoints";
import { VehicleTile } from "./VehicleTile";
import { homeVehiclePresentation } from "./home-dashboard-model";
import { ResearchRankGroup } from "./ResearchRankGroup";
import { researchRankGroups } from "./research-ranks";
import type { CartItem } from "./models";
import { format } from "./quotes";

export default function CartResearchDetails({
  item,
  close,
}: {
  item: CartItem;
  close: () => void;
}) {
  useLocale();
  const groups = researchRankGroups(
    item.lines.map((line) => ({
      ...line,
      rank: line.rank || homeVehiclePresentation(line.unitId)?.card?.rank || "等级待核验",
    })),
  );
  return (
    <Modal
      title={item.title}
      subtitle={t("已保存的研发清单")}
      close={close}
      className="wt-cart-research-dialog"
    >
      <div className="wt-cart-research-content">
        <div className="wt-cart-research-summary">
          <span>{t("待研发总量")}</span>
          <strong>
            <ResearchPoints>
              {format(item.lines.reduce((sum, line) => sum + line.rp, 0))}
            </ResearchPoints>
          </strong>
          <small>
            {item.lines.length} {t("辆 · 保存于")}
            {new Date(item.createdAt).toLocaleString("zh-CN")}
          </small>
        </div>
        {groups.map((group) => (
          <ResearchRankGroup
            key={group.rank}
            rank={group.rank}
            count={group.entries.length}
            rp={group.rp}
          >
            {group.entries.map((line) => {
              const entry = homeVehiclePresentation(line.unitId);
              return (
                <VehicleTile
                  key={line.key}
                  unit={entry?.card || { id: line.unitId, name: line.name }}
                  country={line.country}
                  showCaption={false}
                />
              );
            })}
          </ResearchRankGroup>
        ))}
        {!item.lines.length && <p className="calc-note">{t("这份报价没有待研发载具。")}</p>}
        <p className="calc-note">
          {t("研发点数保留保存时的快照。旧报价未记录等级时，按当前资料归类。")}
        </p>
        <details className="vehicle-disclosure">
          <summary>{t("原始研发明细")}</summary>
          <pre>{item.details}</pre>
        </details>
      </div>
    </Modal>
  );
}
