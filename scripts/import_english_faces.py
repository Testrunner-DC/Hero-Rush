"""Validate a local set of user-provided English faces and add missing prints only."""
import argparse
import os
from pathlib import Path
from io import BytesIO
from PIL import Image

if __package__:
    from . import card_asset_release as assets
else:
    import card_asset_release as assets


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
    parser.add_argument("--apply", action="store_true", help="Add new files after checking the whole batch")
    parser.add_argument("--root", type=Path, default=assets.DEFAULT_ASSET_ROOT)
    args = parser.parse_args()
    print(import_faces(args.folder, assets.assert_external_root(args.root, False), args.apply))
