#!/usr/bin/env python3
"""Build and govern Hero Rush card assets outside Git.

The repository keeps card metadata and compatibility images for the transition
period.  The long-term asset source and all derived variants live beside the
repository (``../assets`` by default), so new card sets do not keep expanding
Git history.  Derived objects are addressed by the SHA-256 of their source and
shared by every release that references the same image. Optional English
prints are read in place from original/en/<exact card.id>.<png|jpg|jpeg|webp>
or the local archive registered by import_english_faces.py.
Reviewed Chinese faces are read in place from a registered downloads manifest.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path, PureWindowsPath
from typing import Any, Iterable

try:
    from PIL import Image
except ImportError as exc:  # pragma: no cover - environment guidance
    raise SystemExit(
        "Pillow is required. Install scripts/requirements-card-sync.txt "
        "inside the project-local virtual environment."
    ) from exc


ROOT = Path(__file__).resolve().parent.parent
CARDS_FILE = ROOT / "public" / "cards.json"
LEGACY_IMAGE_DIR = ROOT / "public" / "cards"
DEFAULT_ASSET_ROOT = ROOT.parent / "assets"
SCHEMA_VERSION = 1
VARIANTS = {
    "thumbWebp": {"filename": "thumb-240.webp", "width": 240, "quality": 76, "max_bytes": 300_000},
    "boardWebp": {"filename": "board-480.webp", "width": 480, "quality": 82, "max_bytes": 900_000},
    "detailWebp": {"filename": "detail-960.webp", "width": 960, "quality": 88, "max_bytes": 2_500_000},
}
MAX_TOTAL_BYTES = 300 * 1024 * 1024
COMPACT_PROFILE = "webp-v2-70-74-77"
FRAMED_PROFILE = "webp-portrait-1-70-74-77"
COMPACT_QUALITY = {"thumbWebp": 70, "boardWebp": 74, "detailWebp": 77}


def object_key(source_hash: str, profile: str | None) -> str:
    if profile is None:
        return source_hash
    if profile not in (COMPACT_PROFILE, FRAMED_PROFILE) or not re.fullmatch(r"[0-9a-f]{64}", source_hash):
        raise RuntimeError("invalid object profile or source hash")
    return sha256_bytes(f"{profile}:{source_hash}".encode("ascii"))
SUPPORTED_SOURCE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def sha256_bytes(value: bytes) -> str:
    return hashlib.sha256(value).hexdigest()


def check_component(name: str) -> None:
    # Card IDs can contain Unicode (including full-width parentheses). They
    # must still be single, unambiguous filenames on both Windows and Linux.
    if (not name or name != name.strip() or name.endswith(".")
            or re.search(r'[<>:"/\\|?*\x00-\x1f]', name) or PureWindowsPath(name).is_reserved()):
        raise RuntimeError(f"unsafe asset path component: {name!r}")


def child(parent: Path, name: str) -> Path:
    check_component(name)
    path = parent / name
    if path.is_symlink() or (hasattr(path, "is_junction") and path.is_junction()):
        raise RuntimeError(f"asset path must not be a link or junction: {path}")
    return path


def read_database() -> tuple[dict[str, Any], list[dict[str, Any]]]:
    document = json.loads(CARDS_FILE.read_text(encoding="utf-8"))
    cards = document.get("cards")
    if not isinstance(cards, list) or not cards:
        raise RuntimeError("public/cards.json has no cards array")
    ids = [str(card.get("id") or "") for card in cards]
    if "" in ids or len(ids) != len({name.casefold() for name in ids}):
        raise RuntimeError("card ids must be present and unique")
    for card_id in ids:
        check_component(card_id)
    return document, cards


def assert_external_root(asset_root: Path, allow_c_drive: bool) -> Path:
    resolved = asset_root.resolve()
    if not allow_c_drive and resolved.drive.upper() == "C:":
        raise RuntimeError("card asset root must not be on C drive")
    if resolved == ROOT.resolve() or ROOT.resolve() in resolved.parents:
        raise RuntimeError("card asset root must be outside the Git working tree")
    return resolved


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    destination = child(path.parent, path.name)
    with tempfile.TemporaryDirectory(dir=path.parent) as staging:
        temporary = Path(staging) / path.name
        temporary.write_bytes(data)
        temporary.replace(destination)


def atomic_json(path: Path, value: Any) -> None:
    atomic_write(
        path,
        (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8"),
    )


def referenced_filename(card: dict[str, Any]) -> str:
    image_url = str(card.get("image_url") or "")
    relative = image_url.split("?", 1)[0]
    filename = relative.removeprefix("/cards/") if relative.startswith("/") else relative.removeprefix("cards/")
    check_component(filename)
    if not filename or Path(filename).suffix.lower() not in SUPPORTED_SOURCE_EXTENSIONS:
        raise RuntimeError(f"unsupported image_url for {card.get('id')}: {image_url}")
    return filename


def locate_source(source_dir: Path, card: dict[str, Any]) -> Path:
    filename = referenced_filename(card)
    exact = child(source_dir, filename)
    if exact.is_file():
        return exact
    stem = Path(filename).stem
    matches = [
        path
        for extension in sorted(SUPPORTED_SOURCE_EXTENSIONS)
        if (path := child(source_dir, f"{stem}{extension}")).is_file()
    ]
    if len(matches) != 1:
        raise RuntimeError(
            f"expected one archived source for {card['id']}, found {len(matches)}"
        )
    return matches[0]


def flat_english_sources(source_dir: Path, card_ids: set[str]) -> dict[str, Path]:
    directory = child(source_dir, "en")
    sources: dict[str, Path] = {}
    if not directory.exists():
        return sources
    if not directory.is_dir():
        raise RuntimeError(f"expected an English source directory: {directory}")
    # Enumerate once: filesystem lookups on Windows alone cannot enforce
    # exact print ID case and would hide ambiguous alternate extensions.
    for path in directory.iterdir():
        if path.suffix.lower() not in SUPPORTED_SOURCE_EXTENSIONS:
            continue
        card_id = path.stem
        if not child(directory, path.name).is_file() or card_id not in card_ids:
            raise RuntimeError(f"expected an exact local card id for English source: {path.name}")
        if card_id in sources:
            raise RuntimeError(f"duplicate English sources for {card_id}: {sources[card_id].name}, {path.name}")
        sources[card_id] = path
    return sources


def archive_image(folder: Path, relative: str) -> Path:
    parts = relative.split("/")
    if len(parts) != 3 or parts[0] != "images" or not parts[2].endswith(".png"):
        raise RuntimeError(f"invalid archive image path: {relative}")
    return child(child(child(folder, "images"), parts[1]), parts[2])


def english_sources(source_dir: Path, card_ids: set[str]) -> dict[str, Path]:
    sources = flat_english_sources(source_dir, card_ids)
    index_path = child(source_dir, "english-archive.json")
    if not index_path.exists():
        return sources
    index = json.loads(index_path.read_text(encoding="utf-8"))
    folder = child(child(source_dir.parent.parent, "downloads"), index["folder"])
    if index["schema"] != 1 or sha256_bytes(child(folder, "manifest.json").read_bytes()) != index["manifestHash"]:
        raise RuntimeError("English archive changed, review and re-register it before building")
    for card_id, record in index["files"].items():
        if card_id not in card_ids or card_id in sources:
            raise RuntimeError(f"unknown or duplicate English archive print: {card_id}")
        path = archive_image(folder, record["file"])
        if sha256_bytes(path.read_bytes()) != record["sha256"]:
            raise RuntimeError(f"English archive image changed for {card_id}")
        sources[card_id] = path
    return sources


def pinned_english_face(asset_root: Path, card: dict[str, Any]) -> Path:
    card_id = card["id"]
    if card.get("image_url") or not re.fullmatch(r"[A-Z]{2}\d{2}-\d{3}-[A-Z]+(?:-v\d+)?", card_id):
        raise RuntimeError(f"invalid pinned print: {card_id}")
    folder = child(child(asset_root.parent, "downloads"), "en-official-20261227")
    path = archive_image(folder, f"images/{card_id[:4]}/{card_id}.png")
    if sha256_bytes(path.read_bytes()) != card["archiveFace"]:
        raise RuntimeError(f"English original changed for {card_id}")
    return path


def chinese_archive_records(
    folder: Path, raw: bytes, cards: list[dict[str, Any]]
) -> dict[str, dict[str, Any]]:
    manifest = json.loads(raw)
    rows, pending, counts = manifest["images"], manifest["pending"], manifest["counts"]
    if (manifest["schema"] != 1 or manifest["source"]["language"] != "zh-CN" or not rows
            or len(rows) != counts["images_ready_for_precheck"]
            or len(pending) != counts["pending_prints"]
            or len(rows) + len(pending) != counts["prints_archived"]):
        raise RuntimeError("Expected a complete reviewed Chinese archive manifest")
    pinned = {card["id"]: card for card in cards if card.get("archiveFace")}
    pending_ids = {row["print_id"] for row in pending}
    if (len(pending_ids) != len(pending) or not pending_ids <= pinned.keys()
            or any(row["status"] != "pending-verification" for row in pending)):
        raise RuntimeError("Invalid pending Chinese archive entries")
    sources = {}
    for row in rows:
        card_id = row["print_id"]
        card = pinned.get(card_id)
        series = card_id[:4]
        if (not card or card_id in sources or card_id in pending_ids
                or row["status"] != "ready" or row["card_no"] != card["card_no"]
                or row["rarity"] != card["rarity_code"] or row["zh_rarity"] != card["rarity_code"]
                or row["series"] != series or row["file"] != f"images/{series}/{card_id}.png"
                or not re.fullmatch(r"[0-9a-f]{64}", row["sha256"])
                or any(type(row[key]) is not int or row[key] <= 0 for key in ("width", "height", "bytes"))):
            raise RuntimeError(f"Invalid or duplicate Chinese archive print: {card_id}")
        sources[card_id] = {**row, "path": archive_image(folder, row["file"])}
    if sum(row["bytes"] for row in sources.values()) != counts["bytes_ready"]:
        raise RuntimeError("Chinese archive byte count does not match its ready entries")
    return sources


def verify_chinese_source(record: dict[str, Any], data: bytes, digest: str) -> None:
    if len(data) != record["bytes"] or digest != record["sha256"]:
        raise RuntimeError(f"Chinese archive checksum mismatch: {record['print_id']}")
    with Image.open(BytesIO(data)) as image:
        if image.format != "PNG" or image.size != (record["width"], record["height"]):
            raise RuntimeError(f"Chinese archive image format or dimensions mismatch: {record['print_id']}")


def register_chinese_archive(asset_root: Path, folder: Path, apply: bool) -> dict[str, int]:
    expected = child(child(asset_root.parent, "downloads"), folder.name)
    if Path(os.path.abspath(folder)) != expected or not expected.is_dir():
        raise RuntimeError("Choose a local Chinese archive directly under the sibling downloads directory")
    raw = child(expected, "manifest.json").read_bytes()
    _, cards = read_database()
    sources = chinese_archive_records(expected, raw, cards)
    for record in sources.values():
        data = record["path"].read_bytes()
        verify_chinese_source(record, data, sha256_bytes(data))
        inspect_source(data, record["print_id"])
    index = {"schema": 1, "folder": folder.name, "manifestHash": sha256_bytes(raw)}
    path = child(child(asset_root, "original"), "chinese-archive.json")
    if path.exists() and json.loads(path.read_bytes()) != index:
        raise RuntimeError("Review the existing Chinese archive registration before replacing it")
    if apply and not path.exists():
        atomic_json(path, index)
    return {"ready": len(sources), "registered": len(sources) if apply else 0}


def chinese_sources(asset_root: Path, cards: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    index_path = child(child(asset_root, "original"), "chinese-archive.json")
    if not index_path.exists():
        return {}
    index = json.loads(index_path.read_bytes())
    folder = child(child(asset_root.parent, "downloads"), index["folder"])
    raw = child(folder, "manifest.json").read_bytes()
    if index["schema"] != 1 or sha256_bytes(raw) != index["manifestHash"]:
        raise RuntimeError("Chinese archive changed, review its registration before building")
    return chinese_archive_records(folder, raw, cards)


def archive_sources(asset_root: Path) -> dict[str, int]:
    _, cards = read_database()
    archive_dir = child(asset_root, "original")
    archive_dir.mkdir(parents=True, exist_ok=True)
    copied = retained = 0
    referenced: set[str] = set()
    for card in cards:
        if card.get("archiveFace"):
            pinned_english_face(asset_root, card)
            retained += 1
            continue
        filename = referenced_filename(card)
        referenced.add(filename.lower())
        source = child(LEGACY_IMAGE_DIR, filename)
        if not source.is_file():
            raise RuntimeError(f"legacy source is missing: {source}")
        destination = child(archive_dir, filename)
        source_bytes = source.read_bytes()
        if destination.is_file() and sha256_bytes(destination.read_bytes()) == sha256_bytes(source_bytes):
            retained += 1
            continue
        atomic_write(destination, source_bytes)
        copied += 1

    archived = [
        path for path in archive_dir.iterdir()
        if path.is_file() and path.suffix.lower() in SUPPORTED_SOURCE_EXTENSIONS
    ]
    unreferenced = [path.name for path in archived if path.name.lower() not in referenced]
    result = {
        "referenced": len(cards),
        "copied": copied,
        "retained": retained,
        "unreferenced": len(unreferenced),
    }
    print(
        "Archive complete: "
        f"referenced={len(cards)} copied={copied} retained={retained} "
        f"unreferenced={len(unreferenced)} root={archive_dir}"
    )
    if unreferenced:
        print("Archive-only files retained (never auto-deleted): " + ", ".join(unreferenced[:20]))
    return result


def portrait_box(image: Image.Image) -> tuple[int, int, int, int]:
    # Retain rounded corners. Ignore isolated nearly transparent edge pixels.
    if "A" not in image.getbands() and "transparency" not in image.info:
        return (0, 0, *image.size)
    alpha = image.convert("RGBA").getchannel("A") if "A" not in image.getbands() else image.getchannel("A")
    box = alpha.point(lambda v: 255 if v >= 128 else 0).getbbox()
    if not box:
        raise RuntimeError("empty card face")
    return box


def encode_variant(source: bytes, width: int, quality: int, framed: bool = False) -> bytes:
    with Image.open(BytesIO(source)) as image:
        rgba = image.convert("RGBA")
        if framed:
            rgba = rgba.crop(portrait_box(rgba))
            if rgba.width > rgba.height:
                rgba = rgba.transpose(Image.Transpose.ROTATE_90)
        target_width = min(width, rgba.width)
        target_height = max(1, round(target_width * (1041 / 746 if framed else rgba.height / rgba.width)))
        if (target_width, target_height) != rgba.size:
            rgba = rgba.convert("RGBa").resize(
                (target_width, target_height), Image.Resampling.LANCZOS
            ).convert("RGBA")
        output = BytesIO()
        rgba.save(
            output,
            format="WEBP",
            quality=quality,
            method=6,
            exact=True,
        )
        return output.getvalue()


def inspect_source(source: bytes, card_id: str) -> tuple[int, int]:
    with Image.open(BytesIO(source)) as image:
        image.verify()
    with Image.open(BytesIO(source)) as image:
        if not image.width or not image.height:
            raise RuntimeError(f"invalid dimensions for {card_id}")
        return image.width, image.height


def object_relative(hash_value: str, filename: str) -> str:
    return f"objects/{hash_value[:2]}/{hash_value}/{filename}"


def ensure_object(store_root: Path, source: bytes, source_hash: str, profile: str | None = None) -> dict[str, int]:
    if sha256_bytes(source) != source_hash:
        raise RuntimeError(f"source changed during build: {source_hash}")
    source_hash = object_key(source_hash, profile)
    objects = child(store_root, "objects")
    object_dir = child(child(objects, source_hash[:2]), source_hash)
    sizes: dict[str, int] = {}
    complete = True
    for name, config in VARIANTS.items():
        path = child(object_dir, str(config["filename"]))
        if not path.is_file() or path.stat().st_size <= 0:
            complete = False
            break
        sizes[name] = path.stat().st_size
    if complete:
        return sizes
    if object_dir.exists():
        raise RuntimeError(f"incomplete immutable object: {source_hash}")

    object_dir.parent.mkdir(parents=True, exist_ok=True)
    temporary = Path(
        tempfile.mkdtemp(prefix=f".{source_hash[:12]}-", dir=object_dir.parent)
    )
    try:
        sizes = {}
        for name, config in VARIANTS.items():
            quality = COMPACT_QUALITY[name] if profile else int(config["quality"])
            encoded = encode_variant(source, int(config["width"]), quality, profile == FRAMED_PROFILE)
            if len(encoded) > int(config["max_bytes"]):
                raise RuntimeError(
                    f"{source_hash}:{name} is {len(encoded)} bytes, "
                    f"above {config['max_bytes']}"
                )
            (temporary / str(config["filename"])).write_bytes(encoded)
            sizes[name] = len(encoded)
        if object_dir.exists():
            shutil.rmtree(temporary)
        else:
            temporary.replace(object_dir)
    finally:
        if temporary.exists():
            shutil.rmtree(temporary)
    return sizes


def english_face_count(entries: dict) -> int:
    return sum(entry.get("primaryLanguage") == "en" or "en" in entry.get("localized", {}) for entry in entries.values())


def manifest_faces(entries: dict[str, Any]) -> Iterable[tuple[str, dict[str, Any], dict[str, str]]]:
    """Yield the version key, metadata and resolver paths of each print."""
    for card_id, entry in entries.items():
        check_component(card_id)
        if not isinstance(entry, dict) or entry.get("cardId") != card_id:
            raise RuntimeError(f"{card_id}: invalid card entry")
        yield card_id, entry, entry.get("variants", {})
        if "localized" not in entry and "localizedMetadata" not in entry:
            continue
        variants, metadata = entry.get("localized"), entry.get("localizedMetadata")
        if (not isinstance(variants, dict) or set(variants) != {"en"}
                or not isinstance(metadata, dict) or set(metadata) != {"en"}
                or not isinstance(metadata["en"], dict)):
            raise RuntimeError(f"{card_id}: expected matching English variants and metadata")
        yield f"{card_id}:en", metadata["en"], variants["en"]


def version_and_hashes(entries: dict[str, Any]) -> tuple[str, set[str]]:
    rows: list[str] = []
    hashes: set[str] = set()
    for key, metadata, variants in manifest_faces(entries):
        content_hash = metadata.get("contentHash")
        if not isinstance(content_hash, str) or not re.fullmatch("[0-9a-f]{64}", content_hash):
            raise RuntimeError(f"{key}: invalid content hash")
        if "encoding" in metadata or "sourceHash" in metadata:
            if metadata.get("encoding") not in (COMPACT_PROFILE, FRAMED_PROFILE) or object_key(
                str(metadata.get("sourceHash")), metadata["encoding"]
            ) != content_hash:
                raise RuntimeError(f"{key}: inconsistent object fingerprint")
        if variants != variant_paths(content_hash):
            raise RuntimeError(f"{key}: non-canonical variant paths")
        rows.append(f"{key}:{content_hash}")
        hashes.add(content_hash)
    return sha256_bytes("\n".join(sorted(rows)).encode("utf-8")), hashes


def variant_paths(content_hash: str) -> dict[str, str]:
    return {
        name: object_relative(content_hash, str(config["filename"]))
        for name, config in VARIANTS.items()
    }


def build_release(asset_root: Path, max_total_bytes: int, concurrency: int,
                  profile: str | None = None, *, stage_only: bool = False) -> dict[str, Any]:
    document, cards = read_database()
    source_dir = child(asset_root, "original")
    store_root = child(asset_root, "store")
    releases_root = child(asset_root, "releases")
    current_root = child(asset_root, "current")
    english = english_sources(source_dir, {str(card["id"]) for card in cards})
    chinese = chinese_sources(asset_root, cards)
    entries: dict[str, Any] = {}
    object_sources: dict[str, tuple[Path, str | None]] = {}

    def prepare(source_path: Path, key: str, chinese_record: dict[str, Any] | None = None) -> dict[str, Any]:
        source = source_path.read_bytes()
        source_hash = sha256_bytes(source)
        if chinese_record is not None:
            verify_chinese_source(chinese_record, source, source_hash)
        width, height = inspect_source(source, key)
        encoding = profile
        if profile == COMPACT_PROFILE:
            with Image.open(BytesIO(source)) as image:
                left, top, right, bottom = portrait_box(image)
            if (left, top, right, bottom) != (0, 0, width, height) or width > height:
                width, height = sorted((right - left, bottom - top))
                encoding = FRAMED_PROFILE
        object_sources.setdefault(source_hash, (source_path, encoding))
        return {"contentHash": object_key(source_hash, encoding), "width": width, "height": height,
                **({"sourceHash": source_hash, "encoding": encoding} if encoding else {})}

    for card in cards:
        card_id = str(card["id"])
        pinned = card.get("archiveFace")
        reviewed = chinese.get(card_id)
        if reviewed:
            primary = prepare(reviewed["path"], card_id, reviewed)
        else:
            primary_path = pinned_english_face(asset_root, card) if pinned else locate_source(source_dir, card)
            primary = prepare(primary_path, card_id)
        entries[card_id] = {
            "cardId": card_id,
            "cardNo": str(card.get("card_no") or ""),
            **primary,
            "legacyUrl": str(card.get("image_url") or ""),
            "variants": variant_paths(primary["contentHash"]),
        }
        if pinned and not reviewed:
            entries[card_id]["primaryLanguage"] = "en"
        elif pinned or card_id in english:
            english_path = pinned_english_face(asset_root, card) if pinned else english[card_id]
            localized = prepare(english_path, f"{card_id}:en")
            entries[card_id]["localized"] = {"en": variant_paths(localized["contentHash"])}
            entries[card_id]["localizedMetadata"] = {"en": localized}

    sizes_by_hash: dict[str, dict[str, int]] = {}
    completed = 0

    def build_object(item: tuple[str, tuple[Path, str | None]]) -> tuple[str, dict[str, int]]:
        source_hash, (source_path, encoding) = item
        return object_key(source_hash, encoding), ensure_object(store_root, source_path.read_bytes(), source_hash, encoding)

    with ThreadPoolExecutor(max_workers=max(1, min(12, concurrency))) as executor:
        futures = [executor.submit(build_object, item) for item in object_sources.items()]
        for future in as_completed(futures):
            source_hash, sizes = future.result()
            sizes_by_hash[source_hash] = sizes
            completed += 1
            if completed % 25 == 0 or completed == len(futures):
                print(f"Built {completed}/{len(futures)} unique image objects", flush=True)

    for _, metadata, _ in manifest_faces(entries):
        metadata["bytes"] = sizes_by_hash[metadata["contentHash"]]
    asset_version, objects = version_and_hashes(entries)
    total_bytes = sum(sum(sizes.values()) for sizes in sizes_by_hash.values())
    if total_bytes > max_total_bytes:
        raise RuntimeError(
            f"derived object total {total_bytes} exceeds gate {max_total_bytes}"
        )
    catalog_version = str(document.get("generated_at") or utc_now())[:10].replace("-", "")
    manifest = {
        "schemaVersion": SCHEMA_VERSION,
        "catalogVersion": catalog_version,
        "assetVersion": asset_version,
        "generatedAt": utc_now(),
        "basePath": "/card-assets",
        "cdnBaseUrl": "",
        "complete": True,
        "cardCount": len(entries),
        "objectCount": len(objects),
        "totalBytes": total_bytes,
        "immutableCacheControl": "public, max-age=31536000, immutable",
        "manifestCacheControl": "public, max-age=300, must-revalidate",
        "cards": entries,
        "missing": [],
    }
    preload = {
        "assetVersion": asset_version,
        "generatedAt": manifest["generatedAt"],
        "entries": [
            {"cardId": card_id, "url": f"/card-assets/{entry['variants']['thumbWebp']}"}
            for card_id, entry in list(entries.items())[:30]
        ],
    }

    release_root = child(releases_root, asset_version)
    release_root.mkdir(parents=True, exist_ok=True)
    atomic_json(release_root / "card-assets.manifest.json", manifest)
    atomic_json(release_root / "card-assets.preload.json", preload)
    if stage_only:
        print(f"Staged {asset_version} bytes={total_bytes} without changing current")
        return manifest
    audit_release(asset_root, release_root / "card-assets.manifest.json")
    current_root.mkdir(parents=True, exist_ok=True)
    atomic_json(current_root / "card-assets.manifest.json", manifest)
    atomic_json(current_root / "card-assets.preload.json", preload)
    atomic_json(
        asset_root / "current.json",
        {"schemaVersion": 1, "assetVersion": asset_version, "release": str(release_root)},
    )
    english_count = english_face_count(entries)
    print(
        f"Release built: cards={len(entries)} english={english_count} missingEnglish={len(entries) - english_count} objects={len(objects)} "
        f"bytes={total_bytes} version={asset_version}"
    )
    return manifest


def safe_object_path(store_root: Path, relative: str) -> Path:
    full = store_root
    for part in relative.split("/"):
        full = child(full, part)
    return full


def read_manifest(path: Path) -> dict[str, Any]:
    def unique_keys(items: list[tuple[str, Any]]) -> dict[str, Any]:
        obj = dict(items)
        if len(obj) != len(items):
            raise RuntimeError(f"duplicate key in manifest: {path}")
        return obj

    manifest = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_keys)
    if (not isinstance(manifest, dict) or manifest.get("schemaVersion") != SCHEMA_VERSION
            or manifest.get("complete") is not True or not isinstance(manifest.get("cards"), dict)
            or not manifest["cards"] or len(manifest["cards"]) != manifest.get("cardCount")):
        raise RuntimeError(f"invalid or incomplete asset manifest: {path}")
    return manifest


def audit_release(asset_root: Path, manifest_path: Path | None = None) -> dict[str, Any]:
    _, cards = read_database()
    path = manifest_path or child(child(asset_root, "current"), "card-assets.manifest.json")
    manifest = read_manifest(path)
    store_root = child(asset_root, "store")
    failures: list[str] = []
    expected_ids = {str(card["id"]) for card in cards}
    entries = manifest["cards"]
    if set(entries) != expected_ids:
        failures.append("manifest card ids do not match public/cards.json")
    chinese = chinese_sources(asset_root, cards)
    for card in cards:
        entry = entries.get(card["id"], {})
        if not card.get("archiveFace"):
            continue
        if entry.get("primaryLanguage") == "en":
            english = entry
        else:
            english = entry.get("localizedMetadata", {}).get("en", {})
            reviewed = chinese.get(card["id"])
            if not reviewed or entry.get("sourceHash", entry.get("contentHash")) != reviewed["sha256"]:
                failures.append(f"{card['id']}: wrong Chinese original")
        if english.get("sourceHash", english.get("contentHash")) != card["archiveFace"]:
            failures.append(f"{card['id']}: wrong English original")

    calculated_version, _ = version_and_hashes(entries)
    unique_objects: dict[str, dict[str, int]] = {}
    for card_id, entry, variants in manifest_faces(entries):
        content_hash = entry["contentHash"]
        width, height = entry.get("width"), entry.get("height")
        if not all(type(value) is int and value > 0 for value in (width, height)):
            failures.append(f"{card_id}: invalid source dimensions")
            continue
        measured: dict[str, int] = {}
        for name, config in VARIANTS.items():
            full = safe_object_path(store_root, variants[name])
            if not full.is_file() or full.stat().st_size <= 0:
                failures.append(f"{card_id}:{name}: missing or empty")
                continue
            size = full.stat().st_size
            if size > int(config["max_bytes"]):
                failures.append(f"{card_id}:{name}: size gate exceeded")
            try:
                with Image.open(full) as image:
                    image.verify()
                with Image.open(full) as image:
                    target = min(width, int(config["width"]))
                    ratio = 1041 / 746 if entry.get("encoding") == FRAMED_PROFILE else height / width
                    if image.format != "WEBP" or image.size != (target, max(1, round(target * ratio))):
                        failures.append(f"{card_id}:{name}: invalid format or dimensions")
                    elif entry.get("encoding") and (image.width > image.height or
                            portrait_box(image) != (0, 0, *image.size)):
                        failures.append(f"{card_id}:{name}: untrimmed card or wrong orientation")
            except Exception as exc:  # noqa: BLE001 - audit should aggregate failures
                failures.append(f"{card_id}:{name}: decode failed ({exc})")
            measured[name] = size
        if measured != entry.get("bytes"):
            failures.append(f"{card_id}: variant size mismatch")
        unique_objects[content_hash] = measured

    if calculated_version != manifest.get("assetVersion"):
        failures.append("assetVersion does not match card content hashes")
    total_bytes = sum(sum(sizes.values()) for sizes in unique_objects.values())
    if total_bytes != manifest.get("totalBytes"):
        failures.append("totalBytes does not match unique derived objects")
    if total_bytes > MAX_TOTAL_BYTES:
        failures.append("derived object total exceeds global gate")
    if manifest.get("objectCount") != len(unique_objects):
        failures.append("objectCount mismatch")

    if failures:
        print("Asset release audit failed:")
        for failure in failures[:100]:
            print(f"- {failure}")
        raise RuntimeError(f"asset release audit failed with {len(failures)} issue(s)")
    english_count = english_face_count(entries)
    result = {
        "cards": len(entries),
        "english": english_count,
        "missingEnglish": len(entries) - english_count,
        "objects": len(unique_objects),
        "bytes": total_bytes,
        "assetVersion": calculated_version,
    }
    print(
        f"Asset release audit passed: cards={len(entries)} english={english_count} "
        f"missingEnglish={len(entries) - english_count} objects={len(unique_objects)} "
        f"bytes={total_bytes} version={calculated_version}"
    )
    return result


def referenced_hashes(manifest_paths: Iterable[Path]) -> set[str]:
    hashes: set[str] = set()
    for path in manifest_paths:
        manifest = read_manifest(path)
        version, live = version_and_hashes(manifest["cards"])
        if version != manifest.get("assetVersion") or len(live) != manifest.get("objectCount"):
            raise RuntimeError(f"cannot prune against inconsistent manifest: {path}")
        hashes.update(live)
    return hashes


def prune_releases(asset_root: Path, keep: int, apply: bool) -> dict[str, int]:
    releases_root = child(asset_root, "releases")
    releases = sorted(
        [child(releases_root, path.name) for path in releases_root.iterdir()
         if re.fullmatch("[0-9a-f]{64}", path.name) and path.is_dir()],
        key=lambda path: path.stat().st_mtime,
        reverse=True,
    ) if releases_root.is_dir() else []
    kept = releases[: max(1, keep)]
    removed_releases = releases[max(1, keep):]
    manifests = [child(path, "card-assets.manifest.json") for path in kept]
    current = child(child(asset_root, "current"), "card-assets.manifest.json")
    if current.exists() or apply:
        manifests.append(current)
    live_hashes = referenced_hashes(manifests)
    object_root = child(child(asset_root, "store"), "objects")
    prefixes = [
        child(object_root, path.name) for path in object_root.iterdir()
        if re.fullmatch("[0-9a-f]{2}", path.name) and path.is_dir()
    ] if object_root.is_dir() else []
    stale_objects = [
        child(prefix, path.name)
        for prefix in prefixes for path in prefix.iterdir()
        if re.fullmatch("[0-9a-f]{64}", path.name) and path.name.startswith(prefix.name)
        and path.name not in live_hashes and path.is_dir()
    ]
    stale_bytes = sum(
        file.stat().st_size for directory in stale_objects for file in directory.rglob("*") if file.is_file()
    )
    print(
        f"Prune {'apply' if apply else 'dry-run'}: keep_releases={len(kept)} "
        f"remove_releases={len(removed_releases)} stale_objects={len(stale_objects)} "
        f"reclaim_bytes={stale_bytes}"
    )
    if apply:
        for path in removed_releases:
            shutil.rmtree(path)
        for path in stale_objects:
            shutil.rmtree(path)
        for prefix in prefixes:
            if not any(prefix.iterdir()):
                prefix.rmdir()
    return {
        "kept_releases": len(kept),
        "removed_releases": len(removed_releases),
        "stale_objects": len(stale_objects),
        "reclaim_bytes": stale_bytes,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--asset-root",
        type=Path,
        default=Path(os.environ.get("HERO_RUSH_ASSET_ROOT", DEFAULT_ASSET_ROOT)),
    )
    parser.add_argument("--allow-c-drive", action="store_true", help=argparse.SUPPRESS)
    subparsers = parser.add_subparsers(dest="command", required=True)
    subparsers.add_parser("archive", help="copy currently referenced compatibility images into the external archive")
    chinese_parser = subparsers.add_parser("register-chinese", help="check a reviewed Chinese archive in place")
    chinese_parser.add_argument("folder", type=Path)
    chinese_parser.add_argument("--apply", action="store_true", help="register the checked archive without copying images")
    build_parser = subparsers.add_parser("build", help="build a content-addressed derived release")
    build_parser.add_argument("--max-total-bytes", type=int, default=MAX_TOTAL_BYTES)
    build_parser.add_argument("--concurrency", type=int, default=min(8, os.cpu_count() or 4))
    build_parser.add_argument("--legacy-encoding", action="store_true", help="reproduce the original v1 URLs")
    build_parser.add_argument("--stage-only", action="store_true", help="build without switching current")
    audit_parser = subparsers.add_parser("audit", help="audit the current or selected release")
    audit_parser.add_argument("--manifest", type=Path)
    prune_parser = subparsers.add_parser("prune", help="remove unreferenced derived objects, never originals")
    prune_parser.add_argument("--keep", type=int, default=3)
    prune_parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    asset_root = assert_external_root(args.asset_root, args.allow_c_drive)
    if args.command == "archive":
        archive_sources(asset_root)
    elif args.command == "register-chinese":
        print(register_chinese_archive(asset_root, args.folder, args.apply))
    elif args.command == "build":
        build_release(asset_root, args.max_total_bytes, args.concurrency,
                      None if args.legacy_encoding else COMPACT_PROFILE, stage_only=args.stage_only)
    elif args.command == "audit":
        audit_release(asset_root, args.manifest)
    elif args.command == "prune":
        prune_releases(asset_root, args.keep, args.apply)
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:  # noqa: BLE001 - CLI must provide a concise failure
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
