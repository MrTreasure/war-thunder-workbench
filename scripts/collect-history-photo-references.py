"""Stream a verified WikiTeam zstd XML dump and retain selected photo captions.

The complete XML is never written to disk or assembled as a Python string/DOM.
Native zstd still needs its bounded compression window. Only the latest revision
of each page is searched; selected captions remain private source evidence.
"""
import argparse
import ctypes as c
import ctypes.util
import datetime
import hashlib
import json
import re
import xml.etree.ElementTree as ET
from pathlib import Path


def find_image_references(text, selected):
    """Match exact Wiki file identities, excluding comments and escaped markup."""
    text = re.sub(r"<!--.*?-->|<nowiki\b[^>]*>.*?</nowiki>", "", text, flags=re.S | re.I)
    references = {}
    image_lines = []
    in_gallery = False
    for line in text.splitlines():
        if "<gallery" in line.lower():
            in_gallery = True
        filenames = re.findall(r"(?:Файл|File|Image):\s*([^|\]\n<>]+?\.(?:jpg|jpeg|png|webp|gif))(?=[|\]\s<]|$)", line, re.I)
        if in_gallery:
            bare = re.match(r"\s*(?:(?:Файл|File|Image):\s*)?([^|\n<>]+?\.(?:jpg|jpeg|png|webp|gif))\s*(?:\||$)", line, re.I)
            if bare:
                filenames.append(bare.group(1))
        if filenames:
            image_lines.append(line[:1800])
        for filename in filenames:
            key = filename.strip().replace("_", " ").casefold()
            if key in selected:
                references.setdefault(key, []).append(line[:1800])
        if "</gallery>" in line.lower():
            in_gallery = False
    return references, image_lines


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--source-proof", type=Path, required=True)
    parser.add_argument("--images-from", type=Path, action="append", default=[])
    parser.add_argument("--pages-from", type=Path, action="append", default=[])
    parser.add_argument("--max-decoded-bytes", type=int, default=1_500_000_000)
    parser.add_argument("--report", type=Path, required=True)
    args = parser.parse_args()
    if not 64_000_000 <= args.max_decoded_bytes <= 3_000_000_000:
        raise ValueError("Decoded source budget must be between 64MB and 3GB")
    proof = json.loads(args.source_proof.read_text())
    body = args.source.read_bytes()
    if len(body) > 64_000_000 or len(body) != proof["bytes"] or hashlib.sha256(body).hexdigest() != proof["sha256"]:
        raise ValueError("Compressed text source failed size/SHA256 verification")
    names = {image["name"] for job in args.images_from for image in json.loads(job.read_text())["images"]}
    normalize = lambda value: value.replace("_", " ").casefold()
    selectors = [json.loads(path.read_text()) for path in args.pages_from]
    page_titles = {normalize(title) for selector in selectors for title in selector.get("titles", [])}
    vehicle_codes = {code.casefold() for selector in selectors for code in selector.get("vehicleCodes", [])}
    if (not names and not page_titles and not vehicle_codes) or len(names) > 80 or len(page_titles) + len(vehicle_codes) > 200:
        raise ValueError("Expected up to 80 image names and 200 explicit page selectors")
    selected = {normalize(name): name for name in names}
    xml = ET.XMLPullParser(events=("start", "end"))
    page = None
    root = None
    stack = []
    evidence = []
    page_evidence = []
    page_count = revision_count = 0

    def consume(chunk):
        nonlocal page, root, page_count, revision_count
        xml.feed(chunk)
        for event, element in xml.read_events():
            tag = element.tag.rsplit("}", 1)[-1]
            if event == "start":
                stack.append(tag)
                if root is None:
                    root = element
                if tag == "page":
                    page = dict(title="", namespace="", pageId="", latest=None, earliest=None)
                continue
            parent = stack[-2] if len(stack) > 1 else None
            if page is not None and parent == "page" and tag in ["title", "ns", "id"]:
                page[{"title": "title", "ns": "namespace", "id": "pageId"}[tag]] = element.text or ""
            elif page is not None and tag == "revision":
                revision_count += 1
                timestamp = element.findtext("{*}timestamp") or ""
                record = dict(timestamp=timestamp, revisionId=element.findtext("{*}id"), text=element.findtext("{*}text") or "")
                if page["earliest"] is None or timestamp < page["earliest"]:
                    page["earliest"] = timestamp
                if page["latest"] is None or timestamp >= page["latest"]["timestamp"]:
                    page["latest"] = record
                element.clear()
            elif page is not None and tag == "page":
                page_count += 1
                latest = page["latest"]
                if latest:
                    text = latest["text"]
                    code = re.search(r"\|\s*code\s*=\s*([A-Za-z0-9_/-]+)", text[:6000])
                    vehicle_code = code.group(1) if code else None
                    wanted_page = page["namespace"] == "0" and (normalize(page["title"]) in page_titles or (vehicle_code and vehicle_code.casefold() in vehicle_codes))
                    file_title = normalize(page["title"].split(":", 1)[-1]) if page["namespace"] == "6" else None
                    # Match complete filenames, not substrings: "Т-28.jpg"
                    # must never match "Экипаж Т-28.jpg" or a weapon photo.
                    references, image_references = find_image_references(text, selected) if selected or wanted_page else ({}, [])
                    if wanted_page:
                        page_evidence.append(dict(pageTitle=page["title"], pageId=page["pageId"], revisionId=latest["revisionId"], revisionTimestamp=latest["timestamp"], earliestPageRevisionInDump=page["earliest"], vehicleCode=vehicle_code, imageReferenceLines=image_references[:100], textBytes=len(text.encode()), textSha256=hashlib.sha256(text.encode()).hexdigest()))
                    matches = set(references)
                    if file_title in selected:
                        matches.add(file_title)
                    if matches:
                        for key in matches:
                            captions = references.get(key, [])[:12]
                            evidence.append(dict(imageName=selected[key], pageTitle=page["title"], namespace=page["namespace"], pageId=page["pageId"], revisionId=latest["revisionId"], revisionTimestamp=latest["timestamp"], earliestPageRevisionInDump=page["earliest"], vehicleCode=vehicle_code, matchingLines=captions, pageImageReferenceLines=image_references[:80], filePageDescription=text[:7000] if file_title == key else None, textBytes=len(text.encode()), textSha256=hashlib.sha256(text.encode()).hexdigest()))
                element.clear()
                root.clear()
                page = None
            stack.pop()

    lib = c.CDLL(ctypes.util.find_library("zstd"))

    class InBuffer(c.Structure):
        _fields_ = [("src", c.c_void_p), ("size", c.c_size_t), ("pos", c.c_size_t)]

    class OutBuffer(c.Structure):
        _fields_ = [("dst", c.c_void_p), ("size", c.c_size_t), ("pos", c.c_size_t)]

    lib.ZSTD_createDStream.restype = c.c_void_p
    lib.ZSTD_initDStream.argtypes = [c.c_void_p]
    lib.ZSTD_initDStream.restype = c.c_size_t
    lib.ZSTD_decompressStream.argtypes = [c.c_void_p, c.POINTER(OutBuffer), c.POINTER(InBuffer)]
    lib.ZSTD_decompressStream.restype = c.c_size_t
    lib.ZSTD_isError.argtypes = [c.c_size_t]
    lib.ZSTD_isError.restype = c.c_uint
    lib.ZSTD_getErrorName.argtypes = [c.c_size_t]
    lib.ZSTD_getErrorName.restype = c.c_char_p
    lib.ZSTD_freeDStream.argtypes = [c.c_void_p]
    lib.ZSTD_DCtx_setMaxWindowSize.argtypes = [c.c_void_p, c.c_size_t]
    lib.ZSTD_DCtx_setMaxWindowSize.restype = c.c_size_t
    compressed = c.create_string_buffer(body)
    incoming = InBuffer(c.cast(compressed, c.c_void_p), len(body), 0)
    buffer = c.create_string_buffer(262144)
    stream = lib.ZSTD_createDStream()
    decoded = 0
    digest = hashlib.sha256()
    remaining = 1
    try:
        if lib.ZSTD_isError(lib.ZSTD_initDStream(stream)):
            raise RuntimeError("Cannot initialize zstd stream")
        # This dump uses a large compression window. Bound that allocation too;
        # streaming avoids a second full XML copy but still needs zstd's window.
        meminfo = Path("/proc/meminfo")
        if meminfo.exists():
            available = re.search(r"^MemAvailable:\s+(\d+) kB", meminfo.read_text(), re.M)
            if available and int(available.group(1)) * 1024 < max(3_000_000_000, args.max_decoded_bytes * 2):
                raise RuntimeError("Insufficient available memory for the bounded archive window")
        # The installed libzstd accepts windows through 2GiB; decoded output
        # may be larger than the frame's window and has its own byte counter.
        if lib.ZSTD_isError(lib.ZSTD_DCtx_setMaxWindowSize(stream, min(args.max_decoded_bytes, 2_147_483_648))):
            raise RuntimeError("Cannot set bounded zstd window")
        while incoming.pos < incoming.size or remaining:
            out = OutBuffer(c.cast(buffer, c.c_void_p), len(buffer), 0)
            before = incoming.pos
            remaining = lib.ZSTD_decompressStream(stream, c.byref(out), c.byref(incoming))
            if lib.ZSTD_isError(remaining):
                raise RuntimeError("Invalid zstd stream: " + lib.ZSTD_getErrorName(remaining).decode())
            chunk = buffer.raw[:out.pos]
            decoded += len(chunk)
            if decoded > args.max_decoded_bytes:
                raise RuntimeError("Decoded source exceeds bounded XML budget")
            digest.update(chunk)
            consume(chunk)
            if incoming.pos == before and out.pos == 0 and remaining:
                raise RuntimeError("Truncated zstd input")
        xml.close()
    finally:
        lib.ZSTD_freeDStream(stream)
    # Some WikiTeam exports repeat page records; retain only the newest revision
    # for each actual page/image pair across the complete stream.
    unique = {}
    for row in evidence:
        key = (row["imageName"], row["pageId"] or row["pageTitle"])
        previous = unique.get(key)
        if previous is None:
            unique[key] = row
            continue
        earliest = min(previous["earliestPageRevisionInDump"], row["earliestPageRevisionInDump"])
        if (row["revisionTimestamp"], int(row["revisionId"] or 0)) >= (previous["revisionTimestamp"], int(previous["revisionId"] or 0)):
            unique[key] = row
        unique[key]["earliestPageRevisionInDump"] = earliest
    evidence = list(unique.values())
    unique_pages = {}
    for row in page_evidence:
        key = row["pageId"] or row["pageTitle"]
        previous = unique_pages.get(key)
        if previous is None or (row["revisionTimestamp"], int(row["revisionId"] or 0)) >= (previous["revisionTimestamp"], int(previous["revisionId"] or 0)):
            unique_pages[key] = row
    result = dict(checkedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), source=proof, decodedBytes=decoded, decodedSha256=digest.hexdigest(), pageRecordsChecked=page_count, revisionsChecked=revision_count, selectedImages=len(names), imagesWithReferences=len({x["imageName"] for x in evidence}), imagesWithArticleReferences=len({x["imageName"] for x in evidence if x["namespace"] == "0" and x["matchingLines"]}), selectedPages=len(unique_pages), unmatchedPageTitles=sorted(page_titles - {normalize(x["pageTitle"]) for x in unique_pages.values()}), unmatchedVehicleCodes=sorted(vehicle_codes - {x["vehicleCode"].casefold() for x in unique_pages.values() if x["vehicleCode"]}), selectedPageEvidence=list(unique_pages.values()), evidence=evidence, limitations=["File-page existence is distinct from a vehicle article reference", "Latest page revision captions only; not original-client evidence", "Page revision time is distinct from photograph date", "No performance or current vehicle mechanics imported"])
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(result, ensure_ascii=False, indent=2))
    print(json.dumps({key: result[key] for key in ["decodedBytes", "pageRecordsChecked", "revisionsChecked", "selectedImages", "imagesWithReferences", "selectedPages"]}), flush=True)


if __name__ == "__main__":
    main()
