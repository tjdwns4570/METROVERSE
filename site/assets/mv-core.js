/* METROVERSE 공용 엔진 — 데이터 읽기, 조건별 집계, 시간대 곡선·히트맵·표.
   디자인(테마)은 CSS 변수로만 바꾼다: --mv-on, --mv-off, --mv-cmp, --mv-grid, --mv-axis,
   --mv-text, --mv-muted, --mv-heat-lo, --mv-heat-hi, --mv-missing, --mv-tip-bg, --mv-tip-text */
(function () {
  const MV = {};
  const script = document.currentScript;
  MV.base = (script && script.dataset.base) || "../../data/";

  MV.LINE_COLORS = { "1호선": "#0052A4", "2호선": "#00A84D", "3호선": "#EF7C1C", "4호선": "#00A5DE",
    "5호선": "#996CAC", "6호선": "#CD7C2F", "7호선": "#747F00", "8호선": "#E6186C" };
  MV.GROUP_COLORS = ["#3346b8", "#2f8fd0", "#c48a16", "#c8502a", "#7a52c7", "#2f9e6e", "#c2417d", "#6b7280"];
  MV.DOW = ["일", "월", "화", "수", "목", "금", "토"];
  MV.TICKS = [0, 1, 4, 7, 10, 13, 16, 19];

  /* ------------------------------------------------------------ 데이터 */
  MV.load = async function () {
    const r = await fetch(MV.base + "summary.json");
    MV.S = await r.json();
    MV.byId = Object.fromEntries(MV.S.stations.map((s) => [s.id, s]));
    MV.groups = MV.S.cluster.groups;
    return MV.S;
  };
  const cache = {};
  MV.getStation = function (id) {
    if (!cache[id]) cache[id] = fetch(`${MV.base}stations/${id}.json`).then((r) => r.json()).then((j) => j.rows);
    return cache[id];
  };

  MV.COND = {
    weekday: { label: "평일", test: (i) => MV.S.daytype[i] === "weekday" },
    weekend: { label: "주말·공휴일", test: (i) => MV.S.daytype[i] !== "weekday" },
    sat: { label: "토요일", test: (i) => MV.S.daytype[i] === "sat" },
    sunhol: { label: "일요일·공휴일", test: (i) => MV.S.daytype[i] === "sunhol" },
    all: { label: "전체", test: () => true },
  };
  MV.cond = function (key, month) {
    const base = MV.COND[key] || MV.COND.all;
    if (!month) return base;
    const m = String(month).padStart(2, "0");
    return { label: `${+month}월 ${base.label}`, test: (i) => MV.S.dates[i].slice(5, 7) === m && base.test(i) };
  };

  /** rows(날짜×40) → 조건의 하루 평균 {on[20], off[20], days, total} */
  MV.aggregate = function (rows, cond) {
    const on = new Array(20).fill(0), off = new Array(20).fill(0);
    let days = 0;
    rows.forEach((r, i) => {
      if (!r || !cond.test(i)) return;
      days++;
      for (let h = 0; h < 20; h++) { on[h] += r[h]; off[h] += r[20 + h]; }
    });
    if (days) for (let h = 0; h < 20; h++) { on[h] /= days; off[h] /= days; }
    const total = on.reduce((a, b) => a + b, 0) + off.reduce((a, b) => a + b, 0);
    return { on, off, days, total };
  };
  MV.share = function (agg) {
    const t = agg.total || 1;
    return { ...agg, on: agg.on.map((v) => v / t), off: agg.off.map((v) => v / t) };
  };

  MV.fmt = (n) => Math.round(n).toLocaleString("ko-KR");
  MV.pct = (x, d = 1) => (x * 100).toFixed(d) + "%";
  MV.lineBadge = (line) =>
    `<span class="mv-line" style="--c:${MV.LINE_COLORS[line] || "#666"}">${line.replace("호선", "")}</span>`;
  MV.label = (s) => `${s.name} ${s.line}`;
  MV.groupColor = (g) => MV.GROUP_COLORS[g % MV.GROUP_COLORS.length];

  MV.filterStations = function ({ q = "", line = "", group = null } = {}) {
    const t = q.trim().replace(/\s/g, "");
    return MV.S.stations.filter((s) =>
      (!t || s.full.replace(/\s/g, "").includes(t) || s.name.includes(t)) &&
      (!line || s.line === line) && (group === null || s.group === group));
  };

  /** 페이지 전체에서 쓰는 '발견' 요약 — 하드코딩하지 않고 결과에서 계산 */
  MV.facts = function () {
    const st = MV.S.stations;
    const byName = {};
    st.forEach((s) => (byName[s.name] = byName[s.name] || []).push(s));
    const split = Object.values(byName).filter((v) => v.length > 1 && new Set(v.map((x) => x.group)).size > 1);
    const ratio = st.map((s) => ({ s, r: s.avg_we / s.avg_wd })).sort((a, b) => b.r - a.r);
    const conc = st.filter((s) => { const n = MV.groups[s.group].name; return n.includes("집중형"); });
    const concStay = conc.filter((s) => s.we_group === s.group).length;
    const fix = (MV.S.meta.clean_log.fixes || [])[0];
    return { split, weekendTop: ratio.slice(0, 3), weekendLow: ratio.slice(-3).reverse(), conc, concStay, fix };
  };

  /* ------------------------------------------------------------ 공용 도구 */
  function css(el, name, fb) {
    const v = getComputedStyle(el).getPropertyValue(name).trim();
    return v || fb;
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const m = v / p;
    const n = m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10;
    return n * p;
  }
  function el(tag, attrs = {}, parent) {
    const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function observe(container, draw) {
    if (container._mvObs) container._mvObs.disconnect();
    let w = 0;
    const ro = new ResizeObserver(() => {
      const nw = container.clientWidth;
      if (Math.abs(nw - w) > 2) { w = nw; draw(); }
    });
    ro.observe(container);
    container._mvObs = ro;
  }
  function tipEl(container) {
    let t = container.querySelector(":scope > .mv-tip");
    if (!t) {
      t = document.createElement("div");
      t.className = "mv-tip";
      container.appendChild(t);
    }
    return t;
  }

  /* ------------------------------------------------------------ 시간대 곡선 */
  /**
   * cfg: { series:[{label, values[20], color, dash, width}], unit:'count'|'share'|'diff',
   *        height, note, yMax, legend:true, area:false }
   */
  MV.curve = function (container, cfg) {
    container.classList.add("mv-chart");
    if (getComputedStyle(container).position === "static") container.style.position = "relative";
    const draw = () => {
      container.querySelectorAll(":scope > svg, :scope > .mv-legend").forEach((n) => n.remove());
      const W = Math.max(container.clientWidth, 280), H = cfg.height || 260;
      const m = { l: cfg.unit === "count" ? 54 : 46, r: 12, t: 10, b: 30 };
      const iw = W - m.l - m.r, ih = H - m.t - m.b;
      const text = css(container, "--mv-text", "#1f2933"), muted = css(container, "--mv-muted", "#6b7280");
      const grid = css(container, "--mv-grid", "#e5e7eb"), axis = css(container, "--mv-axis", "#9ca3af");
      const font = css(container, "--mv-font-num", "inherit");

      if (cfg.legend !== false) {
        const lg = document.createElement("div");
        lg.className = "mv-legend";
        lg.innerHTML = cfg.series.map((s) =>
          `<span><svg width="26" height="10"><line x1="1" y1="5" x2="25" y2="5" stroke="${s.color}" stroke-width="${s.width || 2.4}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""}/></svg>${s.label}</span>`).join("") +
          (cfg.note ? `<em>${cfg.note}</em>` : "");
        container.prepend(lg);
      }
      const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: H, role: "img",
        "aria-label": cfg.aria || "시간대별 승하차 곡선" });
      container.appendChild(svg);
      const all = cfg.series.flatMap((s) => s.values);
      let lo = 0, hi;
      if (cfg.unit === "diff") {
        const a = Math.max(...all.map(Math.abs), 1e-6);
        hi = niceMax(a); lo = -hi;
      } else hi = cfg.yMax || niceMax(Math.max(...all, 1e-9) * 1.05);
      const stepPct = ((hi - lo) / 4) * 100;
      const pctDec = Math.abs(stepPct - Math.round(stepPct)) < 1e-9 ? 0 : Math.abs(stepPct * 10 - Math.round(stepPct * 10)) < 1e-9 ? 1 : 2;
      const x = (i) => m.l + (iw * (i + 0.5)) / 20;
      const y = (v) => m.t + ih - ((v - lo) / (hi - lo)) * ih;
      const yfmt = (v) => cfg.unit === "count" ? (Math.abs(v) >= 10000 ? (v / 10000).toFixed(v % 10000 ? 1 : 0) + "만" : MV.fmt(v))
        : (v * 100).toFixed(pctDec) + (cfg.unit === "diff" ? "%p" : "%");
      if (cfg.bare) { // 장식용: 축·눈금·툴팁 없이 선만
        cfg.series.forEach((s) => el("path", { d: s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(""),
          fill: "none", stroke: s.color, "stroke-width": s.width || 2.4, "stroke-linejoin": "round", ...(s.dash ? { "stroke-dasharray": s.dash } : {}) }, svg));
        return;
      }
      const g = el("g", { "font-size": 11, "font-family": font, fill: muted }, svg);
      for (let k = 0; k <= 4; k++) {
        const v = lo + ((hi - lo) * k) / 4;
        el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: v === 0 && cfg.unit === "diff" ? axis : grid,
          "stroke-width": 1 }, g);
        const t = el("text", { x: m.l - 6, y: y(v) + 4, "text-anchor": "end" }, g);
        t.textContent = yfmt(v);
      }
      const labels = MV.S.meta.bins_short;
      MV.TICKS.forEach((i) => {
        const t = el("text", { x: x(i), y: H - 10, "text-anchor": "middle" }, g);
        t.textContent = labels[i];
      });
      // 아침·저녁 띠
      [[1, 3], [12, 14]].forEach(([a, b]) =>
        el("rect", { x: x(a) - iw / 40, y: m.t, width: (iw / 20) * (b - a + 1), height: ih,
          fill: css(container, "--mv-band", "rgba(15,118,110,.05)") }, svg));
      cfg.series.forEach((s) => {
        if (cfg.unit === "diff" && s.bars) {
          s.values.forEach((v, i) => el("rect", { x: x(i) - iw / 48, width: iw / 24, y: Math.min(y(v), y(0)),
            height: Math.abs(y(v) - y(0)), fill: s.color, opacity: 0.85 }, svg));
          return;
        }
        if (s.area) {
          const d = s.values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join("") + `L${x(19)},${y(lo)}L${x(0)},${y(lo)}Z`;
          el("path", { d, fill: s.color, opacity: 0.08 }, svg);
        }
        const d = s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
        el("path", { d, fill: "none", stroke: s.color, "stroke-width": s.width || 2.4, "stroke-linejoin": "round",
          "stroke-linecap": "round", ...(s.dash ? { "stroke-dasharray": s.dash } : {}), opacity: s.opacity || 1 }, svg);
      });
      // hover
      const guide = el("line", { y1: m.t, y2: m.t + ih, stroke: axis, "stroke-width": 1, opacity: 0 }, svg);
      const dots = cfg.series.map((s) => el("circle", { r: 3.5, fill: s.color, opacity: 0 }, svg));
      const tip = tipEl(container);
      const hit = el("rect", { x: m.l, y: m.t, width: iw, height: ih, fill: "transparent" }, svg);
      const move = (ev) => {
        const r = svg.getBoundingClientRect();
        const px = ((ev.clientX - r.left) / r.width) * W;
        const i = Math.max(0, Math.min(19, Math.floor(((px - m.l) / iw) * 20)));
        guide.setAttribute("x1", x(i)); guide.setAttribute("x2", x(i)); guide.setAttribute("opacity", 1);
        cfg.series.forEach((s, k) => {
          if (s.bars) return;
          dots[k].setAttribute("cx", x(i)); dots[k].setAttribute("cy", y(s.values[i])); dots[k].setAttribute("opacity", 1);
        });
        const unit = cfg.unit === "count" ? "명/일" : "";
        tip.innerHTML = `<b>${MV.S.meta.bins[i]}</b>${cfg.note ? `<small>${cfg.note}</small>` : ""}` +
          cfg.series.map((s) => `<div><i style="background:${s.color}"></i>${s.label}<span>${cfg.unit === "count" ? MV.fmt(s.values[i]) + unit :
            (s.values[i] > 0 && cfg.unit === "diff" ? "+" : "") + (s.values[i] * 100).toFixed(1) + (cfg.unit === "diff" ? "%p" : "%")}</span></div>`).join("");
        tip.style.opacity = 1;
        const cr = container.getBoundingClientRect();
        let left = ev.clientX - cr.left + 14, top = ev.clientY - cr.top - 10;
        if (left + 210 > cr.width) left = ev.clientX - cr.left - 220;
        tip.style.left = left + "px"; tip.style.top = Math.max(0, top) + "px";
      };
      hit.addEventListener("mousemove", move);
      hit.addEventListener("mouseleave", () => {
        tip.style.opacity = 0; guide.setAttribute("opacity", 0); dots.forEach((d) => d.setAttribute("opacity", 0));
      });
    };
    observe(container, draw);
    draw();
  };

  /* ------------------------------------------------------------ 날짜 × 시간 히트맵 */
  function mix(a, b, t) {
    const pa = hex(a), pb = hex(b);
    return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * t)).join(",")})`;
  }
  function hex(c) {
    if (c.startsWith("rgb")) return c.match(/\d+/g).slice(0, 3).map(Number);
    c = c.replace("#", "");
    if (c.length === 3) c = c.split("").map((x) => x + x).join("");
    return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
  }
  /** cfg: { rows, mode:'total'|'on'|'off', height } — 가로 날짜(366), 세로 시간대(20) */
  MV.heatmap = function (container, cfg) {
    container.classList.add("mv-chart");
    if (getComputedStyle(container).position === "static") container.style.position = "relative";
    const draw = () => {
      container.querySelectorAll(":scope > canvas, :scope > .mv-heat-axis").forEach((n) => n.remove());
      const W = Math.max(container.clientWidth, 280), H = cfg.height || 200;
      const m = { l: 38, r: 6, t: 6, b: 24 };
      const iw = W - m.l - m.r, ih = H - m.t - m.b;
      const dpr = window.devicePixelRatio || 1;
      const cv = document.createElement("canvas");
      cv.width = W * dpr; cv.height = H * dpr; cv.style.width = W + "px"; cv.style.height = H + "px";
      container.appendChild(cv);
      const ctx = cv.getContext("2d");
      ctx.scale(dpr, dpr);
      const lo = css(container, "--mv-heat-lo", "#f4fbfa"), hiC = css(container, "--mv-heat-hi", "#0f766e");
      const miss = css(container, "--mv-missing", "#d1d5db"), muted = css(container, "--mv-muted", "#6b7280");
      const font = css(container, "--mv-font-num", "sans-serif");
      const rows = cfg.rows, n = rows.length;
      const val = (r, h) => cfg.mode === "on" ? r[h] : cfg.mode === "off" ? r[20 + h] : r[h] + r[20 + h];
      let mx = 0;
      rows.forEach((r) => { if (r) for (let h = 0; h < 20; h++) mx = Math.max(mx, val(r, h)); });
      const cw = iw / n, ch = ih / 20;
      rows.forEach((r, i) => {
        for (let h = 0; h < 20; h++) {
          const X = m.l + i * cw, Y = m.t + h * ch;
          if (!r) {
            ctx.fillStyle = miss; ctx.fillRect(X, Y, Math.ceil(cw), Math.ceil(ch));
            if ((i + h) % 2 === 0) { ctx.fillStyle = "rgba(255,255,255,.55)"; ctx.fillRect(X, Y, Math.ceil(cw), Math.ceil(ch) / 2); }
            continue;
          }
          const v = val(r, h);
          ctx.fillStyle = v === 0 ? "#ffffff" : mix(lo, hiC, Math.sqrt(v / (mx || 1)));
          ctx.fillRect(X, Y, Math.ceil(cw), Math.ceil(ch));
        }
      });
      ctx.fillStyle = muted; ctx.font = `10px ${font}`; ctx.textAlign = "right";
      [1, 4, 7, 10, 13, 16].forEach((h) => ctx.fillText(MV.S.meta.bins_short[h] + "시", m.l - 5, m.t + h * ch + ch * 0.8));
      ctx.textAlign = "center";
      let last = "";
      MV.S.dates.forEach((d, i) => {
        const mm = d.slice(5, 7);
        if (mm !== last) {
          last = mm;
          ctx.fillText(+mm + "월", m.l + i * cw + 12, H - 8);
          ctx.fillStyle = "rgba(0,0,0,.12)"; ctx.fillRect(m.l + i * cw, m.t + ih, 1, 4); ctx.fillStyle = muted;
        }
      });
      const tip = tipEl(container);
      cv.onmousemove = (ev) => {
        const r = cv.getBoundingClientRect();
        const i = Math.floor((ev.clientX - r.left - m.l) / cw), h = Math.floor((ev.clientY - r.top - m.t) / ch);
        if (i < 0 || i >= n || h < 0 || h >= 20) { tip.style.opacity = 0; return; }
        const d = MV.S.dates[i], dt = new Date(d + "T00:00:00");
        const hol = MV.S.meta.holidays.includes(d) ? " · 공휴일" : "";
        const row = rows[i];
        tip.innerHTML = `<b>${d.slice(5).replace("-", "월 ")}일 (${MV.DOW[dt.getDay()]})${hol}</b><small>${MV.S.meta.bins[h]}</small>` +
          (row ? `<div>승차<span>${MV.fmt(row[h])}명</span></div><div>하차<span>${MV.fmt(row[20 + h])}명</span></div>`
            : `<div>자료 없음 <span>(운영 전·관측 제외)</span></div>`);
        tip.style.opacity = 1;
        const cr = container.getBoundingClientRect();
        let left = ev.clientX - cr.left + 14;
        if (left + 200 > cr.width) left = ev.clientX - cr.left - 210;
        tip.style.left = left + "px"; tip.style.top = (ev.clientY - cr.top - 10) + "px";
      };
      cv.onmouseleave = () => (tip.style.opacity = 0);
    };
    observe(container, draw);
    draw();
  };

  /* ------------------------------------------------------------ 표 보기 */
  MV.table = function (container, cfg) {
    const u = cfg.unit === "count" ? (v) => MV.fmt(v) : (v) => (v * 100).toFixed(1) + "%";
    container.innerHTML = `<div class="mv-table-wrap"><table class="mv-table"><thead><tr><th>시간대</th>${cfg.series.map((s) => `<th>${s.label}</th>`).join("")}</tr></thead><tbody>` +
      MV.S.meta.bins.map((b, i) => `<tr><td>${b}</td>${cfg.series.map((s) => `<td>${u(s.values[i])}</td>`).join("")}</tr>`).join("") +
      `</tbody></table></div>`;
  };

  /* ------------------------------------------------------------ 작은 곡선 */
  MV.spark = function (container, on, off, color, h = 56) {
    const W = 200, H = h;
    const mx = Math.max(...on, ...off) * 1.08;
    const p = (arr) => arr.map((v, i) => `${i ? "L" : "M"}${(W * (i + 0.5)) / 20},${H - 4 - (v / mx) * (H - 8)}`).join("");
    container.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none" aria-hidden="true">
      <path d="${p(on)}" fill="none" stroke="${color}" stroke-width="2.2" vector-effect="non-scaling-stroke"/>
      <path d="${p(off)}" fill="none" stroke="${color}" stroke-width="2.2" stroke-dasharray="5 4" vector-effect="non-scaling-stroke" opacity=".85"/></svg>`;
  };

  /* ------------------------------------------------------------ 출처·방법·한계 */
  MV.aboutHTML = function () {
    const M = MV.S.meta, L = M.clean_log, fx = (L.fixes || [])[0];
    const v = L.validation;
    const ratios = v ? v.monthly.map((r) => r.on_ratio) : [];
    return `
      <h3>데이터 출처</h3>
      <p>${M.source}. 분석 기간 ${M.period[0]} ~ ${M.period[1]} (${M.n_days}일: 평일 ${M.n_weekday} · 토 ${M.n_sat} · 일·공휴일 ${M.n_sunhol}). 비교용 ${M.check_year}년 같은 자료.</p>
      <h3>분석 범위</h3>
      <p>서울교통공사 1~8호선 중 <b>서울 소재 ${M.n_stations}개 역</b>(호선별). 같은 이름의 환승역은 호선마다 따로 센다. 제외: ${L.excluded.length}개 역 — ${L.excluded.map((e) => `${e.name}(${e.line}, ${e.reason})`).join(", ")}.</p>
      <h3>정제</h3>
      <ul>
        <li>원자료 ${MV.fmt(L.raw_rows)}행 · 중복 ${L.duplicates} · 음수 ${L.negatives} · 결측 ${L.missing}.</li>
        ${fx ? `<li><b>${fx.month} 원자료 오류 보정</b>: ${fx.note} (${MV.fmt(fx.rows)}행, 일치율 ${MV.pct(fx.share_matched, 2)})</li>` : ""}
        ${L.trimmed.map((t) => `<li>${t.name}(${t.line}): ${t.first_day} 이전 ${t.dropped_days}일은 개통 전 기록으로 보고 제외.</li>`).join("")}
        ${v ? `<li>검증: 서울시 열린데이터광장 일 합계와 ${MV.fmt(v.matched)}개 역·일 비교, 월별 승차 비율 ${Math.min(...ratios).toFixed(3)}~${Math.max(...ratios).toFixed(3)}.</li>` : ""}
      </ul>
      <h3>방법</h3>
      <p>역마다 평일 하루 평균을 20개 시간대 × 승차·하차로 만들고, 하루 전체 합이 1이 되도록 나눠 <b>규모를 뺀 모양</b>만 남긴 뒤 k-평균 군집. 군집 수 k=${MV.S.cluster.k}는 역을 다시 뽑아 학습해도(부트스트랩 100회) 묶음이 유지되는 정도(ARI ≥ 0.8) 중 가장 자세한 값. ${M.check_year}년 자료로 다시 군집해도 ARI ${MV.S.cluster.check_2023.refit_ari}.</p>
      <h3>한계</h3>
      <p>값은 역 개찰구의 승하차 기록이다. 열차 안 혼잡도, 개인의 이동 목적, 지역의 확정적 유형을 뜻하지 않는다. 연관성은 원인을 입증하지 않는다. 환승객은 개찰구를 지나지 않아 포함되지 않는다.</p>`;
  };

  window.MV = MV;
})();
