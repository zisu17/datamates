/* ── tour — 도움말: 화면의 실제 자리를 하나씩 짚는다 ──
   도움말 단추(b01 rail → b11 openHelp)가 tourStart() 를 부른다. 짚을 자리가 하나도 없으면 false 를 돌려주고,
   부른 쪽이 예전의 줄글 목록(HELP)을 보여 준다.

   단계는 [찾는 법, 제목, 설명, { when, need, on }] 이다. 서비스 하나에 보기가 여럿이라(대시보드 · 목록 · 상세 …)
   한 목록에 모두 적어 두고, 지금 화면에 있는 자리만 남긴다.
     찾는 법  CSS 선택자. 걸린 것을 한 덩어리로 본다. '1:' 로 시작하면 첫째 하나만 본다.
     when     이 보기일 때만 나오는 단계. 같은 클래스를 여러 보기가 쓸 때 가른다.
     on       그 단계에 들어설 때 하는 일 — 줄을 골라 상세를 열거나, 구성 요소를 골라 짝을 켠다.
              말로만 하면 모르는 것을 실제로 해 보인다. 되돌릴 일이 있으면 함수를 돌려주고, 안내가 끝날 때 되돌린다.
     need     on 이 열어 줄 자리라 아직 없을 때, 대신 있어야 하는 것.
   찾은 자리가 상세 사이드바(.lpane) 안이면 그 단계 동안 사이드바를 펼쳐 둔다(app.css lp-hold). */
const tourClick = (q) => { const e = $(q); if (e) e.click(); return !!e; };
/* 계산 상세의 구성 요소를 고른다(b58 metaPair). 끝나면 푼다 */
const tourPick = (k) => () => {
  const b = $(`.mx-key[data-key="${k}"]`);
  if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
  return () => { const on = $('.mx-key[aria-pressed="true"]'); if (on) on.click(); };
};
/* 커넥터 상세를 연다. 이미 열려 있으면 그대로 둔다 */
const tourOpenConn = () => {
  if ($('.cn-panel')) return null;
  tourClick('.cn-tb tbody tr:not(.cn-grp) .cn-nm');
  return () => tourClick('.cn-panel .cn-ph .iconbtn');
};
const qv = (v) => () => S.qView === v;
const mv = (v, tab) => () => META.view === v && (!tab || META.tab === tab);

const TOURS = {
  home: [
    ['.home-apps', '서비스', '수집 → 모델 → 파이프라인 → 품질 → 분석 순서로 이어집니다. 아이콘을 누르면 이동합니다.'],
    ['.home-app[data-service="pipeline"]', '등록 건수와 실패', '아이콘 아래 숫자는 등록 건수입니다. 귀퉁이의 빨간 숫자는 실패 건수입니다.'],
    ['.home-ds', '데이터셋', '지금 보는 데이터셋입니다. 누르면 환경 설정에서 바꿉니다.'],
    ['.rail-b', '도움말 · 알림 · 환경 설정', '실패한 실행은 알림에 모입니다. 데이터셋과 기본 실행 환경은 환경 설정에서 바꿉니다.'],
  ],
  ingest: [
    ['.lpane .svc-g', '메뉴', '커넥터 목록, REST API, 파일 업로드, 자격증명 관리로 이동합니다.'],
    ['.lpane .svc-act', '커넥터 생성', '유형 선택 → 연결 정보 → 적재 설정 → 확인 네 단계입니다. 연결 테스트 결과의 컬럼이 적재 컬럼이 됩니다.'],
    ['.q-content > .kpis', '요약', '커넥터 수, 연결 정상 · 실패, 최근 실행입니다.'],
    ['.cn-note', '수집 주기', '커넥터는 연결과 적재 규칙만 정합니다. 수집 주기와 실행 상태는 데이터 파이프라인에서 관리합니다.'],
    ['.cn-filter', '검색과 필터', '이름 · 적재 대상으로 검색하고, 연결 상태와 유형으로 거릅니다.'],
    ['.cn-tb', '커넥터 목록', '「연결」 아이콘은 연결 확인 결과입니다. 줄을 누르면 오른쪽에 상세가 열립니다. 여러 개를 골라 한꺼번에 확인하거나 삭제합니다.'],
    ['.cn-empty', '첫 커넥터', '커넥터가 없으면 여기서 바로 만듭니다. 원본은 문자열 그대로 적재하고, 타입 변환과 정제는 데이터 모델에서 합니다.'],
    ['.wc-shell__titlerow .q-acts', '연결 일괄 확인', '모든 REST API 커넥터의 연결을 한 번에 테스트합니다. 결과는 앱을 켜 둔 동안 유지됩니다.'],
    ['.cn-panel .cn-kv', '커넥터 상세', '적재 대상, 적재 방식, 인증, 연결 확인, 사용처입니다. 줄을 누르면 이렇게 열립니다.', { need: '.cn-tb .cn-nm', on: tourOpenConn }],
    ['1:.cn-panel .cn-card', '연결 정보', '요청 주소, 레코드 경로, 인증, 페이지 나눔입니다. 인증키는 자격증명 관리에 넣고 커넥터는 참조만 합니다.', { need: '.cn-tb .cn-nm' }],
    ['.cn-panel .cn-pf', '실행 · 테스트 · 편집', '「지금 실행」으로 바로 수집하고, 「연결 테스트」로 응답을 확인합니다.', { need: '.cn-tb .cn-nm' }],
    ['.rail-g [data-svc="pipeline"]', '수집 주기', '수집 주기와 실행 상태는 데이터 파이프라인에서 관리합니다.', { when: () => !$('.cn-note') }],
  ],
  modeling: [
    ['#mList', '카탈로그', 'SOURCE · DATA MODEL · DATA MART 순서로 나뉩니다. 여기서 모델을 고릅니다. 폴더 위에서 마우스 오른쪽 버튼으로 이름 변경 · 이동 · 숨기기를 합니다.'],
    ['#erdWrap', '데이터 맵', '왼쪽에서 오른쪽으로 SOURCE → DATA MODEL → DATA MART 입니다. 모델을 고르면 상위 · 하위 모델이 표시됩니다. 드래그로 옮기고 휠로 확대합니다.'],
    ['.mod-c .zoomlbl', '화면에 맞추기와 배율', '「화면에 맞추기」는 고른 모델을 가운데로 옮깁니다. 고른 것이 없으면 전체가 보이게 맞춥니다.'],
    ['.dock .pl-tabs', '모델 상세', '모델 정보, 정의(SQL과 연결된 지표), 품질 규칙, 데이터 미리보기, 변경 이력입니다.',
      { need: '#mList .tg-r.i', on: () => { const d = !S.sel && (D.find(x => x.kind === 'model' && !x.isMart) || D[0]); if (d) go('modeling', d.id); return null; } }],
    ['.dk-title-act', 'DATA MART 지정', '최종 모델만 지정합니다. 지정하면 데이터 분석에서 선택할 수 있고, 다른 모델의 입력으로는 쓸 수 없습니다.'],
    ['#mNew', '새 모델', '하나의 SQL로 하나의 데이터 모델을 정의합니다. 입력은 SOURCE 또는 앞서 만든 DATA MODEL 입니다.'],
    ['#mNewPipe', '파이프라인 생성', '⌘를 누른 채 모델을 여러 개 고르면 사용할 수 있습니다. 실행 일정은 데이터 파이프라인에서 설정합니다.'],
  ],
  pipeline: [
    ['#plList', '목록', 'INGEST(수집)와 TRANSFORM(가공) 두 단계입니다. 이름으로 검색하고, 영역 제목을 눌러 접습니다.'],
    ['#plNew', '파이프라인 생성', '새 파이프라인은 여기서 시작합니다. 실행할 모델은 데이터 맵에서 고릅니다.'],
    ['.mod-c > .ptabs', '탭', '「파이프라인 흐름」은 전체 연결입니다. 파이프라인을 상세로 열면 탭이 하나씩 늘어납니다.'],
    ['.pl-stage', '파이프라인 흐름', '수집 → 가공 순서로 이어집니다. 점과 오른쪽 문구는 지금 상태입니다. 카드를 누르면 아래에 상세가 열립니다.'],
    ['.pl-flow .pl-bar > .row:last-child', '연결 편집 · 전체 실행', '「연결 편집」을 켜면 연결점을 끌어 선행 연결을 추가합니다. 「전체 실행」은 순서대로 모두 실행합니다.'],
    ['.pl-flow .pl-dock', '파이프라인 상세', '실행 정보 · 알림 · 연결입니다. 「지금 실행」은 이 파이프라인만 실행하고, 「상세 열기」는 모델별 흐름을 탭으로 엽니다.'],
    ['.pl-tr > .col', '실행 흐름', '모델이 실행되는 순서입니다. 점의 색은 성공 · 실행 중 · 실패입니다.'],
    ['.pl-tr .pl-bar > .row:last-child', '설정 · 전체 실행', '「설정」에서 실행 일정 · 재시도 · 알림을 바꿉니다. 「전체 실행」으로 바로 실행합니다.'],
    ['.pl-tr .pl-dock', '모델별 결과', '모델을 고르면 실행 결과 · 품질 결과 · 로그 · 이력을 봅니다. 실패한 모델부터 다시 실행할 수 있습니다.',
      { on: () => { if (!S.pipeNodeK) tourClick('.pl-tr .pn'); return null; } }],
  ],
  quality: [
    ['.lpane .svc-g', '메뉴', '품질 대시보드, 품질 리포트, 검증 규칙, 검증 결과로 이동합니다.'],
    ['.lpane .svc-act', '규칙 등록', '규칙 하나는 검사 방법과 그 인자입니다. 규칙을 건 모델 · 컬럼이 적용 대상입니다.'],
    ['.q-content > .kpis', '요약', '통과율, 실패 규칙, 오류 행입니다. 실패 규칙과 오류 행은 누르면 목록으로 이동합니다.', { when: qv('dash') }],
    ['.q-content > section.wc-card', '최근 실패', '실패하거나 경고가 난 규칙이 모입니다. 누르면 오류 데이터로 이동합니다.', { when: qv('dash') }],
    ['.q-tri', '추이와 점수', '통과율 추이, 지표별 점수, 모델별 통과율입니다.', { when: qv('dash') }],
    ['.wc-shell__titlerow .q-acts', '기간과 내려받기', '7일 · 30일 · 90일로 기간을 바꾸고 CSV로 내려받습니다.', { when: () => S.qView === 'dash' || S.qView === 'report' }],
    ['1:.q-content > .wc-card', '모델별 지표 점수', '데이터 모델과 품질지표를 교차한 점수입니다. 셀을 누르면 해당 규칙으로 이동합니다.', { when: qv('report') }],
    ['.q-grid11', '오류 행 구성', '검증 유형별 오류 행 수입니다.', { when: qv('report') }],
    ['.q-filters', '검색과 필터', '규칙 · 대상 컬럼 · 조건으로 검색하고, 데이터 모델 · 품질지표 · 실행 상태로 거릅니다.', { when: qv('rules') }],
    ['.q-content > .wc-table', '검증 규칙', '줄을 누르면 적용 대상 · 실행 이력 · 규칙 정보가 열립니다. 규칙은 데이터 모델의 품질 규칙 탭에서도 고칠 수 있습니다.', { when: qv('rules') }],
    ['#qBulk', '즉시 검증 · 사용중지', '여러 규칙을 골라 한꺼번에 검증하거나 멈춥니다.', { when: qv('rules') }],
    ['.wc-shell__titlerow', '규칙 상세', '「즉시 검증」으로 지금 검사하고, 「대상 추가」로 모델 · 컬럼을 더합니다.', { when: qv('detail') }],
    ['.q-content > .kpis', '결과 요약', '적용 대상, 오류 행, 실패 대상, 7일 검사입니다.', { when: qv('detail') }],
    ['.q-content > .wc-tabs', '적용 대상 · 실행 이력 · 규칙 정보', '대상마다 켜고 끌 수 있습니다. 실행 이력에서 지난 결과를 봅니다.', { when: qv('detail') }],
    ['.q-listbar .wc-tabs', '상태별 보기', '실패 · 경고 · 통과 · 미실행으로 거릅니다.', { when: qv('runs') }],
    ['.q-content > .wc-table', '검증 결과', '적용 대상별 최근 실행입니다. 줄을 누르면 오류 데이터로 이동합니다.', { when: qv('runs') }],
  ],
  analytics: [
    ['.lpane .svc-g', '메뉴', '전체 대시보드와 분석 대상 데이터로 이동합니다.'],
    ['.lpane .svc-act', '새 분석', 'DATA MART 또는 승인된 시맨틱 지표로 분석을 시작합니다.'],
    ['.ana-bar', '찾기', '전체 · 즐겨찾기 · 갱신 필요로 거르고, 카드와 목록으로 바꿔 봅니다.'],
    ['1:.dc-card', '대시보드 카드', '쓰는 DATA MART와 갱신 상태가 보입니다. 「열기」를 누르면 탭으로 열립니다.'],
    ['.dc-new', '새 대시보드', '분석을 만들어 대시보드에 추가합니다.'],
    ['.ana-top', '대시보드 제목줄', '어떤 DATA MART를 쓰는지, 언제 적재됐는지 확인합니다. 새로고침과 편집도 여기서 합니다.'],
    ['.ana-frame-slot', '차트', '차트는 DATA MART를 바로 읽습니다. 「편집」에서 차트를 더하거나 뺍니다.'],
    ['.dc-table', '분석 대상 데이터', 'DATA MART로 지정한 모델만 나옵니다. 「분석」을 누르면 그 데이터로 새 분석을 시작합니다.'],
    ['.ana-source', '분석 기준', 'DATA MART 또는 시맨틱 지표를 선택합니다.'],
    ['.metric-options', '지표 선택', '승인된 지표를 최대 4개까지 고를 수 있습니다.'],
    ['.sem-controls', '시맨틱 지표 분석', '차원과 필터를 추가하고 실행하면 결과와 SQL을 확인할 수 있습니다.'],
    ['#metricBack', '돌아가기', '분석을 시작한 화면으로 돌아갑니다.'],
    ['.ana-opts:not(.metric-options)', 'DATA MART 선택', '분석할 데이터를 고릅니다. 고른 뒤 시각화 · 차원 · 측정값 · 조건을 정합니다.'],
  ],
  metadata: [
    ['.lpane .svc-g', '메뉴', '시맨틱 모델, 지표 관리, 탐색, 변경 관리로 이동합니다.'],
    ['.lpane .svc-act', '새 지표', '지표를 초안으로 만듭니다. 저장하기 전에 값을 미리 볼 수 있습니다.'],
    ['.meta-bar', '목록과 그래프', '목록과 그래프로 바꿔 보고, 이름 · 모델 · 상태로 찾습니다.', { when: mv('metric') }],
    ['.meta-list', '지표 목록', '기준 테이블별로 묶여 있습니다. 지표를 누르면 오른쪽에 상세가 열립니다.', { when: mv('metric', 'list') }],
    ['.meta-detail .meta-facts', '지표 정보', '상태, 기준 테이블, 데이터 유형, 동의어입니다.', { when: mv('metric', 'list') }],
    ['.meta-detail .meta-val', '값 조회', '분할 기준을 고르고 「값 조회」를 누르면 실제 데이터로 집계합니다.', { when: mv('metric', 'list') }],
    ['.mx-keys', '구성 요소', '번호와 색은 같은 조각끼리의 짝입니다. 조회 테이블 · 조인 테이블 · 필터 조건 · 분할 기준 · 계산식 가운데 이 지표에 있는 것만 나옵니다.'],
    ['.mx', '계산식 고르기', '「계산식」을 고른 모습입니다. 실행 SQL의 집계식과 지표 정의의 계산식이 함께 켜지고 나머지는 흐려집니다.', { on: tourPick('calc') }],
    ['.mx', '조회 테이블 고르기', '실행 SQL의 FROM과 지표 정의의 source가 짝입니다. 단추 대신 SQL 줄을 직접 눌러도 됩니다.', { on: tourPick('src') }],
    ['.meta-detail .meta-h .wc-btn', '편집', '계산식 · 설명 · 동의어를 고쳐 초안으로 저장합니다. 초안에서 승인하면 정의에 반영됩니다.', { when: mv('metric', 'list') }],
    ['.meta-graph', '시맨틱 그래프', '기준 테이블 → 지표 → 연관 지표로 이어집니다. 지표를 누르면 오른쪽에 요약이 나옵니다.'],
    ['.meta-aside', '요약', '여기서 바로 값 조회를 하고, 「상세 보기」로 계산 상세를 엽니다.'],
    ['.meta-list', '데이터셋 목록', '데이터셋마다 설명 한 줄이 보입니다. 모델을 누르면 오른쪽에 열립니다.', { when: mv('ds') }],
    ['.meta-detail > div', '모델 설명', '설명, 이 모델의 지표, 컬럼 설명입니다. 「설명 편집」으로 고치고 「데이터맵에서 보기」로 맵에서 엽니다.', { when: mv('ds') }],
    ['[data-analyze]', '이 지표로 분석', '선택한 지표로 데이터 분석을 시작합니다.'],
    ['.meta-list, .meta-empty', '초안', '초안으로 저장한 지표와 설명이 모입니다. 내용을 확인하고 승인하면 정의에 반영됩니다.', { when: mv('chg') }],
  ],
};

/* 찾는 법에 걸린 것들을 한 덩어리로 본 자리. 보이지 않으면 null. */
function tourSpot(q) {
  const one = q.startsWith('1:');
  let els = $$(one ? q.slice(2) : q, $('#app')).filter(e => e.offsetWidth && e.offsetHeight);
  if (!els.length) return null;
  if (one) els = els.slice(0, 1);
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  els.forEach(e => { const x = e.getBoundingClientRect(); l = Math.min(l, x.left); t = Math.min(t, x.top); r = Math.max(r, x.right); b = Math.max(b, x.bottom); });
  return { el: els[0], l, t, r, b };
}

let tourEnd = null;      // 열려 있는 안내를 닫는 함수
function tourStart() {
  if (tourEnd) { tourEnd(); return true; }
  const steps = (TOURS[S.page] || []).map(([q, t, d, o]) => ({ q, t, d, ...o }))
    .filter(s => (!s.when || s.when()) && (tourSpot(s.q) || (s.need && $(s.need))));
  if (!steps.length) return false;
  const app = $('#app'), name = (MENUS.find(m => m.id === S.page) || {}).label || 'datamates', undo = [];
  const box = el(`<div class="tour" role="dialog" aria-modal="true" aria-label="${esc(name)} 사용 안내">
    <div class="tour-ring"></div>
    <div class="tour-tip"><div class="tour-top"><span class="tour-n"></span><button class="iconbtn" id="tourX" aria-label="닫기">${ic('x')}</button></div>
      <h2 class="tour-t"></h2><p class="tour-d"></p>
      <div class="tour-f"><span class="tour-dots" aria-hidden="true">${steps.map(() => '<i></i>').join('')}</span>
        <button class="wc-btn wc-btn--text wc-btn--md" id="tourPrev">이전</button>
        <button class="wc-btn wc-btn--primary wc-btn--md" id="tourNext"></button></div></div></div>`);
  const ring = $('.tour-ring', box), tip = $('.tour-tip', box);
  let at = 0;

  function place(dir) {
    const { q, t, d, on } = steps[at], off = on && on();
    if (off) undo.push(off);
    let s = tourSpot(q);
    if (!s) {      // 그 자리가 없다(고른 것에 그 단추가 없거나 그사이에 없어졌다) — 단계에서 빼고 가던 쪽으로 간다
      steps.splice(at, 1);
      $('.tour-dots i', box).remove();
      if (!steps.length) { end(); return; }
      go(dir === -1 ? at - 1 : at, dir);
      return;
    }
    app.classList.toggle('lp-hold', !!s.el.closest('.lpane'));
    if (s.b > innerHeight || s.t < 0) { s.el.scrollIntoView({ block: 'nearest' }); s = tourSpot(q) || s; }
    const W = innerWidth, H = innerHeight, P = 6;
    const l = Math.max(4, s.l - P), tp = Math.max(4, s.t - P), r = Math.min(W - 4, s.r + P), b = Math.min(H - 4, s.b + P);
    Object.assign(ring.style, { left: l + 'px', top: tp + 'px', width: r - l + 'px', height: b - tp + 'px' });
    $('.tour-n', box).textContent = `${at + 1} / ${steps.length}`;
    $('.tour-t', box).textContent = t;
    $('.tour-d', box).textContent = d;
    $$('.tour-dots i', box).forEach((x, i) => x.classList.toggle('on', i === at));
    $('#tourPrev', box).disabled = !at;
    $('#tourNext', box).textContent = at < steps.length - 1 ? '다음' : '완료';
    /* 말풍선은 짚은 자리의 오른쪽 · 아래 · 위 · 왼쪽 가운데 화면 안에 들어가는 첫 자리에 둔다. 다 안 되면 그 자리 안쪽 아래다. */
    const tw = tip.offsetWidth, th = tip.offsetHeight, G = 14, fit = (x, y) => x >= 8 && y >= 8 && x + tw <= W - 8 && y + th <= H - 8;
    const cx = Math.max(8, Math.min(l, W - tw - 8)), cy = Math.max(8, Math.min(tp, H - th - 8));
    const tall = b - tp > H * 0.5;
    const spots = [[r + G, cy], [cx, b + G], [cx, tp - th - G], [l - tw - G, cy]];
    if (!tall) spots.push(spots.shift());      // 낮은 것은 아래부터, 세로로 긴 것은 오른쪽부터
    const [x, y] = spots.find(p => fit(p[0], p[1])) || [Math.max(8, Math.min(r - tw - G, W - tw - 8)), Math.max(8, b - th - G)];
    Object.assign(tip.style, { left: Math.round(x) + 'px', top: Math.round(y) + 'px' });
  }
  function go(i, dir) { at = Math.max(0, Math.min(steps.length - 1, i)); place(dir); }
  function end() {
    tourEnd = null;
    removeEventListener('resize', onSize);
    box.remove();
    app.classList.remove('lp-hold');
    undo.reverse().forEach(f => f());      // 안내가 연 상세와 고른 것을 되돌린다
    const b = $('#btnHelp');
    if (b) b.focus();
  }
  tourEnd = end;

  $('#tourX', box).onclick = end;
  $('#tourPrev', box).onclick = () => go(at - 1, -1);
  $('#tourNext', box).onclick = () => (at < steps.length - 1 ? go(at + 1, 1) : end());
  box.onkeydown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); end(); }
    else if (e.key === 'ArrowRight') $('#tourNext', box).click();
    else if (e.key === 'ArrowLeft') go(at - 1, -1);
    else if (e.key === 'Tab') {      // 초점이 안내 밖으로 나가지 않게 한다
      const f = $$('button:not(:disabled)', tip), i = f.indexOf(document.activeElement);
      e.preventDefault();
      f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
    }
  };
  const onSize = () => place();
  addEventListener('resize', onSize);
  app.classList.remove('lp-peek');
  document.body.appendChild(box);
  place();
  $('#tourNext', box).focus();
  return true;
}
