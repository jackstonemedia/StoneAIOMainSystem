"""Resumable download of an Overture Places release (free, no account).

Phase 0 facts: release 2026-12-16.0 Places = 16 GeoParquet files,
13,038,027,426 bytes total, public on Azure Blob and S3. Azure worked
through this VM's egress proxy; S3 range reads dropped. No upstream
checksum is published in the listing, so integrity = exact byte size
vs listing + DuckDB parquet-footer validation at extract time.

Resume design: each file downloads to `<name>.part`; on restart a
Range request continues from the .part size (a 200 instead of 206
restarts that file cleanly). Completed files are size-verified and
skipped. A JSON state file records per-file status so an interrupted
13 GB pull never restarts from zero. Nothing here spends money or
needs a key; --dry-run prints the plan without transferring a byte.
"""
from __future__ import annotations

import hashlib
import json
import os
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

AZURE_BASE = "https://overturemapswestus2.blob.core.windows.net/release"
DEFAULT_RELEASE = "2026-12-16.0"  # pinned; bump deliberately each month


def list_azure_files(release: str, opener=None) -> list[dict]:
    """List the release's Places parquet files from the public container."""
    prefix = f"{release}/theme=places/type=place/"
    url = f"{AZURE_BASE}?resttype=container&comp=list&prefix={urllib.parse.quote(prefix)}"
    open_fn = opener or (lambda req: urllib.request.urlopen(req, timeout=60))
    with open_fn(urllib.request.Request(url)) as resp:
        root = ET.fromstring(resp.read())
    files = []
    for blob in root.iter("Blob"):
        name = blob.findtext("Name") or ""
        if name.endswith(".parquet"):
            files.append({
                "name": os.path.basename(name),
                "path": name,
                "size": int(blob.findtext("Size") or 0),
                "url": f"{AZURE_BASE}/{name}",
            })
    return sorted(files, key=lambda f: f["name"])


def _sha256(path: str) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def download_file(url: str, dest: str, expected_size: int, opener=None,
                  retries: int = 5, chunk_size: int = 1 << 20,
                  sleep=time.sleep) -> dict:
    """Download one file resumably. Returns a status dict."""
    open_fn = opener or (lambda req: urllib.request.urlopen(req, timeout=180))
    if os.path.exists(dest) and os.path.getsize(dest) == expected_size:
        return {"file": os.path.basename(dest), "status": "skipped_complete",
                "bytes": expected_size, "resumed_from": expected_size}
    part = dest + ".part"
    last_error = None
    for attempt in range(retries):
        have = os.path.getsize(part) if os.path.exists(part) else 0
        if have > expected_size:  # corrupt/oversized partial: restart file
            os.remove(part)
            have = 0
        headers = {"Range": f"bytes={have}-"} if have else {}
        try:
            with open_fn(urllib.request.Request(url, headers=headers)) as resp:
                status = getattr(resp, "status", 200)
                mode = "ab" if (have and status == 206) else "wb"
                resumed_from = have if mode == "ab" else 0
                with open(part, mode) as fh:
                    while True:
                        chunk = resp.read(chunk_size)
                        if not chunk:
                            break
                        fh.write(chunk)
            size = os.path.getsize(part)
            if size != expected_size:
                raise IOError(f"size mismatch: got {size}, expected {expected_size}")
            os.replace(part, dest)
            return {"file": os.path.basename(dest), "status": "downloaded",
                    "bytes": size, "resumed_from": resumed_from,
                    "sha256": _sha256(dest)}
        except Exception as exc:  # network/size: back off, keep .part for resume
            last_error = exc
            if attempt < retries - 1:
                sleep(min(60, 2 ** attempt))
    raise IOError(f"download failed after {retries} attempts: {url}: {last_error}")


def download_release(release: str, dest_dir: str, opener=None,
                     max_files: int | None = None, dry_run: bool = False,
                     lister=None) -> dict:
    """Download (or plan) a full release into dest_dir/<release>/."""
    files = (lister or list_azure_files)(release, opener=opener) \
        if lister else list_azure_files(release, opener=opener)
    if max_files:
        files = files[:max_files]
    total = sum(f["size"] for f in files)
    plan = {"release": release, "files": len(files), "total_bytes": total,
            "dest": os.path.join(dest_dir, release), "dry_run": dry_run}
    if dry_run:
        plan["file_list"] = files
        return plan
    release_dir = os.path.join(dest_dir, release)
    os.makedirs(release_dir, exist_ok=True)
    state_path = os.path.join(release_dir, "download-state.json")
    state = {"release": release, "files": {}}
    if os.path.exists(state_path):
        with open(state_path) as fh:
            state = json.load(fh)
    results = []
    for entry in files:
        dest = os.path.join(release_dir, entry["name"])
        result = download_file(entry["url"], dest, entry["size"], opener=opener)
        state["files"][entry["name"]] = {**result, "expected_size": entry["size"]}
        with open(state_path, "w") as fh:
            json.dump(state, fh, indent=1)
        results.append(result)
    plan["results"] = results
    plan["state_file"] = state_path
    return plan
