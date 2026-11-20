"""METROVERSE 자료 묶음 만들기 — 웹사이트에 쓴 자료를 압축 파일 두 개로 (각 100MB 아래).

  part1_main       README, processed/, site_data/, 서울교통공사 일별 파일을 뺀 raw/
  part2_daily_raw  README, raw/seoulmetro_daily_hourly_2016~2024.csv
  두 파일을 같은 곳에 풀면 metroverse_data/ 폴더 하나로 합쳐진다.

담는 것
  raw/        받은 그대로의 원자료 (data/raw 전체)
  processed/  파이프라인이 만든 결과를 표(CSV, 엑셀에서 바로 열리게 UTF-8 BOM)로 푼 것
  site_data/  웹사이트가 실제로 읽는 파일 (metro.json, week.json) + 바탕 지도 GeoJSON
  README.md   파일별 설명·열 설명·출처·이용 조건

실행: python analysis/export_data.py   (metroverse 폴더에서, 두 파이프라인을 먼저 실행)
API 키 파일(.seoul_api_key)은 담지 않는다. 원자료에 키가 들어 있지 않은지도 확인한다.
"""
from __future__ import annotations

import csv
import io
import json
import re
import sys
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
SITE = ROOT / "site"
KEY = ROOT.parent / ".seoul_api_key"
TOP = "metroverse_data"

M = json.load(open(SITE / "data" / "map" / "metro.json"))
W = json.load(open(SITE / "data" / "map" / "week.json"))
ST = {s["id"]: s for s in M["stations"]}
G = M["groups"]
H24 = [f"{h:02d}시" for h in M["meta"]["hours"]]
B19 = ["06시이전"] + [f"{h:02d}시" for h in range(6, 23)] + ["23시이후"]
NH, NB = 24, 19
DOW = ["월", "화", "수", "목", "금", "토", "일", "공휴일등"]


def table(header, rows) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(header)
    w.writerows(rows)
    return ("﻿" + buf.getvalue()).encode("utf-8")


def gname(g):
    return f"{G[g]['letter']} {G[g]['name']}" if g is not None and g >= 0 else ""


def processed():
    out = {}
    # 역 목록
    out["stations.csv"] = table(
        ["역ID", "호선", "역명", "위도", "경도", "첫기록월", "마지막기록월", "평일주말자료"],
        [[s["id"], s["line"], s["name"], s["lat"], s["lon"], s["first"], s["last"], "시간대별" if s["line"] <= 8 else "하루 합계만"]
         for s in M["stations"]])
    # 역·연도 시간대별 하루 평균 (월 합계 ÷ 날 수, 모든 요일)
    rows = []
    for y, Y in M["years"].items():
        for i, d in Y["st"].items():
            s = ST[i]
            rows.append([y, i, s["line"], s["name"], d["m"], gname(d["g"]), d["fit"] if d["fit"] is not None else "",
                         d["b"] if d["b"] is not None else "", "예" if d.get("x") else "", d["t"]] + d["h"])
    out["station_year_hourly.csv"] = table(
        ["연도", "역ID", "호선", "역명", "관측개월", "패턴그룹", "그룹일치도", "경계비", "기록불완전", "하루승하차합"]
        + [f"승차_{h}" for h in H24] + [f"하차_{h}" for h in H24], rows)
    out["system_year_hourly.csv"] = table(
        ["연도", "자료개월", "날수", "역수", "하루승하차합"] + [f"승차_{h}" for h in H24] + [f"하차_{h}" for h in H24],
        [[y, len(Y["months"]), Y["days"], Y["n"], Y["total"]] + Y["sys"] for y, Y in M["years"].items()])
    out["group_year_counts.csv"] = table(["연도"] + [gname(g["id"]) for g in G],
                                         [[y] + Y["groups"] for y, Y in M["years"].items()])
    out["groups_centroids.csv"] = table(
        ["그룹", "이름", "시간대"] + ["승차비중", "하차비중"],
        [[g["letter"], g["name"], H24[i], g["on"][i], g["off"][i]] for g in G for i in range(NH)])
    out["cluster_k_selection.csv"] = table(["k", "실루엣", "안정성ARI", "안정성표준편차", "가장작은그룹크기", "선택"],
                                           [[r["k"], r["silhouette"], r["stability"], r["stability_sd"], r["min_size"],
                                             "선택" if r["k"] == M["meta"]["k"] else ""] for r in M["meta"]["metrics"]])
    out["edges.csv"] = table(["호선", "역ID_A", "역ID_B", "처음나타난월"],
                             [[e["l"], e["ia"], e["ib"], e["since"]] for e in M["edges"]])

    # 평일·주말 (서울교통공사 일별, 1~8호선)
    rows, dows = [], []
    for y, Y in W["years"].items():
        for i, r in Y["st"].items():
            s = ST[i]
            flag = "기록불완전(한쪽)" if r.get("x") else ""
            for key, name, n in (("wd", "평일", r["n"][0]), ("we", "주말", r["n"][1])):
                if key not in r:
                    continue
                g = r.get("g" + key)
                few = "관측부족" if key in r.get("few", []) else ""
                rows.append([y, i, s["line"], s["name"], name, n, sum(r[key]), gname(g[0]) if g else "",
                             g[1] if g else "", g[2] if g else "", "·".join(x for x in (flag, few) if x)] + r[key])
            dows.append([y, i, s["line"], s["name"]] + ["" if v is None else v for v in r["dow"]] + r["n"])
    rows9 = []
    for y, Y in W["years"].items():
        for i, d in Y.get("st9", {}).items():
            s = ST[i]
            for key, name, n in (("wd", "평일", d["n"][0]), ("we", "주말", d["n"][1])):
                if key in d:
                    rows9.append([y, i, s["line"], s["name"], name, n, d[key][0], d[key][1], sum(d[key]),
                                  "관측부족" if key in d.get("few", []) else ""])
            dows.append([y, i, s["line"], s["name"]] + ["" if v is None else v for v in d["dow"]] + d["n"])
    out["weekday_weekend_daily_line9.csv"] = table(
        ["연도", "역ID", "호선", "역명", "조건", "관측일수", "승차", "하차", "하루승하차합", "비고"], rows9)
    out["weekday_weekend_hourly.csv"] = table(
        ["연도", "역ID", "호선", "역명", "조건", "관측일수", "하루승하차합", "가까운그룹", "그룹일치도", "경계비", "비고"]
        + [f"승차_{b}" for b in B19] + [f"하차_{b}" for b in B19], rows)
    out["day_of_week.csv"] = table(["연도", "역ID", "호선", "역명"] + [f"{d}_하루승하차" for d in DOW]
                                   + ["평일일수", "주말일수", "공휴일등일수"], dows)
    sysrows = []
    for y, Y in W["years"].items():
        for key, name, k in (("wd", "평일", "0"), ("we", "주말", "1")):
            v = Y["sys"][key]
            sysrows.append([y, name, Y["days"][k], sum(v)] + v)
    out["system_weekday_weekend.csv"] = table(["연도", "조건", "날수", "하루승하차합"] + [f"승차_{b}" for b in B19]
                                              + [f"하차_{b}" for b in B19], sysrows)
    cal = [[f"{y}-{d}", "공휴일", ""] for y, ds in W["meta"]["holidays"].items() for d in ds]
    cal += [[o["date"], "근로자의 날(평일에서 뺌)", f"서울 전체 07–09시 하차 비중 {o['morning']}"]
            for o in W["meta"]["odd_days"] if o["date"].endswith("-05-01")]
    cal += [[d, "제외(원자료 오류)", W["meta"]["excluded_reason"]] for d in W["meta"]["excluded_days"]]
    out["calendar_rules.csv"] = table(["날짜", "구분", "근거"], sorted(cal))
    out["check_vs_monthly_oa12252.csv"] = table(
        ["연월", "일별합÷월자료합", "시간대별최대차이"],
        [[r["ym"], r["ratio"], r["bin_dev"]] for y in W["meta"]["check_oa"].values() for r in y])
    out["cleaning_log.json"] = json.dumps({"monthly_OA12252": M["meta"]["log"], "daily_seoulmetro": W["meta"]["log"],
                                           "daily_excluded_days": W["meta"]["excluded_days"],
                                           "daily_allzero": {y: Y["allzero"] for y, Y in W["years"].items()},
                                           "daily_trimmed": {y: Y["trimmed"] for y, Y in W["years"].items()},
                                           "daily_group_agreement": W["meta"]["group_agree"]},
                                          ensure_ascii=False, indent=1).encode("utf-8")
    return out


def base_map_geojson() -> bytes:
    src = (SITE / "assets" / "base-map.js").read_text()
    feats = []
    for name, kind in (("BASE_GU", "구"), ("BASE_WATER", "하천"), ("BASE_ISLAND", "섬")):
        m = re.search(rf"const {name}=(\[.*?\]);\s*$", src, re.M)
        arr = json.loads(m.group(1))
        for a in arr:
            ring = a["p"] if isinstance(a, dict) else a
            props = {"종류": kind} | ({"구": a["n"]} if isinstance(a, dict) else {})
            feats.append({"type": "Feature", "properties": props,
                          "geometry": {"type": "Polygon", "coordinates": [[[lo, la] for la, lo in ring]]}})
    return json.dumps({"type": "FeatureCollection", "features": feats}, ensure_ascii=False).encode("utf-8")


def main():
    key = KEY.read_text().strip() if KEY.exists() else None
    raw_files = sorted(p for p in RAW.rglob("*") if p.is_file() and not p.name.startswith("."))
    if key:
        bad = [p for p in raw_files if key.encode() in p.read_bytes()]
        assert not bad, f"원자료에 API 키가 들어 있음: {[p.name for p in bad]}"
    stamp = date.today().strftime("%Y%m%d")
    readme = (Path(__file__).resolve().parent / "export_readme.md").read_text()
    proc = processed()
    # 두 파일로 나눈다 (GitHub 한 파일 한도 100MB 아래). 둘 다 같은 metroverse_data/ 폴더로 풀린다.
    daily = [p for p in raw_files if p.name.startswith("seoulmetro_daily_hourly_")]
    rest = [p for p in raw_files if p not in daily]
    parts = {f"metroverse_data_{stamp}_part1_main.zip": rest, f"metroverse_data_{stamp}_part2_daily_raw.zip": daily}
    for name, files in parts.items():
        dst = ROOT / name
        with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
            z.writestr(f"{TOP}/README.md", readme)
            for p in files:
                z.write(p, f"{TOP}/raw/{p.relative_to(RAW)}")
            if "part1" in name:
                for n, b in proc.items():
                    z.writestr(f"{TOP}/processed/{n}", b)
                for n in ("metro.json", "week.json"):
                    z.write(SITE / "data" / "map" / n, f"{TOP}/site_data/{n}")
                z.writestr(f"{TOP}/site_data/base_map.geojson", base_map_geojson())
        with zipfile.ZipFile(dst) as z:
            names = z.namelist()
            assert z.testzip() is None
            assert sum(1 for n in names if n.startswith(f"{TOP}/raw/")) == len(files)
            assert not any(".seoul_api_key" in n for n in names)
            total = sum(i.file_size for i in z.infolist())
        size = dst.stat().st_size
        assert size < 95e6, f"{name} 가 너무 큼: {size / 1e6:.1f}MB"
        print(name, f"{size / 1e6:.1f}MB (풀면 {total / 1e6:.0f}MB)", len(names), "files")
    covered = sum(len(f) for f in parts.values())
    assert covered == len(raw_files), (covered, len(raw_files))
    for n, b in proc.items():
        print(" processed/" + n, f"{len(b) / 1e3:.0f}KB", b.count(b"\n") - 1, "rows")


if __name__ == "__main__":
    sys.exit(main())
