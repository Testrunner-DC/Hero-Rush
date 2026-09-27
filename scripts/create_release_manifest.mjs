import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const valueOf = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};
const verifyPath = valueOf("--verify");
const outputPath = resolve(root, valueOf("--output") ?? ".tmp/release-manifest.v2.json");
const allowDirty = args.includes("--allow-dirty");

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const canonicalPayload = (manifest) => {
  const { manifestSha256: _ignored, ...payload } = manifest;
  return `${JSON.stringify(payload, null, 2)}\n`;
};

async function filesBelow(directory) {
  const result = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) result.push(...await filesBelow(path));
    else if (entry.isFile()) result.push(path);
  }
  return result;
}

async function hashDirectory(directory) {
  const files = (await filesBelow(directory)).sort((left, right) => left.localeCompare(right));
  const hash = createHash("sha256");
  let bytes = 0;
  for (const path of files) {
    const content = await readFile(path);
    const name = relative(directory, path).replaceAll("\\", "/");
    hash.update(name).update("\0").update(content).update("\0");
    bytes += content.byteLength;
  }
  return { sha256: hash.digest("hex"), files: files.length, bytes };
}

function git(...gitArgs) {
  return execFileSync("git", gitArgs, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function versionFrom(source, name) {
  const match = source.match(new RegExp(`export const ${name}\\s*=\\s*[\"']([^\"']+)[\"']`));
  if (!match) throw new Error(`无法读取 ${name}`);
  return match[1];
}

async function currentInputs(assetManifestArgument) {
  const [versionSource, protocolSource, catalogContract] = await Promise.all([
    readFile(resolve(root, "packages/game-core/src/v2/version.ts"), "utf8"),
    readFile(resolve(root, "packages/protocol/src/v2/messages.ts"), "utf8"),
    readFile(resolve(root, "packages/game-core/src/v2/contracts/card-catalog.generated.v2.json"), "utf8").then(JSON.parse),
  ]);
  const protocolMatch = protocolSource.match(/export const PROTOCOL_VERSION_V2\s*=\s*(\d+)/);
  if (!protocolMatch) throw new Error("无法读取 PROTOCOL_VERSION_V2");
  const assetManifestPath = resolve(root, assetManifestArgument ?? "../assets/current/card-assets.manifest.json");
  const assetManifest = JSON.parse(await readFile(assetManifestPath, "utf8"));
  if (!/^[0-9a-f]{64}$/.test(assetManifest.assetVersion ?? "")) throw new Error("卡图 assetVersion 无效");
  return {
    rulesetVersion: versionFrom(versionSource, "RULESET_VERSION_V2"),
    engineVersion: versionFrom(versionSource, "ENGINE_VERSION_V2"),
    cardDataVersion: versionFrom(versionSource, "CARD_DATA_VERSION_V2"),
    protocolVersion: Number(protocolMatch[1]),
    cardCatalogSourceSha256: catalogContract.sourceHash,
    cardAssetVersion: assetManifest.assetVersion,
  };
}

async function verify(manifestPath) {
  const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
  const failures = [];
  if (manifest.schemaVersion !== 1) failures.push("schemaVersion 不是 1");
  if (!/^[0-9a-f]{40}$/.test(manifest.commitSha ?? "")) failures.push("commitSha 不是完整提交");
  if (!/^[0-9a-f]{64}$/.test(manifest.manifestSha256 ?? "")) failures.push("manifestSha256 无效");
  if (sha256(canonicalPayload(manifest)) !== manifest.manifestSha256) failures.push("发布清单自身哈希不一致");
  const [web, server, lockfile, inputs] = await Promise.all([
    hashDirectory(resolve(root, "dist")),
    hashDirectory(resolve(root, "server/dist")),
    readFile(resolve(root, "package-lock.json")).then(sha256),
    currentInputs(valueOf("--asset-manifest")),
  ]);
  if (web.sha256 !== manifest.artifacts?.web?.sha256) failures.push("Web 制品哈希不一致");
  if (server.sha256 !== manifest.artifacts?.server?.sha256) failures.push("Server 制品哈希不一致");
  if (lockfile !== manifest.lockfileSha256) failures.push("锁文件哈希不一致");
  for (const [key, value] of Object.entries(inputs)) {
    if (manifest.versions?.[key] !== value) failures.push(`${key} 与当前输入不一致`);
  }
  if (failures.length) throw new Error(`发布清单验证失败：${failures.join("；")}`);
  console.log(`Release manifest verified: ${manifest.commitSha} / ${manifest.manifestSha256}.`);
}

if (verifyPath) {
  await verify(resolve(root, verifyPath));
  process.exit(0);
}

for (const path of [resolve(root, "dist/index.html"), resolve(root, "server/dist/index.js")]) {
  if (!(await stat(path).catch(() => null))?.isFile()) throw new Error(`缺少发布制品：${path}`);
}

const commitSha = valueOf("--commit") ?? git("rev-parse", "HEAD^{commit}");
if (!/^[0-9a-f]{40}$/.test(commitSha)) throw new Error("发布清单要求完整 40 位提交 SHA");
let sourceTreeDirty = false;
try {
  sourceTreeDirty = git("status", "--porcelain", "--untracked-files=all").length > 0;
} catch {
  sourceTreeDirty = false;
}
if (sourceTreeDirty && !allowDirty) throw new Error("正式发布清单拒绝绑定脏工作树；本地验收可显式使用 --allow-dirty");
let sourceTree = commitSha;
try {
  sourceTree = git("rev-parse", "HEAD^{tree}");
} catch {
  // 服务器使用 git archive 构建，不携带 .git；完整 commitSha 仍是源码身份。
}

const [web, server, lockfileSha256, versions] = await Promise.all([
  hashDirectory(resolve(root, "dist")),
  hashDirectory(resolve(root, "server/dist")),
  readFile(resolve(root, "package-lock.json")).then(sha256),
  currentInputs(valueOf("--asset-manifest")),
]);
const manifest = {
  schemaVersion: 1,
  commitSha,
  sourceTreeDirty,
  sourceTree: sourceTreeDirty ? "working-tree" : sourceTree,
  lockfileSha256,
  versions,
  artifacts: { web, server },
};
manifest.manifestSha256 = sha256(canonicalPayload(manifest));
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`);
await verify(outputPath);
console.log(`Release manifest created: ${outputPath}`);
