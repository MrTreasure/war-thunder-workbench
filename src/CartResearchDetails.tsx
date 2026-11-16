import { Modal } from "./Modal";
import { ResearchPoints } from "./ResearchPoints";
import { VehicleTile } from "./VehicleTile";
import { homeVehiclePresentation } from "./home-dashboard-model";
import { rankNumber } from "./planner";
import type { CartItem } from "./models";
import { format } from "./quotes";

export default function CartResearchDetails({
  item,
  close,
}: {
  item: CartItem;
  close: () => void;
}) {
  const groups = new Map<string, CartItem["lines"]>();
  for (const line of item.lines) {
    const rank = line.rank || homeVehiclePresentation(line.unitId)?.card?.rank || "等级待核验";
    const group = groups.get(rank) || [];
    group.push(line);
    groups.set(rank, group);
  }
  const ranks = [...groups.keys()].sort((a, b) => (rankNumber(a) || 99) - (rankNumber(b) || 99));
  return (
    <Modal
      title={item.title}
      subtitle="已保存的研发清单"
      close={close}
      className="wt-cart-research-dialog"
    >
      <div className="wt-cart-research-content">
        <div className="wt-cart-research-summary">
          <span>待研发总量</span>
          <strong>
            <ResearchPoints>
              {format(item.lines.reduce((sum, line) => sum + line.rp, 0))}
            </ResearchPoints>
          </strong>
          <small>
            {item.lines.length} 辆 · 保存于 {new Date(item.createdAt).toLocaleString("zh-CN")}
          </small>
        </div>
        {ranks.map((rank) => {
          const lines = groups.get(rank)!;
          return (
            <section key={rank} aria-label={`${rank}级研发载具`}>
              <h3 className="wt-research-rank-heading">
                <span>{rank === "等级待核验" ? rank : `${rank} 级`}</span>
                <span>
                  {lines.length} 辆 ·{" "}
                  <ResearchPoints>
                    {format(lines.reduce((sum, line) => sum + line.rp, 0))}
                  </ResearchPoints>
                </span>
              </h3>
              {lines.map((line) => {
                const entry = homeVehiclePresentation(line.unitId);
                return (
                  <div key={line.key} className="wt-cart-research-row">
                    <div>
                      <VehicleTile
                        unit={entry?.card || { id: line.unitId, name: line.name }}
                        country={line.country}
                        showRank
                      />
                      {line.reason && <small>{line.reason}</small>}
                    </div>
                    <strong>
                      <ResearchPoints>{format(line.rp)}</ResearchPoints>
                    </strong>
                  </div>
                );
              })}
            </section>
          );
        })}
        {!item.lines.length && <p className="calc-note">这份报价没有待研发载具。</p>}
        <p className="calc-note">研发点数保留保存时的快照。旧报价未记录等级时，按当前资料归类。</p>
        <details className="vehicle-disclosure">
          <summary>原始研发明细</summary>
          <pre>{item.details}</pre>
        </details>
      </div>
    </Modal>
  );
}
