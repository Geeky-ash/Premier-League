"""Player Scouting & Similarity Engine (models/train_scouting_model.py).

K-Means clustering of real Premier League outfield player-seasons (900+ minutes) on per-90
goals, assists and cards (data/processed/player_seasons.csv, transfermarkt-datasets, CC0).
The source has no shots, passes, dribbles or tackles, so the clusters describe goal involvement
and discipline, not full playing style.

Evaluation is chronological:
- choose k on the second-to-last season with a model fit on the seasons before it
- fit the served model on every season except the latest and score the silhouette on the
  latest season, which it has never seen. The app shows that latest season.
Cluster names come from the fitted centroids, not from a fixed list.
"""

import logging
from pathlib import Path
from typing import Any, Dict, List, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.decomposition import PCA
from sklearn.metrics import silhouette_score
from sklearn.preprocessing import StandardScaler

logger = logging.getLogger(__name__)
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("[%(asctime)s] [%(levelname)s] [%(name)s]: %(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)

PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
PROCESSED_DATA_PATH: Path = PROJECT_ROOT / "data" / "processed" / "player_seasons.csv"
MODEL_OUTPUT_PATH: Path = PROJECT_ROOT / "models" / "saved" / "scouting_kmeans.joblib"

SCOUTING_METRICS: List[str] = ["goals_per_90", "assists_per_90", "cards_per_90"]
MIN_MINUTES: int = 900
K_CANDIDATES: List[int] = [3, 4, 5, 6]
RANDOM_STATE: int = 42

# Gate on the held-out season. The first real-data run scored 0.34 (k=4); synthetic data
# had scored above 0.35. Below 0.25 the clusters overlap too much to be worth showing.
GATES: Dict[str, float] = {"min_test_silhouette": 0.25}


def eligible_players(df: pd.DataFrame) -> pd.DataFrame:
    """Outfield player-seasons with enough minutes for stable per-90 rates."""
    return df[(df["minutes_played"] >= MIN_MINUTES) & (df["position"] != "GK")].copy()


def _fit(X: np.ndarray, k: int) -> Tuple[StandardScaler, KMeans]:
    scaler = StandardScaler().fit(X)
    kmeans = KMeans(n_clusters=k, init="k-means++", n_init=10, random_state=RANDOM_STATE).fit(scaler.transform(X))
    return scaler, kmeans


def name_clusters(centroids: pd.DataFrame) -> Dict[int, str]:
    """Names clusters from their centroids (original units) in a fixed order of precedence."""
    remaining = list(centroids.index)
    names: Dict[int, str] = {}
    for label, column in (
        ("Goal Threats", "goals_per_90"),
        ("Creators", "assists_per_90"),
        ("High Card Rate", "cards_per_90"),
    ):
        if len(remaining) <= 1:
            break
        best = int(centroids.loc[remaining, column].idxmax())
        names[best] = label
        remaining.remove(best)
    involvement = centroids[["goals_per_90", "assists_per_90"]].sum(axis=1)
    for i, cid in enumerate(sorted(remaining, key=lambda c: -involvement[c])):
        names[int(cid)] = "Low Goal Involvement" if i == len(remaining) - 1 else f"Balanced Contributors {i + 1}"
    return names


def train_scouting_model(
    data_path: Path = PROCESSED_DATA_PATH,
) -> Tuple[KMeans, StandardScaler, PCA, pd.DataFrame, Dict[str, Any]]:
    """Chooses k on a validation season, fits on past seasons and scores the latest season.

    Returns:
        (kmeans, scaler, pca, latest-season players annotated with clusters, metrics)
    """
    if not data_path.exists():
        raise FileNotFoundError(f"{data_path} not found. Run data_ingestion.clean_pipeline first.")
    df = pd.read_csv(data_path)
    missing = [c for c in SCOUTING_METRICS + ["season", "minutes_played", "position"] if c not in df.columns]
    if missing:
        raise ValueError(f"Player seasons missing scouting columns: {missing}")

    df = eligible_players(df)
    seasons = sorted(df["season"].unique())
    if len(seasons) < 3:
        raise ValueError(f"Need at least 3 seasons for a chronological split, got {seasons}")
    test_season, val_season = seasons[-1], seasons[-2]

    fit_df = df[df["season"] < val_season]
    val_df = df[df["season"] == val_season]
    val_scores = {}
    for k in K_CANDIDATES:
        scaler, km = _fit(fit_df[SCOUTING_METRICS].values, k)
        Xv = scaler.transform(val_df[SCOUTING_METRICS].values)
        val_scores[k] = float(silhouette_score(Xv, km.predict(Xv)))
    best_k = max(val_scores, key=val_scores.get)

    train_df = df[df["season"] < test_season]
    test_df = df[df["season"] == test_season].reset_index(drop=True)
    scaler, kmeans = _fit(train_df[SCOUTING_METRICS].values, best_k)
    X_test = scaler.transform(test_df[SCOUTING_METRICS].values)
    test_labels = kmeans.predict(X_test)
    test_sil = float(silhouette_score(X_test, test_labels))

    centroids = pd.DataFrame(scaler.inverse_transform(kmeans.cluster_centers_), columns=SCOUTING_METRICS)
    archetypes = name_clusters(centroids)

    pca = PCA(n_components=2, random_state=RANDOM_STATE).fit(scaler.transform(train_df[SCOUTING_METRICS].values))
    coords = pca.transform(X_test)

    annotated = test_df.copy()
    annotated["cluster_id"] = test_labels
    annotated["cluster_archetype"] = annotated["cluster_id"].map(archetypes)
    annotated["pca_x"] = np.round(coords[:, 0], 3)
    annotated["pca_y"] = np.round(coords[:, 1], 3)

    label = lambda s: f"{s}/{str(s + 1)[-2:]}"  # noqa: E731
    metrics: Dict[str, Any] = {
        "silhouette_score": round(test_sil, 4),
        "split": "chronological",
        "train_seasons": f"{label(seasons[0])}-{label(seasons[-2])}",
        "test_season": label(test_season),
        "train_rows": int(len(train_df)),
        "test_rows": int(len(test_df)),
        "n_clusters": int(best_k),
        "validation_silhouette_by_k": {str(k): round(v, 4) for k, v in val_scores.items()},
        "inertia": float(kmeans.inertia_),
        "pca_variance_ratio_sum": float(np.sum(pca.explained_variance_ratio_)),
        "cluster_centroids_per_90": {
            archetypes[i]: {m: round(float(centroids.loc[i, m]), 3) for m in SCOUTING_METRICS}
            for i in centroids.index
        },
    }
    if test_sil < GATES["min_test_silhouette"]:
        raise ValueError(
            f"Scouting model rejected: held-out silhouette {test_sil:.3f} < {GATES['min_test_silhouette']}"
        )

    logger.info("Scouting KMeans k=%d: held-out %s silhouette=%.3f", best_k, metrics["test_season"], test_sil)
    return kmeans, scaler, pca, annotated, metrics


def save_scouting_bundle(
    kmeans: KMeans,
    scaler: StandardScaler,
    pca: PCA,
    annotated_df: pd.DataFrame,
    metrics: Dict[str, Any],
    output_path: Path = MODEL_OUTPUT_PATH,
) -> Path:
    """Serializes the KMeans model, scaler, PCA, cluster names and annotated players."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    archetypes = (
        annotated_df.drop_duplicates("cluster_id").set_index("cluster_id")["cluster_archetype"].to_dict()
    )
    bundle: Dict[str, Any] = {
        "model_name": "PlayerScouting_KMeans",
        "kmeans": kmeans,
        "scaler": scaler,
        "pca": pca,
        "scouting_metrics": SCOUTING_METRICS,
        "min_minutes": MIN_MINUTES,
        "cluster_archetypes": {int(k): v for k, v in archetypes.items()},
        "annotated_df": annotated_df,
        "metrics": metrics,
        "gates": GATES,
        "data_source": "transfermarkt-datasets (CC0): Premier League player seasons",
    }
    try:
        joblib.dump(bundle, output_path)
        logger.info("Saved scouting bundle to %s", output_path)
    except (PermissionError, OSError) as exc:
        logger.warning("Filesystem write restricted for %s: %s", output_path, exc)
    return output_path


def find_similar_players(player_name: str, top_n: int = 5, model_bundle_path: Path = MODEL_OUTPUT_PATH) -> pd.DataFrame:
    """Nearest players by Euclidean distance in standardized per-90 space."""
    bundle = joblib.load(model_bundle_path)
    scaler: StandardScaler = bundle["scaler"]
    metrics_cols: List[str] = bundle["scouting_metrics"]
    df: pd.DataFrame = bundle["annotated_df"].reset_index(drop=True)

    matches = df[df["name"].str.contains(player_name, case=False, na=False)]
    if matches.empty:
        raise ValueError(f"No eligible player found matching '{player_name}'.")
    target_idx = matches.index[0]

    X_all = scaler.transform(df[metrics_cols].values)
    distances = np.linalg.norm(X_all - X_all[target_idx], axis=1)
    result = df.assign(distance=distances, similarity_pct=np.round(100.0 / (1.0 + distances), 1))
    return (
        result[result.index != target_idx]
        .sort_values("distance")
        .head(top_n)[["name", "club", "position", "age", "cluster_archetype", "similarity_pct", "market_value_eur_m"]]
    )


if __name__ == "__main__":
    k_model, s_scaler, p_pca, a_df, e_metrics = train_scouting_model()
    saved_file = save_scouting_bundle(k_model, s_scaler, p_pca, a_df, e_metrics)
    print(f"Player Scouting Model saved to: {saved_file}")
    print(f"Metrics: {e_metrics}")
    print(a_df["cluster_archetype"].value_counts())
