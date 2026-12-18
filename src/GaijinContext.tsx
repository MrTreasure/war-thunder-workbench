import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { gaijinRequest } from "./gaijin-request";
import { readGaijinProfile, saveGaijinProfile } from "./gaijin-profile-cache";
import type { GaijinProfile, GaijinStatus } from "./gaijin-model";
import { canUseFeature } from "./feature-access";
import { useGaijinFeatures } from "./GaijinFeatureSwitches";

const GaijinContext = createContext<{
  allowed: boolean;
  status: GaijinStatus | null;
  profile: GaijinProfile | null;
  progressById: ReadonlyMap<string, number | null>;
  error: string;
  refresh: () => Promise<void>;
  acceptStatus: (status: GaijinStatus) => void;
  ensureProfile: (force?: boolean) => Promise<void>;
}>({
  allowed: false,
  status: null,
  profile: null,
  progressById: new Map(),
  error: "",
  refresh: async () => {},
  acceptStatus: () => {},
  ensureProfile: async () => {},
});
export const useGaijin = () => useContext(GaijinContext);
export function GaijinProvider({ children }: { children: ReactNode }) {
  const { user, identityVersion, initializing } = useWorkbenchAccount();
  const ownerId = user?.id || "";
  const flags = useGaijinFeatures();
  const allowed = canUseFeature(
    { status: !initializing && user ? "authenticated" : "guest", user },
    flags["gaijin-personal"],
  );
  const scope = allowed ? `${ownerId}:${identityVersion}` : "";
  const profileFlight = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const refreshFlight = useRef<{ scope: string; promise: Promise<void> } | null>(null);
  const lifecycle = useRef<{ scope: string; controller: AbortController } | null>(null);
  useEffect(() => {
    const current = { scope, controller: new AbortController() };
    lifecycle.current = current;
    return () => {
      current.controller.abort();
      profileFlight.current = null;
      refreshFlight.current = null;
    };
  }, [scope]);
  const [saved, setSaved] = useState<{
    scope: string;
    status: GaijinStatus;
    profile: GaijinProfile | null;
  } | null>(null);
  const [failure, setFailure] = useState<{ scope: string; message: string } | null>(null);
  const revision = useRef(0);
  const acceptStatus = useCallback(
    (status: GaijinStatus) => {
      revision.current++;
      profileFlight.current = null;
      refreshFlight.current = null;
      saveGaijinProfile(ownerId, null);
      setSaved({ scope, status, profile: null });
      setFailure(null);
    },
    [ownerId, scope],
  );
  const loadProfile = useCallback(
    (uid: string, force = false) => {
      const active = lifecycle.current;
      if (!active || active.scope !== scope || active.controller.signal.aborted)
        return Promise.resolve();
      const isActive = () => lifecycle.current === active && !active.controller.signal.aborted;
      const key = `${scope}:${uid}:${force}`;
      if (profileFlight.current?.key === key) return profileFlight.current.promise;
      const version = revision.current;
      const promise = gaijinRequest<GaijinProfile>(
        `account/gaijin/profile${force ? "?refresh=1" : ""}`,
        undefined,
        active.controller.signal,
      )
        .then((profile) => {
          if (!isActive() || revision.current !== version) return;
          if (profile.uid !== uid) throw Error("Gaijin 账号资料已变化，请重新读取");
          saveGaijinProfile(ownerId, profile);
          setSaved((previous) =>
            previous?.scope === scope &&
            previous.status.status === "connected" &&
            previous.status.uid === uid
              ? { ...previous, profile }
              : previous,
          );
          setFailure(null);
        })
        .catch((error: unknown) => {
          if (isActive() && revision.current === version)
            setFailure({
              scope,
              message: error instanceof Error ? error.message : "Gaijin 资料读取失败",
            });
          throw error;
        })
        .finally(() => {
          if (profileFlight.current?.promise === promise) profileFlight.current = null;
        });
      profileFlight.current = { key, promise };
      return promise;
    },
    [scope, ownerId],
  );
  const refresh = useCallback(() => {
    const active = lifecycle.current;
    if (!scope || active?.scope !== scope || active.controller.signal.aborted)
      return Promise.resolve();
    const isActive = () => lifecycle.current === active && !active.controller.signal.aborted;
    if (refreshFlight.current?.scope === scope) return refreshFlight.current.promise;
    setFailure(null);
    const version = revision.current;
    const read = async () => {
      const status = await gaijinRequest<GaijinStatus>(
        "account/gaijin/status",
        undefined,
        active.controller.signal,
      );
      if (!isActive() || revision.current !== version) return;
      setSaved((previous) => ({
        scope,
        status,
        profile:
          previous?.scope === scope &&
          status.status === "connected" &&
          previous.status.uid === status.uid
            ? previous.profile
            : null,
      }));
      const local =
        status.status === "connected" && status.uid ? readGaijinProfile(ownerId, status.uid) : null;
      if (!isActive() || revision.current !== version) return;
      const recoveredLocal = local && local.uid === status.uid ? local : null;
      if (recoveredLocal) setSaved({ scope, status, profile: recoveredLocal });
      if (status.status !== "connected") saveGaijinProfile(ownerId, null);
      const since = recoveredLocal?.hangar
        ? "&since=" + encodeURIComponent(recoveredLocal.fetchedAt)
        : "";
      const cached =
        status.status === "connected" && status.uid
          ? await gaijinRequest<{
              uid: string;
              profile?: GaijinProfile | null;
              unchanged?: boolean;
              cacheExpiresAt?: string;
            }>("account/gaijin/profile?cached=1" + since, undefined, active.controller.signal)
              .then((result) => ({
                uid: result.uid,
                profile:
                  result.unchanged && recoveredLocal
                    ? { ...recoveredLocal, cacheExpiresAt: result.cacheExpiresAt }
                    : result.profile,
              }))
              .catch((error: unknown) => {
                if (recoveredLocal) return { uid: status.uid!, profile: recoveredLocal };
                throw error;
              })
          : null;
      if (!isActive() || revision.current !== version) return;
      if (
        cached &&
        (cached.uid !== status.uid || (cached.profile && cached.profile.uid !== status.uid))
      )
        throw Error("Gaijin 账号资料已变化，请重新读取");
      if (cached?.profile) saveGaijinProfile(ownerId, cached.profile);
      setSaved((previous) => {
        const prior =
          previous?.scope === scope &&
          status.status === "connected" &&
          previous.status.uid === status.uid
            ? previous.profile
            : null;
        const recovered = cached?.profile;
        return {
          scope,
          status,
          profile:
            prior && (!recovered || Date.parse(prior.fetchedAt) > Date.parse(recovered.fetchedAt))
              ? prior
              : (recovered ?? null),
        };
      });
      setFailure(null);
      if (
        status.status === "connected" &&
        status.uid &&
        !(Date.parse(cached?.profile?.cacheExpiresAt || "") > Date.now())
      )
        await loadProfile(status.uid);
      setFailure(null);
    };
    const promise = read()
      .catch((error: unknown) => {
        if (isActive() && revision.current === version)
          setFailure({
            scope,
            message: error instanceof Error ? error.message : "Gaijin 资料读取失败",
          });
        throw error;
      })
      .finally(() => {
        if (refreshFlight.current?.promise === promise) refreshFlight.current = null;
      });
    refreshFlight.current = { scope, promise };
    return promise;
  }, [scope, ownerId, loadProfile]);
  useEffect(() => {
    const read = () => {
      if (document.hidden) return;
      void refresh().catch(() => {});
    };
    read();
    window.addEventListener("focus", read);
    document.addEventListener("visibilitychange", read);
    return () => {
      window.removeEventListener("focus", read);
      document.removeEventListener("visibilitychange", read);
    };
  }, [refresh, scope]);
  const visible = saved?.scope === scope && !!scope ? saved : null;
  const ensureProfile = useCallback(
    async (force = false) => {
      if (saved?.scope !== scope || saved.status.status !== "connected" || !saved.status.uid)
        return;
      if (!force && Date.parse(saved.profile?.cacheExpiresAt || "") > Date.now()) return;
      await loadProfile(saved.status.uid, force);
    },
    [saved, scope, loadProfile],
  );
  const value = useMemo(
    () => ({
      allowed,
      status: visible?.status ?? null,
      profile: visible?.profile ?? null,
      progressById: new Map(visible?.profile?.units.map((row) => [row.id, row.progress]) || []),
      error: failure?.scope === scope ? failure.message : "",
      refresh,
      acceptStatus,
      ensureProfile,
    }),
    [allowed, visible, failure, scope, refresh, acceptStatus, ensureProfile],
  );
  return <GaijinContext value={value}>{children}</GaijinContext>;
}
