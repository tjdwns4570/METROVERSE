/* METROVERSE 지도 앱 — 지도 1(떠 있는 패널) + 하루 재생 + 연도 선택
   데이터: window.METRO (data/map/metro.js, analysis/pipeline_map.py) — 지도·하루 재생, 1~9호선 월 합계
           window.WEEK  (data/map/week.js,  analysis/pipeline_week.py) — 평일·주말 비교, 1~8호선 일별
   바탕 지도: BASE_GU / BASE_WATER / BASE_ISLAND (assets/base-map.js) — 외부 타일을 쓰지 않는다 */
(function () {
  const M = window.METRO;
  const LC = { 1: "#0052A4", 2: "#00A84D", 3: "#EF7C1C", 4: "#00A5DE", 5: "#996CAC", 6: "#CD7C2F", 7: "#747F00", 8: "#E6186C", 9: "#BDB092" };
  const GC = ["#26389b", "#4d84d6", "#8457c9", "#c79a1a", "#e5763a", "#c2382f", "#2f9e6e", "#6b7280"];
  const ON = "#0f9f8f", OFF = "#7c5cbf", CMP = "#9aa4ac";
  const YEARS = M.meta.years, HS = M.meta.hours, HL = M.meta.hour_labels, NH = 24;
  const ST = M.stations, byId = Object.fromEntries(ST.map((s) => [s.id, s]));
  const G = M.groups, K = M.meta.k;
  const $ = (s) => document.querySelector(s);
  const fmt = (n) => Math.round(n).toLocaleString("ko-KR");
  const man = (n) => (n >= 1e6 ? Math.round(n / 1e4) : (n / 1e4).toFixed(1)) + "만";
  const pct = (x, d = 1) => (x * 100).toFixed(d) + "%";
  const badge = (l) => `<span class="lb" style="background:${LC[l]}">${l}</span>`;
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const desktop = () => innerWidth > 900;
  const panelW = () => (desktop() ? 384 + 28 : 0);
  const yLabel = (y) => { const m = M.years[y].months; return m.length === 12 ? "" : `${+m[0]}–${+m[m.length - 1]}월`; };

  /* ---------------------------------------------------------------- 상태 (주소에 남겨 이어가기) */
  const qs = new URLSearchParams(location.search);
  const S = {
    year: YEARS.includes(+qs.get("y")) ? +qs.get("y") : YEARS[YEARS.length - 2],
    view: qs.get("v") || "main", sid: byId[qs.get("st")] ? qs.get("st") : null,
    unit: "count", cmp: qs.get("c") ? +qs.get("c") : null, group: null, cmode: qs.get("cm") === "year" ? "year" : "week",
    type: null, playing: false, hour: 4, speed: 700, rank: "off", prevView: "main", timer: null,
  };
  function saveURL() {
    const p = new URLSearchParams();
    p.set("y", S.year); p.set("v", S.view); if (S.sid) p.set("st", S.sid); if (S.cmp) p.set("c", S.cmp);
    if (S.view === "compare" && S.cmode === "year") p.set("cm", "year");
    history.replaceState(null, "", `${location.pathname}?${p}`);
  }

  /* ---------------------------------------------------------------- 지도 */
  // 같은 이름 환승역은 호선별로 조금씩 떨어뜨려 놓는다 (확대하면 각 호선 점이 보이게)
  const byName = {};
  ST.forEach((s) => (byName[s.name] = byName[s.name] || []).push(s));
  const POS = {};
  Object.values(byName).forEach((grp) => {
    grp.sort((a, b) => a.line - b.line);
    grp.forEach((s, k) => {
      if (grp.length === 1) { POS[s.id] = [s.lat, s.lon]; return; }
      const ang = (2 * Math.PI * k) / grp.length - Math.PI / 2;
      POS[s.id] = [s.lat + 0.0011 * Math.sin(ang), s.lon + 0.0014 * Math.cos(ang)];
    });
  });

  const map = L.map("map", { zoomControl: false, preferCanvas: true, zoomSnap: 0.25, minZoom: 9.5, maxZoom: 16 }).setView([37.55, 126.99], 11);
  map.attributionControl.setPrefix(false).addAttribution("행정구역 © 통계청 · 하천·역 좌표 © OpenStreetMap contributors · 승하차 © 서울시 열린데이터광장");
  L.control.zoom({ position: "topright" }).addTo(map);
  document.querySelector(".leaflet-top.leaflet-right").style.marginTop = "64px";
  BASE_GU.forEach((g) => L.polygon(g.p, { color: "#d6dce0", weight: 1, fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(map));
  BASE_WATER.forEach((w) => L.polygon(w, { stroke: false, fillColor: "#cfe2ec", fillOpacity: 1, interactive: false }).addTo(map));
  BASE_ISLAND.forEach((w) => L.polygon(w, { stroke: false, fillColor: "#fff", fillOpacity: 1, interactive: false }).addTo(map));
  const seen = new Set();
  BASE_GU.forEach((g) => {
    if (seen.has(g.n)) return; seen.add(g.n);
    L.marker(L.polygon(g.p).getBounds().getCenter(), { interactive: false, keyboard: false,
      icon: L.divIcon({ className: "gu", html: g.n, iconSize: [60, 14] }) }).addTo(map);
  });
  function fitAll(fly) {
    const b = L.latLngBounds(ST.map((s) => [s.lat, s.lon]));
    const o = desktop() ? { paddingTopLeft: [panelW() + 10, 76], paddingBottomRight: [270, 80] }
      : { paddingTopLeft: [10, 60], paddingBottomRight: [10, innerHeight * 0.5] };
    fly ? map.flyToBounds(b, o) : map.fitBounds(b, o);
  }
  fitAll(false);

  // 역과 역 사이 연결선: 호선 색
  const EDGES = M.edges.map((e) => {
    const a = POS[e.ia] || e.a, b = POS[e.ib] || e.b;
    e.pl = L.polyline([a, b], { color: LC[e.l], weight: 3.5, opacity: 0.9, interactive: false, lineCap: "round" }).addTo(map);
    return e;
  });

  // 역 점: 큰 역부터 그려 작은 역이 위에 보이게
  const lastY = M.years[YEARS[YEARS.length - 1]].st;
  const order = [...ST].sort((a, b) => ((lastY[b.id] || {}).t || 0) - ((lastY[a.id] || {}).t || 0));
  const MK = {};
  order.forEach((s) => {
    const mk = L.circleMarker(POS[s.id], { radius: 4, weight: 1.2, color: "#fff", fillOpacity: 0.95 }).addTo(map);
    mk.bindTooltip("", { className: "hover", direction: "top", offset: [0, -6] });
    mk.on("mouseover", () => mk.setTooltipContent(hoverHTML(s.id)));
    mk.on("click", () => { if (S.playing) { S.sid = s.id; renderPlay(); } else { select(s.id, true); } });
    MK[s.id] = mk;
  });
  const ring = L.circleMarker([0, 0], { radius: 10, color: "#16202b", weight: 3, fill: false, interactive: false });
  ring.bindTooltip("", { permanent: true, direction: "right", className: "tipname", offset: [12, 0] });

  const rad = (t) => { const z = map.getZoom(); return Math.max(2.5, Math.min(14, (Math.sqrt(t) / 36) * Math.pow(1.35, z - 11))); };
  function hoverHTML(id) {
    const s = byId[id];
    if (weekMode()) {
      const yy = wYear(), i = wInfo(id, yy);
      if (!i || !i.ok) return `<b>${s.name}</b> ${badge(s.line)}<br><span class="muted">${yy}년 평일·주말 비교 불가 (기록 없음·0·한쪽·부족)</span>`;
      return `<b>${s.name}</b> ${badge(s.line)}<br>${yy}년 평일 ${fmt(i.tw)} · 주말 ${fmt(i.te)}명/일<br>주말 ÷ 평일 <b>${(i.te / i.tw).toFixed(2)}배</b>${i.kind === "daily" ? ` <span class="muted">(하루 합계 자료)</span>` : ""}`;
    }
    if (typeMode()) {
      const yy = wYear(), c = tClass(id, yy);
      if (!c) return `<b>${s.name}</b> ${badge(s.line)}<br><span class="muted">${s.line === 9 ? "9호선은 평일 시간대별 자료가 없어 분류하지 않음" : yy + "년 분류 불가 (기록 없음·0·한쪽·부족)"}</span>`;
      return `<b>${s.name}</b> ${badge(s.line)}<br><span style="color:${TCOL[c.hit[0]]};font-weight:700">${TNAME[c.hit[0]]}</span>${c.hit.length > 1 ? ` <span class="muted">+ ${c.hit.slice(1).map((k) => TNAME[k]).join(", ")}</span>` : ""}<br>평일 하루 승차+하차 ${fmt(c.i.t)}명`;
    }
    const d = M.years[S.year].st[id];
    if (!d) return `<b>${s.name}</b> ${badge(s.line)}<br><span class="muted">${S.year}년 기록 없음</span>`;
    if (S.playing) {
      const on = d.h[S.hour], off = d.h[NH + S.hour];
      return `<b>${s.name}</b> ${badge(s.line)}<br>${HL[S.hour]} · 승차 ${fmt(on)} · 하차 ${fmt(off)}명/일`;
    }
    const g = d.g >= 0 ? `<span style="color:${GC[d.g]};font-weight:700">${G[d.g].letter} ${G[d.g].name}</span>` : `<span class="muted">기록 불완전</span>`;
    return `<b>${s.name}</b> ${badge(s.line)}<br>${g}<br>하루 평균 승차+하차 ${fmt(d.t)}명${d.m < 12 ? ` <span class="muted">(${d.m}개월)</span>` : ""}`;
  }

  function renderMap() {
    const tm = typeMode(), wk = weekMode(), yy = wk || tm ? wYear() : S.year;
    const Y = M.years[yy], end = `${yy}12`;
    EDGES.forEach((e) => e.pl.setStyle({ opacity: e.since <= end ? (S.playing ? 0.35 : wk || tm ? 0.5 : S.group !== null ? 0.3 : 0.9) : 0 }));
    ST.forEach((s) => {
      const mk = MK[s.id], d = Y.st[s.id];
      if (!d) { mk.setRadius(0); mk.setStyle({ opacity: 0, fillOpacity: 0 }); return; }
      if (tm) {  // 역 성격: 색 = 대표 성격, 크기 = 평일 하루 이용
        const c = tClass(s.id, yy);
        if (!c) { mk.setRadius(Math.max(2.5, rad(d.t) * 0.8)); mk.setStyle({ color: "#9aa4ac", weight: 1.3, dashArray: "2 2", fillColor: "#fff", opacity: 1, fillOpacity: 1 }); return; }
        const dim = S.type && !c.hit.includes(S.type);
        mk.setRadius(rad(c.i.t));
        mk.setStyle({ color: "#fff", weight: 1.2, dashArray: null, fillColor: dim ? "#cfd5da" : TCOL[S.type || c.hit[0]], opacity: dim ? 0.5 : 1, fillOpacity: dim ? 0.5 : 0.95 });
        return;
      }
      if (wk) {  // 평일·주말: 색 = 주말 ÷ 평일, 크기 = 평일 하루 이용
        const wi = wInfo(s.id, yy), q = wi && wi.ok ? wi.te / wi.tw : null;
        if (q == null) { mk.setRadius(Math.max(2.5, rad(d.t) * 0.8)); mk.setStyle({ color: "#9aa4ac", weight: 1.3, dashArray: "2 2", fillColor: "#fff", opacity: 1, fillOpacity: 1 }); return; }
        mk.setRadius(rad(wi.tw));
        mk.setStyle({ color: "#fff", weight: 1.2, dashArray: null, fillColor: DIV[divOf(q)].c, opacity: 1, fillOpacity: 0.95 });
        return;
      }
      if (S.playing) {
        const on = d.h[S.hour], off = d.h[NH + S.hour], c = on >= off ? ON : OFF;
        mk.setRadius(Math.max(1.2, Math.sqrt(on + off) / 5.5));
        mk.setStyle({ color: c, fillColor: c, weight: 1, opacity: 0.9, fillOpacity: 0.4 });
        return;
      }
      mk.setRadius(rad(d.t));
      if (d.g < 0) { mk.setStyle({ color: "#7b8790", weight: 1.5, dashArray: "2 2", fillColor: "#fff", opacity: 1, fillOpacity: 1 }); return; }
      const dim = S.group !== null && d.g !== S.group;
      mk.setStyle({ color: "#fff", weight: 1.2, dashArray: null, fillColor: dim ? "#cfd5da" : GC[d.g], opacity: dim ? 0.5 : 1, fillOpacity: dim ? 0.5 : 0.95 });
    });
    if (S.sid && Y.st[S.sid]) {
      const d = Y.st[S.sid];
      const wr = wk || tm ? wInfo(S.sid, yy) : null;
      const r = S.playing ? Math.max(1.2, Math.sqrt(d.h[S.hour] + d.h[NH + S.hour]) / 5.5) : wr && wr.ok ? rad(wr.tw) : rad(d.t);
      ring.setLatLng(POS[S.sid]).setRadius(r + 5).addTo(map);
      ring.setTooltipContent(`${byId[S.sid].name} ${S.sid.split("-")[0]}호선`);
    } else ring.remove();
  }

  /* ---------------------------------------------------------------- 작은 차트들 (SVG) */
  const NS = "http://www.w3.org/2000/svg";
  function svgEl(tag, a, p) { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function niceMax(v) { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)), m = v / p; return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p; }
  const XT = [[0, "04"], [2, "06"], [5, "09"], [8, "12"], [11, "15"], [14, "18"], [17, "21"], [20, "24"], [23, "03"]];

  /** 24시간 곡선. series: [{label, v[24], color, dash, w}], unit: 'count'|'share', mark: 강조할 시간 */
  function curve(el, series, unit, opt = {}) {
    const N = opt.n || NH, LB = opt.labels || HL, TK = opt.ticks || XT, BD = opt.bands || [[2, 4], [13, 15]];
    el.innerHTML = "";
    const lg = document.createElement("div"); lg.className = "legend-line";
    lg.innerHTML = series.map((s) => `<span><svg width="22" height="8"><line x1="1" y1="4" x2="21" y2="4" stroke="${s.color}" stroke-width="${s.w || 2.2}" ${s.dash ? `stroke-dasharray="${s.dash}"` : ""}/></svg>${s.label}</span>`).join("");
    el.appendChild(lg);
    const W = Math.max(el.clientWidth, 260), H = opt.h || 190, m = { l: unit === "count" ? 42 : 36, r: 6, t: 8, b: 20 };
    const iw = W - m.l - m.r, ih = H - m.t - m.b;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: H }); el.appendChild(svg);
    const hi = niceMax(Math.max(...series.flatMap((s) => s.v), 1e-9) * 1.05);
    const x = (i) => m.l + (iw * (i + 0.5)) / N, y = (v) => m.t + ih - (v / hi) * ih;
    BD.forEach(([a, b]) => svgEl("rect", { x: x(a) - iw / (2 * N), y: m.t, width: (iw / N) * (b - a + 1), height: ih, fill: "rgba(15,118,110,.05)" }, svg));
    if (opt.mark != null) svgEl("rect", { x: x(opt.mark) - iw / (2 * N), y: m.t, width: iw / N, height: ih, fill: "rgba(22,32,43,.10)" }, svg);
    const step = (hi / 4) * 100, dec = unit === "share" ? (Math.abs(step - Math.round(step)) < 1e-9 ? 0 : 1) : 0;
    for (let k = 0; k <= 4; k++) {
      const v = (hi * k) / 4;
      svgEl("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), stroke: k ? "#eef1f3" : "#c9d0d5" }, svg);
      const t = svgEl("text", { x: m.l - 5, y: y(v) + 3.5, "text-anchor": "end", "font-size": 10, fill: "#8a949c" }, svg);
      t.textContent = unit === "count" ? (v >= 1e4 ? (v / 1e4).toFixed(v % 1e4 ? 1 : 0) + "만" : fmt(v)) : (v * 100).toFixed(dec) + "%";
    }
    TK.forEach(([i, l]) => { const t = svgEl("text", { x: x(i), y: H - 5, "text-anchor": "middle", "font-size": 10, fill: "#8a949c" }, svg); t.textContent = l; });
    series.forEach((s) => svgEl("path", { d: s.v.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(""), fill: "none", stroke: s.color,
      "stroke-width": s.w || 2.2, "stroke-linejoin": "round", ...(s.dash ? { "stroke-dasharray": s.dash } : {}) }, svg));
    const tip = document.createElement("div"); tip.className = "tip"; el.appendChild(tip);
    const guide = svgEl("line", { y1: m.t, y2: m.t + ih, stroke: "#9aa4ac", opacity: 0 }, svg);
    const hit = svgEl("rect", { x: m.l, y: m.t, width: iw, height: ih, fill: "transparent" }, svg);
    hit.addEventListener("mousemove", (ev) => {
      const r = svg.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * W;
      const i = Math.max(0, Math.min(N - 1, Math.floor(((px - m.l) / iw) * N)));
      guide.setAttribute("x1", x(i)); guide.setAttribute("x2", x(i)); guide.setAttribute("opacity", 1);
      tip.innerHTML = `<b>${LB[i]}${opt.tipNote ? ` · ${opt.tipNote}` : ""}</b>` + series.map((s) => `<div><i style="background:${s.color}"></i>${s.label}<span>${unit === "count" ? fmt(s.v[i]) + "명" : pct(s.v[i])}</span></div>`).join("");
      tip.style.opacity = 1;
      const cr = el.getBoundingClientRect(); let left = ev.clientX - cr.left + 12;
      if (left + 180 > cr.width) left = ev.clientX - cr.left - 190;
      tip.style.left = left + "px"; tip.style.top = (ev.clientY - cr.top - 10) + "px";
    });
    hit.addEventListener("mouseleave", () => { tip.style.opacity = 0; guide.setAttribute("opacity", 0); });
  }

  /** 연도 × 시간대 히트맵 (승차+하차). 행을 누르면 그 해로 바뀐다 */
  function heatYears(el, id) {
    el.innerHTML = "";
    const W = Math.max(el.clientWidth, 260), rh = 13, m = { l: 36, t: 2, b: 16 }, H = m.t + rh * YEARS.length + m.b;
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: H }); el.appendChild(svg);
    const cw = (W - m.l - 4) / NH;
    let mx = 0;
    YEARS.forEach((y) => { const d = M.years[y].st[id]; if (d) for (let i = 0; i < NH; i++) mx = Math.max(mx, d.h[i] + d.h[NH + i]); });
    const tip = document.createElement("div"); tip.className = "tip"; el.appendChild(tip);
    YEARS.forEach((y, r) => {
      const d = M.years[y].st[id], Y0 = m.t + r * rh;
      const t = svgEl("text", { x: m.l - 5, y: Y0 + rh - 3, "text-anchor": "end", "font-size": 10, fill: y === S.year ? "#16202b" : "#8a949c", "font-weight": y === S.year ? 800 : 400 }, svg);
      t.textContent = y;
      for (let i = 0; i < NH; i++) {
        const v = d ? d.h[i] + d.h[NH + i] : null;
        const c = v == null ? "#e3e7ea" : v === 0 ? "#fff" : `rgba(11,93,86,${(0.06 + 0.94 * Math.sqrt(v / (mx || 1))).toFixed(3)})`;
        const rc = svgEl("rect", { x: m.l + i * cw, y: Y0, width: cw + 0.5, height: rh - 1, fill: c }, svg);
        rc.addEventListener("mousemove", (ev) => {
          tip.innerHTML = `<b>${y}년 · ${HL[i]}</b>` + (d ? `<div>승차<span>${fmt(d.h[i])}</span></div><div>하차<span>${fmt(d.h[NH + i])}</span></div>` : `<div>기록 없음</div>`);
          tip.style.opacity = 1; const cr = el.getBoundingClientRect(); let left = ev.clientX - cr.left + 12;
          if (left + 170 > cr.width) left = ev.clientX - cr.left - 180;
          tip.style.left = left + "px"; tip.style.top = (ev.clientY - cr.top - 10) + "px";
        });
        rc.addEventListener("mouseleave", () => (tip.style.opacity = 0));
        rc.addEventListener("click", () => setYear(y));
        rc.style.cursor = "pointer";
      }
      if (y === S.year) svgEl("rect", { x: m.l - 1, y: Y0 - 1, width: cw * NH + 2, height: rh + 1, fill: "none", stroke: "#16202b", "stroke-width": 1.5 }, svg);
    });
    XT.forEach(([i, l]) => { const t = svgEl("text", { x: m.l + (i + 0.5) * cw, y: H - 4, "text-anchor": "middle", "font-size": 10, fill: "#8a949c" }, svg); t.textContent = l; });
  }

  /** 연도별 하루 평균 막대 */
  function bars(el, id) {
    el.innerHTML = "";
    const W = Math.max(el.clientWidth, 260), H = 92, m = { t: 14, b: 16 };
    const vals = YEARS.map((y) => (M.years[y].st[id] || {}).t || 0), mx = Math.max(...vals, 1);
    const svg = svgEl("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: H }); el.appendChild(svg);
    const bw = W / YEARS.length;
    YEARS.forEach((y, i) => {
      const v = vals[i], h = ((H - m.t - m.b) * v) / mx, X = i * bw;
      const r = svgEl("rect", { x: X + bw * 0.18, y: H - m.b - h, width: bw * 0.64, height: Math.max(h, v ? 1 : 0), rx: 2, fill: y === S.year ? "#16202b" : "#c9d3d8" }, svg);
      r.style.cursor = "pointer"; r.addEventListener("click", () => setYear(y));
      const t = svgEl("text", { x: X + bw / 2, y: H - 4, "text-anchor": "middle", "font-size": 9.5, fill: y === S.year ? "#16202b" : "#8a949c", "font-weight": y === S.year ? 800 : 400 }, svg);
      t.textContent = String(y).slice(2);
      if (y === S.year && v) { const l = svgEl("text", { x: X + bw / 2, y: H - m.b - h - 3, "text-anchor": "middle", "font-size": 10, "font-weight": 800, fill: "#16202b" }, svg); l.textContent = man(v); }
    });
  }

  function spark(el, on, off, color) {
    const W = 220, H = 34, mx = Math.max(...on, ...off) * 1.08;
    const p = (a) => a.map((v, i) => `${i ? "L" : "M"}${((W * (i + 0.5)) / NH).toFixed(1)},${(H - 3 - (v / mx) * (H - 6)).toFixed(1)}`).join("");
    el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none"><path d="${p(on)}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke"/><path d="${p(off)}" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/></svg>`;
  }

  /* ---------------------------------------------------------------- 평일·주말 (서울교통공사 일별 자료, 1~8호선) */
  const WK = window.WEEK || null;
  const WD = "#2a78d6", WE = "#eb6834", NB = 19;
  const WY = WK ? WK.meta.years : [], BL = WK ? WK.meta.bins : [];
  const XT19 = [[0, "~06"], [4, "09"], [7, "12"], [10, "15"], [13, "18"], [16, "21"], [18, "23~"]];
  const BD19 = [[1, 3], [12, 14]]; // 06–09시, 17–20시
  const wYear = () => (WK ? Math.max(WY[0], Math.min(WY[WY.length - 1], S.year)) : null);
  const wRec = (id, y = wYear()) => (WK && WK.years[y] ? WK.years[y].st[id] : null);
  const usable = (r) => !!(r && r.wd && r.we && !r.x && !(r.few && r.few.length) && sum(r.wd) > 0);
  const wRatio = (r) => (usable(r) ? sum(r.we) / sum(r.wd) : null);
  /** 역 하나의 평일·주말 기록: 1~8호선은 시간대별(st), 9호선은 하루 합계만(st9, 서울시 OA-12914) */
  const wInfo = (id, y = wYear()) => {
    if (!WK || !WK.years[y]) return null;
    const r = WK.years[y].st[id];
    if (r) return { kind: "hourly", r, ok: usable(r), tw: r.wd ? sum(r.wd) : 0, te: r.we ? sum(r.we) : 0 };
    const d = (WK.years[y].st9 || {})[id];
    if (d) return { kind: "daily", r: d, ok: !!(d.wd && d.we && !(d.few && d.few.length) && sum(d.wd) > 0), tw: d.wd ? sum(d.wd) : 0, te: d.we ? sum(d.we) : 0 };
    return null;
  };
  const wQ = (id, y) => { const i = wInfo(id, y); return i && i.ok ? i.te / i.tw : null; };
  // 주말 ÷ 평일: 1배를 가운데(회색)로 두고 로그 눈금에서 대칭인 구간 (0.4↔2.5, 0.6↔1.67, 0.9↔1.11)
  const DIV = [
    { hi: 0.4, c: "#184f95", l: "0.4배 미만" }, { hi: 0.6, c: "#2a78d6", l: "0.4–0.6배" }, { hi: 0.9, c: "#86b6ef", l: "0.6–0.9배" },
    { hi: 1.11, c: "#b4bbc0", l: "0.9–1.1배 · 비슷" }, { hi: 1.67, c: "#f09897", l: "1.1–1.67배" }, { hi: 2.5, c: "#e34948", l: "1.67–2.5배" },
    { hi: Infinity, c: "#a8302f", l: "2.5배 이상" },
  ];
  const divOf = (r) => DIV.findIndex((d) => r < d.hi);
  const weekMode = () => !!WK && S.view === "compare" && S.cmode === "week" && !S.playing;
  const tvdOf = (a, b) => { const ta = sum(a), tb = sum(b); return 0.5 * a.reduce((acc, v, i) => acc + Math.abs(v / ta - b[i] / tb), 0); };
  const peakOf = (v) => { let k = 0; for (let i = 0; i < NB; i++) if (v[i] + v[NB + i] > v[k] + v[NB + k]) k = i; return k; };
  const cnt = (v) => (Math.abs(v) >= 1e5 ? Math.round(v / 1e4) + "만" : Math.abs(v) >= 1e4 ? (v / 1e4).toFixed(1) + "만" : fmt(v));
  function tipAt(tip, el, ev, w = 180) {
    tip.style.opacity = 1; const cr = el.getBoundingClientRect(); let left = ev.clientX - cr.left + 12;
    if (left + w > cr.width) left = ev.clientX - cr.left - w - 10;
    tip.style.left = left + "px"; tip.style.top = (ev.clientY - cr.top - 10) + "px";
  }

  /** 주말 − 평일 차이 막대 (승차·하차 두 줄, 같은 눈금). unit: count → 명/일, share → 하루 비중 %p */
  function diffBars(el, wd, we, unit) {
    el.innerHTML = "";
    const tw = sum(wd), te = sum(we), share = unit === "share";
    const dv = wd.map((v, i) => (share ? we[i] / te - v / tw : we[i] - v));
    const amax = Math.max(...dv.map(Math.abs), 1e-9), mx = amax * 1.08;
    const lab = (v) => (v > 0 ? "+" : v < 0 ? "−" : "") + (share ? (Math.abs(v) * 100).toFixed(1) + "%p" : cnt(Math.abs(v)) + "명");
    const lg = document.createElement("div"); lg.className = "legend-line";
    lg.innerHTML = `<span><i class="sw" style="background:${WE}"></i>주말이 더 많음</span><span><i class="sw" style="background:${WD}"></i>평일이 더 많음</span>`;
    el.appendChild(lg);
    const Wd = Math.max(el.clientWidth, 260), ph = 64, gap = 22, m = { l: 46, r: 6, t: 16, b: 18 };
    const H = m.t + ph * 2 + gap + m.b, iw = Wd - m.l - m.r, bw = iw / NB;
    const svg = svgEl("svg", { viewBox: `0 0 ${Wd} ${H}`, width: "100%", height: H }); el.appendChild(svg);
    const tip = document.createElement("div"); tip.className = "tip"; el.appendChild(tip);
    [["승차 (실선)", 0], ["하차 (점선)", 1]].forEach(([name, r]) => {
      const top = m.t + r * (ph + gap), mid = top + ph / 2, sc = ph / 2 / mx;
      const t = svgEl("text", { x: Wd - m.r, y: top - 3, "text-anchor": "end", "font-size": 10.5, "font-weight": 700, fill: "#4a5661" }, svg); t.textContent = name;
      [amax, -amax].forEach((v) => { const yy = mid - v * sc; svgEl("line", { x1: m.l, x2: Wd - m.r, y1: yy, y2: yy, stroke: "#eef1f3" }, svg);
        const tt = svgEl("text", { x: m.l - 5, y: yy + 3.5, "text-anchor": "end", "font-size": 9.5, fill: "#8a949c" }, svg); tt.textContent = lab(v); });
      svgEl("line", { x1: m.l, x2: Wd - m.r, y1: mid, y2: mid, stroke: "#c9d0d5" }, svg);
      for (let i = 0; i < NB; i++) {
        const v = dv[r * NB + i], h = Math.abs(v) * sc;
        if (h > 0.4) svgEl("rect", { x: m.l + i * bw + 1, y: v > 0 ? mid - h : mid, width: Math.max(bw - 2, 1), height: h, rx: 1.5, fill: v > 0 ? WE : WD }, svg);
        const hit = svgEl("rect", { x: m.l + i * bw, y: top, width: bw, height: ph, fill: "transparent" }, svg);
        hit.addEventListener("mousemove", (ev) => {
          const a = wd[r * NB + i], b = we[r * NB + i];
          tip.innerHTML = `<b>${BL[i]} · ${r ? "하차" : "승차"}</b><div><i style="background:${WD}"></i>평일<span>${share ? pct(a / tw) : fmt(a) + "명"}</span></div><div><i style="background:${WE}"></i>주말<span>${share ? pct(b / te) : fmt(b) + "명"}</span></div><div>차이<span>${lab(dv[r * NB + i])}</span></div>`;
          tipAt(tip, el, ev);
        });
        hit.addEventListener("mouseleave", () => (tip.style.opacity = 0));
      }
    });
    XT19.forEach(([i, l]) => { const t = svgEl("text", { x: m.l + (i + 0.5) * bw, y: H - 4, "text-anchor": "middle", "font-size": 10, fill: "#8a949c" }, svg); t.textContent = l; });
  }

  /** 요일별 하루 평균 승차+하차 (월~일은 공휴일 제외, 마지막 칸은 공휴일 등) */
  function dowBars(el, d7) {
    el.innerHTML = "";
    const names = ["월", "화", "수", "목", "금", "토", "일", "공휴일 등"], cols = [WD, WD, WD, WD, WD, WE, WE, "#9aa4ac"];
    const Wd = Math.max(el.clientWidth, 260), H = 100, m = { t: 16, b: 16 };
    const vals = d7.map((v) => v || 0), mx = Math.max(...vals, 1), bw = Wd / 8;
    const svg = svgEl("svg", { viewBox: `0 0 ${Wd} ${H}`, width: "100%", height: H }); el.appendChild(svg);
    const tip = document.createElement("div"); tip.className = "tip"; el.appendChild(tip);
    const real = vals.slice(0, 7), hiK = real.indexOf(Math.max(...real)), loK = real.indexOf(Math.min(...real));
    vals.forEach((v, i) => {
      const h = ((H - m.t - m.b) * v) / mx, X = i * bw;
      svgEl("rect", { x: X + bw * 0.2, y: H - m.b - h, width: bw * 0.6, height: Math.max(h, v ? 1 : 0), rx: 3, fill: cols[i] }, svg);
      const t = svgEl("text", { x: X + bw / 2, y: H - 4, "text-anchor": "middle", "font-size": 10, fill: "#4a5661" }, svg); t.textContent = names[i];
      if (i === hiK || i === loK) { const l = svgEl("text", { x: X + bw / 2, y: H - m.b - h - 4, "text-anchor": "middle", "font-size": 10, "font-weight": 800, fill: "#16202b" }, svg); l.textContent = man(v); }
      const hit = svgEl("rect", { x: X, y: 0, width: bw, height: H, fill: "transparent" }, svg);
      hit.addEventListener("mousemove", (ev) => { tip.innerHTML = `<b>${names[i]}${i < 7 ? "요일 (공휴일 제외)" : " (공휴일·근로자의 날)"}</b><div>하루 평균 승차+하차<span>${d7[i] == null ? "기록 없음" : fmt(v) + "명"}</span></div>`; tipAt(tip, el, ev, 200); });
      hit.addEventListener("mouseleave", () => (tip.style.opacity = 0));
    });
  }

  /** 승차·하차 하루 평균, 평일(파랑) / 주말(주황) 나란히 */
  function pairBars(el, wd, we) {
    el.innerHTML = "";
    const lg = document.createElement("div"); lg.className = "legend-line";
    lg.innerHTML = `<span><i class="sw" style="background:${WD}"></i>평일</span><span><i class="sw" style="background:${WE}"></i>주말</span>`;
    el.appendChild(lg);
    const Wd = Math.max(el.clientWidth, 260), H = 120, m = { t: 18, b: 18 }, mx = Math.max(...wd, ...we, 1);
    const svg = svgEl("svg", { viewBox: `0 0 ${Wd} ${H}`, width: "100%", height: H }); el.appendChild(svg);
    const gw = Wd / 2, bw = Math.min(56, gw * 0.32);
    ["승차", "하차"].forEach((name, g) => {
      [[wd[g], WD], [we[g], WE]].forEach(([v, c], k) => {
        const h = ((H - m.t - m.b) * v) / mx, x = g * gw + gw / 2 + (k ? 2 : -bw - 2);
        svgEl("rect", { x, y: H - m.b - h, width: bw, height: Math.max(h, 1), rx: 3, fill: c }, svg);
        const t = svgEl("text", { x: x + bw / 2, y: H - m.b - h - 4, "text-anchor": "middle", "font-size": 10.5, "font-weight": 700, fill: "#16202b" }, svg); t.textContent = cnt(v);
      });
      const t = svgEl("text", { x: g * gw + gw / 2, y: H - 4, "text-anchor": "middle", "font-size": 11, fill: "#4a5661" }, svg); t.textContent = name;
    });
  }

  /** 해마다 주말 ÷ 평일 (1배 기준선). 점을 누르면 그 해로 */
  function ratioTrend(el, id) {
    el.innerHTML = "";
    const pts = WY.map((y) => ({ y, q: wQ(id, y) }));
    const ok = pts.filter((p) => p.q != null);
    if (!ok.length) { el.innerHTML = `<p class="empty">비교할 수 있는 해가 없습니다.</p>`; return; }
    const Wd = Math.max(el.clientWidth, 260), H = 110, m = { l: 34, r: 8, t: 10, b: 18 };
    const lo = Math.min(0.9, ...ok.map((p) => p.q)) * 0.95, hi = Math.max(1.1, ...ok.map((p) => p.q)) * 1.05;
    const x = (i) => m.l + ((Wd - m.l - m.r) * (i + 0.5)) / WY.length, y = (v) => m.t + (H - m.t - m.b) * (1 - (v - lo) / (hi - lo));
    const svg = svgEl("svg", { viewBox: `0 0 ${Wd} ${H}`, width: "100%", height: H }); el.appendChild(svg);
    const tip = document.createElement("div"); tip.className = "tip"; el.appendChild(tip);
    svgEl("line", { x1: m.l, x2: Wd - m.r, y1: y(1), y2: y(1), stroke: "#b4bbc0", "stroke-dasharray": "3 3" }, svg);
    const t1 = svgEl("text", { x: m.l - 5, y: y(1) + 3.5, "text-anchor": "end", "font-size": 9.5, fill: "#8a949c" }, svg); t1.textContent = "1배";
    [lo, hi].forEach((v) => { const t = svgEl("text", { x: m.l - 5, y: y(v) + 3.5, "text-anchor": "end", "font-size": 9.5, fill: "#8a949c" }, svg); t.textContent = v.toFixed(1); });
    let path = "", pen = false;
    pts.forEach((p, i) => { if (p.q == null) { pen = false; return; } path += `${pen ? "L" : "M"}${x(i).toFixed(1)},${y(p.q).toFixed(1)}`; pen = true; });
    svgEl("path", { d: path, fill: "none", stroke: "#16202b", "stroke-width": 2, "stroke-linejoin": "round" }, svg);
    const cur = wYear();
    pts.forEach((p, i) => {
      const lab = svgEl("text", { x: x(i), y: H - 4, "text-anchor": "middle", "font-size": 9.5, fill: p.y === cur ? "#16202b" : "#8a949c", "font-weight": p.y === cur ? 800 : 400 }, svg); lab.textContent = String(p.y).slice(2);
      if (p.q == null) return;
      const c = svgEl("circle", { cx: x(i), cy: y(p.q), r: p.y === cur ? 5.5 : 4, fill: DIV[divOf(p.q)].c, stroke: "#fff", "stroke-width": 2 }, svg);
      if (p.y === cur) { const t = svgEl("text", { x: x(i), y: y(p.q) - 9, "text-anchor": "middle", "font-size": 10.5, "font-weight": 800, fill: "#16202b" }, svg); t.textContent = p.q.toFixed(2); }
      const hit = svgEl("circle", { cx: x(i), cy: y(p.q), r: 12, fill: "transparent" }, svg);
      hit.style.cursor = "pointer";
      hit.addEventListener("click", () => setYear(p.y));
      hit.addEventListener("mousemove", (ev) => { tip.innerHTML = `<b>${p.y}년</b><div>주말 ÷ 평일<span>${p.q.toFixed(2)}배</span></div>`; tipAt(tip, el, ev, 150); });
      hit.addEventListener("mouseleave", () => (tip.style.opacity = 0));
    });
  }

  function weekTable(r) {
    const row = (i) => `<tr><td>${BL[i]}</td><td>${fmt(r.wd[i])}</td><td>${fmt(r.wd[NB + i])}</td><td>${fmt(r.we[i])}</td><td>${fmt(r.we[NB + i])}</td></tr>`;
    return `<details class="tblbox"><summary>표로 보기 (명/일)</summary><table class="tbl"><thead><tr><th>시간대</th><th>평일 승차</th><th>평일 하차</th><th>주말 승차</th><th>주말 하차</th></tr></thead>
      <tbody>${BL.map((_, i) => row(i)).join("")}<tr class="sum"><td>합계</td><td>${fmt(sum(r.wd.slice(0, NB)))}</td><td>${fmt(sum(r.wd.slice(NB)))}</td><td>${fmt(sum(r.we.slice(0, NB)))}</td><td>${fmt(sum(r.we.slice(NB)))}</td></tr></tbody></table></details>`;
  }

  function cmodeSeg() {
    return `<div class="ctrl"><div class="seg" id="cmode"><button data-cm="week" class="${S.cmode === "week" ? "on" : ""}">평일 · 주말</button><button data-cm="year" class="${S.cmode === "year" ? "on" : ""}">같은 역, 다른 해</button></div></div>`;
  }

  /** 두 조건 곡선 + 차이 + 요약 (서울 전체 또는 역 하나) */
  function weekCharts(wd, we, unit) {
    const share = unit === "share", tw = sum(wd), te = sum(we);
    const tr = (v, t) => (share ? v.map((x) => x / t) : v);
    curve($("#w-curve"), [
      { label: "평일 승차", v: tr(wd.slice(0, NB), tw), color: WD, w: 2.4 },
      { label: "평일 하차", v: tr(wd.slice(NB), tw), color: WD, dash: "6 4", w: 2.4 },
      { label: "주말 승차", v: tr(we.slice(0, NB), te), color: WE, w: 2.4 },
      { label: "주말 하차", v: tr(we.slice(NB), te), color: WE, dash: "6 4", w: 2.4 },
    ], unit, { h: 200, n: NB, labels: BL, ticks: XT19, bands: BD19, tipNote: share ? "하루 비중" : "하루 평균" });
    diffBars($("#w-diff"), wd, we, unit);
  }
  function weekSummary(wd, we) {
    const tw = sum(wd), te = sum(we), pw = peakOf(wd), pe = peakOf(we);
    const dir = (v, k) => (v[NB + k] > v[k] ? "내리는 사람이 더 많음" : "타는 사람이 더 많음");
    const mw = (sum(wd.slice(1, 4)) + sum(wd.slice(NB + 1, NB + 4))) / tw, me = (sum(we.slice(1, 4)) + sum(we.slice(NB + 1, NB + 4))) / te;
    return `<ul class="sum">
      <li><b>이용량</b> 주말 하루 이용은 평일의 <b>${pct(te / tw, 0)}</b> (평일 ${tw >= 1e5 ? man(tw) : fmt(tw)} → 주말 ${tw >= 1e5 ? man(te) : fmt(te)}명/일)</li>
      <li><b>가장 붐비는 시간</b> 평일 ${BL[pw]} (${dir(wd, pw)}) → 주말 ${BL[pe]} (${dir(we, pe)})</li>
      <li><b>아침 06–09시 비중</b> 평일 ${pct(mw, 0)} → 주말 ${pct(me, 0)} (승차+하차, 하루 합 대비)</li>
      <li><b>시간대 모양 차이</b> ${pct(tvdOf(wd, we), 0)} <span class="muted">(0%면 같은 모양, 100%면 겹치는 시간이 없음)</span></li></ul>`;
  }

  /* ---------------------------------------------------------------- 가설 검정 (data/map/test.js, analysis/pipeline_hypothesis.py) */
  const HT = window.HTEST || null;
  const pp = (x, d = 1) => (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x * 100).toFixed(d) + "%p";
  const pv = (p) => (p == null ? "—" : p < 0.001 ? "< 0.001" : p.toFixed(3));
  const ciTxt = (ci) => (ci ? `[${pp(ci[0])}, ${pp(ci[1])}]` : "—");
  const yrs = () => `${HT.meta.years[0]}–${HT.meta.years[HT.meta.years.length - 1]}`;

  /** 전체 보기: 서울 전체·그룹별·연도별 검정 결과 */
  function testCard() {
    if (!HT) return "";
    const o = HT.overall, m = HT.meta, gs = HT.by_group;
    const big = gs.reduce((a, b) => (b.effect < a.effect ? b : a)), small = gs.reduce((a, b) => (b.effect > a.effect ? b : a));
    const allSig = gs.every((g) => g.p_holm != null && g.p_holm < 0.05);
    const dot = (g) => `<i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${GC[g]};margin-right:4px"></i>`;
    const nw = "white-space:nowrap";
    const n1 = (x) => (x * 100).toFixed(1).replace("-", "−");
    const ciS = (ci) => (ci ? `${n1(ci[0])} ~ ${n1(ci[1])}` : "—");
    const gRows = gs.map((g) => `<tr title="${g.letter} ${g.name}"><td style="${nw}">${dot(g.g)}${g.letter}</td><td>${g.n_stations}</td><td>${pct(g.wd, 0)}</td><td>${pct(g.we, 0)}</td><td style="${nw}"><b>${pp(g.effect)}</b></td><td style="${nw}">${ciS(g.ci)}</td><td style="${nw}">${pv(g.p_holm)}</td></tr>`).join("");
    const yRows = Object.entries(HT.by_year).map(([y, r]) => `<tr><td>${y}</td><td>${r.n_stations}</td><td>${r.n_weeks}</td><td style="${nw}"><b>${pp(r.effect)}</b></td><td style="${nw}">${ciS(r.ci)}</td><td style="${nw}">${r.p == null ? r.reason : pv(r.p)}</td></tr>`).join("");
    return `<h3>가설 검정 <small>학기 중 평일 vs 주말 · ${yrs()}</small></h3>
      <div class="q">${m.question}<p><b>H0</b> ${m.h0}<br><b>H1</b> ${m.h1}<br>하차 비중 = ${m.measure}. 이용 규모가 아니라 ‘언제 내리는가’를 비교합니다.</p></div>
      <div class="kpi"><div>평일 07–10시 하차 비중<b>${pct(o.wd, 1)}</b>학기 중 역·주 평균</div><div>주말 07–10시 하차 비중<b>${pct(o.we, 1)}</b>같은 주의 토·일</div>
        <div>차이 (주말 − 평일)<b class="down">${pp(o.effect)}</b>95% 신뢰구간 ${ciTxt(o.ci)}</div><div>p값 (양측)<b>${pv(o.p)}</b>2주 블록 ${o.n_blocks}개 · 주 ${o.n_weeks}개 · 역 ${m.sample.stations}개</div></div>
      <ul class="sum">
        <li><b>판정</b>p값이 0.05보다 훨씬 작아 H0(차이 없음)를 기각합니다. 주말에는 아침 07–10시에 내리는 사람의 몫이 평일보다 뚜렷하게 작습니다.</li>
        <li><b>크기가 더 중요합니다</b>${allSig ? "여섯 그룹 모두 유의하지만" : "그룹마다"} 줄어드는 폭은 ${big.letter} 그룹 <b>${pp(big.effect)}</b>에서 ${small.letter} 그룹 <b>${pp(small.effect)}</b>까지 ${Math.round(big.effect / small.effect)}배 넘게 다릅니다. 평일 아침에 내리는 사람이 많은 그룹일수록 주말에 그 몫이 크게 사라집니다.</li>
        <li><b>조심할 점</b>평일 아침 하차가 출근·등교 같은 평일 이동과 함께 나타난다는 설명과 맞지만, 개찰구 기록에는 이동 목적이 없어 이 결과만으로 목적을 확인할 수는 없습니다(연관성 ≠ 인과).</li></ul>
      ${(() => {
        const ex = Object.entries(HT.st).filter(([id, r]) => r[0] > 0 && byId[id]).sort((a, b) => b[1][0] - a[1][0]);
        if (!ex.length) return "";
        return `<h3>거꾸로 가는 역 <small>주말 아침 하차 비중이 더 큰 역 · ${ex.length}곳 / ${Object.keys(HT.st).length}곳</small></h3>
          <div class="members">${ex.map(([id, r]) => `<button data-sel="${id}">${badge(byId[id].line)}${byId[id].name}<small>${pp(r[0])}${r[3] != null && r[3] >= 0.05 ? " · p≥0.05" : ""}</small></button>`).join("")}</div>
          <p class="note">대부분의 역과 반대로, 이 역들은 주말 아침에 내리는 사람의 몫이 더 큽니다. 위쪽 역들은 산 입구 가까이에 있다는 공통점이 있지만, 주말 등산객 때문인지는 지역 자료로 따로 확인해야 하는 다음 질문입니다(역별 검정은 보정하지 않은 탐색용).</p>`;
      })()}
      <details class="tblbox" open><summary>패턴 그룹별 (Holm 보정 p)</summary><table class="tbl"><thead><tr><th>그룹</th><th>역</th><th>평일</th><th>주말</th><th>차이</th><th>95% CI (%p)</th><th>p</th></tr></thead><tbody>${gRows}</tbody></table>
        <p class="note">그룹은 해마다 지도 그룹을 따릅니다. 해에 따라 그룹이 바뀐 역은 두 그룹에 모두 세어 ‘역’ 수의 합이 전체보다 큽니다.</p></details>
      <details class="tblbox"><summary>연도별</summary><table class="tbl"><thead><tr><th>연도</th><th>역</th><th>주</th><th>차이</th><th>95% CI (%p)</th><th>p</th></tr></thead><tbody>${yRows}</tbody></table>
        <p class="note">한 해만 보면 블록이 9~10개라 부호 조합을 모두 따진 정확한 p값을 씁니다. 블록 9개일 때 나올 수 있는 가장 작은 p는 2/2⁹ ≈ 0.004이므로, 이 값들은 ‘이 표본 크기로 낼 수 있는 가장 강한 증거’입니다. 세 해 모두 차이의 크기(약 −14%p)가 거의 같습니다.</p></details>
      <details class="tblbox"><summary>어떻게 검정했나</summary><ul class="sum" style="margin-top:6px">
        <li><b>표본</b>학기(${m.semester_months.join("·")}월) 가운데 월~일 7일이 모두 학기 안이고 공휴일·근로자의 날·원자료 오류 날이 없는 ‘완전 주’만 씁니다. 그 해 모든 완전 주에 기록이 있는 역만 남겨, 주마다 같은 역들을 비교합니다.</li>
        <li><b>단위</b>날마다 세면 표본이 수만 개지만 이웃한 날·주는 서로 닮아 독립이 아닙니다. 그래서 역마다 한 주의 Δ(주말 비중 − 평일 비중)를 구해 주별로 평균 내고, 연속한 2주를 한 블록으로 묶어 블록을 검정 단위로 씁니다. 공휴일 주가 사이에 끼어 1주짜리가 된 블록이 ${o.n_single}개 있습니다.</li>
        <li><b>p값과 구간</b>판정은 p값으로 합니다. 신뢰구간은 블록 수가 적을 때 실제보다 좁게 나올 수 있는 근사로, 효과 크기의 범위를 가늠하는 데 씁니다.</li>
        <li><b>부호 뒤집기 검정</b>차이가 없다면(H0) 블록 Δ의 부호는 +든 −든 똑같이 그럴듯합니다. 부호를 뒤집어 만든 평균들 가운데 실제 평균만큼 극단적인 경우의 비율이 p값입니다. 블록이 ${m.method.exact_max_blocks}개 이하면 가능한 부호 조합(2^블록 수)을 모두 따지고, 그보다 많으면 무작위로 ${m.method.resamples.toLocaleString("ko-KR")}번 뒤집습니다. 정규분포를 가정하지 않습니다. 전체 결과의 ‘&lt; 0.001’은 ${m.method.resamples.toLocaleString("ko-KR")}번 중 한 번도 실제만큼 극단적인 평균이 나오지 않았다는 뜻입니다.</li>
        <li><b>신뢰구간</b>블록을 복원 추출해 평균을 다시 구하기를 ${m.method.resamples.toLocaleString("ko-KR")}번 하고 2.5%·97.5% 분위수를 씁니다(블록 bootstrap, seed ${m.method.seed}).</li>
        <li><b>여러 번 검정</b>그룹 ${gs.length}개를 따로 검정하면 우연히 작은 p가 나오기 쉬워 Holm 방법으로 보정했습니다. 블록이 ${m.method.min_blocks}개보다 적으면 p값을 내지 않고 사유를 적습니다.</li>
        <li><b>연도</b>${yrs()}년만 씁니다. 2020·2021년은 비대면 수업으로 학기 중 모습이 달랐습니다.</li></ul></details>`;
  }
  /** 역 하나: 이 역만의 검정 (역이 많아 보정하지 않은 탐색용) */
  function testStation(id) {
    const r = HT && HT.st[id];
    if (!r) return "";
    const [e, lo, hi, p, nw, nb] = r;
    return `<h3>이 역의 가설 검정 <small>학기 중 07–10시 하차 비중 · ${yrs()}</small></h3>
      <ul class="sum"><li><b>주말 − 평일</b><b class="${e < 0 ? "down" : "up"}" style="display:inline;font-size:15px">${pp(e)}</b> · 95% CI ${lo == null ? "—" : ciTxt([lo, hi])} · p ${p == null ? "미산출" : pv(p)} <span class="muted">(완전 주 ${nw}개 · 2주 블록 ${nb}개)</span></li></ul>
      <p class="note">서울 전체 차이는 ${pp(HT.overall.effect)}입니다. 역 ${Object.keys(HT.st).length}개를 하나씩 검정한 탐색용 결과라 여러 번 검정에 따른 보정을 하지 않았습니다. 방법은 ‘전체 보기’의 가설 검정에 있습니다.</p>`;
  }

  function renderWeek() {
    const box = $("#station");
    if (!WK) { box.innerHTML = cmodeSeg() + `<p class="empty">평일·주말 자료(data/map/week.js)를 읽지 못했습니다.</p>`; return; }
    const wy = wYear(), Y = WK.years[wy], R = WK.meta.rules, share = S.unit === "share";
    const yNote = wy !== S.year ? `<p class="note warn">일별 자료는 ${WY[0]}~${WY[WY.length - 1]}년만 있어 <b>${wy}년</b>으로 보여 줍니다.</p>` : "";
    const unitSeg = `<div class="seg" id="wunit"><button data-u="count" class="${share ? "" : "on"}">인원</button><button data-u="share" class="${share ? "on" : ""}">비중</button></div>`;
    const charts = `<h3>두 조건의 승차·하차 <small>색 = 조건 · 실선 승차 / 점선 하차</small></h3><div class="ctrl">${unitSeg}</div><div class="chart" id="w-curve"></div>
      <h3>차이: 주말 − 평일 <small>${share ? "하루 비중 차이 (%p)" : "인원 차이 (명/일)"}</small></h3><div class="chart" id="w-diff"></div>`;
    const def = `<p class="note">평일 = ${R.weekday} (${Y.days[0]}일), 주말 = ${R.weekend} (${Y.days[1]}일). 공휴일 등 ${Y.days[2]}일은 따로 셉니다. 자료: 서울교통공사 일별 시간대별 승하차(1~8호선, ${WY[0]}–${WY[WY.length - 1]}).</p>`;
    const head = `<div class="ey">04 · 패턴 비교</div><h2>같은 역도 매일 다를까?</h2>${cmodeSeg()}${yNote}`;
    const bind = () => { $("#wunit").onclick = (e) => { const b = e.target.closest("[data-u]"); if (b) { S.unit = b.dataset.u; renderWeek(); } }; };

    if (!S.sid) {
      const sw = Y.sys.wd, se = Y.sys.we;
      const rows = Object.entries(Y.st).filter(([id, r]) => usable(r) && byId[id]).map(([id, r]) => ({ id, q: wRatio(r), d: tvdOf(r.wd, r.we) }));
      const rows9 = Object.keys(Y.st9 || {}).filter((id) => byId[id] && wQ(id, wy) != null).map((id) => ({ id, q: wQ(id, wy) }));
      const all = rows.concat(rows9);
      const lo = [...all].sort((a, b) => a.q - b.q).slice(0, 6), hi = [...all].sort((a, b) => b.q - a.q).slice(0, 6), sh = [...rows].sort((a, b) => b.d - a.d).slice(0, 6);
      const li = (arr, f) => `<div class="members">${arr.map((r) => `<button data-sel="${r.id}">${badge(byId[r.id].line)}${byId[r.id].name}<small>${f(r)}</small></button>`).join("")}</div>`;
      box.innerHTML = head + `<p>같은 역의 평일과 주말 하루 평균을 같은 축에 놓았습니다. 날 수가 다르므로 합계가 아니라 <b>인원/일</b>로 비교합니다. 역을 고르면 그 역의 두 조건을 봅니다.</p>
        <div class="kpi"><div>평일 하루 평균 (서울 1~8호선)<b>${man(sum(sw))} 명</b>${Y.days[0]}일</div><div>주말 하루 평균<b>${man(sum(se))} 명</b>${Y.days[1]}일</div>
        <div>주말 ÷ 평일<b>${(sum(se) / sum(sw)).toFixed(2)}배</b></div><div>비교한 역<b>${all.length}개</b>9호선 ${rows9.length}개는 하루 합계</div></div>
        ${charts}${weekSummary(sw, se)}${testCard()}
        <h3>주말에 가장 많이 줄어드는 역 <small>주말 ÷ 평일</small></h3>${li(lo, (r) => r.q.toFixed(2) + "배")}
        <h3>주말 ÷ 평일이 가장 큰 역</h3>${li(hi, (r) => r.q.toFixed(2) + "배")}
        <h3>하루 모양이 가장 많이 달라지는 역 <small>시간대 모양 차이 · 1~8호선</small></h3>${li(sh, (r) => pct(r.d, 0))}
        <p class="note">지도 점 색은 ${wy}년 주말 ÷ 평일 하루 이용입니다(1배 = 회색). 곡선과 차이 막대는 시간대별 자료가 있는 1~8호선 합입니다. 9호선은 날짜별 하루 합계(서울시 OA-12914)만 있어 이용량 비율과 목록에만 넣었습니다.</p>${def}`;
      weekCharts(sw, se, S.unit); bind(); return;
    }

    const s = byId[S.sid], r = wRec(S.sid, wy);
    const sthead = `<div class="sthead">${badge(s.line)}<h2>${s.name}</h2><button class="auxbtn r" data-clear>전체 보기</button></div>`;
    if (s.line === 9) {
      const d = (Y.st9 || {})[S.sid];
      if (!d || !d.wd || !d.we) { box.innerHTML = head + sthead + `<p class="empty">${wy}년에는 이 역의 날짜별 기록이 없습니다 (개통 전일 수 있음). 아래 연도 막대에서 다른 해를 눌러 보세요.</p>`; return; }
      const tw = sum(d.wd), te = sum(d.we), q9 = te / tw, few = d.few && d.few.length;
      box.innerHTML = head + sthead + `
        <p class="note warn">9호선은 날짜별 <b>하루 합계</b>만 공개되어 있습니다(서울시 OA-12914). 그래서 평일·주말의 하루 이용량만 비교하고, 시간대 모양과 가까운 그룹은 볼 수 없습니다.</p>
        ${few ? `<p class="note">관측일이 적어 참고만 하세요 (평일 ${d.n[0]}일 · 주말 ${d.n[1]}일).</p>` : ""}
        <div class="kpi"><div>평일 하루 평균<b>${fmt(tw)}명</b>${d.n[0]}일 관측</div><div>주말 하루 평균<b>${fmt(te)}명</b>${d.n[1]}일 관측</div>
        <div>주말 ÷ 평일<b class="${q9 < 1 ? "down" : "up"}">${q9.toFixed(2)}배</b>${q9 < 1 ? "주말에 " + pct(1 - q9, 0) + " 적음" : "주말에 " + pct(q9 - 1, 0) + " 많음"}</div><div>공휴일 등<b>${d.n[2]}일</b>평균에서 뺌</div></div>
        <h3>승차·하차 하루 평균 <small>${wy}년 · 평일 / 주말</small></h3><div class="chart" id="w-pair"></div>
        <h3>요일별 하루 평균 승차+하차 <small>${wy}년</small></h3><div class="chart" id="w-dow"></div>
        <h3>해마다 주말 ÷ 평일 <small>점을 누르면 그 해로 이동</small></h3><div class="chart" id="w-trend"></div>
        <div class="q">이 역의 하루 24시간 모양은 어떨까?<p>시간대 모양은 월 합계 자료(평일·주말이 섞임)로 탐험 화면에서 볼 수 있습니다.</p>
          <div class="acts"><button data-go="explore">탐험 화면에서 보기</button><button data-cm="year">같은 역, 다른 해</button></div></div>
        <p class="note">평일 = ${R.weekday}, 주말 = ${R.weekend}. 자료: 서울시 OA-12914 날짜별 하루 승하차 합계(9호선, ${WY[0]}–${WY[WY.length - 1]}). 월별로 더하면 지도에 쓴 월 자료와 같습니다.</p>`;
      pairBars($("#w-pair"), d.wd, d.we);
      dowBars($("#w-dow"), d.dow);
      ratioTrend($("#w-trend"), S.sid);
      return;
    }
    if (!r || !usable(r)) {
      const why = !r ? (Y.allzero.includes(S.sid) ? `${wy}년 파일에는 이 역의 승하차가 모두 0으로 기록되어 있습니다. 같은 역을 다른 호선 쪽에 모아 집계한 것으로 보입니다.` : `${wy}년에는 이 역 기록이 없습니다 (개통 전일 수 있음).`)
        : r.x ? "승차 또는 하차 한쪽만 기록되어 비교하지 않습니다 (환승역을 한쪽 호선으로만 집계한 것으로 보임)."
        : `관측일이 부족합니다 (평일 ${r.n[0]}일 · 주말 ${r.n[1]}일, 기준 평일 ${R.min_wd}일 · 주말 ${R.min_we}일 이상).`;
      box.innerHTML = head + sthead + `<p class="empty">${why} 아래 연도 막대에서 다른 해를 눌러 보세요.</p>`;
      return;
    }
    const tw = sum(r.wd), te = sum(r.we), q = te / tw;
    const gchip = (key, name) => {
      const g = r["g" + key]; if (!g) return "";
      return `<div class="grow"><span class="muted">${name}</span><button class="gchip" style="--g:${GC[g[0]]}" data-group="${g[0]}"><i></i>${G[g[0]].letter} ${G[g[0]].name}</button><small class="muted">일치도 ${pct(g[1], 0)}${g[2] > 0.9 ? " · 경계에 가까움" : ""}</small></div>`;
    };
    const same = r.gwd && r.gwe && r.gwd[0] === r.gwe[0];
    const unsure = (r.gwd && r.gwd[2] > 0.9) || (r.gwe && r.gwe[2] > 0.9);
    const mOffW = sum(r.wd.slice(NB + 1, NB + 4)), mOffE = sum(r.we.slice(NB + 1, NB + 4));
    box.innerHTML = head + sthead + `
      <div class="kpi"><div>평일 하루 평균<b>${fmt(tw)}명</b>${r.n[0]}일 관측</div><div>주말 하루 평균<b>${fmt(te)}명</b>${r.n[1]}일 관측</div>
      <div>주말 ÷ 평일<b class="${q < 1 ? "down" : "up"}">${q.toFixed(2)}배</b>${q < 1 ? "주말에 " + pct(1 - q, 0) + " 적음" : "주말에 " + pct(q - 1, 0) + " 많음"}</div><div>공휴일 등<b>${r.n[2]}일</b>평균에서 뺌</div></div>
      ${charts}${weekTable(r)}
      <h3>변화 요약</h3>${weekSummary(r.wd, r.we)}
      <h3>가까운 그룹 <small>지도와 같은 기준 중심</small></h3>${gchip("wd", "평일")}${gchip("we", "주말")}
      <p class="note">${same ? "평일과 주말 모두 같은 그룹에 가장 가깝습니다." : "평일과 주말에 가장 가까운 그룹이 다릅니다."}${unsure ? " 한쪽이 두 그룹 경계에 가까워 이 판정은 불확실합니다." : ""} 그룹 중심(24시간)을 이 자료의 19칸에 맞춰 합친 뒤 비교했습니다. 그룹이 달라도 지역의 실제 성격이 바뀌었다는 뜻은 아닙니다.</p>
      ${testStation(S.sid)}
      <h3>요일별 하루 평균 승차+하차 <small>${wy}년</small></h3><div class="chart" id="w-dow"></div>
      <h3>해마다 주말 ÷ 평일 <small>점을 누르면 그 해로 이동</small></h3><div class="chart" id="w-trend"></div>
      <div class="q">주말에도 아침(06–09시)에 내리는 사람이 많을까?
        <p id="ans" hidden>06–09시 하차는 평일 <b>${fmt(mOffW)}명</b> → 주말 <b>${fmt(mOffE)}명</b>/일로 평일의 ${pct(mOffE / Math.max(mOffW, 1), 0)}입니다. 이 차이만으로 방문 목적을 단정하지는 않습니다.</p>
        <div class="acts"><button class="p" id="ansBtn">데이터로 확인하기</button><button data-cm="year">같은 역, 다른 해</button><button data-go="explore">탐험 화면에서 보기</button></div></div>
      ${def}`;
    weekCharts(r.wd, r.we, S.unit);
    dowBars($("#w-dow"), r.dow);
    ratioTrend($("#w-trend"), S.sid);
    bind();
    $("#ansBtn").onclick = () => { const a = $("#ans"); a.hidden = !a.hidden; $("#ansBtn").textContent = a.hidden ? "데이터로 확인하기" : "답 숨기기"; };
  }

  /* ---------------------------------------------------------------- 역 성격 (팀 메모의 다섯 성격, analysis/pipeline_type.py와 같은 규칙) */
  const TY = window.TYPE || null;
  // 패턴 그룹 색(GC)과 겹치지 않게 고른 색: 교차표에서 같은 색이 같은 뜻으로 읽히지 않도록
  const TCOL = { univ: "#c2408f", shop: "#8a5a3c", biz: "#0e8fa8", home: "#3d9140", xfer: "#7f8f14", mix: "#9aa4ac" };
  const TNAME = TY ? Object.fromEntries(TY.meta.types.map((t) => [t.key, t.name])) : {};
  S.T = TY ? { ...TY.meta.defaults } : {};
  let tCache = {};
  const typeMode = () => !!TY && !!WK && S.view === "types" && !S.playing;
  const sl = (v, a, b) => sum(v.slice(a, b));
  /** 평일·주말 하루 평균(19칸 × 승차·하차)에서 지표 만들기 */
  function tInd(r) {
    const on = r.wd.slice(0, NB), off = r.wd.slice(NB), won = r.we.slice(0, NB), woff = r.we.slice(NB), T = S.T;
    const c1 = (sl(off, 2, 4) - sl(on, 2, 4)) / Math.max(sl(off, 2, 4) + sl(on, 2, 4), 1);      // 07–09시
    const c2 = (sl(on, 13, 15) - sl(off, 13, 15)) / Math.max(sl(on, 13, 15) + sl(off, 13, 15), 1); // 18–20시
    const lb = T.lateHour - 5, ab = T.amHour - 5;
    return { c: (c1 + c2) / 2, c1, c2, late: sl(on, lb, NB) / sum(on), wlate: sl(won, lb, NB) / sum(won), wr: sum(r.we) / sum(r.wd),
      swr: sum(woff) / sum(off), wam: sl(won, 0, ab) / sum(won), imb: on.reduce((a, v, i) => a + Math.abs(v - off[i]), 0) / sum(r.wd), t: sum(r.wd), te: sum(r.we) };
  }
  const tLines = (id, y) => { const s = byId[id], n = (TY.meta.alias || {})[s.name] || s.name; return (TY.lines[n] || []).filter((l) => l[1] <= y).map((l) => l[0]); };
  /** 조건 목록: 성격마다 [이름, 값, 기준, 충족] */
  function tRules(i, vac, nl) {
    const T = S.T, f2 = (v) => v.toFixed(2), p0 = (v) => pct(v, 0);
    return {
      univ: [["방학 ÷ 학기 평일 이용", vac == null ? "자료 부족" : f2(vac) + "배", "≤ " + f2(T.vac), vac != null && vac <= T.vac], ["주말 ÷ 평일 이용", f2(i.wr) + "배", "≤ " + f2(T.uwr), i.wr <= T.uwr]],
      shop: [[`평일 ${T.lateHour}시 이후 승차 비중`, p0(i.late), "≥ " + p0(T.late), i.late >= T.late], [`주말 ${T.lateHour}시 이후 승차 비중`, p0(i.wlate), "≥ " + p0(T.wlate), i.wlate >= T.wlate], ["주말 하차 ÷ 평일 하차", f2(i.swr) + "배", "≥ " + f2(T.swr), i.swr >= T.swr]],
      biz: [["출퇴근 방향 지수 (+ 출근 하차·퇴근 승차)", (i.c > 0 ? "+" : "") + f2(i.c), "≥ +" + f2(T.c), i.c >= T.c]],
      home: [["출퇴근 방향 지수 (− 출근 승차·퇴근 하차)", (i.c > 0 ? "+" : "") + f2(i.c), "≤ −" + f2(T.c), i.c <= -T.c], [`주말 ${T.amHour}시 이전 승차 비중`, p0(i.wam), "≥ " + p0(T.wam), i.wam >= T.wam]],
      xfer: [["호선 수", nl + "개", "≥ 2개", nl >= 2], ["시간대별 승하차 불균형", pct(i.imb), "≤ " + pct(T.imb), i.imb <= T.imb]],
    };
  }
  const TORDER = ["univ", "shop", "biz", "home", "xfer"];
  function tClass(id, y) {
    if (!TY) return null;
    const key = y + id; if (key in tCache) return tCache[key];
    const r = wRec(id, y); let out = null;
    if (usable(r) && sum(r.we) > 0) {
      const i = tInd(r), vac = (TY.vac[y] || {})[id], ln = tLines(id, y), rules = tRules(i, vac == null ? null : vac, ln.length);
      const hit = TORDER.filter((k) => rules[k].every((c) => c[3]));
      out = { i, vac, ln, rules, hit: hit.length ? hit : ["mix"] };
    }
    return (tCache[key] = out);
  }
  function tCounts(y) {
    const main = {}, any = {}; let na = 0;
    TY.meta.types.forEach((t) => { main[t.key] = 0; any[t.key] = 0; });
    Object.keys(M.years[y].st).forEach((id) => { const c = tClass(id, y); if (!c) { na++; return; } main[c.hit[0]]++; c.hit.forEach((k) => any[k]++); });
    return { main, any, na };
  }
  function tChips(id, y, keep) {
    const c = tClass(id, y); if (!c) return "";
    return c.hit.map((k, n) => `<button class="tchip${n ? " sub" : ""}" style="--g:${TCOL[k]}" data-type="${k}"${keep ? " data-keep" : ""}><i></i>${TNAME[k]}</button>`).join("");
  }
  const TDESC = () => { const T = S.T; return {
    univ: `방학(1·2·7·8월) 평일 이용이 학기의 ${pct(T.vac, 0)} 이하 + 주말이 평일의 ${pct(T.uwr, 0)} 이하`,
    shop: `${T.lateHour}시 이후 승차가 평일 ${pct(T.late, 0)}·주말 ${pct(T.wlate, 0)} 이상 + 주말 하차가 평일의 ${pct(T.swr, 0)} 이상`,
    biz: `출근시간(07–09) 하차·퇴근시간(18–20) 승차가 많음 (방향 지수 +${T.c.toFixed(2)} 이상)`,
    home: `회사가와 반대 (방향 지수 −${T.c.toFixed(2)} 이하) + 주말 ${T.amHour}시 이전 승차 ${pct(T.wam, 0)} 이상`,
    xfer: `호선 2개 이상 + 시간대별 승차·하차가 비슷함 (불균형 ${pct(T.imb, 0)} 이하)`,
    mix: "위 기준 어디에도 들지 않음",
  }; };

  /** 시간대별 붐빔: 평일 승차+하차를 이 역의 가장 붐비는 시간과 견준 막대 */
  function crowdBars(el, wd) {
    el.innerHTML = "";
    const v = wd.slice(0, NB).map((x, i) => x + wd[NB + i]), mx = Math.max(...v, 1);
    const LV = [[0.75, "#c2382f", "매우 붐빔"], [0.5, "#e5763a", "붐빔"], [0.25, "#e8c15a", "보통"], [0, "#b9d8d3", "여유"]];
    const lv = (x) => LV.find((l) => x / mx >= l[0]);
    const lg = document.createElement("div"); lg.className = "legend-line";
    lg.innerHTML = LV.map((l) => `<span><i class="sw" style="background:${l[1]}"></i>${l[2]}</span>`).join("");
    el.appendChild(lg);
    const Wd = Math.max(el.clientWidth, 260), H = 110, m = { l: 4, t: 14, b: 18 }, bw = (Wd - m.l * 2) / NB;
    const svg = svgEl("svg", { viewBox: `0 0 ${Wd} ${H}`, width: "100%", height: H }); el.appendChild(svg);
    const tip = document.createElement("div"); tip.className = "tip"; el.appendChild(tip);
    const pk = v.indexOf(mx);
    v.forEach((x, i) => {
      const h = ((H - m.t - m.b) * x) / mx, X = m.l + i * bw, l = lv(x);
      svgEl("rect", { x: X + 1, y: H - m.b - h, width: Math.max(bw - 2, 1), height: Math.max(h, 1), rx: 2, fill: l[1] }, svg);
      if (i === pk) { const t = svgEl("text", { x: X + bw / 2, y: H - m.b - h - 3, "text-anchor": "middle", "font-size": 10, "font-weight": 800, fill: "#16202b" }, svg); t.textContent = cnt(x); }
      const hit = svgEl("rect", { x: X, y: 0, width: bw, height: H, fill: "transparent" }, svg);
      hit.addEventListener("mousemove", (ev) => { tip.innerHTML = `<b>${BL[i]} · ${l[2]}</b><div>승차<span>${fmt(wd[i])}명</span></div><div>하차<span>${fmt(wd[NB + i])}명</span></div><div>가장 붐비는 시간의<span>${pct(x / mx, 0)}</span></div>`; tipAt(tip, el, ev); });
      hit.addEventListener("mouseleave", () => (tip.style.opacity = 0));
    });
    XT19.forEach(([i, l]) => { const t = svgEl("text", { x: m.l + (i + 0.5) * bw, y: H - 4, "text-anchor": "middle", "font-size": 10, fill: "#8a949c" }, svg); t.textContent = l; });
  }

  const TUNE = [
    ["biz", "회사가 · 주거지역", [["c", "출퇴근 방향 지수 기준 (±)", 0.1, 0.7, 0.05, (v) => "±" + v.toFixed(2)], ["wam", "주거: 주말 오전 승차 비중", 0.3, 0.6, 0.01, (v) => pct(v, 0)], ["amHour", "주거: ‘오전’ 끝나는 시각", 12, 16, 1, (v) => v + "시 이전"]]],
    ["shop", "상권·번화가", [["lateHour", "‘늦은 시간’ 시작 시각", 18, 22, 1, (v) => v + "시 이후"], ["late", "평일 늦은 시간 승차 비중", 0.05, 0.35, 0.01, (v) => pct(v, 0)], ["wlate", "주말 늦은 시간 승차 비중", 0.05, 0.35, 0.01, (v) => pct(v, 0)], ["swr", "주말 하차 ÷ 평일 하차", 0.4, 1.2, 0.05, (v) => v.toFixed(2) + "배"]]],
    ["univ", "대학가", [["vac", "방학 ÷ 학기 평일 이용", 0.6, 1, 0.01, (v) => v.toFixed(2) + "배"], ["uwr", "주말 ÷ 평일 이용", 0.4, 1.2, 0.05, (v) => v.toFixed(2) + "배"]]],
    ["xfer", "환승지역", [["imb", "시간대별 승하차 불균형", 0.05, 0.5, 0.01, (v) => pct(v, 0)]]],
  ];
  // 지표 분포: 그 해 분류한 역들의 값 막대그래프 + 기준선. dir: 1 = 이상, -1 = 이하, 0 = ± 양쪽
  const THIST = { c: ["c", 0, "biz"], wam: ["wam", 1, "home"], late: ["late", 1, "shop"], wlate: ["wlate", 1, "shop"], swr: ["swr", 1, "shop"], vac: ["vac", -1, "univ"], uwr: ["wr", -1, "univ"], imb: ["imb", -1, "xfer"] };
  function tHist(key, y) {
    const h = THIST[key]; if (!h) return "";
    const T = S.T[key], vals = [];
    Object.keys(M.years[y].st).forEach((id) => { const c = tClass(id, y); if (!c) return; const v = h[0] === "vac" ? c.vac : c.i[h[0]]; if (v != null && isFinite(v)) vals.push(v); });
    if (!vals.length) return "";
    const lo = h[1] === 0 ? -1 : Math.min(...vals, T), hi = h[1] === 0 ? 1 : Math.max(...vals, T), NBN = 36, W = 300, H = 46, bw = W / NBN;
    const bins = new Array(NBN).fill(0), bi = (v) => Math.max(0, Math.min(NBN - 1, Math.floor(((v - lo) / (hi - lo || 1)) * NBN)));
    vals.forEach((v) => bins[bi(v)]++);
    const ok = (v) => (h[1] === 1 ? v >= T : h[1] === -1 ? v <= T : Math.abs(v) >= T), mx = Math.max(...bins), x = (v) => ((v - lo) / (hi - lo || 1)) * W;
    const col = (k) => { const mid = lo + ((k + 0.5) / NBN) * (hi - lo); return !ok(mid) ? "#d5dade" : h[1] === 0 ? TCOL[mid > 0 ? "biz" : "home"] : TCOL[h[2]]; };
    const line = (v) => `<line x1="${x(v)}" x2="${x(v)}" y1="0" y2="${H - 10}" stroke="#16202b" stroke-width="1.5" vector-effect="non-scaling-stroke"/>`;
    const n = vals.filter(ok).length, f = (v) => (Math.abs(hi - lo) > 3 ? v.toFixed(0) : v.toFixed(2));
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" preserveAspectRatio="none">${bins.map((b, k) => (b ? `<rect x="${k * bw + 0.5}" y="${H - 10 - (b / mx) * (H - 12)}" width="${bw - 1}" height="${(b / mx) * (H - 12)}" fill="${col(k)}"/>` : "")).join("")}${h[1] === 0 ? line(T) + line(-T) : line(T)}<line x1="0" x2="${W}" y1="${H - 10}" y2="${H - 10}" stroke="#c9d0d5" vector-effect="non-scaling-stroke"/></svg>
      <div style="display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);margin-top:-8px"><span>${f(lo)}</span><span>이 조건 충족 ${n} / ${vals.length}곳</span><span>${f(hi)}</span></div>`;
  }
  function tCards(y) {
    const cn = tCounts(y), D = TDESC();
    return TY.meta.types.map((t) => `<button class="tcard${S.type === t.key ? " on" : ""}" style="--g:${TCOL[t.key]}" data-type="${t.key}"><i></i><strong>${t.name}</strong><span class="n">${cn.main[t.key]}</span><small>${D[t.key]}${cn.any[t.key] > cn.main[t.key] ? ` · 함께 해당 포함 ${cn.any[t.key]}곳` : ""}</small></button>`).join("");
  }
  function tMembers(y) {
    if (!S.type) return "";
    const mem = Object.keys(M.years[y].st).map((id) => [id, tClass(id, y)]).filter(([, c]) => c && c.hit.includes(S.type)).sort((a, b) => b[1].i.t - a[1].i.t);
    return `<h3>${TNAME[S.type]} ${mem.length}곳 <small>평일 이용 많은 순 · 옅은 글씨 = 대표 성격이 다른 역</small><button class="auxbtn r" data-type="${S.type}">전체 보기</button></h3>
      <div class="members">${mem.map(([id, c]) => `<button data-sel="${id}" ${c.hit[0] !== S.type ? 'style="opacity:.6"' : ""}>${badge(byId[id].line)}${byId[id].name}<small>${c.hit[0] !== S.type ? TNAME[c.hit[0]] : man(c.i.t)}</small></button>`).join("")}</div>`;
  }
  /** 규칙 성격(대표) × 데이터 패턴 그룹 교차표. 성격마다 가장 많이 속한 그룹(mode)과 거기서 벗어난 역(off)을 함께 돌려준다. */
  function tCross(y) {
    const Y = M.years[y], cells = {}, mode = {}, off = [];
    TY.meta.types.forEach((t) => (cells[t.key] = G.map(() => [])));
    Object.keys(Y.st).forEach((id) => { const c = tClass(id, y), d = Y.st[id]; if (c && d.g >= 0) cells[c.hit[0]][d.g].push(id); });
    TY.meta.types.forEach((t) => {
      const n = cells[t.key].map((a) => a.length), tot = sum(n);
      if (!tot || t.key === "mix") return;
      const m = n.indexOf(Math.max(...n)); mode[t.key] = m;
      cells[t.key].forEach((a, g) => { if (g !== m) a.forEach((id) => off.push([id, t.key, g])); });
    });
    off.sort((a, b) => tClass(b[0], y).i.t - tClass(a[0], y).i.t);
    return { cells, mode, off };
  }
  function renderTypes() {
    const box = $("#typeBox");
    if (!TY || !WK) { box.innerHTML = `<p class="empty">역 성격 자료(data/map/type.js, week.js)를 읽지 못했습니다.</p>`; return; }
    const y = wYear();
    const yNote = (y !== S.year ? `<p class="note warn">평일·주말을 나눈 일별 자료는 ${WY[0]}~${WY[WY.length - 1]}년만 있어 <b>${y}년</b>으로 보여 줍니다.</p>` : "") +
      (y === 2020 || y === 2021 ? `<p class="note warn">${y}년은 코로나19로 달마다 이용량이 크게 달라, 방학 ÷ 학기 비교(대학가 판단)를 믿기 어렵습니다.</p>` : "");
    const head = `<div class="ey">05 · 발견한 이야기 › 규칙 vs 데이터 <button class="auxbtn" data-go="stories" style="margin-left:6px">← 이야기로</button></div>`;
    if (S.sid) {
      const s = byId[S.sid], c = tClass(S.sid, y), r = wRec(S.sid, y);
      const sthead = `<div class="sthead">${badge(s.line)}<h2>${s.name}</h2>${tChips(S.sid, y, true)}<button class="auxbtn r" data-clear>전체 보기</button></div>`;
      if (!c) {
        box.innerHTML = head + sthead + yNote + `<p class="empty">${s.line === 9 ? "9호선은 날짜별 자료에 시간대가 없어(하루 합계만 공개) 성격을 분류하지 않았습니다." : `${y}년에는 이 역을 분류할 수 없습니다 (기록 없음·모두 0·승하차 한쪽만 기록·관측일 부족).`}</p>
          <div class="q"><div class="acts"><button data-go="explore">탐험 화면에서 하루 곡선 보기</button><button data-go="compare" data-cm="week">평일·주말 비교</button></div></div>`;
        return;
      }
      const i = c.i;
      const ev = TORDER.map((k) => { const ok = c.rules[k].every((x) => x[3]);
        return `<tr class="hd"><td colspan="3"><span class="tchip${ok ? "" : " sub"}" style="--g:${ok ? TCOL[k] : "#b4bbc0"}"><i></i>${TNAME[k]}</span></td><td class="${ok ? "ok" : "no"}">${ok ? "해당" : "—"}</td></tr>` +
          c.rules[k].map((x) => `<tr><td>${x[0]}</td><td><b>${x[1]}</b></td><td class="muted">${x[2]}</td><td class="${x[3] ? "ok" : "no"}">${x[3] ? "✓" : "✗"}</td></tr>`).join(""); }).join("");
      const dg = (M.years[y].st[S.sid] || {}).g, gtxt = dg != null && dg >= 0 ? ` 데이터가 묶은 패턴 그룹은 <button class="tchip" style="--g:${GC[dg]}" data-group="${dg}"><i></i>${G[dg].letter} ${G[dg].name}</button>입니다.` : "";
      const lead = (c.hit[0] === "mix" ? "미리 정한 규칙 어디에도 들지 않아 <b>혼합</b>입니다." :
        `미리 정한 규칙으로는 <b style="color:${TCOL[c.hit[0]]}">${TNAME[c.hit[0]]}</b>에 해당합니다.${c.hit.length > 1 ? ` ${c.hit.slice(1).map((k) => TNAME[k]).join(", ")} 규칙에도 함께 해당합니다.` : ""}`) + gtxt;
      box.innerHTML = head + sthead + yNote + `<p>${lead}</p>
        <div class="kpi"><div>평일 하루 이용자 (승차+하차)<b>${fmt(i.t)}명</b>승차 ${fmt(sum(r.wd.slice(0, NB)))} · 하차 ${fmt(sum(r.wd.slice(NB)))}</div><div>주말 하루 이용자<b>${fmt(i.te)}명</b>평일의 ${pct(i.wr, 0)}</div>
        <div>호선<b>${Math.max(c.ln.length, 1)}개</b>${c.ln.length ? c.ln.join(" · ") : s.line + "호선"}</div><div>방학 ÷ 학기 (평일)<b>${c.vac == null ? "—" : c.vac.toFixed(2) + "배"}</b>${c.vac == null ? "관측일 부족" : c.vac < 1 ? "방학에 " + pct(1 - c.vac, 0) + " 적음" : "방학에 " + pct(c.vac - 1, 0) + " 많음"}</div></div>
        <h3>시간대별 승차·하차 <small>${y}년 하루 평균 · 실선 승차 / 점선 하차</small></h3><div class="chart" id="t-curve"></div>
        <h3>시간대별 붐빔 <small>평일 승차+하차 · 이 역의 가장 붐비는 시간 대비</small></h3><div class="chart" id="t-crowd"></div>
        <h3>규칙을 이렇게 적용했습니다 <small>값 · 기준 · 충족</small></h3><table class="ev"><tbody>${ev}</tbody></table>
        <p class="note">이 성격은 데이터를 보기 전에 사람이 정한 규칙의 결과이지 이 지역의 실제 유형이 아닙니다. 여러 기준에 해당하면 대학가 → 상권·번화가 → 회사가 → 주거지역 → 환승지역 순서로 대표 하나를 고릅니다. 기준값은 지표 분포를 보고 정한 제안값이며 ‘전체 보기 → 기준 조정’에서 바꿀 수 있습니다. ‘붐빔’은 개찰구 승하차 기록 기준이며 열차 안 혼잡도가 아닙니다.</p>
        <div class="q"><div class="acts"><button data-go="compare" data-cm="week">평일·주말 자세히 비교</button><button data-go="explore">연도별 변화 보기</button></div></div>`;
      curve($("#t-curve"), [
        { label: "평일 승차", v: r.wd.slice(0, NB), color: WD, w: 2.4 }, { label: "평일 하차", v: r.wd.slice(NB), color: WD, dash: "6 4", w: 2.4 },
        { label: "주말 승차", v: r.we.slice(0, NB), color: WE, w: 1.8 }, { label: "주말 하차", v: r.we.slice(NB), color: WE, dash: "6 4", w: 1.8 },
      ], "count", { h: 200, n: NB, labels: BL, ticks: XT19, bands: [[2, 3], [13, 14]], tipNote: "하루 평균" });
      crowdBars($("#t-crowd"), r.wd);
      return;
    }
    const T = S.T, changed = Object.keys(TY.meta.defaults).some((k) => T[k] !== TY.meta.defaults[k]);
    const X = tCross(y), sel = S.cross ? S.cross.split(":") : null;
    const xt = `<table class="xt"><thead><tr><th>규칙 성격 ＼ 그룹</th>${G.map((g) => `<th style="--g:${GC[g.id]}" title="${g.name}"><b>${g.letter}</b></th>`).join("")}</tr></thead><tbody>` +
      TY.meta.types.map((t) => `<tr><td><span class="tchip" style="--g:${TCOL[t.key]}"><i></i>${t.name}</span></td>` +
        X.cells[t.key].map((a, g) => `<td class="${X.mode[t.key] === g ? "mode" : ""}">${a.length ? `<button data-cross="${t.key}:${g}" class="${sel && sel[0] === t.key && +sel[1] === g ? "on" : ""}">${a.length}</button>` : `<span class="muted">·</span>`}</td>`).join("") + `</tr>`).join("") + `</tbody></table>`;
    const pick = sel ? (X.cells[sel[0]] || [])[+sel[1]] || [] : null;
    const xlist = pick ? `<h3>${TNAME[sel[0]]} 규칙 × ${G[+sel[1]].letter} 그룹 ${pick.length}곳 <small>평일 이용 많은 순</small><button class="auxbtn r" data-cross="${S.cross}">닫기</button></h3>
        <div class="members">${pick.map((id) => `<button data-sel="${id}">${badge(byId[id].line)}${byId[id].name}<small>${man(tClass(id, y).i.t)}</small></button>`).join("")}</div>` : "";
    const nOff = X.off.length, nAll = sum(TY.meta.types.filter((t) => t.key !== "mix").map((t) => sum(X.cells[t.key].map((a) => a.length))));
    const offList = `<h3>규칙과 그룹이 어긋난 역 ${nOff}곳 <small>그 성격의 다수 그룹이 아닌 곳 · 평일 이용 많은 순 상위 16</small></h3>
        <div class="members">${X.off.slice(0, 16).map(([id, k, g]) => `<button data-sel="${id}">${badge(byId[id].line)}${byId[id].name}<small><span style="color:${TCOL[k]}">${TNAME[k]}</span> → ${G[g].letter}</small></button>`).join("")}</div>`;
    box.innerHTML = head + `<h2>미리 정한 규칙 vs 데이터가 묶은 그룹</h2>
      <p>프로젝트 초기에 우리는 역을 대학가·상권·회사가·주거·환승 다섯 성격으로 나누는 <b>규칙</b>을 먼저 정했습니다. 그런데 정답을 먼저 정하면 데이터가 보여주는 것보다 우리가 기대한 것을 보게 됩니다. 그래서 분석의 기준은 데이터가 시간대 모양만으로 묶은 <b>패턴 그룹</b>이고, 이 화면은 처음 세운 규칙이 그 그룹과 얼마나 맞는지 <b>대조</b>합니다.</p>${yNote}
      <h3>교차표 <small>${y}년 · 행 = 규칙 성격(대표), 열 = 패턴 그룹 · 굵은 칸 = 그 성격이 가장 많이 속한 그룹</small></h3>${xt}
      <p class="note">${nAll}곳 가운데 <b>${nOff}곳(${pct(nAll ? nOff / nAll : 0, 0)})</b>이 같은 성격의 다른 역들과 다른 그룹에 묶였습니다. 숫자를 누르면 그 칸의 역이 나옵니다.</p>
      ${xlist}${offList}
      <h3>규칙별 역 수</h3>
      <div class="glist" id="tcards">${tCards(y)}</div><div id="tmembers">${tMembers(y)}</div>
      <details class="tune" id="tune"${S.tuneOpen ? " open" : ""}><summary>기준 조정 ${changed ? "<span class='tag'>바꾼 값 있음</span>" : ""}</summary>
        <p class="note" style="margin-top:6px">기준은 아직 확정이 아닙니다. 막대를 움직이면 지도와 역 수가 바로 바뀝니다. 작은 그래프는 ${y}년 분류한 역들의 지표 분포이고, 검은 선이 기준, 색칠한 쪽이 조건을 충족하는 역입니다.</p>
        ${TUNE.map(([k, name, rows]) => `<h6 style="--g:${TCOL[k]}"><i></i>${name}</h6>` + rows.map(([key, lab, mn, mx, st, f]) => `<label>${lab}<b data-tv="${key}">${f(T[key])}</b><input type="range" data-tk="${key}" min="${mn}" max="${mx}" step="${st}" value="${T[key]}">${THIST[key] ? `<div data-th="${key}" style="grid-column:1/3;margin-top:4px">${tHist(key, y)}</div>` : ""}</label>`).join("")).join("")}
        <button class="auxbtn" data-treset style="margin-top:10px">제안값으로 되돌리기</button></details>
      <p class="note">자료: 서울교통공사 일별 시간대별 승하차(1~8호선, ${WY[0]}–${WY[WY.length - 1]}). 평일 = 월~금 중 공휴일·근로자의 날 제외, 주말 = 토·일. 출퇴근 방향 지수 = (07–09시 하차−승차 비율 + 18–20시 승차−하차 비율) ÷ 2. 9호선은 평일 시간대별 자료가 없어 분류하지 않았습니다. 환승 노선(자료 밖 노선 포함)은 노선도를 보고 적은 목록입니다. 개찰구 기록이라 환승 인원 자체는 보이지 않으며, 이 분류는 사람이 정한 규칙을 적용한 결과일 뿐 지역의 공식 유형이 아닙니다. 패턴 그룹은 월별 자료(모든 요일)로, 규칙은 일별 자료(평일·주말)로 계산해 바탕 자료가 다릅니다.</p>`;
    const tune = $("#tune");
    tune.addEventListener("toggle", () => (S.tuneOpen = tune.open));
    tune.addEventListener("input", (e) => {
      const k = e.target.dataset.tk; if (!k) return;
      S.T[k] = +e.target.value; tCache = {};
      const row = TUNE.flatMap((g) => g[2]).find((x) => x[0] === k);
      tune.querySelector(`[data-tv="${k}"]`).textContent = row[5](S.T[k]);
      renderTypes(); return;
      tune.querySelectorAll("[data-th]").forEach((d) => (d.innerHTML = tHist(d.dataset.th, y)));
      renderLegend(); renderMap();
    });
  }

  /* ---------------------------------------------------------------- 패널: 메인 */
  function renderMain() {
    const Y = M.years[S.year], y19 = M.years[2019];
    const chg = S.year !== 2019 ? Y.total / y19.total - 1 : null;
    const sys = Y.sys;
    let pk = 0; for (let i = 0; i < NH; i++) if (sys[i] + sys[NH + i] > sys[pk] + sys[NH + pk]) pk = i;
    const top = Object.entries(Y.st).sort((a, b) => b[1].t - a[1].t)[0];
    const prev = M.years[S.year - 1];
    let changed = null;
    if (prev) changed = Object.entries(Y.st).filter(([id, d]) => { const p = prev.st[id]; return p && d.g >= 0 && p.g >= 0 && d.m >= 6 && p.m >= 6 && p.g !== d.g; });
    $("#kpi").innerHTML = `
      <div>분석 기간<b>${S.year}년 ${yLabel(S.year) || "1–12월"}</b></div><div>서울 소재 역 (1~9호선)<b>${Y.n}개</b></div>
      <div>하루 평균 승차+하차<b>${man(Y.total)} 명</b></div>
      <div>2019년 대비<b class="${chg == null ? "" : chg < 0 ? "down" : "up"}">${chg == null ? "기준 연도" : (chg > 0 ? "+" : "") + pct(chg)}</b></div>`;
    $("#finds").innerHTML = `
      <div class="find"><b>${HL[pk]}</b>${S.year}년 하루 중 가장 붐빈 시간 (${sys[NH + pk] > sys[pk] ? "내리는" : "타는"} 사람이 더 많음)</div>
      <div class="find"><b>${byId[top[0]].name}</b>${badge(byId[top[0]].line)} 가장 이용이 많은 역 · 하루 ${man(top[1].t)}명 <button data-sel="${top[0]}">보기 →</button></div>
      ${WK ? (() => { const wy = wYear(), sw = WK.years[wy].sys; return `<div class="find"><b>${pct(sum(sw.we) / sum(sw.wd), 0)}</b>${wy}년 평일 대비 주말 하루 이용 (1~8호선 일별 자료) <button data-go="compare" data-cm="week">평일·주말 비교 →</button></div>`; })() : ""}
      ${changed ? `<div class="find"><b>${changed.length}곳</b>${S.year - 1}년과 다른 패턴 그룹에 묶인 역 <button data-go="groups">그룹 보기 →</button></div>` : `<div class="find"><b>${K}개</b>패턴 그룹 · 2016–2026년 모든 역을 함께 학습한 기준</div>`}`;
  }

  /* ---------------------------------------------------------------- 패널: 데이터 탐험 / 패턴 비교 */
  function renderStation() {
    const box = $("#station");
    const cmpMode = S.view === "compare";
    if (!S.sid) {
      const Y = M.years[S.year];
      const top = Object.entries(Y.st).sort((a, b) => b[1].t - a[1].t).slice(0, 10);
      box.innerHTML = (cmpMode ? `<div class="ey">04 · 패턴 비교</div><h2>같은 역도 해마다 다를까?</h2>${cmodeSeg()}` : "") + `<h3>${cmpMode ? "같은 역, 두 해" : "역을 골라 보세요"} <small>지도에서 점을 누르거나 검색</small></h3>
        <p class="note">${S.year}년 하루 평균 이용이 많은 역</p>
        <div class="members">${top.map(([id, d]) => `<button data-sel="${id}">${badge(byId[id].line)}${byId[id].name}<small>${man(d.t)}</small></button>`).join("")}</div>`;
      return;
    }
    const s = byId[S.sid], d = M.years[S.year].st[S.sid];
    if (cmpMode && !S.cmp) S.cmp = S.year === 2019 ? YEARS[YEARS.length - 2] : 2019;
    const head = `<div class="sthead">${badge(s.line)}<h2>${s.name}</h2>${d && d.g >= 0 ? `<button class="gchip" style="--g:${GC[d.g]}" data-group="${d.g}"><i></i>${G[d.g].letter} ${G[d.g].name}</button>` : ""}</div>`;
    if (!d) {
      box.innerHTML = head + `<p class="empty">${S.year}년에는 이 역 기록이 없습니다 (첫 기록 ${s.first.slice(0, 4)}.${s.first.slice(4)}). 아래 막대에서 다른 해를 눌러 보세요.</p><h3>연도별 하루 평균 승차+하차</h3><div class="chart" id="c-bars"></div>`;
      bars($("#c-bars"), s.id); return;
    }
    const prev = M.years[S.year - 1] && M.years[S.year - 1].st[S.sid];
    const chg = prev ? d.t / prev.t - 1 : null;
    const share = S.unit === "share";
    const tr = (v, t) => (share ? v.map((x) => x / t) : v);
    const series = [
      { label: `${S.year} 승차`, v: tr(d.h.slice(0, NH), d.t), color: ON, w: 2.6 },
      { label: `${S.year} 하차`, v: tr(d.h.slice(NH), d.t), color: OFF, dash: "6 4", w: 2.6 },
    ];
    const c = S.cmp && S.cmp !== S.year ? M.years[S.cmp].st[S.sid] : null;
    if (c) {
      series.push({ label: `${S.cmp} 승차`, v: tr(c.h.slice(0, NH), c.t), color: CMP, w: 1.6 });
      series.push({ label: `${S.cmp} 하차`, v: tr(c.h.slice(NH), c.t), color: CMP, dash: "4 3", w: 1.6 });
    }
    const mOn = sum(d.h.slice(2, 5)), mOff = sum(d.h.slice(NH + 2, NH + 5));
    const more = mOff > mOn ? "내리는" : "타는", ratio = Math.max(mOn, mOff) / Math.max(Math.min(mOn, mOff), 1);
    const cmpOpts = `<option value="">비교 연도 없음</option>` + YEARS.filter((y) => y !== S.year).map((y) => `<option value="${y}" ${y === S.cmp ? "selected" : ""}>${y}년과 비교</option>`).join("");
    let cmpText = "";
    if (c) {
      const a = [...d.h], b = [...c.h], ta = d.t, tb = c.t;
      const tvd = 0.5 * a.reduce((acc, v, i) => acc + Math.abs(v / ta - b[i] / tb), 0);
      cmpText = `<p class="note"><b>${S.cmp} → ${S.year}</b>: 하루 이용 ${man(c.t)} → ${man(d.t)} (${d.t > c.t ? "+" : ""}${pct(d.t / c.t - 1, 0)}), 시간대 모양 차이 ${pct(tvd, 0)}${c.g >= 0 && d.g >= 0 ? `, 그룹 ${G[c.g].letter} → ${G[d.g].letter}` : ""}. 그룹이 바뀌어도 지역의 실제 성격이 바뀌었다는 뜻은 아닙니다.</p>`;
    }
    box.innerHTML = (cmpMode ? `<div class="ey">04 · 패턴 비교</div><h2>같은 역도 해마다 다를까?</h2>${cmodeSeg()}` : "") + head + `
      <div class="stmeta"><span>${S.year}년 하루 평균 승차+하차 <b>${fmt(d.t)}명</b></span>${chg != null ? `<span>전년 대비 <b>${chg > 0 ? "+" : ""}${pct(chg)}</b></span>` : ""}<span>관측 ${d.m}개월</span></div>
      ${d.x ? `<p class="note">이 역은 승차 또는 하차 한쪽만 기록되어 그룹을 매기지 않았습니다(환승역을 한쪽 호선으로만 집계한 것으로 보임).</p>` : ""}
      ${cmpMode ? "" : `<div class="acts stacts"><span>이 역으로</span>${d.g >= 0 ? `<button data-group="${d.g}">비슷한 역 보기</button>` : ""}<button data-go="compare" data-cm="week">평일·주말 비교</button><button data-go="compare" data-cm="year">다른 해와 비교</button><button data-play>하루 재생</button><button data-go="types">규칙 분류와 대조</button></div>`}
      <div class="ctrl"><div class="seg" id="unit"><button data-u="count" class="${share ? "" : "on"}">인원</button><button data-u="share" class="${share ? "on" : ""}">비중</button></div><select id="cmpSel" aria-label="비교 연도">${cmpOpts}</select></div>
      <div class="chart" id="c-curve"></div>${cmpText}
      <div class="q">관찰 질문 · 아침(06–09시)에 타는 사람이 많은가, 내리는 사람이 많은가?
        <p id="ans" hidden>${S.year}년 06–09시에는 <b>${more} 사람이 ${ratio.toFixed(1)}배</b> 많습니다 (승차 ${fmt(mOn)} · 하차 ${fmt(mOff)}명/일). 이 관찰만으로 역 주변이 어떤 곳인지 단정하지는 않습니다.</p>
        <div class="acts"><button class="p" id="ansBtn">데이터로 확인하기</button></div></div>
      <h3>연도 × 시간대 <small>칸을 누르면 그 해로 이동</small></h3><div class="chart" id="c-heat"></div>
      <h3>연도별 하루 평균 승차+하차</h3><div class="chart" id="c-bars"></div>
      <p class="note">이 화면의 값은 월 합계를 날 수로 나눈 하루 평균(평일·주말이 섞임)입니다.${s.line <= 8 ? " 평일과 주말을 나눈 모습은 ‘평일·주말 비교하기’에서 봅니다(1~8호선 일별 자료)." : " 9호선은 시간대 없이 하루 합계로만 평일·주말을 비교합니다(‘평일·주말 비교하기’)."}</p>`;
    curve($("#c-curve"), series, S.unit, { h: 200 });
    heatYears($("#c-heat"), s.id);
    bars($("#c-bars"), s.id);
    $("#unit").onclick = (e) => { const b = e.target.closest("[data-u]"); if (b) { S.unit = b.dataset.u; renderStation(); } };
    $("#cmpSel").onchange = (e) => { S.cmp = e.target.value ? +e.target.value : null; saveURL(); renderStation(); };
    $("#ansBtn").onclick = () => { const a = $("#ans"); a.hidden = !a.hidden; $("#ansBtn").textContent = a.hidden ? "데이터로 확인하기" : "답 숨기기"; };
  }

  /* ---------------------------------------------------------------- 패널: 패턴 그룹 */
  /** 지역 맥락 (data/map/context.js, analysis/pipeline_context.py) — 관찰한 패턴과 지역 설명을 나눠 보여 준다 */
  function ctxHTML() {
    const C = window.CTX;
    if (!C) return "";
    const cm = C.meta, n0 = (v) => (v == null ? "—" : Math.round(v).toLocaleString("ko-KR"));
    const med = (a) => n0(a[1]);
    if (S.group === null) {
      const rows = C.groups.map((g) => `<tr><td style="white-space:nowrap"><i style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${GC[g.g]};margin-right:4px"></i>${g.letter}</td><td>${g.n}</td><td><b>${med(g.ratio)}</b></td><td>${med(g.jobs_den)}</td><td>${med(g.pop_den)}</td><td>${pct(g.univ_near_share, 0)}</td></tr>`).join("");
      return `<h3>그룹이 놓인 동네 <small>${cm.year}년 · 역이 있는 행정동의 중앙값</small></h3>
        <table class="tbl"><thead><tr><th>그룹</th><th>역</th><th>일자리÷주민</th><th>종사자/㎢</th><th>인구/㎢</th><th>대학 ${cm.univ_near_m / 1000}km 안</th></tr></thead><tbody>${rows}</tbody></table>
        <p class="note"><b>일자리÷주민</b> = 종사자밀도 ÷ 인구밀도 × 100. 100보다 크면 그 동에 사는 사람보다 일하는 사람이 많습니다. 그룹은 승하차 모양만으로 묶었고, 이 표는 묶은 <i>뒤에</i> 붙인 설명 자료입니다. ${cm.limits} 그룹을 누르면 대표 역의 동네를 봅니다.</p>
        <p class="note">출처: ${cm.sources.business}; ${cm.sources.boundary}; 대학 ${cm.sources.university}</p>`;
    }
    const g = C.groups[S.group], Gm = G[S.group], f = Gm.f;
    const rep = g.reps.filter((id) => C.st[id] && byId[id]).map((id) => {
      const [gu, dong, jd, pd, ratio, univ, um] = C.st[id];
      return `<li><b>${badge(byId[id].line)} ${byId[id].name}</b>${gu} ${dong} · 일자리÷주민 <b>${n0(ratio)}</b> · 가까운 대학 ${univ} ${um < 1000 ? um + "m" : (um / 1000).toFixed(1) + "km"}</li>`;
    }).join("");
    const all = C.groups.map((x) => x.ratio[1]).sort((a, b) => a - b), rank = all.indexOf(g.ratio[1]) + 1;
    return `<h3>${Gm.letter} 그룹의 동네 <small>${cm.year}년 기준</small></h3>
      <div class="q">관찰한 패턴 (데이터)<p>${Gm.name}. 하루 승하차 가운데 아침(06–09시) 승차 ${pct(f.morning_on, 0)} · 하차 ${pct(f.morning_off, 0)}, 저녁(17–20시) 승차 ${pct(f.evening_on, 0)} · 하차 ${pct(f.evening_off, 0)}.</p></div>
      <div class="q" style="border-left-color:#9aa4ac;background:#f6f7f8">지역 설명 (공식 자료 · 해석)<p>이 그룹 역 ${g.n}곳이 있는 동의 <b>일자리÷주민 중앙값은 ${med(g.ratio)}</b>(가운데 절반 ${n0(g.ratio[0])}~${n0(g.ratio[2])})로 여섯 그룹 중 ${rank === all.length ? "가장" : all.length + 1 - rank + "번째로"} 높습니다. 대학 캠퍼스가 ${cm.univ_near_m / 1000}km 안에 있는 역은 ${pct(g.univ_near_share, 0)}입니다.</p></div>
      <h3>대표 역 <small>그룹 중심과 가장 닮은 역</small></h3><ul class="sum">${rep}</ul>
      <p class="note">지역 자료는 패턴을 ‘설명할 수 있는 후보’일 뿐 원인을 입증하지 않습니다(연관성 ≠ 인과). ${cm.limits}</p>`;
  }

  function renderGroups() {
    const Y = M.years[S.year];
    $("#gcap").textContent = `숫자 = ${S.year}년에 6개월 이상 관측한 역 수`;
    $("#glist").innerHTML = G.map((g) => `<button class="gcard${S.group === g.id ? " on" : ""}" style="--g:${GC[g.id]}" data-group="${g.id}">
      <b class="l">${g.letter}</b><strong>${g.name}</strong><span class="n">${Y.groups[g.id]}</span><span class="sp" data-spark="${g.id}"></span></button>`).join("");
    document.querySelectorAll("[data-spark]").forEach((e) => { const g = G[+e.dataset.spark]; spark(e, g.on, g.off, GC[g.id]); });
    if (S.group !== null) {
      const mem = Object.entries(Y.st).filter(([, d]) => d.g === S.group).sort((a, b) => b[1].fit - a[1].fit);
      $("#gdetail").innerHTML = `<h3>${G[S.group].letter} 그룹 역 ${mem.length}곳 <small>중심 곡선과 일치도 순</small><button class="auxbtn r" data-group="${S.group}">전체 보기</button></h3>
        <div class="members">${mem.map(([id, d]) => `<button data-sel="${id}">${badge(byId[id].line)}${byId[id].name}<small>${pct(d.fit, 0)}</small></button>`).join("")}</div>`;
    } else $("#gdetail").innerHTML = "";
    $("#gdetail").insertAdjacentHTML("beforeend", ctxHTML());
    const mt = M.meta.metrics.find((r) => r.k === K), next = M.meta.metrics.find((r) => r.k === K + 1);
    $("#gnote").innerHTML = `그룹 중심은 2016–2026년의 모든 역·연도를 함께 학습해 고정했습니다. 그래서 해마다 같은 기준으로 배정되고, 연도끼리 비교할 수 있습니다. 군집 수 k=${K}는 역을 다시 뽑아 학습해도(부트스트랩 100회) 묶음이 유지되는 정도(ARI ${mt.stability}, 기준 0.8 이상) 중 가장 자세한 값입니다${next ? ` (k=${K + 1}은 ${next.stability})` : ""}. 실선은 승차, 점선은 하차.`;
  }

  /* ---------------------------------------------------------------- 범례·연도 막대 */
  function renderLegend() {
    const lines = `<div class="lines">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((l) => badge(l)).join("")}<span class="muted" style="font-size:11px;margin-left:4px">선 색 = 호선</span></div>`;
    if (typeMode()) {
      const yy = wYear(), cn = tCounts(yy);
      $("#legend").innerHTML = `<h6>점 색 = ${yy}년 규칙 성격 (대표) · 크기 = 평일 하루 이용</h6>` +
        TY.meta.types.map((t) => `<button data-type="${t.key}" class="${S.type && S.type !== t.key ? "dim" : ""}"><i style="background:${TCOL[t.key]}"></i>${t.name}<span>${cn.main[t.key]}</span></button>`).join("") +
        `<button disabled><i style="background:#fff;border:1.5px dashed #9aa4ac"></i>분류 안 함 (9호선·기록 불완전)<span>${cn.na}</span></button>` + lines;
      return;
    }
    if (weekMode()) {
      const yy = wYear(), n = DIV.map(() => 0); let na = 0;
      Object.keys(M.years[yy].st).forEach((id) => { const q = wQ(id, yy); if (q == null) na++; else n[divOf(q)]++; });
      $("#legend").innerHTML = `<h6>점 색 = 주말 ÷ 평일 하루 이용 (${yy}년)<br>크기 = 평일 하루 이용</h6>` +
        DIV.map((d, k) => ({ d, k })).reverse().map(({ d, k }) => `<div class="lrow"><i style="background:${d.c}"></i>${d.l}<span>${n[k]}</span></div>`).join("") +
        `<div class="lrow"><i style="background:#fff;border:1.5px dashed #9aa4ac"></i>비교 불가 (기록 0·한쪽)<span>${na}</span></div><p class="muted" style="font-size:11px;margin:4px 0 0">9호선은 하루 합계 자료로 계산</p>` + lines;
      return;
    }
    const Y = M.years[S.year];
    const nx = Object.values(Y.st).filter((d) => d.g < 0).length;
    $("#legend").innerHTML = `<h6>점 색 = ${S.year}년 패턴 그룹 · 크기 = 하루 이용량</h6>` +
      G.map((g) => `<button data-group="${g.id}" class="${S.group !== null && S.group !== g.id ? "dim" : ""}"><i style="background:${GC[g.id]}"></i><b>${g.letter}</b> ${g.name}<span>${Y.groups[g.id]}</span></button>`).join("") +
      (nx ? `<button disabled><i style="background:#fff;border:1.5px dashed #7b8790"></i>기록 불완전<span>${nx}</span></button>` : "") +
      lines;
  }
  function renderYears() {
    $("#years").innerHTML = YEARS.map((y) => `<button data-year="${y}" class="${y === S.year ? "on" : ""}">${y}<small>${yLabel(y) || man(M.years[y].total)}</small></button>`).join("");
  }

  /* ---------------------------------------------------------------- 하루 재생 */
  function drawTimeline() {
    const svg = $("#tlsvg"), W = $("#tl").clientWidth || 600, H = 42;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    const sys = M.years[S.year].sys, mx = Math.max(...sys) * 1.1;
    const p = (a) => a.map((v, i) => `${i ? "L" : "M"}${((W * (i + 0.5)) / NH).toFixed(1)},${(H - 2 - (v / mx) * (H - 6)).toFixed(1)}`).join("");
    svg.innerHTML = `<rect x="0" y="0" width="${W}" height="${H}" fill="#f4f7f7" rx="6"/><path d="${p(sys.slice(0, NH))}" fill="none" stroke="${ON}" stroke-width="2"/><path d="${p(sys.slice(NH))}" fill="none" stroke="${OFF}" stroke-width="2" stroke-dasharray="5 4"/>`;
    $("#ticks").innerHTML = XT.map(([, l]) => `<span>${l}</span>`).join("");
  }
  function renderPlay() {
    const i = S.hour, Y = M.years[S.year], sys = Y.sys;
    $("#hour").value = i;
    const k = $("#knob"); k.style.left = `${((i + 0.5) / NH) * 100}%`; k.dataset.l = HL[i];
    $("#clock").innerHTML = `<b>${String(HS[i]).padStart(2, "0")}:00</b><small>${S.year}년 하루 평균 · ${HL[i]} · 승차 ${man(sys[i])} · 하차 ${man(sys[NH + i])}</small>`;
    const key = S.rank === "off" ? NH + i : i;
    const top = Object.entries(Y.st).sort((a, b) => b[1].h[key] - a[1].h[key]).slice(0, 7);
    $("#rank").innerHTML = `<div class="seg" id="rankSeg"><button data-rk="off" class="${S.rank === "off" ? "on" : ""}">내리는 사람 많은 역</button><button data-rk="on" class="${S.rank === "on" ? "on" : ""}">타는 사람 많은 역</button></div>` +
      top.map(([id, d], n) => `<div class="row" data-sel-play="${id}"><span class="muted" style="margin:0;width:14px">${n + 1}</span>${badge(byId[id].line)}${byId[id].name}<span>${fmt(d.h[key])}</span></div>`).join("");
    $("#playTitle").textContent = `${S.year}년의 하루`;
    const ps = $("#playStation");
    if (S.sid && Y.st[S.sid]) {
      const d = Y.st[S.sid], s = byId[S.sid];
      ps.innerHTML = `<h3>${badge(s.line)} ${s.name} <small>${HL[i]} · 승차 ${fmt(d.h[i])} · 하차 ${fmt(d.h[NH + i])}명</small></h3><div class="chart" id="playSt"></div>`;
      curve($("#playSt"), [{ label: "승차", v: d.h.slice(0, NH), color: ON }, { label: "하차", v: d.h.slice(NH), color: OFF, dash: "6 4" }], "count", { h: 150, mark: i });
    } else ps.innerHTML = `<p class="note">지도에서 역을 누르면 그 역의 하루가 여기에 나옵니다.</p>`;
    curve($("#playSys"), [{ label: "승차", v: sys.slice(0, NH), color: ON }, { label: "하차", v: sys.slice(NH), color: OFF, dash: "6 4" }], "count", { h: 150, mark: i });
    renderMap();
  }
  function tick() { S.hour = (S.hour + 1) % NH; renderPlay(); }
  function setTimer(run) {
    clearInterval(S.timer); S.timer = null;
    if (run) S.timer = setInterval(tick, S.speed);
    $("#tplay").textContent = run ? "❚❚" : "▶";
  }
  function startPlay() {
    if (S.playing) return;
    S.playing = true; S.prevView = S.view === "play" ? "main" : S.view;
    document.body.classList.add("playing");
    $("#playToggle").textContent = "■ 재생 끝내기";
    showView("play");
    drawTimeline(); renderPlay(); setTimer(true);
  }
  function stopPlay() {
    if (!S.playing) return;
    S.playing = false; setTimer(false);
    document.body.classList.remove("playing");
    $("#playToggle").textContent = "▶ 하루 재생";
    showView(S.prevView); renderMap();
  }

  /* ---------------------------------------------------------------- 화면 전환 */
  function showView(v) {
    S.view = v;
    const panelView = v === "compare" ? "explore" : v;
    document.querySelectorAll(".view").forEach((s) => s.classList.toggle("on", s.dataset.view === panelView));
    const menuView = v === "types" ? "stories" : v;   // 규칙 대조는 '발견한 이야기' 아래 화면
    document.querySelectorAll("#menu [data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === menuView));
    if (v !== "play") saveURL();
    renderLegend(); renderMap(); renderPanel();
    $("#panel").scrollTop = 0;
  }
  function renderPanel() {
    if (S.view === "main") renderMain();
    if (S.view === "explore" || (S.view === "compare" && S.cmode === "year")) renderStation();
    if (S.view === "compare" && S.cmode === "week") renderWeek();
    if (S.view === "groups") renderGroups();
    if (S.view === "types") renderTypes();
    if (S.view === "play") renderPlay();
  }
  function setYear(y) {
    S.year = y; if (S.cmp === y) S.cmp = null;
    renderYears(); renderLegend(); renderMap(); saveURL();
    if (S.playing) { drawTimeline(); renderPlay(); } else renderPanel();
  }
  function focus(id) {
    const z = Math.max(map.getZoom(), 12.5), pt = map.project(POS[id], z).subtract(L.point(panelW() / 2, desktop() ? 0 : -innerHeight * 0.2));
    map.flyTo(map.unproject(pt, z), z, { duration: 0.6 });
  }
  function select(id, fromMap) {
    S.sid = id; if (S.view !== "compare" && S.view !== "types") showView("explore"); else renderPanel();
    saveURL(); renderMap(); if (!fromMap) focus(id);
  }

  /* ---------------------------------------------------------------- 검색 */
  const q = $("#q"), res = $("#results");
  function search() {
    const t = q.value.trim().replace(/\s/g, "");
    if (!t) { res.classList.remove("on"); return; }
    const Y = M.years[S.year].st;
    const hits = ST.filter((s) => s.name.includes(t)).sort((a, b) => ((Y[b.id] || {}).t || 0) - ((Y[a.id] || {}).t || 0)).slice(0, 12);
    res.innerHTML = hits.length ? hits.map((s, i) => `<button data-sel="${s.id}" class="${i ? "" : "hl"}">${badge(s.line)}${s.name}<small>${Y[s.id] ? man(Y[s.id].t) : "기록 없음"}</small></button>`).join("")
      : `<div class="empty" style="padding:10px">‘${q.value}’에 맞는 역이 없습니다.</div>`;
    res.classList.add("on");
  }
  q.addEventListener("input", search);
  q.addEventListener("keydown", (e) => { if (e.key === "Enter") { const f = res.querySelector("[data-sel]"); if (f) { res.classList.remove("on"); q.value = ""; select(f.dataset.sel); } } if (e.key === "Escape") res.classList.remove("on"); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".search")) res.classList.remove("on"); });

  /* ---------------------------------------------------------------- 출처·방법·한계 */
  /** 군집 수 k를 고른 근거 (data/map/k_select.js, analysis/pipeline_k.py). 자료가 없으면 예전 표만 보인다 */
  function kselHTML(mt) {
    const KS = window.KSEL;
    if (!KS) return `<table><thead><tr><th>k</th><th>실루엣</th><th>안정성(ARI)</th></tr></thead><tbody>${mt.map((r) => `<tr class="${r.k === K ? "sel" : ""}"><td>${r.k}${r.k === K ? " ✓" : ""}</td><td>${r.silhouette}</td><td>${r.stability} ± ${r.stability_sd}</td></tr>`).join("")}</tbody></table>`;
    const R = KS.reproduce, Wd = KS.weekday, smin = KS.meta.stab_min;
    const wk = Object.fromEntries(Wd.metrics.map((r) => [r.k, r]));
    const rows = KS.metrics.map((r) => `<tr class="${r.k === K ? "sel" : ""}"><td>${r.k}${r.k === K ? " ✓" : ""}</td><td>${r.silhouette}</td><td>${r.db}</td><td${r.stability < smin ? ' class="muted"' : ""}>${r.stability}</td><td>${pct(r.min_share, 0)}</td><td${r.distinct_names < r.k ? ' class="muted"' : ""}>${r.distinct_names}</td><td${wk[r.k].stability < smin ? ' class="muted"' : ""}>${wk[r.k].stability}</td></tr>`).join("");
    return `<p><b>k는 어떻게 골랐나</b> 한 가지 점수로 정하지 않고 아래 기준을 함께 봤습니다.</p>
      <table><thead><tr><th>k</th><th>실루엣↑</th><th>DB↓</th><th>안정성↑</th><th>가장 작은 그룹</th><th>다른 이름 수</th><th>평일만 안정성</th></tr></thead><tbody>${rows}</tbody></table>
      <ul><li><b>모양을 나누는 점수</b>(실루엣·Davies–Bouldin·Calinski–Harabasz)는 모두 k=2가 가장 좋습니다. 다만 k=2는 ‘아침에 내리는 역 / 아침에 타는 역’ 두 덩어리뿐이라 낮 활동형·균형형 같은 차이를 담지 못합니다. 하루 곡선처럼 연속적으로 변하는 자료에서는 이 점수들이 작은 k를 고르는 경향이 있습니다.</li>
        <li><b>안정성</b>: 역을 다시 뽑아(${KS.meta.n_boot}번) 학습해도 같은 그룹이 나오는 정도(ARI)입니다. ${smin} 이상인 가장 큰 k가 ${KS.picks["rule_stability_0.8_max_k"]}입니다.</li>
        <li><b>해석 가능성</b>: 중심 곡선에 관찰형 이름(예: ‘아침 하차·낮 활동형’)을 붙였을 때 그룹마다 이름이 다른 가장 큰 k도 ${KS.picks.max_k_all_names_distinct}입니다. k=5·7·8에서는 같은 이름의 그룹이 생겨, 늘어난 그룹이 모양으로 구분되지 않습니다.</li>
        <li><b>재현</b>: 정리된 자료로 처음부터 다시 학습해도 사이트 그룹과 ${pct(R.same_as_site_refit, 1)} 같습니다(역·연도 ${fmt(R.station_years)}개).</li>
        <li><b>평일만으로 해도 같을까</b>: 지도 군집은 평일·주말이 섞인 월 합계로 학습했습니다. 1~8호선 일별 자료에서 평일만(${Wd.years[0]}–${Wd.years[Wd.years.length - 1]}, 역·연도 ${fmt(Wd.station_years)}개) 따로 ${K}개 그룹으로 묶으면 ${pct(Wd.same_group_share, 1)}가 같은 그룹에 들어갑니다(ARI ${Wd.ari}). 다만 평일만의 k=${K} 안정성은 ${wk[K].stability}로 기준 ${smin}에 조금 못 미쳐, 안정성 규칙만 쓰면 그룹이 ${Wd.rule_pick}개가 됩니다. 그룹 구성은 견고하지만 k=${K}의 경계 몇 곳은 자료에 따라 흔들릴 수 있다는 뜻입니다.</li></ul>`;
  }

  /* 데이터 품질 점검 표 — 파이프라인이 남긴 로그(meta.log)를 그대로 표로 보여 준다 */
  function qualityHTML() {
    const L0 = M.meta.log, minM = M.meta.min_months;
    let sy = 0, part = 0, few = 0;
    Object.values(M.years).forEach((Y) => Object.values(Y.st).forEach((s) => { sy++; if (s.m < Y.months.length) part++; if (s.m < minM) few++; }));
    const monthly = `<table><thead><tr><th>점검</th><th>결과</th><th>처리</th></tr></thead><tbody>
      <tr><td>원자료</td><td>${fmt(L0.raw_rows)}행 · ${L0.months}개월</td><td>—</td></tr>
      <tr><td>중복</td><td>${L0.duplicate_months.map((m) => m.slice(0, 4) + "." + m.slice(4)).join("·")} 두 번 수록, ${fmt(L0.duplicate_rows)}행${L0.duplicates_identical ? " (값 같음)" : ""}</td><td>한 벌만 남김</td></tr>
      <tr><td>서울 밖 역</td><td>${L0.outside_seoul.length}곳</td><td>제외</td></tr>
      <tr><td>한쪽만 기록</td><td>${L0.one_sided.length}곳 (${L0.one_sided.map((i) => byId[i] ? byId[i].name : i).join("·")})</td><td>그룹 없음, 점선 원</td></tr>
      <tr><td>관측 달 수</td><td>역·연도 ${fmt(sy)}개 중 ${fmt(part)}개는 그 해 일부 달만 관측 (모두 개통한 해)</td><td>${minM}개월 미만 ${few}개는 그룹 없음</td></tr>
    </tbody></table>`;
    if (!WK) return `<h3>데이터 품질 점검</h3><p class="note">월별 자료(지도·군집)</p>${monthly}`;
    const WL = WK.meta.log, ex = WK.meta.excluded_days;
    const rows = WY.map((y) => {
      const l = WL[y], Y = WK.years[y], d = Y.days;
      return `<tr><td>${y}</td><td>${fmt(l.raw_rows)}</td><td>${l.missing_cells ? fmt(l.missing_cells) + "*" : 0}</td><td>${l.negative_cells || 0}</td><td>${l.duplicates || 0}</td><td>${(l.fixes || []).length ? l.fixes.map((f) => +f.month.slice(5) + "월").join("·") : "—"}</td><td>${fmt(Y.zero)}</td><td>${d[0]}·${d[1]}·${d[2]}</td><td>${Object.keys(Y.st).length}</td></tr>`;
    }).join("");
    const filled = WY.filter((y) => WL[y].missing_cells);
    const C = window.CTX, cst = C ? Object.values(C.st) : [], ci = C ? C.meta.cols : [];
    const ctxMiss = C ? cst.filter((r) => r[ci.indexOf("dong")] == null || r[ci.indexOf("jobs_den")] == null).length : null;
    return `<h3>데이터 품질 점검</h3>
      <p>파이프라인이 자료를 읽으며 남긴 기록입니다. 고친 것과 뺀 것을 모두 적었습니다.</p>
      <p class="note"><b>월별 자료</b> (서울시 OA-12252, 지도·군집)</p>${monthly}
      <p class="note" style="margin-top:14px"><b>일별 자료</b> (서울교통공사 15048032, 평일·주말 비교·가설 검정)</p>
      <div style="overflow-x:auto"><table style="white-space:nowrap;font-size:11.5px"><thead><tr><th>연도</th><th>원자료 행</th><th>빈 칸</th><th>음수</th><th>중복</th><th>밀림 보정</th><th>0인 역·일</th><th>평일·주말·공휴일</th><th>역</th></tr></thead><tbody>${rows}</tbody></table></div>
      <ul><li>빈 칸은 0으로 읽었습니다.${filled.length ? ` * ${filled.join("·")}년의 빈 칸은 모두 맨 끝 ‘24시 이후’ 칸입니다. 이 칸은 23시 이후로 합쳐 쓰므로 다른 시간대에는 영향이 없습니다.` : ""} 음수가 있는 역·날짜는 그날 승하차를 모두 뺐습니다.</li>
        <li>밀림 보정: 소계 칸이 끼어 뒤 시간대가 한 칸씩 밀린 달을 찾아 소계 칸을 빼고 당겼습니다.</li>
        <li>0인 역·일: 하루 승하차 합이 0인 날은 그 역의 집계가 없는 날로 보고 뺐습니다. 모든 날이 0인 역·연도(같은 역을 다른 호선 쪽에 모아 집계)는 비교하지 않습니다.</li>
        <li>원자료 오류로 본 ${ex.length}일(${ex[0]} ~ ${ex[ex.length - 1]})은 모든 역에서 뺐습니다. 일수는 이렇게 뺀 뒤의 날 수이며, 평일에서는 근로자의 날도 빠져 있습니다.</li>
        ${HT ? `<li>가설 검정은 7일이 모두 학기 달이고 공휴일 등 빼는 날이 없는 주만 썼습니다: ${HT.meta.years.map((y) => `${y}년 ${HT.meta.log[y].weeks_used}주`).join(", ")}. 세 해 모두 있는 역 ${HT.meta.sample.stations}곳, 역·주 ${fmt(HT.meta.sample.station_weeks)}개.</li>` : ""}
        ${ctxMiss != null ? `<li>지역 맥락: ${cst.length}개 역을 모두 행정동에 넣었고, 동·사업체 값이 빠진 역은 ${ctxMiss}곳입니다.</li>` : ""}</ul>`;
  }

  function aboutHTML() {
    const L0 = M.meta.log, mt = M.meta.metrics;
    return `<div class="kpis"><div><b>${L0.months}개월</b><span>${M.meta.period[0].slice(0, 4)}.${M.meta.period[0].slice(4)} ~ ${M.meta.period[1].slice(0, 4)}.${M.meta.period[1].slice(4)}</span></div><div><b>${M.meta.n_stations}개</b><span>서울 소재 역(호선별)</span></div><div><b>k = ${K}</b><span>패턴 그룹 수</span></div><div><b>${fmt(L0.raw_rows)}행</b><span>월 자료 원본</span></div></div>
      <div class="toc" id="aboutToc"></div>
      <h3>데이터</h3><ul><li><b>출처</b> ${M.meta.source}</li><li><b>기간</b> ${M.meta.period[0].slice(0, 4)}.${M.meta.period[0].slice(4)} ~ ${M.meta.period[1].slice(0, 4)}.${M.meta.period[1].slice(4)} (${L0.months}개월)</li><li><b>범위</b> 1~9호선(9호선 2·3단계 포함) 가운데 <b>서울 소재 ${M.meta.n_stations}개 역</b>(호선별)</li><li><b>바탕 지도</b> 통계청 센서스용 행정구역경계(2013), 한강·하천과 역 좌표: © OpenStreetMap contributors</li></ul>
      <h3>정제</h3><ul><li>같은 달이 두 번 들어 있던 ${L0.duplicate_months.join(", ")} 자료 ${fmt(L0.duplicate_rows)}행 제거 (값이 같음 확인).</li><li>역 이름 변경 통일: ${L0.renamed.join(", ")}. 괄호 속 부역명은 뺐습니다.</li><li>'9호선2단계'(2016–2018)와 '9호선2~3단계'(2018.12~)는 9호선으로 합쳤습니다.</li><li>서울 밖 역 ${L0.outside_seoul.length}곳 제외 <details class="tblbox"><summary>목록 보기</summary>${L0.outside_seoul.join(", ")}</details></li><li>승차 또는 하차 한쪽만 기록된 역(${L0.one_sided.join(", ")})은 그룹을 매기지 않고 점선 원으로 표시합니다.</li></ul>
      <h3>방법</h3><ol><li>역·연도마다 관측한 달의 합을 그 달들의 날 수로 나눠 시간대별 하루 평균(24시간 × 승차·하차)을 만듭니다.</li><li>하루 합이 1이 되도록 나눠 <b>규모를 뺀 모양</b>만 남깁니다.</li><li>2016–2026년의 모든 역·연도(6개월 이상 관측)를 함께 k-평균으로 학습해 그룹 중심을 고정합니다.</li><li>해마다 가장 가까운 중심에 배정합니다.</li></ol>
      ${kselHTML(mt)}
      ${WK ? weekAbout() : ""}
      ${qualityHTML()}
      <h3>한계</h3><ul><li>지도·탐험·하루 재생은 월 합계 자료라 <b>평일과 주말이 섞인 하루 평균</b>입니다. 평일·주말 비교는 날짜별 자료(${WY[0]}–${WY[WY.length - 1]})로 따로 했습니다.</li><li>1~8호선은 시간대까지, 9호선은 하루 합계만 비교하며 2025년 이후는 나누지 못했습니다.</li><li>교통카드 기준이며 역 개찰구의 승하차 기록이라 <b>환승객과 열차 안 혼잡도는 담기지 않습니다.</b></li><li>개인의 이동 목적이나 지역의 확정적 유형을 뜻하지 않으며, <b>연관성은 원인을 입증하지 않습니다.</b></li><li>2026년은 ${yLabel(2026) || "1–12월"} 자료입니다. 개통한 해의 첫 달은 개통일 전 날짜까지 나눠 실제보다 낮게 나올 수 있습니다.</li></ul>`;
  }

  function weekAbout() {
    const m = WK.meta, R = m.rules, L0 = m.log;
    const rat = Object.values(m.check_oa).flat().map((r) => r.ratio);
    const fix = WY.flatMap((y) => (L0[y].fixes || []).map((f) => `${f.month} ‘${f.col}’`));
    const neg = WY.flatMap((y) => L0[y].negative_station_days || []);
    const zero = WY.map((y) => [y, WK.years[y].allzero]).filter(([, a]) => a.length).map(([y, a]) => `${y}: ${a.map((i) => `${byId[i].name}(${i.split("-")[0]}호선)`).join("·")}`);
    const trim = WY.flatMap((y) => WK.years[y].trimmed.map((t) => `${y} ${t.replace(/^(\d)-(\S+)/, "$2($1호선)")}`));
    const labor = m.odd_days.filter((o) => o.date.endsWith("-05-01")).map((o) => o.date.slice(0, 4));
    const other = m.odd_days.filter((o) => !o.date.endsWith("-05-01"));
    const ag = m.group_agree;
    return `<h3>평일·주말 비교 자료</h3><p>${m.source}. ${WY[0]}–${WY[WY.length - 1]}년 연도별 파일, 1~8호선 가운데 서울 소재 ${m.n_stations}개 역(호선별, 역번호로 지도 역에 연결). 9호선은 서울교통공사 관할이 아니라 이 자료에 없어서, ${m.line9 ? m.line9.source : "서울시 OA-12914"}로 38개 역의 평일·주말 <b>하루 이용량</b>만 비교합니다(같은 날짜 규칙, 시간대·그룹 없음). 9호선 하루 합계를 월별로 더하면 지도의 월 자료와 같습니다.</p>
      <ul><li>평일 = ${R.weekday}, 주말 = ${R.weekend}. 따로 세는 날: ${R.holiday}. 공휴일 목록은 관공서 공휴일 규정 기준이며 python-holidays와 대조했습니다.</li>
      <li>근로자의 날(5월 1일)은 공휴일이 아니지만, 날마다 서울 전체의 07–09시 하차 비중을 보면 평일이었던 해(${labor.join(", ")})마다 주말과 비슷했습니다. 평일 기준을 흐리지 않도록 평일에서 뺐습니다.${other.length ? ` 그 밖에 평일·주말과 다르게 보인 날: ${other.map((o) => o.date).join(", ")}.` : " 그 밖에 평일인데 주말 같거나 주말인데 평일 같은 날은 없었습니다."}</li>
      <li>연도마다 다른 시간 구간을 19칸(06시 이전, 06–07시 … 22–23시, 23시 이후)으로 맞췄습니다. 2020·2021년 파일이 23시 이후를 한 칸으로 주기 때문입니다.</li>
      ${fix.length ? `<li>소계 칸이 끼어 뒤 시간대가 한 칸씩 밀린 달: ${fix.join(", ")} → 소계 칸을 빼고 당겼습니다.</li>` : ""}
      <li>뺀 날: ${m.excluded_days[0]} ~ ${m.excluded_days[m.excluded_days.length - 1]} (${m.excluded_reason}).${neg.length ? ` 음수 값이 있는 역·날짜 ${neg.length}건(${neg.join(", ")})도 뺐습니다.` : ""}</li>
      ${zero.length ? `<li>모든 날이 0으로 기록된 역·연도: ${zero.join(" / ")}. 같은 역을 다른 호선 쪽에 모아 집계한 것으로 보여 비교하지 않습니다.</li>` : ""}
      ${trim.length ? `<li>개통 전 기록으로 본 앞부분: ${trim.join(", ")}.</li>` : ""}
      <li>평일 ${R.min_wd}일·주말 ${R.min_we}일보다 관측이 적은 역은 ‘관측 부족’으로 둡니다.</li></ul>
      <p><b>점검</b> 같은 역·같은 달 합계를 지도에 쓴 서울시 OA-12252와 비교하면 비율이 ${Math.min(...rat).toFixed(3)}~${Math.max(...rat).toFixed(3)}입니다(일별 자료가 조금 많음). 일별 자료의 모든 날 모양으로 그룹을 다시 매기면 지도 그룹과 ${pct(ag.overall, 1)} 같습니다(${fmt(ag.n)}개 역·연도, 경계에 가까운 역 ${pct(ag.near_boundary, 0)}). 그룹 중심은 24시간을 19칸으로 합쳐 비교합니다.</p>`;
  }

  /* ---------------------------------------------------------------- 이벤트 연결 */
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]");
    if (go) { if (S.playing) stopPlay(); if (go.dataset.cm) S.cmode = go.dataset.cm; showView(go.dataset.go); if (go.dataset.go === "explore" && !S.sid) setTimeout(() => q.focus(), 50); return; }
    const cm = e.target.closest("[data-cm]");
    if (cm) { S.cmode = cm.dataset.cm; if (S.view !== "compare") showView("compare"); else { saveURL(); renderLegend(); renderMap(); renderPanel(); } return; }
    if (e.target.closest("[data-clear]")) { S.sid = null; saveURL(); renderMap(); renderPanel(); return; }
    const sel = e.target.closest("[data-sel]");
    if (sel) { res.classList.remove("on"); q.value = ""; select(sel.dataset.sel); return; }
    const sp = e.target.closest("[data-sel-play]");
    if (sp) { S.sid = sp.dataset.selPlay; renderPlay(); focus(S.sid); return; }
    const ty = e.target.closest("[data-type]");
    if (ty && !ty.disabled) { const k = ty.dataset.type; S.type = S.type === k ? null : k; if (ty.dataset.keep == null) S.sid = null; if (S.view !== "types") showView("types"); else { saveURL(); renderLegend(); renderMap(); renderTypes(); } return; }
    const cx = e.target.closest("[data-cross]");
    if (cx) { S.cross = S.cross === cx.dataset.cross ? null : cx.dataset.cross; renderTypes(); return; }
    if (e.target.closest("[data-treset]")) { S.T = { ...TY.meta.defaults }; tCache = {}; renderLegend(); renderMap(); renderTypes(); return; }
    const gr = e.target.closest("[data-group]");
    if (gr && !gr.disabled) { const g = +gr.dataset.group; S.group = S.group === g ? null : g; renderLegend(); renderMap(); if (S.view !== "groups") showView("groups"); else renderGroups(); return; }
    const yr = e.target.closest("[data-year]");
    if (yr) { setYear(+yr.dataset.year); return; }
    if (e.target.closest("[data-play]")) { S.playing ? stopPlay() : startPlay(); return; }
    if (e.target.closest("[data-stopplay]")) { stopPlay(); return; }
    const rk = e.target.closest("[data-rk]");
    if (rk) { S.rank = rk.dataset.rk; renderPlay(); return; }
    const spd = e.target.closest("[data-sp]");
    if (spd && spd.closest("#speed")) { S.speed = +spd.dataset.sp; document.querySelectorAll("#speed button").forEach((b) => b.classList.toggle("on", b === spd)); if (S.timer) setTimer(true); }
  });
  $("#tplay").onclick = () => setTimer(!S.timer);
  $("#hour").addEventListener("input", (e) => { S.hour = +e.target.value; setTimer(false); renderPlay(); });
  document.addEventListener("keydown", (e) => {
    if (!S.playing || e.target.closest("input,select")) return;
    if (e.key === " ") { e.preventDefault(); setTimer(!S.timer); }
    if (e.key === "ArrowRight") { S.hour = (S.hour + 1) % NH; renderPlay(); }
    if (e.key === "ArrowLeft") { S.hour = (S.hour + NH - 1) % NH; renderPlay(); }
    if (e.key === "Escape") stopPlay();
  });
  $("#openAbout").onclick = () => {
    $("#aboutBody").innerHTML = aboutHTML();
    // 맨 위 목차: 소제목마다 바로가기 칩을 만든다
    const toc = $("#aboutToc");
    if (toc) toc.innerHTML = [...$("#aboutBody").querySelectorAll("h3")].map((h, i) => { h.id = "ab" + i; return `<a href="#ab${i}">${h.textContent}</a>`; }).join("");
    $("#about").classList.add("open");
  };
  $("#closeAbout").onclick = () => $("#about").classList.remove("open");
  map.on("zoomend", () => renderMap());
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { map.invalidateSize(); if (S.playing) drawTimeline(); renderPanel(); }, 150); });

  renderYears(); renderLegend(); renderMap();
  showView(["main", "explore", "types", "groups", "compare", "stories", "tutorial"].includes(S.view) ? S.view : "main");
  if (S.sid) setTimeout(() => focus(S.sid), 300); // 화면 배치가 끝난 뒤 이동
})();
