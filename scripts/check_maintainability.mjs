import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { checkModules, historySample, inspectModule, product } from "./maintainability.mjs";

const root = resolve(import.meta.dirname, "..");
const read = path => readFileSync(resolve(root, path), "utf8");
const report = process.argv.includes("--report");
const files = new Map(), sizes = new Map();
const roots = ["src", "server/src", "packages/game-core/src", "packages/protocol/src"];
for (const dir of [...roots, "server/test", "scripts"]) {
  for (const raw of readdirSync(resolve(root, dir), { recursive: true })) {
    const path = dir + "/" + raw.replaceAll("\\", "/");
    if (!/\.[cm]?[jt]sx?$/.test(path)) continue;
    const isTest = /__tests__\/|\.(test|spec)\./.test(path)
      || /^scripts\/(?:smoke_|browser\/|battle_browser\.|test_battle_socket\.)/.test(path);
    if (!product(path) && !isTest) continue;
    const body = read(path);
    if (product(path)) sizes.set(path, body.trimEnd().split("\n").length);
    files.set(path, inspectModule(path, body));
  }
}
const limits = JSON.parse(read("contracts/maintainability.json"));
const issues = checkModules(files, limits);
if (issues.length) {
  console.error(issues.join("\n"));
  process.exitCode = 1;
} else console.log("HRA maintainability passed: decision ownership, source read limits, presentation dependencies and runtime cycles.");
if (report) {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }).trim();
  const sample = historySample(git("-c", "core.quotePath=false", "log", "--no-merges", "--no-renames",
    "--name-only", "--format=@%h %p", "-n", "150", "--", ...roots));
  const rows = [...sizes].map(([path, lines]) => ({ path, lines, commits: sample.filter(set => set.has(path)).length }));
  console.log("HEAD", git("rev-parse", "--short", "HEAD"), "shallow", git("rev-parse", "--is-shallow-repository"),
    "product commits", sample.length, "current JS/TS files", rows.length);
  console.table(rows.sort((a,b) => b.commits - a.commits || b.lines - a.lines).slice(0, 12));
  console.table(rows.sort((a,b) => b.lines - a.lines).slice(0, 12));
  for (const [a,b] of limits.reviewPairs) {
    const stats = commits => [commits.filter(c => c.has(a)).length, commits.filter(c => c.has(b)).length,
      commits.filter(c => c.has(a) && c.has(b)).length].join("/");
    console.log(a, b, "A/B/both", stats(sample), "≤10 files", stats(sample.filter(c => c.size <= 10)));
  }
  for (const [path, info] of files) if (info.reads.size) console.log(path, "source reads", [...info.reads.values()].reduce((a,b) => a+b, 0));
}
