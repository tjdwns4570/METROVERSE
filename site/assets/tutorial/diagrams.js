// 튜토리얼 글 사이에 끼우는 도식(개념도·간단한 그림).
// tutorial.html의 소제목 글자를 찾아 그 아래에 <figure class="dg">를 넣는다.
// 소제목을 못 찾으면 그 도식만 조용히 건너뛰므로 글이 바뀌어도 페이지가 깨지지 않는다.
// 코드 블록(<pre>)은 건드리지 않는다 — 코드 색칠은 code-cells.js가 맡는다.
(function () {
  "use strict";

  /* ---------- 스타일 (이 파일이 직접 넣는다: tutorial.html의 CSS와 겹치지 않게) ---------- */
  var css = [
    "figure.dg{margin:28px 0;background:#fff;border:1px solid var(--line,#e3e7ea);border-radius:14px;padding:14px 16px 12px}",
    "figure.dg .dg-t{font-size:12px;font-weight:800;letter-spacing:.08em;color:var(--ac,#0f766e);margin:0 0 8px}",
    "figure.dg .sc{overflow-x:auto}",
    "figure.dg svg{display:block;width:100%;min-width:560px;height:auto;font-family:inherit}",
    "figure.dg figcaption{font-size:13.5px;color:var(--muted,#6b7780);margin-top:10px;line-height:1.65}",
    "figure.dg text{fill:#16202b}",
    "figure.dg .m{fill:#6b7780}",
    "figure.dg .b{font-weight:800}",
  ].join("\n");
  var st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);

  /* ---------- 공용 도우미 ---------- */
  var AC = "#0f766e", ACS = "#e7f4f2", ACB = "#bfe3de", INK = "#16202b", LINE = "#d5dbe0", AMB = "#d97706", VIO = "#6d28d9";

  function rng(seed) { // 같은 그림이 항상 나오도록 시드를 고정한 난수
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(r) { return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()); }
  function mix(c1, c2, t) { // 두 색(#rrggbb) 사이를 t(0~1)만큼 섞는다
    var p = function (c, i) { return parseInt(c.substr(1 + i * 2, 2), 16); };
    var out = "#";
    for (var i = 0; i < 3; i++) { var v = Math.round(p(c1, i) + (p(c2, i) - p(c1, i)) * t); out += (v < 16 ? "0" : "") + v.toString(16); }
    return out;
  }
  function fig(title, svg, caption, label) {
    var f = document.createElement("figure");
    f.className = "dg";
    f.innerHTML = '<div class="dg-t">' + title + '</div><div class="sc">' + svg.replace("<svg ", '<svg role="img" aria-label="' + (label || title) + '" ') + "</div>" +
      (caption ? "<figcaption>" + caption + "</figcaption>" : "");
    return f;
  }
  function arrow(x1, y1, x2, y2, col) {
    col = col || "#8a97a1";
    var a = Math.atan2(y2 - y1, x2 - x1), h = 7;
    var hx = x2 - Math.cos(a) * h, hy = y2 - Math.sin(a) * h, px = Math.sin(a) * 4, py = -Math.cos(a) * 4;
    return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + hx + '" y2="' + hy + '" stroke="' + col + '" stroke-width="2"/>' +
      '<path d="M' + x2 + " " + y2 + " L" + (hx + px) + " " + (hy + py) + " L" + (hx - px) + " " + (hy - py) + 'Z" fill="' + col + '"/>';
  }
  function box(x, y, w, h, fill, stroke) {
    return '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="10" fill="' + fill + '" stroke="' + stroke + '" stroke-width="1.5"/>';
  }
  function txt(x, y, s, o) {
    o = o || {};
    return '<text x="' + x + '" y="' + y + '" font-size="' + (o.s || 15) + '" text-anchor="' + (o.a || "middle") + '"' + (o.b ? ' class="b"' : "") + (o.m ? ' class="m"' : "") + (o.f ? ' fill="' + o.f + '"' : "") + ">" + s + "</text>";
  }

  /* ---------- 1. 하루의 모양 48칸 (2024년 5호선 여의도, site/data/map/metro.json 값) ---------- */
  var YEOUIDO = [0, 91, 135, 342, 490, 406, 453, 696, 732, 927, 1125, 1417, 1937, 4864, 5726, 2364, 2044, 1628, 938, 319, 38, 0, 0, 0,
    0, 94, 868, 4778, 7135, 2735, 1237, 1230, 1168, 1331, 1145, 1076, 1095, 1200, 1412, 667, 353, 293, 254, 146, 74, 0, 0, 0];
  function dayStrip() {
    var x0 = 62, cw = 23.5, h = 30, W = 640, max = 7135, s = '<svg viewBox="0 0 ' + W + ' 176">';
    var names = ["승차", "하차"], ys = [34, 68];
    for (var r = 0; r < 2; r++) {
      s += txt(52, ys[r] + 20, names[r], { a: "end", b: 1 });
      for (var i = 0; i < 24; i++) {
        var v = YEOUIDO[r * 24 + i], on = v === max || v === 5726;
        s += '<rect x="' + (x0 + i * cw) + '" y="' + ys[r] + '" width="' + (cw - 2) + '" height="' + h + '" rx="3" fill="' + mix("#eef6f5", "#0b5e57", Math.sqrt(v / max)) + '"' + (on ? ' stroke="' + INK + '" stroke-width="2.5"' : "") + "/>";
      }
    }
    var lab = ["04시", "08시", "12시", "16시", "20시", "00시"];
    for (var k = 0; k < 6; k++) s += txt(x0 + k * 4 * cw + (cw - 2) / 2, 24, lab[k], { s: 13, m: 1 });
    s += '<rect x="' + x0 + '" y="112" width="14" height="14" rx="3" fill="#fff" stroke="' + INK + '" stroke-width="2.5"/>';
    s += txt(x0 + 22, 124, "가장 진한 칸 — 하차 08–09시(출근), 승차 18–19시(퇴근)", { a: "start", s: 14 });
    s += txt(x0, 156, "적음", { a: "start", s: 12, m: 1 });
    for (var j = 0; j < 10; j++) s += '<rect x="' + (x0 + 34 + j * 14) + '" y="145" width="14" height="14" fill="' + mix("#eef6f5", "#0b5e57", Math.sqrt(j / 9)) + '"/>';
    s += txt(x0 + 34 + 10 * 14 + 6, 156, "많음", { a: "start", s: 12, m: 1 });
    return s + "</svg>";
  }

  /* ---------- 2. API → JSON → 표 ---------- */
  function apiFlow() {
    var s = '<svg viewBox="0 0 640 150">';
    s += box(10, 30, 170, 90, "#fff", LINE) + txt(95, 62, "서울 열린데이터광장", { b: 1 }) + txt(95, 84, "OA-12252 API", { s: 14 }) + txt(95, 104, "CardSubwayTime", { s: 12.5, m: 1 });
    s += arrow(184, 75, 232, 75) + txt(208, 62, "달마다", { s: 12.5, m: 1 }) + txt(208, 96, "1번 요청", { s: 12.5, m: 1 });
    s += box(236, 30, 170, 90, ACS, ACB) + txt(321, 62, "월별 JSON", { b: 1 }) + txt(321, 84, "130개 파일", { s: 14 }) + txt(321, 104, "한 달 약 620행", { s: 12.5, m: 1 });
    s += arrow(410, 75, 458, 75) + txt(434, 62, "합치기", { s: 12.5, m: 1 });
    s += box(462, 30, 168, 90, "#fff", AC) + txt(546, 62, "분석용 표", { b: 1 }) + txt(546, 84, "79,444행", { s: 14 }) + txt(546, 104, "역 × 월 × 48칸", { s: 12.5, m: 1 });
    return s + "</svg>";
  }

  /* ---------- 3. 해마다 바뀌는 형식 (tutorial.html 02단계 표의 내용) ---------- */
  function schemaDrift() {
    var yrs = ["2016", "2017", "2018", "2019", "2020", "2021", "2022", "2023", "2024"], x0 = 150, cw = 54, W = 640;
    var rows = [
      ["호선 열", ["없음", "없음", "있음", "있음", "있음", "있음", "있음", "있음", "있음"], "없음"],
      ["날짜 열 이름", ["날짜", "날짜", "날짜", "날짜", "날짜", "날짜", "수송일자", "수송일자", "수송일자"], "수송일자"],
      ["마지막 시간 열", ["24~", "00~01", "00~01", "24시 이후", "23시 이후", "합 계", "24시 이후", "24시 이후", "24시 이후"], null]
    ];
    var s = '<svg viewBox="0 0 ' + W + ' 238">', i, r;
    for (i = 0; i < 9; i++) s += txt(x0 + i * cw + cw / 2 - 2, 22, yrs[i], { s: 13, m: 1 });
    for (r = 0; r < 3; r++) {
      var y = 34 + r * 44, vals = rows[r][1];
      s += txt(8, y + 24, rows[r][0], { a: "start", s: 13.5, b: 1 });
      for (i = 0; i < 9; i++) {
        // 주황 = 그 줄에서 눈에 띄게 다른 값 (2016–17에는 호선 열이 없다, 2022부터 날짜 열 이름이 바뀐다, 마지막 시간 열은 해마다 다르다)
        var odd = r === 2 ? vals[i] !== "24시 이후" : vals[i] === rows[r][2];
        s += '<rect x="' + (x0 + i * cw) + '" y="' + y + '" width="' + (cw - 4) + '" height="34" rx="6" fill="' + (odd ? "#fff3dc" : "#f3f6f7") + '" stroke="' + (odd ? "#f0c36d" : LINE) + '"/>';
        s += txt(x0 + i * cw + cw / 2 - 2, y + 22, vals[i], { s: vals[i].length > 4 ? 11 : 12.5 });
      }
    }
    s += arrow(320, 172, 320, 200, AC);
    s += box(150, 204, 340, 30, ACS, ACB) + txt(320, 224, "모든 해를 공통 19칸으로 맞춘다", { s: 14, b: 1 });
    return s + "</svg>";
  }

  /* ---------- 4. 소계 칸 밀림 (예시 값) ---------- */
  function subtotal() {
    var hrs = ["11–12시", "12–13시", "13–14시", "14–15시", "15–16시"], x0 = 150, cw = 94;
    var rows = [
      ["정상 파일", [10, 20, 35, 40, 50], -1],
      ["오류 파일", [10, 20, 30, 35, 40], 2],
      ["보정 후", [10, 20, 35, 40, 0], -1]
    ];
    var s = '<svg viewBox="0 0 640 214">', i, r;
    for (i = 0; i < 5; i++) s += txt(x0 + i * cw + cw / 2 - 3, 20, hrs[i], { s: 13, m: 1 });
    for (r = 0; r < 3; r++) {
      var y = 32 + r * 58;
      s += txt(8, y + 28, rows[r][0], { a: "start", s: 14, b: 1 });
      for (i = 0; i < 5; i++) {
        var sub = rows[r][2] === i, v = rows[r][1][i];
        s += '<rect x="' + (x0 + i * cw) + '" y="' + y + '" width="' + (cw - 6) + '" height="40" rx="7" fill="' + (sub ? "#ffe4b8" : "#fff") + '" stroke="' + (sub ? AMB : LINE) + '" stroke-width="' + (sub ? 2 : 1.5) + '"/>';
        s += txt(x0 + i * cw + cw / 2 - 3, y + 26, v, { s: 17, b: sub });
      }
    }
    s += txt(x0 + 2 * cw + cw / 2 - 3, 140, "↑ 소계 = 앞 칸의 합 (10 + 20)", { s: 12.5, f: AMB });
    return s + "</svg>";
  }

  /* ---------- 5. K-means 네 단계 (실제로 계산한 작은 예) ---------- */
  function kmeansSteps() {
    var r = rng(7), blobs = [[0.24, 0.28], [0.74, 0.24], [0.5, 0.78]], P = [], i;
    for (i = 0; i < 36; i++) { var b = blobs[i % 3]; P.push([b[0] + gauss(r) * 0.07, b[1] + gauss(r) * 0.07]); }
    var C0 = [[0.16, 0.84], [0.42, 0.46], [0.9, 0.62]], cols = [AC, AMB, VIO];
    function assign(C) { return P.map(function (p) { var bi = 0, bd = 1e9; for (var k = 0; k < C.length; k++) { var d = Math.pow(p[0] - C[k][0], 2) + Math.pow(p[1] - C[k][1], 2); if (d < bd) { bd = d; bi = k; } } return bi; }); }
    function update(L, C) { return C.map(function (c, k) { var sx = 0, sy = 0, n = 0; for (var q = 0; q < P.length; q++) if (L[q] === k) { sx += P[q][0]; sy += P[q][1]; n++; } return n ? [sx / n, sy / n] : c; }); }
    var L1 = assign(C0), C1 = update(L1, C0), Lf = L1, Cf = C1, it;
    for (it = 0; it < 20; it++) { var Ln = assign(Cf); if (Ln.join() === Lf.join() && it > 0) break; Lf = Ln; Cf = update(Lf, Cf); }
    Lf = assign(Cf);
    var S = 140, pad = 10, titles = ["① 중심 놓기", "② 가까운 중심에 배정", "③ 중심을 평균으로", "④ 반복하면 안정"];
    function px(v) { return pad + v * (S - 2 * pad); }
    function panel(n, ox, labels, centers, ghost) {
      var s = '<g transform="translate(' + ox + ',6)"><rect x="0" y="0" width="' + S + '" height="' + S + '" rx="10" fill="#fafcfc" stroke="' + LINE + '"/>';
      for (var q = 0; q < P.length; q++) s += '<circle cx="' + px(P[q][0]).toFixed(1) + '" cy="' + px(P[q][1]).toFixed(1) + '" r="3.6" fill="' + (labels ? cols[labels[q]] : "#9aa7b0") + '" opacity="0.85"/>';
      if (ghost) for (var g = 0; g < ghost.length; g++) {
        s += '<circle cx="' + px(ghost[g][0]).toFixed(1) + '" cy="' + px(ghost[g][1]).toFixed(1) + '" r="6" fill="#fff" stroke="' + cols[g] + '" stroke-width="2" stroke-dasharray="2 2"/>';
        s += arrow(px(ghost[g][0]), px(ghost[g][1]), px(centers[g][0]), px(centers[g][1]), cols[g]);
      }
      for (var k = 0; k < centers.length; k++) s += '<rect x="' + (px(centers[k][0]) - 6).toFixed(1) + '" y="' + (px(centers[k][1]) - 6).toFixed(1) + '" width="12" height="12" rx="2" transform="rotate(45 ' + px(centers[k][0]).toFixed(1) + " " + px(centers[k][1]).toFixed(1) + ')" fill="' + cols[k] + '" stroke="#fff" stroke-width="2"/>';
      return s + "</g>" + txt(ox + S / 2, S + 30, titles[n], { s: 13.5, b: 1 });
    }
    var s = '<svg viewBox="0 0 640 188">';
    s += panel(0, 6, null, C0) + panel(1, 166, L1, C0) + panel(2, 326, L1, C1, C0) + panel(3, 486, Lf, Cf);
    s += arrow(148, 76, 162, 76) + arrow(308, 76, 322, 76) + arrow(468, 76, 482, 76);
    return s + "</svg>";
  }

  /* ---------- 6. 모든 해를 함께 학습 ---------- */
  function poolYears() {
    var s = '<svg viewBox="0 0 640 262">', i, yrs = [];
    for (i = 2016; i <= 2026; i++) yrs.push(i);
    for (i = 0; i < yrs.length; i++) s += '<rect x="' + (28 + i * 54) + '" y="8" width="48" height="28" rx="14" fill="#fff" stroke="' + LINE + '"/>' + txt(52 + i * 54, 27, yrs[i], { s: 13 });
    s += arrow(320, 40, 320, 62, "#8a97a1");
    s += box(120, 66, 400, 46, ACS, ACB) + txt(320, 86, "모든 역·연도 3,218개를 한꺼번에 K-means 학습", { s: 14.5, b: 1 }) + txt(320, 104, "(6개월 이상 관측한 역·연도만)", { s: 12.5, m: 1 });
    s += arrow(320, 116, 320, 138, "#8a97a1");
    var L = ["A", "B", "C", "D", "E", "F"], cc = ["#1e3a8a", "#3b82f6", "#8b5cf6", "#ca8a04", "#ea7c2a", "#dc2626"];
    for (i = 0; i < 6; i++) s += '<circle cx="' + (194 + i * 50) + '" cy="160" r="16" fill="' + cc[i] + '"/>' + txt(194 + i * 50, 166, L[i], { s: 15, b: 1, f: "#fff" });
    s += txt(320, 196, "고정된 그룹 중심 6개", { s: 13.5, m: 1 });
    s += arrow(320, 202, 320, 220, "#8a97a1");
    var ys = ["2019", "2021", "2024"];
    for (i = 0; i < 3; i++) s += box(30 + i * 200, 224, 180, 30, "#fff", AC) + txt(120 + i * 200, 244, ys[i] + "년 · 가까운 중심에 배정", { s: 12.5 });
    return s + "</svg>";
  }

  /* ---------- 7. 표본의 단위 (깔때기) ---------- */
  function funnel() {
    var rowsD = [
      ["날마다 세면", "수만 개", 300, "#e8edf0", "이웃한 날은 서로 닮아 독립이 아님"],
      ["역·주", "13,621개", 230, "#d3e8e5", "역·주마다 Δ = 주말 − 평일"],
      ["완전 주", "53개", 160, "#a9d4ce", "주마다 모든 역의 평균"],
      ["2주 블록", "29개", 110, AC, "← 검정의 표본"]
    ];
    var s = '<svg viewBox="0 0 640 226">';
    for (var i = 0; i < rowsD.length; i++) {
      var y = 8 + i * 54, w = rowsD[i][2], x = 10 + (300 - w) / 2, dark = i === 3, col = dark ? "#fff" : INK;
      s += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="42" rx="8" fill="' + rowsD[i][3] + '"/>';
      s += txt(160, y + 18, rowsD[i][0], { s: 12.5, b: 1, f: col }) + txt(160, y + 35, rowsD[i][1], { s: 15, b: 1, f: col });
      s += txt(330, y + 26, rowsD[i][4], { a: "start", s: 14, m: !dark, b: dark, f: dark ? AC : null });
    }
    return s + "</svg>";
  }

  /* ---------- 8. 부호 뒤집기 시뮬레이션 (예시) ---------- */
  function signFlip() {
    var r = rng(42), N = 29, x = [], i, j;
    for (i = 0; i < N; i++) x.push(-14.3 + gauss(r) * 1.1);
    var obs = -14.3 /* 본문 05단계의 실제 평균 차이 */, bins = new Array(40).fill(0), lo = -16, hi = 16;
    for (j = 0; j < 10000; j++) {
      var sm = 0; for (i = 0; i < N; i++) sm += (r() < 0.5 ? -1 : 1) * x[i];
      var m = sm / N, b = Math.floor((m - lo) / (hi - lo) * 40); if (b >= 0 && b < 40) bins[b]++;
    }
    var mx = Math.max.apply(null, bins), X0 = 50, W = 560, H = 120, s = '<svg viewBox="0 0 640 214">';
    for (i = 0; i < 40; i++) { var h = bins[i] / mx * H; s += '<rect x="' + (X0 + i * W / 40 + 1) + '" y="' + (150 - h) + '" width="' + (W / 40 - 2) + '" height="' + h + '" fill="' + ACB + '"/>'; }
    s += '<line x1="' + X0 + '" y1="150" x2="' + (X0 + W) + '" y2="150" stroke="#8a97a1"/>';
    var ox = X0 + (obs - lo) / (hi - lo) * W, zx = X0 + (0 - lo) / (hi - lo) * W;
    s += '<line x1="' + ox + '" y1="22" x2="' + ox + '" y2="150" stroke="#dc2626" stroke-width="2.5"/>' + txt(ox + 8, 34, "실제 평균 " + obs.toFixed(1) + "%p", { a: "start", s: 13, b: 1, f: "#dc2626" });
    s += '<line x1="' + zx + '" y1="150" x2="' + zx + '" y2="156" stroke="#8a97a1"/>' + txt(zx, 172, "0", { s: 12.5, m: 1 });
    s += txt(X0, 172, "−16", { s: 12.5, m: 1 }) + txt(X0 + W, 172, "+16", { s: 12.5, m: 1 });
    s += txt(zx, 196, "부호를 10,000번 뒤집어 다시 구한 평균들 (%p)", { s: 13.5 });
    s += txt(zx + 120, 60, "H0가 맞다면", { a: "start", s: 12.5, m: 1 }) + txt(zx + 120, 76, "이 범위에서 나와야 함", { a: "start", s: 12.5, m: 1 });
    return s + "</svg>";
  }

  /* ---------- 9. 역 → 동네 붙이기 ---------- */
  function joinContext() {
    var s = '<svg viewBox="0 0 640 176">';
    s += box(10, 58, 130, 60, "#fff", LINE) + txt(75, 84, "역 좌표", { b: 1 }) + txt(75, 104, "(경도·위도)", { s: 12.5, m: 1 });
    s += arrow(144, 88, 186, 88) + txt(165, 76, "점이 속한", { s: 11.5, m: 1 }) + txt(165, 106, "다각형", { s: 11.5, m: 1 });
    s += box(190, 58, 130, 60, ACS, ACB) + txt(255, 84, "행정동", { b: 1 }) + txt(255, 104, "경계(2024)", { s: 12.5, m: 1 });
    s += arrow(324, 74, 366, 40) + arrow(324, 102, 366, 136);
    s += box(370, 12, 260, 56, "#fff", AC) + txt(500, 36, "종사자밀도비", { b: 1 }) + txt(500, 56, "일자리 ÷ 주민 × 100", { s: 12.5, m: 1 });
    s += box(370, 108, 260, 56, "#fff", AC) + txt(500, 132, "가장 가까운 대학까지 거리", { b: 1, s: 14 }) + txt(500, 152, "OpenStreetMap 캠퍼스 위치", { s: 12.5, m: 1 });
    return s + "</svg>";
  }

  /* ---------- 끼워 넣을 자리 ---------- */
  function afterH3(text, sel) {
    var hs = document.querySelectorAll("h3");
    for (var i = 0; i < hs.length; i++) if (hs[i].textContent.indexOf(text) >= 0) {
      var n = hs[i].nextElementSibling;
      while (n && n.tagName !== "H3") { if (n.matches(sel)) return n; n = n.nextElementSibling; }
    }
    return null;
  }
  function inSection(id, sel) { var s = document.getElementById(id); return s ? s.querySelector(sel) : null; }

  var items = [
    [function () { return inSection("s1", ".eq"); }, function () { return fig("그림으로 보기 · 하루의 모양", dayStrip(), "2024년 5호선 여의도역의 하루 평균 승하차 인원(실제 값). 칸이 진할수록 사람이 많습니다. 이 48칸이 이 튜토리얼에서 말하는 ‘하루의 모양’입니다.", "여의도역의 하루 48칸 히트맵"); }],
    [function () { return afterH3("API로 받기", "ul"); }, function () { return fig("그림으로 보기 · 수집 흐름", apiFlow(), "달마다 한 번씩 요청해 월별 JSON 130개를 받고, 하나의 표로 합칩니다.", "API에서 표까지의 흐름"); }],
    [function () { return afterH3("일별 자료", "table"); }, function () { return fig("그림으로 보기 · 해마다 바뀌는 것", schemaDrift(), "주황 칸이 눈에 띄게 다른 부분입니다(위 표의 내용). 이렇게 형식이 바뀌는 자료(schema drift)는 모든 해가 공통으로 가진 가장 거친 구간에 맞춥니다.", "연도별 파일 형식 차이"); }],
    [function () { return afterH3("숨어 있는 오류", ".callout"); }, function () { return fig("그림으로 보기 · 소계 칸이 끼면", subtotal(), "예시 값입니다. 오류 파일에서는 13–14시 자리에 앞 칸들의 합(10 + 20 = 30)이 들어가 뒤 칸이 한 칸씩 밀립니다. 이 칸을 찾아 빼고 당기면 정상 파일과 같아집니다.", "소계 칸 밀림과 보정 예시"); }],
    [function () { return inSection("s4", "ol"); }, function () { return fig("그림으로 보기 · K-means 네 단계", kmeansSteps(), "점 36개로 실제로 계산한 작은 예입니다. 마름모는 중심, 색은 소속 그룹입니다. 배정과 이동을 반복하면 중심이 더 이상 움직이지 않습니다.", "K-means 네 단계 그림"); }],
    [function () { return afterH3("모든 해를 함께 학습하기", "ul"); }, function () { return fig("그림으로 보기 · 같은 기준으로 비교", poolYears(), "해마다 따로 묶으면 ‘2019년의 A’와 ‘2021년의 A’가 같다는 보장이 없습니다. 중심을 한 번만 학습해 고정하면 해가 달라도 같은 기준으로 비교할 수 있습니다.", "모든 해를 함께 학습하는 흐름"); }],
    [function () { return afterH3("표본의 단위를 정하기", "ol"); }, function () { return fig("그림으로 보기 · 표본을 점점 크게 묶기", funnel(), "막대 길이는 비례하지 않습니다. 독립이 아닌 데이터를 독립으로 세지 않도록, 검정의 단위를 29개 블록까지 키웁니다.", "표본 단위를 키우는 과정"); }],
    [function () { return afterH3("부호 뒤집기 검정", "ol"); }, function () { return fig("그림으로 보기 · 부호 뒤집기 검정", signFlip(), "개념을 보여 주는 예시 시뮬레이션입니다(블록 29개를 −14.3%p 근처로 가정, 실제 블록 값 아님). H0가 맞다면 나올 만한 평균들의 분포(파란 막대) 밖에 실제 평균(빨간 선)이 있으면 p값이 작아집니다.", "부호 뒤집기 시뮬레이션 분포"); }],
    [function () { return afterH3("역이 있는 동네 붙이기", "ul"); }, function () { return fig("그림으로 보기 · 동네 자료 붙이기", joinContext(), "군집이 끝난 뒤에 역 좌표로 행정동을 찾고, 그 동의 지역 자료와 가까운 대학 거리를 붙입니다.", "역 좌표에서 지역 자료로 이어지는 흐름"); }]
  ];

  function run() {
    items.forEach(function (it) {
      try {
        var at = it[0]();
        if (!at) return;
        var nx = at.nextElementSibling;
        if (nx && nx.classList.contains("dg")) return; // 이미 넣었다
        at.parentNode.insertBefore(it[1](), at.nextSibling);
      } catch (e) { if (window.console) console.warn("diagrams.js:", e); }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run); else run();
})();
