import { readdir, readFile } from "node:fs/promises";
import { dirname, extname, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceExtensions = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".mts"]);
const ignoredSegments = new Set(["__tests__", "node_modules", "dist"]);
const importPattern = /(?:import|export)\s+(?:type\s+)?(?:[^"']*?\s+from\s+)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|require\(\s*["']([^"']+)["']\s*\)/g;
const problems = [];

async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (ignoredSegments.has(entry.name)) continue;
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(path));
    else if (sourceExtensions.has(extname(entry.name)) && !/\.(?:test|spec)\.[^.]+$/.test(entry.name)) files.push(path);
  }
  return files;
}

function inside(path, directory) {
  const rel = relative(directory, path);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== "..");
}

function importsOf(source) {
  return [...source.matchAll(importPattern)].map((match) => match[1] ?? match[2] ?? match[3]);
}

async function checkPackagePurity(label, sourceRoot, allowedBareImports) {
  for (const file of await sourceFiles(sourceRoot)) {
    const source = await readFile(file, "utf8");
    for (const specifier of importsOf(source)) {
      if (specifier.startsWith(".")) {
        const target = resolve(dirname(file), specifier);
        if (!inside(target, sourceRoot)) problems.push(`${label} 越界相对导入：${relative(root, file)} -> ${specifier}`);
        continue;
      }
      if (specifier.startsWith("/")) {
        problems.push(`${label} 禁止绝对路径导入：${relative(root, file)} -> ${specifier}`);
        continue;
      }
      const allowed = [...allowedBareImports].some((name) => specifier === name || specifier.startsWith(`${name}/`));
      if (!allowed) problems.push(`${label} 禁止外部依赖：${relative(root, file)} -> ${specifier}`);
    }
  }
}

async function checkApplicationDirection() {
  const webRoot = resolve(root, "src");
  const serverRoot = resolve(root, "server/src");
  const protocolPackage = JSON.parse(await readFile(resolve(root, "packages/protocol/package.json"), "utf8"));
  const protocolExports = new Set(Object.keys(protocolPackage.exports).map(key => "@hero-rush/protocol" + key.slice(1)));
  const isPrivateProtocolImport = specifier => specifier.startsWith("@hero-rush/protocol/") && !protocolExports.has(specifier);
  const forbiddenAuthoritySymbols = [
    "advanceAutomaticFlowV2",
    "applyAtomicOperationsV2",
    "createGameV2",
    "executeAuthoritativeCommandV2",
    "executeCommandV2",
    "rebuildGameV2",
  ];

  for (const file of await sourceFiles(webRoot)) {
    const source = await readFile(file, "utf8");
    for (const specifier of importsOf(source)) {
      if (specifier.startsWith(".") && inside(resolve(dirname(file), specifier), resolve(root, "packages/game-core"))) {
        problems.push(`Web 禁止通过相对路径绕过 game-core 出口：${relative(root, file)} -> ${specifier}`);
      }
      if (specifier.startsWith(".") && inside(resolve(dirname(file), specifier), serverRoot)) {
        problems.push(`Web 禁止导入 server 实现：${relative(root, file)} -> ${specifier}`);
      }
      if (specifier.startsWith("@hero-rush/game-core/") && !["@hero-rush/game-core/card", "@hero-rush/game-core/client"].includes(specifier)) {
        problems.push(`Web 只能使用 game-core 公共出口：${relative(root, file)} -> ${specifier}`);
      }
      if (isPrivateProtocolImport(specifier)) {
        problems.push(`Web 只能使用 protocol 公共出口：${relative(root, file)} -> ${specifier}`);
      }
    }
    if (source.includes("@hero-rush/game-core")) {
      for (const symbol of forbiddenAuthoritySymbols) {
        if (new RegExp(`\\b${symbol}\\b`).test(source)) {
          problems.push(`浏览器正式源码禁止调用权威推进 API：${relative(root, file)} -> ${symbol}`);
        }
      }
    }
  }

  for (const file of await sourceFiles(serverRoot)) {
    const source = await readFile(file, "utf8");
    for (const specifier of importsOf(source)) {
      if (specifier.startsWith(".") && inside(resolve(dirname(file), specifier), webRoot)) {
        problems.push(`Server 禁止导入 Web 实现：${relative(root, file)} -> ${specifier}`);
      }
      if (specifier.startsWith("@hero-rush/game-core/") && specifier !== "@hero-rush/game-core/card") {
        problems.push(`Server 只能使用 game-core 公共出口：${relative(root, file)} -> ${specifier}`);
      }
      if (isPrivateProtocolImport(specifier)) {
        problems.push(`Server 只能使用 protocol 公共出口：${relative(root, file)} -> ${specifier}`);
      }
    }
  }
}

async function checkMatchRoomPorts() {
  const roomPath = resolve(root, "server/src/game/MatchRoomV2.ts");
  const source = await readFile(roomPath, "utf8");
  const forbidden = [
    { pattern: /from\s+["']ws["']/, label: "WebSocket transport" },
    { pattern: /\.\.\/store\//, label: "concrete persistence adapter" },
    { pattern: /\bcreateGameV2\b/, label: "direct kernel create" },
    { pattern: /\bexecuteAuthoritativeCommandV2\b/, label: "direct kernel execute" },
    { pattern: /\bprojectBattleViewV2\b/, label: "direct projection" },
    { pattern: /\bprojectSandboxBattleViewV2\b/, label: "sandbox-only projection" },
    { pattern: /\bhashStateV2\b/, label: "direct state hashing" },
  ];
  for (const entry of forbidden) {
    if (entry.pattern.test(source)) {
      problems.push(`MatchRoomV2 必须经端口访问 ${entry.label}：${relative(root, roomPath)}`);
    }
  }
  for (const required of ["ConnectionPortV2", "KernelPortV2", "MatchPersistencePortV2"]) {
    if (!source.includes(required)) {
      problems.push(`MatchRoomV2 缺少 P2 端口依赖：${required}`);
    }
  }
}

async function checkReadOnlyProjection() {
  const base = resolve(root, "packages/game-core/src/v2");
  for (const name of ["projection", "battleAdmission", "summonRules", "effects/activation", "effects/effectiveValues", "effects/attachmentClosure"]) {
    const source = await readFile(resolve(base, name + ".ts"), "utf8");
    const forbidden = importsOf(source).filter(path => /\/(kernel|stateHash|runtime|atomicOps|replay|index)(?:\.js)?$/.test(path));
    if (forbidden.length || /\b(?:execute(?:Authoritative)?CommandV2|hashStateV2|buildOperations|resolveEffectQueueV2)\s*\(/.test(source)) {
      problems.push(`${name} 必须只读，不能在动作查询中执行命令、结算卡效或计算整局哈希`);
    }
  }
}

await checkReadOnlyProjection();
await checkPackagePurity("game-core", resolve(root, "packages/game-core/src"), new Set());
await checkPackagePurity("protocol", resolve(root, "packages/protocol/src"), new Set(["zod"]));
await checkApplicationDirection();
await checkMatchRoomPorts();

if (problems.length > 0) {
  console.error(`Architecture boundary violations: ${problems.length}`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 2;
} else {
  console.log("Architecture boundaries passed: game-core purity, protocol independence, Web/server separation, public package exports, browser authority ban, MatchRoom port isolation.");
}
