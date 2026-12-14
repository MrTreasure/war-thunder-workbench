import { useEffect, useState } from "react";

export type CollectionItem = {
  id: string;
  kind: "avatar" | "frame" | "title" | "background" | "decal" | "decoration";
  name: string;
  nameEn?: string | null;
  nameRu?: string | null;
  description?: string | null;
  category?: string | null;
  image?: string | null;
  acquisition?: string | null;
  acquisitionSource?: string | null;
  acquisitionCheckedAt?: string | null;
  source?: string | null;
  gold?: number | null;
  market?: number | null;
};

// Only public game metadata is packaged here. Private account and decal API data stay separate.
let catalog: CollectionItem[] | undefined;
async function readCollection() {
  if (!catalog) {
    const { default: text } = await import("../data/collection-encyclopedia.json?raw");
    catalog ??= JSON.parse(text).items as CollectionItem[];
  }
  return catalog;
}

export function useCollection() {
  const [items, setItems] = useState<CollectionItem[]>(catalog ?? []);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void readCollection().then(
      (data) => {
        if (active) setItems(data);
      },
      () => {
        if (active) setError("收藏资料加载失败，请检查网络后重试。");
      },
    );
    return () => {
      active = false;
    };
  }, [attempt]);
  return {
    items,
    loading: !items.length && !error,
    error,
    retry: () => {
      setError("");
      setAttempt((n) => n + 1);
    },
  };
}
