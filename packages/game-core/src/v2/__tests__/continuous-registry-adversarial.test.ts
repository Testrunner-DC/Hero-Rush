import { createScenarioRoster } from "./scenarioRoster";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card, CardDatabase } from "../../types/card";
import {
  attackOpportunityLimitV2, effectiveKeywordsV2, effectiveValueV2, isCardEffectSuppressedV2,
  validateStateInvariantsV2, type GameStateV2, type OfficialKeywordV2,
} from "../index";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const characters = [...new Map(cards.filter(c => c.card_type === 1).map(c => [c.card_no, c])).values()];
const controls = characters.filter(c => c.abilityKinds === "");
const character = (no: string) => characters.find(c => c.card_no === no)!;
const inhibitor = characters.find(c => c.card_no === "SP01-067")!;
const rushDeck = Array(9).fill(cards.find(c => c.card_type === 2)!.id);
const printed: Record<string, OfficialKeywordV2> = {
  UNIQUE: "unique", COUNTER: "counter", BLOCK: "intercept", ASSAULT: "assault", "DOUBLE ATTACK": "combo", "AIR STRIKE": "airRaid",
  "QUICK ATTACK": "quickAttack", ONSLAUGHT: "onslaught",
};

// Create a real print at every position. Vanilla allies prevent unrelated auras
// from changing the printed baseline. Supporting cards in the deck stay there.
function fixture(source: Card) {
  const roster = [source, inhibitor, ...controls];
  const names = new Set(roster.map(c => c.name));
  for (const card of characters) {
    if (names.has(card.name)) continue;
    names.add(card.name);
    roster.push(card);
    if (roster.length === 50) break;
  }
  const player = { name: "probe", mainDeck: roster.map(c => c.id), rushDeck };
  const state = createScenarioRoster({ matchId: "passives", seed: "control", players: [player, player], cardDefinitions: cards });
  const actor = state.activePlayer;
  state.decision = null;
  state.status = "playing";
  state.flow = { kind: "ACTION", actor };
  const own = state.players[actor];
  const opposing = state.players[actor === 0 ? 1 : 0];
  const put = (seat: typeof own, destination: string[], definition: Card) => {
    const index = seat.deck.findIndex(id => state.cards[id].definitionId === definition.id);
    if (index < 0) throw new Error(definition.id);
    const [id] = seat.deck.splice(index, 1);
    destination.push(id);
    return id;
  };
  for (const p of state.players) p.deck.push(...p.hand.splice(0));
  const id = put(own, own.field.vanguard, source);
  const blocker = put(own, own.hand, inhibitor);
  const others = [
    put(own, own.field.flankLeft, controls[0]), put(own, own.field.rear, controls[3]),
    put(opposing, opposing.field.vanguard, controls[1]), put(opposing, opposing.field.flankLeft, controls[2]),
    put(opposing, opposing.field.rear, controls[3]),
  ];
  put(own, own.baseCovered, controls[4]);
  put(own, own.baseCovered, controls[5]);
  return { state, own, others, id, blocker };
}

function values(state: GameStateV2, id: string) {
  return {
    level: effectiveValueV2(state, id, "level"), power: effectiveValueV2(state, id, "power"),
    range: effectiveValueV2(state, id, "range"), keywords: effectiveKeywordsV2(state, id),
    attacks: attackOpportunityLimitV2(state, id),
  };
}

describe("V2 continuous and printed ability boundaries", () => {
  it("includes all admitted characters and AUTO printings", () => {
    expect(characters.length).toBeGreaterThanOrEqual(290);
    expect(characters.filter(c => c.abilityKinds?.includes("AUTO")).length).toBeGreaterThanOrEqual(75);
  });

  it.each([
    ["SD01-002", 2, 2500], ["SD01-016", 0, 1000], ["SP01-033", 1, 1000],
  ] as const)("%s modifies only the attached host, then expires on detachment", (no, extraRange, extraPower) => {
    const { state, own, id, others } = fixture(character(no));
    const host = others[0];
    const baseline = values(state, host);
    const opponent = values(state, others[2]);
    state.attachments[host] = own.field.vanguard.splice(0, 1);
    expect(values(state, host)).toEqual({ ...baseline, range: baseline.range + extraRange, power: baseline.power + extraPower });
    expect(values(state, others[2])).toEqual(opponent);
    delete state.attachments[host];
    own.retreat.push(id);
    expect(values(state, host)).toEqual(baseline);
    expect(validateStateInvariantsV2(state)).toEqual([]);
  });

  it("applies SD03-011 pressure to the opposite wing or front according to the source position", () => {
    const { state, own, others } = fixture(character("SD03-011"));
    const [, , front, wing] = others;
    expect(values(state, wing).power).toBe(state.cards[wing].power - 1000);
    expect(values(state, front).power).toBe(state.cards[front].power);
    own.field.flankRight.push(own.field.vanguard.pop()!);
    expect(values(state, wing).power).toBe(state.cards[wing].power);
    expect(values(state, front).power).toBe(state.cards[front].power - 500);
  });

  it("recomputes SD03-004 when it moves from rear to base", () => {
    const { state, own, id } = fixture(character("SD03-004"));
    [own.field.rear, own.field.vanguard] = [own.field.vanguard, own.field.rear];
    expect(values(state, id)).toMatchObject({ level: 3, range: 3 });
    own.baseCards.push(own.field.rear.pop()!);
    expect(values(state, id)).toMatchObject({ level: 4, range: 1 });
  });

  it("SD01-017 gains a second attack only while alone in battle", () => {
    const { state, own, id } = fixture(character("SD01-017"));
    expect(attackOpportunityLimitV2(state, id)).toBe(1);
    own.baseCards.push(own.field.flankLeft.pop()!, own.field.rear.pop()!);
    expect(attackOpportunityLimitV2(state, id)).toBe(2);
    own.field.rear.push(own.baseCards.pop()!);
    expect(attackOpportunityLimitV2(state, id)).toBe(1);
  });

  it.each([["SD02-001", "power", 1000], ["SD02-002", "range", 1]] as const)(
    "%s counts only face-down base cards", (no, stat, delta) => {
      const { state, own, id } = fixture(character(no));
      for (const count of [2, 1, 0]) {
        expect(effectiveValueV2(state, id, stat)).toBe(state.cards[id][stat] + count * delta);
        if (count) own.baseCards.push(own.baseCovered.pop()!);
      }
    },
  );

  it.each(characters)("$card_no preserves printed abilities, suppresses effects, and never projects covered auras", card => {
    const { state, own, others, id, blocker } = fixture(card);
    const headings = (card.abilityKinds ?? "").split(",").flatMap(k => k.startsWith("UNIQUE ") ? ["UNIQUE", k.slice(7)] : [k]);
    const keywords = headings.map(k => printed[k]).filter(Boolean);
    expect([...state.cards[id].printedKeywords].sort()).toEqual([...keywords].sort());
    const live = values(state, id);
    expect(live.keywords).toEqual(expect.arrayContaining(keywords));
    for (const n of [live.level, live.power, live.range]) expect(Number.isFinite(n) && n >= 0).toBe(true);
    expect(live.attacks).toBe(live.keywords.includes("combo") ? 2 : 1);
    expect(validateStateInvariantsV2(state)).toEqual([]);

    // Preserve all names, features, levels and occupied slots in the control.
    // Only disable card-specific code paths to detect an aura leaking from a
    // covered or suppressed source, independently of a second card's text.
    const checkOthers = () => {
      const neutral = { ...state, cards: { ...state.cards, [id]: { ...state.cards[id], cardNo: "control" } } };
      expect(others.map(target => values(state, target))).toEqual(others.map(target => values(neutral, target)));
    };
    state.attachments[id] = own.hand.splice(0, 1);
    // These hosts disable the attached silencer itself. Exercise explicit suppression instead.
    const absorbs = card.card_no === "BP02-011" || card.card_no === "BP02-044";
    if (absorbs) {
      expect(isCardEffectSuppressedV2(state, blocker)).toBe(true);
      expect(isCardEffectSuppressedV2(state, id)).toBe(false);
      state.usage.suppressedCardIds = [id];
    }
    expect(isCardEffectSuppressedV2(state, id)).toBe(true);
    state.keywordGrants.push({ id: "probe", sourceCardId: blocker, targetCardId: id, keyword: "combo", duration: "turn" });
    expect(values(state, id)).toEqual({ level: card.cost, power: Number(card.power), range: card.r ?? 1,
      keywords: keywords.includes("unique") ? ["unique"] : [], attacks: 1 });
    checkOthers();
    if (absorbs) delete state.usage.suppressedCardIds;
    own.hand.push(...state.attachments[id]);
    delete state.attachments[id];
    expect(attackOpportunityLimitV2(state, id)).toBe(2);
    state.keywordGrants.pop();
    expect(values(state, id)).toEqual(live);

    own.baseCovered.push(own.field.vanguard.pop()!);
    checkOthers();
    own.retreat.push(own.baseCovered.pop()!);
    checkOthers();
    expect(validateStateInvariantsV2(state)).toEqual([]);
  });
});
