"""Recover selected public WikiTeam images without downloading a whole 7z.

Input JSON: archiveUrl, archiveBytes, outputDirectory, reportPath and images
(name, localFile, bytes, sha1). Use the independently verified image index.
Only selected bytes are written; every output is size/SHA1/signature checked.
Requires system libarchive, not a new Python dependency or an old executable.
"""
import argparse
import ctypes as c
import ctypes.util
import datetime
import hashlib
import json
import re
import signal
import time
import urllib.parse
import urllib.request
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("job", type=Path)
    parser.add_argument("--proxy", default="")
    args = parser.parse_args()
    job_path = args.job.resolve()
    job = json.loads(job_path.read_text())
    url = urllib.parse.urlparse(job["archiveUrl"])
    if url.scheme != "https" or url.netloc != "archive.org" or not re.fullmatch(r"/download/[A-Za-z0-9_.-]+/[A-Za-z0-9_.%/-]+\.7z", url.path) or url.query or url.fragment:
        raise ValueError("Expected a public Archive.org WikiTeam 7z URL")
    if args.proxy:
        proxy = urllib.parse.urlparse(args.proxy)
        if proxy.scheme != "http" or proxy.hostname not in ["127.0.0.1", "localhost", "::1"] or proxy.username or proxy.password or proxy.path not in ["", "/"] or proxy.query or proxy.fragment:
            raise ValueError("Only an explicitly supplied local HTTP proxy is supported")
    total = job["archiveBytes"]
    if not isinstance(total, int) or not 32 <= total < 1_000_000_000_000:
        raise ValueError("Invalid archive byte length")
    targets = job["images"]
    if not targets or len(targets) > 40 or len({x["name"] for x in targets}) != len(targets) or len({x["localFile"] for x in targets}) != len(targets):
        raise ValueError("Expected 1–40 unique selected images")
    for row in targets:
        if not re.fullmatch(r"[a-z0-9][a-z0-9_-]*\.(jpg|png|webp)", row["localFile"]) or not re.fullmatch(r"[a-f0-9]{40}", row["sha1"]) or not 1 <= row["bytes"] <= 2_000_000:
            raise ValueError("Invalid selected image metadata")
    output = Path(job["outputDirectory"]).resolve()
    report = Path(job["reportPath"]).resolve()
    if output == job_path.parent or report.is_relative_to(output):
        raise ValueError("Keep report and job outside the image output directory")
    output.mkdir(parents=True, exist_ok=True)
    report.parent.mkdir(parents=True, exist_ok=True)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({"https": args.proxy} if args.proxy else {}))
    state = dict(position=0, cache={}, ranges=[], downloaded=0, error=None, stopped=False, buffer=None)
    results = []
    started = time.monotonic()
    block_size = 1_048_576

    def stop(_sig, _frame):
        state["stopped"] = True

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)

    def block(offset):
        base = offset // block_size * block_size
        if base not in state["cache"]:
            if state["stopped"] or state["downloaded"] >= 64 * block_size or time.monotonic() - started > 600:
                raise RuntimeError("Bounded range extraction stopped")
            end = min(base + block_size, total) - 1
            request = urllib.request.Request(job["archiveUrl"], headers={"Range": f"bytes={base}-{end}", "User-Agent": "WT-history-media-recovery"})
            with opener.open(request, timeout=35) as response:
                if response.status != 206 or response.headers.get("Content-Range") != f"bytes {base}-{end}/{total}":
                    raise RuntimeError("Server did not honor the exact byte range")
                body = response.read(end - base + 2)
            if len(body) != end - base + 1:
                raise RuntimeError("Truncated range response")
            state["cache"][base] = body
            state["downloaded"] += len(body)
            state["ranges"].append(dict(start=base, end=end, bytes=len(body), sha256=hashlib.sha256(body).hexdigest()))
            print("range", base, end, "total", state["downloaded"], flush=True)
        return state["cache"][base][offset-base:]

    library = ctypes.util.find_library("archive")
    if not library:
        raise RuntimeError("System libarchive is required")
    lib = c.CDLL(library)
    ptr = c.c_void_p
    open_cb = c.CFUNCTYPE(c.c_int, ptr, ptr)
    read_cb = c.CFUNCTYPE(c.c_ssize_t, ptr, ptr, c.POINTER(ptr))
    skip_cb = c.CFUNCTYPE(c.c_int64, ptr, ptr, c.c_int64)
    seek_cb = c.CFUNCTYPE(c.c_int64, ptr, ptr, c.c_int64, c.c_int)
    close_cb = c.CFUNCTYPE(c.c_int, ptr, ptr)

    @open_cb
    def on_open(_archive, _data):
        return 0

    @close_cb
    def on_close(_archive, _data):
        return 0

    @read_cb
    def on_read(_archive, _data, out):
        try:
            if state["stopped"]:
                raise RuntimeError("Stopped by operator")
            if state["position"] >= total:
                return 0
            body = block(state["position"])
            state["buffer"] = c.create_string_buffer(body)
            out[0] = c.cast(state["buffer"], ptr)
            state["position"] += len(body)
            return len(body)
        except BaseException as error:
            state["error"] = repr(error)
            return -1

    @skip_cb
    def on_skip(_archive, _data, count):
        step = max(0, min(count, total - state["position"]))
        state["position"] += step
        return step

    @seek_cb
    def on_seek(_archive, _data, offset, whence):
        position = offset if whence == 0 else state["position"] + offset if whence == 1 else total + offset
        if not 0 <= position <= total:
            return -1
        state["position"] = position
        return position

    lib.archive_read_new.restype = ptr
    for name in ["archive_read_support_filter_all", "archive_read_support_format_7zip", "archive_read_free"]:
        getattr(lib, name).argtypes = [ptr]
    lib.archive_read_set_seek_callback.argtypes = [ptr, seek_cb]
    lib.archive_read_open2.argtypes = [ptr, ptr, open_cb, read_cb, skip_cb, close_cb]
    lib.archive_read_next_header.argtypes = [ptr, c.POINTER(ptr)]
    lib.archive_read_data.argtypes = [ptr, ptr, c.c_size_t]
    lib.archive_read_data.restype = c.c_ssize_t
    lib.archive_entry_pathname.argtypes = [ptr]
    lib.archive_entry_pathname.restype = c.c_char_p
    lib.archive_error_string.argtypes = [ptr]
    lib.archive_error_string.restype = c.c_char_p

    def valid_image(body):
        return body.startswith(b"\xff\xd8\xff") or body.startswith(b"\x89PNG\r\n\x1a\n") or (body.startswith(b"RIFF") and body[8:12] == b"WEBP")

    def save():
        report.write_text(json.dumps(dict(checkedAt=datetime.datetime.now(datetime.timezone.utc).isoformat(), archiveUrl=job["archiveUrl"], archiveBytes=total, completeArchiveDownloaded=False, rangeBytesRead=state["downloaded"], ranges=state["ranges"], images=results, error=state["error"]), ensure_ascii=False, indent=2))

    for row in targets:
        destination = output / row["localFile"]
        if destination.is_symlink():
            raise RuntimeError("Refusing a symlink output")
        if destination.exists():
            body = destination.read_bytes()
            if len(body) != row["bytes"] or hashlib.sha1(body).hexdigest() != row["sha1"] or not valid_image(body):
                raise RuntimeError("Existing output differs from selected index entry")
            results.append(dict(**row, sha256=hashlib.sha256(body).hexdigest(), reusedExistingVerifiedFile=True))
            save()
            continue
        state["position"] = 0
        state["error"] = None
        archive = lib.archive_read_new()
        visited = 0
        found = False
        try:
            lib.archive_read_support_filter_all(archive)
            lib.archive_read_support_format_7zip(archive)
            if lib.archive_read_set_seek_callback(archive, on_seek) or lib.archive_read_open2(archive, None, on_open, on_read, on_skip, on_close):
                raise RuntimeError("Cannot open archive")
            entry = ptr()
            while True:
                status = lib.archive_read_next_header(archive, c.byref(entry))
                if status == 1:
                    break
                if status < 0:
                    raise RuntimeError((status, lib.archive_error_string(archive), state["error"]))
                visited += 1
                name = lib.archive_entry_pathname(entry).decode()
                if name.split("/")[-1] != row["name"]:
                    continue
                chunks = []
                size = 0
                buffer = c.create_string_buffer(65536)
                while True:
                    count = lib.archive_read_data(archive, buffer, len(buffer))
                    if count < 0:
                        raise RuntimeError((lib.archive_error_string(archive), state["error"]))
                    if count == 0:
                        break
                    size += count
                    if size > row["bytes"]:
                        raise RuntimeError("Selected image exceeds indexed length")
                    chunks.append(buffer.raw[:count])
                body = b"".join(chunks)
                if len(body) != row["bytes"] or hashlib.sha1(body).hexdigest() != row["sha1"] or not valid_image(body):
                    raise RuntimeError("Selected image failed size, SHA1 or signature validation")
                destination.write_bytes(body)
                destination.chmod(0o644)
                results.append(dict(**row, archiveEntry=name, sha256=hashlib.sha256(body).hexdigest(), entriesVisited=visited))
                found = True
                print("FOUND", row["name"], len(body), flush=True)
                break
            if not found:
                raise RuntimeError("Selected entry not found: " + row["name"])
        except BaseException as error:
            state["error"] = repr(error)
            state["stopped"] = True
            print("STOP", repr(error), flush=True)
        finally:
            lib.archive_read_free(archive)
            save()
        if state["stopped"]:
            break
    print("complete", len(results), "of", len(targets), flush=True)
    if len(results) != len(targets):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
