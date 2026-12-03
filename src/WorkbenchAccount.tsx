import { isRegisteredMapPreview } from "./map-preview-location";
import { appBasePath, pathLocale } from "./i18n/urls";
import { t, getLocale } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { localize } from "./i18n/core";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  loginChallenge,
  hasStatsToken,
  forgetStatsAccount,
  notifyStatsAccountLogin,
  ensureStatsDevice,
  readStatsSession,
  resumeStatsIdentity,
  statsAccountHint,
  setStatsToken,
  statsRequest,
} from "./player-stats-api";
import type { StatsLogin, StatsSession, StatsUser } from "./player-stats-api";

type Account = {
  session: StatsSession | null;
  user: StatsUser | null;
  busy: boolean;
  initializing: boolean;
  error: string;
  identityVersion: number;
  clearError: () => void;
  updateUser: (user: StatsUser) => void;
  refreshSession: () => Promise<StatsSession>;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  acceptLogin: (token: string, user: StatsUser) => Promise<void>;
};
const AccountContext = createContext<Account | null>(null);
export function WorkbenchAccountProvider({
  children,
  identityOnly,
}: {
  children: ReactNode;
  identityOnly: boolean;
}) {
  useLocale();
  const [session, setSession] = useState<StatsSession | null>(null);
  const [user, setUser] = useState<StatsUser | null>(null);
  const [busy, setBusy] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [error, setError] = useState("");
  const [identityVersion, setIdentityVersion] = useState(0);
  const acceptedUser = useRef<StatsUser | null>(null);
  const identityKnown = useRef(false);
  const identityOnlyRef = useRef(identityOnly);
  const pending = useRef<{
    verifier: string;
    state: string;
    popup: Window;
    device: Promise<boolean>;
  } | null>(null);
  const restoring = useRef(false);
  const identityFlight = useRef<{
    controller: AbortController;
    promise: Promise<StatsUser | null>;
  } | null>(null);
  const sessionFlight = useRef<{
    controller: AbortController;
    promise: Promise<StatsSession>;
  } | null>(null);
  const applyIdentity = useCallback((next: StatsUser | null) => {
    if (identityKnown.current && acceptedUser.current?.id !== next?.id)
      setIdentityVersion((version) => version + 1);
    acceptedUser.current = next;
    identityKnown.current = true;
    setUser(next);
  }, []);
  const refreshIdentity = useCallback(() => {
    if (identityKnown.current && (!acceptedUser.current || hasStatsToken()))
      return Promise.resolve(acceptedUser.current);
    if (identityFlight.current) return identityFlight.current.promise;
    const controller = new AbortController();
    const promise = resumeStatsIdentity(controller.signal)
      .then((value) => {
        controller.signal.throwIfAborted();
        if (value) setStatsToken(value.token);
        applyIdentity(value?.user ?? null);
        return value?.user ?? null;
      })
      .finally(() => {
        if (identityFlight.current?.controller === controller) identityFlight.current = null;
      });
    identityFlight.current = { controller, promise };
    return promise;
  }, [applyIdentity]);
  const refreshSession = useCallback(() => {
    if (sessionFlight.current) return sessionFlight.current.promise;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
    const promise = refreshIdentity()
      .then(() => readStatsSession(signal))
      .then((value) => {
        signal.throwIfAborted();
        applyIdentity(value.user);
        setSession(value);
        return value;
      })
      .finally(() => {
        if (sessionFlight.current?.controller === controller) sessionFlight.current = null;
      });
    sessionFlight.current = { controller, promise };
    return promise;
  }, [applyIdentity, refreshIdentity]);
  const resetIdentity = useCallback(() => {
    identityFlight.current?.controller.abort();
    sessionFlight.current?.controller.abort();
    identityFlight.current = null;
    sessionFlight.current = null;
    acceptedUser.current = null;
    identityKnown.current = false;
    setUser(null);
    setSession(null);
    setIdentityVersion((value) => value + 1);
  }, []);
  useEffect(() => {
    const previous = identityOnlyRef.current;
    identityOnlyRef.current = identityOnly;
    if (previous && !identityOnly && !initializing) void refreshSession().catch(() => {});
  }, [identityOnly, initializing, refreshSession]);
  const acceptLogin = useCallback(
    async (token: string, identity: StatsUser) => {
      if (typeof token !== "string" || !token || typeof identity?.id !== "string" || !identity.id)
        throw Error("账号服务返回的登录信息不完整，请重试。");
      resetIdentity();
      setStatsToken(token);
      applyIdentity(identity);
      setInitializing(false);
      notifyStatsAccountLogin();
      setError("");
      if (!identityOnlyRef.current) await refreshSession();
    },
    [applyIdentity, refreshSession, resetIdentity],
  );
  useEffect(() => {
    async function restore() {
      const url = new URL(window.location.href);
      const code = url.searchParams.get("wt_auth_code");
      const silentMiss = url.searchParams.get("wt_auth_silent") === "miss";
      const state = url.searchParams.get("wt_auth_state");
      const saved = sessionStorage.getItem("wt-auth-intent-v1");
      if (silentMiss) {
        const original = saved
          ? (JSON.parse(saved) as {
              state: string;
              originalPath?: string;
              destinationPath?: string;
              returnUrl?: string;
              expires: number;
            })
          : null;
        sessionStorage.removeItem("wt-auth-intent-v1");
        url.searchParams.delete("wt_auth_silent");
        url.searchParams.delete("wt_auth_state");
        if (original && original.state === state && original.expires > Date.now()) {
          const destination = new URL(
            original.destinationPath || original.originalPath || original.returnUrl || "/",
            location.origin,
          );
          if (
            destination.origin === location.origin &&
            (destination.pathname === location.pathname ||
              appBasePath(destination.pathname) === appBasePath(location.pathname))
          ) {
            const changedPath = destination.pathname !== location.pathname;
            history.replaceState(history.state, "", destination);
            if (changedPath) window.dispatchEvent(new Event("wt-language-url-change"));
          } else history.replaceState(history.state, "", url);
        } else history.replaceState(history.state, "", url);
      }
      if (code) {
        sessionStorage.removeItem("wt-auth-intent-v1");
        url.searchParams.delete("wt_auth_code");
        url.searchParams.delete("wt_auth_state");
        history.replaceState(history.state, "", url);
        if (!saved) throw new Error("登录请求已过期，请重新登录。");
        const intent = JSON.parse(saved) as {
          verifier: string;
          state: string;
          returnUrl?: string;
          originalPath?: string;
          destinationPath?: string;
          destinationUrl?: string;
          expires: number;
        };
        if (intent.state !== state || intent.expires < Date.now())
          throw new Error("登录请求已过期，请重新登录。");
        const original = new URL(
          intent.returnUrl || location.origin + appBasePath(location.pathname),
        );
        if (original.origin !== location.origin || original.pathname !== location.pathname)
          throw new Error("登录返回地址无效。");
        const destination = new URL(
          intent.destinationPath ||
            intent.destinationUrl ||
            intent.originalPath ||
            intent.returnUrl ||
            "/",
          location.origin,
        );
        if (
          destination.origin !== original.origin ||
          (destination.pathname !== original.pathname &&
            (!pathLocale(destination.pathname) ||
              appBasePath(destination.pathname) !== original.pathname))
        )
          throw new Error("登录返回地址无效。");
        history.replaceState(history.state, "", destination);
        if (destination.pathname !== original.pathname)
          window.dispatchEvent(new Event("wt-language-url-change"));
        await ensureStatsDevice(AbortSignal.timeout(12000));
        const result = await statsRequest<StatsLogin>(
          "auth/exchange",
          {
            code,
            verifier: intent.verifier,
          },
          AbortSignal.timeout(12000),
        );
        await acceptLogin(result.token, result.user);
        return true;
      }
      if (silentMiss) applyIdentity(null);
      const current = await refreshIdentity();
      // One automatic, non-interactive redirect migrates legacy first-party login cookies.
      if (
        !current &&
        !code &&
        !silentMiss &&
        statsAccountHint() &&
        !sessionStorage.getItem("wt-auth-silent-attempt-v1")
      ) {
        sessionStorage.setItem("wt-auth-silent-attempt-v1", String(Date.now()));
        await redirectLogin(true);
        return false;
      }
      if (!identityOnlyRef.current) await refreshSession();
      return true;
    }
    if (!restoring.current) {
      restoring.current = true;
      void restore()
        .then((ready) => {
          if (ready) setInitializing(false);
        })
        .catch((failure: unknown) => {
          setError(
            failure instanceof DOMException && failure.name === "TimeoutError"
              ? t("账号服务响应较慢，请重试。")
              : failure instanceof Error
                ? failure.message
                : t("无法恢复登录，请重试。"),
          );
          setInitializing(false);
        });
    }
    const syncAccount = () => {
      const request = identityOnlyRef.current ? refreshIdentity() : refreshSession();
      void request.catch(() => {});
    };
    const storage = (event: StorageEvent) => {
      if (
        event.key !== "wt-account-change-v1" &&
        event.key !== "wt-stats-session-v1" &&
        event.key !== "wt-stats-device-v1" &&
        event.key !== null
      )
        return;
      setStatsToken("");
      if (event.newValue?.startsWith("login:")) setError("");
      resetIdentity();
      syncAccount();
    };
    const listener = async (event: MessageEvent) => {
      const intent = pending.current;
      if (
        !intent ||
        event.origin !== "https://api.mrtreasure.cc" ||
        event.source !== intent.popup ||
        event.data?.type !== "wt-login-code" ||
        event.data.state !== intent.state ||
        typeof event.data.code !== "string"
      )
        return;
      pending.current = null;
      try {
        if (!(await intent.device)) await ensureStatsDevice(AbortSignal.timeout(12000));
        const result = await statsRequest<StatsLogin>(
          "auth/exchange",
          {
            code: event.data.code,
            verifier: intent.verifier,
          },
          AbortSignal.timeout(12000),
        );
        await acceptLogin(result.token, result.user);
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "登录未完成，请重试。");
      } finally {
        setBusy(false);
      }
    };
    const renew = setInterval(
      () => {
        const identity = acceptedUser.current;
        if (hasStatsToken())
          void statsRequest<{ token: string }>("auth/refresh", {})
            .then((result) => {
              if (acceptedUser.current === identity && hasStatsToken()) setStatsToken(result.token);
            })
            .catch(() => {});
      },
      10 * 60 * 1000,
    );
    const timer = setInterval(() => {
      if (pending.current?.popup.closed) {
        pending.current = null;
        setBusy(false);
      }
    }, 1000);
    const expired = () => {
      resetIdentity();
      syncAccount();
    };
    const visible = () => {
      if (document.visibilityState === "visible" && !pending.current) syncAccount();
    };
    window.addEventListener("wt-account-expired", expired);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("message", listener);
    window.addEventListener("storage", storage);
    return () => {
      clearInterval(timer);
      clearInterval(renew);
      window.removeEventListener("wt-account-expired", expired);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("message", listener);
      window.removeEventListener("storage", storage);
    };
  }, [acceptLogin, applyIdentity, refreshIdentity, refreshSession, resetIdentity]);
  async function redirectLogin(silent = false) {
    const challenge = await loginChallenge();
    const returnUrl = new URL(appBasePath(window.location.pathname), window.location.origin);
    returnUrl.searchParams.set("lang", getLocale());
    if (isRegisteredMapPreview()) returnUrl.searchParams.set("mapLayers", "1");
    const intent = {
      verifier: challenge.verifier,
      state: challenge.state,
      returnUrl: returnUrl.href,
      destinationPath: window.location.pathname + window.location.search + window.location.hash,
      expires: Date.now() + 10 * 60 * 1000,
    };
    sessionStorage.setItem("wt-auth-intent-v1", JSON.stringify(intent));
    const start = await statsRequest<{ authorizeUrl: string }>(
      "auth/start",
      {
        challenge: challenge.challenge,
        state: challenge.state,
        returnUrl: returnUrl.href,
      },
      AbortSignal.timeout(12000),
    );
    const destination = new URL(localizedAuthorizeUrl(start.authorizeUrl));
    if (silent) destination.pathname = destination.pathname.replace(/\/authorize$/, "/silent");
    window.location.assign(destination.href);
  }
  async function login() {
    if (busy) return;
    const popup = window.open("about:blank", "wt-account-login", "width=500,height=680");
    if (!popup) {
      setBusy(true);
      try {
        await redirectLogin();
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : "无法打开登录，请重试。");
        setBusy(false);
      }
      return;
    }
    setBusy(true);
    setError("");
    try {
      const challenge = await loginChallenge();
      const device = ensureStatsDevice(AbortSignal.timeout(12000)).then(
        () => true,
        () => false,
      );
      pending.current = { verifier: challenge.verifier, state: challenge.state, popup, device };
      const start = await statsRequest<{ authorizeUrl: string }>(
        "auth/start",
        {
          challenge: challenge.challenge,
          state: challenge.state,
        },
        AbortSignal.timeout(12000),
      );
      if (popup.closed) {
        pending.current = null;
        setBusy(false);
        return;
      }
      popup.location.replace(localizedAuthorizeUrl(start.authorizeUrl));
    } catch (failure) {
      pending.current = null;
      popup.close();
      setBusy(false);
      setError(failure instanceof Error ? failure.message : "无法打开登录，请重试。");
    }
  }
  async function logout() {
    await statsRequest("auth/logout", {});
    resetIdentity();
    forgetStatsAccount();
    if (!identityOnlyRef.current) await refreshSession();
    setError("");
  }
  return (
    <AccountContext.Provider
      value={{
        session,
        user,
        busy,
        initializing,
        error,
        identityVersion,
        clearError: () => setError(""),
        updateUser: (next) => {
          if (!next?.id || next.id !== acceptedUser.current?.id) return;
          applyIdentity(next);
          setSession((current) =>
            current?.user?.id === next.id ? { ...current, user: next } : current,
          );
        },
        refreshSession,
        login,
        logout,
        acceptLogin,
      }}
    >
      {localize(children)}
    </AccountContext.Provider>
  );
}
export function useWorkbenchAccount() {
  const account = useContext(AccountContext);
  if (!account) throw new Error("WorkbenchAccountProvider is required");
  return account;
}

function localizedAuthorizeUrl(value: string) {
  const url = new URL(value);
  url.searchParams.set("lang", getLocale());
  return url.href;
}
