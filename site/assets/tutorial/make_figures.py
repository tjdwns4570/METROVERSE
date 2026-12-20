"""튜토리얼(site/tutorial.html) 그림 만들기.

원자료 없이 저장소에 있는 사이트 자료(site/data/map/의 metro·k_select·test·context.json)만 읽으므로,
git clone 직후에도 그대로 다시 만들 수 있다.

실행: python site/assets/tutorial/make_figures.py   (저장소 루트에서)
결과: site/assets/tutorial/fig_*.png
"""
from __future__ import annotations

import json
from pathlib import Path

import matplotlib
import matplotlib.pyplot as plt
import numpy as np
from matplotlib import font_manager
from matplotlib.ticker import NullFormatter

matplotlib.use("Agg")
HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
DATA = SITE / "data" / "map"
M = json.loads((DATA / "metro.json").read_text())                 # pipeline_map.py: 역·연도 하루 평균, 그룹 중심
KS = json.loads((DATA / "k_select.json").read_text())             # pipeline_k.py: k마다 여러 기준
HT = json.loads((DATA / "test.json").read_text())                 # pipeline_hypothesis.py: 가설 검정
CX = json.loads((DATA / "context.json").read_text())              # pipeline_context.py: 지역 맥락

# 한글 글꼴: 설치된 것 중 첫 번째 (macOS → Windows → Linux 순)
have = {f.name for f in font_manager.fontManager.ttflist}
for name in ["AppleGothic", "Apple SD Gothic Neo", "Malgun Gothic", "NanumGothic"]:
    if name in have:
        plt.rcParams["font.family"] = name
        break
plt.rcParams.update({"axes.unicode_minus": False, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.grid": True, "grid.color": "#e3e7ea", "grid.linewidth": 0.6, "font.size": 10,
                     "text.hinting": "no_hinting"})

NH = len(M["meta"]["hours"])                    # 24시간 (04시부터 다음 날 03시까지)
HOURS = M["meta"]["hours"]
ON, OFF = "#d1495b", "#2e86ab"                  # 승차·하차 색


def station(sid: str, year: str = "2024") -> tuple[np.ndarray, np.ndarray]:
    """역·연도의 시간대별 하루 평균 (승차 24칸, 하차 24칸)."""
    h = np.array(M["years"][year]["st"][sid]["h"], dtype=float)
    return h[:NH], h[NH:]


def name(sid: str) -> str:
    s = next(s for s in M["stations"] if s["id"] == sid)
    return f"{s['name']}({s['line']}호선)"


def scale_vs_shape():
    """그림 3-2: 인원은 비슷한데 모양이 다른 두 역, 인원은 10배 차이인데 모양이 같은 두 역."""
    pairs = [("4-쌍문", "5-여의도", "하루 이용 인원이 비슷한 두 역"),
             ("4-수유", "9-공항시장", "하루 이용 인원이 10배 차이 나는 두 역")]
    x = np.arange(NH)
    fig, axes = plt.subplots(2, 2, figsize=(10, 6), sharex=True)
    for col, (a, b, title) in enumerate(pairs):
        for sid, ls in ((a, "-"), (b, "--")):
            on, off = station(sid)
            total = on.sum() + off.sum()
            axes[0, col].plot(x, off, ls, color=OFF, label=f"{name(sid)} · 하루 {total:,.0f}명")  # 위: 인원
            axes[1, col].plot(x, off / total * 100, ls, color=OFF, label=name(sid))             # 아래: 비중
        axes[0, col].set_title(title, fontsize=11)
        axes[0, col].legend(fontsize=8, frameon=False)
        axes[1, col].legend(fontsize=8, frameon=False)
    axes[0, 0].set_ylabel("하차 인원 (명/일)")
    axes[1, 0].set_ylabel("하루 승하차 중 비중 (%)")
    for ax in axes[1]:
        ax.set_xticks(x[::3], [f"{h:02d}시" for h in HOURS[::3]])
    fig.suptitle("2024년 시간대별 하차 — 위: 인원, 아래: 하루 합을 1로 나눈 비중", fontsize=12)
    fig.tight_layout()
    fig.savefig(HERE / "fig_3_2_scale_vs_shape.png", dpi=150)


def system_by_year():
    """그림 3-3: 서울 전체 하루 이용 인원과 아침 하차 비중의 연도별 변화."""
    years = [int(y) for y in M["years"]]
    total, morning = [], []
    for y in years:
        s = np.array(M["years"][str(y)]["sys"], dtype=float)
        off = s[NH:]
        total.append(off.sum() / 1e6)                                                # 하루 하차 인원 = 이용 횟수
        morning.append(off[HOURS.index(7):HOURS.index(9)].sum() / off.sum() * 100)   # 07–09시 하차 비중
    fig, ax = plt.subplots(figsize=(10, 3.6))
    ax.bar(years, total, color="#c9d3d6", label="하루 하차 인원(백만 명, 왼쪽)")
    ax.set_ylabel("하루 하차 인원 (백만 명)")
    ax2 = ax.twinx()
    ax2.plot(years, morning, "o-", color=OFF, label="07–09시 하차 비중(%, 오른쪽)")
    ax2.set_ylabel("07–09시 하차 비중 (%)")
    ax2.grid(False)
    ax.set_xticks(years, [str(y) if y < 2026 else "2026\n(1–10월)" for y in years])
    h1, l1 = ax.get_legend_handles_labels()
    h2, l2 = ax2.get_legend_handles_labels()
    ax.legend(h1 + h2, l1 + l2, loc="upper center", bbox_to_anchor=(0.5, -0.22), ncol=2, fontsize=8, frameon=False)
    ax.set_title("서울 1~9호선(서울 소재 역) — 2020년에 인원은 줄었지만 아침 하차 비중은 올랐다", fontsize=11)
    fig.tight_layout()
    fig.savefig(HERE / "fig_3_3_system_by_year.png", dpi=150)


def station_totals():
    """그림 3-1: 역마다 하루 이용 인원이 얼마나 다른가 (로그 눈금)."""
    st = M["years"]["2024"]["st"]
    t = np.array([s["t"] for s in st.values() if s["g"] >= 0 and s["m"] >= 6], dtype=float)
    fig, ax = plt.subplots(figsize=(10, 3.2))
    ax.hist(t, bins=np.logspace(np.log10(t.min()), np.log10(t.max()), 30), color="#9fb8bf")
    ax.set_xscale("log")
    top = ax.get_ylim()[1]
    for q in (10, 50, 90):
        v = np.percentile(t, q)
        ax.axvline(v, color="#16202b", lw=0.8, ls=":")
        ax.text(v, top * 0.92, f" 하위 {q}%: {v:,.0f}명", fontsize=8)
    ax.set_xlabel("하루 승하차 인원 (명, 로그 눈금)")
    ax.set_ylabel("역 수")
    ax.set_title(f"2024년 역 {len(t)}곳의 하루 승하차 인원", fontsize=11)
    fig.tight_layout()
    fig.savefig(HERE / "fig_3_1_station_totals.png", dpi=150)


def group_centers():
    """그림 4-2: 군집 6개의 중심 곡선 (하루 합 = 1인 비중)."""
    x = np.arange(NH)
    fig, axes = plt.subplots(2, 3, figsize=(10, 5.4), sharex=True, sharey=True)
    n24 = M["years"]["2024"]["groups"]
    for g, ax in zip(M["groups"], axes.flat):
        ax.plot(x, np.array(g["on"]) * 100, color=ON, label="승차")
        ax.plot(x, np.array(g["off"]) * 100, "--", color=OFF, label="하차")
        ax.set_title(f"{g['letter']} {g['name']} ({n24[g['id']]}곳)", fontsize=9.5)
        ax.set_xticks(x[::4], [f"{h:02d}" for h in HOURS[::4]])
    axes[0, 0].legend(fontsize=8, frameon=False)
    for ax in axes[:, 0]:
        ax.set_ylabel("하루 중 비중 (%)")
    fig.suptitle("패턴 그룹 6개의 중심 곡선 — 괄호는 2024년 역 수, 가로축은 시", fontsize=12)
    fig.tight_layout()
    fig.savefig(HERE / "fig_4_2_group_centers.png", dpi=150)


def k_choice():
    """그림 4-1: k마다 실루엣(모양이 잘 나뉘는가)과 안정성(다시 뽑아도 같은가)."""
    rows = KS["metrics"]
    k = [r["k"] for r in rows]
    fig, ax = plt.subplots(figsize=(10, 3.4))
    ax.plot(k, [r["stability"] for r in rows], "o-", color="#0f766e", label="안정성 (역 단위 부트스트랩 ARI 평균)")
    ax.plot(k, [r["silhouette"] for r in rows], "s--", color="#7b8790", label="실루엣 (전체 표본)")
    ax.axhline(KS["meta"]["stab_min"], color="#0f766e", lw=0.8, ls=":")
    ax.text(8.05, KS["meta"]["stab_min"], f"기준 {KS['meta']['stab_min']}", va="bottom", fontsize=8)
    for r in rows:
        if r["distinct_names"] < r["k"]:          # 이름이 겹치는 k: 늘어난 그룹이 모양으로 구분되지 않음
            ax.annotate(f"이름 {r['distinct_names']}종", (r["k"], r["stability"]), textcoords="offset points",
                        xytext=(0, -16), ha="center", fontsize=8, color="#d1495b")
    ax.axvline(6, color="#16202b", lw=0.8, alpha=0.4)
    ax.set_xticks(k)
    ax.set_xlabel("군집 수 k")
    ax.set_ylim(0, 1.02)
    ax.legend(fontsize=8, frameon=False, loc="lower left")
    ax.set_title("k 고르기 — 안정성 0.8 이상인 가장 큰 k와, 그룹 이름이 모두 다른 가장 큰 k가 모두 6", fontsize=11)
    fig.tight_layout()
    fig.savefig(HERE / "fig_4_1_k_choice.png", dpi=150)


def group_effects():
    """그림 5-1: 학기 중 주말 − 평일의 07–10시 하차 비중 차이, 그룹별 효과와 95% 신뢰구간."""
    rows = [HT["overall"] | {"letter": "전체", "name": f"{HT['meta']['sample']['stations']}개 역"}] + HT["by_group"]
    y = np.arange(len(rows))[::-1]
    eff = np.array([r["effect"] for r in rows]) * 100
    lo = np.array([r["ci"][0] for r in rows]) * 100
    hi = np.array([r["ci"][1] for r in rows]) * 100
    fig, ax = plt.subplots(figsize=(10, 3.6))
    ax.errorbar(eff, y, xerr=[eff - lo, hi - eff], fmt="o", color=OFF, ecolor="#16202b", capsize=3)
    ax.axvline(0, color="#7b8790", lw=0.8)
    for yi, e, r in zip(y, eff, rows):
        ax.text(e + 0.8, yi + 0.22, f"{e:.1f}%p", va="bottom", ha="left", fontsize=8)
    ax.set_yticks(y, [f"{r['letter']} {r['name']}" for r in rows], fontsize=8.5)
    ax.set_ylim(-0.5, len(rows) - 0.2)
    ax.set_xlabel("주말 - 평일, 07–10시 하차 비중 (%p)")
    ax.set_title("학기 중(2022–2024) 주말에는 아침 하차 비중이 모든 그룹에서 줄지만, 아침에 많이 내리던 그룹일수록 더 크게 준다", fontsize=10)
    fig.tight_layout()
    fig.savefig(HERE / "fig_5_1_group_effects.png", dpi=150)


def context_ratio():
    """그림 6-1: 그룹별로 역이 있는 행정동의 '일자리 ÷ 주민' (종사자밀도비) 중앙값과 사분위 범위."""
    G = CX["groups"]
    y = np.arange(len(G))[::-1]
    med = np.array([g["ratio"][1] for g in G])
    q1 = np.array([g["ratio"][0] for g in G])
    q3 = np.array([g["ratio"][2] for g in G])
    fig, ax = plt.subplots(figsize=(10, 3.4))
    ax.errorbar(med, y, xerr=[med - q1, q3 - med], fmt="o", color="#0f766e", ecolor="#9fb8bf", capsize=3, lw=2)
    ax.axvline(100, color="#7b8790", lw=0.8, ls=":")
    ax.text(100, -0.45, " 일자리 = 주민", fontsize=8, color="#7b8790")
    ax.set_xscale("log")
    ticks = [20, 50, 100, 200, 500, 1000]
    ax.set_xticks(ticks, [str(t) for t in ticks])
    ax.xaxis.set_minor_formatter(NullFormatter())          # 로그 눈금의 작은 눈금 글자가 겹치지 않게
    ax.set_ylim(-0.7, len(G) - 0.5)
    ax.set_yticks(y, [f"{g['letter']} {g['name']} ({g['n']}곳)" for g in G], fontsize=8.5)
    ax.set_xlabel("종사자밀도비 = 종사자 수 ÷ 주민 수 × 100 (로그 눈금) · 점 = 중앙값, 막대 = 사분위 범위")
    ax.set_title(f"{CX['meta']['year']}년 그룹별 '역이 있는 행정동'의 일자리와 주민 — 군집에는 넣지 않은 자료", fontsize=10.5)
    fig.tight_layout()
    fig.savefig(HERE / "fig_6_1_context_ratio.png", dpi=150)


if __name__ == "__main__":
    scale_vs_shape()
    system_by_year()
    station_totals()
    group_centers()
    k_choice()
    group_effects()
    context_ratio()
    print("saved:", sorted(p.name for p in HERE.glob("fig_*.png")))
