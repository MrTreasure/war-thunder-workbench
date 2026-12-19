import {t} from "./i18n/core";
import { useEffect, useRef, useState } from "react";
import { gaijinRequest } from "./gaijin-request";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { useGaijin } from "./GaijinContext";
import type { GaijinStatus } from "./gaijin-model";
const gaijinLogo = "https://login.gaijin.net/assets/img/svg/logo-gaijin.svg";
import { gaijinLoginInput } from "./gaijin-login-input";
import "./gaijin.css";

export function GaijinLogo() {
  return <img className="wt-gaijin-logo" src={gaijinLogo} alt="Gaijin" width="48" height="32" />;
}
export function GaijinAccountPanel({ close }: { close: () => void }) {
  const { user, login } = useWorkbenchAccount();
  const {
    allowed,
    status,
    profile,
    error: readError,
    refresh,
    ensureProfile,
    acceptStatus,
  } = useGaijin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const flight = useRef(false);
  const controller = useRef(new AbortController());
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    return () => active.abort();
  }, []);
  async function submit(disconnect = false) {
    if (!allowed || flight.current) return;
    flight.current = true;
    setBusy(true);
    setError("");
    try {
      const path = disconnect ? "disconnect" : challenge ? "verify" : "login";
      const body = disconnect
        ? {}
        : gaijinLoginInput({
            email: emailInput.current?.value ?? email,
            password: passwordInput.current?.value ?? password,
            code: codeInput.current?.value ?? code,
            challenge,
          });
      const result = await gaijinRequest<GaijinStatus>(
        `account/gaijin/${path}`,
        body,
        AbortSignal.any([controller.current.signal, AbortSignal.timeout(30000)]),
      );
      setPassword("");
      setCode("");
      if (result.status === "verification_required") {
        setChallenge(result.challenge || "");
      } else {
        setChallenge("");
        acceptStatus(result);
        await refresh();
      }
    } catch (cause) {
      if (!controller.current.signal.aborted)
        setError(cause instanceof Error ? cause.message : "登录未完成");
    } finally {
      flight.current = false;
      if (!controller.current.signal.aborted) setBusy(false);
    }
  }
  if (!allowed) return <p>当前账号暂未开放 Gaijin 接入。</p>;
  return (
    <section aria-label="Gaijin 登录">
      <div className="wt-gaijin-page">
        <header className="wt-gaijin-heading">
          <GaijinLogo />
          <h2>Gaijin 登录</h2>
        </header>
        <section className="wt-gaijin-notice" aria-label="接口与授权说明">
          <h3>接口与用途</h3>
          <dl>
            <div>
              <dt>Gaijin 登录验证</dt>
              <dd>
                账号、密码及需要的二次验证码经工作台服务端提交给 Gaijin，获取当前账号的登录会话。
              </dd>
            </div>
            <div>
              <dt>
                <code>jzx_getPrivate</code>
              </dt>
              <dd>
                {t("读取游戏 UID、已拥有载具、护身符、载具及配件研发进度、当前研发目标，用于科技树和研发计划的拥有标记、待购买状态与剩余研发点展示。")}
              </dd>
            </div>
            <div>
              <dt>
                <code>jzx_getCombatLogs</code>
              </dt>
              <dd>
                读取对战日志中的出战载具、银狮与研发点收益、载具及配件研发投入、费用和加成卡，用于展示近3天对战、轮次累计及每小时研发估算。
              </dd>
            </div>
          </dl>
          <p>
            数据查询沿用 WT Assistant
            接口。登录后及已连接状态下进入工作台时读取研发资料，缓存有效期由服务端控制，同步车库时可强制刷新。进入最近对战或手动刷新时仅读取对局。
          </p>
          <p>会话凭据保存在服务端，可随时通过工作台解绑。</p>
          <p className="wt-gaijin-promise">
            我们承诺：本次登录凭据仅用于上述登录验证和只读查询，不做额外的接口调用或账号操作，不对密码或验证码校验失败自动重试，不在后台定时查询。
          </p>
          <p className="wt-gaijin-risk">
            这是工作台的第三方接入，并非 Gaijin
            官方授权页面。服务端保管会话存在凭据泄露风险，第三方登录也可能触发官方额外验证或访问限制，无法保证零风险。是否接受相关风险并继续登录，由你自行决定，请谨慎授权。
          </p>
        </section>
        {(error || readError) && <p role="alert">{error || readError}</p>}
        {!user?.id ? (
          <button
            onClick={() => {
              close();
              void login();
            }}
          >
            登录工作台
          </button>
        ) : status === null && !challenge ? (
          readError ? (
            <button type="button" onClick={() => void refresh().catch(() => {})}>
              重试
            </button>
          ) : (
            <output aria-label="加载中">
              <span className="wt-button-spinner" />
            </output>
          )
        ) : status?.status === "connected" && !challenge ? (
          <>
            <dl className="wt-kv">
              <div>
                <dt>游戏 UID</dt>
                <dd>{status.uid}</dd>
              </div>
              {profile && (
                <div>
                  <dt>已拥有</dt>
                  <dd>{profile.owned.length}</dd>
                </div>
              )}
            </dl>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (flight.current) return;
                flight.current = true;
                setBusy(true);
                void ensureProfile(true)
                  .catch(() => {})
                  .finally(() => {
                    flight.current = false;
                    if (!controller.current.signal.aborted) setBusy(false);
                  });
              }}
            >
              {busy ? "同步中…" : "同步车库与研发"}
            </button>
            <button disabled={busy} onClick={() => void submit(true)}>
              断开连接并删除凭据
            </button>
          </>
        ) : (
          <form
            className="wt-private-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            {challenge ? (
              <label>
                二次验证码
                <input
                  ref={codeInput}
                  name="gaijin-code"
                  value={code}
                  onChange={(event) => setCode(event.target.value)}
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  maxLength={12}
                  required
                  disabled={busy}
                />
              </label>
            ) : (
              <>
                <label>
                  账号或邮箱
                  <input
                    ref={emailInput}
                    name="gaijin-email"
                    type="text"
                    inputMode="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="username"
                    maxLength={254}
                    required
                    disabled={busy}
                  />
                </label>
                <label>
                  密码
                  <input
                    ref={passwordInput}
                    name="gaijin-password"
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    autoComplete="current-password"
                    maxLength={512}
                    required
                    disabled={busy}
                  />
                </label>
              </>
            )}
            <button
              disabled={busy}
              type="submit"
              onClick={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              {busy ? "处理中…" : challenge ? "验证并登录" : "登录"}
            </button>
            {challenge && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setChallenge("");
                  setCode("");
                }}
              >
                重新登录
              </button>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
