# METROVERSE 협업 규칙

> 팀원과 Claude가 함께 따르는 규칙입니다. 저장소에 올라가 있고, `CLAUDE.md`가 이 파일을 불러와 Claude도 매 세션 자동으로 읽습니다.

## 브랜치

`main` 하나를 기준으로 두고, 작업마다 짧게 쓰는 브랜치를 따로 만듭니다. (2인 프로젝트라 `develop` 브랜치는 두지 않습니다.)

| 브랜치 | 용도 | 규칙 |
|--------|------|------|
| `main` | 항상 실행되는 최신본 | 직접 커밋·푸시하지 않음. PR로만 합침 |
| `<타입>/<짧은-설명>` | 작업 단위 | `main`에서 만들고, 합친 뒤 삭제 |

브랜치 이름은 아래 커밋 타입을 앞에 붙이고, 설명은 영어 소문자와 `-`로 씁니다.

```
feat/station-search      # 역 검색 기능
fix/heatmap-april-shift  # 2024년 4월 칸 밀림 수정
data/add-2025-monthly    # 2025년 월 자료 추가
analysis/kmeans-k-select # 군집 수 선택 분석
docs/tutorial-step3      # 튜토리얼 3단계 문서
```

**작업 시작 전 점검 (항상)**

작업을 시작하거나 다시 이어갈 때마다, 원격과 상태를 맞춘 뒤 시작합니다.

1. `git fetch origin` 으로 원격 상태를 받아옵니다. (내 파일은 바뀌지 않아 언제 해도 안전합니다.)
2. `git status` 로 뒤처졌는지, 커밋하지 않은 변경이 있는지 확인합니다.
3. 있는 브랜치에 따라 맞춥니다.
   - `main` 이면 `git pull --ff-only`
   - 작업 브랜치면 `git rebase origin/main` (커밋하지 않은 변경은 먼저 커밋하거나 `git stash` 합니다.)
4. 충돌이 나면 멈추고 팀원과 상의합니다. 이미 푸시한 브랜치를 rebase했다면 `git push --force-with-lease` 로 올립니다.

**작업 흐름**

1. `git switch main && git pull` 로 최신 상태를 받습니다.
2. `git switch -c feat/station-search` 로 브랜치를 만듭니다.
3. 작은 단위로 자주 커밋하고 `git push -u origin feat/station-search` 로 올립니다.
4. GitHub에서 `main`으로 PR을 엽니다. 무엇을, 왜 바꿨는지와 확인 방법(화면 캡처 등)을 적습니다.
5. 다른 팀원이 확인(Approve)한 뒤 **Squash and merge** 로 합칩니다.
6. 합친 브랜치는 삭제합니다.

- 한 브랜치에는 한 가지 일만 담습니다. 분석 수정과 화면 수정이 섞이면 나눕니다.
- 작업이 길어지면 `git pull --rebase origin main` 으로 `main`의 변경을 자주 받아 충돌을 줄입니다.
- 원자료·대용량 파일(100MB 이상)과 API 키(`.env`)는 커밋하지 않습니다.

## 동시에 작업할 때 충돌 피하기

충돌은 브랜치가 달라도 **두 사람이 같은 파일의 같은 줄을 고치면** 납니다. 그래서 파일을 나눠 맡습니다.

| 작업 영역 | 고치는 파일 | 건드리지 않는 파일 |
|-----------|-------------|--------------------|
| 분석·지역 맥락·발견한 이야기 | `analysis/`, `data/reference/`, `site/data/`, `site/assets/map-app.js`, `site/index.html`의 stories 섹션 | `site/tutorial.html` |
| 튜토리얼 본문 | `site/tutorial.html`, 필요하면 `site/assets/tutorial/` 아래 새 파일 | `site/index.html`, `site/assets/map-app.js` |

- **스크립트 버전(`?v=`)은 손으로 올리지 않습니다.** `site/index.html` 맨 아래 목록이 모든 파일에 같은 버전을 자동으로 붙입니다. 새 자료 파일을 만들 때만 그 목록에 한 줄 추가합니다(`map-app.js` 위).
- 다른 영역 파일을 꼭 고쳐야 하면, 시작 전에 상대에게 알리고 작게 고쳐 먼저 머지합니다.
- `todo.md`는 자기 영역의 체크 표시만 고칩니다.
- 줄바꿈은 `.gitattributes`로 LF 하나로 통일되어 있습니다. 파일 전체가 바뀐 것처럼 보이면 git 설정을 확인합니다.
- 오래 묵힌 브랜치일수록 충돌이 큽니다. 하루 한 번은 `git fetch origin` → `git rebase origin/main` 합니다.

## 커밋 메시지

[Conventional Commits](https://www.conventionalcommits.org/ko/v1.0.0/) 형식을 따릅니다.

```
<타입>(<범위>): <요약>

<본문 — 선택. 무엇을, 왜 바꿨는지>
```

| 타입 | 쓰는 경우 |
|------|-----------|
| `feat` | 새 기능 (화면, 차트, 인터랙션 등) |
| `fix` | 버그 수정 |
| `data` | 데이터 수집·정제·내보내기 결과 변경 |
| `analysis` | 분석 코드·노트북 (EDA, 군집, 비교) |
| `docs` | README, 튜토리얼 글, 주석 |
| `style` | 디자인·CSS·서식 (동작 변화 없음) |
| `refactor` | 동작은 같고 코드 구조만 바꿈 |
| `chore` | 설정, 패키지, `.gitignore` 등 기타 |

| 범위 | 대상 |
|------|------|
| `site` | 웹사이트 (`site/`) |
| `analysis` | 분석 파이프라인·노트북 (`analysis/`) |
| `data` | 데이터 파일 (`data/`) |
| `docs` | 문서 |

**규칙**

- 요약은 한국어로, 50자 안쪽, 마침표 없이 씁니다. "~함", "~ 추가"처럼 짧게 끝냅니다.
- 범위는 하나로 분명할 때만 붙이고, 애매하면 생략합니다.
- 한 커밋에는 한 가지 변경만 담습니다.
- 본문은 요약과 한 줄 띄우고, 이유가 코드만 봐서 드러나지 않을 때 적습니다.
- PR을 올릴때에는 어떤 작업을 수행했는지 구체적으로, 쉽게 설명한 글을 작성해서 올립니다.
- PR의 approve와 reviewer는 본인을 제외한 상대 예시: tjdwns4570으로 PR을 올릴시에 approve와 reviewer는 dove5518로 설정

**예시**

```
feat(site): 역 검색창에 초성 검색 추가
fix(analysis): 2024년 4월 시간대 칸 밀림 보정
data: 2026년 10월 월 자료 반영
analysis: k=6 선택 근거로 실루엣·ARI 비교 추가
docs: 협업 규칙(브랜치·커밋 컨벤션) 추가
style(site): 모바일에서 히트맵 글자 크기 조정
chore: requirements에 seaborn 버전 고정
```
