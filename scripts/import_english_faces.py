"""Validate a local set of user-provided English faces and add missing prints only."""
import argparse
import json
import os
import re
from collections import Counter
from pathlib import Path
from io import BytesIO
from PIL import Image, ImageChops, ImageStat

if __package__:
    from . import card_asset_release as assets
else:
    import card_asset_release as assets


# These cross-rarity and variant decisions apply only to the reviewed snapshot.
# The manifest digest pins every filename, variant number and image SHA-256.
REVIEWED_MANIFEST = "e67ed7625bf5f82e90d29bf4b379fb24bb6dcfe616b5d665c3b8403f856f98fb"
REVIEWED_VARIANTS = {
    ("SP01-021", "HR"): ("SP01-021-HRG", "SP01-021-HRS"),
    ("SP01-022", "HR"): ("SP01-022-HRG", "SP01-022-HRS"),
    ("SP01-063", "HR"): ("SP01-063-HRG", "SP01-063-HRS"),
    ("TB01-001", "TR"): ("TB01-001（金）-TR", "TB01-001（银）-TR", "TB01-001-TR"),
}


def match_print(row: dict, ids: set[str], counts: Counter, reviewed: bool) -> tuple[str, str]:
    number, rarity = row["card_no"], row["rarity"]
    key = (number, rarity)
    if reviewed and key in REVIEWED_VARIANTS:
        return REVIEWED_VARIANTS[key][row["variant"] - 1], "variant"
    exact = f"{number}-{rarity}"
    if exact in ids:
        if counts[key] != 1:
            raise RuntimeError(f"Ambiguous English print: {exact}")
        return exact, "exact"
    if reviewed and rarity == "C" and re.fullmatch(r"BP01-1(?:2[1-9]|[34]\d|50)|SD0[1-4]-019|SP01-(?:08[1-9]|09\d|100)", number):
        return f"{number}-U", "C/U"
    if reviewed and rarity == "ER" and re.fullmatch(r"EB01-00[4-9]", number):
        return f"{number}-PR", "ER/PR"
    return "", "unused"


def art_sample(image: Image.Image) -> Image.Image:
    # Exclude the frame and translated text for comparison only.
    return image.crop(image.getbbox()).convert("RGB").resize((84, 120)).crop((10, 12, 74, 64))


def verify_print(row: dict, card: dict, data: bytes, original: Path) -> None:
    if card["card_type"] == 1:
        fields = (str(card["cost"]), str(card["power"]), str(card["r"]),
                  {"红": "Red", "黄": "Yellow", "蓝": "Blue", "绿": "Green"}[card["attribute_name"]])
        valid = row["card_type"] == "character" and fields == tuple(
            row[key].strip() for key in ("level", "power", "attack_range", "attribute"))
    else:
        valid = card["card_type"] == 2 and row["card_type"] == "impact" and row["name"].strip() == "RUSH POINT"
    if not valid or card["card_no"].split("（")[0] != row["card_no"]:
        raise RuntimeError(f"English metadata mismatch: {card['id']}")
    with Image.open(BytesIO(data)) as image, Image.open(assets.locate_source(original, card)) as local:
        if image.format != "PNG" or image.size != (row["width"], row["height"]) or image.width >= image.height:
            raise RuntimeError(f"Invalid English face: {card['id']}")
        difference = ImageStat.Stat(ImageChops.difference(art_sample(image), art_sample(local)))
        if sum(difference.mean) / 3 > 35:
            raise RuntimeError(f"Review differing English artwork: {card['id']}")


def register_archive(folder: Path, root: Path, apply: bool = False) -> dict:
    """Read the local archive in place. Never copy originals or follow manifest URLs."""
    expected = assets.child(assets.child(root.parent, "downloads"), folder.name)
    if Path(os.path.abspath(folder)) != expected or not expected.is_dir():
        raise RuntimeError("Choose a local archive directly under the sibling downloads directory")
    raw = assets.child(expected, "manifest.json").read_bytes()
    digest = assets.sha256_bytes(raw)
    manifest = json.loads(raw)
    rows = manifest["images"]
    if (manifest["schema"] != 1 or manifest["source"]["language"] != "en" or
            not rows or len(rows) != manifest["counts"]["images"]):
        raise RuntimeError("Expected a complete English archive manifest")
    _, cards = assets.read_database()
    # Pinned English originals already supply their own primary face. They have
    # no Chinese file to compare against and must never get a duplicate entry.
    pinned = {card["id"]: card for card in cards if card.get("archiveFace")}
    for card in pinned.values():
        assets.pinned_english_face(root, card)
    by_id = {card["id"]: card for card in cards if card["id"] not in pinned}
    ids = set(by_id)
    original = assets.child(root, "original")
    existing = assets.flat_english_sources(original, ids)
    counts = Counter((row["card_no"], row["rarity"]) for row in rows)
    stats = Counter()
    files = {}
    for row in rows:
        suffix = f"-v{row['variant']}" if row["variant"] else ""
        if row["file"] != f"images/{row['series']}/{row['card_no']}-{row['rarity']}{suffix}.png":
            raise RuntimeError(f"Unexpected archive filename: {row['file']}")
        data = assets.archive_image(expected, row["file"]).read_bytes()
        if len(data) != row["bytes"] or assets.sha256_bytes(data) != row["sha256"]:
            raise RuntimeError(f"Archive checksum mismatch: {row['file']}")
        card_id, kind = match_print(row, ids, counts, digest == REVIEWED_MANIFEST)
        stats[kind] += 1
        if not card_id:
            continue
        if card_id not in ids or card_id in existing or card_id in files:
            raise RuntimeError(f"Unknown or duplicate archive print: {card_id}")
        verify_print(row, by_id[card_id], data, original)
        files[card_id] = {"file": row["file"], "sha256": row["sha256"]}
    if not files:
        raise RuntimeError("No matching English faces")
    index = {"schema": 1, "folder": folder.name, "manifestHash": digest, "files": files}
    path = assets.child(original, "english-archive.json")
    if path.exists() and json.loads(path.read_bytes()) != index:
        raise RuntimeError("Review existing English archive before replacing it")
    if apply and not path.exists():
        assets.atomic_json(path, index)
    return {**stats, "registered": len(files), "pinned": len(pinned), "missing": sorted(ids - files.keys() - existing.keys()),
            "applied": apply}


def import_faces(folder: Path, root: Path, apply: bool = False) -> dict:
    _, cards = assets.read_database()
    ids = {card["id"] for card in cards}
    original = assets.child(root, "original")
    destination = assets.child(original, "en")
    existing = assets.english_sources(original, ids)
    seen = set()
    pending = {}
    unchanged = 0
    if not folder.is_dir() or folder.is_symlink() or (hasattr(folder, "is_junction") and folder.is_junction()):
        raise RuntimeError("Choose a local folder of original images")
    for item in sorted(folder.iterdir()):
        suffix = item.suffix.lower()
        if suffix not in assets.SUPPORTED_SOURCE_EXTENSIONS:
            continue
        card_id = item.stem
        source = assets.child(folder, item.name)
        if not source.is_file() or card_id not in ids or card_id in seen:
            raise RuntimeError(f"Unknown or duplicate English print: {item.name}")
        seen.add(card_id)
        data = source.read_bytes()
        with Image.open(BytesIO(data)) as image:
            if image.format != Image.registered_extensions().get(suffix) or image.width >= image.height:
                raise RuntimeError(f"Expected a complete portrait card matching its extension: {item.name}")
            image.load()
        digest = assets.sha256_bytes(data)
        if card_id in existing:
            if assets.sha256_bytes(existing[card_id].read_bytes()) != digest:
                raise RuntimeError(f"Review changed artwork before replacing: {item.name}")
            unchanged += 1
            continue
        pending[card_id] = (source, digest)
    if apply and pending:
        destination.mkdir(parents=True, exist_ok=True)
        for source, digest in pending.values():
            data = source.read_bytes()
            if assets.sha256_bytes(data) != digest:
                raise RuntimeError(f"Source changed after validation: {source.name}")
            path = assets.child(destination, source.name)
            with path.open("xb") as output:
                try:
                    output.write(data)
                    output.flush()
                    os.fsync(output.fileno())
                except OSError:
                    output.close()
                    path.unlink(missing_ok=True)
                    raise
    return {"new": len(pending), "unchanged": unchanged, "missing_after_import": len(ids - existing.keys() - pending.keys()),
            "written": len(pending) if apply else 0}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--official", action="store_true", help="Register a local English manifest archive in place")
    parser.add_argument("--apply", action="store_true", help="Add new files after checking the whole batch")
    parser.add_argument("--root", type=Path, default=assets.DEFAULT_ASSET_ROOT)
    args = parser.parse_args()
    importer = register_archive if args.official else import_faces
    print(importer(args.folder, assets.assert_external_root(args.root, False), args.apply))
