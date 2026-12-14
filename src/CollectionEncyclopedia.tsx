import { useMemo, useRef, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useCollection, type CollectionItem } from "./collection-catalog";
import { GameTabs } from "./components/GameTabs";
import { GameSelect } from "./components/GameSelect";
import { GameButton } from "./components/GameButton";
import { Modal } from "./Modal";
import "./collection-encyclopedia.css";

import { labels, keyOf, searchCollection } from "./collection-search";
type Kind = keyof typeof labels;
const kinds = Object.keys(labels) as Kind[];
const pageSize = 36;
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
  portrait,
  nickname = "飞行员",
  light = false,
}: {
  item: CollectionItem;
  portrait?: CollectionItem;
  nickname?: string;
  light?: boolean;
}) {
  const [failed, setFailed] = useState<string>();
  const [portraitFailure, setPortraitFailure] = useState<string>();
  const unavailable = !item.image || item.image === failed;
  return (
    <span className="wt-collection-art" data-kind={item.kind} data-light={light}>
      {item.kind === "title" ? (
        <span className="wt-collection-nameplate">
          <span>{nickname.trim() || "飞行员"}</span>
          <strong>{item.name}</strong>
        </span>
      ) : unavailable ? (
        <span className="wt-collection-placeholder">
          {item.image ? "图片加载失败" : "暂无图片"}
        </span>
      ) : (
        <span className="wt-collection-layer">
          {item.kind === "frame" && portrait?.image && portrait.image !== portraitFailure && (
            <img
              loading="lazy"
              className="wt-collection-portrait"
              alt=""
              referrerPolicy="no-referrer"
              src={portrait.image}
              onError={(e) => {
                if (!retryArtwork(e.currentTarget)) setPortraitFailure(portrait.image ?? undefined);
              }}
            />
          )}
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
function Entry({
  item,
  avatars,
  close,
}: {
  item: CollectionItem;
  avatars: CollectionItem[];
  close: () => void;
}) {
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
  const [index, choose] = useState(0);
  const [nickname, rename] = useState("");
  const [light, toggle] = useState(false);
  const source = item.source?.startsWith("https://") ? item.source : null;
  return (
    <Modal
      headerActions={
        <GameButton tone="ghost" onClick={() => void copyLink()}>
          {copied ? "已复制" : "复制链接"}
        </GameButton>
      }
      title={item.name}
      subtitle={[labels[item.kind], item.category].filter(Boolean).join("  /  ")}
      close={close}
      className="wt-collection-dialog"
    >
      <div className="wt-collection-detail" data-kind={item.kind}>
        <div className="wt-collection-preview">
          <Art item={item} portrait={avatars[index]} nickname={nickname} light={light} />
          {item.kind === "frame" && avatars.length > 0 && (
            <GameSelect
              aria-label="试戴头像"
              value={String(index)}
              onValueChange={(v) => choose(Number(v))}
            >
              {avatars.map((a, i) => (
                <option key={a.id} value={i}>
                  试戴 · {a.name}
                </option>
              ))}
            </GameSelect>
          )}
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
              {light ? "切换深色底" : "切换浅色底"}
            </GameButton>
          )}
          {item.image?.startsWith("https://") && (
            <a href={item.image} target="_blank" rel="noopener noreferrer">
              查看原图 ↗
            </a>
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
          <h3>背景介绍</h3>
          <p>{item.description || "暂无背景介绍"}</p>
          <h3>获取方式</h3>
          {item.gold != null && (
            <p className="wt-collection-gold">金鹰标价　{item.gold.toLocaleString("zh-CN")} GE</p>
          )}
          {item.market != null && <p>市场物品编号　{item.market}</p>}
          {item.acquisition ? (
            <p>{item.acquisition}</p>
          ) : (
            item.market == null && item.gold == null && <p>暂无获取记录</p>
          )}
          {(item.acquisition || item.market != null || item.gold != null) && (
            <small>历史活动和标价仅供参考，当前可用性以游戏内为准。</small>
          )}
          {source ? (
            <a href={source} target="_blank" rel="noopener noreferrer">
              查看资料来源 ↗
            </a>
          ) : (
            item.source && <small>{item.source}</small>
          )}
        </div>
      </div>
    </Modal>
  );
}

export default function CollectionEncyclopedia() {
  const { items, loading, error, retry } = useCollection();
  const [kind, setKind] = useState<Kind>("all");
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
    // Interleave the six collections so the first page is a genuine cross-section.
    const all = groups.get("all")!;
    const lists = kinds.slice(1).map((k) => groups.get(k)!);
    for (let i = 0; all.length < items.length && i < items.length; i++)
      for (const group of lists) if (group[i]) all.push(group[i]);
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
        <h1>收藏百科</h1>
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
          aria-label="搜索收藏"
          placeholder="搜索名称、ID、背景或获取方式"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            go(1);
          }}
        />
        <GameSelect
          aria-label="物品分类"
          value={category}
          onValueChange={(v) => {
            setCategory(v);
            go(1);
          }}
        >
          <option value="">全部分类</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </GameSelect>
        <GameSelect
          aria-label="获取方式"
          value={method}
          onValueChange={(v) => {
            setMethod(v);
            go(1);
          }}
        >
          <option value="">全部获取方式</option>
          {["金鹰", "市场", "有获取说明", "方式未知"].map((m) => (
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
          />
          仅有图
        </label>
        <GameButton tone="ghost" onClick={clear}>
          重置
        </GameButton>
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
            <GameButton tone="battle" onClick={retry}>
              重试
            </GameButton>
          </p>
        )}
        {loading && !items.length ? (
          <output>正在读取收藏资料…</output>
        ) : !results.length && !error ? (
          <div className="wt-collection-empty">
            <p>没有符合条件的收藏</p>
            <GameButton
              onClick={() => {
                setKind("all");
                clear();
              }}
            >
              查看全部收藏
            </GameButton>
          </div>
        ) : (
          <>
            <div className="wt-collection-summary">
              <output>找到 {results.length.toLocaleString("zh-CN")} 件</output>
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
                  <Art item={i} portrait={catalog.avatars[0]} />
                  <span className="wt-collection-caption">
                    <strong>{i.name}</strong>
                    <small>{[labels[i.kind], i.category].filter(Boolean).join(" · ")}</small>
                    {i.gold != null && <b>{i.gold.toLocaleString("zh-CN")} GE</b>}
                  </span>
                </button>
              ))}
            </div>
            {pages > 1 && (
              <nav aria-label="收藏分页">
                <GameButton disabled={current === 1} onClick={() => changePage(current - 1)}>
                  上一页
                </GameButton>
                <GameSelect
                  aria-label="跳至页码"
                  value={current}
                  onValueChange={(v) => changePage(Number(v))}
                >
                  {Array.from({ length: pages }, (_, i) => (
                    <option key={i} value={i + 1}>
                      第 {i + 1} 页
                    </option>
                  ))}
                </GameSelect>
                <GameButton disabled={current === pages} onClick={() => changePage(current + 1)}>
                  下一页
                </GameButton>
              </nav>
            )}
          </>
        )}
      </section>
      {entry && (
        <Entry key={opened} item={entry} avatars={catalog.avatars} close={() => open("")} />
      )}
    </main>
  );
}
