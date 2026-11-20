import "./query-points.css";
import { Modal } from "./Modal";
import goldenEagles from "../data/site-golden-eagles.json";
export function GoldAcquisitionDialog({ close }: { close: () => void }) {
  return <Modal title="获取更多查询金鹰" close={close} className="wt-query-credit-dialog">
    <p>获取方式待补充。</p>
    <p className="calc-note">{goldenEagles.notice}</p>
  </Modal>;
}
