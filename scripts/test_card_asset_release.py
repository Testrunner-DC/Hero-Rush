"""Offline release tests. All inputs and outputs live in one synthetic fixture."""

import contextlib
import hashlib
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image

if __package__:
    from . import card_asset_release as release
else:
    import card_asset_release as release


class CardAssetReleaseTests(unittest.TestCase):
    def test_portrait_removes_invisible_margins_in_all_sizes(self):
        for landscape in (False, True):
            card = Image.new("RGBA", (784, 1100), (0, 0, 0, 1))
            card.paste("navy", (19, 29, 765, 1070))
            if landscape:
                card = card.transpose(Image.Transpose.ROTATE_270)
            raw = io.BytesIO()
            card.save(raw, "PNG")
            for variant in release.VARIANTS.values():
                data = release.encode_variant(raw.getvalue(), variant["width"], 74, framed=True)
                with Image.open(io.BytesIO(data)) as result:
                    width = min(746, variant["width"])
                    self.assertEqual(result.size, (width, round(width * 1041 / 746)))
                    self.assertEqual(result.convert("RGBA").getchannel("A").getextrema(), (255, 255))
        with self.assertRaisesRegex(RuntimeError, "empty card"):
            release.portrait_box(Image.new("RGBA", (20, 20)))

    def setUp(self):
        sandbox = tempfile.TemporaryDirectory()
        self.addCleanup(sandbox.cleanup)
        self.root = Path(sandbox.name)
        self.assets = self.root / "assets"
        self.original = self.assets / "original"
        self.en = self.original / "en"
        self.original.mkdir(parents=True)
        self.current = self.assets / "current" / "card-assets.manifest.json"
        self.database = self.root / "catalog.json"
        self.print_id = "DEMO-001（金）-A"
        self.cards = [
            {"id": self.print_id, "card_no": "DEMO-001", "image_url": "/cards/legacy(G).png"},
            {"id": "DEMO-001-B", "card_no": "DEMO-001", "image_url": "/cards/second.webp"},
        ]
        self.write_database()
        self.image(self.original / "legacy(G).png", "grey")
        self.image(self.original / "second.webp", "white")
        stack = contextlib.ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(patch.object(release, "CARDS_FILE", self.database))
        stack.enter_context(patch.object(release, "LEGACY_IMAGE_DIR", self.root / "legacy"))
        stack.enter_context(contextlib.redirect_stdout(io.StringIO()))

    def write_database(self):
        self.database.write_text(json.dumps({"cards": self.cards}), encoding="utf-8")

    def image(self, path, color):
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (248, 350), color).save(path)
        return hashlib.sha256(path.read_bytes()).hexdigest()

    def build(self, budget=release.MAX_TOTAL_BYTES):
        return release.build_release(self.assets, budget, 2)

    def english_fixture(self):
        self.cards[1]["card_type"] = 2
        self.write_database()
        folder = self.root / "downloads" / "example"
        image = folder / "images" / "DEMO" / "DEMO-001-B.png"
        digest = self.image(image, "ivory")
        record = {"series": "DEMO", "card_no": "DEMO-001", "rarity": "B", "variant": None,
                  "card_type": "impact", "name": "RUSH POINT", "width": 248, "height": 350,
                  "file": image.relative_to(folder).as_posix(), "sha256": digest, "bytes": image.stat().st_size,
                  "app_print_id": self.print_id}
        manifest = {"schema": 1, "source": {"language": "en"}, "counts": {"images": 1}, "images": [record]}
        release.atomic_json(folder / "manifest.json", manifest)
        return folder, image, manifest

    def test_pinned_primary_is_verified_without_creating_another_print(self):
        from scripts.import_english_faces import register_archive
        folder, _, _ = self.english_fixture()
        image = self.root / "downloads/en-official-20261227/images/BP02/BP02-035-R.png"
        self.cards.append({"id": "BP02-035-R", "card_no": "BP02-035", "archiveFace": self.image(image, "blue")})
        self.write_database()
        report = register_archive(folder, self.assets, True)
        self.assertEqual((report["pinned"], report["registered"], report["missing"]), (1, 1, [self.print_id]))
        index = json.loads((self.original / "english-archive.json").read_bytes())
        self.assertNotIn("BP02-035-R", index["files"])
        self.image(image, "red")
        with self.assertRaisesRegex(RuntimeError, "English original changed"):
            register_archive(folder, self.assets)

    def test_reviewed_chinese_archive_adds_only_ready_faces_to_the_candidate(self):
        english_folder = self.root / "downloads/en-official-20261227/images/BP02"
        ready, pending = "BP02-035-R", "BP02-036-R"
        for print_id in (ready, pending):
            self.cards.append({
                "id": print_id, "card_no": print_id.rsplit("-", 1)[0], "rarity_code": "R",
                "archiveFace": self.image(english_folder / f"{print_id}.png", "blue"),
            })
        self.write_database()
        active = self.build()
        folder = self.root / "downloads/reviewed-zh"
        relative = f"images/BP02/{ready}.png"
        image = folder / relative
        digest = self.image(image, "green")
        row = {"print_id": ready, "series": "BP02", "card_no": "BP02-035", "file": relative,
               "rarity": "R", "zh_rarity": "R", "status": "ready",
               "sha256": digest, "bytes": image.stat().st_size, "width": 248, "height": 350}
        archive_manifest = {
            "schema": 1, "source": {"language": "zh-CN"},
            "counts": {"images_ready_for_precheck": 1, "pending_prints": 1, "prints_archived": 2,
                       "bytes_ready": row["bytes"]},
            "images": [row], "pending": [{"print_id": pending, "status": "pending-verification"}],
        }
        manifest_path = folder / "manifest.json"
        release.atomic_json(manifest_path, archive_manifest)
        index = self.original / "chinese-archive.json"
        self.assertEqual(release.register_chinese_archive(self.assets, folder, False)["ready"], 1)
        self.assertFalse(index.exists())
        row["zh_rarity"] = "C"
        release.atomic_json(manifest_path, archive_manifest)
        with self.assertRaisesRegex(RuntimeError, "Invalid or duplicate Chinese archive print"):
            release.register_chinese_archive(self.assets, folder, True)
        self.assertFalse(index.exists())
        row["zh_rarity"] = "R"
        release.atomic_json(manifest_path, archive_manifest)
        self.assertEqual(release.register_chinese_archive(self.assets, folder, True)["registered"], 1)
        self.assertFalse((self.original / image.name).exists())
        candidate = release.build_release(self.assets, release.MAX_TOTAL_BYTES, 2, stage_only=True)
        output = self.assets / "releases" / candidate["assetVersion"] / self.current.name
        self.assertEqual(release.audit_release(self.assets, output)["english"], 2)
        self.assertEqual(release.read_manifest(self.current), active)
        self.assertEqual(candidate["cards"][pending], active["cards"][pending])
        self.assertEqual(candidate["cards"][ready]["contentHash"], digest)
        self.assertEqual(candidate["cards"][ready]["localizedMetadata"]["en"]["contentHash"],
                         active["cards"][ready]["contentHash"])
        self.image(image, "red")
        with self.assertRaisesRegex(RuntimeError, "Chinese archive checksum mismatch"):
            release.build_release(self.assets, release.MAX_TOTAL_BYTES, 2, stage_only=True)
        self.assertEqual(release.read_manifest(self.current), active)

    def test_archive_registered_in_place_and_revalidated(self):
        from scripts.import_english_faces import register_archive
        folder, image, manifest = self.english_fixture()
        index = self.original / "english-archive.json"
        self.assertEqual(register_archive(folder, self.assets)["missing"], [self.print_id])
        self.assertFalse(index.exists())
        for _ in range(2):
            self.assertEqual(register_archive(folder, self.assets, True)["exact"], 1)
        self.assertFalse(self.en.exists())
        result = self.build()
        self.assertEqual(release.audit_release(self.assets)["english"], 1)
        self.assertNotIn("downloads", json.dumps(result))
        self.assertNotIn("localized", result["cards"][self.print_id])
        self.assertEqual(result["cards"]["DEMO-001-B"]["localizedMetadata"]["en"]["contentHash"],
                         manifest["images"][0]["sha256"])
        self.image(image, "black")
        with self.assertRaisesRegex(RuntimeError, "archive image changed"):
            self.build()
        with self.assertRaisesRegex(RuntimeError, "checksum mismatch"):
            register_archive(folder, self.assets, True)
        self.assertEqual(release.read_manifest(self.current), result)

    def test_archive_rejects_ambiguous_metadata_or_artwork(self):
        from scripts.import_english_faces import register_archive
        folder, image, manifest = self.english_fixture()
        row = manifest["images"][0]
        row["sha256"] = self.image(image, "black")
        row["bytes"] = image.stat().st_size
        for reason in ["artwork", "metadata", "Ambiguous"]:
            if reason == "metadata":
                row["card_type"] = "character"
            if reason == "Ambiguous":
                manifest["counts"]["images"] = 2
                manifest["images"].append(row)
            release.atomic_json(folder / "manifest.json", manifest)
            with self.assertRaisesRegex(RuntimeError, reason):
                register_archive(folder, self.assets, True)
            self.assertFalse((self.original / "english-archive.json").exists())

    def test_archive_blocks_duplicate_sources_and_path_escape(self):
        from scripts.import_english_faces import register_archive
        folder, _, _ = self.english_fixture()
        register_archive(folder, self.assets, True)
        index = self.original / "english-archive.json"
        contents = json.loads(index.read_bytes())
        contents["files"]["DEMO-001-B"]["file"] = "images/../escape.png"
        release.atomic_json(index, contents)
        with self.assertRaisesRegex(RuntimeError, "unsafe"):
            self.build()
        self.image(self.en / "DEMO-001-B.png", "ivory")
        with self.assertRaisesRegex(RuntimeError, "duplicate"):
            self.build()

    def test_archive_cross_rarity_mapping_requires_reviewed_digest(self):
        from scripts.import_english_faces import match_print
        from collections import Counter
        for number, rarity, expected in [("BP01-121", "C", "BP01-121-U"),
                                         ("EB01-009", "ER", "EB01-009-PR"),
                                         ("SP01-063", "HR", "SP01-063-HRS"),
                                         ("TB01-001", "TR", "TB01-001（银）-TR")]:
            row = {"card_no": number, "rarity": rarity, "variant": 2}
            ids = {expected}
            self.assertEqual(match_print(row, ids, Counter(), False)[0], "")
            self.assertEqual(match_print(row, ids, Counter(), True)[0], expected)

    def test_import_english_batch_preview_repeat_and_change_detection(self):
        from scripts.import_english_faces import import_faces
        folder = self.root / "incoming"
        image = folder / (self.print_id + ".png")
        self.image(image, "green")
        self.assertEqual(import_faces(folder, self.assets)["written"], 0)
        self.assertFalse(self.en.exists())
        self.assertEqual(import_faces(folder, self.assets, True)["written"], 1)
        self.assertEqual(import_faces(folder, self.assets, True)["unchanged"], 1)
        self.assertIn("en", self.build()["cards"][self.print_id]["localized"])
        self.image(image, "blue")
        with self.assertRaisesRegex(RuntimeError, "changed artwork"):
            import_faces(folder, self.assets, True)
        self.assertNotEqual(image.read_bytes(), (self.en / image.name).read_bytes())

    def test_import_rejects_invalid_batch_before_writing(self):
        from scripts.import_english_faces import import_faces
        folder = self.root / "incoming"
        self.image(folder / (self.print_id + ".jpg"), "green")
        self.image(folder / "UNKNOWN.png", "white")
        with self.assertRaisesRegex(RuntimeError, "Unknown"):
            import_faces(folder, self.assets, True)
        self.assertFalse(self.en.exists())

    def test_staged_compact_objects_do_not_replace_current_or_originals(self):
        legacy = self.build()
        before = self.current.read_bytes()
        digest = hashlib.sha256((self.original / "legacy(G).png").read_bytes()).hexdigest()
        staged = release.build_release(self.assets, release.MAX_TOTAL_BYTES, 2, release.COMPACT_PROFILE, stage_only=True)
        self.assertEqual(before, self.current.read_bytes())
        self.assertNotEqual(staged["assetVersion"], legacy["assetVersion"])
        face = staged["cards"][self.print_id]
        self.assertEqual(face["sourceHash"], digest)
        self.assertEqual(face["contentHash"], release.object_key(digest, release.COMPACT_PROFILE))
        self.assertNotEqual(face["variants"], legacy["cards"][self.print_id]["variants"])
        active = release.build_release(self.assets, release.MAX_TOTAL_BYTES, 2, release.COMPACT_PROFILE)
        self.assertEqual(staged["assetVersion"], active["assetVersion"])
        release.audit_release(self.assets)
        self.assertEqual(self.build()["assetVersion"], legacy["assetVersion"])
        self.assertEqual(digest, hashlib.sha256((self.original / "legacy(G).png").read_bytes()).hexdigest())

    def test_compact_profile_identity_is_checked_before_reuse(self):
        with self.assertRaisesRegex(RuntimeError, "profile"):
            release.object_key("0" * 64, "unsupported")
        manifest = release.build_release(self.assets, release.MAX_TOTAL_BYTES, 2, release.COMPACT_PROFILE)
        for key, value in [("sourceHash", "f" * 64), ("encoding", "unknown")]:
            broken = json.loads(json.dumps(manifest))
            broken["cards"][self.print_id][key] = value
            self.current.write_text(json.dumps(broken), encoding="utf-8")
            with self.assertRaisesRegex(RuntimeError, "fingerprint"):
                release.audit_release(self.assets)

    def test_legacy_version_partial_coverage_and_exact_unicode_id(self):
        legacy = self.build()
        self.assertTrue(all("localized" not in card for card in legacy["cards"].values()))
        rows = [f"{key}:{card['contentHash']}" for key, card in legacy["cards"].items()]
        self.assertEqual(legacy["assetVersion"], hashlib.sha256("\n".join(sorted(rows)).encode()).hexdigest())
        old_manifest = self.assets / "releases" / legacy["assetVersion"] / self.current.name
        self.assertEqual(release.audit_release(self.assets)["missingEnglish"], 2)
        source = self.en / f"{self.print_id}.JpEg"
        digest = self.image(source, "teal")
        updated = self.build()
        self.assertEqual(release.audit_release(self.assets)["english"], 1)
        self.assertEqual(release.audit_release(self.assets)["missingEnglish"], 1)
        entry = updated["cards"][self.print_id]
        self.assertNotIn("localized", updated["cards"]["DEMO-001-B"])
        self.assertEqual(entry["variants"], legacy["cards"][self.print_id]["variants"])
        self.assertEqual(entry["localized"]["en"], {
            key: f"objects/{digest[:2]}/{digest}/{name}" for key, name in (
                ("thumbWebp", "thumb-240.webp"), ("boardWebp", "board-480.webp"),
                ("detailWebp", "detail-960.webp"),
            )
        })
        meta = entry["localizedMetadata"]["en"]
        self.assertEqual((meta["contentHash"], meta["width"], meta["height"]), (digest, 248, 350))
        self.assertEqual(updated["objectCount"], 3)
        self.assertEqual(updated["totalBytes"], legacy["totalBytes"] + sum(meta["bytes"].values()))
        rows.append(f"{self.print_id}:en:{digest}")
        self.assertEqual(updated["assetVersion"], hashlib.sha256("\n".join(sorted(rows)).encode()).hexdigest())
        self.assertEqual(release.audit_release(self.assets)["objects"], 3)
        self.assertEqual(release.audit_release(self.assets, old_manifest)["objects"], 2)
        self.assertEqual(sorted(self.en.iterdir()), [source])
        self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), digest)
        with patch.object(release, "encode_variant", side_effect=AssertionError("must reuse objects")):
            self.assertEqual(self.build()["assetVersion"], updated["assetVersion"])

    def test_duplicate_bytes_across_languages_and_prints_are_counted_once(self):
        legacy = self.build()
        for card in self.cards:
            self.image(self.en / f"{card['id']}.png", "grey")
        updated = self.build(budget=legacy["totalBytes"])
        self.assertNotEqual(updated["assetVersion"], legacy["assetVersion"])
        self.assertEqual(updated["objectCount"], 2)
        self.assertEqual(release.audit_release(self.assets)["bytes"], legacy["totalBytes"])
        for card in updated["cards"].values():
            self.assertEqual(card["localized"]["en"], legacy["cards"][self.print_id]["variants"])
        self.assertEqual(len(list((self.assets / "store").rglob("*.webp"))), 6)

    def test_new_english_bytes_must_fit_budget_before_switch(self):
        legacy = self.build()
        self.image(self.en / f"{self.print_id}.jpg", "red")
        with self.assertRaisesRegex(RuntimeError, "exceeds gate"):
            self.build(budget=legacy["totalBytes"])
        self.assertEqual(release.audit_release(self.assets)["assetVersion"], legacy["assetVersion"])

    def test_compatibility_archive_leaves_english_originals_in_place(self):
        source = self.en / f"{self.print_id}.png"
        digest = self.image(source, "black")
        self.image(release.LEGACY_IMAGE_DIR / "legacy(G).png", "purple")
        self.image(release.LEGACY_IMAGE_DIR / "second.webp", "white")
        result = release.archive_sources(self.assets)
        self.assertEqual(result, {"copied": 1, "retained": 1, "unreferenced": 0, "referenced": 2})
        self.assertEqual(hashlib.sha256(source.read_bytes()).hexdigest(), digest)
        self.assertEqual(self.build()["cards"][self.print_id]["localizedMetadata"]["en"]["contentHash"], digest)

    def test_ambiguous_unknown_or_case_mismatched_sources_are_rejected(self):
        for wrong_name in ("DEMO-001.png", "legacy(G).png", "demo-001-b.png"):
            with self.subTest(wrong_name):
                path = self.en / wrong_name
                self.image(path, "black")
                with self.assertRaisesRegex(RuntimeError, "exact local card id"):
                    self.build()
                path.unlink()
        self.image(self.en / f"{self.print_id}.png", "black")
        self.image(self.en / f"{self.print_id}.webp", "white")
        with self.assertRaisesRegex(RuntimeError, "duplicate English"):
            self.build()
        self.assertFalse(self.current.exists())

    def test_rejects_path_components_and_case_ambiguous_database(self):
        for name in ("../outside", r"sub\file", "C:outside", "..", "NUL", "one\nline", "demo-001-b"):
            with self.subTest(name):
                self.cards[0]["id"] = name
                self.write_database()
                with self.assertRaises(RuntimeError):
                    self.build()
        self.cards[0]["id"] = self.print_id
        self.cards[0]["image_url"] = "/cards/../legacy(G).png"
        self.write_database()
        with self.assertRaisesRegex(RuntimeError, "unsafe"):
            self.build()

    def test_english_source_link_cannot_escape_archive(self):
        self.en.mkdir()
        source = self.en / f"{self.print_id}.png"
        try:
            source.symlink_to(self.original / "legacy(G).png")
        except OSError:
            # Unprivileged Windows cannot create symlinks, exercise the same guard.
            self.image(source, "black")
            is_link = Path.is_symlink
            with patch.object(Path, "is_symlink", lambda p: p == source or is_link(p)):
                with self.assertRaisesRegex(RuntimeError, "link"):
                    self.build()
        else:
            with self.assertRaisesRegex(RuntimeError, "link"):
                self.build()

    def test_audit_checks_localized_paths_bytes_hash_dimensions_and_files(self):
        self.image(self.en / f"{self.print_id}.webp", "red")
        manifest = self.build()
        sample = self.root / "audit.json"
        for change in ("path", "bytes", "hash", "dimensions", "missing", "version", "extra"):
            with self.subTest(change):
                altered = json.loads(self.current.read_text(encoding="utf-8"))
                entry = altered["cards"][self.print_id]
                metadata = entry["localizedMetadata"]["en"]
                if change == "path":
                    entry["localized"]["en"]["thumbWebp"] = "../bad.webp"
                elif change == "bytes":
                    metadata["bytes"]["detailWebp"] += 1
                elif change == "hash":
                    metadata["contentHash"] = "0" * 64
                elif change == "dimensions":
                    metadata["height"] += 1
                elif change == "missing":
                    del entry["localizedMetadata"]
                elif change == "version":
                    altered["assetVersion"] = "f" * 64
                else:
                    entry["localized"]["extra"] = {}
                sample.write_text(json.dumps(altered), encoding="utf-8")
                with self.assertRaises(RuntimeError):
                    release.audit_release(self.assets, sample)
        detail = manifest["cards"][self.print_id]["localized"]["en"]["detailWebp"]
        (self.assets / "store" / detail).unlink()
        with self.assertRaises(RuntimeError):
            release.audit_release(self.assets)

    def test_prune_preserves_current_and_retained_english_assets_and_all_originals(self):
        source = self.en / f"{self.print_id}.png"
        objects = []
        for index, color in enumerate(("red", "green", "blue")):
            self.image(source, color)
            manifest = self.build()
            directory = self.assets / "releases" / manifest["assetVersion"]
            stamp = 1_700_000_000 + index
            os.utime(directory, (stamp, stamp))
            relative = manifest["cards"][self.print_id]["localized"]["en"]["thumbWebp"]
            objects.append(self.assets / "store" / relative)
        self.assertEqual(release.prune_releases(self.assets, 2, False)["stale_objects"], 1)
        self.assertTrue(all(path.is_file() for path in objects))
        self.assertEqual(release.prune_releases(self.assets, 2, True)["stale_objects"], 1)
        self.assertEqual([path.is_file() for path in objects], [False, True, True])
        self.assertTrue(source.is_file())
        self.assertTrue((self.original / "legacy(G).png").is_file())
        self.assertEqual(release.audit_release(self.assets)["objects"], 3)

    def test_prune_refuses_incomplete_localization_or_duplicate_keys(self):
        self.image(self.en / f"{self.print_id}.png", "black")
        manifest = self.build()
        old = self.current.read_text(encoding="utf-8")
        del manifest["cards"][self.print_id]["localizedMetadata"]
        for corrupted in (json.dumps(manifest), old.replace('"schemaVersion": 1', '"schemaVersion": 1, "schemaVersion": 1')):
            self.current.write_text(corrupted, encoding="utf-8")
            with self.assertRaises(RuntimeError):
                release.prune_releases(self.assets, 1, True)
            self.assertEqual(len(list((self.assets / "store").rglob("*.webp"))), 9)

    def test_current_manifest_keeps_english_objects_even_after_rollback(self):
        source = self.en / f"{self.print_id}.png"
        self.image(source, "black")
        previous = self.build()
        self.image(source, "yellow")
        current = self.build()
        for index, item in enumerate((previous, current)):
            stamp = 1_700_000_000 + index
            os.utime(self.assets / "releases" / item["assetVersion"], (stamp, stamp))
        self.current.write_text(json.dumps(previous), encoding="utf-8")
        self.assertEqual(release.prune_releases(self.assets, 1, True)["stale_objects"], 0)
        self.assertEqual(release.audit_release(self.assets)["assetVersion"], previous["assetVersion"])
        self.assertEqual(len(list((self.assets / "store").rglob("*.webp"))), 12)


if __name__ == "__main__":
    unittest.main()
