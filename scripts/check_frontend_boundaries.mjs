import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if ([".ts", ".tsx"].includes(extname(entry.name))) files.push(path);
  }
  return files;
}

const app = await readFile(join(root, "src", "App.tsx"), "utf8");
const screen = await readFile(join(root, "src", "components", "battle-v2", "BattleScreenV2.tsx"), "utf8");
const decisions = await readFile(join(root, "src", "features", "battle", "presentation", "decisionPresentationV2.ts"), "utf8");
const log = await readFile(join(root, "src", "features", "battle", "presentation", "battleLogV2.ts"), "utf8");
const lazyBoundary = await readFile(join(root, "src", "app", "LazyRouteBoundary.tsx"), "utf8");
const css = await readFile(join(root, "src", "index.css"), "utf8");
const sourceFiles = await walk(join(root, "src"));
const productionFiles = sourceFiles.filter((file) => !file.includes(`${join("src", "__tests__")}`));
const sources = await Promise.all(productionFiles.map(async (file) => [file, await readFile(file, "utf8")]));
const outsideTransport = sources.filter(([file, source]) =>
  !relative(join(root, "src", "transport"), file).startsWith("..") ? false : /new WebSocket\s*\(|createClient\s*\(/.test(source));
const ruleRegistryConsumers = sources.filter(([, source]) =>
  /\b(?:getEffectV2|getEffectForCardInstanceV2|registerEffectV2|effectRegistrySnapshotV2|implementedEffectDefinitionsV2|applyAtomicOperationsV2|prepareEffectResolutionV2)\b/.test(source));
const battleViews = sources.filter(([file]) => file.includes(join("components", "battle-v2")) || file.includes(join("features", "battle", "presentation")));
const localRules = battleViews.filter(([, source]) =>
  /\b(?:BP|EB|PB|SD|SP|TB)\d{2}-\d{3}\b|\.effectiveLevel\s*(?:>=?|<=?)\s*\d/.test(source));

const requirements = [
  [app.split(/\r?\n/).length <= 15 && !/useState|useEffect|fetch\(|mainDeck|cardMap/.test(app), "App.tsx 必须只组合 Provider 和路由"],
  [screen.includes("formatBattleLog(") && log.includes("buildAuthoritativeEffectLabelsV2("), "正式对战日志必须消费权威效果标签"],
  [localRules.length === 0 && screen.includes("selectedSummon?.requiresPayment") && decisions.includes("?.destinationChoices") && screen.includes("effectDestinations(view, selected)"), `对战组件应消费服务端支付和落点提示，禁止按卡号或等级阈值裁决：${localRules.map(([file]) => relative(root, file)).join(", ")}`],
  [ruleRegistryConsumers.length === 0, `浏览器生产代码不得查询规则注册表：${ruleRegistryConsumers.map(([file]) => relative(root, file)).join(", ")}`],
  [outsideTransport.length === 0, `WebSocket/Supabase 构造必须位于 transport：${outsideTransport.map(([file]) => relative(root, file)).join(", ")}`],
  [lazyBoundary.includes("getDerivedStateFromError") && lazyBoundary.includes("window.location.reload"), "动态模块加载失败必须提供恢复入口"],
  [css.includes("@media (prefers-reduced-motion: reduce)"), "动画关闭必须有全局无障碍降级"],
];

const failures = requirements.filter(([ok]) => !ok).map(([, message]) => message);
if (failures.length) {
  console.error(`P5 frontend boundary violations: ${failures.length}\n- ${failures.join("\n- ")}`);
  process.exit(2);
}
console.log(`P5 frontend boundaries passed: ${requirements.length} invariants across ${productionFiles.length} files.`);
