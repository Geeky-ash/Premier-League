"""Offline tests for the weekly data refresh (no network, no model training)."""

from datetime import date

import pandas as pd
import pytest

from data_ingestion import fetch_real_matches as frm
from models import weekly_refresh as wr


def test_season_codes_roll_over_in_july():
    assert frm.season_codes(date(2026, 6, 30))[-1] == "2526"
    assert frm.season_codes(date(2026, 7, 1))[-1] == "2627"
    assert frm.season_codes(date(2027, 8, 1))[-1] == "2728"
    assert frm.season_codes(date(2026, 12, 6))[0] == "1920"


def _stats(rows, latest, seasons):
    return {"rows": rows, "latest_match": latest, "seasons": seasons}


def test_check_match_data_flags_shrinking_and_stale_data():
    df = pd.DataFrame({"Date_dt": ["2026-12-01", "2026-12-02"], "HomeTeam": ["A", "B"], "AwayTeam": ["C", "D"]})
    before = _stats(2780, "2026-11-29", ["2526", "2627"])

    assert wr.check_match_data(before, _stats(2790, "2026-12-03", ["2526", "2627"]), df) == []
    problems = wr.check_match_data(before, _stats(2700, "2026-11-01", ["2627"]), df)
    assert any("rows dropped" in p for p in problems)
    assert any("seasons disappeared" in p for p in problems)
    assert any("latest match went back" in p for p in problems)

    dupes = pd.concat([df, df.iloc[[0]]])
    assert any("duplicate" in p for p in wr.check_match_data(before, _stats(2790, "2026-12-03", ["2526", "2627"]), dupes))


def test_check_player_data_allows_small_dedupe_only():
    before = {"rows": {"appearances": 1000, "players": 100}, "latest_appearance": "2026-05-24"}
    ok = {"rows": {"appearances": 990, "players": 100}, "latest_appearance": "2026-05-24"}
    bad = {"rows": {"appearances": 900, "players": 100}, "latest_appearance": "2026-01-01"}
    assert wr.check_player_data(before, ok) == []
    problems = wr.check_player_data(before, bad)
    assert len(problems) == 2


def test_check_model_gates_absolute_and_regression():
    good = {
        "match": {"test_log_loss": 1.03, "test_accuracy": 0.47},
        "transfer": {"test_mae": 10.3},
        "scouting": {"silhouette_score": 0.34},
    }
    previous = {
        "match": {"test_log_loss": 1.0334},
        "transfer": {"test_mae": 10.275},
        "scouting": {"silhouette_score": 0.3408},
    }
    assert wr.check_model_gates(good, previous) == []
    assert wr.check_model_gates(good, {"match": None, "transfer": None, "scouting": None}) == []

    bad = {
        "match": {"test_log_loss": 1.09, "test_accuracy": 0.40},
        "transfer": {"test_mae": 12.5},
        "scouting": {"silhouette_score": 0.27},
    }
    problems = wr.check_model_gates(bad, previous)
    assert len(problems) == 5  # 2 absolute match gates + 3 regressions


def test_file_backup_restores_changed_and_new_files(tmp_path):
    existing = tmp_path / "existing.csv"
    existing.write_text("old", encoding="utf-8")
    created = tmp_path / "created.json"

    backup = wr.FileBackup([existing, created])
    existing.write_text("new", encoding="utf-8")
    created.write_text("{}", encoding="utf-8")
    backup.restore()
    backup.discard()

    assert existing.read_text(encoding="utf-8") == "old"
    assert not created.exists()


def _season_csv(season: str, n: int) -> str:
    rows = ["Date,HomeTeam,AwayTeam,FTHG,FTAG,FTR,HS,AS,HST,AST"]
    for i in range(n):
        rows.append(f"{(i % 28) + 1:02d}/08/20{season[:2]},Home{i},Away{i},1,0,H,10,8,4,3")
    return "\n".join(rows)


def test_failed_season_download_keeps_cached_rows(tmp_path, monkeypatch):
    """One season failing (or coming back truncated) must never shrink the cached file."""
    cache = tmp_path / "real_pl_matches.csv"
    monkeypatch.setattr(frm, "RAW_REAL_PATH", cache)
    monkeypatch.setattr(frm, "season_codes", lambda today=None: ["2425", "2526", "2627"])

    cached = pd.concat(
        [frm._clean_raw_season(pd.read_csv(pd.io.common.StringIO(_season_csv(s, n))), s)
         for s, n in (("2425", 30), ("2526", 30), ("2627", 5))],
        ignore_index=True,
    )
    cached.to_csv(cache, index=False)

    class _Resp:
        def __init__(self, text):
            self.text = text

        def read(self):
            return self.text.encode("utf-8")

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

    def fake_urlopen(req, timeout=0):
        url = req.full_url
        if "/2425/" in url:
            raise OSError("network down")
        if "/2526/" in url:
            return _Resp(_season_csv("2526", 12))  # truncated download
        return _Resp(_season_csv("2627", 9))  # new matches this week

    monkeypatch.setattr(frm.urllib.request, "urlopen", fake_urlopen)
    out = frm.fetch_or_load_real_pl_matches(force_refresh=True)
    counts = out.groupby("Season").size().to_dict()
    assert counts == {"2425": 30, "2526": 30, "2627": 9}
    assert len(pd.read_csv(cache)) == 69


def test_run_refresh_rejects_shrunken_download_and_touches_nothing(monkeypatch):
    if not frm.RAW_REAL_PATH.exists():
        pytest.skip("cached real match data not present")
    cached_matches = frm.fetch_or_load_real_pl_matches(force_refresh=False)
    cached_tables = wr._cached_player_tables()
    before_hashes = {p: wr._sha256(p) for p in wr.OUTPUT_FILES}

    def fake_matches(force_refresh=False):
        return cached_matches.iloc[:-50] if force_refresh else cached_matches

    monkeypatch.setattr(wr, "fetch_or_load_real_pl_matches", fake_matches)
    monkeypatch.setattr(wr, "fetch_or_load_real_player_tables", lambda force_refresh=False: cached_tables)

    report = wr.run_refresh()
    assert report["status"] == "rejected"
    assert any("rows dropped" in p for p in report["problems"])
    assert {p: wr._sha256(p) for p in wr.OUTPUT_FILES} == before_hashes
    assert "Rejected" in wr.render_summary(report)
