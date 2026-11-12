import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Modal } from "./Modal";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsRequest } from "./player-stats-api";

export function UserFeedback() {
  const account = useWorkbenchAccount();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="wt-feedback-trigger" onClick={() => setOpen(true)}>
        我要反馈
      </button>
      {open && (
        <Modal title="我要反馈" close={() => setOpen(false)} className="wt-feedback-dialog">
          {account.session?.user ? (
            <FeedbackForm
              key={`${account.session.user.id}:${account.identityVersion}`}
              path={path}
            />
          ) : (
            <div className="wt-feedback-form">
              <p>登录账号后提交反馈。</p>
              <button disabled={account.busy} onClick={() => void account.login()}>
                登录账号
              </button>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
function FeedbackForm({ path }: { path: string }) {
  const [category, setCategory] = useState(path.startsWith("/weakpoints") ? "weakpoint" : "bug");
  const [content, setContent] = useState("");
  const [links, setLinks] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const flight = useRef<AbortController | null>(null);
  useEffect(() => () => flight.current?.abort(), []);
  function edit(action: () => void) {
    action();
    requestId.current = crypto.randomUUID();
    setError("");
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    const references = links
      .split(/\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (references.length > 5) {
      setError("最多添加 5 个参考链接。");
      return;
    }
    try {
      for (const link of references) {
        const u = new URL(link);
        if (u.protocol !== "https:" || u.username || u.password || link.length > 2000)
          throw Error();
      }
    } catch {
      setError("请填写有效的 HTTPS 网页链接，每行一个。");
      return;
    }
    const controller = new AbortController();
    flight.current = controller;
    setBusy(true);
    setError("");
    try {
      await statsRequest(
        import.meta.env.VITE_WT_CATALOG_SOURCE === "preview"
          ? "feedback-preview/feedback"
          : "feedback",
        {
          requestId: requestId.current,
          category,
          content: content.trim(),
          links: references,
          pagePath: path,
        },
        controller.signal,
      );
      if (!controller.signal.aborted) setSent(true);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : "提交暂未完成，请重试。");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (sent)
    return (
      <div className="wt-feedback-form">
        <output>反馈已提交，感谢补充。</output>
        <p>反馈内容仅站主可查看。</p>
      </div>
    );
  return (
    <form className="wt-feedback-form" onSubmit={(event) => void submit(event)}>
      <label>
        反馈类型
        <select
          value={category}
          disabled={busy}
          onChange={(e) => edit(() => setCategory(e.target.value))}
        >
          <option value="weakpoint">坦克弱点补充</option>
          <option value="bug">问题反馈</option>
          <option value="suggestion">功能建议</option>
          <option value="other">其他</option>
        </select>
      </label>
      <label>
        反馈内容
        <textarea
          required
          minLength={5}
          maxLength={4000}
          rows={5}
          value={content}
          disabled={busy}
          onChange={(e) => edit(() => setContent(e.target.value))}
        />
      </label>
      <label>
        参考链接（选填，每行一个）
        <textarea
          rows={3}
          maxLength={10000}
          value={links}
          disabled={busy}
          placeholder="视频、帖子或其他相关页面"
          onChange={(e) => edit(() => setLinks(e.target.value))}
        />
      </label>
      <small>内容仅站主可查看。</small>
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy || content.trim().length < 5}>
        {busy ? "正在提交…" : "提交反馈"}
      </button>
    </form>
  );
}
