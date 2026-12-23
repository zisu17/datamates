



/* ── 1. 용어 : 객체는 SOURCE / DATA MODEL / DATA MART 세 가지 ──

   셋은 나란한 종류가 아니다. 데이터가 지나가는 순서이고, 마지막 하나는
   상태다.

     수집 → SOURCE → DATA MODEL → (지정) → DATA MART → 분석

   DATA MART 는 새 객체가 아니라 «최종 DATA MODEL 에 부여한 역할» 이다.
   그래도 카탈로그·계보·상세에서 한 칸을 차지하는 이유는, 사용자가 그 상태로
   무엇을 할 수 있는지(분석에서 고를 수 있다)가 완전히 달라지기 때문이다.
   화면에서 마트 · 데이터 마트 같은 흔들리는 표기를 쓰지 않는다 — DATA MART 다. */
const GRP = { SRC: 'SOURCE', MODEL: 'DATA MODEL', MART: 'DATA MART' };
const GRPS = [GRP.SRC, GRP.MODEL, GRP.MART];
const KINDC = { 'SOURCE': 'var(--grays-gray)', 'DATA MODEL': 'var(--accents-indigo)', 'DATA MART': 'var(--accents-green)' };
const isMart = (x) => { const d = typeof x === 'string' ? byId(x) : x; return !!(d && d.isMart); };
const grpOf = (x) => {
  const d = typeof x === 'string' ? byId(x) : x;
  if (!d) return GRP.MODEL;
  if (d.kind === 'source') return GRP.SRC;
  return d.isMart ? GRP.MART : GRP.MODEL;
};
const grpColor = (x) => KINDC[grpOf(x)];
/* 각 구분이 흐름의 어느 자리인지 — 상세·카탈로그가 같은 문장을 쓴다 */
const GRP_DESC = {
  'SOURCE': '수집기가 적재한 원천 데이터입니다. 데이터 모델의 입력으로 사용합니다.',
  'DATA MODEL': '다른 모델이 이어서 사용하는 가공 데이터입니다. 분석에서는 직접 사용하지 않습니다.',
  'DATA MART': '분석에서 사용할 수 있는 최종 데이터입니다. 다른 모델의 입력으로는 사용할 수 없습니다.',
};
LAYER['원천'].color = KINDC['SOURCE'];
LAYER['정제'].color = LAYER['분석용'].color = KINDC['DATA MODEL'];
LAYER['마트'] = { key: 'mart', color: KINDC['DATA MART'], tag: 'ok', tech: 'model' };
LAYER['원천'].tech = 'source'; LAYER['정제'].tech = LAYER['분석용'].tech = 'model';
layerTag = function (l) {
  const g = l === '원천' ? GRP.SRC : l === '마트' ? GRP.MART : GRP.MODEL;
  return `<span class="kindt" style="background:${KINDC[g]}1F;color:${KINDC[g]}">${g}</span>`;
};
/* 구분 배지 — 목록·상세·계보가 같은 모양을 쓴다 */
function grpTag(x, style) {
  const g = typeof x === 'string' && GRPS.includes(x) ? x : grpOf(x);
  return `<span class="kindt" style="background:${KINDC[g]}1F;color:${KINDC[g]}${style ? ';' + style : ''}">${g}</span>`;
}

/* 메뉴 = 데이터 생애주기의 단계다. 순서가 곧 흐름이라 바꾸지 않는다.
   수집 → 모델링 → 파이프라인 → (품질) → 분석. 데이터 마트는 메뉴가 아니다 —
   별도의 화면을 두면 «마트를 또 만드는 곳» 처럼 읽히는데, 실제로는 모델에
   상태를 부여하는 일이라 데이터 모델 화면 안에 있어야 한다. */
MENUS.forEach(m => { if (m.id === 'modeling') m.label = '데이터 모델'; });
/* 홈의 서비스 카드. 카드마다 그 서비스가 지금 갖고 있는 것 하나를 숫자로 보여 준다.

   뒤에 로드되는 파일의 값(ING·ANA·QUAL·META)을 try 로 감싸는 이유 — b49 가 로드 도중
   render() 를 한 번 부르는데, 그 시점에 api.js·b53·b58 은 아직 실행 전이라 const 가 TDZ 다.
   참조하면 ReferenceError 가 나면서 그 뒤 파일이 통째로 죽는다.

   분석·품질·지표 수는 따로 받아 온다. 못 받으면 «—» 로 남기고 다시 부르지 않는다 —
   다시 부르면 실패 → 다시 그리기 → 또 부르기로 끝없이 돈다. */
function homeApps() {
  const tryN = (fn) => { try { const v = fn(); return v == null ? null : v; } catch (e) { return null; } };
  const nErr = (n) => n || 0;
  const CARDS = [
    ['ingest', '외부 데이터를 가져와 SOURCE로 적재합니다.', '커넥터',
      tryN(() => ING.length), nErr(tryN(() => ING.filter(j => j.status === 'err').length))],
    ['modeling', 'SOURCE로 DATA MODEL을 정의합니다.', 'DATA MODEL',
      D.filter(d => d.kind === 'model' && !d.isMart).length, 0],
    ['pipeline', '모델의 실행 일정과 순서를 관리합니다.', '파이프라인',
      PIPES.length, PIPES.filter(p => p.status === 'err').length],
    ['quality', '규칙으로 데이터 품질을 검증합니다.', '검증 통과율', tryN(() => {
      if (!QUAL.dash && !QUAL.error) qLoad();
      return QUAL.dash && QUAL.dash.score != null ? qpct(QUAL.dash.score, 1) : null;
    }), nErr(tryN(() => QUAL.dash.errCount))],
    ['analytics', 'DATA MART로 차트와 대시보드를 생성합니다.', '대시보드', tryN(() => {
      if (!ANA.data && !ANA.error) anaLoad(false);
      return ANA.data.dashboards.length;
    }), 0],
    ['metadata', '모델 설명과 지표를 한곳에서 관리합니다.', '지표', tryN(() => {
      if (!META.graph) metaLoad();
      return META.graph.configured ? metaAll(META.graph).length : null;
    }), 0],
  ];
  const box = el('<nav class="home-apps" aria-label="서비스"></nav>');
  CARDS.forEach(([id, desc, unit, n, bad]) => {
    const b = el(`<button class="home-app" data-service="${id}">
      <span class="home-app-i">${svcIcon(id, 56)}${bad ? `<span class="bdg err"><span class="dt"></span>실패 ${bad}</span>` : ''}</span>
      <b>${esc(MENUS.find(m => m.id === id).label)}</b><span class="home-app-d">${esc(desc)}</span>
      <span class="home-app-n"><span>${esc(unit)}</span><em>${n == null ? '—' : n}</em></span></button>`);
    b.onclick = () => go(id);
    box.appendChild(b);
  });
  return box;
}
HELP.modeling.t = '데이터 모델';
HELP.modeling.items = [
  '하나의 SQL로 하나의 데이터 모델을 정의합니다. 출력 테이블도 하나입니다.',
  '입력은 데이터 수집이 생성한 SOURCE 또는 앞서 생성한 DATA MODEL 입니다.',
  '모델 사이의 실행 순서는 SQL 의 ref() 가 결정합니다.',
  '여러 모델을 거친 최종 모델만 DATA MART 로 지정합니다. 중간 모델은 내부 가공용입니다.',
  'DATA MART 로 지정하면 데이터 분석에서 선택할 수 있고, 다른 모델의 입력으로는 사용할 수 없습니다.',
  '실행은 하지 않습니다. 실행 일정은 데이터 파이프라인에서 설정합니다.'];
HELP.pipeline.t = '데이터 파이프라인';
HELP.pipeline.items = [
  '데이터 모델에서 정의한 모델들을 실행하고 운영하는 화면입니다.',
  '실행 순서는 모델의 ref() 가 결정합니다.',
  '실행 설정 에서 예약·수동 실행·선행 파이프라인 트리거를 정합니다.',
  '실행 흐름 에서 성공·실패와 모델별 실행 로그를 확인합니다.',
  '데이터 수집의 예약된 수집기도 같은 화면에서 함께 모니터링합니다.',
  '새 가공 로직이 필요하면 데이터 모델 화면에서 모델을 생성해 가져옵니다.'];
/* 수집·분석은 도움말이 없어 홈 것이 대신 떠 있었다. 두 화면 모두 흐름의
   양 끝이라 «앞뒤로 무엇이 이어지는가» 를 여기서 말해 준다. */
HELP.ingest = { t: '데이터 수집', items: [
  '외부 데이터 소스에 연결해 수집기를 생성합니다. 흐름의 시작점입니다.',
  '수집 대상·적재 방식(증분 적재·전체 적재)·실행 방식(예약·수동)을 정합니다.',
  '원본 그대로 적재하며, 정제는 데이터 모델에서 처리합니다.',
  '적재된 데이터는 SOURCE 가 되어 데이터 모델 화면에서 입력으로 사용할 수 있습니다.',
  '수집 상세의 다음 단계 에서 SOURCE 확인 · 데이터 모델 생성으로 바로 넘어갑니다.',
  '예약 실행을 켠 수집기는 데이터 파이프라인 화면에서 함께 모니터링합니다.'] };
HELP.analytics = { t: '데이터 분석', items: [
  'DATA MART 로 지정된 데이터 모델만 분석 데이터로 선택할 수 있습니다.',
  'SOURCE 와 중간 DATA MODEL 은 목록에 표시되지 않습니다.',
  '선택할 데이터가 없으면 데이터 모델 화면에서 최종 모델을 DATA MART 로 지정하세요.',
  '데이터를 선택한 뒤 시각화·차원·측정값·조건을 정하고 실행해 결과를 확인합니다.',
  '저장한 분석은 대시보드에 추가할 수 있습니다.',
  '대시보드 제목줄에서 이 분석이 어떤 DATA MART 를 쓰는지, 그 데이터가 언제 적재됐는지 확인합니다.'] };
HELP.home.t = '홈';
HELP.home.items = [
  '서비스는 하나의 흐름입니다 — 데이터 수집 → 데이터 모델 → 데이터 파이프라인 → 데이터 품질 → 데이터 분석.',
  '카드를 선택하면 해당 서비스로 이동합니다. 숫자는 서비스별 등록 건수입니다.',
  '어느 화면에서든 왼쪽 위의 격자 버튼으로 다른 서비스로 이동할 수 있습니다.',
  '요약 카드에서 실행 실패·검증 실패·수집 지연 건수를 확인합니다.',
  '어느 화면에서든 지금 보고 있는 객체의 이전 단계와 다음 단계를 함께 볼 수 있습니다.'];

/* 흔들리던 표기를 한 번에 정리한다.
   데이터 모델링 → 데이터 모델, 그리고 마트 · 데이터마트 → DATA MART.
   (「데이터 마트」는 단계 이름으로 쓰므로 그대로 둔다 — 바꾸는 것은 객체 표기다) */
/* [찾을 문자열, 바꿀 문자열]. 정규식을 쓰지 않는 이유는 g 플래그 정규식의
   test() 가 lastIndex 를 들고 다녀 두 번째 호출부터 어긋나기 때문이다. */
const TERM_FIX = [
  ['데이터 모델링', '데이터 모델'],
  ['데이터마트', 'DATA MART'],
  ['마트 모델', 'DATA MART'],
];
function fixTerms(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const hit = [];
  while (w.nextNode()) {
    if (TERM_FIX.some(([from]) => w.currentNode.nodeValue.includes(from))) hit.push(w.currentNode);
  }
  hit.forEach(n => {
    TERM_FIX.forEach(([from, to]) => { n.nodeValue = n.nodeValue.split(from).join(to); });
  });
  $$('[title*="데이터 모델링"]', root).forEach(n => n.title = n.title.replace(/데이터 모델링/g, '데이터 모델'));
}
/* (modal — fixTerms(scrim) 한 줄을 b01 본체 return 앞으로 옮겼다. 제거) */
/* ── 2. 모델 = SQL 하나 ── */
const MODEL_RULE = '하나의 SQL로 하나의 데이터 모델을 정의합니다.';
function sqlAudit(sql) {
  const s = String(sql || '');
  const body = s.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
  const stmts = body.split(';').map(x => x.trim()).filter(Boolean);
  const cte = (body.match(/\bwith\b|\)\s*,\s*[a-z_][\w]*\s+as\s*\(/gi) || []).length;
  const cteNames = [...body.matchAll(/(?:with|,)\s+([a-z_][\w]*)\s+as\s*\(/gi)].map(m => m[1]);
  const ddl = /\b(insert\s+into|create\s+table|create\s+view|drop\s+|merge\s+into|update\s+\w+\s+set|delete\s+from)\b/i.exec(body);
  const selects = (body.match(/\bselect\b/gi) || []).length;
  return { stmts: stmts.length, cte: cteNames.length, cteNames, ddl: ddl && ddl[0].trim(), selects };
}
/* (checkSql — 이후 정의가 값 캡처 없이 전면 교체. 죽은 층 제거) */
/* ── 3. 카탈로그 : SOURCE / DATA MODEL ── */
/* (modelList — 이후 정의가 값 캡처 없이 전면 교체. 죽은 층 제거) */
/* 정의 화면 머리말에 규칙 한 줄 */
/* 구분 을 SOURCE / DATA MODEL 로 */
