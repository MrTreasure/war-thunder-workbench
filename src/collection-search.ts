import {t} from "./i18n/core";
import type { CollectionItem } from "./collection-catalog";
export const labels = {
  get all(){return t("全部")},
  get avatar(){return t("头像")},
  get frame(){return t("头像框")},
  get title(){return t("称号")},
  get background(){return t("个人背景")},
  get decal(){return t("贴花")},
  get decoration(){return t("3D 装饰物")},
};
type Kind = keyof typeof labels;

const normalize = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/gu, "")
    .toLowerCase();
export const keyOf = (item: CollectionItem) => item.kind + ":" + item.id;
function methods(item: CollectionItem) {
  const values: string[] = [];
  if (item.gold != null) values.push("金鹰");
  if (item.market != null) values.push("市场");
  if (item.acquisition) values.push("有获取说明");
  return values.length ? values : ["方式未知"];
}

const cache = new WeakMap<CollectionItem, string>();
function searchable(item: CollectionItem) {
  const existing = cache.get(item);
  if (existing) return existing;
  const text = normalize(
    [
      item.id,
      item.name,
      item.nameEn,
      item.nameRu,
      item.category,
      labels[item.kind],
      item.description,
      item.acquisition,
      item.market,
      item.gold != null ? item.gold + " GE" : "",
      ...methods(item),
    ].join(" "),
  );
  cache.set(item, text);
  return text;
}
export function searchCollection(
  items: CollectionItem[],
  {
    query = "",
    kind = "all",
    category = "",
    method = "",
    pictures = false,
  }: { query?: string; kind?: Kind; category?: string; method?: string; pictures?: boolean } = {},
) {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return items.filter(
    (i) =>
      (kind === "all" || i.kind === kind) &&
      (!category || i.category === category) &&
      (!method || methods(i).includes(method)) &&
      (!pictures || i.image) &&
      words.every((w) => searchable(i).includes(w)),
  );
}
