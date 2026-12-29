import { createScenarioRoster } from "./scenarioRoster";
import { effectNumberV2 } from "../cards/reprints";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card, CardDatabase } from "../../types/card";
import {
  applyAtomicOperationsV2, CARD_IMPLEMENTATIONS_V2, collectTriggeredEffectsV2,
  hashStateV2, printedAbilitiesV2, projectBattleViewV2,
} from "../index";

const catalog = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const characters = catalog.cards.filter((card) => card.card_type === 1);
const byNumber = new Map(characters.map((card) => [card.card_no, card]));

function match(definitions: readonly Card[]) {
  const samples = ["BP01-022", "BP01-004", "BP01-023", "BP01-002", "SP01-062", "SP01-017",
    "SP01-065", "SD01-012", "TB01-001", "SD04-004", "SP01-031", "SP01-052"];
  const mainDeck = [...new Set([...samples, ...byNumber.keys()])].slice(0, 50).map((no) => byNumber.get(no)!.id);
  const rushDeck = catalog.cards.filter((card) => card.card_type === 2).slice(0, 9).map((card) => card.id);
  return createScenarioRoster({
    matchId: "printed-abilities", seed: "same-seed", cardDefinitions: definitions,
    players: [{ name: "A", mainDeck, rushDeck }, { name: "B", mainDeck, rushDeck }],
  });
}

describe("English printed ability headings", () => {
  it("does not count placeholder dashes on Rush Points as abilities", () => {
    const state = match(catalog.cards.map(card => card.card_type === 2 ? { ...card, effect: "-" } : card));
    const rush = Object.values(state.cards).filter(card => card.deckKind === "rush");
    expect(rush).toHaveLength(18);
    for (const card of rush) expect(card).toMatchObject({ effectText: "", hasEffectText: false, printedKeywords: [] });
  });

  it("distinguishes printed keywords, combined headings and response activations", () => {
    expect(printedAbilitiesV2("BLOCK")).toEqual(["intercept"]);
    expect(printedAbilitiesV2("UNIQUE BLOCK,TRIG")).toEqual(["intercept", "unique"]);
    expect(printedAbilitiesV2("UNIQUE COUNTER,TRIG")).toEqual(["counter", "unique"]);
    expect(printedAbilitiesV2("COUNTER·ACTI,AUTO")).toEqual([]);
    expect(printedAbilitiesV2("UNIQUE,COUNTER·ACTI")).toEqual(["unique"]);
    expect(printedAbilitiesV2("COUNTER,COUNTER·ACTI,COUNTER")).toEqual(["counter"]);
    expect(printedAbilitiesV2("DOUBLE ATTACK,ASSAULT,AIR STRIKE")).toEqual(["combo", "assault", "airRaid"]);
    expect(printedAbilitiesV2("")).toEqual([]);
  });

  it("agrees with the registered permanent abilities of every character and its alternate prints", () => {
    const implemented = new Map(CARD_IMPLEMENTATIONS_V2.map((record) => [record.cardNo, record.effectIds]));
    expect(byNumber.size).toBe(531);
    for (const card of characters) {
      const kinds = card.abilityKinds;
      if (kinds === undefined) throw new Error(`Missing abilityKinds for ${card.id}`);
      expect(kinds, card.id).toBe(byNumber.get(card.card_no)!.abilityKinds);
      const effects = implemented.get(effectNumberV2(card.card_no))!;
      const registered = effects.filter((id) => id.startsWith("keyword-")).sort();
      const printed = printedAbilitiesV2(kinds).map((keyword) => keyword === "airRaid" ? "keyword-air-raid" : `keyword-${keyword}`);
      expect(printed.sort(), card.id).toEqual(registered);
      expect(effects.includes("no-effect"), card.id).toBe(kinds === "");
    }
  });

  it("keeps game state, hash and projections identical when only printed prose changes", () => {
    const canonical = match(catalog.cards);
    const alternate = match(catalog.cards.map((card) => card.card_type === 1
      ? { ...card, effect: "唯一 拦截\n空袭\nCOUNTER · ACTI\nทดสอบ" } : card));
    expect(alternate).toEqual(canonical);
    const expectedHash = hashStateV2(canonical);
    const alternateHash = hashStateV2(alternate);
    expect(alternateHash).toBe(expectedHash);
    for (const viewer of [0, 1] as const) {
      expect(projectBattleViewV2(alternate, viewer, alternateHash)).toEqual(projectBattleViewV2(canonical, viewer, expectedHash));
    }
    const instance = (no: string) => Object.values(alternate.cards).find((card) => card.cardNo === no)!;
    expect(instance("TB01-001").printedKeywords).toEqual(["counter", "unique"]);
    expect(instance("SD04-004").printedKeywords).toEqual(["intercept"]);
    expect(instance("BP01-002").printedKeywords).toEqual([]);
    expect(instance("SP01-065")).toMatchObject({ effectText: "UNIQUE,TRIG,ACTI", printedKeywords: ["unique"] });
    for (const no of ["SD01-012", "SP01-017"]) {
      expect(instance(no)).toMatchObject({ effectText: "", hasEffectText: false, printedKeywords: [] });
    }
  });

  it("selects a mixed AUTO heading and a true no-effect card without reading the display paragraphs", () => {
    const game = match(catalog.cards);
    const id = (owner: 0 | 1, no: string) =>
      Object.values(game.cards).find((card) => card.owner === owner && card.cardNo === no)!.instanceId;
    const agent = id(0, "BP01-022");
    const auto = id(1, "BP01-023");
    const source = id(0, "SP01-062");
    const blank = id(0, "SD01-012");
    const effect = id(0, "SP01-065");
    const { state } = applyAtomicOperationsV2({ ...game, status: "playing", decision: null, flow: { kind: "ACTION", actor: 0 } }, [
      { kind: "PLACE_FIELD", cardId: agent, destination: "vanguard" },
      { kind: "PLACE_FIELD", cardId: id(0, "BP01-004"), destination: "rear" },
      { kind: "PLACE_FIELD", cardId: auto, destination: "vanguard" },
      { kind: "PLACE_FIELD", cardId: id(1, "BP01-002"), destination: "rear" },
      { kind: "MOVE_TO_BASE", cardId: source, face: "up" },
      { kind: "MOVE_TO_HAND", cardIds: [blank, effect] },
    ]);
    const triggers = collectTriggeredEffectsV2(state, [
      { type: "CHARACTER_SUMMONED", actor: 0, cardId: agent, destination: "vanguard", paymentCardIds: [], summonKind: "action" },
      { type: "TURN_CARDS_DRAWN", actor: 0, count: 1, sourceCardId: source, contextValue: 6 },
    ]);
    expect(triggers.find((item) => item.effectId === "top-agent-widow")?.targeting?.choices).toEqual([auto]);
    const choices = triggers.find((item) => item.effectId === "hell-lord-mephisto-place")?.targeting?.choices;
    expect(choices).toContain(blank);
    expect(choices).not.toContain(effect);
  });
});
