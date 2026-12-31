import { expect, it } from "vitest";
import { applyAtomicOperationsV2, collectTriggeredEffectsV2, prepareTriggerResolutionV2, validateStateInvariantsV2 } from "../index";
import { fixture } from "./expansionFixture";

for (const no of ["SP01-059", "SP01-071"]) {
  it.each(["base","live","lost","covered"])("%s host / "+no, mode => {
    const {state,actor,own,foe,putPrinted} = fixture();
    const host = putPrinted(mode === "base" ? own.baseCards : own.field.vanguard, "SD03-014");
    const part = putPrinted(state.attachments[host]=[], no);
    const enemy = putPrinted(foe.field.vanguard, "SD03-014", foe);
    const changed = applyAtomicOperationsV2(state,[{kind:"ADD_MODIFIER",modifier:{
      id:"enemy",sourceCardId:enemy,targetCardId:host,type:"power",value:-500,duration:"turn",
    }}]);
    const queued = collectTriggeredEffectsV2(changed.state, no === "SP01-059"
      ? [{type:"END_TRIGGERS_PROCESSED", actor}] : changed.events).filter(e=>e.sourceCardId===part);
    if (mode==="base") {
      expect(queued).toHaveLength(0);
      return;
    }
    expect(queued).toHaveLength(1);
    const next = mode === "live" ? changed.state : applyAtomicOperationsV2(changed.state,
      mode === "lost" ? [{kind:"RETREAT",cardIds:[host]}] : [{kind:"COVER",cardId:host}]).state;
    const result = prepareTriggerResolutionV2(next,queued);
    if (mode === "live" && no === "SP01-071") {
      expect(result.state.decision?.choices).toEqual([enemy]);
    } else {
      expect(result.state.decision).toBeNull();
      expect(result.state.players[actor].void).toEqual(mode === "live" ? [host] : []);
      expect(result.state.players[actor].retreat).toContain(part);
      if (mode==="lost") expect(result.state.players[actor].retreat).toContain(host);
      if (mode==="covered") expect(result.state.players[actor].baseCovered).toContain(host);
    }
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });
}
