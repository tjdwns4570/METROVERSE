"""METROVERSE 지역 맥락 — 역이 놓인 행정동의 일자리·인구, 가까운 대학 캠퍼스를 붙인다 (분석 질문 03).

원칙
  - 군집은 승하차 '모양'만으로 만들었다(역명·좌표·지역 정보는 넣지 않음). 지역 자료는 군집이 끝난 뒤에 붙여
    '관찰한 패턴'과 '지역 설명'을 나눠 보여 준다. 그룹을 지역 유형으로 확정하지 않는다.

자료
  - data/reference/context/business_density_dong_2024.csv (Git에 포함, 34KB)
    서울시 「사업체 및 종사자 밀도(동별)」 2024년 — 서울 열린데이터광장 DT201004C010014,
    서울특별시 사업체조사, 이용허락범위 제한 없음. 통계표 화면(stat.eseoul.go.kr)의 값을 그대로 옮김
  - data/reference/context/osm_universities_seoul.json (Git에 포함, 55KB)
    서울 amenity=university — © OpenStreetMap contributors (ODbL), Overpass API로 2026-12-09 받음
  - data/raw/context/adm_dong_20241231.geojson (Git 제외, 35MB — 없으면 아래 주소에서 자동으로 받는다)
    행정동 경계 2024-12-31 — github.com/vuski/admdongkor (통계청·행정안전부 경계 가공본)

하는 일
  1) 역 좌표가 들어 있는 행정동을 찾아 그 동의 2024년 사업체·인구 값을 붙인다
     - 종사자밀도비 = 종사자밀도 ÷ 인구밀도 × 100 (100보다 크면 사는 사람보다 일하는 사람이 많은 동)
  2) 역에서 가장 가까운 대학 캠퍼스까지 거리, 1km 안 캠퍼스 수
  3) 2024년 패턴 그룹마다 사분위(25·50·75%)와 그룹 중심에 가장 가까운 대표 역

한계: 역이 '들어 있는' 동 하나만 본다(역 이용권은 동 경계를 넘는다). 2024년 한 해 값이다.
      상업시설(상가·점포) 자료는 이번 범위에서 뺐다. 상가 자료는 대부분 API 키가 필요해 누구나 같은 값으로
      다시 만들기 어렵고, 마감 안에 출처·기준 시점을 검증하기 어렵다. 대신 사업체·종사자 밀도(일자리)로
      '일하는 사람이 많은 동네'만 보여 주며, 상권·소비 활동은 설명하지 못한다고 한계에 적는다.
실행: python analysis/pipeline_context.py   (metroverse 폴더에서, pipeline_map.py 다음)
결과: site/data/map/context.json, context.js (window.CTX)
"""
from __future__ import annotations

import json
import re
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd
from matplotlib.path import Path as MPath

ROOT = Path(__file__).resolve().parents[1]
REF = ROOT / "data" / "reference" / "context"
RAW = ROOT / "data" / "raw" / "context"
OUT = ROOT / "site" / "data" / "map"
BOUNDARY = RAW / "adm_dong_20241231.geojson"
BOUNDARY_URL = "https://raw.githubusercontent.com/vuski/admdongkor/master/ver20241231/HangJeongDong_ver20241231.geojson"
YEAR = 2024
UNIV_NEAR_M = 1000
N_REP = 3                   # 그룹마다 대표 역 수
UNIV_NAME = re.compile(r"(?:대학교|캠퍼스|교정)$")
UNIV_DROP = re.compile(r"사이버|사회교육원|평생교육|원격|교회|선수촌|미디어콘텐츠센터|산학협력단")


def norm_dong(name: str) -> str:
    """동 이름 표기 맞추기: '종로1.2.3.4가동' = '종로1·2·3·4가동', '상일제1동' = '상일1동'."""
    return re.sub(r"제(\d)", r"\1", re.sub(r"[.·ㆍ]", "", str(name)))


def haversine_m(lat1, lon1, lat2, lon2):
    """두 좌표 사이 거리(m). 배열끼리 브로드캐스트된다."""
    p1, p2 = np.radians(lat1), np.radians(lat2)
    a = np.sin((p2 - p1) / 2) ** 2 + np.cos(p1) * np.cos(p2) * np.sin(np.radians(lon2 - lon1) / 2) ** 2
    return 6_371_000 * 2 * np.arcsin(np.sqrt(a))


# ------------------------------------------------------------------ 읽기
def load_dongs() -> list[tuple[str, str, MPath]]:
    """서울 행정동 경계. 파일이 없으면 공개 저장소에서 받는다(팀원도 그대로 실행하면 됨)."""
    if not BOUNDARY.exists():
        RAW.mkdir(parents=True, exist_ok=True)
        print("행정동 경계 받는 중:", BOUNDARY_URL)
        urllib.request.urlretrieve(BOUNDARY_URL, BOUNDARY)
    G = json.load(open(BOUNDARY, encoding="utf-8"))
    out = []
    for f in G["features"]:
        p = f["properties"]
        if p["sidonm"] != "서울특별시":
            continue
        g = f["geometry"]
        for poly in ([g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"]):
            out.append((p["sggnm"], p["adm_nm"].split()[-1], MPath(np.array(poly[0]))))
    return out


def load_business() -> pd.DataFrame:
    B = pd.read_csv(REF / "business_density_dong_2024.csv").dropna(subset=["행정동"])
    B = B[B.행정동 != "소계"].copy()
    B["key"] = list(zip(B.자치구, B.행정동.map(norm_dong)))
    return B.set_index("key")


def load_universities() -> pd.DataFrame:
    """캠퍼스만: 면(way·relation)이고 이름이 '…대학교·캠퍼스·교정'으로 끝나며 사이버·평생교육 등이 아닌 것.
    같은 이름이 여러 조각이면 하나로 합친다(중심 좌표 평균)."""
    E = json.load(open(REF / "osm_universities_seoul.json", encoding="utf-8"))["elements"]
    rows = [(e["tags"].get("name", ""), e["center"]["lat"], e["center"]["lon"])
            for e in E if e["type"] in ("way", "relation") and "center" in e]
    U = pd.DataFrame(rows, columns=["name", "lat", "lon"])
    U = U[U.name.str.contains(UNIV_NAME) & ~U.name.str.contains(UNIV_DROP)]
    return U.groupby("name", as_index=False)[["lat", "lon"]].mean()


# ------------------------------------------------------------------ 계산
def station_context(stations: list[dict], dongs, B: pd.DataFrame, U: pd.DataFrame) -> pd.DataFrame:
    rows = []
    biz = {k: r for k, r in zip(B.index, B.to_dict("records"))}   # (구, 동) → 행 — tuple 키를 .loc에 쓰면 (행, 열)로 읽힘
    for s in stations:
        hit = next(((gu, dong) for gu, dong, P in dongs if P.contains_point((s["lon"], s["lat"]))), None)
        rec = {"id": s["id"], "gu": hit[0] if hit else None, "dong": hit[1] if hit else None,
               "jobs_den": np.nan, "pop_den": np.nan, "ratio": np.nan}
        key = (hit[0], norm_dong(hit[1])) if hit else None
        if key in biz:
            b = biz[key]
            rec.update(jobs_den=float(b["종사자밀도"]), pop_den=float(b["인구밀도"]), ratio=float(b["종사자밀도비"]))
        d = haversine_m(s["lat"], s["lon"], U.lat.to_numpy(), U.lon.to_numpy())
        rec.update(univ=U.name.iloc[int(d.argmin())], univ_m=float(d.min()), univ_n1k=int((d <= UNIV_NEAR_M).sum()))
        rows.append(rec)
    return pd.DataFrame(rows)


def group_summary(S: pd.DataFrame, M: dict) -> list[dict]:
    st = M["years"][str(YEAR)]["st"]
    S = S.assign(g=S.id.map(lambda i: st.get(i, {}).get("g", -1)),
                 fit=S.id.map(lambda i: st.get(i, {}).get("fit") or 0))
    out = []
    for gi, g in enumerate(M["groups"]):
        sub = S[S.g == gi]
        q = lambda c: [round(float(v), 1) for v in sub[c].quantile([0.25, 0.5, 0.75])]
        out.append({"g": gi, "letter": g["letter"], "name": g["name"], "n": int(len(sub)),
                    "jobs_den": q("jobs_den"), "pop_den": q("pop_den"), "ratio": q("ratio"), "univ_m": q("univ_m"),
                    "univ_near_share": round(float((sub.univ_m <= UNIV_NEAR_M).mean()), 3),
                    "reps": sub.sort_values("fit", ascending=False).head(N_REP).id.tolist()})
    return out


def r1(v):
    return None if pd.isna(v) else round(float(v), 1)


def main():
    M = json.load(open(OUT / "metro.json", encoding="utf-8"))
    dongs, B, U = load_dongs(), load_business(), load_universities()
    S = station_context(M["stations"], dongs, B, U)
    miss_dong = S[S.dong.isna()].id.tolist()
    miss_biz = S[S.dong.notna() & S.ratio.isna()].id.tolist()
    print("stations", len(S), "no dong", miss_dong, "no business", miss_biz, "campuses", len(U))
    groups = group_summary(S, M)
    for g in groups:
        print(g["letter"], g["n"], "jobs/pop ratio", g["ratio"], "jobs_den", g["jobs_den"], "pop_den", g["pop_den"],
              "univ≤1km", g["univ_near_share"], g["reps"])

    out = {
        "meta": {"year": YEAR, "univ_near_m": UNIV_NEAR_M,
                 "sources": {"business": "서울시 사업체 및 종사자 밀도(동별) 2024 — 서울 열린데이터광장 DT201004C010014 (서울특별시 사업체조사)",
                             "boundary": "행정동 경계 2024-12-31 — vuski/admdongkor (통계청·행정안전부 경계 가공)",
                             "university": "© OpenStreetMap contributors (ODbL) — amenity=university"},
                 "campuses": sorted(U.name), "missing": {"dong": miss_dong, "business": miss_biz},
                 "cols": ["gu", "dong", "jobs_den", "pop_den", "ratio", "univ", "univ_m", "univ_n1k"],
                 "limits": "역이 들어 있는 행정동 하나의 값입니다. 역 이용권은 동 경계를 넘으며, 2024년 한 해 기준입니다. 상가·점포 같은 상업시설 자료는 넣지 않아 상권·소비 활동은 설명하지 못합니다."},
        "groups": groups,
        "st": {r.id: [r.gu, r.dong, r1(r.jobs_den), r1(r.pop_den), r1(r.ratio), r.univ, round(r.univ_m), r.univ_n1k]
               for r in S.itertuples()},
    }
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    (OUT / "context.json").write_text(text, encoding="utf-8")
    (OUT / "context.js").write_text("// 생성: analysis/pipeline_context.py — 직접 고치지 말 것\nwindow.CTX = " + text + ";\n",
                                    encoding="utf-8")
    print("size", (OUT / "context.js").stat().st_size)


if __name__ == "__main__":
    main()
