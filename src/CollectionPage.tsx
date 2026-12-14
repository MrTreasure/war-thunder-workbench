import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import CollectionEncyclopedia from "./CollectionEncyclopedia";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { GameButton } from "./components/GameButton";
import "./decal-catalog.css";

export function CollectionPage() {
 useLocale();
  const { user, identityVersion, busy, login, error } = useWorkbenchAccount();
  if (user?.id) return <CollectionEncyclopedia key={user.id + ":" + identityVersion} />;
  return (
    <main className="wt-decal-page">
      <header className="wt-decal-heading">
        <div>
          <span className="wt-decal-label">COLLECTION</span>
          <h2>{t("收藏百科")}</h2>
          <p>头像、头像框、称号、个人背景、贴花与 3D 装饰物</p>
        </div>
      </header>
      <section className="wt-decal-login">
        <h3>登录后浏览收藏百科</h3>
        <p>按名称、物品 ID 或活动关键词查找藏品，查看背景介绍与获取方式。查询不消耗红票。</p>
        <GameButton tone="battle" busy={busy} onClick={() => void login()}>
          登录工作台
        </GameButton>
        {error && (
          <p role="alert" className="wt-decal-error">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
