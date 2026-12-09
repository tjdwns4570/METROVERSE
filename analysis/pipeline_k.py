"""METROVERSE 군집 수(k) 선정 근거 — 여러 기준으로 다시 보고, 평일만으로도 같은지 확인한다.

왜 따로 하나
  pipeline_map.py는 'k = 2~8 가운데 역 부트스트랩 안정성(ARI)이 0.8 이상인 가장 큰 k'라는 규칙 하나로 k=6을 골랐다.
  실루엣만 보면 k=2가 가장 높으므로, 규칙 하나로는 근거가 약하다. 여기서는
   1) 같은 자료로 군집을 다시 만들어 사이트의 6개 그룹이 재현되는지 확인하고
   2) k마다 실루엣·Calinski–Harabasz·Davies–Bouldin·안정성·가장 작은 그룹 비중·해석 가능성(서로 다른 이름 수)을 함께 표로 남기고
   3) 평일·주말이 섞인 월 합계 대신 '평일만'(1~8호선 일별 자료)으로 군집해도 k와 그룹이 비슷한지 민감도를 본다.

자료
  - data/processed/lecture_version/monthly_hourly.csv : OA-12252 월별 자료를 역 × 연도 × 시간대 하루 평균으로 정리한 표
    (원본 JSON 130개 대신 사용. 값이 site/data/map/metro.json과 같음을 확인)
  - site/data/map/metro.json (서울 역 목록·그룹), site/data/map/week.json (평일 하루 평균, pipeline_week.py)
실행: python analysis/pipeline_k.py   (metroverse 폴더에서, pipeline_map.py·pipeline_week.py 다음)
결과: site/data/map/k_select.json, k_select.js (window.KSEL)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import linear_sum_assignment
from sklearn.cluster import KMeans
from sklearn.metrics import (adjusted_rand_score, calinski_harabasz_score, davies_bouldin_score,
                             silhouette_score)

sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline_map as pm  # noqa: E402  (같은 시간 순서·이름 규칙·설정값을 쓴다)

ROOT = pm.ROOT
OUT = pm.OUT
MONTHLY = ROOT / "data" / "processed" / "lecture_version" / "monthly_hourly.csv"
K_RANGE = pm.K_RANGE
N_BOOT = pm.N_BOOT
SEED = pm.SEED
MIN_WD = 20                  # 평일 관측일이 이보다 적은 역·연도는 평일 군집에서 뺀다 (pipeline_week와 같음)


# ------------------------------------------------------------------ 도움 함수
def match_agreement(a: np.ndarray, b: np.ndarray) -> tuple[float, dict]:
    """두 군집 결과의 일치율. 그룹 번호는 임의이므로 헝가리안 방법으로 가장 잘 맞는 짝을 찾은 뒤 센다.

    반환: (일치 비율, {a의 그룹: 짝이 된 b의 그룹})"""
    ua, ub = np.unique(a), np.unique(b)
    tab = np.array([[np.sum((a == i) & (b == j)) for j in ub] for i in ua])
    r, c = linear_sum_assignment(-tab)
    return float(tab[r, c].sum() / len(a)), {int(ua[i]): int(ub[j]) for i, j in zip(r, c)}


def k_metrics(X: np.ndarray, groups: list, rng: np.random.Generator, names_of=None) -> tuple[list, dict]:
    """k마다 여러 기준을 계산한다. 안정성은 '역' 단위 부트스트랩(같은 역의 여러 해가 함께 뽑힘)."""
    uniq = np.array(sorted(set(groups)))
    idx_by = {s: np.where(np.array(groups) == s)[0] for s in uniq}
    rows, fits = [], {}
    for k in K_RANGE:
        km = KMeans(k, n_init=30, random_state=SEED).fit(X)
        fits[k] = km
        aris = []
        for b in range(N_BOOT):
            ii = np.concatenate([idx_by[s] for s in rng.choice(uniq, size=len(uniq), replace=True)])
            aris.append(adjusted_rand_score(km.labels_, KMeans(k, n_init=5, random_state=b).fit(X[ii]).predict(X)))
        size = np.bincount(km.labels_)
        row = {"k": k,
               "silhouette": round(float(silhouette_score(X, km.labels_)), 3),
               "ch": round(float(calinski_harabasz_score(X, km.labels_)), 1),
               "db": round(float(davies_bouldin_score(X, km.labels_)), 3),
               "stability": round(float(np.mean(aris)), 3), "stability_sd": round(float(np.std(aris)), 3),
               "min_share": round(float(size.min() / size.sum()), 3)}
        if names_of:
            row["distinct_names"] = len(set(names_of(km.cluster_centers_)))
        rows.append(row)
        print(row)
    return rows, fits


def base_names(C) -> list[str]:
    """번호를 붙이기 전의 곡선 이름 — 같은 이름이 둘이면 그 k에서는 모양으로 구분되지 않는 그룹이 있다."""
    return [pm.label(c) for c in C]


# ------------------------------------------------------------------ 1. 월 합계(모든 요일) 다시 만들기
def monthly_matrix(M: dict):
    d = pd.read_csv(MONTHLY)
    seoul = {s["id"] for s in M["stations"]}
    d = d[d.id.isin(seoul)]
    wide = d.pivot_table(index=["id", "year"], columns=["dir", "hour"], values="avg")
    cols = [("on", h) for h in pm.HOURS] + [("off", h) for h in pm.HOURS]
    V = wide.reindex(columns=pd.MultiIndex.from_tuples(cols)).fillna(0).to_numpy()
    months = d.groupby(["id", "year"]).months.first().reindex(wide.index).to_numpy()
    t = V.sum(axis=1)
    partial = (V[:, :pm.NH].sum(axis=1) < pm.ONE_SIDE * t) | (V[:, pm.NH:].sum(axis=1) < pm.ONE_SIDE * t)
    keep = (months >= pm.MIN_MONTHS) & ~partial & (t > 0)
    keys = list(wide.index[keep])
    return V[keep] / t[keep, None], keys


# ------------------------------------------------------------------ 2. 평일만 (1~8호선 일별)
def weekday_matrix(W: dict):
    X, keys = [], []
    for y, Y in W["years"].items():
        for sid, r in Y["st"].items():
            if r.get("x") or "wd" not in r or r["n"][0] < MIN_WD:
                continue
            v = np.array(r["wd"], float)
            if v.sum() > 0:
                X.append(v / v.sum()); keys.append((sid, int(y)))
    return np.array(X), keys


def main():
    M = json.load(open(OUT / "metro.json", encoding="utf-8"))
    W = json.load(open(OUT / "week.json", encoding="utf-8"))
    C_site = np.array([g["on"] + g["off"] for g in M["groups"]])
    K_site = M["meta"]["k"]

    # ---- 1) 재현
    X, keys = monthly_matrix(M)
    print("monthly station-years", len(X))
    rows, fits = k_metrics(X, [k[0] for k in keys], np.random.default_rng(SEED), base_names)
    C6 = fits[K_site].cluster_centers_
    site_g = np.array([M["years"][str(y)]["st"][sid]["g"] for sid, y in keys])
    near_site = np.argmin(((X[:, None, :] - C_site[None]) ** 2).sum(-1), axis=1)
    agree_fixed = float(np.mean(near_site == site_g))            # 같은 중심에 다시 대면 사이트 그룹과 같은가
    agree_refit, pair = match_agreement(fits[K_site].labels_, site_g)  # 새로 학습해도 같은 그룹이 나오는가
    cdist = float(max(np.abs(C6[i] - C_site[j]).sum() / 2 for i, j in pair.items()))
    reproduce = {"station_years": len(X), "same_as_site_fixed": round(agree_fixed, 4),
                 "same_as_site_refit": round(agree_refit, 4), "ari_refit": round(adjusted_rand_score(fits[K_site].labels_, site_g), 3),
                 "max_centroid_tvd": round(cdist, 4)}
    print("reproduce", reproduce)

    # 규칙별로 고르면 어떤 k가 되나
    df = pd.DataFrame(rows)
    picks = {"rule_stability_0.8_max_k": int(df[df.stability >= pm.STAB_MIN].k.max()),
             "silhouette_max": int(df.loc[df.silhouette.idxmax(), "k"]),
             "ch_max": int(df.loc[df.ch.idxmax(), "k"]),
             "db_min": int(df.loc[df.db.idxmin(), "k"]),
             "max_k_all_names_distinct": int(df[df.distinct_names == df.k].k.max())}
    print("picks", picks)

    # ---- 2) 평일만 민감도
    Xw, kw = weekday_matrix(W)
    print("weekday station-years", len(Xw))
    rows_w, fits_w = k_metrics(Xw, [k[0] for k in kw], np.random.default_rng(SEED))
    lab_w = fits_w[K_site].labels_
    site_gw = np.array([M["years"][str(y)]["st"].get(sid, {}).get("g", -1) for sid, y in kw])
    ok = site_gw >= 0
    agree_w, pair_w = match_agreement(lab_w[ok], site_gw[ok])
    dfw = pd.DataFrame(rows_w)
    weekday = {"station_years": len(Xw), "years": [int(y) for y in W["meta"]["years"]],
               "rule_pick": int(dfw[dfw.stability >= pm.STAB_MIN].k.max()) if (dfw.stability >= pm.STAB_MIN).any() else None,
               "same_group_share": round(agree_w, 4), "ari": round(adjusted_rand_score(lab_w[ok], site_gw[ok]), 3),
               "pairs": pair_w, "metrics": rows_w}
    print("weekday", {k: v for k, v in weekday.items() if k != "metrics"})

    out = {"meta": {"source": "monthly_hourly.csv(OA-12252 역×연도 하루 평균) / week.json(1~8호선 평일 하루 평균)",
                    "k_site": K_site, "n_boot": N_BOOT, "seed": SEED, "stab_min": pm.STAB_MIN,
                    "notes": {"silhouette": "전체 표본으로 계산(사이트 표는 1,500개 부분 표본이라 조금 다름)",
                              "distinct_names": "중심 곡선에 붙는 서로 다른 관찰형 이름 수 — k보다 작으면 모양으로 구분되지 않는 그룹이 있음"}},
           "metrics": rows, "picks": picks, "reproduce": reproduce, "weekday": weekday}
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    (OUT / "k_select.json").write_text(text, encoding="utf-8")
    (OUT / "k_select.js").write_text("// 생성: analysis/pipeline_k.py — 직접 고치지 말 것\nwindow.KSEL = " + text + ";\n",
                                     encoding="utf-8")


if __name__ == "__main__":
    main()
