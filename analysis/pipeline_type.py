"""METROVERSE 규칙 성격 분류 (대조용) — 1~8호선 서울 소재 역, 2016~2024.

역할: 분석의 기준이 아니라 '대조군'이다. 분석은 pipeline_map.py가 데이터에서 찾은 패턴 그룹이 기준이고,
이 파일은 프로젝트 초기에 사람이 미리 정한 다섯 성격 규칙을 적용해, 그 결과가 패턴 그룹과 얼마나 겹치고
어디서 어긋나는지 보는 데 쓴다(사이트 '발견한 이야기 › 규칙 vs 데이터'). 여기서 나온 성격은 지역의 실제 유형이 아니다.

팀 회의 메모(Final Assignment.pdf)의 다섯 성격을 규칙으로 옮긴다. 기준값은 EDA(지표 분포)를 보고 정한
'제안값'이며, 사이트의 '기준 조정'에서 바꿔 볼 수 있다. 사이트(assets/map-app.js)가 같은 규칙으로 다시 계산한다.

  대학가       방학(1·2·7·8월) 평일 이용 ÷ 학기(3·4·5·9·10·11월) 평일 이용 ≤ vac  그리고  주말 ÷ 평일 ≤ uwr
  상권·번화가  평일 20시 이후 승차 비중 ≥ late  그리고  주말 20시 이후 승차 비중 ≥ wlate  그리고  주말 하차 ÷ 평일 하차 ≥ swr
  회사가       출퇴근 방향 지수 ≥ +c   (출근시간 하차·퇴근시간 승차가 많음)
  주거지역     출퇴근 방향 지수 ≤ −c  그리고  주말 14시 이전 승차 비중 ≥ wam
  환승지역     호선 2개 이상  그리고  시간대별 승하차 불균형 ≤ imb
  여러 개에 해당하면 위 순서로 대표 성격 하나를 고르고, 나머지는 '함께 해당'으로 남긴다. 하나도 아니면 '혼합'.

자료: week.json(pipeline_week.py의 평일·주말 하루 평균) + 일별 원자료(방학·학기 비교) + 손으로 적은 환승 노선 목록.
실행: python analysis/pipeline_type.py   (pipeline_map.py, pipeline_week.py 다음)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "site" / "data" / "map"
sys.path.insert(0, str(Path(__file__).resolve().parent))
import pipeline_week as pw  # noqa: E402

NB = pw.NB
SEM, VAC = [3, 4, 5, 9, 10, 11], [1, 2, 7, 8]   # 6·12월은 학기와 방학이 섞여 뺀다
MIN_DAYS = 20
DEFAULTS = {"c": 0.35, "wam": 0.45, "late": 0.18, "wlate": 0.20, "swr": 0.70, "vac": 0.88, "uwr": 0.75,
            "imb": 0.20, "lateHour": 20, "amHour": 14}
TYPES = [{"key": "univ", "name": "대학가"}, {"key": "shop", "name": "상권·번화가"}, {"key": "biz", "name": "회사가"},
         {"key": "home", "name": "주거지역"}, {"key": "xfer", "name": "환승지역"}, {"key": "mix", "name": "혼합"}]
ALIAS = {"이수": "총신대입구"}   # 같은 역인데 호선마다 이름이 다름
# 이 자료(서울교통공사 1~8호선 + 9호선)에 없는 노선과의 환승. 노선도를 보고 손으로 적었다 — 확인 필요.
# (노선, 그 노선으로 환승할 수 있게 된 해. 0 = 2016년 이전)
OTHER = {
    "1호선(코레일)": (0, "도봉산 창동 석계 노량진 신길 신도림 가산디지털단지 온수"),
    "경의중앙선": (0, "디지털미디어시티 홍대입구 공덕 효창공원앞 서울역 이촌 옥수 왕십리 청량리 상봉"),
    "수인분당선": (0, "왕십리 강남구청 선정릉 선릉 도곡 수서 복정"),
    "수인분당선 ": (2019, "청량리"),
    "신분당선": (0, "강남 양재"),
    "신분당선 ": (2022, "신논현 논현 신사"),
    "공항철도": (0, "서울역 공덕 홍대입구 디지털미디어시티 김포공항"),
    "공항철도 ": (2018, "마곡나루"),
    "경춘선": (0, "상봉 신내"),
    "경춘선 ": (2017, "청량리"),
    "우이신설선": (2017, "신설동 보문 성신여대입구"),
    "신림선": (2022, "샛강 보라매 신림"),
    "김포골드라인": (2019, "김포공항"),
    "서해선": (2023, "김포공항"),
    "GTX-A": (2024, "수서"),
}


def indicators(wd, we, late_hour=20, am_hour=14):
    wd, we = np.asarray(wd, float), np.asarray(we, float)
    on, off, won, woff = wd[:NB], wd[NB:], we[:NB], we[NB:]
    am, pm = slice(2, 4), slice(13, 15)          # 07–09시, 18–20시
    c1 = (off[am].sum() - on[am].sum()) / max(off[am].sum() + on[am].sum(), 1)
    c2 = (on[pm].sum() - off[pm].sum()) / max(on[pm].sum() + off[pm].sum(), 1)
    lb, ab = late_hour - 5, am_hour - 5
    return {"c": (c1 + c2) / 2, "late": on[lb:].sum() / on.sum(), "wlate": won[lb:].sum() / won.sum(),
            "wr": we.sum() / wd.sum(), "swr": woff.sum() / off.sum(), "wam": won[:ab].sum() / won.sum(),
            "imb": np.abs(on - off).sum() / wd.sum(), "t": wd.sum()}


def classify(i, vac, nlines, T=DEFAULTS):
    hit = []
    if vac is not None and vac <= T["vac"] and i["wr"] <= T["uwr"]:
        hit.append("univ")
    if i["late"] >= T["late"] and i["wlate"] >= T["wlate"] and i["swr"] >= T["swr"]:
        hit.append("shop")
    if i["c"] >= T["c"]:
        hit.append("biz")
    if i["c"] <= -T["c"] and i["wam"] >= T["wam"]:
        hit.append("home")
    if nlines >= 2 and i["imb"] <= T["imb"]:
        hit.append("xfer")
    return hit or ["mix"]


def main():
    M = json.load(open(OUT / "metro.json"))
    W = json.load(open(OUT / "week.json"))
    st = {s["id"]: s for s in M["stations"]}

    # ---- 호선 수: 자료 안의 같은 이름 역(첫 기록 해) + 자료 밖 노선
    lines = {}
    for s in M["stations"]:
        lines.setdefault(ALIAS.get(s["name"], s["name"]), []).append([f"{s['line']}호선", int(s["first"][:4])])
    unknown = []
    for lab, (since, names) in OTHER.items():
        for n in names.split():
            if n not in lines:
                unknown.append(n); continue
            lines[n].append([lab.strip(), since])
    assert not unknown, unknown
    lines_out = {n: sorted(v, key=lambda x: x[0]) for n, v in lines.items() if len(v) >= 2}

    # ---- 방학 ÷ 학기 (평일, 공휴일·근로자의 날·오류 기간·기록 0인 날 제외)
    log, vac = {}, {}
    frames = {y: pw.load_year(y, log) for y in pw.YEARS}
    c2id = pw.station_map(frames)
    for y in pw.YEARS:
        df = frames[y]
        df["id"] = df["code"].map(c2id)
        d = df[df.id.isin(st)].groupby(["id", "date"])[list(range(NB))].sum().sum(axis=1).rename("tot").reset_index()
        d = d[(d.tot > 0) & (d.date.dt.dayofweek < 5) & ~d.date.isin(pw.HOL | pw.LABOR | set(pw.EXCLUDE))]
        m = d.date.dt.month
        a = d[m.isin(SEM)].groupby("id").tot.agg(["mean", "size"])
        b = d[m.isin(VAC)].groupby("id").tot.agg(["mean", "size"])
        j = a.join(b, lsuffix="_s", rsuffix="_v", how="inner")
        j = j[(j.size_s >= MIN_DAYS) & (j.size_v >= MIN_DAYS)]
        vac[str(y)] = {i: round(float(r.mean_v / r.mean_s), 3) for i, r in j.iterrows()}
        print(y, "vac", len(vac[str(y)]))

    # ---- 기본 기준으로 분류 (사이트 계산과 대조용 + CSV)
    rows, counts = [], {}
    for y in pw.YEARS:
        cn = {t["key"]: 0 for t in TYPES}
        for sid, r in W["years"][str(y)]["st"].items():
            if sid not in st or not (r.get("wd") and r.get("we")) or r.get("x") or r.get("few") or sum(r["wd"]) <= 0:
                continue
            i = indicators(r["wd"], r["we"])
            name = ALIAS.get(st[sid]["name"], st[sid]["name"])
            nl = sum(1 for _, since in lines.get(name, []) if since <= y)
            v = vac[str(y)].get(sid)
            hit = classify(i, v, nl)
            cn[hit[0]] += 1
            rows.append({"year": y, "id": sid, "line": st[sid]["line"], "name": st[sid]["name"], "type": hit[0],
                         "also": "|".join(hit[1:]), "weekday_total": round(i["t"]), "commute_index": round(i["c"], 3),
                         "late_on": round(i["late"], 3), "weekend_late_on": round(i["wlate"], 3),
                         "weekend_ratio": round(i["wr"], 3), "weekend_off_ratio": round(i["swr"], 3),
                         "weekend_am_on": round(i["wam"], 3), "imbalance": round(i["imb"], 3),
                         "vacation_ratio": v, "n_lines": nl})
        counts[str(y)] = cn
        print(y, cn)
    T = pd.DataFrame(rows)
    (ROOT / "data" / "processed").mkdir(parents=True, exist_ok=True)
    T.to_csv(ROOT / "data" / "processed" / "station_types.csv", index=False, encoding="utf-8-sig")
    q = T[["commute_index", "late_on", "weekend_late_on", "weekend_ratio", "weekend_off_ratio", "weekend_am_on",
           "imbalance", "vacation_ratio"]].quantile([.1, .25, .5, .75, .9]).round(3)
    print(q)

    out = {"meta": {"defaults": DEFAULTS, "types": TYPES, "sem": SEM, "vac": VAC, "min_days": MIN_DAYS,
                    "alias": ALIAS, "years": pw.YEARS, "counts": counts,
                    "quantiles": {c: q[c].tolist() for c in q.columns},
                    "note": "기준값은 지표 분포를 보고 정한 제안값. 환승 노선 목록은 손으로 적음(확인 필요)."},
           "lines": lines_out, "vac": vac}
    text = json.dumps(out, ensure_ascii=False, separators=(",", ":"))
    (OUT / "type.json").write_text(text)
    (OUT / "type.js").write_text("// 생성: analysis/pipeline_type.py — 직접 고치지 말 것\nwindow.TYPE = " + text + ";\n")
    print("size", len(text))
    y = T[T.year == 2024]
    for t in TYPES:
        g = y[y.type == t["key"]].sort_values("weekday_total", ascending=False)
        print(t["name"], len(g), " ".join(f"{n}{l}" for n, l in zip(g.name[:28], g.line[:28])))


if __name__ == "__main__":
    main()
