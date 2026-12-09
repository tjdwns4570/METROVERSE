"""METROVERSE 가설 검정 — 학기 중 평일과 주말의 아침(07–10시) 하차 비중은 다른가?

질문
  H0: 학기 중 평일과 주말의 07–10시 하차 비중 차이(주말 − 평일) = 0
  H1: 차이 ≠ 0 (양측)
  - 하차 비중 = 07–10시 하차 ÷ 그날 하루 하차. 이용 규모가 아니라 '언제 내리는가'를 본다.
  - 학기 = 3·4·5·9·10·11월 (data_preparation.ipynb와 같은 정의). 방학과 섞이지 않게 학기 주만 쓴다.

왜 이렇게 검정하나
  - 날마다 하나씩 세면 표본이 수만 개가 되지만, 같은 역의 이웃한 날·주는 서로 닮아(자기상관) 독립이 아니다.
    → 한 주를 한 묶음으로 보고(평일 5일과 그 주말 2일을 짝지어) 주마다 Δ = 주말 비중 − 평일 비중을 구한다.
  - 이웃한 주도 닮았을 수 있어 연속한 2주를 한 '블록'으로 묶고, 블록을 검정의 단위로 쓴다.
  - 부호 뒤집기 검정(sign-flip permutation): H0가 맞다면 블록 Δ의 부호는 +든 −든 똑같이 그럴듯하다.
    부호를 무작위로 뒤집어 만든 평균들 사이에서 실제 평균이 얼마나 극단적인지가 p값이다.
    정규분포를 가정하지 않는다.
  - 블록 bootstrap 95% 신뢰구간: 블록을 복원 추출해 평균을 다시 구하기를 10,000번 → 2.5%·97.5% 분위수.
  - 블록이 6개보다 적으면 가능한 가장 작은 p값(2/2^5 = 0.0625)도 0.05를 넘으므로 p값을 내지 않고 사유를 적는다.
  - 패턴 그룹 6개를 따로 검정할 때는 Holm 방법으로 p값을 보정한다(여러 번 검정하면 우연히 작은 p가 나오기 쉬움).

표본 고르기
  - '완전 주': 월~일 7일이 모두 학기 달 안에 있고, 공휴일·근로자의 날·원자료 오류로 뺀 날이 하나도 없는 주
  - 역·주: 그 주 7일 모두 하차 기록이 있는 역만. 승하차 한쪽만 기록된 역(환승역 집계 방식)은 뺀다.
  - '공통' 역: 그 해 모든 완전 주에 다 있는 역만 써서, 주마다 평균에 들어가는 역이 바뀌지 않게 한다.
    (한 주라도 하루가 빠진 역은 그 해 전체에서 빠진다 — 빠진 역 수는 log의 stations_dropped)
  - 연도: 2022–2024. 2020·2021년은 비대면 수업으로 학기 중 모습이 달라 뺐다.

자료: 서울교통공사 역별 일별 시간대별 승하차인원(1~8호선), 그룹은 site/data/map/metro.json(pipeline_map.py)
실행: python analysis/pipeline_hypothesis.py   (metroverse 폴더에서, pipeline_map.py 다음)
결과: site/data/map/test.json, test.js (window.HTEST)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline_week as pw  # noqa: E402  (일별 자료 읽기·공휴일 규칙을 함께 쓴다)

OUT = pw.OUT
YEARS = [2022, 2023, 2024]
SEMESTER = {3, 4, 5, 9, 10, 11}
AM_BINS = [2, 3, 4]          # 19칸 중 07–08, 08–09, 09–10시
SEED = 42
N_RESAMPLE = 10_000
EXACT_MAX = 16               # 블록이 이 이하면 2^B가지 부호를 모두 따진다
MIN_BLOCKS = 6
BLOCK_WEEKS = 2


# ------------------------------------------------------------------ 통계 함수
def sign_flip_test(x: np.ndarray, n_perm: int = N_RESAMPLE, seed: int = SEED) -> float:
    """블록 값 x의 평균이 0인지 보는 양측 부호 뒤집기 검정의 p값.

    블록이 EXACT_MAX개 이하이면 모든 부호 조합을 따진 정확한 p값,
    그보다 많으면 무작위로 n_perm번 뒤집은 근사 p값((1 + 극단 개수) / (1 + n_perm))."""
    x = np.asarray(x, float)
    obs = abs(x.mean())
    tol = 1e-9 * np.abs(x).max()          # 부동소수점 오차로 '실제와 같은 평균'을 놓치지 않게
    if len(x) <= EXACT_MAX:
        bits = (np.arange(2 ** len(x))[:, None] >> np.arange(len(x))) & 1
        signs = 1.0 - 2.0 * bits          # 2^B가지 부호 조합 (+1/−1)
        return float(np.mean(np.abs(signs @ x / len(x)) >= obs - tol))
    rng = np.random.default_rng(seed)
    signs = rng.choice((1.0, -1.0), size=(n_perm, len(x)))
    hits = int(np.sum(np.abs(signs @ x / len(x)) >= obs - tol))
    return (1 + hits) / (1 + n_perm)


def block_bootstrap_ci(x: np.ndarray, n_boot: int = N_RESAMPLE, seed: int = SEED,
                       level: float = 0.95) -> tuple[float, float]:
    """블록 값 x를 복원 추출해 평균의 백분위수 신뢰구간을 구한다.

    블록이 적으면(6~10개) 구간이 실제보다 좁게 나올 수 있는 근사이다. p값(부호 뒤집기)과는 따로 계산하므로
    드물게 두 결과가 어긋날 수 있다 — 판정은 p값으로 하고 구간은 효과 크기의 범위로 읽는다."""
    x = np.asarray(x, float)
    rng = np.random.default_rng(seed)
    means = x[rng.integers(0, len(x), size=(n_boot, len(x)))].mean(axis=1)
    a = (1 - level) / 2
    return float(np.quantile(means, a)), float(np.quantile(means, 1 - a))


def make_blocks(weeks, size: int = BLOCK_WEEKS) -> list[list[int]]:
    """정렬된 주 시작일(월요일) 목록을 연속한 size주씩 묶는다. 중간에 빠진 주가 있으면 거기서 끊는다."""
    blocks, cur = [], []
    for i, w in enumerate(weeks):
        if cur and (len(cur) == size or w - weeks[cur[-1]] != pd.Timedelta(weeks=1)):
            blocks.append(cur)
            cur = []
        cur.append(i)
    if cur:
        blocks.append(cur)
    return blocks


def holm(p: list[float], m: int | None = None) -> list[float]:
    """Holm 보정 p값 (원래 순서대로). m = 전체 가설 수 — p를 내지 못한 가설도 세어 보정을 느슨하게 하지 않는다."""
    p = np.asarray(p, float)
    m = len(p) if m is None else m
    order = np.argsort(p)
    adj = np.empty_like(p)
    running = 0.0
    for rank, i in enumerate(order):
        running = max(running, min(1.0, (m - rank) * p[i]))
        adj[i] = running
    return adj.tolist()


def run_test(weekly: pd.Series, min_blocks: int = MIN_BLOCKS) -> dict:
    """주별 Δ(인덱스 = 주 시작일) → 효과 크기·95% CI·p값·표본 수.

    효과 크기는 블록 평균들의 평균이다(검정·CI와 같은 단위). 공휴일 주가 끼면 1주짜리 블록이 생기는데,
    2주 블록과 같은 무게로 센다(블록 안의 주 수로 가중하면 검정의 교환 가능성이 흐려짐) — 개수는 n_single로 남긴다."""
    weekly = weekly.dropna().sort_index()
    weeks = list(weekly.index)
    blocks = make_blocks(weeks)
    res = {"effect": None, "n_weeks": len(weeks), "n_blocks": len(blocks),
           "n_single": sum(len(b) == 1 for b in blocks), "ci": None, "p": None, "reason": None}
    if not blocks:
        res["reason"] = "완전 주 자료가 없습니다."
        return res
    bx = np.array([weekly.iloc[b].mean() for b in blocks])
    res["effect"] = float(bx.mean())
    if len(blocks) < min_blocks:
        res["reason"] = (f"블록이 {len(blocks)}개뿐입니다. {min_blocks}개보다 적으면 부호 뒤집기 검정이 낼 수 있는 "
                         f"가장 작은 p값도 0.05를 넘어 p값과 신뢰구간을 내지 않습니다.")
        return res
    res["ci"] = list(block_bootstrap_ci(bx))
    res["p"] = sign_flip_test(bx)
    return res


# ------------------------------------------------------------------ 표본 만들기
def complete_weeks(y: int, holidays: set) -> set:
    """y년의 '완전 주' 시작일(월요일): 7일이 모두 학기 달이고 빼는 날이 없는 주."""
    out = set()
    for mon in pd.date_range(f"{y}-01-01", f"{y}-12-31", freq="W-MON"):
        days = pd.date_range(mon, periods=7)
        if all(d.year == y and d.month in SEMESTER and d not in holidays for d in days):
            out.add(mon)
    return out


def station_week_delta(df: pd.DataFrame, weeks: set) -> pd.DataFrame:
    """역·날짜별 하차(off_am = 07–10시, off_all = 하루) → 역·주별 평일·주말 비중과 Δ.

    그 주 7일이 모두 기록된(off_all > 0) 역·주만 남긴다. 비중은 날짜별 비중의 평균이 아니라
    합의 비(Σ아침 ÷ Σ하루)로 구해 이용이 많은 날과 적은 날을 같은 무게로 보지 않는다."""
    d = df[df.off_all > 0].copy()
    d["week"] = d.date - pd.to_timedelta(d.date.dt.day_of_week, unit="D")
    d = d[d.week.isin(weeks)].copy()
    d["we"] = d.date.dt.day_of_week >= 5
    full = d.groupby(["id", "week"]).date.transform("size") == 7
    g = d[full].groupby(["id", "week", "we"])[["off_am", "off_all"]].sum()
    share = (g.off_am / g.off_all).unstack("we").reindex(columns=[False, True])
    out = pd.DataFrame({"wd": share[False], "we": share[True]}).reset_index()
    out["delta"] = out.we - out.wd
    if "id" not in out:                       # 빈 입력
        out = pd.DataFrame(columns=["id", "week", "wd", "we", "delta"])
    return out


def station_days(y: int) -> tuple[pd.DataFrame, dict]:
    """y년 일별 원자료 → 역(지도 id)·날짜별 07–10시 하차와 하루 하차. 한쪽만 기록된 역은 뺀다."""
    log = {}
    f = pw.load_year(y, log)
    f["id"] = [f"{pw.line_of(int(c))}-{pw.norm(n)}" for c, n in zip(f.code, f.name)]
    bins = list(range(pw.NB))
    f["all"] = f[bins].sum(axis=1)
    f["am"] = f[AM_BINS].sum(axis=1)
    tot = f.groupby(["id", "dir"])["all"].sum().unstack(fill_value=0).reindex(columns=[0, 1], fill_value=0)
    one = tot[(tot[0] < pw.ONE_SIDE * tot.sum(axis=1)) | (tot[1] < pw.ONE_SIDE * tot.sum(axis=1))].index
    off = f[(f.dir == 1) & ~f.id.isin(one)]
    d = (off.groupby(["id", "date"])[["am", "all"]].sum().reset_index()
         .rename(columns={"am": "off_am", "all": "off_all"}))
    return d, {"one_side": sorted(one), "fixes": log[str(y)].get("fixes", [])}


def r4(v):
    return None if v is None else round(float(v), 5)


def pack(res: dict, **extra) -> dict:
    out = {"effect": r4(res["effect"]), "ci": [r4(c) for c in res["ci"]] if res["ci"] else None,
           "p": r4(res["p"]), "n_weeks": res["n_weeks"], "n_blocks": res["n_blocks"], "n_single": res["n_single"],
           "reason": res["reason"]}
    out.update(extra)
    return out


def main():
    M = json.load(open(OUT / "metro.json", encoding="utf-8"))
    seoul = {s["id"] for s in M["stations"] if s["line"] <= 8}
    holidays = pw.HOL | pw.LABOR | set(pw.EXCLUDE)

    panels, log = [], {}
    for y in YEARS:
        d, lg = station_days(y)
        d = d[d.id.isin(seoul)]
        weeks = complete_weeks(y, holidays)
        sw = station_week_delta(d, weeks)
        used = sorted(set(sw.week))
        # 공통 역: 그 해 모든 완전 주에 다 있는 역
        cnt = sw.groupby("id").week.nunique()
        common = set(cnt[cnt == len(used)].index)
        sw = sw[sw.id.isin(common)].copy()
        st = M["years"][str(y)]["st"]
        sw["g"] = sw.id.map(lambda s: st.get(s, {}).get("g", -1))
        sw["year"] = y
        panels.append(sw)
        log[str(y)] = {"complete_weeks": len(weeks), "weeks_used": len(used),
                       "stations_common": len(common), "stations_dropped": int(cnt.size - len(common)),
                       "one_side": lg["one_side"], "fixes": lg["fixes"],
                       "weeks": [f"{w:%Y-%m-%d}" for w in used]}
        print(y, {k: v for k, v in log[str(y)].items() if k != "weeks"})
    P = pd.concat(panels, ignore_index=True)

    weekly = P.groupby("week").delta.mean()
    overall = run_test(weekly)
    wd_share, we_share = P.wd.mean(), P.we.mean()
    print("overall", overall)

    by_year = {}
    for y in YEARS:
        by_year[str(y)] = pack(run_test(P[P.year == y].groupby("week").delta.mean()),
                               n_stations=int(P[P.year == y].id.nunique()))

    by_group, raw_p = [], []
    for gi, g in enumerate(M["groups"]):
        sub = P[P.g == gi]
        if sub.empty:
            continue
        res = run_test(sub.groupby("week").delta.mean())
        by_group.append(pack(res, g=gi, letter=g.get("letter"), name=g.get("name"),
                             n_stations=int(sub.id.nunique()), wd=r4(sub.wd.mean()), we=r4(sub.we.mean())))
        raw_p.append(res["p"])
    ok = [i for i, p in enumerate(raw_p) if p is not None]
    for i, a in zip(ok, holm([raw_p[i] for i in ok], m=len(by_group))):
        by_group[i]["p_holm"] = r4(a)
    for b in by_group:
        print("group", b)

    # 역마다 (탐색용 — 역이 많아 보정하지 않음. 화면에도 그렇게 적는다)
    st_out = {}
    for sid, sub in P.groupby("id"):
        s = sub.set_index("week").delta
        res = run_test(s)
        ci = res["ci"] or [None, None]
        st_out[sid] = [r4(res["effect"]), r4(ci[0]), r4(ci[1]), r4(res["p"]), res["n_weeks"], res["n_blocks"]]

    out = {
        "meta": {
            "question": "학기 중 평일과 주말의 아침(07–10시) 하차 비중은 다른가?",
            "h0": "학기 중 주말 − 평일의 07–10시 하차 비중 차이 = 0",
            "h1": "차이 ≠ 0 (양측)",
            "measure": "07–10시 하차 ÷ 그날 하루 하차",
            "semester_months": sorted(SEMESTER), "years": YEARS,
            "method": {"unit": "역·주 Δ(주말 − 평일) → 주별 역 평균 → 연속 2주 블록 평균",
                       "test": "블록 부호 뒤집기 검정(양측)", "ci": "블록 bootstrap 95% 백분위수 구간",
                       "resamples": N_RESAMPLE, "exact_max_blocks": EXACT_MAX, "seed": SEED,
                       "min_blocks": MIN_BLOCKS, "multiple": "패턴 그룹은 Holm 보정"},
            "sample": {"station_weeks": int(len(P)), "stations": int(P.id.nunique()), "weeks": int(weekly.size)},
            "log": log,
            "st_cols": ["effect", "ci_lo", "ci_hi", "p", "n_weeks", "n_blocks"],
        },
        "overall": pack(overall, wd=r4(wd_share), we=r4(we_share)),
        "by_year": by_year,
        "by_group": by_group,
        "weekly": {f"{w:%Y-%m-%d}": r4(v) for w, v in weekly.items()},
        "st": st_out,
    }
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    (OUT / "test.json").write_text(text, encoding="utf-8")
    (OUT / "test.js").write_text("// 생성: analysis/pipeline_hypothesis.py — 직접 고치지 말 것\nwindow.HTEST = " + text + ";\n",
                                 encoding="utf-8")
    print("size", (OUT / "test.js").stat().st_size)


if __name__ == "__main__":
    main()
