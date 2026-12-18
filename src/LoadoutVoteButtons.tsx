import { t, localize } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useRef, useState } from "react";
import { loadoutRequest } from "./loadout-api";
import { setLoadoutFavorite, type LoadoutShare } from "./loadout-shares";
import { useWorkbenchAccount } from "./WorkbenchAccount";

export function LoadoutVoteButtons({
  item,
  onChange,
}: {
  item: LoadoutShare;
  onChange: (value: Partial<LoadoutShare>) => void;
}) {
  useLocale();
  const account = useWorkbenchAccount();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const working = useRef(false);
  async function vote(value: number | "favorite") {
    if (working.current || item.mine) return;
    if (!account.session?.user) {
      await account.login();
      return;
    }
    working.current = true;
    setBusy(true);
    setError("");
    try {
      if (value === "favorite") {
        const response = await setLoadoutFavorite(item.id, !item.favorite);
        onChange({ favorite: response.favorite });
        return;
      }
      const result = await loadoutRequest<
        Pick<LoadoutShare, "id" | "up" | "down" | "vote" | "mine">
      >(`shares/${item.id}/vote`, { value: item.vote === value ? 0 : value });
      onChange(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "评价未保存，请重试。");
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="wt-mount-voting" aria-busy={busy}>
      <fieldset className="wt-mount-vote-actions" aria-label={t("评价挂载方案")}>
        <button
          className="quiet-button"
          disabled={busy || item.mine}
          aria-pressed={item.vote === 1}
          title={localize(item.mine ? "不能评价自己发布的方案" : "再次点击取消推荐")}
          onClick={() => void vote(1)}
        >
          {t("↑ 推荐")}
          {localize(item.up ?? 0)}
        </button>
        <button
          className="quiet-button"
          disabled={busy || item.mine}
          aria-pressed={item.vote === -1}
          title={localize(item.mine ? "不能评价自己发布的方案" : "再次点击取消不推荐")}
          onClick={() => void vote(-1)}
        >
          {t("↓ 不推荐")}
          {localize(item.down ?? 0)}
        </button>
        {!item.mine && (
          <button
            className="quiet-button"
            aria-pressed={!!item.favorite}
            disabled={busy}
            onClick={() => void vote("favorite")}
          >
            {item.favorite ? t("★ 已收藏") : t("☆ 收藏")}
          </button>
        )}
        {busy && <output>{t("正在保存…")}</output>}
      </fieldset>
      {localize(error && <small role="alert">{localize(error)}</small>)}
    </div>
  );
}
