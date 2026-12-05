"""Rebuilds the processed datasets and retrains every model.

Player data is real (transfermarkt-datasets via data_ingestion/fetch_real_players.py). The legacy
match model still trains on the synthetic fixtures in data/raw/raw_matches.json; the real match
predictor is trained by models/train_match_model.py::train_real_match_model.
"""

from data_ingestion.clean_pipeline import run_pipeline
from models.train_match_model import save_match_bundle, train_match_model
from models.train_scouting_model import save_scouting_bundle, train_scouting_model
from models.train_transfer_model import save_transfer_bundle, train_transfer_model


def populate_datasets() -> None:
    players_path, matches_path = run_pipeline()
    print(f"Built real player datasets ({players_path}) and legacy match fixtures ({matches_path}).")


def train_and_save_all() -> None:
    print("\n--- Training Model 1: Transfer Value Predictor ---")
    p_pipe, p_met = train_transfer_model()
    save_transfer_bundle(p_pipe, p_met)
    print(
        f"Transfer Model -> held-out {p_met['test_seasons']}: MAE {p_met['test_mae']:.2f}M, "
        f"R2 {p_met['test_r2']:.3f} (median baseline MAE {p_met['baseline_test_mae']:.2f}M)"
    )

    print("\n--- Training Model 2: Match Outcome Predictor (legacy, synthetic fixtures) ---")
    m_clf, m_met = train_match_model()
    save_match_bundle(m_clf, m_met)
    print(f"Match Model -> Test Accuracy: {m_met['test_accuracy']:.2f}")

    print("\n--- Training Model 3: Player Scouting K-Means ---")
    k_mod, s_scal, p_pca, a_df, s_met = train_scouting_model()
    save_scouting_bundle(k_mod, s_scal, p_pca, a_df, s_met)
    print(f"Scouting Model -> held-out {s_met['test_season']} silhouette: {s_met['silhouette_score']:.3f}")


if __name__ == "__main__":
    populate_datasets()
    train_and_save_all()
