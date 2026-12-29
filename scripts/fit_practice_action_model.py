"""Fit a small regularized action scorer from offline practice outcomes."""

import argparse
import json
from pathlib import Path

import numpy as np

FEATURES = {"development": 22, "attack": 18, "mulligan": 14}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("samples", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--ridge", type=float, default=0.01)
    parser.add_argument("--additional-samples", type=Path, action="append", default=[])
    parser.add_argument("--incumbent-margin", type=float, default=0.03)
    parser.add_argument("--omit-position-score", action="store_true")
    parser.add_argument("--base-model", type=Path, help="Retain the other scorers from an existing model")
    parser.add_argument("--kind", choices=FEATURES, default="development")
    parser.add_argument("--phase-ridge", type=float, help="Fit opening and closing adjustments from collect-phase data")
    parser.add_argument("--tempo", action="store_true", help="Fit the expanded development features from collect-tempo data")
    parser.add_argument("--prior-model", type=Path, help="Add a scaled fitted adjustment to an existing development scorer")
    parser.add_argument("--adjustment-scale", type=float, default=0.25)
    args = parser.parse_args()
    samples = np.concatenate([np.loadtxt(path, delimiter=",", ndmin=2)
                              for path in [args.samples, *args.additional_samples]])
    outcome, features = samples[:, 0], samples[:, 1:]
    if args.tempo and args.kind != "development":
        parser.error("Tempo features are only available for development")
    expected = 33 if args.tempo else FEATURES[args.kind]
    phase = None
    if args.phase_ridge is not None:
        if args.kind != "development" or features.shape[1] != expected + 1 \
                or not np.isfinite(args.phase_ridge) or args.phase_ridge <= 0 \
                or not np.array_equal(np.unique(features[:, 0]), [0, 1, 2]):
            parser.error("Phase fitting needs development samples from all three phases and a positive phase regularizer")
        phase, features = features[:, 0], features[:, 1:]
    if features.shape[1] != expected or len(samples) < 100 or not np.isfinite(samples).all() \
            or not np.array_equal(np.unique(outcome), [0, 1]) \
            or not np.isfinite(args.ridge) or args.ridge <= 0 or not 0 <= args.incumbent_margin <= 1:
        parser.error("Expected the selected feature layout, at least 100 finite samples with both outcomes, and a positive regularizer")
    if args.omit_position_score:
        if args.kind != "development":
            parser.error("The position feature can only be omitted from a development fit")
        features[:, 8] = 0

    count = features.shape[1]
    regularizers = np.full(count, args.ridge)
    if phase is not None:
        opening = (phase == 1).reshape(-1, 1)
        closing = (phase == 2).reshape(-1, 1)
        # Phase intercepts absorb underlying differences in win probability.
        # Only the action-dependent coefficients are needed at selection time.
        features = np.concatenate([features, features * opening, features * closing, opening, closing], axis=1)
        regularizers = np.concatenate([regularizers, np.full(count * 2, args.phase_ridge), np.full(2, args.ridge)])

    # Contributions are standardized during fitting and transformed back for
    # inference so the server only needs a fixed-size dot product.
    mean = features.mean(axis=0)
    scale = np.maximum(features.std(axis=0), 0.05)
    normalized = (features - mean) / scale
    gram = normalized.T @ normalized / len(samples)
    covariance = normalized.T @ (outcome - outcome.mean()) / len(samples)
    fitted = np.linalg.solve(gram + np.diag(regularizers), covariance) / scale
    shared = fitted[:count]
    result = {"samples": len(samples), "ridge": args.ridge, "incumbentMargin": args.incumbent_margin, "coefficients": shared.tolist()}
    if phase is not None:
        result["phaseRidge"] = args.phase_ridge
        result["phaseCoefficients"] = [(shared + fitted[start:start + count]).tolist() for start in (count, count * 2)]
    if args.base_model or args.kind != "development":
        base = json.loads(args.base_model.read_text(encoding="utf-8")) if args.base_model else {}
        models = {"development": base} if "coefficients" in base else base
        result = {**models, args.kind: result}
    if args.prior_model:
        if args.kind != "development" or phase is None or args.base_model or not 0 < args.adjustment_scale <= 1:
            parser.error("A prior needs phase-based development fitting and an adjustment scale in (0, 1]")
        prior = json.loads(args.prior_model.read_text(encoding="utf-8"))
        prior_shared = np.asarray(prior.get("coefficients"), dtype=float)
        prior_phases = np.asarray(prior.get("phaseCoefficients", [prior_shared, prior_shared]), dtype=float)
        if prior_shared.shape != (count,) or prior_phases.shape != (2, count) \
                or not np.isfinite(prior_shared).all() or not np.isfinite(prior_phases).all():
            parser.error("The prior does not match the development feature layout")
        result["coefficients"] = (prior_shared + args.adjustment_scale * shared).tolist()
        result["phaseCoefficients"] = (prior_phases + args.adjustment_scale * np.array(result["phaseCoefficients"])).tolist()
        result["adjustmentScale"] = args.adjustment_scale
    args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({"samples": len(samples), "features": len(fitted), "path": str(args.output)}))


if __name__ == "__main__":
    main()
