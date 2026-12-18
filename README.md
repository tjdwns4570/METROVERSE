# METROVERSE 🚇

> **같은 지하철, 서로 다른 하루**
> 지하철 데이터로 읽는 서울의 생활 패턴

핵심 질문: **어떤 역들이 비슷한 하루를 보내고, 왜 그런가?**
시간대별 승하차 데이터에서 공통점과 차이를 발견하고, 비슷한 역을 묶은 뒤 지역의 생활 맥락과 연결해 해석합니다.
사용자는 웹사이트에서 그 **탐색 과정을 직접 따라가는** 데이터 사이언스 웹 튜토리얼입니다.

숭실대학교 컴퓨터학부 · AI데이터분석및실습 프로젝트 · 박성준, 이민재

---

- 웹사이트: <https://tjdwns4570.github.io/>
- 분석 노트북: [`analysis/analysis.ipynb`](analysis/analysis.ipynb) (탐색 → 군집 → 가설 검정)
- 자료 묶음: [Release data-v1](https://github.com/tjdwns4570/METROVERSE/releases/tag/data-v1)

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
| 패턴 그룹 | 그룹별 중심 패턴, 소속 역, 대표·경계 사례 |
| 패턴 비교 | 같은 역의 평일·주말 비교 (인원/비중 전환), 가설 검정(학기 중 평일 vs 주말 07–10시 하차 비중) |
| 발견한 이야기 | 발견 → 근거 → 지역 맥락 → 한계 → 다음 질문 |
| └ 규칙 vs 데이터 | 처음 정한 성격 규칙(대학가·상권·회사가·주거·환승)과 패턴 그룹의 교차표, 어긋난 역 목록 |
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

> `data/raw/`(116MB)와 `data/processed/`(18MB)는 용량 때문에 저장소에 포함되어 있지 않습니다. 위 출처에서 받거나 자료 묶음(`analysis/export_data.py`가 만든 `metroverse_data_*.zip`)을 `data/raw/`에 넣으면 됩니다. 파일별 설명·열 정의·이용 조건은 [`analysis/export_readme.md`](analysis/export_readme.md)에 있습니다.
> 웹사이트가 읽는 결과 파일(`site/data/`)은 Git에 포함되어 있어, 원자료 없이도 사이트는 바로 열립니다.

## 폴더 구조

```
METROVERSE/
├── analysis/                  # 분석 코드
│   ├── data_preparation.ipynb #   정제·EDA 노트북
│   ├── pipeline_map.py        #   월 자료 → 군집·지도 자료 (site/data/map/metro.*)
│   ├── pipeline_week.py       #   일별 자료 → 평일·주말 비교 (site/data/map/week.*)
│   ├── pipeline_type.py       #   규칙 성격 분류 — 패턴 그룹과 대조용 (site/data/map/type.*)
│   ├── pipeline_hypothesis.py #   가설 검정 — 블록 부호 뒤집기·bootstrap CI (site/data/map/test.*)
│   ├── tests/                 #   통계 함수 테스트 (pytest)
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
python analysis/pipeline_type.py  # 3) 규칙 성격 대조 (1, 2 다음)
python analysis/pipeline_hypothesis.py  # 4) 가설 검정 (1 다음, 2022–2024 일별 자료 필요)
python analysis/export_data.py    # 5) 공유용 자료 묶음 (선택)

python -m pytest analysis/tests   # 통계 함수 점검
```

원자료를 API로 새로 받을 때만 서울 열린데이터광장 API 키가 필요합니다.

## 해석의 경계

보여주는 값은 **역의 승하차 이용 패턴**입니다. 차량 내부 혼잡도, 개인의 이동 목적, 지역의 확정적 유형을 뜻하지 않습니다.
연관성은 원인을 입증하지 않으며, 범위·조건·자료의 한계를 결과와 함께 공개합니다.

## 팀원

| 이름 | 역할 |
|------|------|
| 박성준 ([@tjdwns4570](https://github.com/tjdwns4570)) | 구현 |
| 이민재 ([@Dove5518](https://github.com/Dove5518)) | 구현 |
