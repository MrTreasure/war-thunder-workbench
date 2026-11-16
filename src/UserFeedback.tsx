import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useEffect, useRef, useState } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Modal } from "./Modal";
import { useWorkbenchAccount } from "./WorkbenchAccount";
import { statsRequest } from "./player-stats-api";

export function UserFeedback({
  open,
  setOpen,
}: {
  open: boolean;
  setOpen: (value: boolean) => void;
}) {
  useLocale();
  const account = useWorkbenchAccount();
  const path = useRouterState({ select: (state) => state.location.pathname });
  return (
    <>
      <button type="button" className="wt-feedback-trigger" onClick={() => setOpen(true)}>
        {t("我要反馈")}
      </button>
      {open && (
        <Modal title={t("我要反馈")} close={() => setOpen(false)} className="wt-feedback-dialog">
          {account.session?.user ? (
            <FeedbackForm
              key={`${account.session.user.id}:${account.identityVersion}`}
              path={path}
            />
          ) : (
            <div className="wt-feedback-form">
              <p>{t("登录账号后提交反馈。")}</p>
              <button disabled={account.busy} onClick={() => void account.login()}>
                {t("登录账号")}
              </button>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}
function FeedbackForm({ path }: { path: string }) {
  useLocale();
  const [category, setCategory] = useState(path.startsWith("/weakpoints") ? "weakpoint" : "bug");
  const [content, setContent] = useState("");
  const [links, setLinks] = useState("");
  const [busy, setBusy] = useState(false);
  const [images, setImages] = useState<
    {
      name: string;
      contentType: string;
      base64: string;
    }[]
  >([]);
  const [reading, setReading] = useState(false);
  const attachmentTurn = useRef(0);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const flight = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      flight.current?.abort();
      attachmentTurn.current++;
    },
    [],
  );
  function edit(action: () => void) {
    action();
    requestId.current = crypto.randomUUID();
    setError("");
  }
  async function addImages(files: File[]) {
    if (busy || reading || !files.length) return;
    if (images.length + files.length > 3) {
      setError(t("最多上传 3 张图片。"));
      return;
    }
    const turn = ++attachmentTurn.current;
    setReading(true);
    setError("");
    try {
      for (const file of files) {
        if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
          throw Error(t("请选择 PNG、JPG 或 WebP 图片。"));
        if (file.size === 0 || file.size > 2000000) throw Error(t("每张图片大小不能超过 2 MB。"));
      }
      const additions = await Promise.all(
        files.map(
          (file) =>
            new Promise<{
              name: string;
              contentType: string;
              base64: string;
            }>((resolve, reject) => {
              const reader = new FileReader();
              reader.onerror = () => reject(Error(t("图片读取失败，请重新选择。")));
              reader.onload = () => {
                const text = reader.result;
                if (typeof text !== "string" || !text.includes(";base64,")) {
                  reject(Error(t("图片读取失败。")));
                  return;
                }
                resolve({
                  name: file.name.slice(0, 120),
                  contentType: file.type,
                  base64: text.split(",")[1],
                });
              };
              reader.readAsDataURL(file);
            }),
        ),
      );
      if (turn === attachmentTurn.current)
        edit(() => setImages((previous) => [...previous, ...additions]));
    } catch (e) {
      if (turn === attachmentTurn.current)
        setError(e instanceof Error ? e.message : t("图片读取失败。"));
    } finally {
      if (turn === attachmentTurn.current) setReading(false);
    }
  }
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy || reading) return;
    const references = links
      .split(/\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    if (references.length > 5) {
      setError(t("最多添加 5 个参考链接。"));
      return;
    }
    try {
      for (const link of references) {
        const u = new URL(link);
        if (u.protocol !== "https:" || u.username || u.password || link.length > 2000)
          throw Error();
      }
    } catch {
      setError(t("请填写有效的 HTTPS 网页链接，每行一个。"));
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
          images,
        },
        controller.signal,
      );
      if (!controller.signal.aborted) setSent(true);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e instanceof Error ? e.message : t("提交暂未完成，请重试。"));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  if (sent)
    return (
      <div className="wt-feedback-form">
        <output>{t("反馈已提交，感谢补充。")}</output>
      </div>
    );
  return (
    <form className="wt-feedback-form" onSubmit={(event) => void submit(event)}>
      <label>
        {t("反馈类型")}
        <select
          value={category}
          disabled={busy}
          onChange={(e) => edit(() => setCategory(e.target.value))}
        >
          <option value="weakpoint">{t("坦克弱点补充")}</option>
          <option value="bug">{t("问题反馈")}</option>
          <option value="suggestion">{t("功能建议")}</option>
          <option value="other">{t("其他")}</option>
        </select>
      </label>
      <label>
        {t("反馈内容")}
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
        {t("参考链接（选填，每行一个）")}
        <textarea
          rows={3}
          maxLength={10000}
          value={links}
          disabled={busy}
          placeholder={t("视频、帖子或其他相关页面")}
          onChange={(e) => edit(() => setLinks(e.target.value))}
        />
      </label>
      <label>
        {t("添加图片（选填）")}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={busy || reading || images.length >= 3}
          onChange={(event) => {
            const files = Array.from(event.target.files || []);
            event.target.value = "";
            void addImages(files);
          }}
        />
      </label>
      <small>{t("最多 3 张，每张不超过 2 MB，支持 PNG、JPG 和 WebP。")}</small>
      {reading && <output>{t("正在读取图片…")}</output>}
      {!!images.length && (
        <div className="wt-feedback-images">
          {images.map((image, index) => (
            <figure key={index}>
              <img
                src={`data:${image.contentType};base64,${image.base64}`}
                alt={t("反馈附件 {0}", [index + 1])}
                width={120}
                height={90}
              />
              <figcaption>
                <span>{image.name}</span>
                <button
                  type="button"
                  disabled={busy || reading}
                  onClick={() =>
                    edit(() => setImages((previous) => previous.filter((_, i) => i !== index)))
                  }
                >
                  {t("移除")}
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy || reading || content.trim().length < 5}>
        {busy ? t("正在提交…") : t("提交反馈")}
      </button>
    </form>
  );
}
