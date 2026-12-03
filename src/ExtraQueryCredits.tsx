import { useLocale } from "./i18n/react";
import { t } from "./i18n/core";
import { Link } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { QueryPointsBalance, RedTicketAmount } from "./QueryPointsBalance";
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
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const credits = session.credits;
  const balance = !credits
    ? "—"
    : !credits.enabled
      ? "0"
      : credits.total === null
        ? "不限"
        : (credits.remaining?.toLocaleString("zh-CN") ?? "—");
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
      {open && (
        <Modal title={t("红票")} close={close} className="wt-query-credit-dialog">
          <p>{goldenEagles.notice}</p>
          {session.gold?.enabled && (
            <p>
              {t("每日首次登录访问赠送")}
              <RedTicketAmount value={goldenEagles.dailyVisitGrant} />
              {t("，未用完可累计。")}
            </p>
          )}
          {credits?.enabled && credits.total === null && (
            <p>{t("当前账号红票不限，使用功能不扣红票。")}</p>
          )}
          <p className="wt-query-credit-balance">
            <QueryPointsBalance value={balance} />
          </p>
          {refreshing && <output>{t("正在更新余额…")}</output>}
          {error && <p role="alert">{t("余额更新失败，请稍后重试。")}</p>}
          {!(credits?.enabled && credits.total === null) && (
            <dl className="wt-query-credit-rates" aria-label={t("红票消耗规则")}>
              <div>
                <dt>{t("新查询")}</dt>
                <dd>
                  {credits?.costs?.query == null ? (
                    "—"
                  ) : (
                    <RedTicketAmount value={credits?.costs?.query} />
                  )}
                  {t("／次")}
                </dd>
              </div>
              <div>
                <dt>{t("新战报")}</dt>
                <dd>
                  {credits?.costs?.report == null ? (
                    "—"
                  ) : (
                    <RedTicketAmount value={credits?.costs?.report} />
                  )}
                  {t("／次")}
                </dd>
              </div>
              <div>
                <dt>{t("账号估值")}</dt>
                <dd>
                  {credits?.costs?.valuation == null ? (
                    "—"
                  ) : (
                    <RedTicketAmount value={credits?.costs?.valuation} />
                  )}
                  {t("／次")}
                </dd>
              </div>
              <div>
                <dt>{t("额外载具当日解锁")}</dt>
                <dd>
                  <RedTicketAmount value={goldenEagles.analysis.additionalEntryCost} />
                  {t("／辆")}
                </dd>
              </div>
            </dl>
          )}
          {session.gold?.preview && <p>{t("预览红票独立记录，不影响正式账号余额。")}</p>}
          <Link
            className="wt-red-tickets-cta"
            to="/red-tickets"
            preload={false}
            onClick={() => setOpen(false)}
          >
            {t("获取更多红票 →")}
          </Link>
          <p>{t("缓存命中不扣红票；请求失败释放预占，同一请求重试不重复扣减。")}</p>
          {!!credits?.reserved && (
            <p>
              {t("处理中预占")}
              <RedTicketAmount value={credits.reserved} />
              {t("，已从可用余额中扣除。")}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
