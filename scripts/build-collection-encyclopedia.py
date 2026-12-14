"""Rebuild the public collection index from pinned community Git trees and the verified local cosmetics input."""

import base64
import csv
import datetime
import hashlib
import io
import json
import re
import urllib.request
from collections import Counter
from pathlib import Path

root = Path(__file__).resolve().parents[1]
folder = root / "artifacts/private-cosmetics-analysis"
catalog = json.loads((folder / "catalog.json").read_text())
source = catalog["source"]
commit = source["commit"]
decal_commit = "c2697d59e4f2e272ac19d41f99a54137668d48e7"
assert re.fullmatch("[0-9a-f]{40}", commit)
datamine = f"https://github.com/gszabi99/War-Thunder-Datamine/tree/{commit}"
decals = f"https://github.com/gszabi99/War-Thunder-Decals/tree/{decal_commit}"
sources = {
    "datamine": datamine,
    "version": source["version"],
    "decals": decals,
    "files": dict(source["files"]),
}
items = []


def fetch(repo, path, sha, local):
    f = folder / local
    meta = folder / (local + ".json")
    if local == "decals-tree.json":
        meta = folder / "decal-source.json"
    if f.exists():
        b = f.read_bytes()
        info = source["files"].get(path or local) or json.loads(meta.read_text())
    else:
        url = (
            "https://api.github.com/repos/gszabi99/"
            + repo
            + "/git/"
            + ("trees/" + sha + "?recursive=1" if not path else "blobs/" + sha)
        )
        with urllib.request.urlopen(url, timeout=30) as response:
            b = response.read()
        if path:
            b = base64.b64decode(json.loads(b)["content"])
        info = {
            "url": url,
            "readAt": datetime.datetime.now(datetime.UTC).isoformat(),
            "bytes": len(b),
            "sha256": hashlib.sha256(b).hexdigest(),
        }
    if path:
        assert (
            hashlib.sha1(b"blob " + str(len(b)).encode() + b"\0" + b).hexdigest() == sha
        )
    else:
        assert sha in info["url"] and not json.loads(b)["truncated"]
    assert info["sha256"] == hashlib.sha256(b).hexdigest() and info["bytes"] == len(b)
    sources["files"][path or local] = info
    return b


def original(path):
    info = source["files"][path]
    if "/" in path:
        return fetch(
            "War-Thunder-Datamine",
            path,
            info["url"].split("/")[-1],
            path.split("/")[-1],
        )
    return fetch(
        "War-Thunder-Datamine", "", info["url"].split("/")[-1].split("?")[0], path
    )


def tree(raw):
    return {x["path"]: x["sha"] for x in json.loads(raw)["tree"] if x["type"] == "blob"}


def clean(s):
    return re.sub(
        "[\u200b\ufeff\t]", "", (s or "").replace(r"\t", "").replace(r"\n", " ")
    ).strip()


def dictionary(raw):
    rows = csv.reader(io.StringIO(raw.decode("utf-8-sig")), delimiter=";")
    headers = next(rows)
    cols = [headers.index("<" + k + ">") for k in ("Chinese", "English", "Russian")]
    return {r[0]: [clean(r[i]) if i < len(r) else "" for i in cols] for r in rows if r}


def add(kind, id, name, ref=datamine, **kwargs):
    fields = {
        "id": id,
        "kind": kind,
        "name": name or kwargs.get("nameEn") or id,
        "source": ref,
        **kwargs,
    }
    item = {
        k: (
            clean(v).replace("<color=@warningTextColor>", "").replace("</color>", "")
            if isinstance(v, str)
            else v
        )
        for k, v in fields.items()
        if v
    }
    for key, value in item.items():
        if key in ("gold", "market"):
            assert type(value) is int and value > 0
        else:
            assert isinstance(value, str) and not re.search(r"[{}<>\\]|%[ds]", value), (
                key,
                value,
            )
    items.append(item)


def names(db, key):
    zh, en, ru = db.get(key, ["", "", ""])
    return {"name": zh, "nameEn": en, "nameRu": ru}


def desc(db, key):
    return next((s for s in db.get(key + "/desc", []) if s), None)


def obtain(rules):
    labels = {
        "killedPlayersScore": "击毁玩家目标积分",
        "missionsWonScore": "胜利积分",
        "missionsPlayedScore": "参战积分",
        "killedGroundScore": "击毁地面目标积分",
        "char_login_time_range": "指定时段登录",
        "awardDamage": "造成伤害",
        "char_resources": "资源条件",
        "char_aircrafts_in_era": "载具等级及数量要求",
        "char_mission_list": "指定任务",
        "unlockStageCount": "任务阶段",
        "totalMissionScore": "任务分数",
        "char_unit_exist": "拥有指定载具",
        "char_unlocks": "完成指定成就",
        "missionsWon": "胜利场次",
    }
    parts = []
    for row in rules:
        mode = row.get("mode")
        for m in mode if isinstance(mode, list) else [mode]:
            if not isinstance(m, dict) or m.get("type") not in labels:
                continue
            name = labels[m["type"]]
            if (
                m["type"]
                in [
                    "killedPlayersScore",
                    "missionsWonScore",
                    "missionsPlayedScore",
                    "killedGroundScore",
                    "missionsWon",
                ]
                and isinstance(m.get("num"), int)
                and 0 < m.get("num", 0) < 10000000
            ):
                name += " " + str(m["num"])
            if name not in parts:
                parts.append(name)
    return (
        "解锁线索：" + "、".join(parts) + "（另有适用条件，以游戏为准）"
        if parts
        else None
    )


imgs = tree(original("images.vromfs.bin_u"))
lang = tree(original("lang.vromfs.bin_u"))
menu = dictionary(
    fetch(
        "War-Thunder-Datamine",
        "lang.vromfs.bin_u/lang/menu.csv",
        lang["lang/menu.csv"],
        "menu.csv",
    )
)
ach = dictionary(original("lang.vromfs.bin_u/lang/unlocks_achievements.csv"))
unlocks = json.loads(original("char.vromfs.bin_u/config/unlocks.blkx"))["unlockable"]
profiles = {v["id"]: v for v in unlocks if v.get("type") == "pilot"}
avatar_data = json.loads((root / "data/account-avatars.json").read_text())
avatars = {v["id"]: v for v in avatar_data["avatars"]}
countries = {v["id"]: v["label"] for v in avatar_data["countryFilters"]}
for group, kind, label in [
    ("avatars", "avatar", "头像"),
    ("avatar_frames", "frame", "头像框"),
    ("profile_headers", "background", "资料背景"),
]:
    for path in sorted(imgs):
        if (
            not path.startswith("images/" + group + "/")
            or path.count("/") != 2
            or not path.endswith(".png")
        ):
            continue
        id = Path(path).stem
        img = f"https://raw.githubusercontent.com/gszabi99/War-Thunder-Datamine/{commit}/images.vromfs.bin_u/{path}"
        reg = avatars.get(id, {})
        rules = profiles.get(id, {})
        n = names(menu, id + "/name")
        n["name"] = (
            n["name"]
            or reg.get("label")
            or label + " " + id.split("_", 1)[-1].replace("_", " ")
        )
        price = rules.get("costGold", 0)
        description = desc(ach, id) or desc(menu, id)
        add(
            kind,
            id,
            **n,
            image=img,
            description=description,
            category="、".join(countries[i] for i in reg.get("countryIds", []))
            or label,
            gold=price if price > 0 else None,
            acquisition=obtain([rules]),
        )
titles = {v["id"]: v for v in unlocks if v.get("type") == "title"}
for key in ach:
    if (
        key.startswith("title/")
        and key.count("/") == 1
        and key.split("/")[1]
        not in ["title", "clear_title", "empty_title", "no_titles", "all_titles"]
    ):
        titles.setdefault(key[6:], {})
for id, v in titles.items():
    add(
        "title",
        id,
        **names(ach, "title/" + id),
        description=desc(ach, id) or desc(ach, "title/" + id),
        acquisition=obtain([v]),
        category="游戏称号" if v else "语言记录",
    )
seen = {x["name"] for x in items if x["kind"] == "title"}
for v in json.loads((root / "data/game-tag-texts.json").read_text())["titles"]:
    if v["label"] not in seen:
        add(
            "title",
            v["id"],
            v["label"],
            v["sourceUrl"],
            category="公告称号",
            description="收录于《" + v["sourceTitle"] + "》",
        )
        seen.add(v["label"])
dt = tree(fetch("War-Thunder-Decals", "", decal_commit, "decals-tree.json"))
art = {
    Path(
        k
    ).stem.lower(): f"https://raw.githubusercontent.com/gszabi99/War-Thunder-Decals/{decal_commit}/{k}"
    for k in dt
    if k.endswith(".png")
}
regional = dictionary(
    fetch(
        "War-Thunder-Decals",
        "regional_decals.csv",
        dt["regional_decals.csv"],
        "regional_decals.csv",
    )
)
extra = dictionary(
    fetch(
        "War-Thunder-Decals",
        "unlocks_decals.csv",
        dt["unlocks_decals.csv"],
        "unlocks_decals.csv",
    )
)
ids = set()
for v in catalog["items"]:
    is_decal = v["kind"] == "贴花"
    id = v["id"]
    if is_decal:
        ids.add(id.lower())
    add(
        "decal" if is_decal else "decoration",
        id,
        v["zh"],
        nameEn=v["en"],
        nameRu=v["ru"],
        category=v["category"],
        description=v["description"] or v["descriptionEn"],
        image=art.get(id.lower()) if is_decal else v["image"],
        gold=v["gold"],
        market=v["market"],
        acquisition=obtain(v["rules"]),
    )
for group, db in [("地区贴花", regional), ("图鉴贴花", extra)]:
    for key in db:
        if not key.startswith("decals/") or key.count("/") != 1:
            continue
        id = key[7:]
        if id.lower() in ids or id.lower() not in art:
            continue
        add(
            "decal",
            id,
            ref=decals,
            **names(db, key),
            category=group + " · 配置待核实",
            image=art[id.lower()],
            description=desc(db, key),
        )
        ids.add(id.lower())
ordering = json.loads((root / "data/collection-display-order.json").read_text())
assert ordering["commit"] == commit
positions = {kind: {id: index for index, id in enumerate(ids)} for kind, ids in ordering["order"].items()}
items.sort(key=lambda row: (["avatar", "frame", "background", "title", "decoration", "decal"].index(row["kind"]), positions.get(row["kind"], {}).get(row["id"], 999999)))
sources["displayOrder"] = ordering["sources"]
assert len(items) == len({(r["kind"], r["id"]) for r in items})
for kind, n in Counter(r["kind"] for r in items).items():
    print(kind, n, sum("image" in r for r in items if r["kind"] == kind))
import runpy
catalog = {"items": items, "sources": sources}
runpy.run_path(str(root / "scripts/merge-collection-acquisitions.py"))["merge"](catalog)
(root / "data/collection-encyclopedia.json").write_text(
    json.dumps(catalog, ensure_ascii=False, indent=2) + "\n"
)
