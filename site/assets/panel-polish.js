// 지도 화면 왼쪽 패널의 긴 설명 글을 읽기 쉽게 줄인다.
//  1) 소제목 바로 뒤의 긴 설명 문단: 첫 문장만 보이고 나머지는 "더 읽기"로 접는다.
//  2) 자료·정의를 설명하는 작은 글(.note): "자료·정의 보기" 접기 항목으로 감싼다. 경고(.note.warn)는 그대로 둔다.
// 글을 지우지 않고 접기만 하므로 내용은 같다. map-app.js가 패널을 다시 그릴 때마다 MutationObserver가 다시 적용한다.
// map-app.js(지도·상태·화면 함수)는 읽지도 고치지도 않는다.
(function () {
  "use strict";
  var panel = document.getElementById("panel");
  if (!panel || !window.MutationObserver) return;

  var MIN_NOTE = 70;   // 이보다 짧은 .note는 접지 않는다
  var MIN_LEAD = 85;   // 이보다 짧은 소개 문단은 접지 않는다
  var SENT = /([다요]\.)\s+/;

  function skip(el) {
    // 이야기 카드·접기 항목 안, 질문 상자·발견 줄 안의 문단은 건드리지 않는다
    return !!el.closest(".story, details, .q, .steps, .drawer, .find");
  }

  function foldNote(p) {
    if (p.dataset.pp || p.classList.contains("warn") || skip(p)) return;
    p.dataset.pp = "1";
    if ((p.textContent || "").trim().length < MIN_NOTE) return;
    var d = document.createElement("details");
    d.className = "tblbox";
    d.innerHTML = "<summary>자료·정의 보기</summary>";
    p.parentNode.insertBefore(d, p);
    d.appendChild(p);
  }

  function foldLead(p) {
    if (p.dataset.pp || p.className || skip(p)) return;
    p.dataset.pp = "1";
    var html = p.innerHTML;
    if ((p.textContent || "").trim().length < MIN_LEAD) return;
    var m = SENT.exec(html);
    if (!m) return;
    var cut = m.index + m[1].length;
    var rest = html.slice(cut).trim();
    if (!rest) return;
    p.innerHTML = html.slice(0, cut);
    var d = document.createElement("details");
    d.className = "tblbox lead-more";
    d.innerHTML = "<summary>더 읽기</summary><p>" + rest + "</p>";
    p.parentNode.insertBefore(d, p.nextSibling);
  }

  function run() {
    // 소개 문단: 소제목 바로 뒤 문단, 그리고 역·유형 패널 바로 아래의 class 없는 일반 문단
    panel.querySelectorAll(".view.on > h2 + p, #station > p:not([class]), #typeBox > p:not([class])").forEach(foldLead);
    panel.querySelectorAll("p.note").forEach(foldNote);
  }

  // 화면 전환은 .view의 class 변경이라 속성도 함께 본다
  var OPT = { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] };
  var busy = false;
  var obs = new MutationObserver(function () {
    if (busy) return;
    busy = true;
    obs.disconnect();
    try { run(); } finally {
      obs.observe(panel, OPT);
      busy = false;
    }
  });
  obs.observe(panel, OPT);
  run();
})();
