# datamates 맥 앱

Docker 없이 이 컴퓨터 한 대에서 전부 돈다. 서버·dbt·창고·예약이 모두 앱 안에 있다.

## 만들기

```bash
sh desktop/mac/build.sh
```

결과는 `.build/datamates.app` 이다. 응용 프로그램 폴더로 옮겨 쓴다. 필요한 것은 `uv` 와 Xcode 명령줄 도구뿐이다.
앱이 켜져 있을 때 설치된 앱을 덮어쓰지 않는다 — 돌고 있는 앱이 꺼진다.

## 쓰기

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
- 지표 초안은 「메타데이터 관리 → 승인 대기 → 전체 승인」 으로 승인한다.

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
