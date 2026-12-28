#!/usr/bin/env node
// Offline only. Do not persist source paragraphs or copy any catalog assets.
import { printedLines } from "./english_headings.mjs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  CARD_IMPLEMENTATIONS_V2, applyAtomicOperationsV2, cardCoverageReportV2, createGameV2, effectRegistrySnapshotV2, getEffectV2,
} from "../packages/game-core/dist/index.js";

function readCsv(data) {
  const rows = [];
  const input = data.replace(/^\uFEFF/, "");
  const cell = /(?:"((?:[^"]|"")*)"|([^,\r\n"]*))(,|\r?\n|$)/y;
  let row = [];
  while (cell.lastIndex < input.length) {
    const match = cell.exec(input);
    if (!match) throw Error("Malformed CSV at row " + (rows.length + 1));
    row.push(match[1] === undefined ? match[2] : match[1].replaceAll('""', '"'));
    if (match[3] === ",") continue;
    if (rows.length && row.length !== rows[0].length) throw Error("Malformed CSV at row " + (rows.length + 1));
    rows.push(row);
    row = [];
  }
  const [headers, ...body] = rows;
  if (!["card_no", "card_type", "rarity", "effect"].every(k => headers?.includes(k))) throw Error("Unexpected catalog headers");
  return body.map(values => Object.fromEntries(headers.map((k, i) => [k, values[i]])));
}

const input = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL("../../downloads/en-official-20261227/cards.csv", import.meta.url));
const english = readCsv(readFileSync(input, "utf8"));
const { cards } = JSON.parse(readFileSync(new URL("../public/cards.json", import.meta.url), "utf8"));
const { admittedCardNos } = cardCoverageReportV2(cards);
const impactNos = new Set(cards.filter(card => card.card_type === 2).map(card => card.card_no));
const registered = effectRegistrySnapshotV2();
const reprints = JSON.parse(readFileSync(new URL("../packages/game-core/src/v2/cards/reprints.json", import.meta.url), "utf8"));
const implementations = new Map(CARD_IMPLEMENTATIONS_V2.map(c => [c.cardNo, c]));
const usedPrints = new Set();
const disagreements = [];
const flagged = [];
const segments = [];
const check = (ok, key, detail) => { if (!ok) flagged.push([key, detail]); };
for (const no of impactNos) {
  const prints = english.filter(card => card.card_no === no && (card.card_type === "impact"
    || (/^SD0[56]-019$/.test(no) && card.name === "RUSH POINT" && [card.level, card.power, card.attack_range].every(value => value === "-"))));
  check(prints.length > 0, no, "no matching English impact print");
  check(prints.every(card => /^-?$/.test(card.effect.trim())), no, "review impact ability");
}
const stats = { impacts: impactNos.size, cards: admittedCardNos.length, registered: registered.length, auto: 0, keywords: 0, blank: 0,
  TRIG: 0, ACTI: 0, "COUNTER·ACTI": 0, optionalTrigger: 0, once: 0, twice: 0, conditional: 0, numeric: 0 };

// One English line can produce two stages. Skip only these precise follow-up
// identities when matching printed timing; still check their manifest links.
const continuations = new Set([
  ...registered.filter(d => getEffectV2(d.cardNo, d.effectId)?.continuation).map(d => d.effectId),
  // Separate triggers sharing a printed line without a reserved scheduling priority.
  "to-the-rescue-discard", "thunder-call-select", "wisdom-curse-select", "shadow-dance-discard", "unload-rearm-place", "leave-cover-swap",
  "agent-foresight-reorder", "void-exile-witch-move", "quantum-superposition-place", "split-arrow-place",
  "quantum-collapse-enemy-base", "quantum-gate-move", "rear-guard-evacuation-move", "run-search-discard",
  "quantum-tunneling-return", "pulse-specialization-recover-pair", "void-exile-move", "run-and-search-discard",
  "spider-ally-jessica-cover", "stand-righteous-void-return", "spider-nemesis-boomerang-draw",
  "spider-nemesis-lash-banish", "hell-lord-mephisto-place", "spider-nemesis-jackal-place",
]);
const preferred = { "BP01-091": "UR", "SD02-001": "UR", "SD04-001": "UR", "SP01-009": "SR" };
// All ten inspected faces agree. Hash the actual images, not just the CSV.
const digest = data => createHash("sha256").update(data).digest("hex");
const reviewed = english.filter(v => Object.hasOwn(preferred, v.card_no)).map(v => {
  const path = "images/" + v.card_no.split("-")[0] + "/" + v.card_no + "-" + v.rarity + ".png";
  if (path !== v.file || !/^[A-Z0-9]+$/.test(v.rarity)) throw Error("Unexpected reviewed image path");
  const sha = digest(readFileSync(resolve(dirname(input), path)));
  check(sha === v.sha256, v.card_no, "image and CSV hash disagree");
  return path + " " + sha;
});
check(digest(reviewed.sort().join("\n")) === "5bd66b5fa3a11cb7d605750945bc756bd9aaeffd14a72e56ec57e35e92391dfe",
  "English print review", "reviewed face set changed");
// No accurate SP01-065 heading exists in this CSV. Bind both checked faces
// to the independently reviewed EB01-014 text instead of trusting the duplicate.
const echoPrints = {
  GR: "07dbc7aedc209e8043d9c5af3bc74c83c494850f93e3eeb33d415ab8dfb0a29a",
  MR: "8cfbcd1507967b713d188a722038c0f8994cf8260f8bc81905f5870047e35cf2",
};
check(reprints["SP01-065"] === "EB01-014", "SP01-065", "wrong effect identity");
for (const [rarity, hash] of Object.entries(echoPrints)) {
  const path = "images/SP01/SP01-065-" + rarity + ".png";
  const match = english.filter(c => c.card_no === "SP01-065" && c.rarity === rarity);
  check(match.length === 1 && match[0].file === path && match[0].sha256 === hash
    && digest(readFileSync(resolve(dirname(input), path))) === hash, "SP01-065", "review face " + rarity);
}
const timing = { TRIG: null, ACTI: "action", "COUNTER·ACTI": "response" };
function sourceZones(zone, line) {
  if (["FIELD", "BATTLE"].includes(zone) && !/turn starts/i.test(line)
      && /When (?:you attach this card to|this card attaches to)|character this card is attached to/i.test(line)) return ["attachment"];
  if (zone === "FIELD" && /remove this card from the field to your BATTLE/i.test(line)) return ["attachment"];
  if (zone === "FIELD") return ["field", "base"];
  if (["FRONT", "WING", "BACK", "BATTLE"].includes(zone)) return ["field"];
  return [zone.toLowerCase()];
}
for (const no of admittedCardNos) {
  const id = no.replace(/（[金银]）$/, "");
  const prints = english.filter(c => c.card_no === id && c.card_type === "character");
  prints.forEach(c => usedPrints.add(c));
  if (reprints[no]) {
    // import_verified_reprints verifies the text and face. Probe the shared code only once.
    const base = cards.find(c => c.card_no === reprints[no]);
    const current = cards.find(c => c.card_no === no);
    check(prints.length && base && base.name === current.name && base.abilityKinds === current.abilityKinds
      && implementations.has(reprints[no]), no, "reprint binding");
    continue;
  }
  const variants = new Set(prints.map(c => c.effect.trim().replace(/\s+/g, " ")));
  if (variants.size > 1) {
    disagreements.push(no);
    check(preferred[no], no, "review English variants before comparing");
  }
  const ref = preferred[no] ? prints.find(c => c.rarity === preferred[no]) : prints[0];
  check(ref, no, "no matching English print");
  if (!ref) continue;
  const lines = printedLines(ref.effect);
  const kinds = lines.map(l => l.split(/[（(【]/)[0]);
  const local = cards.filter(c => c.card_no === no);
  check(local.every(c => c.abilityKinds === kinds.join(",")), no, "local ability headings");
  const ids = implementations.get(no)?.effectIds ?? [];
  if (!lines.length) {
    stats.blank++;
    check(ids.includes("no-effect"), no, "blank text with active implementation");
  }
  const runtime = registered.filter(d => d.cardNo === no);
  for (const entry of runtime) check(ids.includes(entry.effectId), entry.identity, "missing manifest entry");
  const pending = runtime.filter(r => !continuations.has(r.effectId));
  for (const line of lines) {
    const heading = line.split(/[（(【]/)[0];
    if (heading === "AUTO") { stats.auto++; continue; }
    if (!Object.hasOwn(timing, heading)) { stats.keywords++; continue; }
    const [zone, limit] = line.split(/[【】]/)[1].split("/");
    const zones = sourceZones(zone, line);
    const optional = heading === "TRIG" && /\bmay\b/i.test(line.split(/if (?:you|they) do/i)[0]);
    const once = limit === "ONCE PER TURN" || (no === "EB01-007" && limit === "ONCR PER TURN");
    const twice = limit === "TWICE PER TURN";
    const conditional = /if (?:you|they) do\b/i.test(line) || (no === "SD06-003" && /if you doand\b/i.test(line));
    stats[heading]++;
    stats.once += Number(once);
    stats.twice += Number(twice);
    stats.conditional += Number(conditional);
    stats.optionalTrigger += Number(optional);
    stats.numeric += Number(/\b(?:Lv|Power|R)\s*\d/i.test(line));
    check(!limit || once || twice, no, "unknown limit " + limit);
    // Match independent clauses by event or payment, never by registration order.
    const discriminator = {
      "BP02-015": /enters VOID/i.test(line) ? "void-riposte" : "hulk-revival",
      "BP02-031": /TIMELINE/i.test(line) ? "asgard-assault" : "asgard-fallen",
      "BP02-047": /set cards/i.test(line) ? "base-discovery" : "mutant-link",
      "BP02-077": /turn ends/i.test(line) ? "wreckage-recycle" : "wreckage-barrier",
    }[no];
    const candidates = pending.filter(d => d.activation === timing[heading] && (!discriminator || d.effectId === discriminator)
      && (no !== "SD05-009" || d.trigger === (/enters the field/i.test(line) ? "CHARACTER_PLACED" : "END_TRIGGERS_PROCESSED")));
    const exact = candidates.filter(d => zones.every(z => d.sourceZones.includes(z))
      && (zones[0] !== "attachment" || d.sourceZones.length === 1));
    const match = exact.length === 1 ? exact[0] : candidates.length === 1 ? candidates[0] : undefined;
    if (!match) { check(false, no, "ambiguous or missing " + heading + " " + zone); continue; }
    pending.splice(pending.indexOf(match), 1);
    check(exact.length === 1, match.identity, "source " + zone + " -> " + match.sourceZones.join(","));
    check(match.optional === optional, match.identity, "check optional first clause");
    check((match.usage === "turn_once") === once, match.identity, "once-per-turn metadata");
    check(!twice || (["SD03-008", "BP02-009", "BP02-013"].includes(match.cardNo) && match.hasActivationGuard), match.identity, "twice-per-turn guard");
    const opponentChooses = /chosen by your opponent|your opponent places 1 of their cards/i.test(line);
    check((match.targetingActor === "opponent") === opponentChooses, match.identity, "check player choosing targets");
    segments.push({ no, line, match, conditional });
  }
  for (const extra of pending) check(false, extra.identity, "unmatched runtime entry");
}
for (const id of continuations) {
  check(registered.filter(d => d.effectId === id).length === 1, id, "missing or ambiguous continuation");
}
check(segments.length + continuations.size === registered.length, "registry", "unaccounted definitions");

// Keep the committed regression set synchronized with the English conditionals.
const expectedChains = JSON.parse(readFileSync(new URL("../packages/game-core/src/v2/__tests__/conditional-effects.json", import.meta.url), "utf8"));
const conditionalIds = segments.filter(item => item.conditional).map(({ match }) => match.identity).sort();
check(JSON.stringify(conditionalIds) === JSON.stringify(Object.keys(expectedChains).sort()), "If you do", "conditional test coverage differs from English text");

// Independent target probes. Use only lines where the final literal Lv/Power
// threshold applies to the selected character, not the trigger or a payment.
const probes = {
  "BP02-015": ["enemy", "battle"], "PB02-002": ["enemy", "battle"], "BP02-064": ["enemy", "field"],
  "BP01-013": ["enemy", "battle"], "BP01-014": ["enemy", "battle"],
  "BP01-015": ["enemy", "battle"], "BP01-016": ["enemy", "battle"],
  "BP01-018": ["enemy", "battle"], "BP01-028": ["ally", "base"],
  "BP01-030": ["ally", "field"], "BP01-063": ["enemy", "battle"],
  "BP01-095": ["enemy", "battle"], "PB01-010": ["ally", "battle"],
  "SD01-014": ["enemy", "battle"], "SD04-005": ["ally", "field"],
  "SD04-014": ["ally", "field"], "BP01-119": ["ally", "field"],
  "SP01-023": ["ally", "battle"], "SP01-041": ["enemy", "battle"],
  "SP01-044": ["either", "base"], "SP01-050": ["enemy", "retreat"],
  "SP01-080": ["enemy", "opposite"], "TB01-001": ["enemy", "field"],
  "TB01-001（金）": ["enemy", "field"], "TB01-001（银）": ["enemy", "field"],
};
const local = new Map(cards.filter(c => c.card_type === 1).map(c => [c.name, c.id]));
const deck = { mainDeck: [...local.values()].slice(0, 50), rushDeck: Array(9).fill(cards.find(c => c.card_type === 2).id) };
const sample = createGameV2({ matchId: "effect-audit", seed: "english", cardDefinitions: cards,
  players: [{ ...deck, name: "A" }, { ...deck, name: "B" }] });
let probesRun = 0, failedFirstSteps = 0, randomEffects = 0;
function auditRandom(no, line, match) {
  const state = structuredClone(sample);
  const actor = state.activePlayer;
  const enemy = 1 - actor;
  const player = state.players[actor];
  const opponent = state.players[enemy];
  const source = player.deck.shift();
  player.field.rear.push(source);
  player.field.vanguard.push(player.deck.shift());
  Object.assign(state.cards[source], { cardNo: no, attribute: 4 });
  for (const id of player.hand) state.cards[id].features = ["蛛网"];
  opponent.baseCovered.push(...opponent.deck.splice(0, 3));
  const effect = getEffectV2(no, match.effectId);
  const targets = effect.targeting?.(state, actor, source);
  const hidden = new Set([...opponent.baseCovered, ...opponent.hand]);
  check(!targets?.choices.some(id => hidden.has(id) || id.startsWith("hidden:")), match.identity, "random pick exposed");
  const variable = /randomly retreat X/i.test(line);
  if (no === "PB02-018") player.retreat.push(player.deck.shift());
  const choice = no === "PB02-018" ? player.retreat[0] : variable ? "mode:random-base:2" : player.hand[0];
  if (targets) check(targets.choices.includes(choice), match.identity, "missing mode or cost");
  const ops = effect.buildOperations(state, actor, source, targets ? [choice] : []);
  const kind = /prune .*set cards? in BASE/i.test(line) ? "BANISH_RANDOM_COVERED" : /set cards? in BASE/i.test(line) ? "RETREAT_RANDOM_BASE_COVERED"
    : /reveal/i.test(line) ? "REVEAL_RANDOM_HAND" : /face down/i.test(line) ? "COVER_RANDOM_HAND" : null;
  const count = variable ? 2 : Number(/(\d+) of your opponent/i.exec(line)?.[1]);
  const random = ops.filter(op => op.kind === kind);
  check(random.length === 1 && random[0].actor === enemy && (random[0].count ?? 1) === count,
    match.identity, "check random operation, player and count");
  check(cards.filter(c => c.card_no === no).every(c => c.effect.includes("随机")), match.identity, "local random text");
  randomEffects++;
}
const probed = new Set();
const probedCards = new Set();
for (const { no, line, match, conditional } of segments) {
  if (/\brandom(?:ly)?\b/i.test(line)) auditRandom(no, line, match);
  if (/\bturn starts\b/i.test(line)) check(match.trigger === "TURN_STARTED", match.identity, "turn start must precede draw");
  if (!probes[no]) continue;
  const threshold = [...line.matchAll(/\b(Lv|Power)\s*(\d+)(?: or (below|lower|above|higher))?/gi)].at(-1);
  if (!threshold) continue;
  const [side, region] = probes[no];
  const zone = region === "opposite" ? line.startsWith("TRIG【BASE") ? "base" : "battle" : region;
  const [, field, value, comparison] = threshold;
  const stat = field.toLowerCase() === "lv" ? "level" : "power";
  const effect = getEffectV2(no, match.effectId);
  probed.add(match.identity);
  probedCards.add(no);
  for (const delta of [-1, 0, 1]) {
    const score = Number(value) + delta;
    if (stat === "level" && (score < 1 || score > 6)) continue;
    const meets = !delta || (delta < 0 ? ["below", "lower"] : ["above", "higher"]).includes(comparison);
    const state = structuredClone(sample);
    const actor = state.activePlayer;
    Object.assign(state, { status: "playing", flow: { kind: "ACTION", actor }, decision: null });
    const enemy = 1 - actor;
    const player = state.players[actor];
    const source = player.deck.shift();
    const origin = match.sourceZones[0];
    const container = origin === "base" ? player.baseCards : origin === "field" ? player.field.rear : player[origin];
    container.push(source);
    Object.assign(state.cards[source], { cardNo: no, level: 5, power: 5000, features: ["机械"] });
    const targets = [];
    for (const seat of [actor, enemy]) {
      const p = state.players[seat];
      for (const [label, destination] of [["battle", p.field.vanguard], ["base", p.baseCards], ["retreat", p.retreat]]) {
        const target = p.deck.shift();
        destination.push(target);
        Object.assign(state.cards[target], { cardNo: "NEUTRAL", printedKeywords: [], features: ["人类"], attribute: 1, [stat]: score });
        const rightZone = zone === label || (zone === "field" && label !== "retreat");
        targets.push({ target, expected: meets && rightZone && (side === "either" || (side === "ally") === (seat === actor)), label, seat });
      }
    }
    const choices = effect.targeting(state, actor, source).choices;
    for (const { target, expected, label, seat } of targets) {
      check(choices.includes(target) === expected, match.identity, [stat, score, seat === actor ? "own" : "enemy", label, expected ? "missing" : "unexpected"].join(" "));
      probesRun++;
    }
    // A once-legal target can become immovable before resolution. No follow-up
    // cover or banishment should execute after a blocked move.
    if (conditional && delta === 0 && ["BP01-013", "SP01-041"].includes(no)) {
      const target = targets.find(t => t.expected).target;
      const operations = effect.buildOperations(state, actor, source, [target]);
      const ok = applyAtomicOperationsV2(state, operations, source);
      check(ok.trace.length === 2 && ok.trace.every(step => step.succeeded), match.identity, "valid two-stage execution");
      state.usage.movementBlockedCardIds.push(target);
      const rejected = applyAtomicOperationsV2(state, operations, source);
      check(!rejected.trace.some(step => step.succeeded) && rejected.state.players[enemy].field.vanguard.includes(target),
        match.identity, "follow-up executed after a prohibited move");
      failedFirstSteps++;
    }
  }
}
for (const no of Object.keys(probes)) check(probedCards.has(no), no, "expected numeric target fixture did not run");
console.log({ ...stats, csvRows: english.length, distinctMatchedPrints: usedPrints.size,
  comparedSegments: segments.length, targetEffects: probed.size, targetProbes: probesRun, failedFirstSteps,
  reviewedImages: reviewed.length + Object.keys(echoPrints).length, randomEffects, disagreements, flagged: flagged.length });
if (flagged.length) {
  for (const [key, detail] of flagged) console.error(key, detail);
  process.exitCode = 1;
}
