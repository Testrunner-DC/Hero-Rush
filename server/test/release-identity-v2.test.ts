import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadReleaseIdentityV2 } from "../src/release/releaseIdentityV2.js";

describe("P7 release identity", () => {
  let directory: string | null = null;

  afterEach(async () => {
    vi.unstubAllEnvs();
    if (directory) await rm(directory, { recursive: true, force: true });
    directory = null;
  });

  async function writeManifest(engineVersion: string) {
    directory = await mkdtemp(join(tmpdir(), "hero-rush-release-"));
    const payload = {
      schemaVersion: 1 as const,
      commitSha: "a".repeat(40),
      sourceTreeDirty: false,
      sourceTree: "b".repeat(40),
      lockfileSha256: "c".repeat(64),
      versions: {
        rulesetVersion: "1.04",
        engineVersion,
        cardDataVersion: "catalog-en-r2",
        protocolVersion: 2,
        cardCatalogSourceSha256: "d".repeat(64),
        cardAssetVersion: "e".repeat(64),
      },
      artifacts: {
        web: { sha256: "f".repeat(64), files: 1, bytes: 1 },
        server: { sha256: "1".repeat(64), files: 1, bytes: 1 },
      },
    };
    const manifestSha256 = createHash("sha256")
      .update(`${JSON.stringify(payload, null, 2)}\n`)
      .digest("hex");
    const path = join(directory, "release-manifest.v2.json");
    await writeFile(path, `${JSON.stringify({ ...payload, manifestSha256 }, null, 2)}\n`);
    vi.stubEnv("HERO_RUSH_RELEASE_MANIFEST", path);
    return manifestSha256;
  }

  it("validates and exposes the exact immutable manifest identity", async () => {
    const manifestSha256 = await writeManifest("2.0.0-framework-rc6");
    expect(loadReleaseIdentityV2()).toEqual(expect.objectContaining({
      commitSha: "a".repeat(40),
      manifestSha256,
      sourceTreeDirty: false,
      versions: expect.objectContaining({ engineVersion: "2.0.0-framework-rc6" }),
    }));
  });

  it.each(["rc2", "rc3"])("rejects a valid %s manifest in production before accepting matches", async (version) => {
    vi.stubEnv("NODE_ENV", "production");
    await writeManifest("2.0.0-framework-" + version);
    expect(loadReleaseIdentityV2).toThrow("RELEASE_MANIFEST_INVALID");
  });
});
