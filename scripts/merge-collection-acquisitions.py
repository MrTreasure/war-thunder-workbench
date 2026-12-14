"""Merge reviewed public acquisition evidence without replacing game provenance."""
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
ALLOWED = {"warthunder.com", "store.gaijin.net", "github.com"}
def concise(text):
    for phrase in [
        "本条记录历史规则，不代表活动仍开放。",
        "属历史获取方式，当前是否返场以游戏及商城为准。",
        "历史获取记录，当前是否返场以游戏及商城为准。",
        "此为历史奖励记录，不表示目前仍可获取。",
        "是否有在售订单、能否交易和兑换限制以市场及游戏显示为准。",
        "实际商城可售状态和价格以商城为准。",
        "实际是否开放及现价请在游戏内核实。",
        "，任务当前是否可用待核实",
        "，不代表目前仍可解锁",
    ]:
        text = text.replace(phrase, "")
    return text.strip()

def merge(catalog):
    by_id = {(item["kind"], item["id"]): item for item in catalog["items"]}
    evidence = {}
    updated = 0
    for file in sorted((ROOT / "data").glob("collection-acquisition-*.json")):
        data = json.loads(file.read_text())
        assert isinstance(data["sources"], list)
        source_urls = {row["url"] for row in data["sources"]}
        for proof in data["sources"]:
            assert proof["bytes"] > 0
            assert len(proof["sha256"]) == 64
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        evidence[file.name] = {"sha256": digest, "sources": data["sources"]}
        seen = set()
        for row in data["items"]:
            key = (row["kind"], row["id"])
            assert key in by_id and key not in seen, key
            seen.add(key)
            assert isinstance(row["acquisition"], str) and row["acquisition"].strip()
            url = urlsplit(row["source"])
            assert url.scheme == "https" and url.hostname in ALLOWED and not url.username
            assert row["checkedAt"] and row["source"] in source_urls
            item = by_id[key]
            item["acquisition"] = concise(row["acquisition"])
            item["acquisitionSource"] = row["source"]
            item["acquisitionCheckedAt"] = row["checkedAt"]
            updated += 1
    catalog["sources"]["acquisitionEvidence"] = evidence
    return updated

if __name__ == "__main__":
    file = ROOT / "data/collection-encyclopedia.json"
    data = json.loads(file.read_text())
    count = merge(data)
    file.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    print(f"Merged {count} sourced acquisition records.")
