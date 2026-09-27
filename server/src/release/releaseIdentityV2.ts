import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  CARD_DATA_VERSION_V2,
  ENGINE_VERSION_V2,
  RULESET_VERSION_V2,
} from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2 } from "@hero-rush/protocol";

export interface ReleaseIdentityV2 {
  schemaVersion: 1;
  commitSha: string;
  manifestSha256: string;
  sourceTreeDirty: boolean;
  versions: {
    rulesetVersion: string;
    engineVersion: string;
    cardDataVersion: string;
    protocolVersion: number;
    cardCatalogSourceSha256: string;
    cardAssetVersion: string;
  };
  artifacts: {
    web: { sha256: string };
    server: { sha256: string };
  };
}

export function loadReleaseIdentityV2(): ReleaseIdentityV2 {
  const configured = process.env.HERO_RUSH_RELEASE_MANIFEST;
  const candidates = configured
    ? [configured]
    : [
        resolve(process.cwd(), "release-manifest.v2.json"),
        resolve(process.cwd(), "..", "release-manifest.v2.json"),
      ];
  try {
    const path = candidates.find((candidate) => {
      try { readFileSync(candidate); return true; } catch { return false; }
    });
    if (!path) throw new Error("RELEASE_MANIFEST_NOT_FOUND");
    const value = JSON.parse(readFileSync(path, "utf8")) as ReleaseIdentityV2 & Record<string, unknown>;
    const { manifestSha256, ...payload } = value;
    const calculated = createHash("sha256").update(`${JSON.stringify(payload, null, 2)}\n`).digest("hex");
    if (
      value.schemaVersion !== 1
      || !/^[0-9a-f]{40}$/.test(value.commitSha)
      || !/^[0-9a-f]{64}$/.test(manifestSha256)
      || calculated !== manifestSha256
      || value.versions?.rulesetVersion !== RULESET_VERSION_V2
      || value.versions?.engineVersion !== ENGINE_VERSION_V2
      || value.versions?.cardDataVersion !== CARD_DATA_VERSION_V2
      || value.versions?.protocolVersion !== PROTOCOL_VERSION_V2
    ) throw new Error("RELEASE_MANIFEST_INVALID");
    return value;
  } catch (error) {
    if (process.env.NODE_ENV === "production") throw error;
    return {
      schemaVersion: 1,
      commitSha: "development",
      manifestSha256: "development",
      sourceTreeDirty: true,
      versions: {
        rulesetVersion: RULESET_VERSION_V2,
        engineVersion: ENGINE_VERSION_V2,
        cardDataVersion: CARD_DATA_VERSION_V2,
        protocolVersion: PROTOCOL_VERSION_V2,
        cardCatalogSourceSha256: "development",
        cardAssetVersion: "development",
      },
      artifacts: { web: { sha256: "development" }, server: { sha256: "development" } },
    };
  }
}
