"""METROVERSE 지도용 파이프라인 — 1~9호선, 2016.01 ~ 2026.10 (월별 시간대별).

자료: 서울시 열린데이터광장 OA-12252 '지하철 호선별 역별 시간대별 승하차 인원'
      (CardSubwayTime, 교통카드 기준, 월 합계). 1~9호선을 10년 범위로 함께 담은 공개 자료는 이것뿐이다.
      → 값은 '그 달 모든 요일의 하루 평균'이다. 평일·주말을 나누지 못한다.

하는 일
 1) 130개월 원자료 읽기, 중복 제거, 역 이름 변경 통일, 9호선 2·3단계 합치기
 2) 서울 소재 역만 남기기 (통계청 구 경계 안 + 경계에 붙은 역 지정)
 3) 역·연도별 시간대 하루 평균 (24시간 × 승차/하차)
 4) 시간대 비중으로 군집 — 모든 연도를 함께 학습한 '고정 중심'에 각 연도를 배정 (연도 간 비교 가능)
 5) 노선 연결선(역 순서) 만들기 — 1~8호선은 서울교통공사 역번호, 9호선은 노선 순서
 6) site/data/map/metro.json 으로 내보내기

실행: python analysis/pipeline_map.py   (metroverse 폴더에서)
"""
from __future__ import annotations

import calendar
import csv
import glob
import json
import warnings
from pathlib import Path

import numpy as np
import pandas as pd
from matplotlib.path import Path as MPath
from sklearn.cluster import KMeans
from sklearn.metrics import adjusted_rand_score, silhouette_score

warnings.filterwarnings("ignore", category=RuntimeWarning)
ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "site" / "data" / "map"

HOURS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 0, 1, 2, 3]
HOUR_LABELS = [f"{h:02d}–{(h + 1) % 24:02d}시" for h in HOURS]
NH = len(HOURS)
LINES = {f"{i}호선": f"{i}호선" for i in range(1, 10)} | {"9호선2~3단계": "9호선", "9호선2단계": "9호선"}
RENAME = {"신천": "잠실새내", "뚝섬유원지": "자양", "당고개": "불암산"}  # 옛 이름 → 지금 이름
FORCE_OUTSIDE = {("7호선", "광명사거리")}  # 단순화된 구 경계 바로 바깥(광명시)
LINE9 = ["개화", "김포공항", "공항시장", "신방화", "마곡나루", "양천향교", "가양", "증미", "등촌", "염창", "신목동",
         "선유도", "당산", "국회의사당", "여의도", "샛강", "노량진", "노들", "흑석", "동작", "구반포", "신반포",
         "고속터미널", "사평", "신논현", "언주", "선정릉", "삼성중앙", "봉은사", "종합운동장", "삼전", "석촌고분",
         "석촌", "송파나루", "한성백제", "올림픽공원", "둔촌오륜", "중앙보훈병원"]
K_RANGE = range(2, 9)
N_BOOT = 100
STAB_MIN = 0.8
MIN_MONTHS = 6  # 군집 학습에 쓰는 역·연도: 6개월 이상 관측
ONE_SIDE = 0.05  # 승차 또는 하차가 하루 합의 5% 미만이면 '기록 불완전' (환승역을 한쪽 호선으로만 집계)
MIDDAY_HIGH = 0.37  # 10–17시 비중이 이 이상이면 '낮 활동'
SEED = 0


def norm(name: str) -> str:
    n = name.split("(")[0].strip()
    return RENAME.get(n, n)


# ------------------------------------------------------------------ 1. 읽기
def load():
    rows = []
    for f in sorted(glob.glob(str(RAW / "seoul_hourly_monthly" / "*.json"))):
        rows += json.load(open(f))["row"]
    df = pd.DataFrame(rows)
    log = {"raw_rows": len(df), "months": int(df["USE_MM"].nunique())}
    df = df[df["SBWY_ROUT_LN_NM"].isin(LINES)].copy()
    on = [f"HR_{h}_GET_ON_NOPE" for h in HOURS]
    off = [f"HR_{h}_GET_OFF_NOPE" for h in HOURS]
    df[on + off] = df[on + off].astype(float)
    key = ["USE_MM", "SBWY_ROUT_LN_NM", "STTN"]
    dup = df.duplicated(key, keep=False)
    log["duplicate_rows"] = int(df.duplicated(key).sum())
    log["duplicate_months"] = sorted(df.loc[dup, "USE_MM"].unique().tolist())
    log["duplicates_identical"] = bool(df[dup].groupby(key)[on + off].nunique().max().max() <= 1) if dup.any() else True
    df = df.drop_duplicates(key)
    df["line"] = df["SBWY_ROUT_LN_NM"].map(LINES)
    df["name"] = df["STTN"].map(norm)
    df["ym"] = df["USE_MM"]
    df["year"] = df["ym"].str[:4].astype(int)
    df["days"] = df["ym"].map(lambda s: calendar.monthrange(int(s[:4]), int(s[4:]))[1])
    V = df[on + off].to_numpy()
    df = df[["ym", "year", "days", "line", "name"]].reset_index(drop=True)
    renamed = sorted({(r, RENAME[r]) for r in RENAME})
    log["renamed"] = [f"{a} → {b}" for a, b in renamed]
    return df, V, log


# ------------------------------------------------------------------ 2. 좌표·서울 여부
def coords_and_seoul(stations: pd.DataFrame):
    co = {r["station"]: (float(r["lat"]), float(r["lon"]))
          for r in csv.DictReader(open(RAW / "stations_osm.csv", encoding="utf-8-sig"))}
    co.setdefault("불암산", co.get("당고개"))
    gu = json.load(open(RAW / "seoul_gu_kostat2013.json"))
    paths = []
    for f in gu["features"]:
        g = f["geometry"]
        for p in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
            paths.append(MPath(np.array(p[0])))
    res = []
    for line, name in stations[["line", "name"]].itertuples(index=False):
        lat, lon = co[name]
        inside = any(p.contains_point((lon, lat)) for p in paths) and (line, name) not in FORCE_OUTSIDE
        res.append((lat, lon, inside))
    return res


# ------------------------------------------------------------------ 5. 노선 순서 (연결선)
def line_order():
    """1~8호선: 서울교통공사 역번호 순서 + 지선 규칙. 9호선: LINE9."""
    codes = {}
    for y in (2023, 2024):
        p = RAW / f"seoulmetro_daily_hourly_{y}.csv"
        if not p.exists():
            continue
        sm = pd.read_csv(p, encoding="cp949", usecols=["호선", "역번호", "역명"]).drop_duplicates()
        for l, c, n in sm.itertuples(index=False):
            codes[(l, norm(n))] = int(c)
    edges = []
    for ln in range(1, 9):
        line = f"{ln}호선"
        seq = sorted([(c, n) for (l, n), c in codes.items() if l == line])
        by = {c: n for c, n in seq}
        cs = [c for c, _ in seq]
        skip = set()
        special = []
        if ln == 1:   # 동대문(155) → 동묘앞(159) → 신설동(156)
            skip |= {(155, 156), (158, 159)}; special += [(155, 159), (159, 156)]
        if ln == 2:   # 순환 + 성수지선(용답·신답·용두·신설동) + 신정지선(도림천·양천구청·신정네거리)
            skip |= {(243, 244), (246, 247), (249, 250)}
            special += [(243, 201), (211, 244), (245, 250), (250, 246), (234, 247)]
            skip |= {(245, 246)}
        if ln == 5:   # 강동(2549)에서 상일동·마천 두 갈래, 상일동 → 강일 → 하남
            skip |= {(2554, 2555), (2561, 2562)}; special += [(2549, 2555), (2554, 2562)]
            skip |= {(2549, 2550)}; special += [(2549, 2550)]
        if ln == 6:   # 응암 순환(응암→역촌→불광→독바위→연신내→구산→응암) 후 새절 방면
            skip |= {(2616, 2617)}; special += [(2616, 2611), (2611, 2617)]
        if ln == 8:   # 복정(2821) → 남위례(2828) → 산성(2822)
            skip |= {(2821, 2822), (2827, 2828)}; special += [(2821, 2828), (2828, 2822)]
        pairs = [(a, b) for a, b in zip(cs, cs[1:]) if (a, b) not in skip] + special
        for a, b in pairs:
            if a in by and b in by:
                edges.append((line, by[a], by[b]))
    edges += [("9호선", a, b) for a, b in zip(LINE9, LINE9[1:])]
    edges.append(("2호선", "신정네거리", "까치산"))  # 신정지선 끝 (까치산은 5호선 역 좌표 사용)
    return edges


# ------------------------------------------------------------------ 4. 군집
def describe(c):
    on, off = c[:NH], c[NH:]
    m, e = slice(2, 5), slice(13, 16)   # 06–09시, 17–20시
    return {"morning_on": float(on[m].sum()), "morning_off": float(off[m].sum()),
            "evening_on": float(on[e].sum()), "evening_off": float(off[e].sum()),
            "midday": float(on[6:13].sum() + off[6:13].sum()), "late_on": float(on[18:].sum())}


def label(c):
    """중심 곡선에서 '관찰 가능한' 이름을 만든다 (지역 유형 이름은 쓰지 않음)."""
    f = describe(c)
    mon, moff, mid = f["morning_on"], f["morning_off"], f["midday"]
    a, b = ("하차", "승차") if moff > mon else ("승차", "하차")
    r = max(mon, moff) / max(min(mon, moff), 1e-9)
    if r >= 3:
        return f"아침 {a}·낮 활동형" if mid >= MIDDAY_HIGH else f"아침 {a}·저녁 {b} 집중형"
    if r >= 1.25:
        return f"아침 {a} 우세·낮 분산형"
    return "낮 활동·균형형" if mid >= MIDDAY_HIGH else "아침·저녁 균형형"


def unique_labels(C):
    names = [label(c) for c in C]
    seen = {}
    for i, n in enumerate(names):
        seen[n] = seen.get(n, 0) + 1
        if names.count(n) > 1:
            names[i] = f"{n} {seen[n]}"
    return names


def cluster(X, sids, rng):
    """X: 역·연도 비중 벡터. 부트스트랩은 '역' 단위로 뽑는다(같은 역의 여러 해가 함께 움직이게)."""
    uniq = np.array(sorted(set(sids)))
    idx_by = {s: np.where(np.array(sids) == s)[0] for s in uniq}
    rows, fits = [], {}
    for k in K_RANGE:
        km = KMeans(k, n_init=30, random_state=SEED).fit(X)
        fits[k] = km
        aris = []
        for b in range(N_BOOT):
            pick = rng.choice(uniq, size=len(uniq), replace=True)
            ii = np.concatenate([idx_by[s] for s in pick])
            kb = KMeans(k, n_init=5, random_state=b).fit(X[ii])
            aris.append(adjusted_rand_score(km.labels_, kb.predict(X)))
        sub = rng.choice(len(X), size=min(1500, len(X)), replace=False)
        rows.append({"k": k, "silhouette": round(float(silhouette_score(X[sub], km.labels_[sub])), 3),
                     "stability": round(float(np.mean(aris)), 3), "stability_sd": round(float(np.std(aris)), 3),
                     "min_size": int(np.bincount(km.labels_).min())})
        print(rows[-1])
    metrics = pd.DataFrame(rows)
    K = int(metrics[metrics.stability >= STAB_MIN].k.max())
    C = fits[K].cluster_centers_
    order = np.argsort([-describe(c)["morning_off"] for c in C])
    return K, C[order], metrics


def main():
    rng = np.random.default_rng(SEED)
    df, V, log = load()
    st = df[["line", "name"]].drop_duplicates().sort_values(["line", "name"]).reset_index(drop=True)
    geo = coords_and_seoul(st)
    st["lat"], st["lon"], st["seoul"] = zip(*geo)
    outside = st[~st.seoul]
    log["outside_seoul"] = [f"{n}({l})" for l, n in zip(outside.line, outside.name)]
    st["id"] = [f"{l[0]}-{n}" for l, n in zip(st.line, st.name)]
    sid = dict(zip(zip(st.line, st.name), st.id))
    df["id"] = [sid[k] for k in zip(df.line, df.name)]
    months = sorted(df.ym.unique())
    years = sorted(df.year.unique())

    # ---- 역·연도 집계: 관측한 달의 합 ÷ 그 달들의 날 수 = 하루 평균
    agg = {}
    for (i, y), g in df.groupby(["id", "year"]):
        tot = V[g.index].sum(axis=0)
        days = int(g["days"].sum())
        agg[(i, y)] = {"v": tot / days, "months": int(len(g)), "first": g.ym.min(), "last": g.ym.max()}
    seoul_ids = set(st.id[st.seoul])
    for k, a in agg.items():
        v = a["v"]; t = v.sum() or 1
        a["partial"] = bool(v[:NH].sum() / t < ONE_SIDE or v[NH:].sum() / t < ONE_SIDE)
    log["one_sided"] = sorted({f"{k[0]}" for k, a in agg.items() if a["partial"] and k[0] in seoul_ids})

    # ---- 군집 (서울 역, 6개월 이상 관측한 역·연도)
    keys = [k for k in agg if k[0] in seoul_ids and agg[k]["months"] >= MIN_MONTHS and not agg[k]["partial"]]
    X = np.array([agg[k]["v"] / agg[k]["v"].sum() for k in keys])
    K, C, metrics = cluster(X, [k[0] for k in keys], rng)
    print("K =", K)

    def assign(v):
        s = v / v.sum()
        d = np.linalg.norm(C - s, axis=1)
        o = np.argsort(d)
        return int(o[0]), float(1 - 0.5 * np.abs(s - C[o[0]]).sum()), float(d[o[0]] / d[o[1]])

    # ---- 연도별 내보내기
    year_out = {}
    for y in years:
        ym = [m for m in months if int(m[:4]) == y]
        days_total = sum(calendar.monthrange(y, int(m[4:]))[1] for m in ym)
        sys = np.zeros(2 * NH)
        stations = {}
        for i in sorted(seoul_ids):
            a = agg.get((i, y))
            if not a:
                continue
            v = a["v"]
            if a["partial"]:  # 한쪽 기록만 있는 역은 그룹을 매기지 않는다
                stations[i] = {"g": -1, "fit": None, "m": a["months"], "b": None, "x": 1,
                               "h": [int(round(x)) for x in v], "t": int(round(v.sum()))}
            else:
                g, fit, margin = assign(v)
                stations[i] = {"g": g, "fit": round(fit, 3), "m": a["months"], "b": round(margin, 3),
                               "h": [int(round(x)) for x in v], "t": int(round(v.sum()))}
            sys += v * a["months"] / len(ym)  # 일부 달만 운영한 역은 그만큼만 더한다
        year_out[str(y)] = {
            "months": [m[4:] for m in ym], "days": days_total, "n": len(stations),
            "total": int(round(sys.sum())), "sys": [int(round(x)) for x in sys],
            "groups": [sum(1 for s in stations.values() if s["g"] == g and s["m"] >= MIN_MONTHS) for g in range(K)],
            "st": stations,
        }
        print(y, len(stations), year_out[str(y)]["total"], year_out[str(y)]["groups"])

    # ---- 연결선: 두 끝 역이 처음 함께 나타난 달부터 그린다
    first = df.groupby("id").ym.min().to_dict()
    pos = dict(zip(st.id, zip(st.lat, st.lon)))
    insd = dict(zip(st.id, st.seoul))
    co_extra = {"2-까치산": pos.get("5-까치산")}
    edges = []
    order = line_order()
    for line, a, b in order:
        ia, ib = f"{line[0]}-{a}", f"{line[0]}-{b}"
        pa, pb = pos.get(ia) or co_extra.get(ia), pos.get(ib) or co_extra.get(ib)
        if not pa or not pb:
            continue
        since = max(first.get(ia, first.get(f"5-{a}", "999999")), first.get(ib, first.get(f"5-{b}", "999999")))
        # 서울 역과 닿는 선만 (서울 밖끼리 이어진 선은 서울 역 사이를 잇는 경우만)
        if not (insd.get(ia, True) or insd.get(ib, True)):
            nb = lambda x: any(x in (e[1], e[2]) and insd.get(f"{line[0]}-{e[2] if x == e[1] else e[1]}", False)
                               for e in order if e[0] == line)
            if not (nb(a) and nb(b)):
                continue
        edges.append({"l": int(line[0]), "ia": ia, "ib": ib, "a": [round(pa[0], 5), round(pa[1], 5)],
                      "b": [round(pb[0], 5), round(pb[1], 5)], "since": since})

    stations_meta = [{"id": i, "line": int(l[0]), "name": n, "lat": round(la, 5), "lon": round(lo, 5),
                      "first": first[i], "last": df[df.id == i].ym.max()}
                     for i, l, n, la, lo, s in zip(st.id, st.line, st.name, st.lat, st.lon, st.seoul) if s]
    names = unique_labels(C)
    groups = [{"id": g, "letter": "ABCDEFGH"[g], "name": names[g], "on": [round(float(x), 5) for x in C[g][:NH]],
               "off": [round(float(x), 5) for x in C[g][NH:]], "f": {k: round(v, 4) for k, v in describe(C[g]).items()}}
              for g in range(K)]
    out = {
        "meta": {"source": "서울시 열린데이터광장 OA-12252 지하철 호선별 역별 시간대별 승하차 인원 (교통카드, 월 합계)",
                 "period": [months[0], months[-1]], "years": years, "hours": HOURS, "hour_labels": HOUR_LABELS,
                 "n_stations": len(stations_meta), "log": log, "k": K, "metrics": metrics.to_dict("records"),
                 "min_months": MIN_MONTHS},
        "groups": groups, "stations": stations_meta, "edges": edges, "years": year_out,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"),
                      default=lambda o: o.item() if hasattr(o, "item") else str(o))
    (OUT / "metro.json").write_text(text)
    # 파일을 직접 열어도(file://) 읽히도록 스크립트 형태로도 저장 (브라우저는 file://에서 fetch를 막는다)
    (OUT / "metro.js").write_text("// 생성: analysis/pipeline_map.py — 직접 고치지 말 것\nwindow.METRO = " + text + ";\n")
    print(json.dumps(log, ensure_ascii=False))
    print("edges", len(edges), "stations", len(stations_meta), "size", (OUT / "metro.json").stat().st_size)
    for g in groups:
        print(g["letter"], g["name"], g["f"])


if __name__ == "__main__":
    main()
