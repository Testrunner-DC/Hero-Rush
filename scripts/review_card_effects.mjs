import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const file = "contracts/effect-reviews.v1.json";
const read = path => JSON.parse(readFileSync(path, "utf8"));
const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
const core = "packages/game-core/src/v2/";
const digest = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const requireThat = (ok, message) => { if (!ok) throw new Error(message); };

export function fingerprint() {
  const paths = ["contracts/observed-atoms.v1.json", "contracts/card-rulings.v1.json",
    core + "contracts/capability-contracts.v2.json"];
  for (const folder of ["cards", "effects"]) {
    const dir = core + folder + "/";
    for (const path of readdirSync(dir, { recursive: true })) {
      if (/\.(ts|json)$/.test(path)) paths.push(dir + path.replaceAll("\\", "/"));
    }
  }
  const prints = read("public/cards.json").cards.map(c =>
    [c.id, c.card_no, c.name, c.cost, c.power, c.r, c.abilityKinds, c.effect, c.attribute, c.feature]);
  return digest([prints, ...paths.sort().map(path => [path, readFileSync(path, "utf8").replaceAll("\r\n", "\n")])]);
}

export function validateDraft(d, base, card, implementation) {
  requireThat(d?.base === base && d.version === "1.04", "草稿基线或规则版本已过期");
  requireThat(card && card.card_no === d.cardNo && card.id === d.print && implementation, "未登记的卡号或印次");
  requireThat([d.author,d.reason,d.rule,d.before,d.after].every(v => typeof v === "string")
    && d.author.trim() && d.reason.trim() && (d.rule.trim() || d.before.trim() !== d.after.trim()), "缺少依据或变更");
  requireThat((card.effect || "") === d.after && (d.after.trim() || !d.before), "卡文与实际待审版本不符");
}

export function checkLedger(ledger, target) {
  let head = ledger.initial;
  for (const row of ledger.reviews) {
    const { checksum, ...content } = row;
    requireThat(row.draft.base === head && row.target !== head && row.passed === true
      && row.reviewer?.trim() && Date.parse(row.at) && checksum === digest(content), "审核链无效");
    head = row.target;
  }
  requireThat(head === ledger.current && head === target, "当前卡效或裁定不在已审核版本中，请先预演并审核");
}

export function checkReport(input, target, reviewer) {
  requireThat(reviewer?.trim() && input.passed === true && input.target === target
    && input.requestId === digest([input.draft,target]), "未通过、草稿已修改或报告过期");
}

export function approvedVersion(report, reviewer) {
  const content = { ...report, requestId: digest([report.draft, report.target]), reviewer, at: new Date().toISOString() };
  checkReport(content, report.target, reviewer);
  return { ...content, checksum: digest(content) };
}

function run() {
  const [mode, path, reviewer] = process.argv.slice(2);
  const target = fingerprint();
  if (mode === "--fingerprint") return console.log(target);
  const ledger = read(file);
  checkLedger(ledger, mode === "--check" ? target : ledger.current);
  if (mode === "--check") return console.log("Effect review OK:", target.slice(0, 12), ledger.reviews.length);
  requireThat(["--verify","--approve"].includes(mode) && path, "use --check | --verify draft.json | --approve report.json reviewer");
  const input = read(path);
  const approve = mode === "--approve";
  const draft = approve ? input.draft : input;
  const card = read("public/cards.json").cards.find(c => c.id === draft.print);
  const base = read(core + "cards/reprints.json")[draft.cardNo] ?? draft.cardNo;
  const entry = read(core + "cards/implementations.v2.json").find(row => row.cardNo === base);
  validateDraft(draft, ledger.current, card, entry);
  requireThat(target !== ledger.current, "尚无实际变更，不得登记空版本");
  if (approve) checkReport(input, target, reviewer);
  const result = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "packages/game-core", "--maxWorkers=4"],
    { stdio: "inherit", env: { ...process.env, HRA_WRITE_ATOMS: "0" } });
  const passed = result.status === 0 && fingerprint() === target && read(file).current === ledger.current;
  const report = { draft, target, requestId: digest([draft,target]), passed, summary: "全核心回归（含 " + entry.tests.join("、") + "）" };
  if (!approve) {
    const output = path + ".report.json";
    save(output, report);
    console.log(output);
  }
  requireThat(passed, "回归未通过或测试期间版本已变化");
  if (approve) {
    ledger.reviews.push(approvedVersion(report, reviewer));
    ledger.current = target;
    checkLedger(ledger, target);
    save(file, ledger);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
