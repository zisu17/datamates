# ui/vendor

외부에서 받아 저장소에 넣어 둔 파일. **손으로 고치지 않는다** — 올릴 때는 원본을 다시 받는다.

화면은 별도 빌드 단계 없이 `index.html`의 `<script>`로 파일을 로드한다.

| 파일 | 출처 | 버전 | 라이선스 |
| --- | --- | --- | --- |
| `echarts.min.js` | npm `echarts` → `dist/echarts.min.js` | 5.6.0 | Apache-2.0 |

차트는 `ui/js/chart.js` 한 곳에서만 그린다.
