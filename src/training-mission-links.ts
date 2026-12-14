export type TrainingLink = {
  resourceId: string;
  url: string;
  sha256: string;
  bytes: number;
  module: string;
  mapId: string;
  difficulty: string;
  type: string;
};

export function trainingResourceId(rawURL: string, extension: "blk" | "zip") {
  const url = new URL(rawURL);
  const id = url.pathname.split("/").at(-1) ?? "";
  if (!new RegExp(`^(?:cas|air)-[a-z0-9-]+\\.[a-f0-9]{16}\\.${extension}$`).test(id))
    throw Error("训练任务资源无效。");
  return id;
}

export function validateTrainingLinks(
  payload: unknown,
  ownerId: string,
  resourceIds: readonly string[],
): TrainingLink[] {
  const data = payload as { items?: TrainingLink[]; attribution?: string; ownerUserId?: string } | null;
  if (!ownerId || data?.ownerUserId !== ownerId || data.attribution !== "link_owner" || !Array.isArray(data.items) ||
      data.items.length !== resourceIds.length || new Set(resourceIds).size !== resourceIds.length)
    throw Error("训练链接签发结果无效。");
  const items = data.items;
  return resourceIds.map((id) => {
    const matches = items.filter((item) => item?.resourceId === id);
    if (matches.length !== 1) throw Error("训练链接资源不匹配。");
    const item = matches[0];
    const url = new URL(item.url);
    const identity = /^(cas|air)-([a-z0-9-]+)-(introduction|standard|pressure|training)\.([a-f0-9]{16})\.(blk|zip)$/.exec(id);
    if (!identity || item.module !== identity[1] || item.mapId !== identity[2] ||
        item.difficulty !== (identity[3] === "training" ? "all" : identity[3]) ||
        item.type !== identity[5] || !item.sha256?.startsWith(identity[4]))
      throw Error("训练链接资源不匹配。");
    if (url.origin !== "https://api.mrtreasure.cc" ||
        url.pathname !== `/wt-stats/v1/public/training/${id}` || url.hash ||
        url.username || url.password || url.searchParams.getAll("uid").length !== 1 ||
        url.searchParams.get("uid") !== ownerId || url.searchParams.getAll("sig").length !== 1 ||
        !/^[a-f0-9]{64}$/.test(url.searchParams.get("sig") ?? "") ||
        [...url.searchParams.keys()].some((key) => key !== "uid" && key !== "sig") ||
        !/^[a-f0-9]{64}$/.test(item.sha256) ||
        !Number.isSafeInteger(item.bytes) || item.bytes <= 0)
      throw Error("训练链接校验失败。");
    return item;
  });
}
