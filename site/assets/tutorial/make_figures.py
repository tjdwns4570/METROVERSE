"""튜토리얼(site/tutorial.html) 그림 만들기.

원자료 없이 저장소에 있는 사이트 자료(site/data/map/metro.json)만 읽으므로,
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

matplotlib.use("Agg")
HERE = Path(__file__).resolve().parent
SITE = HERE.parents[1]
M = json.loads((SITE / "data" / "map" / "metro.json").read_text())

# 한글 글꼴: 설치된 것 중 첫 번째 (macOS → Windows → Linux 순)
have = {f.name for f in font_manager.fontManager.ttflist}
for name in ["AppleGothic", "Apple SD Gothic Neo", "Malgun Gothic", "NanumGothic"]:
    if name in have:
        plt.rcParams["font.family"] = name
        break
plt.rcParams.update({"axes.unicode_minus": False, "axes.spines.top": False, "axes.spines.right": False,
                     "axes.grid": True, "grid.color": "#e3e7ea", "grid.linewidth": 0.6, "font.size": 10})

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


if __name__ == "__main__":
    scale_vs_shape()
    system_by_year()
    station_totals()
    print("saved:", sorted(p.name for p in HERE.glob("fig_*.png")))
