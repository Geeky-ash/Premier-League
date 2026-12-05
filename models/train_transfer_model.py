"""Transfer Value Predictor Training Pipeline (models/train_transfer_model.py).

Trains a regularized linear model that estimates a player's end-of-season Transfermarkt market
value (EUR millions) from real Premier League season totals: goals, assists, minutes, age and
position. Data: data/processed/player_seasons.csv (transfermarkt-datasets, CC0).

Evaluation is chronological, so no future season leaks into training:
- train on every season before the last three
- choose between candidate models on the next season (validation)
- refit the chosen model on train + validation and score the last two seasons once (test)
The served model is then refit on all seasons; the reported metrics are the held-out test ones.

These five inputs leave out club, contract, nationality and reputation, which drive real market
values, so the error is large. The validation gates below reject a model that does worse.
"""

import logging
from pathlib import Path
from typing import Any, Callable, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LinearRegression, RidgeCV
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import (
    FunctionTransformer,
    OneHotEncoder,
    PolynomialFeatures,
    SplineTransformer,
    StandardScaler,
)

logger = logging.getLogger(__name__)
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("[%(asctime)s] [%(levelname)s] [%(name)s]: %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)

PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
PROCESSED_DATA_PATH: Path = PROJECT_ROOT / "data" / "processed" / "player_seasons.csv"
MODEL_OUTPUT_PATH: Path = PROJECT_ROOT / "models" / "saved" / "transfer_predictor.joblib"

NUMERIC_FEATURES: List[str] = ["goals", "assists", "minutes_played", "age"]
CATEGORICAL_FEATURES: List[str] = ["position"]
ALL_FEATURES: List[str] = NUMERIC_FEATURES + CATEGORICAL_FEATURES
TARGET_COLUMN: str = "market_value_eur_m"
TEST_SEASONS: int = 2

# Validation gates, checked on held-out test seasons before the model is serialized.
# The first real-data run scored R2 0.47 / MAE 10.3M against a median baseline of 15.8M
# (2024/25-2025/26 test seasons); the gates catch a clear regression from that.
GATES: Dict[str, float] = {
    "min_test_r2": 0.35,
    "max_test_mae": 13.0,
}


def _linear() -> Pipeline:
    pre = ColumnTransformer(
        [
            ("num", StandardScaler(), NUMERIC_FEATURES),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL_FEATURES),
        ]
    )
    return Pipeline([("preprocessor", pre), ("regressor", LinearRegression())])


def _ridge_spline() -> Pipeline:
    """Ridge on a spline of age, log counts, position one-hot and their pairwise interactions."""
    log_scaled = Pipeline([("log", FunctionTransformer(np.log1p)), ("scale", StandardScaler())])
    pre = ColumnTransformer(
        [
            ("age", SplineTransformer(n_knots=5, degree=3), ["age"]),
            ("counts", log_scaled, ["goals", "assists", "minutes_played"]),
            ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL_FEATURES),
        ]
    )
    return Pipeline(
        [
            ("preprocessor", pre),
            ("interactions", PolynomialFeatures(degree=2, interaction_only=True, include_bias=False)),
            ("regressor", RidgeCV(alphas=np.logspace(-2, 3, 20))),
        ]
    )


CANDIDATES: Dict[str, Callable[[], Pipeline]] = {
    "linear_regression": _linear,
    "ridge_spline_interactions": _ridge_spline,
}


def build_transfer_pipeline(name: str = "ridge_spline_interactions") -> Pipeline:
    """Returns an unfitted candidate pipeline by name."""
    return CANDIDATES[name]()


def _predict(pipeline: Pipeline, X: pd.DataFrame) -> np.ndarray:
    return np.maximum(pipeline.predict(X), 1.0)


def _score(y: pd.Series, preds: np.ndarray) -> Dict[str, float]:
    return {"mae": float(mean_absolute_error(y, preds)), "r2": float(r2_score(y, preds))}


def check_gates(metrics: Dict[str, float]) -> List[str]:
    """Returns the gate failures (empty when the model may be serialized)."""
    failures = []
    if metrics["test_r2"] < GATES["min_test_r2"]:
        failures.append(f"test R2 {metrics['test_r2']:.3f} < {GATES['min_test_r2']}")
    if metrics["test_mae"] > GATES["max_test_mae"]:
        failures.append(f"test MAE {metrics['test_mae']:.2f}M > {GATES['max_test_mae']}M")
    if metrics["test_mae"] >= metrics["baseline_test_mae"]:
        failures.append("test MAE does not beat the median-value baseline")
    return failures


def train_transfer_model(data_path: Path = PROCESSED_DATA_PATH) -> Tuple[Pipeline, Dict[str, Any]]:
    """Chronological train / validation / test evaluation, then a refit on every season.

    Returns:
        (pipeline fitted on all seasons, metrics measured on the held-out test seasons)
    """
    if not data_path.exists():
        raise FileNotFoundError(f"{data_path} not found. Run data_ingestion.clean_pipeline first.")

    df = pd.read_csv(data_path)
    missing = [c for c in ALL_FEATURES + [TARGET_COLUMN, "season"] if c not in df.columns]
    if missing:
        raise ValueError(f"Player seasons missing expected columns: {missing}")

    seasons = sorted(df["season"].unique())
    if len(seasons) < TEST_SEASONS + 2:
        raise ValueError(f"Need at least {TEST_SEASONS + 2} seasons for a chronological split, got {seasons}")
    test_seasons = seasons[-TEST_SEASONS:]
    val_season = seasons[-TEST_SEASONS - 1]
    train = df[df["season"] < val_season]
    val = df[df["season"] == val_season]
    train_val = df[df["season"] <= val_season]
    test = df[df["season"].isin(test_seasons)]

    val_scores = {}
    for name, make in CANDIDATES.items():
        model = make().fit(train[ALL_FEATURES], train[TARGET_COLUMN])
        val_scores[name] = _score(val[TARGET_COLUMN], _predict(model, val[ALL_FEATURES]))
    chosen = min(val_scores, key=lambda n: val_scores[n]["mae"])

    eval_model = CANDIDATES[chosen]().fit(train_val[ALL_FEATURES], train_val[TARGET_COLUMN])
    test_scores = _score(test[TARGET_COLUMN], _predict(eval_model, test[ALL_FEATURES]))
    train_scores = _score(train_val[TARGET_COLUMN], _predict(eval_model, train_val[ALL_FEATURES]))
    baseline = np.full(len(test), float(train_val[TARGET_COLUMN].median()))

    label = lambda s: f"{s}/{str(s + 1)[-2:]}"  # noqa: E731
    metrics: Dict[str, Any] = {
        "model": chosen,
        "split": "chronological",
        "train_seasons": f"{label(seasons[0])}-{label(val_season)}",
        "test_seasons": f"{label(test_seasons[0])}-{label(test_seasons[-1])}",
        "train_rows": int(len(train_val)),
        "test_rows": int(len(test)),
        "train_mae": round(train_scores["mae"], 3),
        "train_r2": round(train_scores["r2"], 4),
        "test_mae": round(test_scores["mae"], 3),
        "test_r2": round(test_scores["r2"], 4),
        "test_median_abs_error": round(
            float(np.median(np.abs(test[TARGET_COLUMN].values - _predict(eval_model, test[ALL_FEATURES])))), 3
        ),
        "baseline_test_mae": round(float(mean_absolute_error(test[TARGET_COLUMN], baseline)), 3),
        "validation_mae_by_candidate": {n: round(v["mae"], 3) for n, v in val_scores.items()},
    }

    failures = check_gates(metrics)
    if failures:
        raise ValueError("Transfer model rejected by validation gates: " + "; ".join(failures))

    final = CANDIDATES[chosen]().fit(df[ALL_FEATURES], df[TARGET_COLUMN])
    logger.info(
        "Transfer model (%s): held-out %s MAE=%.2fM R2=%.3f (baseline MAE %.2fM)",
        chosen, metrics["test_seasons"], metrics["test_mae"], metrics["test_r2"], metrics["baseline_test_mae"],
    )
    return final, metrics


def save_transfer_bundle(
    pipeline: Pipeline,
    metrics: Dict[str, Any],
    output_path: Path = MODEL_OUTPUT_PATH,
) -> Path:
    """Serializes the fitted pipeline with its feature order, metrics and gates."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    bundle: Dict[str, Any] = {
        "model_name": f"TransferValuePredictor_{metrics.get('model', 'ridge')}",
        "pipeline": pipeline,
        "numeric_features": NUMERIC_FEATURES,
        "categorical_features": CATEGORICAL_FEATURES,
        "all_features": ALL_FEATURES,
        "target_column": TARGET_COLUMN,
        "metrics": metrics,
        "gates": GATES,
        "data_source": "transfermarkt-datasets (CC0): Premier League player seasons",
    }
    try:
        joblib.dump(bundle, output_path)
        logger.info("Saved transfer model bundle to %s", output_path)
    except (PermissionError, OSError) as exc:
        logger.warning("Filesystem write restricted for %s: %s", output_path, exc)
    return output_path


def predict_player_value(features: Dict[str, Any], model_bundle_path: Path = MODEL_OUTPUT_PATH) -> float:
    """Predicts market value (EUR M, floored at 1.0) from goals, assists, minutes_played, age, position."""
    try:
        bundle = joblib.load(model_bundle_path)
    except Exception:
        trained_pipe, metrics = train_transfer_model()
        save_transfer_bundle(trained_pipe, metrics, model_bundle_path)
        bundle = joblib.load(model_bundle_path)

    input_df = pd.DataFrame([features])[bundle["all_features"]]
    return round(float(_predict(bundle["pipeline"], input_df)[0]), 2)


if __name__ == "__main__":
    trained_pipeline, eval_metrics = train_transfer_model()
    saved_file = save_transfer_bundle(trained_pipeline, eval_metrics)
    print(f"Transfer Value Predictor saved to: {saved_file}")
    print(f"Metrics: {eval_metrics}")
