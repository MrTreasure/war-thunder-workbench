import { GaijinAccountPanel } from "../GaijinLogin";
import { useGaijin } from "../GaijinContext";
import { Chevron } from "./Chevron";
import { useAccountWorkspace } from "../workspace-context";
import { UnlinkGameAccountForm } from "../GameAccountBinding";
import { Link } from "@tanstack/react-router";
import { GameTabs } from "./GameTabs";
import { HeyboxAccountPanel } from "./HeyboxAccountDialog";
import { statsRequest, notifyStatsAccountLogin, type StatsUser } from "../player-stats-api";
import { useWorkbenchAccount } from "../WorkbenchAccount";
import { Modal } from "../Modal";
import { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { AccountAvatar } from "../AccountAvatar";
import type { AvatarOption } from "./AccountAvatarPicker";
const AccountAvatarPicker = lazy(() => import("./AccountAvatarPicker"));

export function StatsAccountMenu({
  name,
  onLogout,
}: {
  name: string;
  onLogout: () => Promise<void>;
}) {
  const workspace = useAccountWorkspace();
  const gaijin = useGaijin();
  const [accountTab, setAccountTab] = useState<"heybox" | "game" | "gaijin" | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  const { session, user, updateUser, identityVersion } = useWorkbenchAccount();
  const [avatarEditor, setAvatarEditor] = useState(false),
    [linkedAvatars, setLinkedAvatars] = useState<AvatarOption[]>([]),
    [avatarError, setAvatarError] = useState("");
  useEffect(() => {
    if (!avatarEditor) return;
    let live = true;
    void statsRequest<{ linked: AvatarOption[] }>("auth/avatars")
      .then((value) => {
        if (live) setLinkedAvatars(value.linked);
      })
      .catch((error) => {
        if (live) setAvatarError(error instanceof Error ? error.message : "关联头像暂不可用");
      });
    return () => {
      live = false;
    };
  }, [avatarEditor]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);
  const closeEditor = () => {
    setEditing(false);
    setAvatarEditor(false);
    setError("");
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const closeAccount = () => {
    setAccountTab(null);
    setUnlinking(false);
    requestAnimationFrame(() => trigger.current?.focus());
  };
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <button
        ref={trigger}
        className="wt-header-login wt-account-trigger"
        popoverTarget={id}
        aria-expanded={open}
        aria-controls={id}
        title={name}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (panel.current) {
            panel.current.style.top = `${rect.bottom + 4}px`;
            panel.current.style.right = `${Math.max(8, innerWidth - rect.right)}px`;
          }
        }}
      >
        <AccountAvatar user={user} />
        <span className="wt-account-name">{name}</span>
        <Chevron className="wt-account-chevron" />
      </button>
      <div
        id={id}
        ref={panel}
        popover="auto"
        className="wt-account-popover"
        onToggle={(event) => setOpen(event.newState === "open")}
      >
        <p className="wt-account-identity">
          <span>{name}</span>
          {(session?.role === "superadmin" || user?.isSuperAdmin) && (
            <span className="wt-account-role">超级管理员</span>
          )}
        </p>
        <button
          type="button"
          onClick={() => {
            panel.current?.hidePopover();
            setDraft(name);
            setError("");
            setEditing(true);
          }}
        >
          头像与资料
        </button>

        <button
          type="button"
          onClick={() => {
            panel.current?.hidePopover();
            setAccountTab("game");
          }}
        >
          账号关联
        </button>
        {gaijin.allowed && (
          <Link to="/stats/battles" onClick={() => panel.current?.hidePopover()}>
            最近对战
          </Link>
        )}
        <button
          type="button"
          onClick={() => {
            panel.current?.hidePopover();
            workspace?.open();
          }}
        >
          云端与本机数据
        </button>

        <button
          disabled={busy || saving}
          onClick={async () => {
            setBusy(true);
            setError("");
            try {
              await onLogout();
              panel.current?.hidePopover();
            } catch {
              setError("退出未完成，请重试。");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "正在退出…" : "退出登录"}
        </button>
        {error && !editing && <small role="alert">{error}</small>}
      </div>
      {accountTab && (
        <Modal title="账号关联" close={closeAccount} className="wt-account-dialog">
          <GameTabs
            id={`${id}-account`}
            label="账号关联"
            value={accountTab}
            panelId={`${id}-account-panel`}
            items={[
              { value: "game", label: "游戏账号" },
              ...(gaijin.allowed ? [{ value: "gaijin" as const, label: "Gaijin" }] : []),
              { value: "heybox", label: "小黑盒" },
            ]}
            onValueChange={(tab) => {
              setUnlinking(false);
              setAccountTab(tab);
            }}
          />
          <div
            id={`${id}-account-panel`}
            role="tabpanel"
            aria-labelledby={`${id}-account-${accountTab}-tab`}
          >
            {accountTab === "gaijin" ? (
              <GaijinAccountPanel key={`${user?.id}:${identityVersion}`} close={closeAccount} />
            ) : accountTab === "heybox" ? (
              <HeyboxAccountPanel purpose="bind" close={closeAccount} />
            ) : unlinking ? (
              <UnlinkGameAccountForm close={() => setUnlinking(false)} />
            ) : (
              <div className="wt-account-form">
                {workspace?.binding ? (
                  <>
                    <p>
                      {workspace.binding.nickname} · UID {workspace.binding.uid}
                    </p>
                    <button type="button" onClick={() => setUnlinking(true)}>
                      解除游戏账号关联
                    </button>
                  </>
                ) : (
                  <>
                    <p>尚未绑定游戏账号。查询自己的战绩后，可在玩家档案验证并绑定。</p>
                    <Link className="wt-red-tickets-cta" to="/stats" onClick={closeAccount}>
                      前往战绩查询
                    </Link>
                  </>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}
      {editing && (
        <Modal
          title="头像与资料"
          close={closeEditor}
          className={avatarEditor ? "wt-avatar-dialog" : "wt-username-dialog"}
        >
          <GameTabs
            id={`${id}-profile`}
            label="头像与资料"
            value={avatarEditor ? "avatar" : "name"}
            panelId={`${id}-profile-panel`}
            items={[
              { value: "name", label: "用户名" },
              { value: "avatar", label: "头像", disabled: saving },
            ]}
            onValueChange={(tab) => {
              setAvatarError("");
              setAvatarEditor(tab === "avatar");
            }}
          />
          <div
            id={`${id}-profile-panel`}
            role="tabpanel"
            aria-labelledby={`${id}-profile-${avatarEditor ? "avatar" : "name"}-tab`}
          >
            {avatarEditor ? (
              <>
                {avatarError && <p role="alert">{avatarError}</p>}
                <Suspense fallback={<p>正在准备头像…</p>}>
                  <AccountAvatarPicker
                    currentId={user?.avatarId}
                    linked={linkedAvatars}
                    authenticated={!!user?.id}
                    onSelect={async (avatarId) => {
                      const result = await statsRequest<{ user: StatsUser }>("auth/avatar", {
                        avatarId,
                      });
                      updateUser(result.user);
                      notifyStatsAccountLogin();
                      closeEditor();
                    }}
                  />
                </Suspense>
              </>
            ) : (
              <form
                className="wt-username-form"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (saving) return;
                  setSaving(true);
                  setError("");
                  try {
                    const result = await statsRequest<{ user: StatsUser }>("auth/profile", {
                      displayName: draft.trim(),
                    });
                    updateUser(result.user);
                    notifyStatsAccountLogin();
                    closeEditor();
                  } catch (reason) {
                    setError(reason instanceof Error ? reason.message : "保存失败，请重试。");
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <label htmlFor={`${id}-username`}>用户名</label>
                <input
                  ref={input}
                  id={`${id}-username`}
                  aria-describedby={`${id}-username-help ${id}-username-error`}
                  autoComplete="username"
                  minLength={2}
                  maxLength={32}
                  required
                  value={draft}
                  disabled={saving}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <small id={`${id}-username-help`}>
                  2–32 个字符，支持 #、@、☆ 等可见符号；保存时检查重名和内容安全。
                </small>
                <p id={`${id}-username-error`} className="wt-username-error" role="alert">
                  {error}
                </p>
                <div>
                  <button className="wt-username-save" type="submit" disabled={saving}>
                    {saving ? "正在保存…" : "保存"}
                  </button>
                  <button type="button" disabled={saving} onClick={closeEditor}>
                    取消
                  </button>
                </div>
              </form>
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
