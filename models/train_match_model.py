"""Match Outcome Predictor Training Pipeline (models/train_match_model.py).

Trains an XGBoost multi-class classifier to predict 3-way match outcomes:
Home Win ('H'), Draw ('D'), or Away Win ('A') using match-day, tactical form metrics,
and official referee strictness impact factors.
Serializes the trained model bundle to models/saved/match_predictor.joblib and models/saved/match_outcome_xgb.pkl.
"""

import logging
import pickle
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, log_loss
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
import xgboost as xgb

# Configure logger
logger = logging.getLogger(__name__)
if not logger.handlers:
    handler = logging.StreamHandler()
    formatter = logging.Formatter(
        "[%(asctime)s] [%(levelname)s] [%(name)s]: %(message)s"
    )
    handler.setFormatter(formatter)
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)

PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
PROCESSED_DATA_PATH: Path = PROJECT_ROOT / "data" / "processed" / "cleaned_matches.csv"
MODEL_OUTPUT_PATH: Path = PROJECT_ROOT / "models" / "saved" / "match_predictor.joblib"
MODEL_PKL_PATH: Path = PROJECT_ROOT / "models" / "saved" / "match_outcome_xgb.pkl"
REAL_MODEL_OUTPUT_PATH: Path = PROJECT_ROOT / "models" / "saved" / "match_predictor_real.joblib"

# Pre-match & tactical features (strictly zero goal-target leakage)
MATCH_FEATURES: List[str] = [
    "home_shots",
    "away_shots",
    "home_possession",
    "away_possession",
    "home_advantage",
    "home_form_points_last_5",
    "away_form_points_last_5",
    "shot_difference",
    "possession_difference",
    "form_difference",
    "referee_yellows_per_game",
    "referee_strictness_index",
]
TARGET_COLUMN: str = "full_time_result"

LABEL_MAPPING: Dict[str, int] = {"H": 0, "D": 1, "A": 2}
INV_LABEL_MAPPING: Dict[int, str] = {0: "Home Win", 1: "Draw", 2: "Away Win"}
TARGET_NAMES: List[str] = ["Home Win", "Draw", "Away Win"]


def train_match_model(
    data_path: Path = PROCESSED_DATA_PATH,
    test_size: float = 0.25,
    random_state: int = 42,
) -> Tuple[xgb.XGBClassifier, Dict[str, Any]]:
    """Loads cleaned matches, trains XGBClassifier, and computes evaluation metrics."""
    if not data_path.exists():
        raise FileNotFoundError(
            f"Processed matches data file not found at {data_path}. Run clean_pipeline first."
        )

    df = pd.read_csv(data_path)
    logger.info("Loaded match dataset with shape %s from %s", df.shape, data_path)

    # Ensure referee features exist if legacy CSV loaded
    if "referee_yellows_per_game" not in df.columns:
        df["referee_yellows_per_game"] = 4.20
    if "referee_strictness_index" not in df.columns:
        df["referee_strictness_index"] = 5.00

    missing_cols = [c for c in MATCH_FEATURES + [TARGET_COLUMN] if c not in df.columns]
    if missing_cols:
        raise ValueError(f"Match dataset missing required columns: {missing_cols}")

    X = df[MATCH_FEATURES]
    y_raw = df[TARGET_COLUMN].map(LABEL_MAPPING)

    if y_raw.isnull().any():
        raise ValueError("Invalid target class label found in full_time_result.")

    y = y_raw.astype(int)

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=test_size, random_state=random_state, stratify=y
    )

    classifier = xgb.XGBClassifier(
        n_estimators=95,
        max_depth=3,
        learning_rate=0.05,
        subsample=0.85,
        colsample_bytree=0.85,
        min_child_weight=4,
        reg_lambda=2.5,
        objective="multi:softprob",
        num_class=3,
        eval_metric="mlogloss",
        random_state=random_state,
    )

    classifier.fit(X_train, y_train)

    train_preds = classifier.predict(X_train)
    test_preds = classifier.predict(X_test)

    train_acc = float(accuracy_score(y_train, train_preds))
    test_acc = float(accuracy_score(y_test, test_preds))
    cm = confusion_matrix(y_test, test_preds, labels=[0, 1, 2]).tolist()
    report = classification_report(
        y_test,
        test_preds,
        labels=[0, 1, 2],
        target_names=TARGET_NAMES,
        output_dict=True,
        zero_division=0,
    )

    metrics: Dict[str, Any] = {
        "train_accuracy": train_acc,
        "test_accuracy": test_acc,
        "confusion_matrix": cm,
        "classification_report": report,
    }

    logger.info(
        "Match Model Trained: Train Acc=%.2f, Test Acc=%.2f",
        train_acc,
        test_acc,
    )

    return classifier, metrics


def save_match_bundle(
    model: xgb.XGBClassifier,
    metrics: Dict[str, Any],
    output_path: Path = MODEL_OUTPUT_PATH,
) -> Path:
    """Serializes the XGBoost model and inference metadata to .joblib and .pkl."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    bundle: Dict[str, Any] = {
        "model_name": "MatchOutcomePredictor_XGBoost",
        "model": model,
        "feature_names": MATCH_FEATURES,
        "label_mapping": LABEL_MAPPING,
        "inv_label_mapping": INV_LABEL_MAPPING,
        "target_names": TARGET_NAMES,
        "metrics": metrics,
    }

    try:
        joblib.dump(bundle, output_path)
        logger.info("Successfully serialized match outcome model to %s", output_path)
    except (PermissionError, OSError) as exc:
        logger.warning("Filesystem write restricted for %s: %s", output_path, exc)

    # Also persist to match_outcome_xgb.pkl
    try:
        with open(MODEL_PKL_PATH, "wb") as f:
            pickle.dump(bundle, f)
        logger.info("Successfully serialized match outcome model to %s", MODEL_PKL_PATH)
    except Exception as exc:
        logger.warning("Could not persist pkl to %s: %s", MODEL_PKL_PATH, exc)

    return output_path


def predict_match_outcome(
    features: Dict[str, Any],
    model_bundle_path: Path = MODEL_OUTPUT_PATH,
) -> Dict[str, Any]:
    """Inference helper predicting outcome probabilities for a single fixture."""
    bundle = joblib.load(model_bundle_path)
    model: xgb.XGBClassifier = bundle["model"]
    feature_names: List[str] = bundle["feature_names"]
    inv_labels: Dict[int, str] = bundle["inv_label_mapping"]

    # Provide safe defaults for referee impact levers if omitted
    feat_copy = dict(features)
    if "referee_yellows_per_game" not in feat_copy or feat_copy["referee_yellows_per_game"] is None:
        feat_copy["referee_yellows_per_game"] = 4.10
    if "referee_strictness_index" not in feat_copy or feat_copy["referee_strictness_index"] is None:
        feat_copy["referee_strictness_index"] = 5.20

    input_df = pd.DataFrame([feat_copy])[feature_names]
    probs = model.predict_proba(input_df)[0]
    pred_idx = int(np.argmax(probs))

    prob_dict = {
        inv_labels[idx]: round(float(probs[idx]) * 100.0, 1)
        for idx in range(len(probs))
    }

    return {
        "predicted_outcome": inv_labels[pred_idx],
        "outcome_code": ["H", "D", "A"][pred_idx],
        "probabilities": prob_dict,
        "confidence": prob_dict[inv_labels[pred_idx]],
    }


# Chronological season split for the real-data model. The test seasons are never used for any
# modelling decision; hyperparameters and ensemble weights are chosen on the validation season only.
REAL_VALIDATION_SEASONS: List[str] = ["2425"]
REAL_TEST_SEASONS: List[str] = ["2526", "2627"]

_LR_C_GRID: Tuple[float, ...] = (0.01, 0.03, 0.05, 0.1, 0.3, 1.0)
_XGB_GRID: Tuple[Dict[str, Any], ...] = (
    {"n_estimators": 115, "max_depth": 2, "learning_rate": 0.035, "min_child_weight": 16, "reg_lambda": 9.0},
    {"n_estimators": 200, "max_depth": 3, "learning_rate": 0.03, "min_child_weight": 10, "reg_lambda": 5.0},
)
_LR_WEIGHT_GRID: Tuple[float, ...] = (0.0, 0.2, 0.4, 0.6, 0.8, 1.0)
CONFIDENCE_THRESHOLDS: Tuple[float, ...] = (0.50, 0.55, 0.60, 0.65)


def _multiclass_brier(y_true: np.ndarray, probs: np.ndarray) -> float:
    """Mean multi-class Brier score (sum of squared errors over the 3 outcomes; lower is better)."""
    onehot = np.zeros_like(probs)
    onehot[np.arange(len(y_true)), y_true] = 1.0
    return float(np.mean(np.sum((probs - onehot) ** 2, axis=1)))


def _market_probs(df: pd.DataFrame) -> np.ndarray:
    """Converts average closing decimal odds into implied H/D/A probabilities with the overround removed."""
    inv = 1.0 / df[["AvgCH", "AvgCD", "AvgCA"]].astype(float).values
    return inv / inv.sum(axis=1, keepdims=True)


def _fit_lr(X_fit: pd.DataFrame, y_fit: np.ndarray, c_value: float) -> Pipeline:
    pipe = Pipeline([
        ("scaler", StandardScaler()),
        ("clf", LogisticRegression(max_iter=2000, C=c_value, random_state=42)),
    ])
    pipe.fit(X_fit, y_fit)
    return pipe


def _fit_xgb(X_fit: pd.DataFrame, y_fit: np.ndarray, params: Dict[str, Any]) -> xgb.XGBClassifier:
    clf = xgb.XGBClassifier(
        subsample=0.75,
        colsample_bytree=0.75,
        objective="multi:softprob",
        num_class=3,
        eval_metric="mlogloss",
        random_state=42,
        **params,
    )
    clf.fit(X_fit, y_fit)
    return clf


def _blend(p_lr: np.ndarray, p_xgb: np.ndarray, w_lr: float) -> np.ndarray:
    p = w_lr * p_lr + (1.0 - w_lr) * p_xgb
    return p / p.sum(axis=1, keepdims=True)


def _confidence_tiers(y_true: np.ndarray, probs: np.ndarray) -> Dict[str, Any]:
    preds = np.argmax(probs, axis=1)
    confs = np.max(probs, axis=1)
    tiers: Dict[str, Any] = {}
    for thresh in CONFIDENCE_THRESHOLDS:
        mask = confs >= thresh
        n = int(mask.sum())
        if n == 0:
            continue
        p_m, y_m = preds[mask], y_true[mask]
        # Double chance: a home pick also wins on a draw (1X), an away pick also wins on a draw (X2)
        dc_hit = (p_m == y_m) | ((p_m != 1) & (y_m == 1))
        tiers[f"conf_{int(thresh * 100)}"] = {
            "matches": n,
            "coverage_pct": round(float(mask.mean()) * 100.0, 1),
            "win_rate_pct": round(float(np.mean(p_m == y_m)) * 100.0, 1),
            "double_chance_pct": round(float(dc_hit.mean()) * 100.0, 1),
        }
    return tiers


def train_real_match_model(force_refresh: bool = False) -> Dict[str, Any]:
    """Trains an LR + XGBoost ensemble on real chronological PL fixtures with an honest holdout.

    Protocol (no test-set leakage):
      1. Train candidates on seasons before the validation season.
      2. Pick LR regularisation, XGBoost config and ensemble weight by validation log-loss.
      3. Refit the chosen config on train + validation and score the untouched test seasons once,
         alongside the bookmaker average-closing-odds benchmark on the same matches.
      4. Refit on every season for the production bundle.
    """
    from data_ingestion.fetch_real_matches import (
        REAL_MODEL_FEATURES,
        build_real_feature_table_and_snapshots,
        fetch_or_load_real_pl_matches,
    )

    raw_df = fetch_or_load_real_pl_matches(force_refresh=force_refresh)
    feat_df, snapshots = build_real_feature_table_and_snapshots(raw_df)
    feat_df = feat_df.reset_index(drop=True)
    feat_df["Season"] = feat_df["Season"].astype(str)

    y_all = feat_df["FTR"].map(LABEL_MAPPING).astype(int).values
    X_all = feat_df[REAL_MODEL_FEATURES]

    is_val = feat_df["Season"].isin(REAL_VALIDATION_SEASONS).values
    is_test = feat_df["Season"].isin(REAL_TEST_SEASONS).values
    is_train = ~(is_val | is_test)
    if not (is_train.any() and is_val.any() and is_test.any()):
        raise RuntimeError("Real PL dataset lacks the train / validation / test seasons required for evaluation.")

    X_tr, y_tr = X_all[is_train], y_all[is_train]
    X_va, y_va = X_all[is_val], y_all[is_val]
    X_te, y_te = X_all[is_test], y_all[is_test]

    # --- Step 2: model selection on the validation season only ---
    lr_val_probs = {c: _fit_lr(X_tr, y_tr, c).predict_proba(X_va) for c in _LR_C_GRID}
    xgb_val_probs = {i: _fit_xgb(X_tr, y_tr, p).predict_proba(X_va) for i, p in enumerate(_XGB_GRID)}
    best: Optional[Tuple[float, float, int, float]] = None  # (val_logloss, C, xgb_idx, w_lr)
    for c_value, p_lr in lr_val_probs.items():
        for xgb_idx, p_xgb in xgb_val_probs.items():
            for w_lr in _LR_WEIGHT_GRID:
                ll = float(log_loss(y_va, _blend(p_lr, p_xgb, w_lr), labels=[0, 1, 2]))
                if best is None or ll < best[0]:
                    best = (ll, c_value, xgb_idx, w_lr)
    assert best is not None
    val_logloss, best_c, best_xgb_idx, best_w_lr = best
    best_xgb_params = _XGB_GRID[best_xgb_idx]
    logger.info(
        "Validation selection: C=%s, xgb_config=%d, w_lr=%.1f (val log-loss %.4f)",
        best_c, best_xgb_idx, best_w_lr, val_logloss,
    )

    # --- Step 3: single evaluation on the untouched test seasons ---
    fit_mask = is_train | is_val
    lr_eval = _fit_lr(X_all[fit_mask], y_all[fit_mask], best_c)
    xgb_eval = _fit_xgb(X_all[fit_mask], y_all[fit_mask], best_xgb_params)
    p_te = _blend(lr_eval.predict_proba(X_te), xgb_eval.predict_proba(X_te), best_w_lr)
    preds_te = np.argmax(p_te, axis=1)

    test_df = feat_df[is_test]
    market_mask = test_df[["AvgCH", "AvgCD", "AvgCA"]].notna().all(axis=1).values
    p_mkt = _market_probs(test_df[market_mask])
    y_mkt = y_te[market_mask]
    p_model_mkt = p_te[market_mask]

    model_ll = float(log_loss(y_mkt, p_model_mkt, labels=[0, 1, 2]))
    market_ll = float(log_loss(y_mkt, p_mkt, labels=[0, 1, 2]))
    market_comparison = {
        "benchmark": "Average closing odds across bookmakers (football-data.co.uk), overround removed",
        "matches": int(market_mask.sum()),
        "model_log_loss": round(model_ll, 4),
        "market_log_loss": round(market_ll, 4),
        "model_brier": round(_multiclass_brier(y_mkt, p_model_mkt), 4),
        "market_brier": round(_multiclass_brier(y_mkt, p_mkt), 4),
        "model_accuracy_pct": round(float(np.mean(np.argmax(p_model_mkt, axis=1) == y_mkt)) * 100.0, 1),
        "market_accuracy_pct": round(float(np.mean(np.argmax(p_mkt, axis=1) == y_mkt)) * 100.0, 1),
        "model_beats_market": bool(model_ll < market_ll),
    }

    test_dates = pd.to_datetime(test_df["Date"])
    test_period = f"{test_dates.min():%Y-%m-%d} to {test_dates.max():%Y-%m-%d}"
    overall_acc = float(accuracy_score(y_te, preds_te))

    # --- Step 4: production refit on every season ---
    lr_full = _fit_lr(X_all, y_all, best_c)
    xgb_full = _fit_xgb(X_all, y_all, best_xgb_params)

    backtest_metrics: Dict[str, Any] = {
        "protocol": "chronological train / validation / test by season; test seasons scored once",
        "total_real_matches": int(len(raw_df)),
        "feature_rows": int(len(feat_df)),
        "train_seasons": sorted(feat_df.loc[is_train, "Season"].unique().tolist()),
        "validation_seasons": REAL_VALIDATION_SEASONS,
        "test_seasons": REAL_TEST_SEASONS,
        "train_matches": int(is_train.sum()),
        "validation_matches": int(is_val.sum()),
        "test_matches": int(is_test.sum()),
        "test_period": test_period,
        "selected_hyperparameters": {"lr_C": best_c, "xgb": best_xgb_params, "lr_weight": best_w_lr},
        "validation_log_loss": round(val_logloss, 4),
        "test_accuracy": round(overall_acc, 4),
        "test_accuracy_pct": round(overall_acc * 100.0, 1),
        "test_log_loss": round(float(log_loss(y_te, p_te, labels=[0, 1, 2])), 4),
        "test_brier": round(_multiclass_brier(y_te, p_te), 4),
        "market_comparison": market_comparison,
        "seasons": sorted(raw_df["Season"].astype(str).unique().tolist()),
        "confusion_matrix": confusion_matrix(y_te, preds_te, labels=[0, 1, 2]).tolist(),
        "confidence_tiers": _confidence_tiers(y_te, p_te),
    }

    return {
        "model_name": "MatchOutcomeRealPL_LR_XGB_Ensemble",
        "lr_pipeline": lr_full,
        "xgb_model": xgb_full,
        "weights": {"lr": best_w_lr, "xgb": round(1.0 - best_w_lr, 2)},
        "feature_names": REAL_MODEL_FEATURES,
        "label_mapping": LABEL_MAPPING,
        "inv_label_mapping": INV_LABEL_MAPPING,
        "target_names": TARGET_NAMES,
        "team_snapshots": snapshots,
        "backtest_metrics": backtest_metrics,
    }


def save_real_match_bundle(
    bundle: Dict[str, Any],
    output_path: Path = REAL_MODEL_OUTPUT_PATH,
) -> Path:
    """Serializes the real-PL LR + XGBoost ensemble and current team snapshots."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(bundle, output_path)
    logger.info("Serialized real PL match predictor ensemble to %s", output_path)
    return output_path


if __name__ == "__main__":
    trained_model, eval_metrics = train_match_model()
    saved_file = save_match_bundle(trained_model, eval_metrics)
    print(f"Match Outcome Predictor saved to: {saved_file}")
    print(f"Synthetic Dataset Test Accuracy: {eval_metrics['test_accuracy']:.2f}")

    real_bundle = train_real_match_model()
    real_saved = save_real_match_bundle(real_bundle)
    bm = real_bundle["backtest_metrics"]
    print(f"\nReal PL Ensemble saved to: {real_saved}")
    mc = bm["market_comparison"]
    print(
        f"Held-out test {bm['test_period']} ({bm['test_matches']} matches): accuracy {bm['test_accuracy_pct']}% | "
        f"log-loss {bm['test_log_loss']} | Brier {bm['test_brier']}"
    )
    print(
        f"Bookmaker closing odds on the same matches: accuracy {mc['market_accuracy_pct']}% | "
        f"log-loss {mc['market_log_loss']} | model beats market: {mc['model_beats_market']}"
    )
    print("Selected on validation:", bm["selected_hyperparameters"])
    print("Confidence tiers (test):", bm["confidence_tiers"])
