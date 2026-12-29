import type { GameCommandV2 } from "@hero-rush/game-core";
import { adjustPracticeDevelopmentModel, baselinePracticeWeights, choosePracticeCommand,
  practiceDecisionKind, refinePracticeCommand, type PracticeLevel } from "./practiceOpponentV2.js";
import development from "./practiceAdvancedDevelopmentV2.json" with { type: "json" };

// Optuna study hero-rush-2646829e1ee98bbc, trial 2. The frozen comparison
// policies remain in practiceOpponentV2.ts for future acceptance runs.
const trainedWeights = Object.freeze({
  ...baselinePracticeWeights,
  removalPowerThreshold: 7000,
  combatTradeValue: 25,
  positionAwareness: 150,
  conserveSummonCost: 100,
  followupAttack: 75,
  turnReaction: 60,
  developCommitment: 150,
  paidCommitment: 50,
  tacticalPayment: 80,
  developmentPosition: 25,
  deployReserve: 100,
  timingPatience: 100,
  developmentMargin: 15,
});

const models = { development: adjustPracticeDevelopmentModel({
  coefficients: development.coefficients,
  incumbentMargin: development.incumbentMargin,
  phaseCoefficients: [development.phaseCoefficients[0], development.phaseCoefficients[1]],
}, trainedWeights) };

export function choosePracticeRoomCommand(view: Parameters<typeof choosePracticeCommand>[0], level: PracticeLevel): GameCommandV2 | null {
  if (level !== "advanced") return choosePracticeCommand(view, level);
  const proposed = choosePracticeCommand(view, level, trainedWeights);
  const kind = practiceDecisionKind(view, proposed);
  return proposed && kind ? refinePracticeCommand(view, proposed, kind, models, trainedWeights) : proposed;
}
