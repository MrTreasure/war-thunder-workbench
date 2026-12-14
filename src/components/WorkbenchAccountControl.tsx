import { t } from "../i18n/core";
import { useLocale } from "../i18n/react";
import { useWorkbenchAccount } from "../WorkbenchAccount";
import { StatsAccountMenu } from "./StatsAccountMenu";
import { LoadingStatus } from "./LoadingStatus";
export function WorkbenchAccountControl() {
 useLocale();
  const { user, busy, initializing, error, clearError, login, logout } = useWorkbenchAccount();
  return (
    <div className="wt-header-account">
      {user?.id ? (
        <div>
          <StatsAccountMenu
            key={user.id}
            name={user.displayName || user.email || t("已登录")}
            onLogout={logout}
          />
        </div>
      ) : initializing || busy ? (
        <LoadingStatus label={initializing ? t("账号加载中…") : t("登录中…")} inline />
      ) : (
        <button
          type="button"
          className="wt-header-login"
          onClick={() => void login()}
        >{t("登录")}</button>
      )}
      {error && (
        <div className="wt-header-auth-message" role="alert">
          <span>{error}</span>
          <button type="button" className="quiet-button" onClick={clearError}>{t("关闭")}</button>
        </div>
      )}
    </div>
  );
}
