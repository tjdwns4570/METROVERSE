# METROVERSE 🚇

> **같은 지하철, 서로 다른 하루**
> 지하철 데이터로 읽는 서울의 생활 패턴

서울의 역들은 어떤 하루의 리듬을 공유할까?
시간대별 승하차 데이터에서 공통점과 차이를 발견하고, 비슷한 역을 묶은 뒤 지역의 생활 맥락과 연결해 해석합니다.
사용자는 웹사이트에서 그 **탐색 과정을 직접 따라가는** 데이터 사이언스 웹 튜토리얼입니다.

숭실대학교 컴퓨터학부 · AI데이터분석및실습 프로젝트

---

## 분석 질문

| # | 질문 | 확인할 내용 |
|---|------|-------------|
| 01 | 어떤 패턴이 있나? | 전체 이용량 분포, 승차·하차 차이, 시간대·요일·월별 변화 |
| 02 | 어느 역이 비슷한가? | 이용 규모를 분리한 시간대 비중으로 군집분석 |
| 03 | 같은 그룹은 무엇을 공유하나? | 공식 지역 자료로 업무·주거·대학·상업 맥락 조사 |
| 04 | 조건에 따라 무엇이 달라지나? | 같은 역의 평일·주말 비교 (학기·방학은 자료 확보 시) |
| 05 | 예상과 다른 결과는 왜 나왔나? | 대표·예외 사례의 곡선·주변 환경·다른 가능성 검토 |

**탐색(EDA) → 그룹화 → 조건 비교 → 맥락 해석** 순서로 진행합니다.
지역 유형을 미리 정하지 않고, 데이터에서 발견한 패턴을 근거로 설명합니다.

## 웹사이트 구성

| 메뉴 | 내용 |
|------|------|
| 메인 | 핵심 질문, 분석 범위, 탐험/학습 시작 |
| 데이터 탐험 | 지도에서 역 검색·호선 선택, 시간대별 승하차 곡선 |
| 역 성격 | 대학가·상권·회사가·주거·환승 규칙 분류 (기준값 조정 가능) |
| 패턴 그룹 | 그룹별 중심 패턴, 소속 역, 대표·경계 사례 |
| 패턴 비교 | 같은 역의 평일·주말 비교 (인원/비중 전환) |
| 발견한 이야기 | 발견 → 근거 → 지역 맥락 → 한계 → 다음 질문 |
| 튜토리얼 | 6단계: 문제·수집 → 정제 → EDA → 군집분석 → 비교·검증 → 해석 |
| 하루 재생 | 04시부터 다음 날 03시까지 지도 위 승하차 변화 재생 |

보조 메뉴: 출처 · 방법 · 한계

## 데이터

| 자료 | 출처 | 범위 | 쓰는 곳 |
|------|------|------|---------|
| 지하철 호선별 역별 시간대별 승하차 인원 (월 합계) | 서울 열린데이터광장 OA-12252 | 2016-01 ~ 2026-10, 1~9호선 | 지도·탐험·패턴 그룹·하루 재생 |
| 역별 일별 시간대별 승하차인원 | 서울교통공사, 공공데이터포털 15048032 | 2016 ~ 2024, 1~8호선 | 평일·주말 비교, 역 성격 |
| 지하철 호선별 역별 승하차 인원 (일 합계) | 서울 열린데이터광장 OA-12914 | 2016-01 ~ 2026-09 | 9호선 평일·주말 비교 |
| 행정구역 경계, 역 좌표·하천 | 통계청(2013), OpenStreetMap | 서울 | 바탕 지도 |

- **대상**: 서울 소재 1~9호선 299개 역 (평일·주말 시간대 비교는 1~8호선 261개 역)
- **단위**: 역(호선-역명) × 연도 × 시간대의 하루 평균 승차/하차 인원

> `data/raw/`(116MB)와 `data/processed/`(18MB)는 용량 문제로 Git에 올리지 않습니다. 위 출처에서 직접 받거나, 팀원에게 자료 묶음(`analysis/export_data.py`가 만든 `metroverse_data_*.zip`)을 받아 `data/raw/`에 넣으세요. 파일별 설명·열 정의·이용 조건은 [`analysis/export_readme.md`](analysis/export_readme.md)에 있습니다.
> 웹사이트가 읽는 결과 파일(`site/data/`)은 Git에 포함되어 있어, 원자료 없이도 사이트는 바로 열립니다.

## 폴더 구조

```
METROVERSE/
├── analysis/                  # 분석 코드
│   ├── data_preparation.ipynb #   정제·EDA 노트북
│   ├── pipeline_map.py        #   월 자료 → 군집·지도 자료 (site/data/map/metro.*)
│   ├── pipeline_week.py       #   일별 자료 → 평일·주말 비교 (site/data/map/week.*)
│   ├── pipeline_type.py       #   역 성격 분류 (site/data/map/type.*)
│   ├── pipeline.py            #   일별 자료 단일 파이프라인 (site/data/summary.json, stations/, 디자인 시안용)
│   ├── export_data.py         #   자료 묶음 zip 만들기
│   └── export_readme.md       #   자료 묶음 설명서
├── data/
│   ├── raw/                   # 원자료 (Git 제외)
│   ├── processed/             # 정제 결과 (Git 제외)
│   └── reference/             # 공휴일·시간 구간·역 목록 등 참고표
├── site/                      # 웹사이트 (HTML/CSS/JS + Leaflet)
│   ├── index.html             #   메인 사이트
│   ├── assets/                #   스크립트·스타일·바탕 지도
│   ├── data/                  #   사이트가 읽는 결과 파일 (map/, stations/)
│   └── designs/               #   화면 디자인 시안 (A 에디토리얼, B 대시보드, 지도)
├── requirements.txt
└── README.md
```

## 기술 스택

- **분석**: Python, pandas, numpy, scikit-learn, matplotlib, Jupyter
- **웹**: HTML / CSS / JavaScript, [Leaflet](https://leafletjs.com/) (지도), Pretendard 폰트

## 시작하기

```bash
git clone https://github.com/tjdwns4570/METROVERSE.git
cd METROVERSE
```

**웹사이트 보기** — `site/index.html`을 브라우저로 바로 열면 됩니다(지도 라이브러리를 CDN에서 받으므로 인터넷 필요).
디자인 시안(`site/designs/`)은 `fetch`로 자료를 읽으므로 로컬 서버로 엽니다.

```bash
cd site
python -m http.server 8000      # → http://localhost:8000
```

**분석 다시 돌리기** — `data/raw/`에 원자료를 넣은 뒤 저장소 루트에서 실행합니다.

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements.txt

python analysis/pipeline_map.py   # 1) 지도·군집
python analysis/pipeline_week.py  # 2) 평일·주말 비교 (1 다음)
python analysis/pipeline_type.py  # 3) 역 성격 (1, 2 다음)
python analysis/export_data.py    # 4) 공유용 자료 묶음 (선택)
```

원자료를 API로 새로 받을 때만 서울 열린데이터광장 API 키가 필요합니다. 키 파일(`.seoul_api_key`)은 커밋하지 않습니다.

## 해석의 경계

보여주는 값은 **역의 승하차 이용 패턴**입니다. 차량 내부 혼잡도, 개인의 이동 목적, 지역의 확정적 유형을 뜻하지 않습니다.
연관성은 원인을 입증하지 않으며, 범위·조건·자료의 한계를 결과와 함께 공개합니다.

## 협업 규칙

### 브랜치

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

### 커밋 메시지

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

## 팀원

| 이름 | 역할 |
|------|------|
| 박성준 ([@tjdwns4570](https://github.com/tjdwns4570)) | |
| 이민재 ([@Dove5518](https://github.com/Dove5518)) | |
