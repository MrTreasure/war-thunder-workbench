import {getLocale} from "./i18n/core";
import { t } from "./i18n/core";
import { useLocale } from "./i18n/react";
import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCollection, type CollectionItem } from "./collection-catalog";
import { GameTabs } from "./components/GameTabs";
import { GameSelect } from "./components/GameSelect";
import { GameButton } from "./components/GameButton";
import { Modal } from "./Modal";
import "./collection-encyclopedia.css";

import { labels, keyOf, searchCollection } from "./collection-search";
type Kind = CollectionItem["kind"];
const kinds = Object.keys(labels).filter((k) => k !== "all") as Kind[];
const pageSize = 36;
const collectionName=(item:CollectionItem)=>getLocale()==="ru"?(item.nameRu||item.nameEn||item.name):getLocale()==="zh-CN"?item.name:(item.nameEn||item.name);
// Keep the same repository, commit and artwork when a raw GitHub request fails.
function retryArtwork(img: HTMLImageElement) {
  const match =
    /^https:\/\/raw\.githubusercontent\.com\/(gszabi99\/War-Thunder-(?:Decals|Datamine))\/([a-f0-9]{40})\/(.+)$/.exec(
      img.src,
    );
  if (!match) return false;
  img.src = `https://cdn.jsdelivr.net/gh/${match[1]}@${match[2]}/${match[3]}`;
  return true;
}
function Art({
  item,
  nickname = "飞行员",
  light = false,
}: {
  item: CollectionItem;
  nickname?: string;
  light?: boolean;
}) {
 useLocale();
  const [failed, setFailed] = useState<string>();
  const unavailable = !item.image || item.image === failed;
  return (
    <span className="wt-collection-art" data-kind={item.kind} data-light={light}>
      {item.kind === "title" ? (
        <span className="wt-collection-nameplate">
          <span>{nickname.trim() || "飞行员"}</span>
          <strong>{collectionName(item)}</strong>
        </span>
      ) : unavailable ? (
        <span className="wt-collection-placeholder">
          {item.image ? t("图片加载失败") : t("暂无图片")}
        </span>
      ) : (
        <span className="wt-collection-layer">
          <img
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            alt=""
            src={item.image ?? undefined}
            onError={(e) => {
              if (!retryArtwork(e.currentTarget)) setFailed(item.image ?? undefined);
            }}
          />
        </span>
      )}
    </span>
  );
}
function Entry({ item, close }: { item: CollectionItem; close: () => void }) {
 useLocale();
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  async function copyLink() {
    const link = new URL(location.href);
    link.search = "";
    try {
      await navigator.clipboard.writeText(link.href);
      setCopied(true);
    } catch {
      setManual(link.href);
    }
  }
  const [nickname, rename] = useState("");
  const [light, toggle] = useState(false);
  const source = item.source?.startsWith("https://") ? item.source : null;
  return (
    <Modal
      headerActions={
        <GameButton tone="ghost" onClick={() => void copyLink()}>
          {copied ? t("已复制") : t("复制链接")}
        </GameButton>
      }
      title={collectionName(item)}
      subtitle={[labels[item.kind], item.category].filter(Boolean).join("  /  ")}
      close={close}
      className="wt-collection-dialog"
    >
      <div className="wt-collection-detail" data-kind={item.kind}>
        <div className="wt-collection-preview">
          <Art item={item} nickname={nickname} light={light} />
          {item.kind === "title" && (
            <input
              type="text"
              maxLength={32}
              placeholder="输入昵称预览称号"
              aria-label="试用昵称"
              value={nickname}
              onChange={(e) => rename(e.target.value)}
            />
          )}
          {item.kind === "decal" && item.image && (
            <GameButton aria-pressed={light} onClick={() => toggle(!light)}>
              {light ? t("切换深色底") : t("切换浅色底")}
            </GameButton>
          )}
          {item.image?.startsWith("https://") && (
            <a href={item.image} target="_blank" rel="noopener noreferrer">{t("查看原图 ↗")}</a>
          )}
        </div>
        <div className="wt-collection-copy">
          {manual && (
            <input
              aria-label="收藏链接"
              readOnly
              value={manual}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
          <dl>
            {[
              ["英文", item.nameEn],
              ["俄文", item.nameRu],
              ["ID", item.id],
            ].map(
              ([k, v]) =>
                v && (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ),
            )}
          </dl>
          {item.description && (
            <>
              <h3>{t("背景介绍")}</h3>
              <p>{item.description}</p>
            </>
          )}
          <h3>{t("获取方式")}</h3>
          {item.gold != null && (
            <p className="wt-collection-gold">金鹰标价　{item.gold.toLocaleString("zh-CN")} GE</p>
          )}
          {item.market != null && <p>市场物品编号　{item.market}</p>}
          {item.acquisition ? (
            <p>{item.acquisition}</p>
          ) : (
            item.market == null && item.gold == null && <p>{t("暂无获取记录")}</p>
          )}
          {item.acquisitionSource?.startsWith("https://") && (
            <a href={item.acquisitionSource} target="_blank" rel="noopener noreferrer">
              获取依据 ↗
              {item.acquisitionCheckedAt ? " · 核对 " + item.acquisitionCheckedAt.slice(0, 10) : ""}
            </a>
          )}
          {source ? (
            <a href={source} target="_blank" rel="noopener noreferrer">{t("查看资料来源 ↗")}</a>
          ) : (
            item.source && <small>{item.source}</small>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default function CollectionEncyclopedia() {
 useLocale();
  const { items, loading, error, retry } = useCollection();
  const [kind, setKind] = useState<Kind>("avatar");
  const [query, search] = useState("");
  const [category, setCategory] = useState("");
  const [method, setMethod] = useState("");
  const [pictures, setPictures] = useState(false);
  const [page, go] = useState(1);
  const { item: opened = "" } = useSearch({ from: "/_workbench/collection" });
  const navigate = useNavigate();
  function open(item: string) {
    void navigate({
      to: "/collection",
      search: item ? { item } : {},
      replace: true,
      resetScroll: false,
    });
  }
  const top = useRef<HTMLElement>(null);
  const catalog = useMemo(() => {
    const groups = new Map<Kind, CollectionItem[]>(kinds.map((k) => [k, []]));
    const entries = new Map<string, CollectionItem>();
    for (const item of items) {
      groups.get(item.kind)?.push(item);
      entries.set(keyOf(item), item);
    }
    return { groups, entries, avatars: groups.get("avatar")!.filter((a) => a.image) };
  }, [items]);
  const pool = catalog.groups.get(kind)!;
  const categories = useMemo(
    () =>
      [...new Set(pool.map((i) => i.category).filter((c): c is string => !!c))].sort((a, b) =>
        a.localeCompare(b, "zh-CN"),
      ),
    [pool],
  );
  const results = useMemo(
    () => searchCollection(pool, { query, category, method, pictures }),
    [pool, query, category, method, pictures],
  );
  const pages = Math.max(1, Math.ceil(results.length / pageSize));
  const current = Math.min(page, pages);
  const entry = catalog.entries.get(opened);
  const changePage = (n: number) => {
    go(n);
    top.current?.scrollIntoView({ block: "start" });
  };
  function clear() {
    search("");
    setCategory("");
    setMethod("");
    setPictures(false);
    go(1);
  }
  return (
    <main className="wt-collection" ref={top}>
      <header>
        <h1>{t("收藏百科")}</h1>
        <span>
          收录 <b>{items.length.toLocaleString("zh-CN")}</b> 件
        </span>
      </header>
      <GameTabs<Kind>
        id="wt-collection"
        panelId="wt-collection-results"
        label="收藏类别"
        value={kind}
        onValueChange={(k) => {
          setKind(k);
          setCategory("");
          go(1);
        }}
        items={kinds.map((k) => ({
          value: k,
          label: (
            <>
              {labels[k]} <small>{catalog.groups.get(k)!.length}</small>
            </>
          ),
        }))}
      />
      <div className="wt-collection-filters">
        <input
          type="search"
          aria-label={t("搜索收藏")}
          placeholder={t("搜索名称、ID、背景或获取方式")}
          value={query}
          onChange={(e) => {
            search(e.target.value);
            go(1);
          }}
        />
        <GameSelect
          aria-label={t("物品分类")}
          value={category}
          onValueChange={(v) => {
            setCategory(v);
            go(1);
          }}
        >
          <option value="">{t("全部分类")}</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </GameSelect>
        <GameSelect
          aria-label={t("获取方式")}
          value={method}
          onValueChange={(v) => {
            setMethod(v);
            go(1);
          }}
        >
          <option value="">全部获取方式</option>
          {[t("金鹰"), "市场", t("有获取说明"), t("方式未知")].map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </GameSelect>
        <label>
          <input
            type="checkbox"
            checked={pictures}
            onChange={(e) => {
              setPictures(e.target.checked);
              go(1);
            }}
          />{t("仅有图")}</label>
        <GameButton tone="ghost" onClick={clear}>{t("重置")}</GameButton>
      </div>
      <section
        role="tabpanel"
        aria-labelledby={"wt-collection-" + kind + "-tab"}
        id="wt-collection-results"
        aria-busy={loading}
      >
        {error && (
          <p role="alert">
            {error}{" "}
            <GameButton tone="battle" onClick={retry}>{t("重试")}</GameButton>
          </p>
        )}
        {loading && !items.length ? (
          <output>正在读取收藏资料…</output>
        ) : !results.length && !error ? (
          <div className="wt-collection-empty">
            <p>没有符合条件的收藏</p>
            <GameButton
              onClick={() => {
                setKind("avatar");
                clear();
              }}
            >{t("查看头像")}</GameButton>
          </div>
        ) : (
          <>
            <div className="wt-collection-summary">
              <output>{t("找到")}{results.length.toLocaleString("zh-CN")} 件</output>
              <span>
                {current} / {pages}
              </span>
            </div>
            <div className="wt-collection-grid" data-kind={kind}>
              {results.slice((current - 1) * pageSize, current * pageSize).map((i) => (
                <button
                  key={keyOf(i)}
                  type="button"
                  className="wt-collection-card"
                  onClick={() => open(keyOf(i))}
                >
                  <Art item={i} />
                  <span className="wt-collection-caption">
                    <strong>{collectionName(i)}</strong>
                    <small>{[labels[i.kind], i.category].filter(Boolean).join(" · ")}</small>
                    {i.gold != null && <b>{i.gold.toLocaleString("zh-CN")} GE</b>}
                  </span>
                </button>
              ))}
            </div>
            {pages > 1 && (
              <nav aria-label={t("收藏分页")}>
                <GameButton disabled={current === 1} onClick={() => changePage(current - 1)}>{t("上一页")}</GameButton>
                <GameSelect
                  aria-label="跳至页码"
                  value={current}
                  onValueChange={(v) => changePage(Number(v))}
                >
                  {Array.from({ length: pages }, (_, i) => (
                    <option key={i} value={i + 1}>{t("第")}{i + 1}{t("页")}</option>
                  ))}
                </GameSelect>
                <GameButton disabled={current === pages} onClick={() => changePage(current + 1)}>{t("下一页")}</GameButton>
              </nav>
            )}
          </>
        )}
      </section>
      {entry && <Entry key={opened} item={entry} close={() => open("")} />}
    </main>
  );
}
