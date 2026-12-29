"""Use a local Optuna study to tune the TypeScript practice opponent."""

import argparse
import hashlib
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory
from pathlib import Path

import optuna


ROOT = Path(__file__).resolve().parent.parent
EVALUATOR = ROOT / "scripts/evaluate_practice_opponent.mjs"
RANGES = {
    "deployPlayablePenalty": (0, 7000, 500),
    "paidSummonLevelCost": (0, 750, 50),
    "reserveShortfallCost": (400, 2000, 200),
    "removalPowerThreshold": (2500, 8500, 500),
    "freeSummonBeforeDeployPower": (0, 5000, 500),
    "combatTradeValue": (0, 175, 25),
    "counterDiscipline": (0, 1, 1),
    "formationTradeValue": (0, 150, 25),
    "positionAwareness": (0, 250, 50),
    "conserveSummonCost": (0, 150, 25),
    "boardInvestment": (0, 175, 25),
    "boardTempo": (0, 175, 25),
    "enterEffectValue": (0, 4500, 500),
    "responseTactics": (0, 1, 1),
    "followupAttack": (0, 100, 25),
    "formationCoverage": (0, 150, 25),
    "developmentPosition": (0, 150, 25),
    "attackProtection": (0, 150, 25),
    "openingCurve": (0, 2, 1),
    "tacticalPayment": (0, 160, 40),
    "turnReaction": (0, 120, 30),
    "developCommitment": (50, 175, 25),
    "deployReserve": (50, 175, 25),
    "paidCommitment": (50, 175, 25),
    "timingPatience": (50, 175, 25),
}
DEVELOPMENT_OFFSETS = ("developCommitment", "deployReserve", "paidCommitment", "timingPatience")
DECISION_SEARCH = {"developmentMargin": (5, 75, 10), "materialTargets": (0, 100, 100)}
COST_SEARCH = {"developmentMargin": (5, 55, 10), "paidOpportunityCost": (0, 100, 5)}
INITIAL = [
    {**dict.fromkeys(DEVELOPMENT_OFFSETS, 100), **dict(zip(tuple(RANGES)[:-4], values, strict=True))}
    for values in (
        (4500, 250, 800, 8000, 2000, 25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
        (3500, 200, 1200, 4000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0),
        (5500, 150, 1000, 7500, 2000, 50, 0, 50, 1000, 100, 0, 75, 100, 1000, 1, 0, 0, 0, 0, 0, 0, 0),
        (5500, 150, 1000, 7500, 2000, 50, 0, 50, 1000, 100, 75, 125, 75, 2500, 0, 50, 0, 0, 0, 0, 0, 0),
        (6000, 100, 600, 8000, 2500, 25, 0, 25, 0, 150, 50, 100, 125, 4000, 1, 75, 0, 0, 0, 0, 0, 0),
    )
]


def qualifies(result, target):
    tallied = result["wins"] + result["losses"] + result["draws"]
    return (not result["failures"] and tallied == result["games"] == result["scheduledGames"] >= 1500
            and result["advanced"]["games"] >= 512
            and result["advanced"]["winRate"] >= target and result["advanced"]["winLower95"] > 0.5
            and min(result["cohortWinRates"].values()) >= 0.5 and result["current"]["winRate"] >= 0.5
            and all(result["deckWinRates"].get(deck, {}).get("winRate", 0) >= 0.5 for deck in result["heldDecks"])
            and result["p95MsUpper"] is not None
            and result["p95MsUpper"] <= 0.05)


def stage_report(result):
    return {key: result[key] for key in (
        "games", "advanced", "current", "cohorts", "failures", "errors", "p95MsUpper",
    )}


def evaluate(mode, weights, pairs, workers, seed, snapshot_env):
    evaluator = ["node", "--disable-warning=ExperimentalWarning", snapshot_env.get("HRA_PRACTICE_EVALUATOR", str(EVALUATOR)), mode,
                 json.dumps(weights), str(pairs), str(workers), str(seed)]
    if snapshot_env.get("HRA_PRACTICE_MODEL"):
        evaluator.append(snapshot_env["HRA_PRACTICE_MODEL"])
    output = subprocess.run(
        evaluator,
        capture_output=True, encoding="utf-8", cwd=ROOT, env=snapshot_env,
    )
    if output.returncode:
        raise RuntimeError(f"Practice evaluator exited with code {output.returncode}: {output.stderr.strip()}")
    result = json.loads(output.stdout)
    result["snapshot"] = snapshot_env["HRA_PRACTICE_SNAPSHOT"]
    return result


def evaluate_trial(args, weights, snapshot_env):
    mode = "tune-balanced" if args.balanced else "tune"
    if args.replicates == 1:
        return [evaluate(mode, weights, args.pairs, args.workers, args.seed, snapshot_env)]
    workers = max(1, args.workers // args.replicates)
    seeds = [(args.seed + ordinal * 337) % 2500 for ordinal in range(args.replicates)]
    with ThreadPoolExecutor(max_workers=args.replicates) as executor:
        futures = [executor.submit(evaluate, mode, weights, args.pairs, workers, seed, snapshot_env) for seed in seeds]
        return [future.result() for future in futures]


def trial_rank(results, balanced):
    original = [result["advanced"]["winRate"] for result in results]
    current = [result["current"]["winRate"] for result in results]
    mean = sum(original) / len(original)
    floor = min(original)
    if balanced:
        floor = min(sample["cohortWinRates"]["tuning-variants"] for sample in results)
    return min(mean * 0.75 + floor * 0.25, min(current) + 0.3)


def deck_floor(results):
    decks = {}
    for result in results:
        for name, metric in result["deckWinRates"].items():
            if "-variant" not in name:
                continue
            wins, games = decks.get(name, (0, 0))
            observed = metric["wins"] if "wins" in metric else round(metric["games"] * metric["winRate"])
            decks[name] = wins + observed, games + metric["games"]
    if not decks:
        return None
    return min((wins + 4) / (games + 8) for wins, games in decks.values())


def qualified_holdouts(results, target):
    if len(results) != 2 or not all(qualifies(result, target) for result in results):
        return False
    first, second = results
    return (first["mode"] == "accept-a" and second["mode"] == "accept-b"
            and first["salt"] != second["salt"] and first["weights"] == second["weights"]
            and bool(first.get("snapshot")) and first["snapshot"] == second.get("snapshot")
            and "modelSha256" in first and "modelSha256" in second
            and first["modelSha256"] == second["modelSha256"]
            and set(first["heldDecks"]).isdisjoint(second["heldDecks"]))


def stage_summary(results):
    return {
        "winRates": [round(result["advanced"]["winRate"], 4) for result in results],
        "currentWinRates": [round(result["current"]["winRate"], 4) for result in results],
        "p95MsUpper": [result["p95MsUpper"] for result in results],
        "games": sum(result["games"] for result in results),
        "failures": sum(result["failures"] for result in results),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--trials", type=int, default=12, help="Total completed tuning trials to target")
    parser.add_argument("--pairs", type=int, default=24)
    parser.add_argument("--holdout-pairs", type=int, default=750)
    parser.add_argument("--target", type=float, default=0.8)
    parser.add_argument("--screen-pairs", type=int, default=96)
    parser.add_argument("--workers", type=int, default=6)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--database", type=Path, default=ROOT / ".tmp/practice-optuna.sqlite3")
    parser.add_argument("--action-model", type=Path, help="Keep the fitted scorers fixed while tuning the remaining decisions")
    parser.add_argument("--search", choices=("general", "formation", "development", "placement", "attack", "opening", "payment", "reaction", "decisions", "paid-cost"), default="general")
    parser.add_argument("--replicates", type=int, choices=(1, 2, 3), default=1,
                        help="Number of independent training samples per parameter set")
    parser.add_argument("--balanced", action="store_true", help="Increase the share and diversity of starter variants")
    parser.add_argument("--deck-floor", action="store_true", help="Include the weakest starter variant in training rank")
    args = parser.parse_args()
    if not 4 <= args.trials or not 6 <= args.pairs <= 10000 or not 750 <= args.holdout_pairs <= 10000 \
            or not 6 <= args.screen_pairs <= 10000 \
            or not 0.5 < args.target <= 1 or not 1 <= args.workers <= 16 or not 0 <= args.seed < 5000:
        parser.error("Use at least 4 trials, 6–10000 tuning pairs, 750–10000 holdout pairs, a target in (0.5, 1], 1–16 workers, and a seed from 0 to 4999")
    if args.search != "general" and not args.action_model:
        parser.error("Focused search requires a fixed development scorer")
    if args.workers < args.replicates:
        parser.error("Each training replicate needs a worker")
    if args.deck_floor and not args.balanced:
        parser.error("Deck-floor ranking requires balanced training samples")

    snapshot_files = {}
    extra_ranges = {"decisions": DECISION_SEARCH, "paid-cost": COST_SEARCH}.get(args.search, {})
    search_space = {**RANGES, **extra_ranges}
    identity = hashlib.sha256(json.dumps([args.seed, args.pairs, args.search, args.replicates, args.balanced, args.deck_floor, search_space]).encode())
    core_files = sorted(path.relative_to(ROOT).as_posix() for path in (ROOT / "packages/game-core/dist").glob("*.js"))
    if "packages/game-core/dist/index.js" not in core_files:
        parser.error("Build @hero-rush/game-core before starting offline training")
    for relative in ["scripts/evaluate_practice_opponent.mjs", "scripts/practice_challenge.mjs",
                     "scripts/practice_decks.mjs", "src/features/decks/practiceLineups.ts", "public/cards.json",
                     *(f"public/precon_sd0{i}.json" for i in range(1, 5)), "server/src/game/practiceOpponentV2.ts",
                     *core_files]:
        blob = (ROOT / relative).read_bytes()
        identity.update(blob)
        snapshot_files[relative] = blob
    if args.action_model:
        model = args.action_model.read_bytes()
        identity.update(model)
        snapshot_files["action-model.json"] = model

    tmp_root = ROOT / ".tmp"
    tmp_root.mkdir(exist_ok=True)
    snapshot_id = identity.hexdigest()[:16]
    with TemporaryDirectory(prefix="practice-study-", dir=tmp_root) as directory:
        snapshot = Path(directory)
        for relative, blob in snapshot_files.items():
            destination = snapshot / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            if relative == "server/src/game/practiceOpponentV2.ts":
                blob = blob.replace(b'from "@hero-rush/game-core"', b'from "../../../packages/game-core/dist/index.js"')
            destination.write_bytes(blob)
        snapshot_env = {**os.environ, "HRA_PRACTICE_CORE_URL": (snapshot / "packages/game-core/dist/index.js").as_uri(),
                        "HRA_PRACTICE_POLICY_URL": (snapshot / "server/src/game/practiceOpponentV2.ts").as_uri(),
                        "HRA_PRACTICE_EVALUATOR": str(snapshot / "scripts/evaluate_practice_opponent.mjs"),
                        "HRA_PRACTICE_SNAPSHOT": snapshot_id}
        if args.action_model:
            snapshot_env["HRA_PRACTICE_MODEL"] = str(snapshot / "action-model.json")
        run_study(args, snapshot_id, snapshot_env)


def run_study(args, identity, snapshot_env):
    db = args.database.resolve()
    db.parent.mkdir(parents=True, exist_ok=True)
    study = optuna.create_study(
        study_name=f"hero-rush-{identity}", direction="maximize",
        storage=f"sqlite:///{db.as_posix()}", load_if_exists=True,
        sampler=optuna.samplers.TPESampler(seed=args.seed, n_startup_trials=5),
    )
    study.set_user_attr("configuration", {
        "snapshot": identity, "seed": args.seed, "trainingPairs": args.pairs,
        "replicates": args.replicates, "balanced": args.balanced, "search": args.search,
        "deckFloor": args.deck_floor,
        "workers": args.workers, "screenPairs": args.screen_pairs, "holdoutPairs": args.holdout_pairs,
    })
    # Learned development supplies the action choice. Optimize only the
    # dimensions that still affect fees, layout, reactions and combat.
    search_ranges = {key: limits for key, limits in RANGES.items()
                     if key not in ("enterEffectValue", "followupAttack", "formationCoverage", "developmentPosition",
                                    "attackProtection", "openingCurve", "tacticalPayment", "turnReaction", *DEVELOPMENT_OFFSETS)}
    if args.action_model:
        # Use fitted development with a stable proposal. Tune the remaining
        # response, formation, combat and payment decisions around it.
        fixed = json.loads(Path(snapshot_env["HRA_PRACTICE_MODEL"]).read_text(encoding="utf-8"))
        if "coefficients" in fixed or "development" in fixed:
            keys = ("removalPowerThreshold", "combatTradeValue", "counterDiscipline", "formationTradeValue",
                    "positionAwareness", "conserveSummonCost", "enterEffectValue", "responseTactics", "followupAttack")
            if args.search == "formation":
                keys = ("removalPowerThreshold", "combatTradeValue", "counterDiscipline", "positionAwareness",
                        "conserveSummonCost", "followupAttack", "formationCoverage")
            if args.search == "development":
                keys = ("followupAttack", *DEVELOPMENT_OFFSETS)
            if args.search == "placement":
                keys = ("developmentPosition", "developCommitment", "paidCommitment", "followupAttack")
            if args.search == "attack":
                keys = ("developmentPosition", "followupAttack", "attackProtection")
            if args.search == "opening":
                keys = ("openingCurve", "developmentPosition", "developCommitment", "paidCommitment")
            if args.search == "payment":
                keys = ("tacticalPayment", "developmentPosition", "developCommitment", "paidCommitment")
            if args.search == "reaction":
                keys = ("turnReaction", "tacticalPayment", "developmentPosition", "developCommitment", "paidCommitment")
            search_ranges = {key: RANGES[key] for key in keys}
            if args.search == "decisions":
                search_ranges = {**{key: RANGES[key] for key in ("tacticalPayment", "developmentPosition", "deployReserve", "timingPatience")},
                                 **DECISION_SEARCH}
            if args.search == "paid-cost":
                search_ranges = {**{key: RANGES[key] for key in ("tacticalPayment", "developmentPosition")}, **COST_SEARCH}
        elif args.search != "general":
            raise ValueError("Focused search requires a development scorer in the model")
    seeds = INITIAL
    if "followupAttack" in search_ranges:
        seeds = [*INITIAL[:2],
                 {**INITIAL[0], "followupAttack": 25},
                 {**INITIAL[1], "followupAttack": 50},
                 {**INITIAL[0], "positionAwareness": 150, "conserveSummonCost": 75, "followupAttack": 25},
                 *INITIAL[2:]]
    if args.search == "formation":
        anchor = {**INITIAL[0], "removalPowerThreshold": 7500, "positionAwareness": 150, "conserveSummonCost": 75}
        seeds = [INITIAL[1], anchor, {**anchor, "followupAttack": 25},
                 *({**anchor, "followupAttack": 25, "formationCoverage": weight} for weight in (25, 50, 100, 150))]
    if args.search == "development":
        anchor = {**INITIAL[0], "followupAttack": 25}
        seeds = [INITIAL[1], anchor, {**anchor, "developCommitment": 150},
                 {**anchor, "timingPatience": 150}, {**anchor, "deployReserve": 150},
                 {**anchor, "paidCommitment": 50}, {**anchor, "developCommitment": 125, "paidCommitment": 75}]
    if args.search == "placement":
        anchor = {**INITIAL[0], "followupAttack": 25}
        seeds = [INITIAL[1], anchor,
                 *({**anchor, "developmentPosition": weight} for weight in (50, 75, 100, 150)),
                 {**anchor, "developmentPosition": 75, "developCommitment": 125, "paidCommitment": 75}]
        if args.balanced:
            seeds.insert(2, {**anchor, "developmentPosition": 25, "developCommitment": 150,
                             "paidCommitment": 50, "followupAttack": 75})
    if args.search == "attack":
        anchor = {**INITIAL[0], "followupAttack": 25, "developmentPosition": 75}
        seeds = [INITIAL[1], anchor, *({**anchor, "attackProtection": weight} for weight in (25, 50, 100, 150))]
    if args.search == "opening":
        anchor = {**INITIAL[0], "developmentPosition": 25, "developCommitment": 150, "paidCommitment": 50}
        seeds = [INITIAL[1], *({**anchor, "openingCurve": mode} for mode in (0, 1, 2))]
    if args.search == "payment":
        anchor = {**INITIAL[0], "developmentPosition": 25, "developCommitment": 150, "paidCommitment": 50}
        seeds = [INITIAL[1], *({**anchor, "tacticalPayment": weight} for weight in (0, 80, 40, 120, 160))]
        if args.deck_floor:
            seeds += [{**anchor, "tacticalPayment": 80, "developmentPosition": 100, "developCommitment": 100, "paidCommitment": 125},
                      {**anchor, "tacticalPayment": 80, "developmentPosition": 75, "developCommitment": 125, "paidCommitment": 75}]
    if args.search == "reaction":
        anchor = {**INITIAL[0], "developmentPosition": 25, "developCommitment": 150, "paidCommitment": 50}
        seeds = [INITIAL[1], *({**anchor, "tacticalPayment": 80, "turnReaction": weight} for weight in (0, 60, 90, 30)),
                 {**anchor, "tacticalPayment": 120, "turnReaction": 60}]
    if args.search == "decisions":
        anchor = {**INITIAL[0], "developmentPosition": 25, "tacticalPayment": 80, "materialTargets": 0}
        seeds = [{**INITIAL[1], "developmentMargin": 35, "materialTargets": 0},
                 *({**anchor, "developmentMargin": margin} for margin in (35, 15, 55, 75)),
                 {**anchor, "developmentMargin": 35, "materialTargets": 100}]
    if args.search == "paid-cost":
        anchor = {**INITIAL[0], "developmentPosition": 25, "tacticalPayment": 80, "developmentMargin": 15}
        seeds = [{**INITIAL[1], "developmentMargin": 35, "paidOpportunityCost": 0},
                 *({**anchor, "paidOpportunityCost": cost} for cost in (0, 35, 20, 55, 75)),
                 {**anchor, "paidOpportunityCost": 35, "developmentMargin": 25, "tacticalPayment": 120, "developmentPosition": 75}]
    for weights in seeds:
        study.enqueue_trial({key: weights[key] for key in search_ranges}, skip_if_exists=True)

    def objective(trial):
        weights = {name: trial.suggest_int(name, low, high, step=step) for name, (low, high, step) in search_ranges.items()}
        duplicate = next((other for other in study.get_trials(deepcopy=False)
                          if other.state == optuna.trial.TrialState.COMPLETE and other.params == weights), None)
        results = duplicate.user_attrs["trainingSamples"] if duplicate else evaluate_trial(args, candidate_weights(args, weights), snapshot_env)
        trial.set_user_attr("trainingSamples", results)
        if args.replicates > 1:
            print(json.dumps({"stage": "training", "trial": trial.number, **stage_summary(results)}), flush=True)
        if any(result["failures"] or result["p95MsUpper"] is None for result in results):
            raise optuna.TrialPruned("A game failed or the decision budget was exceeded")
        rank = trial_rank(results, args.balanced)
        floor = deck_floor(results) if args.deck_floor else None
        if floor is not None:
            return rank * 0.85 + floor * 0.15
        return rank

    done = sum(trial.state.is_finished() for trial in study.get_trials(deepcopy=False))
    study.optimize(objective, n_trials=max(0, args.trials - done))
    # Compare every search profile to its enrolled reference parameters.
    good = [trial for trial in study.get_trials(deepcopy=False) if trial.state == optuna.trial.TrialState.COMPLETE]
    reference_weights = seeds[0] if args.search in ("decisions", "paid-cost") else INITIAL[1]
    reference = {key: reference_weights[key] for key in search_ranges}
    baseline = next((trial for trial in good if trial.params == reference), None)
    eligible = [trial for trial in good if baseline and trial.value > baseline.value
                and all(sample["cohorts"]["tuning-variants"] >= 0.5 for sample in trial.user_attrs["trainingSamples"])]
    if not eligible:
        print(json.dumps({"accepted": False, "study": study.study_name, "reason": "No eligible tuning candidate"}), flush=True)
        return

    # A second tuning sample catches candidates that only win on the optimizer's
    # repeated seed. Never use either final holdout to pick among trials.
    eligible.sort(key=lambda trial: (trial.value, min(sample["cohorts"]["tuning-variants"]
                        for sample in trial.user_attrs["trainingSamples"])), reverse=True)
    distinct = []
    seen = set()
    for trial in eligible:
        key = tuple(sorted(trial.params.items()))
        if key not in seen:
            distinct.append(trial)
            seen.add(key)
        if len(distinct) == 3:
            break
    finalists = []
    screening_seed = 2500 + args.seed % 2500
    screen_key = f"screen-{screening_seed}-{args.screen_pairs}-{args.workers}"
    for trial in distinct:
        trial_screen_key = f"{screen_key}-{trial.number}"
        screening = study.user_attrs.get(trial_screen_key)
        if screening is None:
            mode = "tune-balanced" if args.balanced else "tune"
            screening = evaluate(mode, candidate_weights(args, trial.params), args.screen_pairs, args.workers, screening_seed, snapshot_env)
            study.set_user_attr(trial_screen_key, screening)
        print(json.dumps({"stage": "screen", "trial": trial.number, **stage_report(screening),
                          "weakestStarter": deck_floor([screening]) if args.deck_floor else None}), flush=True)
        if not screening["failures"] and screening["current"]["winRate"] >= 0.5 and screening["p95MsUpper"] is not None:
            finalists.append((trial, screening))
    if not finalists:
        print(json.dumps({"accepted": False, "study": study.study_name, "reason": "No candidate passed screening"}), flush=True)
        return
    def screen_rank(row):
        _, report = row
        within_budget = report["p95MsUpper"] <= 0.05
        win_rate = report["advanced"]["winRate"]
        variants = min(report["cohorts"]["tuning-advanced"], report["cohorts"]["tuning-variants"])
        floor = deck_floor([report]) if args.deck_floor else None
        if floor is not None:
            variants = variants * 0.85 + floor * 0.15
        return (within_budget and win_rate >= args.target - 0.1,
                variants, win_rate, report["current"]["winRate"])

    best, screening = max(finalists, key=screen_rank)
    results = []
    if screening["advanced"]["winRate"] >= args.target - 0.1 and screening["p95MsUpper"] <= 0.05:
        for mode, holdout_seed in (("accept-a", 5000 + args.seed % 2500), ("accept-b", 7500 + args.seed % 2500)):
            holdout_key = f"{mode}-{holdout_seed}-{best.number}-{args.holdout_pairs}-{args.workers}"
            result = study.user_attrs.get(holdout_key)
            if result is None or result.get("snapshot") != identity:
                result = evaluate(mode, candidate_weights(args, best.params), args.holdout_pairs, args.workers, holdout_seed, snapshot_env)
                study.set_user_attr(holdout_key, result)
            results.append({**result, "qualified": qualifies(result, args.target)})
            print(json.dumps({"stage": "holdout", **results[-1]}), flush=True)
    accepted = qualified_holdouts(results, args.target)
    study.set_user_attr(f"holdout-{best.number}-{args.holdout_pairs}", results)
    print(json.dumps({"accepted": accepted, "study": study.study_name, "trial": best.number,
                      "target": args.target, "tuning": best.user_attrs["trainingSamples"], "screening": screening,
                      "weights": candidate_weights(args, best.params), "holdouts": results}), flush=True)


def candidate_weights(args, weights):
    if args.search in ("decisions", "paid-cost"):
        return {"removalPowerThreshold": 7000, "combatTradeValue": 25, "positionAwareness": 150,
                "conserveSummonCost": 100, "followupAttack": 75, "turnReaction": 60,
                "developCommitment": 150, "paidCommitment": 50, **weights}
    if args.search in ("opening", "payment", "reaction"):
        return {"removalPowerThreshold": 7000, "combatTradeValue": 25, "positionAwareness": 150,
                "conserveSummonCost": 100, "followupAttack": 75, **weights}
    if args.search in ("placement", "attack"):
        return {"removalPowerThreshold": 7000, "combatTradeValue": 25, "positionAwareness": 150,
                "conserveSummonCost": 100, **weights}
    if args.search != "development":
        return weights
    return {"removalPowerThreshold": 7500, "combatTradeValue": 25, "positionAwareness": 150,
            "conserveSummonCost": 75, **weights}


if __name__ == "__main__":
    main()
