"""METROVERSE 평일·주말 비교 파이프라인 — 1~8호선 서울 소재 역, 2016~2024 (일별 시간대별).

자료: 서울교통공사 '역별 일별 시간대별 승하차인원' (공공데이터포털 15048032, 이용허락범위 제한 없음)
      연도별 파일 2016~2024. 9호선은 서울교통공사 관할이 아니라 이 자료에 없다.
      → 지도의 월별 자료(OA-12252)는 요일을 나누지 못하므로, 평일·주말 비교는 이 일별 자료로만 한다.

하는 일
 1) 연도마다 다른 열 이름·시간 구간을 19칸(06시 이전, 06–07 … 22–23, 23시 이후)으로 맞춘다
    (2020·2021년 파일이 23시 이후를 한 칸으로 주므로 모든 해를 그 기준에 맞춤)
 2) 소계 칸이 끼어 뒤 시간대가 밀린 달을 찾아 되돌린다 (2024년 4월에서 처음 발견)
 3) 역번호로 지도 역(호선-역명)에 연결, 서울 밖 역 제외
 4) 날짜 구분: 평일 = 월~금 중 공휴일이 아닌 날, 주말 = 토·일 중 공휴일이 아닌 날, 공휴일은 따로 센다
 5) 역·연도·조건별 하루 평균(인원/일)과 관측일 수, 요일별 하루 평균
 6) 지도와 같은 '고정 중심'(OA-12252로 학습)에 평일·주말 모양을 각각 대어 가까운 그룹을 찾는다
 7) 점검: 월별 합계를 OA-12252와 비교, 지도 그룹과 일치율, 평일/주말 같지 않은 날 찾기
 8) site/data/map/week.js 로 내보내기

실행: python analysis/pipeline_week.py   (metroverse 폴더에서, pipeline_map.py를 먼저 실행)
"""
from __future__ import annotations

import io
import json
import re
import sys
import warnings
from pathlib import Path

import numpy as np
import pandas as pd

warnings.filterwarnings("ignore", category=RuntimeWarning)
ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "site" / "data" / "map"
sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline_map as pm  # noqa: E402  (월별 자료 읽기·역 이름 규칙을 함께 쓴다)

YEARS = list(range(2016, 2025))
BIN_LABELS = ["06시 이전"] + [f"{h:02d}–{h + 1:02d}시" for h in range(6, 23)] + ["23시 이후"]
NB = len(BIN_LABELS)  # 19
MIN_WD, MIN_WE = 20, 8   # 이보다 관측일이 적으면 '관측 부족'
OPEN_RATIO, OPEN_RUN = 0.2, 3  # 맨 앞에서 3일 이상 연속으로 중앙값의 20% 미만 → 개통 전 기록
ONE_SIDE = pm.ONE_SIDE
DOW = ["월", "화", "수", "목", "금", "토", "일", "공휴일 등"]

# 관공서의 공휴일에 관한 규정 + 대체공휴일 + 선거일 + 임시공휴일 (토·일과 겹치는 날 포함)
# python-holidays(KR) 목록과 2016~2024년 전부 일치함을 확인했다.
HOLIDAYS = {
    2016: "01-01 02-07 02-08 02-09 02-10 03-01 04-13 05-05 05-06 05-14 06-06 08-15 09-14 09-15 09-16 10-03 10-09 12-25",
    2017: "01-01 01-27 01-28 01-29 01-30 03-01 05-03 05-05 05-09 06-06 08-15 10-02 10-03 10-04 10-05 10-06 10-09 12-25",
    2018: "01-01 02-15 02-16 02-17 03-01 05-05 05-07 05-22 06-06 06-13 08-15 09-23 09-24 09-25 09-26 10-03 10-09 12-25",
    2019: "01-01 02-04 02-05 02-06 03-01 05-05 05-06 05-12 06-06 08-15 09-12 09-13 09-14 10-03 10-09 12-25",
    2020: "01-01 01-24 01-25 01-26 01-27 03-01 04-15 04-30 05-05 06-06 08-15 08-17 09-30 10-01 10-02 10-03 10-09 12-25",
    2021: "01-01 02-11 02-12 02-13 03-01 05-05 05-19 06-06 08-15 08-16 09-20 09-21 09-22 10-03 10-04 10-09 10-11 12-25",
    2022: "01-01 01-31 02-01 02-02 03-01 03-09 05-05 05-08 06-01 06-06 08-15 09-09 09-10 09-11 09-12 10-03 10-09 10-10 12-25",
    2023: "01-01 01-21 01-22 01-23 01-24 03-01 05-05 05-27 05-29 06-06 08-15 09-28 09-29 09-30 10-02 10-03 10-09 12-25",
    2024: "01-01 02-09 02-10 02-11 02-12 03-01 04-10 05-05 05-06 05-15 06-06 08-15 09-16 09-17 09-18 10-01 10-03 10-09 12-25",
}
HOL = {pd.Timestamp(f"{y}-{d}") for y, s in HOLIDAYS.items() for d in s.split()}
# 근로자의 날(5월 1일)은 관공서 공휴일이 아니지만, 아래 '날짜 점검'에서 평일인 해마다 주말과 비슷하게 나타났다
# → 평일 기준을 흐리지 않도록 평일에서 빼고 공휴일과 함께 '공휴일 등'으로 센다.
LABOR = {pd.Timestamp(f"{y}-05-01") for y in YEARS}
# 원자료 오류로 보여 모든 역에서 빼는 날: 2020-09-24~30은 17–18시 비중이 앞뒤 날보다 약 20% 낮고
# (모든 역에 걸쳐, 평일·주말 모두) 같은 기간 신당·대흥역 17–18시에 음수가 있다. 10월 1일부터 되돌아온다.
EXCLUDE = {d: "17–18시 값이 앞뒤 날보다 약 20% 낮음(일부 역 음수) — 원자료 오류로 보고 제외"
           for d in pd.date_range("2020-09-24", "2020-09-30")}


def norm(name: str) -> str:
    n = re.sub(r"\(\d+\)$", "", str(name)).strip()      # 2016: '서울역(150)'
    n = re.sub(r"^(동대문역사문화공원)\d$", r"\1", n)    # 2016: '동대문역사문화공원5'
    return pm.norm(n)


def line_of(code: int) -> int:
    """서울교통공사 역번호 → 호선 (1xx~4xx: 1~4호선, 25xx~28xx: 5~8호선). 2016·2017 파일엔 호선 열이 없다."""
    return code // 100 if code < 1000 else code // 100 - 20


def bin_of(col: str):
    """원자료 시간 열 이름 → 19칸 위치. 합계 열은 None."""
    s = col.replace(" ", "")
    if "합" in s or "계" in s:
        return None
    if "이전" in s:
        return 0
    if "이후" in s or s.startswith("24"):
        return NB - 1
    m = re.match(r"(\d+)(?:시)?[~\-]", s)
    if not m:
        return None
    h = int(m.group(1))
    if h == 0 or h >= 23:
        return NB - 1
    return 0 if h <= 5 else h - 5


# ------------------------------------------------------------------ 1. 읽기·맞추기
def daily_file(y: int) -> Path:
    """y년 일별 원자료 경로. 자료 묶음의 이름(seoulmetro_daily_hourly_YYYY.csv)이 없으면
    공공데이터포털에서 받은 그대로의 이름('서울교통공사_…_YYYY1231.csv')을 찾는다."""
    p = RAW / f"seoulmetro_daily_hourly_{y}.csv"
    if p.exists():
        return p
    hits = sorted(h for h in RAW.glob(f"*서울교통공사*{y}1231.csv") if "좌표" not in h.name and "주소" not in h.name)
    if not hits:
        raise FileNotFoundError(f"{y}년 일별 자료가 없습니다: {p.name} 또는 서울교통공사_…_{y}1231.csv")
    return hits[0]


def load_year(y: int, log: dict):
    df = pd.read_csv(daily_file(y), encoding="cp949", dtype=str)
    cols = list(df.columns)
    dcol = next(c for c in cols if c in ("날짜", "수송일자"))
    ccol = next(c for c in cols if "역번호" in c)
    gcol = next(c for c in cols if c in ("구분", "승하차구분"))
    hcols = [c for c in cols[cols.index(gcol) + 1:] if bin_of(c) is not None]
    bins = [bin_of(c) for c in hcols]
    assert bins[0] == 0 and bins[-1] == NB - 1 and set(bins) == set(range(NB)), (y, hcols)
    L = {"raw_rows": len(df), "columns": f"{hcols[0]} … {hcols[-1]} ({len(hcols)}칸)"}

    # 역번호 빈 행: 같은 날·같은 역명의 다른 행에서 채운다
    code = pd.to_numeric(df[ccol].str.strip(), errors="coerce")
    if code.isna().any():
        lut = pd.Series(code.values, index=df["역명"].values).dropna()
        lut = lut[~lut.index.duplicated()]
        miss = code.isna()
        code[miss] = df.loc[miss, "역명"].map(lut)
        L["code_filled"] = int(miss.sum())
    V = df[hcols].apply(lambda s: pd.to_numeric(s.str.replace(",", ""), errors="coerce")).to_numpy(float)
    L["missing_cells"] = int(np.isnan(V).sum())
    V = np.nan_to_num(V)
    date = pd.to_datetime(df[dcol])
    neg = (V < 0).any(axis=1)
    L["negative_cells"] = int((V < 0).sum())

    # 소계 칸 찾기: k번째 칸 = 앞 칸들의 합인 행이 그 달 행의 절반을 넘으면
    cs = np.cumsum(V, axis=1)
    month = date.dt.to_period("M").to_numpy()
    shift_rows = np.zeros(len(df), bool)
    fixes = []
    for k in range(2, len(hcols)):
        hit = pd.Series((V[:, k] == cs[:, k - 1]) & (V[:, k] > 0)).groupby(month).mean()
        for per in hit[hit > 0.5].index:
            m = month == per
            shift_rows |= m
            fixes.append({"month": str(per), "rows": int(m.sum()), "col": hcols[k],
                          "share": round(float(hit[per]), 4)})
    out = np.zeros((len(df), NB))
    ok = ~shift_rows
    for j, b in enumerate(bins):
        out[ok, b] += V[ok, j]
    if shift_rows.any():   # 소계 칸을 빼고 한 칸씩 당긴다. 마지막 칸(23–24시+24시 이후)은 '23시 이후'에 그대로 들어간다
        for f in fixes:
            m = (month == pd.Period(f["month"])) & shift_rows
            k = hcols.index(f["col"])
            W = np.delete(V[m], k, axis=1)
            for j, b in enumerate(bins[:-1]):
                out[m, b] += W[:, j]
    L["fixes"] = fixes

    res = pd.DataFrame({"date": date, "code": code.astype(int), "name": df["역명"],
                        "dir": np.where(df[gcol].str.contains("하차"), 1, 0)})
    res[list(range(NB))] = out
    L["duplicates"] = int(res.duplicated(["date", "code", "dir"]).sum())
    res = res.drop_duplicates(["date", "code", "dir"])
    if neg.any():  # 음수(정정 기록으로 보임)가 있는 역·날짜는 승하차 모두 뺀다
        bad = set(zip(res.loc[neg, "date"], res.loc[neg, "code"]))
        drop = np.array([k in bad for k in zip(res.date, res.code)])
        L["negative_station_days"] = sorted(f"{d:%Y-%m-%d} {norm(n)}" for d, n in
                                            res.loc[neg, ["date", "name"]].drop_duplicates().itertuples(index=False))
        res = res[~drop]
    log[str(y)] = L
    return res


def station_map(frames):
    """역번호 → 지도 역 id ('2-강남'). 가장 최근 해의 역명을 쓴다."""
    m = {}
    for y in YEARS:
        for c, n in frames[y][["code", "name"]].drop_duplicates("code").itertuples(index=False):
            m[int(c)] = f"{line_of(int(c))}-{norm(n)}"
    return m


# ------------------------------------------------------------------ 2. 그룹 중심을 19칸으로
def centroids19(M):
    hb = [0 if h in (4, 5) else (NB - 1 if h in (23, 0, 1, 2, 3) else h - 5) for h in pm.HOURS]
    C = []
    for g in M["groups"]:
        on, off = np.zeros(NB), np.zeros(NB)
        for i, b in enumerate(hb):
            on[b] += g["on"][i]; off[b] += g["off"][i]
        c = np.concatenate([on, off])
        C.append(c / c.sum())
    return np.array(C), hb


def assign(v, C):
    s = v / v.sum()
    d = np.linalg.norm(C - s, axis=1)
    o = np.argsort(d)
    return int(o[0]), round(float(1 - 0.5 * np.abs(s - C[o[0]]).sum()), 3), round(float(d[o[0]] / d[o[1]]), 3)



# ------------------------------------------------------------------ 9호선: 하루 합계만 (OA-12914)
def line9_daily(seoul9: set):
    """서울시 OA-12914 '지하철 호선별 역별 승하차 인원'(날짜별 하루 합계)에서 9호선만.
    시간대가 없어 평일·주말 '하루 이용량'만 비교한다(모양·가까운 그룹은 없음).
    파일 형식: 2016–2022 연 단위(cp949), 2023~ 월 단위(UTF-8). 일부 줄은 끝에 빈 칸이 하나 더 있고,
    2021년 파일 한 줄은 따옴표가 깨져 두 기록이 붙어 있다(9호선 아님) → 줄 단위로 읽어 나눈다."""
    import csv
    import glob
    rows, broken = [], 0
    for f in sorted(glob.glob(str(RAW / "seoul_daily_totals" / "*.csv"))):
        b = open(f, "rb").read()
        for enc in ("utf-8-sig", "cp949"):
            try:
                text = b.decode(enc); break
            except UnicodeDecodeError:
                continue
        for i, r in enumerate(csv.reader(io.StringIO(text))):
            if i == 0:
                continue
            recs = [r[:5]]
            if len(r) >= 12:
                broken += 1
                recs.append([r[5].split('"')[1]] + r[6:10])
            for d, line, name, on, off in recs:
                if line.strip().startswith("9호선"):
                    rows.append((d.strip(), name, float(on.replace(",", "")), float(off.replace(",", ""))))
    df = pd.DataFrame(rows, columns=["date", "name", "on", "off"])
    df["date"] = pd.to_datetime(df["date"], format="%Y%m%d")
    df["id"] = "9-" + df["name"].map(lambda n: pm.norm(str(n)))
    log = {"rows": len(df), "period": [f"{df.date.min():%Y-%m-%d}", f"{df.date.max():%Y-%m-%d}"],
           "broken_lines_split": broken, "duplicates": int(df.duplicated(["date", "id"]).sum()),
           "unmatched": sorted(set(df.id) - seoul9)}
    df = df.drop_duplicates(["date", "id"])
    df = df[df.id.isin(seoul9)]
    df["tot"] = df.on + df.off
    first = df[df.tot > 0].groupby("id").date.min().dt.year.to_dict()
    out, trimmed = {}, []
    for y in YEARS:
        g = df[df.date.dt.year == y]
        st = {}
        for sid, gg in g.groupby("id"):
            gg = gg.sort_values("date")
            z = int((gg.tot == 0).sum())
            gg = gg[gg.tot > 0]
            if gg.empty:
                continue
            if first.get(sid) == y and y > YEARS[0]:
                low = (gg.tot < OPEN_RATIO * gg.tot.median()).to_numpy()
                run = int(np.argmin(low)) if not low.all() else len(low)
                if run >= OPEN_RUN:
                    trimmed.append(f"{y} {sid} {run}일"); gg = gg.iloc[run:]
            dw = gg.date.dt.dayofweek.to_numpy()
            # 1~8호선과 같은 규칙: 근로자의 날은 평일일 때만 '공휴일 등' (토·일이면 주말)
            hol = gg.date.isin(HOL).to_numpy() | (gg.date.isin(LABOR).to_numpy() & (dw < 5))
            kind = np.where(hol, 2, np.where(dw < 5, 0, 1))
            rec = {"n": [int((kind == k).sum()) for k in (0, 1, 2)]}
            if z:
                rec["z"] = z
            for key, k, mn in (("wd", 0, MIN_WD), ("we", 1, MIN_WE)):
                sel = gg[kind == k]
                if len(sel):
                    rec[key] = [round(float(sel.on.mean())), round(float(sel.off.mean()))]
                    if len(sel) < mn:
                        rec.setdefault("few", []).append(key)
            d7 = [round(float(gg.tot[(kind != 2) & (dw == w)].mean())) if ((kind != 2) & (dw == w)).any() else None
                  for w in range(7)]
            d7.append(round(float(gg.tot[kind == 2].mean())) if (kind == 2).any() else None)
            rec["dow"] = d7
            st[sid] = rec
        out[str(y)] = st
    log["trimmed"] = trimmed
    return out, log

def main():
    M = json.load(open(OUT / "metro.json"))
    seoul = {s["id"] for s in M["stations"] if s["line"] <= 8}
    C, hb = centroids19(M)
    log, frames = {}, {}
    for y in YEARS:
        frames[y] = load_year(y, log)
        print(y, log[str(y)])
    c2id = station_map(frames)
    first_year = {}
    for y in YEARS:
        f = frames[y]
        on = f[f[list(range(NB))].sum(axis=1) > 0]
        for c in on.code.unique():
            first_year.setdefault(c2id[int(c)], y)
    raw_names = {(int(c), re.sub(r"\(\d+\)$", "", str(n)).split("(")[0].strip())
                 for y in YEARS for c, n in frames[y][["code", "name"]].drop_duplicates().itertuples(index=False)}
    log["renamed_codes"] = sorted(f"{line_of(c)}호선 {n} → {c2id[c].split('-', 1)[1]}"
                                  for c, n in raw_names if n != c2id[c].split("-", 1)[1])
    log["outside_seoul"] = sorted({i for i in c2id.values() if i not in seoul})

    # ---- 월별 점검용 (OA-12252, 교통카드 월 합계)
    mdf, MV, _ = pm.load()
    mdf["id"] = [f"{l[0]}-{n}" for l, n in zip(mdf.line, mdf.name)]
    oa = {}
    for i, (ym, sid) in enumerate(zip(mdf.ym, mdf.id)):
        if sid in seoul:
            v = np.zeros(2 * NB)
            for j, b in enumerate(hb):
                v[b] += MV[i, j]; v[NB + b] += MV[i, len(hb) + j]
            oa.setdefault(ym, {})[sid] = v

    seoul9 = {x["id"] for x in M["stations"] if x["line"] == 9}
    st9, log9 = line9_daily(seoul9)
    print("9호선", log9)
    years_out, checks, odd = {}, {}, []
    agree = []
    for y in YEARS:
        df = frames[y]
        df["id"] = df["code"].map(c2id)
        df = df[df["id"].isin(seoul)]
        wide = df.pivot_table(index=["id", "date"], columns="dir", values=list(range(NB)), aggfunc="sum")
        wide = wide.reindex(columns=pd.MultiIndex.from_product([range(NB), [0, 1]])).fillna(0)
        A = np.concatenate([wide.xs(0, level=1, axis=1).to_numpy(), wide.xs(1, level=1, axis=1).to_numpy()], axis=1)
        idx = wide.index.to_frame(index=False)
        idx["tot"] = A.sum(axis=1)
        excl = idx.date.isin(EXCLUDE).to_numpy()
        idx0, A0 = idx.copy(), A  # 월별 점검은 아무것도 빼기 전 원자료로
        # 운영 기록 정리: 하루 합 0 → '기록 0'(제외), 맨 앞 낮은 날 → 개통 전(제외)
        keep = ~excl
        zero_days, trimmed, allzero = {}, [], []
        for sid, g in idx.groupby("id"):
            g = g.sort_values("date")
            z = g.index[g.tot == 0]
            if len(z):
                zero_days[sid] = int(len(z)); keep[z] = False
            gg = g[g.tot > 0]
            if gg.empty:
                allzero.append(sid); continue
            if first_year.get(sid) != y or y == YEARS[0]:
                continue   # 개통 전 기록은 '그 해 처음 나타난 역'에서만 찾는다 (연초 연휴를 개통 전으로 오인하지 않게)
            low = (gg.tot < OPEN_RATIO * gg.tot.median()).to_numpy()
            run = int(np.argmin(low)) if not low.all() else len(low)
            if run >= OPEN_RUN:
                keep[gg.index[:run]] = False
                trimmed.append(f"{sid} {run}일 ({gg.date.iloc[run]:%m-%d}부터)")
        idx, A = idx[keep].reset_index(drop=True), A[keep]
        dow = idx.date.dt.dayofweek.to_numpy()
        hol = idx.date.isin(HOL).to_numpy()
        kind = np.where(hol, 2, np.where(dow < 5, 0, 1))  # 0 평일, 1 주말, 2 공휴일 (공식 기준 — 날짜 점검용)

        # 날짜 점검: 시스템 아침(07–09시) 하차 비중으로 평일/주말 같지 않은 날
        dsum = pd.DataFrame(A).groupby(idx.date.values).sum()
        morning = (dsum[NB + 2] + dsum[NB + 3]) / dsum.sum(axis=1)
        dk = pd.Series(kind, index=idx.date.values).groupby(level=0).first()
        mw, me = morning[dk == 0].median(), morning[dk == 1].median()
        cut = (mw + me) / 2
        for d, v in morning.items():
            if dk[d] == 0 and v < cut:
                odd.append({"date": f"{d:%Y-%m-%d}", "dow": DOW[d.dayofweek], "kind": "평일인데 주말과 비슷",
                            "morning": round(float(v), 4)})
            elif dk[d] in (1, 2) and v > cut:
                odd.append({"date": f"{d:%Y-%m-%d}", "dow": DOW[d.dayofweek],
                            "kind": ("공휴일" if dk[d] == 2 else "주말") + "인데 평일과 비슷", "morning": round(float(v), 4)})

        # 월별 합계 점검 (같은 역·같은 달, 모든 날 합) — 교통카드 기준 자료와의 비율
        ym = idx0.date.dt.strftime("%Y%m").to_numpy()
        allA = pd.DataFrame(A0).assign(ym=ym, id=idx0.id.values)
        rat = []
        for m_, g in allA.groupby("ym"):
            o = oa.get(m_, {})
            ids = [s for s in g.id.unique() if s in o]
            sm = g[g.id.isin(ids)].drop(columns=["ym", "id"]).to_numpy().sum(axis=0)
            ov = np.sum([o[s] for s in ids], axis=0)
            r = sm.sum() / ov.sum()
            bins_r = sm / np.where(ov > 0, ov, np.nan) / r
            big = ov > ov.sum() * 0.005
            rat.append({"ym": m_, "ratio": round(float(r), 4),
                        "bin_dev": round(float(np.nanmax(np.abs(bins_r[big] - 1))), 4)})
        checks[str(y)] = rat

        kind = np.where(idx.date.isin(LABOR).to_numpy() & (kind == 0), 2, kind)  # 근로자의 날 → 공휴일 등

        # ---- 역별 집계
        st = {}
        sysv = {0: np.zeros(2 * NB), 1: np.zeros(2 * NB)}
        nd = {k: int(len(set(idx.date[kind == k]))) for k in (0, 1, 2)}
        for sid, g in idx.groupby("id"):
            ii = g.index.to_numpy()
            k = kind[ii]
            a = A[ii]
            rec = {"n": [int((k == 0).sum()), int((k == 1).sum()), int((k == 2).sum())]}
            if sid in zero_days:
                rec["z"] = zero_days[sid]
            tot_all = a.sum(axis=0)
            one = tot_all[:NB].sum() < ONE_SIDE * tot_all.sum() or tot_all[NB:].sum() < ONE_SIDE * tot_all.sum()
            if one:
                rec["x"] = 1
            for key, kk, mn in (("wd", 0, MIN_WD), ("we", 1, MIN_WE)):
                sel = a[k == kk]
                if len(sel) == 0:
                    continue
                v = sel.mean(axis=0)
                rec[key] = [round(float(x)) for x in v]
                if len(sel) < mn:
                    rec.setdefault("few", []).append(key)
                if not one and len(sel) >= mn and v.sum() > 0:
                    g_, fit, mar = assign(v, C)
                    rec["g" + key] = [g_, fit, mar]
                if len(sel) >= mn:
                    sysv[kk] += v * len(sel) / max(nd[kk], 1)
            d7 = []
            for w in range(7):
                sel = a[(k != 2) & (dow[ii] == w)]
                d7.append(round(float(sel.sum(axis=1).mean())) if len(sel) else None)
            sel = a[k == 2]
            d7.append(round(float(sel.sum(axis=1).mean())) if len(sel) else None)
            rec["dow"] = d7
            # 지도 그룹(OA-12252, 모든 날)과 같은 자료 기준이 맞는지: 일별 자료의 '모든 날' 모양으로 배정해 비교
            mg = M["years"][str(y)]["st"].get(sid)
            if mg and mg["g"] >= 0 and mg["m"] >= pm.MIN_MONTHS and not one and tot_all.sum() > 0:
                agree.append((y, sid, assign(tot_all, C)[0] == mg["g"], mg["b"]))
            st[sid] = rec
        years_out[str(y)] = {"days": nd, "sys": {"wd": [round(float(x)) for x in sysv[0]],
                                                 "we": [round(float(x)) for x in sysv[1]]},
                             "n": len(st), "st": st, "st9": st9[str(y)], "trimmed": trimmed, "allzero": allzero,
                             "zero": sum(zero_days.values()),
                             "morning_cut": [round(float(mw), 4), round(float(me), 4)]}
        print(y, nd, len(st), "zero", sum(zero_days.values()), "trim", trimmed[:4],
              "ratio", min(r["ratio"] for r in rat), max(r["ratio"] for r in rat),
              "max bin dev", max(r["bin_dev"] for r in rat))

    ag = pd.DataFrame(agree, columns=["y", "id", "same", "b"])
    agree_out = {"overall": round(float(ag.same.mean()), 3),
                 "by_year": {str(k): round(float(v), 3) for k, v in ag.groupby("y").same.mean().items()},
                 "near_boundary": round(float(ag[ag.b > 0.9].same.mean()), 3),
                 "clear": round(float(ag[ag.b <= 0.9].same.mean()), 3), "n": int(len(ag))}
    print("group agreement", agree_out)
    print("odd days", len(odd)); [print(o) for o in odd]

    out = {
        "meta": {"source": "서울교통공사 역별 일별 시간대별 승하차인원 (공공데이터포털 15048032, 이용허락범위 제한 없음)",
                 "years": YEARS, "bins": BIN_LABELS, "lines": "1~8호선", "n_stations": len(seoul),
                 "holidays": {str(y): s.split() for y, s in HOLIDAYS.items()},
                 "rules": {"weekday": "월~금 중 공휴일·근로자의 날이 아닌 날", "weekend": "토·일 중 공휴일이 아닌 날",
                           "holiday": "공휴일·대체공휴일·선거일·임시공휴일, 평일인 근로자의 날(5월 1일)",
                           "min_wd": MIN_WD, "min_we": MIN_WE},
                 "groups19": [[round(float(x), 5) for x in c] for c in C],
                 "log": log, "check_oa": checks,
                 "excluded_days": sorted({f"{d:%Y-%m-%d}" for d in EXCLUDE}),
                 "excluded_reason": next(iter(EXCLUDE.values())), "group_agree": agree_out, "odd_days": odd,
                 "line9": {"source": "서울 열린데이터광장 OA-12914 지하철 호선별 역별 승하차 인원 (날짜별 하루 합계, 공공누리 제1유형)",
                           "n_stations": len(seoul9), "log": log9,
                           "note": "시간대가 없어 평일·주말 하루 이용량(승차·하차 합계)만 비교한다"}},
        "years": years_out,
    }
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"),
                      default=lambda o: o.item() if hasattr(o, "item") else str(o))
    (OUT / "week.json").write_text(text)
    (OUT / "week.js").write_text("// 생성: analysis/pipeline_week.py — 직접 고치지 말 것\nwindow.WEEK = " + text + ";\n")
    print("size", (OUT / "week.js").stat().st_size)


if __name__ == "__main__":
    main()
