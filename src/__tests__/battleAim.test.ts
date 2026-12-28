import { describe, expect, it } from "vitest";
import type { BattleViewV2, OfficialKeywordV2 } from "@hero-rush/game-core";
import { battleAim, currentCombatForecast, type AimState } from "../features/battle/presentation/battleAim";
import { currentFormation, previewFormation, swapFormation } from "../features/battle/presentation/formationV2";

const opponent = { seat: 1, cardId: "them", zone: "vanguard" } as const;
const breach = { seat: 1, zone: "vanguard" } as const;
function fixture(keywords: OfficialKeywordV2[] = []): AimState {
  const attacker = { instanceId: "us", effectivePower: 3000, effectiveRange: 2, keywords };
  const field = { vanguard: [], flankRight: [], flankLeft: [], rear: [] };
  const view = {
    status: "playing", activePlayer: 0, viewer: 0, flow: { kind: "BATTLE_ATTACK" },
    players: [{ field: { ...field, vanguard: [attacker] }, rushDeckCount: 3 },
      { field: { ...field, vanguard: [{ instanceId: "them", effectivePower: 2500 }] } }],
    availableActions: ["DECLARE_ATTACK"], decisionCards: [],
    legalActions: [{ type: "DECLARE_ATTACK", attackerId: "us",
      targets: [{ kind: "character", cardId: "them" }, { kind: "breach", zone: "vanguard" }] }],
  } as unknown as BattleViewV2;
  return { view, players: view.players, selected: new Set() };
}

describe("Projected aim", () => {
  it("distinguishes a role from an Air Raid in the same zone and caps Onslaught", () => {
    const state = fixture(["airRaid", "onslaught"]);
    expect(battleAim(state, opponent)).toMatchObject({ forecast: { won: true, airRaid: false, rushCount: 0 } });
    expect(battleAim(state, breach)).toMatchObject({ forecast: { airRaid: true, rushCount: 2, opposingPower: null } });
    state.view.players[0].rushDeckCount = 1;
    expect(battleAim(state, breach)).toMatchObject({ forecast: { rushCount: 1 } });
    expect(battleAim(state, { seat: 1, zone: "rear" })).toMatchObject({ forecast: null });
    expect(battleAim(state, { ...opponent, seat: 0 })).toMatchObject({ forecast: null });
    expect(battleAim({ ...state, disabled: true }, opponent)).toBeUndefined();
    state.view.legalActions = [];
    expect(battleAim(state, opponent)).toBeUndefined();
  });

  it("checks effective power and separates tie protection from winning", () => {
    const state = fixture(["quickAttack", "assault", "onslaught"]);
    expect(battleAim(state, opponent)).toMatchObject({ forecast: { won: true, rushCount: 2 } });
    state.view.players[1].field.vanguard[0].effectivePower = 3000;
    expect(battleAim(state, opponent)).toMatchObject({ forecast: {
      won: false, tied: true, protectedByQuickAttack: true, rushCount: 0 } });
    state.view.players[1].field.vanguard[0].effectivePower = 3500;
    expect(battleAim(state, opponent)).toMatchObject({ forecast: { won: false, tied: false, rushCount: 0 } });
  });

  it("shows geometric reach at the currently hovered or swapped slot without changing authority", () => {
    const state = fixture();
    state.view.flow = { kind: "BATTLE_ADJUST", actor: 0 };
    state.view.availableActions = ["SUBMIT_BATTLE_LAYOUT"];
    state.selected = new Set(["us"]);
    expect(battleAim(state, null)).toMatchObject({ kind: "range", zones: ["vanguard", "flankLeft", "flankRight"] });
    expect(battleAim(state, { seat: 0, zone: "flankLeft" })).toMatchObject({ zones: ["vanguard"] });
    state.players = previewFormation(state.view, swapFormation(currentFormation(state.view), "us", "rear"));
    expect(battleAim(state, null)).toMatchObject({ kind: "range", zones: [] });
    expect(state.view.players[0].field.vanguard[0].instanceId).toBe("us");
  });

  it("updates the estimate after interception and hides it once a target leaves range", () => {
    const { view } = fixture(["assault", "onslaught"]);
    view.combat = { attacker: { seat: 0, cardId: "us", power: 3000, range: 2, zone: "vanguard" },
      target: { kind: "character", ...opponent, power: 2500 }, consecutivePasses: 0, priorityPlayer: 1, distance: 1 };
    expect(currentCombatForecast(view)).toMatchObject({ won: true, rushCount: 2 });
    view.players[1].field.flankLeft = [{ ...view.players[1].field.vanguard[0], instanceId: "intercept", effectivePower: 5000 }];
    view.combat.target = { kind: "character", seat: 1, zone: "flankLeft", power: 5000, cardId: "intercept" };
    view.combat.distance = 2;
    expect(currentCombatForecast(view)).toMatchObject({ won: false, rushCount: 0 });
    view.combat.attacker.range = 1;
    expect(currentCombatForecast(view)).toBeUndefined();
  });

  it("lets the pending actor aim only at current, offered choices", () => {
    const state = fixture();
    state.view.pendingDecision = {
      id: "d", actor: 0, kind: "EFFECT_TARGETS", min: 1, max: 2, choices: ["them", "zone:rear"], prompt: "",
      continuation: { kind: "RESUME_EFFECT_TARGETS", sourceCardId: "us", effectId: "fx", activationFlow: "action" },
    };
    state.view.availableActions = ["ANSWER_DECISION"];
    expect(battleAim(state, opponent)).toMatchObject({ kind: "effect", sourceId: "us", targets: ["them"] });
    expect(battleAim(state, { ...opponent, cardId: "other" })).toMatchObject({ targets: [] });
    state.selected = new Set(["them"]);
    expect(battleAim(state, { seat: 0, zone: "rear" })).toMatchObject({ targets: ["them", "zone:rear"] });
    state.view.pendingDecision.actor = 1;
    expect(battleAim(state, opponent)).toBeUndefined();
  });
});
