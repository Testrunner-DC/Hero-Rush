import assert from "node:assert/strict";
import { executeAuthoritativeCommandV2, projectBattleViewV2, validateStateInvariantsV2 } from "@hero-rush/game-core";
import { choosePracticeCommand } from "../server/src/game/practiceOpponentV2.ts";

export const summary = { started:0, kinds:{}, rejected:0, answers:0, completed:0, maxDepth:0, failed:0, examples:[] };

// Branch both ways on optional effects. For dependent multi-card selections
// use the practice policy with only the player's public-view choices.
export function visit(state, pair, depth = 0) {
  if (!depth) summary.started++;
  if (!state.decision) {
    summary.completed++;
    return;
  }
  try {
    assert.ok(depth < 64, "decision loop");
    const actor = state.decision.actor;
    const view = projectBattleViewV2(state, actor, "audit");
    const d = view.pendingDecision;
    assert.ok(d);
    assert.equal(d.id, state.decision.id);
    assert.ok(view.availableActions.includes("ANSWER_DECISION"));
    assert.ok(!projectBattleViewV2(state, 1-actor, "audit").pendingDecision, "foreign decision");
    summary.kinds[d.kind] = (summary.kinds[d.kind] ?? 0) + 1;
    const answers = d.kind === "OPTIONAL_EFFECT"
      ? ["resolve", "skip"].map(id => ({type:"ANSWER_DECISION", decisionId:d.id, cardIds:[id]}))
      : [choosePracticeCommand(view, "advanced")];
    for (const command of answers) {
      assert.ok(command && command.cardIds.every(id => d.choices.includes(id)), "missing legal answer: "+d.kind);
      const input = {actor, expectedRevision:state.revision, commandId:"follow-"+depth, command};
      assert.equal(executeAuthoritativeCommandV2(state, {...input, actor:1-actor}).ok, false, "wrong seat accepted");
      summary.rejected++;
      const next = executeAuthoritativeCommandV2(state, input);
      assert.ok(next.ok, next.message);
      assert.ok(next.state.revision > state.revision);
      assert.deepEqual(validateStateInvariantsV2(next.state), []);
      summary.answers++;
      summary.maxDepth = Math.max(summary.maxDepth, depth+1);
      visit(next.state, pair, depth+1);
    }
  } catch (err) {
    summary.failed++;
    if (summary.examples.length < 5) summary.examples.push({pair, depth, kind:state.decision.kind, error:err.message});
  }
}
