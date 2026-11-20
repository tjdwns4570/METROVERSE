"""METROVERSE 분석 파이프라인.

서울교통공사 '역별 일별 시간대별 승하차인원' 원자료(공공데이터포털 15048032)를 읽어
1) 정제(서울 소재 역, 운영 기간, 관측일) 2) EDA 3) 시간대 비중 군집분석
4) 평일·주말 비교 5) 웹사이트용 JSON 내보내기 를 한 번에 수행한다.

실행:  python analysis/pipeline.py      (metroverse 폴더에서)
"""
from __future__ import annotations

import json
import os
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.cluster import KMeans
from sklearn.metrics import adjusted_rand_score, davies_bouldin_score, silhouette_samples, silhouette_score

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "site" / "data"
PROC = ROOT / "data" / "processed"

MAIN_YEAR, CHECK_YEAR = 2024, 2023
BIN_LABELS = ["06시 이전"] + [f"{h:02d}–{h + 1:02d}시" for h in range(6, 24)] + ["24시 이후"]
BIN_SHORT = ["~06"] + [f"{h:02d}" for h in range(6, 24)] + ["24~"]
NB = len(BIN_LABELS)  # 20

# 서울교통공사 관할이지만 서울 밖에 있는 역 (호선, 역번호) — 역 주소 기준
NON_SEOUL = {
    ("3호선", 309): "지축 · 경기 고양시",
    ("5호선", 2563): "미사 · 경기 하남시",
    ("5호선", 2564): "하남풍산 · 경기 하남시",
    ("5호선", 2565): "하남시청 · 경기 하남시",
    ("5호선", 2566): "하남검단산 · 경기 하남시",
    ("7호선", 2711): "장암 · 경기 의정부시",
    ("7호선", 2749): "철산 · 경기 광명시",
    ("7호선", 2750): "광명사거리 · 경기 광명시",
    ("7호선", 2753): "까치울 · 경기 부천시",
    ("7호선", 2755): "춘의 · 경기 부천시",
    ("7호선", 2756): "신중동 · 경기 부천시",
    ("7호선", 2757): "부천시청 · 경기 부천시",
    ("7호선", 2758): "상동 · 경기 부천시",
    ("7호선", 2759): "삼산체육관 · 인천 부평구",
    ("7호선", 2760): "굴포천 · 인천 부평구",
    ("8호선", 2822): "산성 · 경기 성남시",
    ("8호선", 2823): "남한산성입구 · 경기 성남시",
    ("8호선", 2824): "단대오거리 · 경기 성남시",
    ("8호선", 2825): "신흥 · 경기 성남시",
    ("8호선", 2826): "수진 · 경기 성남시",
    ("8호선", 2827): "모란 · 경기 성남시",
    ("8호선", 2828): "남위례 · 경기 성남시",
}

# 관공서의 공휴일에 관한 규정 + 대체공휴일 + 임시공휴일 (토·일과 겹치는 날 포함)
HOLIDAYS = {
    2023: ["2023-01-01", "2023-01-21", "2023-01-22", "2023-01-23", "2023-01-24", "2023-03-01",
           "2023-05-05", "2023-05-27", "2023-05-29", "2023-06-06", "2023-08-15", "2023-09-28",
           "2023-09-29", "2023-09-30", "2023-10-02", "2023-10-03", "2023-10-09", "2023-12-25"],
    2024: ["2024-01-01", "2024-02-09", "2024-02-10", "2024-02-11", "2024-02-12", "2024-03-01",
           "2024-04-10", "2024-05-05", "2024-05-06", "2024-05-15", "2024-06-06", "2024-08-15",
           "2024-09-16", "2024-09-17", "2024-09-18", "2024-10-01", "2024-10-03", "2024-10-09",
           "2024-12-25"],
}
MIN_DAYS = 60           # 이보다 관측일이 적으면 분석에서 제외
OPEN_RATIO = 0.2        # 맨 앞에서 OPEN_RUN일 이상 연속으로 중앙값의 20% 미만이면 개통 전 기록으로 본다
OPEN_RUN = 3
N_BOOT = 100           # 역 부트스트랩 반복 횟수
STAB_MIN = 0.8          # k 선정: 역 부트스트랩 안정성이 이 값 이상인 k 중 가장 큰 k
K_RANGE = range(2, 9)
SEED = 0
warnings.filterwarnings("ignore", category=RuntimeWarning)  # macOS Accelerate의 거짓 matmul 경고


# ---------------------------------------------------------------- 1. 읽기·정제
def load(year: int) -> pd.DataFrame:
    df = pd.read_csv(RAW / f"seoulmetro_daily_hourly_{year}.csv", encoding="cp949")
    hours = list(df.columns[6:])
    assert len(hours) == NB, hours
    df = df.rename(columns={"수송일자": "date", "호선": "line", "역번호": "code", "역명": "name", "승하차구분": "dir"})
    df = df.rename(columns=dict(zip(hours, range(NB))))
    df["date"] = pd.to_datetime(df["date"])
    df = df[["date", "line", "code", "name", "dir"] + list(range(NB))]
    return fix_subtotal_shift(df)


FIXES: list = []


def fix_subtotal_shift(df: pd.DataFrame) -> pd.DataFrame:
    """어떤 달 파일에 '소계' 칸이 끼어 들어가 뒤 시간대가 한 칸씩 밀린 경우를 찾아 되돌린다.

    발견: 2024년 4월은 모든 행에서 '13-14시간대' 값 = 06시이전~12-13시 합(오전 소계)이고,
    14-15시 칸부터 실제 13-14시 값이 시작되며 마지막 '24시이후' 칸에 23-24시와 24시 이후가 합쳐져 있다.
    → 소계 칸을 빼고 한 칸씩 당긴 뒤, 마지막 칸은 같은 역·방향의 전후 달 비율로 나눈다(추정).
    """
    V = df[list(range(NB))].to_numpy(float)
    cs = np.cumsum(V, axis=1)
    month = df["date"].dt.to_period("M")
    for k in range(2, NB):
        hit = pd.Series((V[:, k] == cs[:, k - 1]) & (V[:, k] > 0)).groupby(month.values).mean()
        for per in hit[hit > 0.5].index:
            m = (month == per).to_numpy()
            # 전후 달에서 (23-24시 : 24시 이후) 비율
            near = month.isin([per - 1, per + 1]).to_numpy()
            ref = df.loc[near].groupby(["line", "code", "dir"])[[NB - 2, NB - 1]].sum()
            share_last = (ref[NB - 1] / ref[[NB - 2, NB - 1]].sum(axis=1)).fillna(0.15)
            fixed = np.concatenate([V[m, :k], V[m, k + 1:], np.zeros((m.sum(), 1))], axis=1)
            merged = fixed[:, NB - 2].copy()
            key = pd.MultiIndex.from_frame(df.loc[m, ["line", "code", "dir"]])
            sl = share_last.reindex(key).fillna(0.15).to_numpy()
            fixed[:, NB - 1] = np.round(merged * sl)
            fixed[:, NB - 2] = merged - fixed[:, NB - 1]
            df.loc[m, list(range(NB))] = fixed
            FIXES.append({"month": str(per), "rows": int(m.sum()), "subtotal_col": BIN_LABELS[k],
                          "share_matched": round(float(hit[per]), 4),
                          "note": f"'{BIN_LABELS[k]}' 칸이 앞 시간대 합(소계)이라 제거하고 뒤 칸을 한 칸씩 당김. "
                                  "마지막 칸(23–24시+24시 이후)은 전후 달 비율로 나눔(추정)."})
    return df


def validate_against_city(df: pd.DataFrame, year: int):
    """서울시 열린데이터광장 '지하철 호선별 역별 승하차 인원'(OA-12914, 일 합계)과 월별 비교."""
    import glob, io
    files = sorted(glob.glob(str(RAW / f"seoul_daily_totals_{year}" / "*.csv")))
    if not files:
        return None
    frames = []
    for f in files:
        b = open(f, "rb").read()
        for enc in ("utf-8-sig", "cp949"):
            try:
                frames.append(pd.read_csv(io.StringIO(b.decode(enc)), index_col=False)); break
            except UnicodeDecodeError:
                continue
    o = pd.concat(frames)
    o.columns = [c.strip() for c in o.columns]
    o = o[o["노선명"].isin([f"{i}호선" for i in range(1, 9)])]
    o = o.assign(date=pd.to_datetime(o["사용일자"].astype(str)), line=o["노선명"],
                 nm=o["역명"].astype(str).str.split("(").str[0])
    d = df.assign(tot=df[list(range(NB))].sum(axis=1), nm=df["name"].str.split("(").str[0])
    d = d.pivot_table(index=["date", "line", "nm"], columns="dir", values="tot", aggfunc="sum").reset_index()
    m = d.merge(o, on=["date", "line", "nm"])
    rows = []
    for per, g in m.groupby(m["date"].dt.month):
        rows.append({"month": int(per), "on_ratio": round(float(g["승차"].sum() / g["승차총승객수"].sum()), 4),
                     "off_ratio": round(float(g["하차"].sum() / g["하차총승객수"].sum()), 4),
                     "station_days": int(len(g))})
    return {"matched": int(len(m)), "of": int(len(d)), "monthly": rows,
            "source": "서울시 열린데이터광장 OA-12914 지하철 호선별 역별 승하차 인원 (일 합계)"}


def short_name(full: str) -> str:
    return full.split("(")[0]


def clean(df: pd.DataFrame, year: int):
    log = {"raw_rows": int(len(df)), "raw_stations": int(df.groupby(["line", "code"]).ngroups)}
    dup = int(df.duplicated(["date", "line", "code", "dir"]).sum())
    neg = int((df[list(range(NB))] < 0).sum().sum())
    na = int(df.isna().sum().sum())
    log.update(duplicates=dup, negatives=neg, missing=na)

    keys = df[["line", "code"]].drop_duplicates().itertuples(index=False)
    outside = [(l, c) for l, c in keys if (l, c) in NON_SEOUL]
    df = df[~df.set_index(["line", "code"]).index.isin(list(NON_SEOUL))].copy()
    excluded = [{"line": l, "code": int(c), "reason": "서울 밖 · " + NON_SEOUL[(l, c)].split(" · ")[1],
                 "name": NON_SEOUL[(l, c)].split(" · ")[0]} for l, c in outside]

    df["tot"] = df[list(range(NB))].sum(axis=1)
    day = df.groupby(["line", "code", "date"])["tot"].sum().reset_index()
    trimmed = []
    keep = []
    for (l, c), g in day.groupby(["line", "code"]):
        g = g.sort_values("date")
        med = g["tot"].median()
        low = (g["tot"] < OPEN_RATIO * med).to_numpy()
        run = int(np.argmin(low)) if not low.all() else len(low)  # 맨 앞에서 이어지는 '낮은 날' 길이
        before = run if run >= OPEN_RUN else 0                      # 공휴일 하루는 개통 전으로 보지 않음
        first = g["date"].iloc[before]
        if before:
            trimmed.append({"line": l, "code": int(c), "name": df.loc[(df.line == l) & (df.code == c), "name"].iloc[0],
                            "dropped_days": before, "first_day": first.strftime("%Y-%m-%d")})
        keep.append(g[g["date"] >= first][["line", "code", "date"]])
    keep = pd.concat(keep)
    df = df.merge(keep, on=["line", "code", "date"])

    days = df.groupby(["line", "code"])["date"].nunique()
    few = days[days < MIN_DAYS]
    for (l, c), n in few.items():
        excluded.append({"line": l, "code": int(c), "name": df.loc[(df.line == l) & (df.code == c), "name"].iloc[0],
                         "reason": f"관측일 부족 ({n}일)"})
    df = df[~df.set_index(["line", "code"]).index.isin(list(few.index))]

    hol = set(pd.to_datetime(HOLIDAYS[year]))
    df["daytype"] = np.where(df["date"].isin(hol) | (df["date"].dt.dayofweek == 6), "sunhol",
                             np.where(df["date"].dt.dayofweek == 5, "sat", "weekday"))
    log.update(stations=int(df.groupby(["line", "code"]).ngroups), rows=int(len(df)),
               excluded=excluded, trimmed=trimmed)
    return df, log


def station_id(line: str, code: int) -> str:
    return f"L{line[0]}-{code}"


# ---------------------------------------------------------------- 2. 집계
def daily_cube(df: pd.DataFrame, dates: pd.DatetimeIndex):
    """역별 (날짜 × 승/하 × 시간대) 배열. 관측 없음은 NaN."""
    st = df[["line", "code", "name"]].drop_duplicates(["line", "code"]).sort_values(["line", "code"])
    ids = [station_id(l, c) for l, c in zip(st.line, st.code)]
    cube = np.full((len(st), len(dates), 2, NB), np.nan)
    pos = {k: i for i, k in enumerate(zip(st.line, st.code))}
    dpos = {d: i for i, d in enumerate(dates)}
    vals = df[list(range(NB))].to_numpy(float)
    si = np.array([pos[k] for k in zip(df.line, df.code)])
    di = np.array([dpos[d] for d in df.date])
    ri = (df["dir"] == "하차").to_numpy().astype(int)
    cube[si, di, ri] = vals
    return st.reset_index(drop=True), ids, cube


def profile(cube, mask):
    """평균 일 이용(인원/일) — mask: 날짜 boolean."""
    sub = cube[:, mask]
    return np.nanmean(sub, axis=1)  # (n, 2, NB)


def shares(prof):
    tot = prof.sum(axis=(1, 2), keepdims=True)
    return (prof / tot).reshape(len(prof), -1)


# ---------------------------------------------------------------- 3. 군집
def choose_k(X, cube, wd_mask, rng):
    rows = []
    fits = {}
    for k in K_RANGE:
        km = KMeans(k, n_init=50, random_state=SEED).fit(X)
        fits[k] = km
        lab = km.labels_
        # 안정성 ① 측정: 평일을 부트스트랩으로 다시 뽑아 프로파일을 만들고 다시 군집 → ARI
        aris_day, aris_st = [], []
        wd_idx = np.where(wd_mask)[0]
        for b in range(20):
            samp = rng.choice(wd_idx, size=len(wd_idx), replace=True)
            Xb = shares(np.nanmean(cube[:, samp], axis=1))
            Xb = np.where(np.isnan(Xb), X, Xb)
            aris_day.append(adjusted_rand_score(lab, KMeans(k, n_init=10, random_state=b).fit_predict(Xb)))
        # 안정성 ② 표본: 역을 복원추출해 다시 학습한 뒤 전체 역을 배정 → ARI
        for b in range(N_BOOT):
            idx = rng.choice(len(X), size=len(X), replace=True)
            kb = KMeans(k, n_init=10, random_state=b).fit(X[idx])
            aris_st.append(adjusted_rand_score(lab, kb.predict(X)))
        rows.append({"k": k, "silhouette": round(float(silhouette_score(X, lab)), 3),
                     "davies_bouldin": round(float(davies_bouldin_score(X, lab)), 3),
                     "stability": round(float(np.mean(aris_st)), 3),
                     "stability_sd": round(float(np.std(aris_st)), 3),
                     "stability_days": round(float(np.mean(aris_day)), 3),
                     "inertia": round(float(km.inertia_), 5),
                     "min_size": int(np.bincount(lab).min())})
    return pd.DataFrame(rows), fits


def describe_centroid(c):
    on, off = c[:NB], c[NB:]
    m = slice(1, 4)      # 06–09
    e = slice(12, 15)    # 17–20
    mid = slice(5, 12)   # 10–17
    late = slice(16, 20)  # 21시 이후
    return {
        "morning_on": float(on[m].sum()), "morning_off": float(off[m].sum()),
        "evening_on": float(on[e].sum()), "evening_off": float(off[e].sum()),
        "midday": float(on[mid].sum() + off[mid].sum()), "late_on": float(on[late].sum()),
        "peak_on": int(np.argmax(on)), "peak_off": int(np.argmax(off)),
    }


def pattern_label(c) -> str:
    """중심 곡선에서 '관찰 가능한' 이름을 만든다 (지역 유형 이름은 쓰지 않음)."""
    f = describe_centroid(c)
    mon, moff = f["morning_on"], f["morning_off"]
    first, second = ("하차", "승차") if moff > mon else ("승차", "하차")
    ratio = max(mon, moff) / max(min(mon, moff), 1e-9)
    if ratio >= 3:
        return f"아침 {first}·저녁 {second} 집중형"
    if ratio >= 1.25:
        return f"아침 {first} 우세·낮 분산형"
    return "아침·저녁 균형형"


def main():
    rng = np.random.default_rng(SEED)
    raw = load(MAIN_YEAR)
    check_raw = validate_against_city(raw, MAIN_YEAR)
    df, log = clean(raw, MAIN_YEAR)
    log["fixes"] = list(FIXES)
    log["validation"] = check_raw
    print("fixes", FIXES); print("validation", check_raw and check_raw["monthly"])
    dates = pd.DatetimeIndex(sorted(df["date"].unique()))
    hol = set(pd.to_datetime(HOLIDAYS[MAIN_YEAR]))
    dtype = np.where(dates.isin(hol) | (dates.dayofweek == 6), "sunhol",
                     np.where(dates.dayofweek == 5, "sat", "weekday"))
    st, ids, cube = daily_cube(df, dates)
    n = len(st)
    wd, we = dtype == "weekday", dtype != "weekday"
    sat, sun = dtype == "sat", dtype == "sunhol"

    p_wd, p_we = profile(cube, wd), profile(cube, we)
    p_sat, p_sun = profile(cube, sat), profile(cube, sun)
    daily = np.nansum(cube, axis=(2, 3))
    daily[np.all(np.isnan(cube), axis=(2, 3))] = np.nan
    obs = (~np.isnan(daily)).sum(axis=1)
    obs_wd = (~np.isnan(daily[:, wd])).sum(axis=1)
    obs_we = (~np.isnan(daily[:, we])).sum(axis=1)

    # ---- 이상치(급증·급감) 표: 같은 달·같은 요일유형 중앙값 대비 ×3 이상 / 0.3 이하
    months = dates.month.to_numpy()
    anomalies = []
    for i in range(n):
        for mth in range(1, 13):
            for t in ["weekday", "sat", "sunhol"]:
                msk = (months == mth) & (dtype == t)
                v = daily[i, msk]
                if np.isnan(v).all():
                    continue
                med = np.nanmedian(v)
                if med < 300:
                    continue
                for j in np.where(msk)[0]:
                    r = daily[i, j] / med
                    if r >= 3 or r <= 0.3:
                        anomalies.append({"id": ids[i], "date": dates[j].strftime("%Y-%m-%d"),
                                          "value": int(daily[i, j]), "median": int(med), "ratio": round(float(r), 2)})
    anomalies.sort(key=lambda a: -abs(np.log(a["ratio"])))

    # ---- 군집: 평일 시간대 비중 (승차 20 + 하차 20 = 40차원, 합 1)
    X = shares(p_wd)
    metrics, fits = choose_k(X, cube, wd, rng)
    print(metrics.to_string(index=False))
    K = int(os.environ.get("MV_K", 0)) or None
    if K is None:
        # 선정 규칙: 역 부트스트랩 안정성(ARI)이 STAB_MIN 이상인 k 중 가장 큰 k
        #  = '흔들리지 않는 범위에서 가장 자세한 묶음'. 실루엣은 참고 지표로 함께 표시한다.
        ok = metrics[metrics.stability >= STAB_MIN]
        K = int(ok.k.max())
    km = fits[K]
    lab = km.labels_
    C = km.cluster_centers_
    # 그룹 번호를 '아침 하차 비중' 큰 순으로 정렬해 재현 가능하게
    order = np.argsort([-describe_centroid(c)["morning_off"] for c in C])
    remap = {old: new for new, old in enumerate(order)}
    lab = np.array([remap[l] for l in lab])
    C = C[order]
    D = np.linalg.norm(X[:, None, :] - C[None, :, :], axis=2)
    sil = silhouette_samples(X, lab)
    d_sorted = np.sort(D, axis=1)
    margin = d_sorted[:, 0] / d_sorted[:, 1]
    second = np.argsort(D, axis=1)[:, 1]

    Xwe = shares(p_we)
    D_we = np.linalg.norm(Xwe[:, None, :] - C[None, :, :], axis=2)
    we_group = D_we.argmin(axis=1)
    tvd = 0.5 * np.abs(Xwe - X).sum(axis=1)

    # ---- 2023 안정성: 같은 역을 2023 평일로 다시 배정
    raw23 = load(CHECK_YEAR)
    df23, log23 = clean(raw23, CHECK_YEAR)
    d23 = pd.DatetimeIndex(sorted(df23["date"].unique()))
    hol23 = set(pd.to_datetime(HOLIDAYS[CHECK_YEAR]))
    wd23 = ~(d23.isin(hol23) | (d23.dayofweek >= 5))
    st23, ids23, cube23 = daily_cube(df23, d23)
    X23 = shares(profile(cube23, wd23))
    # 2024에도 있는 역만 비교 (2023에만 따로 기록된 3호선 충무로·6호선 연신내 등은 비교 불가)
    ok23 = ~np.isnan(X23).any(axis=1) & np.isin(ids23, ids)
    X23, ids23 = X23[ok23], [s for s, o in zip(ids23, ok23) if o]
    g23 = np.linalg.norm(X23[:, None, :] - C[None, :, :], axis=2).argmin(axis=1)
    m23 = dict(zip(ids23, g23))
    common = [i for i, s in enumerate(ids) if s in m23]
    same23 = float(np.mean([lab[i] == m23[ids[i]] for i in common]))
    lab23_refit = KMeans(K, n_init=50, random_state=SEED).fit_predict(X23)
    ari23 = adjusted_rand_score([lab[i] for i in common],
                                [lab23_refit[ids23.index(ids[i])] for i in common])
    print(f"K={K}, 2023 same-group={same23:.3f}, 2023 refit ARI={ari23:.3f}")

    # ---- k별 소속 (군집 수 바꿔보기 실험용)
    alt = {}
    for k, f in fits.items():
        cc = f.cluster_centers_
        o = np.argsort([-describe_centroid(c)["morning_off"] for c in cc])
        rm = {old: new for new, old in enumerate(o)}
        alt[str(k)] = {"labels": [int(rm[l]) for l in f.labels_],
                       "names": [pattern_label(c) for c in cc[o]],
                       "centroids": [[round(float(v), 5) for v in c] for c in cc[o]]}

    # ---- 시스템 전체 EDA
    sys_daily = np.nansum(daily, axis=0)
    sys_hour = np.nansum(cube, axis=0)  # (dates, 2, NB)
    eda = {
        "daily_total": [int(v) for v in sys_daily],
        "weekday_on": [int(v) for v in sys_hour[wd, 0].mean(axis=0)],
        "weekday_off": [int(v) for v in sys_hour[wd, 1].mean(axis=0)],
        "weekend_on": [int(v) for v in sys_hour[we, 0].mean(axis=0)],
        "weekend_off": [int(v) for v in sys_hour[we, 1].mean(axis=0)],
        "dow_avg": [int(sys_daily[(dates.dayofweek == d) & ~dates.isin(hol)].mean()) for d in range(7)],
        "month_avg": [int(sys_daily[dates.month == m].mean()) for m in range(1, 13)],
        "station_avg_hist": np.histogram(np.log10(np.nanmean(daily, axis=1)), bins=20)[0].tolist(),
    }

    groups = []
    for g in range(K):
        mem = np.where(lab == g)[0]
        desc = describe_centroid(C[g])
        rep = mem[np.argsort(D[mem, g])][:5]
        bnd = mem[np.argsort(-margin[mem])][:5]
        groups.append({
            "id": g, "letter": "ABCDEFGH"[g], "name": pattern_label(C[g]), "n": int(len(mem)), "on": [round(float(v), 5) for v in C[g][:NB]],
            "off": [round(float(v), 5) for v in C[g][NB:]], "features": {k: round(v, 4) if isinstance(v, float) else v for k, v in desc.items()},
            "representatives": [ids[i] for i in rep], "boundary": [ids[i] for i in bnd],
            "weekday_avg_median": int(np.median(np.nanmean(daily[mem][:, wd], axis=1))),
        })

    stations = []
    for i in range(n):
        line, code, full = st.loc[i, "line"], int(st.loc[i, "code"]), st.loc[i, "name"]
        stations.append({
            "id": ids[i], "line": line, "code": code, "name": short_name(full), "full": full,
            "days": int(obs[i]), "days_wd": int(obs_wd[i]), "days_we": int(obs_we[i]),
            "avg": int(np.nanmean(daily[i])), "avg_wd": int(np.nanmean(daily[i, wd])),
            "avg_we": int(np.nanmean(daily[i, we])),
            "avg_sat": int(np.nanmean(daily[i, sat])), "avg_sun": int(np.nanmean(daily[i, sun])),
            "wd_on": [int(round(v)) for v in p_wd[i, 0]], "wd_off": [int(round(v)) for v in p_wd[i, 1]],
            "we_on": [int(round(v)) for v in p_we[i, 0]], "we_off": [int(round(v)) for v in p_we[i, 1]],
            "group": int(lab[i]), "silhouette": round(float(sil[i]), 3), "margin": round(float(margin[i]), 3),
            "second": int(second[i]), "we_group": int(we_group[i]), "tvd": round(float(tvd[i]), 3),
            "fit": round(float(1 - 0.5 * np.abs(X[i] - C[lab[i]]).sum()), 3),
            "group_2023": int(m23[ids[i]]) if ids[i] in m23 else None,
        })

    summary = {
        "meta": {
            "title": "METROVERSE", "year": MAIN_YEAR, "check_year": CHECK_YEAR,
            "source": "서울교통공사_역별 일별 시간대별 승하차인원 정보 (공공데이터포털 15048032, 이용허락범위 제한 없음)",
            "period": [dates[0].strftime("%Y-%m-%d"), dates[-1].strftime("%Y-%m-%d")],
            "n_days": int(len(dates)), "n_weekday": int(wd.sum()), "n_sat": int(sat.sum()), "n_sunhol": int(sun.sum()),
            "n_stations": n, "bins": BIN_LABELS, "bins_short": BIN_SHORT, "holidays": HOLIDAYS[MAIN_YEAR],
            "clean_log": log, "clean_log_2023": {k: v for k, v in log23.items() if k != "excluded"} | {"excluded": log23["excluded"]},
        },
        "dates": [d.strftime("%Y-%m-%d") for d in dates], "daytype": dtype.tolist(),
        "eda": eda, "anomalies": anomalies[:60], "n_anomalies": len(anomalies),
        "cluster": {"k": K, "metrics": metrics.to_dict("records"), "groups": groups, "alt": alt,
                    "check_2023": {"same_group": round(same23, 3), "refit_ari": round(float(ari23), 3),
                                   "n_common": len(common)}},
        "stations": stations,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "summary.json").write_text(json.dumps(summary, ensure_ascii=False, separators=(",", ":")))
    (OUT / "stations").mkdir(exist_ok=True)
    for i in range(n):
        arr = cube[i]
        rows = [None if np.isnan(arr[j]).all() else [int(v) for v in arr[j, 0]] + [int(v) for v in arr[j, 1]]
                for j in range(len(dates))]
        (OUT / "stations" / f"{ids[i]}.json").write_text(json.dumps({"id": ids[i], "rows": rows}, separators=(",", ":")))
    PROC.mkdir(parents=True, exist_ok=True)
    pd.DataFrame(stations).drop(columns=["wd_on", "wd_off", "we_on", "we_off"]).to_csv(
        PROC / f"station_summary_{MAIN_YEAR}.csv", index=False, encoding="utf-8-sig")
    print(json.dumps({k: v for k, v in log.items() if k not in ("excluded", "trimmed")}, ensure_ascii=False))
    print("excluded", log["excluded"]); print("trimmed", log["trimmed"])
    print("anomalies", len(anomalies), anomalies[:12])
    for g in groups:
        print(g["letter"], g["name"], g["n"], g["features"], [stations[ids.index(r)]["name"] for r in g["representatives"]],
              "| boundary", [stations[ids.index(r)]["name"] for r in g["boundary"]])


if __name__ == "__main__":
    main()
