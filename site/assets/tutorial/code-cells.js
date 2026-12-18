// 튜토리얼 코드 블록에 코랩(Colab)처럼 문법 색을 입힌다.
// tutorial.html의 모든 <pre><code>를 읽어 Python 문법 단위로 <span class="t-…">를 씌운다.
// 외부 라이브러리 없이 동작하므로 file://로 열어도 색이 보인다.
(function () {
  var KW_CTRL = "import from as return if elif else for while in not and or is break continue try except finally with raise assert yield pass lambda del global nonlocal".split(" ");
  var KW_DEF = "def class True False None".split(" ");
  var BUILTIN = "print len range int float str list dict set tuple abs sum min max sorted enumerate zip map filter open isinstance round any all type super object".split(" ");
  var SHELL_START = /^(python|pip|jupyter|cd|git|source)\b/;

  // 순서가 중요하다: 주석 → 문자열 → 데코레이터 → 숫자 → 이름 → 나머지
  var TOKEN = new RegExp([
    "(#[^\\n]*)",                                                    // 1 주석
    "((?:[rRbBuU]|[fF][rR]?|[rR][fF])?(?:\"\"\"[\\s\\S]*?\"\"\"|'''[\\s\\S]*?'''|\"(?:\\\\.|[^\"\\\\\\n])*\"|'(?:\\\\.|[^'\\\\\\n])*'))", // 2 문자열
    "(@[A-Za-z_][\\w.]*)",                                           // 3 데코레이터
    "(\\b\\d[\\d_]*(?:\\.\\d+)?(?:[eE][-+]?\\d+)?\\b)",              // 4 숫자
    "([A-Za-z_\\u00C0-\\uFFFF][\\w\\u00C0-\\uFFFF]*)",               // 5 이름
  ].join("|"), "g");

  function esc(s) {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function span(cls, s) {
    return '<span class="t-' + cls + '">' + esc(s) + "</span>";
  }

  function highlightPython(src) {
    var out = "", last = 0, prev = "", m;
    TOKEN.lastIndex = 0;
    while ((m = TOKEN.exec(src))) {
      out += esc(src.slice(last, m.index));
      var s = m[0];
      if (m[1]) out += span("com", s);
      else if (m[2]) out += span("str", s);
      else if (m[3]) out += span("dec", s);
      else if (m[4]) out += span("num", s);
      else {
        var after = src.slice(TOKEN.lastIndex).match(/^\s*\(/);
        if (prev === "def") out += span("fn", s);
        else if (prev === "class") out += span("cls", s);
        else if (KW_CTRL.indexOf(s) >= 0) out += span("kw", s);
        else if (KW_DEF.indexOf(s) >= 0) out += span("kd", s);
        else if (s === "self") out += span("self", s);
        else if (BUILTIN.indexOf(s) >= 0 && after) out += span("bi", s);
        else if (after) out += span("call", s);
        else out += esc(s);
        prev = s;
      }
      if (!m[5]) prev = "";
      last = TOKEN.lastIndex;
    }
    return out + esc(src.slice(last));
  }

  // 터미널 명령 블록은 명령 이름과 주석만 색칠한다
  function highlightShell(src) {
    return src.split("\n").map(function (line) {
      var i = line.indexOf("  #");
      var cmd = i >= 0 ? line.slice(0, i) : line, com = i >= 0 ? line.slice(i) : "";
      var head = cmd.match(/^(\s*)(\S+)([\s\S]*)$/);
      var body = head ? esc(head[1]) + span("kw", head[2]) + esc(head[3]) : esc(cmd);
      return body + (com ? span("com", com) : "");
    }).join("\n");
  }

  document.querySelectorAll("pre > code").forEach(function (code) {
    var src = code.textContent;
    var first = (src.match(/^\s*(\S[^\n]*)/) || ["", ""])[1];
    var shell = SHELL_START.test(first);
    code.innerHTML = shell ? highlightShell(src) : highlightPython(src);
    code.parentNode.classList.add("cell", shell ? "cell-shell" : "cell-py");
  });
})();
