import { useEffect, useState } from "react";

export type GalleryImage = { path: string; wallpaper?: boolean };
export type PackMedia = { slides: GalleryImage[]; attachments: GalleryImage[] };
type PackItem =
  | { kind: "premiumDays" | "goldenEagles" | "silverLions"; amount: number }
  | { kind: "item"; text: string };
export type StoreProduct = { checkedAt: string } & (
  | { status: "not_listed" }
  | {
      status: "listed";
      title: string;
      amountCents: number | null;
      regularAmountCents: number | null;
      content: PackItem[];
    }
);
type StoreCatalog = {
  schemaVersion: 1;
 profileBackgrounds?: Record<string,string>;
  products: Record<string, { details?: StoreProduct; media?: PackMedia } | undefined>;
  vehicles: Record<string, { productId?: string; wallpapers?: GalleryImage[] } | undefined>;
};

export const storeCatalogURL =
  "https://assets.mrtreasure.cc/war-thunder/store-catalog/v1/catalog.json";
const key = "wt_store_catalog_v1";
let catalog: StoreCatalog | undefined;
let lastFetched = 0;
let pending: Promise<StoreCatalog | undefined> | undefined;

function decode(text: string): StoreCatalog {
  const data = JSON.parse(text) as StoreCatalog;
  if (data?.schemaVersion !== 1 || !data.products || !data.vehicles) {
    throw Error("Invalid store catalog");
  }
  return data;
}

function loadCatalog() {
  if (pending) return pending;
  if (catalog && Date.now() - lastFetched < 60_000) return Promise.resolve(catalog);
  pending = (async () => {
    try {
      const response = await fetch(storeCatalogURL, { cache: "no-cache", credentials: "omit" });
      if (!response.ok) throw Error(`Store catalog HTTP ${response.status}`);
      const text = await response.text();
      catalog = decode(text);
      lastFetched = Date.now();
      try {
        localStorage.setItem(key, text);
      } catch {
        /* Keep the in-memory copy. */
      }
    } catch {
      if (!catalog) {
        try {
          const text = localStorage.getItem(key);
          if (text) catalog = decode(text);
        } catch {
          /* No saved catalog. */
        }
      }
    }
    return catalog;
  })().finally(() => {
    pending = undefined;
  });
  return pending;
}

export function useStoreCatalog(enabled: boolean) {
  const [value, setValue] = useState(catalog);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    void loadCatalog().then((next) => {
      if (active) setValue(next);
    });
    return () => {
      active = false;
    };
  }, [enabled]);
  return enabled ? value : undefined;
}
