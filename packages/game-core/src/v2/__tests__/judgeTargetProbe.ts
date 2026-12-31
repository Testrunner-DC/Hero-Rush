import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Card, CardDatabase } from "../../types/card";
import { createGameV2, effectiveValueV2, type AttackTargetV2, type FieldZoneV2, type GameStateV2 } from "../index";
import { attackIssueV2, attackTargetsV2 } from "../battleAdmission";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const pool = new Map(cards.filter(c => c.card_type === 1).map(c => [c.card_no, c]));
const rushDeck = Array(9).fill(cards.find(c => c.card_type === 2)!.id);
const zones = ["vanguard", "flankLeft", "flankRight", "rear"] as const;
// 303.2.a.4.3.1: count adjacent ranks on the printed board. Never call the
// engine distance, range or keyword helpers to derive the expected targets.
const depth = { vanguard: 0, flankLeft: 1, flankRight: 1, rear: 2 };
const masks = Array.from({ length: 16 }, (_, m) => m);
const population = masks.map(m => zones.filter((_, i) => m & (1 << i)).length);

function deck(numbers: string[]) {
  const selected = numbers.map(no => pool.get(no)!);
  const names = new Set(selected.map(c => c.name));
  const colors = new Set(selected.map(c => c.attribute));
  for (const c of pool.values()) {
    if (selected.length === 50) break;
    if (names.has(c.name) || (colors.size >= 2 && !colors.has(c.attribute))) continue;
    colors.add(c.attribute);
    names.add(c.name);
    selected.push(c);
  }
  return { name: "target", mainDeck: selected.map(c => c.id), rushDeck };
}

// Synthetic attack windows, including pre-state-check zero-power positions.
// Actual deck instances and printed texts. No assumption every combination
// can be reached in a game, or that this tests post-declaration effects.
function scene(own: string[], foe: string[]) {
  const s = createGameV2({ matchId: "oracle", seed: "range", openingOrder: "first", cardDefinitions: cards,
    players: [deck(own), deck(foe)] });
  s.status = "playing";
  s.turnNumber = 3;
  s.decision = null;
  function pull(seat: 0 | 1, numbers: string[]) {
    const p = s.players[seat];
    p.deck.push(...p.hand.splice(0));
    return numbers.map(no => {
      const i = p.deck.findIndex(id => s.cards[id].cardNo === no);
      if (i < 0) throw Error(no);
      return p.deck.splice(i, 1)[0];
    });
  }
  const [id, ...allies] = pull(0, own);
  const opposing = pull(1, foe);
  s.battle = { order: [...zones], cursor: 0, attackerId: id, attackedCardIds: [], target: null,
    consecutivePasses: 0, priorityPlayer: null, responseSummoned: [false, false] };
  const place = (zone: FieldZoneV2, mask: number) => {
    s.flow = { kind: "BATTLE_ATTACK", actor: 0, zone, attackerId: id };
    s.battle!.cursor = zones.indexOf(zone);
    for (const [i, z] of zones.entries()) {
      s.players[0].field[z] = z === zone ? [id] : [];
      s.players[1].field[z] = (mask & (1 << i)) && opposing[i] ? [opposing[i]] : [];
    }
    s.players[1].hand = opposing.filter((_, i) => !(mask & (1 << i)));
  };
  return { s, id, allies, opposing, place };
}

const targetKey = (t: AttackTargetV2) => t.kind === "character" ? t.cardId : "gap:" + t.zone;
function targets(s: GameStateV2, id: string) {
  return attackTargetsV2(s, 0, id).map(targetKey).sort().join(",");
}

function expected(zone: FieldZoneV2, occupied: number, opposing: string[], range: number,
  air: boolean, distanceOverride?: (i: number) => number | undefined) {
  const result: string[] = [];
  for (const [i, to] of zones.entries()) {
    const distance = 1 + depth[zone] + depth[to];
    const present = Boolean(occupied & (1 << i));
    if (present && (distanceOverride?.(i) ?? distance) <= range) result.push(opposing[i]);
    if ((!present || air) && distance <= range) result.push("gap:" + to);
  }
  return result.sort().join(",");
}

// Card-text oracle restricted to one ally (the attacker), empty hands on our
// side, no base/retreat/attachments and vanilla opposing Lv3s except the
// optional 6500-power Lv6 vanguard. Unmet conditions keep the printed R.
function soloRange(c: Card, zone: FieldZoneV2, mask: number, heavy: boolean) {
  const front = Boolean(mask & 1);
  const strong = heavy && front;
  const count = population[mask];
  const flank = depth[zone] === 1;
  const base = c.r ?? 1;
  switch (c.card_no) {
    case "BP01-031": return base + Number(flank);
    case "BP01-055": return base + (strong ? 2 : 0);
    case "BP01-071": return base + (flank ? 2 : 0);
    case "BP01-079": return base + Number(zone === "rear" && strong);
    case "BP01-084": return base + Number(zone === "vanguard" && count === 1);
    case "BP01-088": return base + (strong ? 3 : 0);
    case "BP01-089": return base + Number(strong);
    case "BP01-097": return zone === "vanguard" ? 3 : base;
    case "BP01-117": return base + Number(zone === "vanguard" && front);
    case "SD03-004": case "LP01-040": return base + (zone === "rear" ? 2 : 0);
    case "SP01-033": return base + Number(count === 1);
    case "SP01-045": return 0;
    case "BP02-019": case "BP02-090": case "BP02-093": return 1;
    case "BP02-057": return base + Number(count > 1);
    case "BP02-078": return base + 7 - count;
    default: return base;
  }
}
const light = ["SD03-014", "SD03-014", "SD03-014", "SD04-010"];
const heavy = ["BP01-001", "SD03-014", "SD03-014", "SD03-014"];

for (const mode of ["normal", "heavy", "air", "suppressed", "forbidden"] as const) {
  test("303.2.a.4.3.1 all character numbers x 4 ranks x 16 opposing boards / " + mode, () => {
    expect(pool.size).toBeGreaterThanOrEqual(531);
    const issues = new Map<string, string>();
    let count = 0;
    for (const [no, c] of pool) {
      const { s, id, opposing, place } = scene([no], mode === "heavy" ? heavy : light);
      if (mode === "air") s.keywordGrants.push({ id: "air", sourceCardId: id, targetCardId: id, keyword: "airRaid", duration: "turn" });
      if (mode === "suppressed") s.usage.suppressedCardIds = [id];
      if (mode === "forbidden") s.usage.attackBlockedCardIds = [id];
      const muted = mode === "suppressed";
      const blocked = mode === "forbidden" || (!muted && no === "SD05-007");
      const air = mode === "air" || (!muted && no === "SP01-052");
      const rear = !muted && no === "BP01-049" ? (i: number) => i === 3 ? 1 : undefined : undefined;
      for (const zone of zones) for (const mask of masks) {
        place(zone, mask);
        const range = muted ? c.r ?? 1 : soloRange(c, zone, mask, mode === "heavy");
        const want = blocked ? "" : expected(zone, mask, opposing, range, air, rear);
        const got = targets(s, id);
        const actualRange = effectiveValueV2(s, id, "range");
        if ((got !== want || range !== actualRange) && !issues.has(no)) {
          issues.set(no, `${zone} mask=${mask}: R${range} [${want}] vs R${actualRange} [${got}]`);
        }
        count++;
      }
    }
    expect(count).toBe(pool.size * 64);
    expect([...issues]).toEqual([]);
  }, 120_000);
}

// Mirror the catalogue into every defending slot. The other three slots
// contain only SD03-014s (or SD04-010 if the featured card has that name).
for (const [attacker, base] of [["SD03-014", 2], ["SD04-010", 3], ["PB02-005", 4]] as const) {
  test("303.2.a.4.3.1 defending card x slot x attacking rank x 8 other occupancies / " + attacker, () => {
    const issues = new Map<string, string>();
    let count = 0;
    for (const [no, c] of pool) {
      const filler = c.name === pool.get("SD03-014")!.name ? "SD04-010" : "SD03-014";
      const { s, id, opposing, place } = scene([attacker], [no, filler, filler, filler]);
      for (let slot = 0; slot < 4; slot++) {
        if (slot) [opposing[slot - 1], opposing[slot]] = [opposing[slot], opposing[slot - 1]];
        for (const zone of zones) for (const mask of masks) {
          if (!(mask & (1 << slot))) continue;
          place(zone, mask);
          let range: number = base;
          if (zone === "vanguard") {
            if (no === "BP02-054") range = Math.max(0, base - (4 - population[mask]));
            if (no === "PB02-010") range--;
            if (no === "BP02-098" && slot === 3) range = 0;
          }
          const override = no === "BP02-058" && zone === "vanguard" ? (i: number) => i === slot ? 3 : undefined : undefined;
          const want = expected(zone, mask, opposing, range, false, override);
          const got = targets(s, id);
          if (got !== want && !issues.has(no)) issues.set(no, `${zone} -> ${zones[slot]} mask=${mask} [${want}] vs [${got}]`);
          count++;
        }
      }
    }
    expect(count).toBe(pool.size * 128);
    expect([...issues]).toEqual([]);
  }, 120_000);
}

// Check both the returned list and admission of each concrete candidate,
// including cards out of play and occupied breaches. SD04-010 is R3.
test("301.20 / 305.5 Air Raid intersects attachment and additional-attack prohibitions", () => {
  const numbers = ["BP01-001", "SD03-014", "BP01-001", "SD03-014"];
  const { s, id, opposing, allies: [witch, punk], place } = scene(["SD04-010", "BP01-098", "SP01-077"], numbers);
  let checks = 0;
  for (const bits of masks) {
    const lv6 = Boolean(bits & 1), front = Boolean(bits & 2), air = Boolean(bits & 4), second = Boolean(bits & 8);
    s.attachments[id] = [...(lv6 ? [witch] : []), ...(front ? [punk] : [])];
    s.players[0].hand = [witch, punk].filter(card => !s.attachments[id].includes(card));
    s.keywordGrants = air ? [{ id: "air", sourceCardId: id, targetCardId: id, keyword: "airRaid", duration: "turn" }] : [];
    s.usage.characterOnlyAdditionalAttackCardIds = second ? [id] : [];
    s.battle!.attackedCardIds = second ? [id] : [];
    for (const zone of zones) for (const mask of masks) {
      place(zone, mask);
      const allowed = new Set<string>();
      for (const [i, to] of zones.entries()) {
        const inRange = depth[zone] + depth[to] < 3 && (!front || i === 0);
        const present = Boolean(mask & (1 << i));
        if (present && inRange && (!lv6 || i % 2 === 0)) allowed.add(opposing[i]);
        if ((!present || air) && inRange && !second && !lv6) allowed.add("gap:" + to);
        const candidates: AttackTargetV2[] = [{ kind: "character", cardId: opposing[i] }, { kind: "breach", zone: to }];
        for (const t of candidates) {
          const issue = attackIssueV2(s, 0, id, t);
          if ((issue === null) !== allowed.has(targetKey(t))) throw Error(JSON.stringify({ bits, zone, mask, t, issue }));
          checks++;
        }
      }
      expect(targets(s, id)).toBe([...allowed].sort().join(","));
    }
  }
  expect(checks).toBe(8192);
});

test("PB02-007: a second Guardian locks rear only; suppression restores it", () => {
  const { s, id, opposing, place } = scene(["SD04-010"], ["PB02-007", "PB02-005", "SD03-014", "SD03-014"]);
  for (const muted of [false, true]) for (const zone of zones) for (const mask of masks) {
    place(zone, mask);
    s.usage.suppressedCardIds = muted ? [opposing[0]] : [];
    const locked = !muted && zone === "rear" && (mask & 3) === 3;
    expect(targets(s, id)).toBe(locked ? "" : expected(zone, mask, opposing, 3, false));
  }
});

test("BP02-020: only another same-name field character blocks this attacker", () => {
  const { s, id, opposing, allies: [twin], place } = scene(["BP02-020", "BP02-020"], light);
  for (const zone of zones) for (const mask of masks) {
    place(zone, mask);
    s.players[0].baseCards = [twin];
    expect(targets(s, id)).toBe(expected(zone, mask, opposing, 3, false));
    s.players[0].baseCards = [];
    s.players[0].field[zone === "rear" ? "vanguard" : "rear"] = [twin];
    expect(targets(s, id)).toBe("");
  }
});
