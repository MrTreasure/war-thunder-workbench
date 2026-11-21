import { t, getLocale, localize } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useRef, useState } from "react";
import { QueryPointsBalance } from "./QueryPointsBalance";
import { GoldAcquisitionDialog } from "./GoldAcquisitionDialog";
import { Modal } from "./Modal";
import type { StatsConfig, StatsSession } from "./player-stats-api";
import goldenEagles from "../data/site-golden-eagles.json";

/** The existing private ledger supplies balances; currency naming is presentation. */
export function ExtraQueryCredits({
  session,
  refresh,
}: {
  session: StatsSession;
  refresh: () => Promise<unknown>;
  config: StatsConfig | null;
}) {
  useLocale();
  const [open, setOpen] = useState(false);
  const [acquisitionOpen, setAcquisitionOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const credits = session.credits;
  const balance = !credits
    ? "—"
    : !credits.enabled
      ? "0"
      : credits.total === null
        ? t("不限")
        : (credits.remaining?.toLocaleString(getLocale()) ?? "—");
  function close() {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }
  function explain() {
    setOpen(true);
    setRefreshing(true);
    setError(false);
    void refresh()
      .catch(() => setError(true))
      .finally(() => setRefreshing(false));
  }
  return (
    <div className="wt-extra-query-credits">
      <button
        ref={trigger}
        className="wt-extra-query-credit-button"
        type="button"
        onClick={explain}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <QueryPointsBalance value={balance} />
      </button>
      {acquisitionOpen && <GoldAcquisitionDialog close={() => setAcquisitionOpen(false)} />}
      {open && (
        <Modal title={t("站内金鹰")} close={close} className="wt-query-credit-dialog">
          <p>{localize(goldenEagles.notice)}</p>
          <p className="wt-query-credit-balance">
            <QueryPointsBalance value={balance} />
          </p>
          {refreshing && <output>{t("正在更新余额…")}</output>}
          {error && <p role="alert">{t("余额更新失败，请稍后重试。")}</p>}
          <dl className="wt-query-credit-rates" aria-label={t("金鹰消耗规则")}>
            <div>
              <dt>{t("新查询")}</dt>
              <dd>{t("{0} 金鹰／次", [credits?.costs?.query ?? "—"])}</dd>
            </div>
            <div>
              <dt>{t("新战报")}</dt>
              <dd>{t("{0} 金鹰／次", [credits?.costs?.report ?? "—"])}</dd>
            </div>
            <div>
              <dt>{t("账号估值")}</dt>
              <dd>{t("{0} 金鹰／次", [credits?.costs?.valuation ?? "—"])}</dd>
            </div>
            <div>
              <dt>{t("额外载具当日解锁")}</dt>
              <dd>{t("{0} 查询点／辆", [goldenEagles.analysis.additionalEntryCost])}</dd>
            </div>
          </dl>
          {session.gold?.preview && <p>{t("预览金鹰独立记录，不影响正式账号余额。")}</p>}
          <button
            type="button"
            onClick={() => {
              setOpen(false);
              setAcquisitionOpen(true);
            }}
          >
            {t("获取更多查询金鹰")}
          </button>
          <p>{t("缓存命中不扣金鹰；请求失败释放预占，同一请求重试不重复扣减。")}</p>
          {!!credits?.reserved && (
            <p>
              {t("处理中预占 {0} 金鹰，已从可用余额中扣除。", [
                credits.reserved.toLocaleString(getLocale()),
              ])}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
