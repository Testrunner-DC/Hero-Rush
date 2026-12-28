import { describe, expect, it } from "vitest";
import { applyAtomicOperationsV2, collectTriggeredEffectsV2, prepareTriggerResolutionV2, validateStateInvariantsV2 } from "../index";
import { opponentOf } from "../effects/selectors";
import { fixture, answer, accept } from "./expansionFixture";

describe("301.21.h and 301.45.d: type and controller at the moment of departure", () => {
  it.each(["BP02-074", "SP01-070"])("%s ignores set cards and attachments in the same prune", cardNo => {
    const { state, actor, own, put, putPrinted } = fixture();
    const source = putPrinted(own.baseCards, cardNo);
    const host = put(own.field.vanguard);
    const attached = put(state.attachments[host] = []);
    const covered = put(own.baseCovered);
    const role = put(own.hand);
    for (const id of [attached, covered, role]) Object.assign(state.cards[id], { features: ["黑暗教团", "蛛网"], level: 2 });
    const moved = applyAtomicOperationsV2(state, [{ kind: "BANISH", cardIds: [attached, covered, role] }]);
    expect(moved.events).toContainEqual(expect.objectContaining({ type: "CARDS_BANISHED", nonCharacterCardIds: [attached, covered] }));
    expect(moved.state.players[actor].void).toEqual([attached, covered, role]);
    const triggers = collectTriggeredEffectsV2(moved.state, moved.events);
    expect(triggers).toHaveLength(1);
    const choice = accept(prepareTriggerResolutionV2(moved.state, triggers).state);
    expect(choice.decision?.choices).not.toContain(covered);
    expect(choice.decision?.choices).not.toContain(attached);
    const returned = answer(choice, ...(cardNo === "SP01-070" ? [role] : []), "zone:rear");
    expect(returned.players[actor].field.rear).toEqual([role]);
    expect(returned.players[actor].void).toEqual(expect.arrayContaining([attached, covered]));
    expect(returned.players[actor].baseCards.includes(source)).toBe(cardNo === "BP02-074");
    expect(validateStateInvariantsV2(returned)).toEqual([]);
  });

  it("074 cannot treat a randomly pruned set card as a character", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    const sourceCardId = putPrinted(own.baseCards, "BP02-074");
    const target = put(own.baseCovered);
    state.cards[target].features = ["秘密内阁"];
    const moved = applyAtomicOperationsV2(state, [{ kind: "BANISH_RANDOM_COVERED", actor, sourceCardId }]);
    expect(moved.events).toContainEqual(expect.objectContaining({ type: "CARDS_BANISHED", nonCharacterCardIds: [target] }));
    expect(collectTriggeredEffectsV2(moved.state, moved.events)).toEqual([]);
    expect(moved.state.players[actor].void).toEqual([target]);
    expect(validateStateInvariantsV2(moved.state)).toEqual([]);
  });

  it.each(["BP02-063", "BP02-074", "SP01-070"])("%s returns a borrowed character to its previous controller", cardNo => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    putPrinted(own.baseCards, cardNo);
    const sourceCardId = put(foe.field.vanguard, "enemy", foe);
    const target = put(own.field.rear, "borrowed", foe);
    Object.assign(state.cards[target], { features: ["秘密内阁", "蛛网", "阿斯加德"], level: cardNo === "BP02-063" ? 6 : 2 });
    const moved = applyAtomicOperationsV2(state, [{
      kind: cardNo === "BP02-063" ? "RETREAT" : "BANISH", cardIds: [target], sourceCardId,
    }], sourceCardId);
    const owner = opponentOf(actor);
    expect(moved.state.players[owner][cardNo === "BP02-063" ? "retreat" : "void"]).toContain(target);
    const triggers = collectTriggeredEffectsV2(moved.state, moved.events);
    expect(triggers).toHaveLength(1);
    const choice = accept(prepareTriggerResolutionV2(moved.state, triggers).state);
    const returned = answer(choice, ...(cardNo === "SP01-070" ? [target] : []), "zone:rear");
    expect(returned.players[actor].field.rear).toEqual([target]);
    expect(returned.cards[target].owner).toBe(owner);
    expect(validateStateInvariantsV2(returned)).toEqual([]);
  });
});
