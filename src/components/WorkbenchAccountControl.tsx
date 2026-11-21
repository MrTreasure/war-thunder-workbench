import { useState } from "react";
import { HeyboxAccountDialog } from "./HeyboxAccountDialog";
import { useWorkbenchAccount } from "../WorkbenchAccount";
import { StatsAccountMenu } from "./StatsAccountMenu";
import { LoadingStatus } from "./LoadingStatus";
export function WorkbenchAccountControl() {
  const { user, busy, initializing, error, clearError, login, logout } = useWorkbenchAccount();
  const [heybox, setHeybox] = useState<"bind" | null>(null);
  return (
    <div className="wt-header-account">
      {user?.id ? (
        <div>
          <StatsAccountMenu
            name={user.displayName || user.email || "已登录"}
            onLogout={logout}
            onHeyboxLink={() => setHeybox("bind")}
          />
        </div>
      ) : initializing || busy ? (
        <LoadingStatus label={initializing ? "账号加载中…" : "登录中…"} inline />
      ) : (
        <button
          type="button"
          className="wt-header-login"
          onClick={() => void login()}
        >
          登录
        </button>
      )}
      {heybox && <HeyboxAccountDialog purpose="bind" close={() => setHeybox(null)} />}
      {error && (
        <div className="wt-header-auth-message" role="alert">
          <span>{error}</span>
          <button type="button" className="quiet-button" onClick={clearError}>
            关闭
          </button>
        </div>
      )}
    </div>
  );
}
