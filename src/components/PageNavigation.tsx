import { t } from "../i18n/core";
import { useLocale } from "../i18n/react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { GameSelect } from "./GameSelect";
import { useEffect, useRef, useState, useId } from "react";
import { createPortal } from "react-dom";
import { ServerFundraiser } from "../ServerFundraiser";
import { Modal } from "../Modal";
import supportCode from "../assets/support-code.png";
import "../navigation-tools.css";
function ToolsPlus() {
  useLocale();
  const id = useId();
  return (
    <svg className="wt-tools-plus" viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="#f6b09b" />
          <stop offset="0.26" stopColor="#c95743" />
          <stop offset="0.5" stopColor="#8b2b23" />
          <stop offset="0.56" stopColor="#b74b39" />
          <stop offset="1" stopColor="#5a1f1d" />
        </linearGradient>
      </defs>
      <path
        d="M12 3h8v9h9v8h-9v9h-8v-9H3v-8h9z"
        fill={`url(#${id})`}
        stroke="#401a18"
        strokeWidth="1.5"
      />
      <path d="M13 4h6M4 13h9V4M20 13h8M13 21v7" fill="none" stroke="#e18a70" strokeWidth="1" />
    </svg>
  );
}

export function PageNavigation({
  page,
  onFeedback,
}: {
  onFeedback: () => void;
  page:
    | "home"
    | "tree"
    | "lineups"
    | "maps"
    | "replays"
    | "training"
    | "stats"
    | "sales"
    | "collection"
    | "disclaimer"
    | "loadouts"
    | "weakpoints"
    | "more"
    | "buying";
}) {
  useLocale();
  const navigate = useNavigate();
  const [support, setSupport] = useState(false);
  const [menu, setMenu] = useState<{ left: number; top: number } | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const source = useRef<HTMLElement | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const isValuationBoard = useLocation({
    select: ({ pathname }) =>
      pathname === "/valuation-leaderboard" || pathname.startsWith("/valuation-leaderboard/"),
  });
  const activePage = isValuationBoard ? "valuation-leaderboard" : page;
  const secondary = [
    "lineups",
    "maps",
    "replays",
    "training",
    "loadouts",
    "weakpoints",
    "more",
    "buying",
    "valuation-leaderboard",
  ].includes(activePage);
  const tools = [
    { to: "/silver-crate", label: t("模拟开箱"), id: "silver-crate" },
    { to: "/valuation-leaderboard", label: t("估值排行榜"), id: "valuation-leaderboard" },
    { to: "/lineups/lobby", label: t("出击队列"), id: "lineups" },
    { to: "/maps", label: t("陆战地图"), id: "maps" },
    { to: "/replays", label: t("地图回放"), id: "replays" },
    { to: "/training", label: t("AI训练"), id: "training" },
    { to: "/loadouts", label: t("模拟挂载"), id: "loadouts" },
    { to: "/weakpoints", label: t("坦克弱点"), id: "weakpoints" },
    { to: "/buying", label: t("什么值得买"), id: "buying" },
  ] as const;
  function toggleMenu(element: HTMLElement) {
    source.current = element;
    if (menu) {
      setMenu(null);
      return;
    }
    const r = element.getBoundingClientRect();
    setMenu({ left: Math.max(8, Math.min(r.left, window.innerWidth - 228)), top: r.bottom + 8 });
  }
  useEffect(() => {
    if (!menu) return;
    panel.current?.querySelector("a")?.focus();
    const dismiss = (event: PointerEvent) => {
      if (
        !panel.current?.contains(event.target as Node) &&
        !source.current?.contains(event.target as Node)
      )
        setMenu(null);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(null);
        source.current?.focus();
      }
    };
    const resize = () => setMenu(null);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", key);
    window.addEventListener("resize", resize);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", key);
      window.removeEventListener("resize", resize);
    };
  }, [menu]);
  return (
    <>
      <nav className="page-navigation wt-primary-navigation" aria-label={t("工具页面")}>
        <Link
          to="/home"
          title={t("导航说明：我的")}
          preload={false}
          aria-current={page === "home" ? "page" : undefined}
        >
          {t("我的")}
        </Link>
        <Link
          to="/tree"
          title={t("导航说明：科技树")}
          preload={false}
          aria-current={page === "tree" ? "page" : undefined}
        >
          {t("科技树")}
        </Link>
        <Link
          to="/stats"
          title={t("导航说明：战绩查询")}
          preload={false}
          aria-current={activePage === "stats" ? "page" : undefined}
        >
          {t("战绩查询")}
        </Link>
        <Link
          to="/sales"
          title={t("导航说明：活动日历")}
          preload={false}
          aria-current={page === "sales" ? "page" : undefined}
        >
          {t("活动日历")}
        </Link>
        <Link
          to="/collection"
          title={t("导航说明：收藏百科")}
          preload={false}
          aria-current={page === "collection" ? "page" : undefined}
        >
          {t("收藏百科")}
        </Link>
        <button type="button" title={t("导航说明：打赏本站")} onClick={() => setSupport(true)}>
          {t("打赏本站")}
        </button>
        <button
          type="button"
          title={t("导航说明：更多功能")}
          ref={anchor}
          aria-expanded={!!menu}
          aria-controls={menuId}
          aria-current={secondary ? "page" : undefined}
          onClick={(e) => toggleMenu(e.currentTarget)}
        >
          <ToolsPlus />
          {t("更多功能")}
        </button>
      </nav>
      <nav className="mobile-page-navigation" aria-label={t("工具页面")}>
        <GameSelect
          aria-label={t("切换页面")}
          value={secondary ? "more" : page}
          onValueChange={(value) => {
            if (value === "support") setSupport(true);
            else if (value === "more") {
              const el = document.querySelector<HTMLElement>(".mobile-page-navigation");
              if (el) toggleMenu(el);
            } else if (
              value === "home" ||
              value === "tree" ||
              value === "stats" ||
              value === "sales" ||
              value === "collection"
            )
              void navigate({ to: `/${value}` });
          }}
        >
          <option value="home">{t("我的")}</option>
          <option value="tree">{t("科技树")}</option>
          <option value="stats">{t("战绩查询")}</option>
          <option value="sales">{t("活动日历")}</option>
          <option value="collection">{t("收藏百科")}</option>
          <option value="support">{t("打赏本站")}</option>
          <option value="more">{t("＋ 更多功能")}</option>
        </GameSelect>
        <button
          className="wt-mobile-more"
          aria-label={t("更多功能")}
          aria-expanded={!!menu}
          type="button"
          onClick={(e) => toggleMenu(e.currentTarget)}
        >
          <ToolsPlus />
        </button>
      </nav>
      {menu &&
        createPortal(
          <div
            ref={panel}
            id={menuId}
            className="wt-more-tools"
            style={{ left: menu.left, top: menu.top }}
            aria-label={t("更多功能")}
          >
            <Link className="wt-more-overview" to="/more" onClick={() => setMenu(null)}>
              {t("更多功能")}
            </Link>
            {tools.map((tool) => (
              <Link
                key={tool.id}
                to={tool.to}
                preload={false}
                aria-current={activePage === tool.id ? "page" : undefined}
                onClick={() => setMenu(null)}
              >
                {tool.label}
                <span aria-hidden="true">→</span>
              </Link>
            ))}
            <button
              type="button"
              className="wt-mobile-feedback"
              onClick={() => {
                setMenu(null);
                onFeedback();
              }}
            >
              {t("我要反馈")}
              <span aria-hidden="true">→</span>
            </button>
          </div>,
          document.body,
        )}
      {support && (
        <Modal
          title={t("服务器众筹与打赏")}
          close={() => setSupport(false)}
          className="wt-support-dialog"
        >
          <ServerFundraiser />
          <img
            src={supportCode}
            alt={t("Treasure 的赞赏码，感谢对战雷工作台的支持")}
            width={1152}
            height={1152}
          />
        </Modal>
      )}
    </>
  );
}
