# datamates 데스크톱

Docker 없이 이 컴퓨터 한 대에서 전부 돈다. 서버·dbt·창고·예약이 모두 앱 안에 있다.

## macOS · Windows 공용 앱

Tauri 2가 창, 트레이, 알림과 로컬 Python 엔진을 관리한다. 기존 macOS 앱과 같은 홈, 서비스 메뉴와 편집 화면을 사용한다. 데이터 모델의 목록 보기와 통합 검색은 React와 TypeScript로 구현했다.

### 빌드

Node.js 22.12 이상, npm, Rust stable, uv를 설치한다. macOS에는 Xcode 명령줄 도구가 필요하다. Windows x64에는 Visual Studio의 C++ 데스크톱 빌드 도구, Windows SDK, WebView2가 필요하다. [Tauri 개발 환경 준비](https://v2.tauri.app/start/prerequisites/)를 참고한다. 각 운영체제에서 저장소 루트로 이동한 뒤 아래 명령을 실행한다.

```sh
uv run --no-project --python 3.12 desktop/studio/build.py
```

- macOS 14.4 이상에서 사용할 로컬 서명 앱은 `.build/studio/datamates.app`에 생성된다. 이전 앱은 그대로 남는다.
- Windows x64의 NSIS 설치 파일은 `desktop/studio/src-tauri/target/release/bundle/nsis/`에 생성된다. `CARGO_TARGET_DIR`을 설정했다면 해당 디렉터리 아래의 `release/bundle/nsis/`를 확인한다.
- 기본 데이터 폴더는 macOS에서 `~/Library/Application Support/DataMates`, Windows에서 `%LOCALAPPDATA%\DataMates`다. `DATAMATES_HOME`으로 테스트 폴더를 별도로 지정할 수 있다. 같은 폴더는 한 번에 한 앱만 연다. 버전을 바꾸거나 다시 빌드하기 전에 트레이 메뉴에서 종료한다.

### 사용법

- 홈에서 서비스 아이콘을 선택한다. 서비스 화면에서 왼쪽의 돛단배를 누르면 홈으로 돌아간다. 환경 설정에서 데이터셋을 선택한다.
- 데이터 모델을 열면 데이터 맵이 먼저 보인다. 위쪽 ‘목록 보기’를 누르면 선택한 테이블이 목록에서 열린다. ‘데이터 맵 보기’를 누르면 현재 테이블이 맵에 표시된다. 즐겨찾기는 기존 카탈로그와 공유한다.
- ⌘K 또는 Ctrl+K로 메뉴, 테이블, 지표와 파이프라인을 찾는다. 테이블 목록에서 미리보기, 컬럼, 모델 SQL을 확인한다. 원천 테이블은 전체 행 수를 세지 않는다. 검색과 정렬은 조회한 행에만 적용되고 복사는 열 이름이 포함된 탭 구분 형식이다.
- 창을 닫아도 예약 실행은 계속된다. macOS 메뉴 막대나 Windows 트레이에서 다시 열거나 종료하고, 예약을 일시 정지하거나 재개한다.

### 개발과 검증

`desktop/studio`에서 `npm ci`, `npm test`, `npm run build`를 실행한다. 저장소 루트에서 테스트 폴더를 `DATAMATES_HOME`으로 지정하고 `.build/python/bin/python3.12 -m desktop.engine`을 실행한다. Windows에서는 `.build\python\python.exe`를 쓴다. 출력된 포트의 `http://127.0.0.1:<포트>/studio/`에서 확인한다. `npm run dev`는 파일이 바뀔 때 목록과 검색 모듈을 다시 빌드한다. 브라우저를 새로고침하면 반영된다. 엔진 표준 입력에 `stop`을 보내 종료한다.

## 이전 macOS 앱 빌드

```bash
sh desktop/mac/build.sh
```

결과는 `.build/datamates.app` 이다. 응용 프로그램 폴더로 옮겨 쓴다. 필요한 것은 `uv` 와 Xcode 명령줄 도구뿐이다.
앱이 켜져 있을 때 설치된 앱을 덮어쓰지 않는다 — 돌고 있는 앱이 꺼진다.

## 이전 macOS 앱 사용법

- 서비스는 왼쪽 아이콘 줄에서 옮긴다. 돛단배를 누르면 첫 화면이다. 환경 설정은 아이콘 줄 맨 아래의 톱니바퀴(첫 화면은 오른쪽 위)나 `datamates → 설정…`(⌘,)이다.
- 데이터셋도 환경 설정에서 고른다. 첫 화면의 데이터셋 이름을 눌러도 열린다. 지금 보는 데이터셋의 이름은 첫 화면의 로고 아래와 서비스 이름 아래에 나온다.
- 서비스의 상세 사이드바(메뉴 · 카탈로그 · 목록)는 아이콘 줄에 마우스를 가져가면 화면 위로 나온다. 오른쪽 위의 핀(⌘\)으로 고정하고, 고정 여부는 서비스마다 기억한다.
- 도움말(?)은 그 화면의 자리를 하나씩 짚어 준다. ← → 로 넘기고 Esc 로 닫는다.
- 창은 맨 위의 빈 곳을 잡아 옮긴다. 두 번 누르면 커진다. 크기와 자리는 다음에 켤 때도 그대로다.
- 맵에서 모델이나 파이프라인을 고르면 그 상자가 가운데로 온다. 「화면에 맞추기」는 고른 것을 다시 가운데로 옮기고, 고른 것이 없으면 전체가 보이게 맞춘다.
- 창은 1024×680 까지 줄일 수 있다. 첫 화면은 그 크기에도 아이콘이 다 들어와 스크롤하지 않는다. 글꼴은 앱 안에 있어(`ui/fonts`) 인터넷 없이도 같은 모양이다.
- 메뉴 막대의 돛단배에 도는 작업, 최근 실행, 다음 예약이 나온다. 「모든 예약 일시정지」는 켜져 있던 예약만 멈추고, 재개하면 그것만 되돌린다.
- 창을 닫아도 앱은 뒤에서 계속 돈다. 메뉴 막대의 돛단배나 Dock 아이콘으로 다시 연다. 끝내려면 ⌘Q.
- 컴퓨터가 꺼져 있거나 잠든 동안 놓친 예약은, 다시 켜진 뒤 마지막 것 한 번만 돈다.
- 「데이터 시맨틱」에서 데이터셋, 차원과 관계를 살펴보고 지표를 편집한다. 「파생 지표」에서 조합한 계산식은 저장 시점의 식을 사용한다. 원본 지표를 수정해도 자동으로 바뀌지 않는다.
- 「변경 관리 → 초안 → 전체 승인」으로 승인하면 「변경 이력」에 승인 전후의 설명과 지표 정의가 남는다.
- 「데이터 분석 → 새 분석」에서 DATA MART 또는 시맨틱 지표를 고른다. 승인 지표는 1~4개, 차원은 최대 2개까지 선택한다. 「데이터 시맨틱」에서 「이 지표로 분석」으로 시작하면 돌아갈 때 선택한 지표와 검색 조건이 유지된다. 필터는 집계 전에 적용한다. 표와 차트는 처음 200행까지 표시한다. 대시보드에 저장하면 열 때마다 최신 승인 정의로 계산한다.

## 데이터

`~/Library/Application Support/DataMates` 에 전부 있다. 이 폴더를 복사하면 백업이고, 새 맥에 옮기면 그대로 이어 쓴다.

| 이름 | 내용 |
| --- | --- |
| `datamates.db` | 파이프라인·실행 기록·대시보드 (SQLite) |
| `warehouse/` | 테이블 (DuckLake — Parquet 파일과 목록) |
| `project/` | dbt 프로젝트 |
| `semantic/` | 지표 정의 |
| `logs/app.log` | 앱이 켜지지 않을 때 볼 기록 |
| `datasets/<이름>/` | 더 넣은 데이터셋. 안의 모양은 위와 같다 |

다른 곳의 데이터를 넣을 때는 앱을 끄고 `desktop/setup_home.py` 를 쓴다(파일 머리말 참고).

## Docker 구성과 다른 것

| Docker 구성 | 앱 |
| --- | --- |
| Postgres 메타스토어 | SQLite (`datamates/app/store.py`) |
| Databricks | DuckDB + DuckLake (`warehouse.py`) |
| Airflow | 앱 안의 실행기 (`runner.py`) |
| Elementary | `run_results.json` 을 직접 쌓는다 (`runlog.py`) |
| Superset | ECharts (`analytics/`, `ui/dash.html`, `ui/js/chart.js`) |
| 시맨틱 그래프 서버 | 정의 파일을 바로 읽는다 (`graphcheck.py`, `ossie.py`) |

이 브랜치의 서버는 위 구성만 쓴다. `docker/` 와 `docs/SETUP.md` 는 Docker 구성의 것이라 여기서는 맞지 않는다.

## 데이터셋 더하기

dbt 프로젝트 하나가 데이터셋 하나다. 프로젝트 폴더에 `datamates.yml`(name · catalog · raw_schema)을 두고, 앱을 끈 뒤 넣는다.

```bash
python desktop/setup_home.py --dataset examples/seoul_apt <가져올 폴더>
```

가져올 폴더의 모양은 `desktop/setup_home.py` 머리말에 있다. 서울 실거래가 데이터셋에 수집 커넥터와 대시보드를 채우려면 앱을 끄고 `python examples/seoul_apt/setup_demo.py` 를 돌린다. 서비스키는 앱의 「데이터 수집 → 자격증명 관리」에서 직접 넣는다. 데이터셋끼리는 창고, 파이프라인, 지표 정의, 대시보드를 나눠 갖지 않는다.
