/* METROVERSE 화면 컨트롤러 — data-mv="..." 속성이 붙은 요소를 찾아 기능을 연결한다.
   디자인마다 HTML 배치만 다르고 동작은 같다. 선택한 역·조건은 주소(URL)에 남겨
   다른 화면이나 튜토리얼에서 돌아와도 이어진다. */
(function () {
  const $ = (sel, root = document) => root.querySelector(`[data-mv="${sel}"]`);
  const $$ = (sel, root = document) => [...root.querySelectorAll(`[data-mv="${sel}"]`)];
  const APP = { state: {}, hooks: {}, tpl: {} };
  const qs = new URLSearchParams(location.search);
  const st = (APP.state = {
    sid: qs.get("st") || "L2-222", cond: qs.get("cond") || "weekday", month: +(qs.get("m") || 0),
    unit: qs.get("unit") || "count", heat: "total", table: false, q: "", line: "",
    k: null, group: null, gsel: null,
    cmpSid: qs.get("st") || "L2-222", cmpA: "weekday", cmpB: "weekend", cmpUnit: "count",
  });
  APP.on = (ev, fn) => (APP.hooks[ev] = APP.hooks[ev] || []).push(fn);
  const emit = (ev, ...a) => (APP.hooks[ev] || []).forEach((f) => f(...a));
  const css = (n, fb) => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || fb;
  function saveURL() {
    const p = new URLSearchParams(location.search);
    p.set("st", st.sid); p.set("cond", st.cond); st.month ? p.set("m", st.month) : p.delete("m"); p.set("unit", st.unit);
    history.replaceState(null, "", `${location.pathname}?${p}${location.hash}`);
  }

  /* -------------------------------------------------- 기본 템플릿 (디자인이 덮어쓸 수 있음) */
  APP.tpl.stationItem = (s, sel) => `
    <button class="mv-item${sel ? " is-sel" : ""}" data-id="${s.id}" aria-pressed="${sel}">
      ${MV.lineBadge(s.line)}<span class="mv-item-name">${s.name}</span>
      <span class="mv-item-meta">${s.days}일 · ${MV.fmt(s.avg)}</span></button>`;
  APP.tpl.groupTab = (g, sel, color) => `
    <button class="mv-gtab${sel ? " is-sel" : ""}" data-g="${g.id}" style="--g:${color}" aria-pressed="${sel}">
      <b>${g.letter}</b><span>${g.name}</span><small>${g.n}개 역</small><span class="mv-gspark"></span></button>`;
  APP.tpl.memberItem = (s, tags, color) => `
    <button class="mv-member" data-id="${s.id}" style="--g:${color}">
      ${MV.lineBadge(s.line)}<span>${s.name}</span>${tags.map((t) => `<em class="mv-tag mv-tag-${t[0]}">${t[1]}</em>`).join("")}
      <small>${MV.pct(s._fit, 0)}</small></button>`;

  /* -------------------------------------------------- 그룹(군집) — k를 바꿔도 같은 형식 */
  function vec(s) { const v = [...s.wd_on, ...s.wd_off]; const t = v.reduce((a, b) => a + b, 0) || 1; return v.map((x) => x / t); }
  function l1(a, b) { let d = 0; for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]); return d; }
  function l2(a, b) { let d = 0; for (let i = 0; i < a.length; i++) d += (a[i] - b[i]) ** 2; return Math.sqrt(d); }
  APP.groupsFor = function (k) {
    const C = MV.S.cluster;
    if (!k || k === C.k) {
      return C.groups.map((g) => ({ ...g, cen: [...g.on, ...g.off],
        members: MV.S.stations.filter((s) => s.group === g.id) }));
    }
    const alt = C.alt[k];
    return alt.centroids.map((cen, gi) => {
      const members = MV.S.stations.filter((s, i) => alt.labels[i] === gi);
      return { id: gi, letter: "ABCDEFGH"[gi], name: alt.names[gi], n: members.length, cen,
        on: cen.slice(0, 20), off: cen.slice(20), members };
    });
  };
  APP.nearestGroup = function (shareVec, groups) {
    let best = 0, bd = 1e9;
    groups.forEach((g, i) => { const d = l2(shareVec, g.cen); if (d < bd) { bd = d; best = i; } });
    return best;
  };
  APP.groupOf = function (sid, k) {
    const s = MV.byId[sid];
    if (!k || k === MV.S.cluster.k) return s.group;
    return MV.S.cluster.alt[k].labels[MV.S.stations.indexOf(s)];
  };

  /* -------------------------------------------------- 요약 */
  function renderSummary() {
    const M = MV.S.meta;
    const avg = MV.S.eda.daily_total.reduce((a, b) => a + b, 0) / M.n_days;
    $$("sum-period").forEach((e) => (e.textContent = `${M.period[0].replaceAll("-", ".")} – ${M.period[1].slice(5).replace("-", ".")}`));
    $$("sum-days").forEach((e) => (e.textContent = `${M.n_days}일`));
    $$("sum-stations").forEach((e) => (e.textContent = `${M.n_stations}개`));
    $$("sum-avg").forEach((e) => (e.textContent = `${(avg / 10000).toFixed(0)}만 명`));
    $$("sum-k").forEach((e) => (e.textContent = `${MV.S.cluster.k}개`));
    $$("about").forEach((e) => (e.innerHTML = MV.aboutHTML()));
  }

  /* -------------------------------------------------- 데이터 탐험 */
  function renderLines() {
    const box = $("lines"); if (!box) return;
    const lines = ["", ...Object.keys(MV.LINE_COLORS)];
    box.innerHTML = lines.map((l) => `<button class="mv-chip${st.line === l ? " is-sel" : ""}" data-line="${l}" ${l ? `style="--c:${MV.LINE_COLORS[l]}"` : ""}>${l ? l : "전체"}</button>`).join("");
    box.onclick = (e) => { const b = e.target.closest("[data-line]"); if (!b) return; st.line = b.dataset.line; renderLines(); renderList(); };
  }
  function renderList() {
    const box = $("list"); if (!box) return;
    const items = MV.filterStations({ q: st.q, line: st.line });
    box.innerHTML = items.length ? items.map((s) => APP.tpl.stationItem(s, s.id === st.sid)).join("")
      : `<p class="mv-empty">‘${st.q}’에 맞는 역이 없습니다.</p>`;
    $$("list-count").forEach((e) => (e.textContent = `${items.length}개 역`));
    const sel = box.querySelector(".is-sel");
    if (sel && APP._scrollList) { // 페이지는 움직이지 않고 목록 안에서만 스크롤
      const top = sel.offsetTop - box.offsetTop;
      if (top < box.scrollTop || top > box.scrollTop + box.clientHeight - sel.offsetHeight) box.scrollTop = top - box.clientHeight / 3;
    }
  }
  APP.select = async function (sid, opts = {}) {
    st.sid = sid; st.cmpSid = sid; APP._scrollList = opts.scroll !== false;
    renderList(); saveURL(); await renderExplore(); emit("station", MV.byId[sid]);
    if (opts.compare !== false) renderCompare();
  };
  async function renderExplore() {
    const s = MV.byId[st.sid]; if (!s || !$("curve")) return;
    const rows = await MV.getStation(s.id);
    const cond = MV.cond(st.cond, st.month);
    let agg = MV.aggregate(rows, cond);
    const share = st.unit === "share";
    const shown = share ? MV.share(agg) : agg;
    const g = MV.groups[s.group];
    $$("station-name").forEach((e) => (e.innerHTML = `${s.name}`));
    $$("station-line").forEach((e) => (e.innerHTML = MV.lineBadge(s.line)));
    $$("station-full").forEach((e) => (e.textContent = s.full !== s.name ? s.full : ""));
    $$("station-meta").forEach((e) => (e.innerHTML =
      `<span><b>${cond.label}</b> 관측 ${agg.days}일 / 전체 ${s.days}일</span>` +
      `<span>하루 평균 승차+하차 <b>${MV.fmt(agg.total)}명</b></span>` +
      `<span>패턴 그룹 <a href="#groups" data-goto-group="${s.group}" class="mv-gchip" style="--g:${MV.groupColor(s.group)}">${g.letter} · ${g.name}</a></span>`));
    if (!agg.days) {
      $("curve").innerHTML = `<p class="mv-empty">이 조건에는 관측일이 없습니다 (자료 없음).</p>`;
      return;
    }
    const series = [
      { label: "승차", values: shown.on, color: css("--mv-on", "#0f766e") },
      { label: "하차", values: shown.off, color: css("--mv-off", "#7c5cbf"), dash: "6 5" },
    ];
    MV.curve($("curve"), { series, unit: share ? "share" : "count", height: +($("curve").dataset.h || 270),
      note: `${cond.label} 평균 · ${agg.days}일`, area: true });
    if ($("table")) {
      $("table").hidden = !st.table;
      if (st.table) MV.table($("table"), { series, unit: share ? "share" : "count" });
    }
    if ($("heat")) {
      MV.heatmap($("heat"), { rows, mode: st.heat, height: +($("heat").dataset.h || 190) });
    }
    // 관찰 질문
    const mOn = agg.on.slice(1, 4).reduce((a, b) => a + b, 0), mOff = agg.off.slice(1, 4).reduce((a, b) => a + b, 0);
    const more = mOff > mOn ? "내리는" : "타는";
    const ratio = Math.max(mOn, mOff) / Math.max(Math.min(mOn, mOff), 1);
    $$("observe-answer").forEach((e) => (e.innerHTML =
      `${cond.label} 06–09시에 <b>${more} 사람이 ${ratio.toFixed(1)}배</b> 많습니다 (승차 ${MV.fmt(mOn)} · 하차 ${MV.fmt(mOff)}명/일). ` +
      `이 관찰만으로 역 주변이 어떤 곳인지 단정하지는 않습니다.`));
  }
  function bindExplore() {
    const inp = $("search");
    if (inp) inp.addEventListener("input", () => { st.q = inp.value; APP._scrollList = false; renderList(); });
    if (inp) inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") { const f = MV.filterStations({ q: st.q, line: st.line })[0]; if (f) APP.select(f.id); }
    });
    const list = $("list");
    if (list) list.addEventListener("click", (e) => { const b = e.target.closest("[data-id]"); if (b) APP.select(b.dataset.id, { scroll: false }); });
    $$("cond").forEach((box) => box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-cond]"); if (!b) return;
      st.cond = b.dataset.cond; syncToggles(); saveURL(); renderExplore();
    }));
    const msel = $("month");
    if (msel) {
      msel.innerHTML = `<option value="0">연간</option>` + [...Array(12)].map((_, i) => `<option value="${i + 1}">${i + 1}월</option>`).join("");
      msel.value = st.month;
      msel.addEventListener("change", () => { st.month = +msel.value; saveURL(); renderExplore(); });
    }
    $$("unit").forEach((box) => box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-unit]"); if (!b) return;
      st.unit = b.dataset.unit; syncToggles(); saveURL(); renderExplore();
    }));
    $$("heatmode").forEach((box) => box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-heat]"); if (!b) return;
      st.heat = b.dataset.heat; syncToggles(); renderExplore();
    }));
    $$("tabletoggle").forEach((b) => b.addEventListener("click", () => {
      st.table = !st.table; b.setAttribute("aria-pressed", st.table); b.textContent = st.table ? "표 닫기" : "표 보기"; renderExplore();
    }));
    $$("observe-btn").forEach((b) => b.addEventListener("click", () => {
      $$("observe-answer").forEach((e) => (e.hidden = !e.hidden));
      b.textContent = b.textContent.includes("확인") ? "답 숨기기" : "데이터로 확인하기";
    }));
    document.addEventListener("click", (e) => {
      const a = e.target.closest("[data-goto-group]");
      if (a) { st.group = +a.dataset.gotoGroup; st.k = MV.S.cluster.k; st.gsel = st.sid; syncK(); renderGroups(); }
      const gs = e.target.closest("[data-goto-group-self]");
      if (gs) { st.k = null; st.group = MV.byId[st.sid].group; st.gsel = st.sid; syncK(); renderGroups(); }
      const c = e.target.closest("[data-goto-compare]");
      if (c) { st.cmpSid = st.sid; renderCompare(); }
    });
  }
  function syncToggles() {
    document.querySelectorAll("[data-cond]").forEach((b) => b.classList.toggle("is-sel", b.dataset.cond === st.cond));
    document.querySelectorAll("[data-unit]").forEach((b) => b.classList.toggle("is-sel", b.dataset.unit === st.unit));
    document.querySelectorAll("[data-heat]").forEach((b) => b.classList.toggle("is-sel", b.dataset.heat === st.heat));
    document.querySelectorAll("[data-cmpunit]").forEach((b) => b.classList.toggle("is-sel", b.dataset.cmpunit === st.cmpUnit));
  }

  /* -------------------------------------------------- 패턴 그룹 */
  function syncK() { const ks = $("k-select"); if (ks) ks.value = st.k || MV.S.cluster.k; }
  function renderGroups() {
    const tabs = $("group-tabs"); if (!tabs) return;
    const k = st.k || MV.S.cluster.k;
    const groups = APP.groupsFor(k);
    if (st.group === null || st.group >= groups.length) st.group = APP.groupOf(st.sid, k);
    tabs.innerHTML = groups.map((g) => APP.tpl.groupTab(g, g.id === st.group, MV.groupColor(g.id))).join("");
    tabs.querySelectorAll(".mv-gtab").forEach((b, i) => { const sp = b.querySelector(".mv-gspark"); if (sp) MV.spark(sp, groups[i].on, groups[i].off, MV.groupColor(i), 40); });
    const g = groups[st.group], color = MV.groupColor(g.id);
    const series = [
      { label: `${g.letter} 중심 · 승차`, values: g.on, color, width: 3 },
      { label: `${g.letter} 중심 · 하차`, values: g.off, color, dash: "6 5", width: 3 },
    ];
    let selS = st.gsel && MV.byId[st.gsel];
    if (selS && APP.groupOf(selS.id, k) !== g.id) selS = null;
    if (selS) {
      const v = vec(selS);
      series.push({ label: `${selS.name} ${selS.line} · 승차`, values: v.slice(0, 20), color: css("--mv-cmp", "#374151"), width: 1.6, opacity: 0.9 });
      series.push({ label: `${selS.name} ${selS.line} · 하차`, values: v.slice(20), color: css("--mv-cmp", "#374151"), width: 1.6, dash: "3 3", opacity: 0.9 });
    }
    MV.curve($("group-curve"), { series, unit: "share", height: +($("group-curve").dataset.h || 260), note: "평일 · 하루 합 = 100%" });
    // 소속 역
    const mem = g.members.map((s) => ({ ...s, _fit: 1 - 0.5 * l1(vec(s), g.cen), _d: l2(vec(s), g.cen) }));
    const others = groups.filter((x) => x.id !== g.id);
    mem.forEach((s) => { const v = vec(s); const d2 = Math.min(...others.map((o) => l2(v, o.cen))); s._margin = s._d / d2; s._second = others.find((o) => l2(v, o.cen) === d2); });
    const byFit = [...mem].sort((a, b) => b._fit - a._fit);
    const reps = new Set(byFit.slice(0, 3).map((s) => s.id));
    const bnd = new Set([...mem].sort((a, b) => b._margin - a._margin).slice(0, 4).map((s) => s.id));
    $("group-list").innerHTML = byFit.map((s) => APP.tpl.memberItem(s,
      [...(reps.has(s.id) ? [["rep", "대표"]] : []), ...(bnd.has(s.id) ? [["bnd", `경계 → ${s._second.letter}`]] : []),
        ...(s.id === st.gsel ? [["sel", "선택"]] : [])], color)).join("");
    const f = g.features || {};
    const mOn = g.on.slice(1, 4).reduce((a, b) => a + b, 0), mOff = g.off.slice(1, 4).reduce((a, b) => a + b, 0);
    const eOn = g.on.slice(12, 15).reduce((a, b) => a + b, 0), eOff = g.off.slice(12, 15).reduce((a, b) => a + b, 0);
    const weStay = g.members.filter((s) => s.we_group === g.id).length;
    $$("group-info").forEach((e) => (e.innerHTML = `
      <div class="mv-ginfo-head" style="--g:${color}"><b>${g.letter}</b><div><strong>${g.name}</strong><small>${g.n}개 역 · 평일 하루 합 = 100%로 나눈 시간대 비중</small></div></div>
      <dl class="mv-ginfo-dl">
        <div><dt>아침 06–09시</dt><dd>하차 ${MV.pct(mOff)} · 승차 ${MV.pct(mOn)}</dd></div>
        <div><dt>저녁 17–20시</dt><dd>승차 ${MV.pct(eOn)} · 하차 ${MV.pct(eOff)}</dd></div>
        ${k === MV.S.cluster.k ? `<div><dt>주말에도 이 그룹에 가까운 역</dt><dd>${weStay} / ${g.n}개</dd></div>` : ""}
      </dl>
      ${selS ? `<p class="mv-ginfo-sel"><b>${selS.name} ${selS.line}</b>: 중심 곡선과 일치도 ${MV.pct(mem.find((m) => m.id === selS.id)._fit, 0)} <button class="mv-link" data-explore="${selS.id}">상세 탐험 →</button></p>`
        : `<p class="mv-ginfo-sel">역을 누르면 중심 곡선과 겹쳐 봅니다.</p>`}`));
    emit("groups", { k, groups, g });
  }
  function bindGroups() {
    const tabs = $("group-tabs"); if (!tabs) return;
    tabs.addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (b) { st.group = +b.dataset.g; st.gsel = null; renderGroups(); } });
    $("group-list").addEventListener("click", (e) => { const b = e.target.closest("[data-id]"); if (b) { st.gsel = b.dataset.id; renderGroups(); } });
    document.addEventListener("click", (e) => {
      const b = e.target.closest("[data-explore]");
      if (b) { APP.select(b.dataset.explore); const t = document.getElementById("explore"); if (t) t.scrollIntoView({ behavior: "smooth" }); emit("goto", "explore"); }
    });
    const ks = $("k-select");
    if (ks) {
      ks.innerHTML = Object.keys(MV.S.cluster.alt).map((k) => `<option value="${k}">k = ${k}${+k === MV.S.cluster.k ? " (선정)" : ""}</option>`).join("");
      ks.value = MV.S.cluster.k;
      ks.addEventListener("change", () => { st.k = +ks.value; st.group = null; st.gsel = null; renderGroups();
        const m = MV.S.cluster.metrics.find((r) => r.k === st.k);
        $$("k-metrics").forEach((e) => (e.innerHTML = `실루엣 ${m.silhouette} · 안정성(ARI) ${m.stability} · 가장 작은 그룹 ${m.min_size}개 역`)); });
      const m = MV.S.cluster.metrics.find((r) => r.k === MV.S.cluster.k);
      $$("k-metrics").forEach((e) => (e.innerHTML = `실루엣 ${m.silhouette} · 안정성(ARI) ${m.stability} · 가장 작은 그룹 ${m.min_size}개 역`));
    }
  }

  /* -------------------------------------------------- 패턴 비교 */
  const CMP_OPTS = () => [["weekday", "평일"], ["weekend", "주말·공휴일"], ["sat", "토요일"], ["sunhol", "일요일·공휴일"],
    ...[...Array(12)].map((_, i) => [`m${i + 1}`, `${i + 1}월 전체`])];
  const parseCond = (v) => v.startsWith("m") ? MV.cond("all", +v.slice(1)) : MV.cond(v);
  async function renderCompare() {
    const box = $("cmp-curve"); if (!box) return;
    const s = MV.byId[st.cmpSid]; const rows = await MV.getStation(s.id);
    const A = parseCond(st.cmpA), B = parseCond(st.cmpB);
    const a = MV.aggregate(rows, A), b = MV.aggregate(rows, B);
    const sa = MV.share(a), sb = MV.share(b);
    const share = st.cmpUnit === "share";
    const ca = css("--mv-cond-a", "#0f766e"), cb = css("--mv-cond-b", "#c2410c");
    const pa = share ? sa : a, pb = share ? sb : b;
    $$("cmp-title").forEach((e) => (e.innerHTML = `${MV.lineBadge(s.line)} ${s.name} · ${A.label} vs ${B.label}`));
    MV.curve(box, { unit: share ? "share" : "count", height: +(box.dataset.h || 270), series: [
      { label: `${A.label} 승차`, values: pa.on, color: ca }, { label: `${A.label} 하차`, values: pa.off, color: ca, dash: "6 5" },
      { label: `${B.label} 승차`, values: pb.on, color: cb }, { label: `${B.label} 하차`, values: pb.off, color: cb, dash: "6 5" }] });
    if ($("cmp-diff")) MV.curve($("cmp-diff"), { unit: "diff", height: +($("cmp-diff").dataset.h || 170), note: `${B.label} − ${A.label} (시간대 비중)`, series: [
      { label: "승차 비중 차이", values: sb.on.map((v, i) => v - sa.on[i]), color: css("--mv-on", "#0f766e"), bars: true },
      { label: "하차 비중 차이", values: sb.off.map((v, i) => v - sa.off[i]), color: css("--mv-off", "#7c5cbf"), dash: "6 5" }] });
    const groups = APP.groupsFor(MV.S.cluster.k);
    const ga = groups[APP.nearestGroup([...sa.on, ...sa.off], groups)], gb = groups[APP.nearestGroup([...sb.on, ...sb.off], groups)];
    const tvd = 0.5 * l1([...sa.on, ...sa.off], [...sb.on, ...sb.off]);
    const chg = a.total ? b.total / a.total - 1 : 0;
    $$("cmp-stats").forEach((e) => (e.innerHTML = `
      <div><dt>이용량 (하루 평균)</dt><dd>${MV.fmt(a.total)} → <b>${MV.fmt(b.total)}명</b> <span class="${chg < 0 ? "mv-down" : "mv-up"}">${chg > 0 ? "+" : ""}${(chg * 100).toFixed(0)}%</span><small>관측 ${a.days}일 / ${b.days}일</small></dd></div>
      <div><dt>형태 차이</dt><dd><b>${(tvd * 100).toFixed(0)}%</b><small>시간대 비중이 달라진 몫 (0% = 같은 모양)</small></dd></div>
      <div><dt>가까운 그룹</dt><dd><span class="mv-gchip" style="--g:${MV.groupColor(ga.id)}">${ga.letter}</span> → <span class="mv-gchip" style="--g:${MV.groupColor(gb.id)}">${gb.letter}</span>
        <small>${ga.id === gb.id ? "같은 그룹 중심에 가장 가깝다" : `${gb.name} 중심에 더 가까워진다 (경계 이동은 불확실)`}</small></dd></div>`));
  }
  function bindCompare() {
    const ss = $("cmp-station"); if (!ss) return;
    const byLine = {};
    MV.S.stations.forEach((s) => (byLine[s.line] = byLine[s.line] || []).push(s));
    ss.innerHTML = Object.entries(byLine).map(([l, arr]) => `<optgroup label="${l}">${arr.map((s) => `<option value="${s.id}">${s.name} (${l})</option>`).join("")}</optgroup>`).join("");
    ss.value = st.cmpSid;
    ss.addEventListener("change", () => { st.cmpSid = ss.value; renderCompare(); });
    APP.on("station", (s) => (ss.value = s.id));
    [["cmp-a", "cmpA"], ["cmp-b", "cmpB"]].forEach(([sel, key]) => {
      const e = $(sel); if (!e) return;
      e.innerHTML = CMP_OPTS().map(([v, l]) => `<option value="${v}">${l}</option>`).join("");
      e.value = st[key];
      e.addEventListener("change", () => { st[key] = e.value; renderCompare(); });
    });
    $$("cmpunit").forEach((box) => box.addEventListener("click", (e) => {
      const b = e.target.closest("[data-cmpunit]"); if (!b) return; st.cmpUnit = b.dataset.cmpunit; syncToggles(); renderCompare();
    }));
  }

  /* -------------------------------------------------- 이야기 미리보기용 두 역 비교 */
  async function renderStoryCurves() {
    for (const box of $$("story-curve")) {
      const ids = box.dataset.ids.split(",");
      const colors = [css("--mv-cond-a", "#0f766e"), css("--mv-cond-b", "#c2410c")];
      const series = [];
      for (const [i, id] of ids.entries()) {
        const s = MV.byId[id], v = vec(s);
        series.push({ label: `${s.name} ${s.line} 승차`, values: v.slice(0, 20), color: colors[i] });
        series.push({ label: `${s.name} ${s.line} 하차`, values: v.slice(20), color: colors[i], dash: "6 5" });
      }
      MV.curve(box, { series, unit: "share", height: +(box.dataset.h || 220), note: "평일 · 하루 합 = 100%" });
    }
    $$("facts").forEach((e) => emit("facts", e, MV.facts()));
  }

  APP.renderGroups = () => renderGroups();
  APP.renderCompare = () => renderCompare();
  APP.start = async function () {
    await MV.load();
    renderSummary();
    renderLines(); bindExplore(); renderList(); syncToggles();
    bindGroups(); bindCompare();
    await APP.select(st.sid, { scroll: true });
    renderGroups();
    renderStoryCurves();
    emit("ready", MV.S);
  };
  window.APP = APP;
})();
