"""pipeline_hypothesis.py의 통계 함수 점검 — 답을 아는 가짜 자료로 확인한다.

실행: python -m pytest analysis/tests   (metroverse 폴더에서)
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pipeline_hypothesis as ph  # noqa: E402


# ------------------------------------------------------------------ 부호 뒤집기 검정
def test_sign_flip_exact_small():
    # 세 값이 모두 양수: 2^3 = 8가지 부호 조합 중 |평균| ≥ 2인 것은 (+++)와 (---) 두 가지
    assert ph.sign_flip_test(np.array([1.0, 2.0, 3.0])) == pytest.approx(2 / 8)


def test_sign_flip_null_is_calibrated():
    # 효과가 없을 때(대칭, 평균 0) p < 0.05는 약 5%만 나와야 한다
    rng = np.random.default_rng(1)
    ps = [ph.sign_flip_test(rng.normal(0, 1, 10)) for _ in range(300)]
    assert 0.01 <= np.mean(np.array(ps) < 0.05) <= 0.10


def test_sign_flip_detects_clear_effect():
    rng = np.random.default_rng(2)
    assert ph.sign_flip_test(rng.normal(1.0, 1.0, 20)) < 0.01


def test_sign_flip_monte_carlo_is_reproducible():
    x = np.random.default_rng(3).normal(0.3, 1, 30)   # 30블록 → 2^30은 너무 많아 무작위 뒤집기
    assert ph.sign_flip_test(x) == ph.sign_flip_test(x)


# ------------------------------------------------------------------ 블록 bootstrap 신뢰구간
def test_bootstrap_ci_covers_true_mean():
    rng = np.random.default_rng(4)
    hit = 0
    for _ in range(200):
        lo, hi = ph.block_bootstrap_ci(rng.normal(0.5, 1, 30), n_boot=2000)
        hit += lo <= 0.5 <= hi
    assert 0.88 <= hit / 200 <= 0.99


def test_bootstrap_ci_contains_point_estimate():
    x = np.array([0.1, 0.4, 0.2, 0.3, 0.5, 0.0])
    lo, hi = ph.block_bootstrap_ci(x)
    assert lo <= x.mean() <= hi


# ------------------------------------------------------------------ 2주 블록 나누기
def test_make_blocks_pairs_consecutive_weeks_and_breaks_on_gap():
    mon = pd.Timestamp("2023-03-06")
    weeks = [mon + pd.Timedelta(weeks=k) for k in (0, 1, 2, 4, 5)]   # 3주째가 빠짐
    assert ph.make_blocks(weeks) == [[0, 1], [2], [3, 4]]


# ------------------------------------------------------------------ 검정 묶음
def test_run_test_reports_reason_when_too_few_blocks():
    mon = pd.Timestamp("2023-03-06")
    weekly = pd.Series([-0.2] * 8, index=[mon + pd.Timedelta(weeks=k) for k in range(8)])  # 4블록
    r = ph.run_test(weekly)
    assert r["p"] is None and "블록" in r["reason"]
    assert r["effect"] == pytest.approx(-0.2) and r["n_blocks"] == 4


def test_run_test_full_result():
    mon = pd.Timestamp("2023-03-06")
    rng = np.random.default_rng(5)
    weekly = pd.Series(rng.normal(-0.2, 0.02, 24), index=[mon + pd.Timedelta(weeks=k) for k in range(24)])
    r = ph.run_test(weekly)
    assert r["p"] < 0.01 and r["ci"][0] < r["effect"] < r["ci"][1] < 0 and r["n_weeks"] == 24


def test_holm():
    assert ph.holm([0.01, 0.04, 0.03]) == pytest.approx([0.03, 0.06, 0.06])
    assert ph.holm([0.5, 0.9]) == pytest.approx([1.0, 1.0])


def test_holm_counts_untested_hypotheses():
    # 6개 중 2개만 p가 나와도 보정은 6개 기준이어야 한다
    assert ph.holm([0.01, 0.02], m=6) == pytest.approx([0.06, 0.10])


def test_run_test_empty_input():
    r = ph.run_test(pd.Series(dtype=float))
    assert r["effect"] is None and r["p"] is None and r["n_blocks"] == 0 and r["reason"]


def test_run_test_reports_single_week_blocks():
    mon = pd.Timestamp("2023-03-06")
    weeks = [mon + pd.Timedelta(weeks=k) for k in (0, 1, 2, 4, 5, 7)]   # 블록 [0,1] [2] [3,4] [5]
    r = ph.run_test(pd.Series([-0.1] * 6, index=weeks), min_blocks=1)
    assert r["n_blocks"] == 4 and r["n_single"] == 2


def test_station_week_delta_empty():
    df = pd.DataFrame({"id": [], "date": pd.to_datetime([]), "off_am": [], "off_all": []})
    assert ph.station_week_delta(df, {pd.Timestamp("2023-03-06")}).empty


# ------------------------------------------------------------------ 주 고르기·역별 Δ
def test_complete_weeks_drops_holiday_and_non_semester_weeks():
    hol = {pd.Timestamp("2023-03-01")}                    # 3월 1일(수) 공휴일
    weeks = ph.complete_weeks(2023, hol)
    assert pd.Timestamp("2023-02-27") not in weeks        # 공휴일이 낀 주, 2월이 섞인 주
    assert pd.Timestamp("2023-03-06") in weeks
    assert pd.Timestamp("2023-05-29") not in weeks        # 6월이 섞인 주
    assert all(w.day_of_week == 0 for w in weeks)


def test_station_week_delta():
    week = pd.Timestamp("2023-03-06")
    days = pd.date_range(week, periods=7)
    rows = []
    for d in days:
        am = 40 if d.day_of_week < 5 else 10                # 평일 07–10시 하차 비중 40%, 주말 10%
        rows.append(("A", d, am, 100))
    rows += [("B", d, 30, 100) for d in days[:6]]          # B는 일요일 기록이 없음 → 이 주에서 뺀다
    df = pd.DataFrame(rows, columns=["id", "date", "off_am", "off_all"])
    out = ph.station_week_delta(df, {week})
    assert list(out.id) == ["A"]
    assert out.iloc[0]["wd"] == pytest.approx(0.4)
    assert out.iloc[0]["we"] == pytest.approx(0.1)
    assert out.iloc[0]["delta"] == pytest.approx(-0.3)
