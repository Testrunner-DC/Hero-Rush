// Run after build:packages. Synthetic positions, no player snapshots or card art.
import { readFileSync } from "node:fs";
import { createGameV2, effectiveValueV2, effectiveKeywordsV2, printedAbilitiesV2,
  executeAuthoritativeCommandV2, validateStateInvariantsV2, ENGINE_VERSION_V2 } from "@hero-rush/game-core";

const { cards } = JSON.parse(readFileSync(new URL("../public/cards.json", import.meta.url)));
const allBattles = process.argv.includes("--all-battles");
const follow = process.argv.includes("--follow-decisions") ? await import("./audit_battle_followups.mjs") : null;
const pool = [...new Map(cards.filter(c => c.card_type === 1).map(c => [c.card_no, c])).values()];
if (pool.length < 531) throw Error("Incomplete character catalog");
const shard = process.argv.find(arg => arg.startsWith("--shard="))?.slice(8) ?? "0/1";
const [index, count] = shard.split("/").map(Number);
if (!/^\d+\/\d+$/.test(shard) || count < 1 || count > 64 || index >= count || (count > 1 && !allBattles))
  throw Error("Expected --all-battles --shard=0/8");
const attackerNos = pool.filter((_, i) => i % count === index).map(c => c.card_no);
const deck = { name: "probe", mainDeck: [...new Map(pool.map(c => [c.name, c.id])).values()].slice(0, 50),
  rushDeck: Array(9).fill(cards.find(c => c.card_type === 2).id) };
const state = createGameV2({ matchId: "pairs", seed: "P41", players: [deck, deck], cardDefinitions: cards });
const actor = state.activePlayer, enemy = 1 - actor;
const [attackerId, defenderId] = [actor, enemy].map(seat => {
  const p = state.players[seat];
  p.deck.push(...p.hand.splice(0));
  const id = p.deck.pop();
  p.field.vanguard.push(id);
  return id;
});
state.status = "playing";
state.turnNumber = 3;
state.decision = null;
state.flow = { kind: "BATTLE_RESPONSE", actor, priority: actor };
state.battle = { order: ["vanguard"], cursor: 0, attackerId, target: { kind: "character", cardId: defenderId },
  priorityPlayer: actor, attackedCardIds: [attackerId], consecutivePasses: 1, responseSummoned: [false, false] };
const instances = id => pool.map(c => ({
  ...state.cards[id], definitionId: c.id, cardNo: c.card_no, name: c.name, attribute: c.attribute,
  level: c.cost, range: c.r, power: Number(c.power), features: c.feature_text?.split("/") ?? [],
  hasEffectText: !!c.abilityKinds, effectText: c.abilityKinds ?? "", printedKeywords: printedAbilitiesV2(c.abilityKinds ?? ""),
}));
const attackers = instances(attackerId), defenders = instances(defenderId);
const stats = ["level", "range", "power"];
const muted = { ...state, usage: { ...state.usage, suppressedCardIds: [attackerId, defenderId] } };
const tally = { ties: 0, invalidated: 0, pairs: 0, modified: 0, noAttack: 0, passed: 0, decisions: 0 };
function checkCard(card) {
  const id = card.instanceId;
  let changed = false;
  let range = 0, power = 0;
  for (const stat of stats) {
    const value = effectiveValueV2(state, id, stat);
    if (!Number.isSafeInteger(value) || value < 0) throw Error("Invalid " + stat + " " + value);
    if (stat === "range") range = value;
    if (stat === "power") power = value;
    if (value !== card[stat]) changed = true;
    if (effectiveValueV2(muted, id, stat) !== card[stat]) throw Error("Suppression leaked " + stat);
  }
  const live = effectiveKeywordsV2(state, id);
  if (new Set(live).size !== live.length || card.printedKeywords.some(k => !live.includes(k))) throw Error("Keyword mismatch");
  const keep = card.printedKeywords.filter(k => k === "unique");
  if (effectiveKeywordsV2(muted, id).join() !== keep.join()) throw Error("Suppression violated 305.6");
  return { range, power, changed: changed || live.length !== card.printedKeywords.length };
}

// Every ordered pair is probed for characteristics, including zero range and
// zero power positions before state checks. Response passes include
// attacks invalidated by a distance change or an attack prohibition.
for (const [i, a] of attackers.entries()) {
  if (i % count !== index) continue;
  state.cards[attackerId] = a;
  for (const [j, b] of defenders.entries()) {
    state.cards[defenderId] = b;
    try {
      const left = checkCard(a), right = checkCard(b);
      tally.pairs++;
      if (left.changed || right.changed) tally.modified++;
      if (!left.range || !left.power || !right.power) { tally.noAttack++; continue; }
      if (!allBattles && i !== j && (i + 1) % defenders.length !== j && !["BP01-082", "SP01-052", "BP02-034", "BP02-058"].includes(b.cardNo)) continue;
      const result = executeAuthoritativeCommandV2(state, {
        actor, expectedRevision: state.revision, commandId: "pair-" + i + "-" + j, command: { type: "PASS_PRIORITY" },
      });
      if (!result.ok) throw Error(result.message);
      const issues = validateStateInvariantsV2(result.state);
      if (issues.length) throw Error(JSON.stringify(issues));
      const battle = result.events.find(e => e.type === "CHARACTER_BATTLE_RESOLVED");
      // An initially valid declaration can lose its target during responses.
      // Test the two printed exceptions independently of the admission helper.
      const invalid = a.cardNo === "SD05-007" || (b.cardNo === "BP02-058" && left.range < 3);
      if (invalid) {
        // AIR STRIKE still permits the occupied front breach at distance one.
        const event = result.events.find(e => e.type === "ATTACK_TARGET_INVALIDATED");
        if (battle || !event || event.canReselect !== (a.cardNo !== "SD05-007" && (left.range >= 2 || a.printedKeywords.includes("airRaid")))) {
          throw Error("Unexpected invalidation or re-selection");
        }
        tally.invalidated++;
        continue;
      }
      if (!battle) throw Error("Battle did not resolve");
      const tied = left.power === right.power;
      const winner = tied ? null : left.power > right.power ? attackerId : defenderId;
      const losses = [attackerId, defenderId].filter(id => id !== winner);
      if (battle.tied !== tied || battle.winnerCardId !== winner || battle.defeatedCardIds.length !== losses.length
        || losses.some(id => !battle.defeatedCardIds.includes(id))) throw Error("Unexpected combat verdict");
      // Validate the departure event separately. Later triggers may move the card again.
      const retreats = result.events.find(e => e.type === "CARDS_RETREATED" && e.reason === "battle")?.cardIds ?? [];
      const frontProtection = ["SD02-003", "LP01-021"];
      const expected = losses.filter(id => !tied || (!frontProtection.includes(state.cards[id].cardNo)
        && !(id === attackerId && a.printedKeywords.includes("quickAttack"))));
      if (expected.length !== retreats.length || expected.some(id => !retreats.includes(id))) {
        throw Error("Incorrect retreat after combat");
      }
      if (tied) tally.ties++;
      tally.passed++;
      if (result.state.decision) {
        tally.decisions++;
        follow?.visit(result.state, a.cardNo + "/" + b.cardNo);
      }
    } catch (error) {
      throw Error(a.cardNo + " vs " + b.cardNo + " — " + error.message, { cause: error });
    }
  }
}
if (tally.pairs !== attackerNos.length * pool.length || !tally.modified || !tally.passed) throw Error("Incomplete probe");
if (allBattles && tally.passed + tally.invalidated + tally.noAttack !== tally.pairs) throw Error("Missing battle verdict");
const partition = count === 1 ? {} : {shard, attackerNos};
console.log(JSON.stringify({ allBattles, engine: ENGINE_VERSION_V2, characters: pool.length, ...partition, ...tally, followups: follow?.summary }));
if (follow && (follow.summary.failed || !tally.decisions || follow.summary.started !== tally.decisions)) process.exitCode = 1;
