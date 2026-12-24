'use strict';

const BUILD = {
  opts: null, cols: null, loading: false,
  spec: { modelId: '', viz: 'table', dimensions: [], metrics: [], filters: [], limit: 100 },
  result: null, error: null, running: false, saving: false, name: '',
};

function buildReset(modelId) {
  BUILD.spec = { modelId: modelId || '', viz: 'table', dimensions: [], metrics: [],
                 filters: [], limit: 100 };
  BUILD.result = null; BUILD.error = null; BUILD.cols = null; BUILD.name = '';
}

async function buildLoadOptions() {
  if (BUILD.opts || BUILD.loading) return;
  BUILD.loading = true;
  try { BUILD.opts = await api('/analytics/build/options'); }
  catch (e) { BUILD.error = (e && e.message) || '분석 준비에 실패했습니다.'; }
  finally { BUILD.loading = false; if (S.page === 'analytics') render(); }
}

async function buildLoadColumns(modelId) {
  if (!modelId) return;
  try {
    BUILD.cols = await api(`/analytics/build/models/${encodeURIComponent(modelId)}/columns`);
  } catch (e) { BUILD.error = (e && e.message) || '컬럼을 불러오지 못했습니다.'; }
  if (S.page === 'analytics') render();
}

function buildRule() {
  const v = ((BUILD.opts && BUILD.opts.viz) || []).find(x => x.key === BUILD.spec.viz);
  return v || { dims: [0, 8], metrics: [0, 8] };
}
const buildCols = () => (BUILD.cols && BUILD.cols.columns) || [];
const buildLabel = (n) => (buildCols().find(c => c.name === n) || {}).label || n;

/* 지금 실행할 수 있는가. 못 하면 이유를 돌려준다 — 버튼만 흐리게 두면
   사용자는 무엇이 모자란지 모른다. */
function buildBlocked() {
  const s = BUILD.spec, r = buildRule();
  if (!s.modelId) return '분석할 데이터를 선택해 주세요.';
  if (s.dimensions.length < r.dims[0]) return `분할 기준을 ${r.dims[0]}개 이상 선택해 주세요.`;
  if (s.metrics.length < r.metrics[0]) return `측정값을 ${r.metrics[0]}개 이상 선택해 주세요.`;
  if (s.metrics.some(m => !m.col && m.agg !== 'COUNT')) return '측정값의 컬럼을 선택해 주세요.';
  const ops = (BUILD.opts && BUILD.opts.ops) || [];
  const bad = s.filters.find(f => {
    if (!f.col) return false;
    const o = ops.find(x => x.key === f.op);
    return o && o.needsValue && !String(f.val ?? '').length;
  });
  if (bad) return `조건 「${buildLabel(bad.col)}」 의 값을 입력해 주세요.`;
  return '';
}

async function buildRun() {
  const why = buildBlocked();
  if (why) { toast(why, 'warn'); return; }
  BUILD.running = true; BUILD.error = null; render();
  try {
    BUILD.result = await api('/analytics/build/run',
      { method: 'POST', body: JSON.stringify(BUILD.spec) });
  } catch (e) {
    BUILD.result = null; BUILD.error = (e && e.message) || '실행에 실패했습니다.';
  } finally { BUILD.running = false; render(); }
}

const newAnalysisPicker = () => ({ source: 'mart', metrics: [], query: '' });
let analysisPicker = newAnalysisPicker();

function anaBack(view) {
  const target = view === 'metadata' ? '/metadata' : '/analytics' + (view ? '/' + view : '');
  if (history.state?.from === target) {
    history.back();
    return;
  }
  if (view === 'metadata') go('metadata');
  else { S.anaView = view; go('analytics'); }
}

function pickMetrics(p, tools, start) {
  const g = analysisGraph(p);
  if (!g) return;
  const approved = approvedMetrics(g);
  if (!approved.length) {
    p.appendChild(el('<div class="ana-empty">승인된 지표가 없습니다. 데이터 시맨틱에서 지표를 승인해 주세요.</div>'));
    return;
  }
  const search = el(`<div class="srch">${ic('search')}<input class="inp" type="search" aria-label="지표 검색"
    placeholder="지표 이름 또는 ID 검색" value="${esc(analysisPicker.query)}"></div>`);
  const count = el('<span class="t12 mut" role="status"></span>');
  const grid = el('<div class="ana-opts metric-options"></div>');
  const empty = el('<div class="ana-empty">검색 결과가 없습니다.</div>');
  tools.append(search, count);
  p.append(grid, empty);
  const selected = analysisPicker.metrics;
  const sync = () => {
    count.textContent = selected.length + ' / 4 선택';
    start.disabled = !selected.length;
    for (const b of grid.children) {
      const on = selected.includes(b.dataset.metric);
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
      b.disabled = !on && selected.length >= 4;
    }
  };
  const draw = () => {
    const q = analysisPicker.query.trim().toLowerCase();
    grid.replaceChildren();
    for (const m of approved) {
      const name = metaName(m).title;
      if (q && !(name + ' ' + m.ref).toLowerCase().includes(q)) continue;
      const b = el(`<button class="ana-opt" data-metric="${esc(m.ref)}" title="${esc(m.description || m.ref)}">
        ${ANA_ICON}<span class="f1"><b class="trunc">${esc(name)}</b><span class="trunc">${esc(m.ref)}</span></span></button>`);
      b.onclick = () => {
        const i = selected.indexOf(m.ref);
        if (i >= 0) selected.splice(i, 1);
        else if (selected.length < 4) selected.push(m.ref);
        sync();
      };
      grid.appendChild(b);
    }
    empty.hidden = !!grid.childElementCount;
    sync();
  };
  $('input', search).oninput = e => { analysisPicker.query = e.target.value; draw(); };
  draw();
}

function anaPickData(p) {
  const byMetrics = analysisPicker.source === 'metrics';
  const start = qBtn('분석 시작', 'primary', () => {
    if (byMetrics) startMetricAnalysis(analysisPicker.metrics, []);
    else { BUILD.fromPicker = true; S.anaView = 'build'; render(); }
  });
  start.id = 'pkGo';
  start.disabled = byMetrics || !BUILD.spec.modelId;
  const label = anaDash(S.anaTab)?.name || (S.anaPart === 'mart' ? '분석 대상 데이터' : '전체 대시보드');
  p = qHead(p, { title: '새 분석', sub: byMetrics ? '승인된 지표를 최대 4개까지 선택하세요.' : '분석할 DATA MART를 선택하세요.',
    actions: [start], crumbs: [{ label, go: () => anaBack('') }, { label: '새 분석' }] });
  const tools = el('<div class="ana-source"></div>');
  tools.appendChild(segCtl('분석 기준', [['mart', 'DATA MART'], ['metrics', '시맨틱 지표']], analysisPicker.source,
    key => { analysisPicker.source = key; render(); }));
  p.appendChild(tools);
  if (byMetrics) return pickMetrics(p, tools, start);
  if (!BUILD.error) buildLoadOptions();
  if (!BUILD.opts) {
    p.appendChild(el(`<div class="ana-empty">${BUILD.error ? esc(BUILD.error) : '불러오는 중…'}</div>`));
    return;
  }
  const models = (BUILD.opts.models || []).filter(m => m.group === 'DATA MART');
  if (!models.length) {
    const empty = el(`<div class="ana-empty" style="line-height:1.8">
      DATA MART 가 없습니다.<br>
      시맨틱 지표를 선택하거나 DATA MART를 지정해 주세요.<br>
      데이터 모델 화면에서 최종 모델을 선택해 「DATA MART 지정」을 클릭해 주세요.
      <div style="margin-top:14px"><button class="btn pri" id="pkToModel">
        ${ic14('model')}데이터 모델로 이동</button></div></div>`);
    p.appendChild(empty);
    $('#pkToModel', empty).onclick = () => go('modeling');
    return;
  }

  const grid = el('<div class="ana-opts"></div>');
  models.forEach(m => {
    const on = BUILD.spec.modelId === m.id;
    /* 설명은 첫 줄만 — 모델 설명은 여러 줄짜리 문서라 카드에 통째로 들어가면
       무엇을 고르는 화면인지 읽히지 않는다. */
    const line = String(m.desc || '').split('\n')[0].trim();
    const b = el(`<button class="ana-opt ${on ? 'on' : ''}" aria-pressed="${on}" data-m="${esc(m.id)}"
      title="${esc(m.name || m.id)}\n${esc(m.phys || '')}">
      ${ANA_ICON}<span class="f1" style="min-width:0"><b class="trunc">${esc(m.name || m.id)}</b>
      <span class="trunc">${esc(line || m.phys || '')}</span></span></button>`);
    grid.appendChild(b);
  });
  p.appendChild(grid);

  $$('[data-m]', p).forEach(b => b.onclick = () => {
    buildReset(b.dataset.m);
    buildLoadColumns(b.dataset.m);
    render();
  });
}

/* ── 화면 3 — 분석/시각화 ───────────────────────────────────── */



S.bPick = S.bPick || null;      // 'dim' | 'val' | 'cond' — 열린 선택 모달
S.bQuery = S.bQuery || '';      // 모달 안 검색어

const B_ZONES = [
  { key: 'dim',  label: '분할 기준', icon: 'tbl',
    hint: '예: 자치구, 면적대' },
  { key: 'val',  label: '측정값', icon: 'spark',
    hint: '예: 전세가율, 갭' },
  { key: 'cond', label: '조건', icon: 'filter',
    hint: '미지정 시 전체 조회' },
];

/* 담긴 것 — 자리마다 저장 위치가 다르다. */
function bItems(key) {
  const s = BUILD.spec;
  if (key === 'dim') return s.dimensions.map(n => ({ name: buildLabel(n), raw: n, role: '기준' }));
  if (key === 'val') return s.metrics.map((m, i) => ({
    name: m.col ? buildLabel(m.col) : '(컬럼 미선택)', raw: m.col, role: m.agg, idx: i }));
  return s.filters.map((f, i) => ({
    name: f.col ? buildLabel(f.col) : '(컬럼 미선택)', raw: f.col,
    role: `${f.op} ${f.val ?? ''}`.trim(), idx: i }));
}

function bDrop(key, it) {
  const s = BUILD.spec;
  if (key === 'dim') s.dimensions = s.dimensions.filter(n => n !== it.raw);
  else if (key === 'val') s.metrics.splice(it.idx, 1);
  else s.filters.splice(it.idx, 1);
  BUILD.result = null; render();
}

function bAdd(key, colName) {
  const s = BUILD.spec, r = buildRule();
  if (key === 'dim') {
    if (s.dimensions.includes(colName)) return;
    if (s.dimensions.length >= r.dims[1]) { toast(`${r.dims[1]}개까지 추가할 수 있습니다.`, 'warn'); return; }
    s.dimensions.push(colName);
  } else if (key === 'val') {
    if (s.metrics.length >= r.metrics[1]) { toast(`${r.metrics[1]}개까지 추가할 수 있습니다.`, 'warn'); return; }
    s.metrics.push({ col: colName, agg: 'SUM' });
  } else {
    s.filters.push({ col: colName, op: '==', val: '' });
  }
  BUILD.result = null; render();
}

/* 담는 자리 하나 */
function bZone(z) {
  const items = bItems(z.key);
  const r = buildRule();
  const cap = z.key === 'dim' ? r.dims[1] : z.key === 'val' ? r.metrics[1] : null;
  const box = el(`<div class="dcb-zone">
    <div class="dcb-zh">
      <span class="row g6" style="align-items:center">
        ${ic14(z.icon, 'fnt')}<span class="t">${z.label}</span>
        <span class="n">${cap ? `${items.length}/${cap}` : items.length}</span></span>
      <button class="btn gho sm dcb-add">${ic14('plus')}추가</button>
    </div>
    <div class="dcb-items"></div>
  </div>`);
  const host = $('.dcb-items', box);
  if (!items.length) {
    const e = el(`<button class="dcb-empty">${esc(z.hint)}</button>`);
    e.onclick = () => { S.bPick = z.key; S.bQuery = ''; render(); };
    host.appendChild(e);
  }
  items.forEach(it => {
    const chip = el(`<div class="dcb-chip">
      <span class="nm trunc">${esc(it.name)}</span>
      <span class="rl">${esc(it.role)}</span>
      <button class="iconbtn xs" title="빼기">${ic14('x')}</button></div>`);
    $('.iconbtn', chip).onclick = () => bDrop(z.key, it);
    host.appendChild(chip);
  });
  $('.dcb-add', box).onclick = () => { S.bPick = z.key; S.bQuery = ''; render(); };
  return box;
}

/* 필드 선택 모달 — 자리마다 고를 수 있는 항목이 다르다. */
function bPicker() {
  const key = S.bPick;
  if (!key) return null;
  const cols = buildCols();
  const q = (S.bQuery || '').trim().toLowerCase();
  const match = (c) => !q || String(c.label).toLowerCase().includes(q)
    || String(c.name).toLowerCase().includes(q);

  const groups = key === 'dim'
    ? [{ label: '구분 항목', items: cols.filter(c => c.role !== 'measure') }]
    : key === 'val'
      ? [{ label: '숫자 항목', items: cols.filter(c => c.role === 'measure') }]
      : [{ label: '구분 항목', items: cols.filter(c => c.role !== 'measure') },
         { label: '숫자 항목', items: cols.filter(c => c.role === 'measure') }];

  const picked = new Set([
    ...BUILD.spec.dimensions,
    ...BUILD.spec.metrics.map(m => m.col),
    ...BUILD.spec.filters.map(f => f.col)].filter(Boolean));


  $$('.scrim').forEach(sc => { if ($('.dcb-pmodal', sc)) sc.remove(); });

  const title = key === 'dim' ? '분할 기준 선택' : key === 'val' ? '측정값 선택' : '조건 항목 선택';
  const hint = key === 'cond' ? '항목별 조건값 지정' : '추가한 항목은 아래에 표시됩니다.';

  const h = `<div class="modal-h"><span class="modal-t">${title}</span>
      <button class="iconbtn sp" data-close>${ic('x')}</button></div>
    <div class="dcb-psrch">${ic14('search', 'fnt')}
      <input placeholder="필드 검색" value="${esc(S.bQuery || '')}"></div>
    <div class="modal-b dcb-plist"></div>
    <div class="modal-f" style="justify-content:space-between">
      <span class="t12 fnt">${hint}</span>
      <button class="btn" data-close>닫기</button></div>`;
  const { m, close } = modal(h, { sm: true });
  m.classList.add('dcb-pmodal');

  const list = $('.dcb-plist', m);
  groups.forEach(g => {
    const hit = g.items.filter(match);
    if (!hit.length) return;
    list.appendChild(el(`<div class="dcb-pgrp">${g.label}
      <span class="n">${hit.length}</span></div>`));
    hit.forEach(c => {
      const on = picked.has(c.name);
      const b = el(`<button class="dcb-pitem ${on ? 'on' : ''}">
        ${ic14(c.role === 'measure' ? 'spark' : 'code', 'fnt')}
        <span class="nm trunc">${esc(c.label)}</span>
        <span class="st">${on ? '추가됨' : ''}</span></button>`);
      b.onclick = () => { bAdd(key, c.name); };
      list.appendChild(b);
    });
  });
  if (!list.children.length) {
    list.appendChild(el('<div class="ana-empty">검색 결과가 없습니다.</div>'));
  }

  const srch = $('.dcb-psrch input', m);
  srch.oninput = (e) => {
    S.bQuery = e.target.value;
    const at = e.target.selectionStart; render();
    const again = $('.dcb-psrch input');
    if (again) { again.focus(); again.setSelectionRange(at, at); }
  };
  $$('[data-close]', m).forEach(b => b.onclick = () => { S.bPick = null; S.bQuery = ''; close(); render(); });
  setTimeout(() => srch.focus(), 0);
  return m;
}

/* 결과 — 실행 전에는 체크리스트, 실행 후에는 표 또는 막대.
   체크리스트를 두는 이유는, 실행이 안 될 때 «왜» 를 버튼 흐림만으로 알 수 없어서다.
   무엇이 채워졌고 무엇이 비었는지를 한 줄씩 보여준다. */
function bResult(host) {
  const s = BUILD.spec;
  const why = buildBlocked();
  const card = el(`<div class="dcb-res">
    <div class="dcb-rh">
      <span class="row" style="align-items:baseline">
        <span class="t">결과</span>
        <span class="n">${BUILD.result
          ? `${BUILD.result.rowCount}행` : (BUILD.running ? '실행 중…' : '실행 전')}</span></span>
    </div></div>`);

  if (BUILD.error) {
    card.appendChild(el(`<div class="ana-empty">${esc(BUILD.error)}</div>`));
    host.appendChild(card); return;
  }

  if (!BUILD.result) {
    const chk = (label, ok, val, need) => `<div class="dcb-chk">
      ${ic14(ok ? 'checkc' : (need ? 'alert' : 'minus'), ok ? 'ok' : 'fnt')}
      <span class="lb">${label}</span>
      <span class="vl trunc">${esc(val)}</span></div>`;
    const dims = s.dimensions.map(buildLabel);
    const vals = s.metrics.map(m => m.col ? buildLabel(m.col) : '(컬럼 미선택)');
    const conds = s.filters.map(f => f.col ? buildLabel(f.col) : '(컬럼 미선택)');
    const vizLabel = ((BUILD.opts && BUILD.opts.viz) || [])
      .find(v => v.key === s.viz);

    const box = el(`<div class="dcb-empty-wrap">
      <div class="col g6" style="align-items:center">
        <span class="t1">${why ? '조회 항목을 먼저 추가해 주세요.' : '실행 후 결과가 표시됩니다.'}</span>
        <span class="t2">${esc(why || '설정은 분석과 함께 저장됩니다.')}</span>
      </div>
      <div class="dcb-chks">
        ${chk('시각화 유형', true, (vizLabel && vizLabel.label) || s.viz, false)}
        ${chk('분할 기준', dims.length > 0, dims.join(', ') || '선택 필요', true)}
        ${chk('측정값', vals.length > 0, vals.join(', ') || '선택 필요', true)}
        ${chk('조건', conds.length > 0, conds.join(', ') || '없음', false)}
      </div></div>`);
    const run = el(`<button class="btn pri" ${BUILD.running ? 'disabled' : ''}>
      ${ic14('play')}${BUILD.running ? '실행 중…' : '실행'}</button>`);
    run.onclick = buildRun;
    box.appendChild(run);
    card.appendChild(box); host.appendChild(card); return;
  }

  /* 차트 — 저장하면 대시보드에 나올 모양 그대로다. 값은 아래 테이블에도 있다. */
  if (BUILD.result.viz !== 'table' && BUILD.result.rows.length) {
    const pic = el('<div style="height:300px;flex:none;padding:12px 16px 0"></div>');
    card.appendChild(pic);
    setTimeout(() => { if (pic.isConnected) drawChart(pic, BUILD.result); });   // 화면에 붙어 크기가 잡힌 뒤에 그린다
  }
  /* 표 — 데이터 미리보기와 같은 문법을 쓴다. 다른 도구처럼 느껴지지 않게. */
  const h = BUILD.result.headers || BUILD.result.columns;
  const wrap = el(`<div class="dcb-rbody">
    <div class="tbl" style="--cols:${h.map(() => 'minmax(120px,1fr)').join(' ')};min-width:100%"></div>
  </div>`);
  const t = $('.tbl', wrap);
  t.appendChild(el(`<div class="th">${h.map(x => `<span>${esc(x)}</span>`).join('')}</div>`));
  BUILD.result.rows.forEach(r => t.appendChild(el(
    `<div class="tr static" style="min-height:34px">${r.map(v =>
      `<span class="mono t12 trunc">${v === null || v === undefined ? '—' : esc(v)}</span>`
    ).join('')}</div>`)));
  card.appendChild(wrap);
  host.appendChild(card);
}

function anaBuild(p) {
  if (!BUILD.error) buildLoadOptions();
  const model = ((BUILD.opts && BUILD.opts.models) || [])
    .find(m => m.id === BUILD.spec.modelId);

  /* 상단 바 — 이름과 출처가 한 줄, 동작이 오른쪽. */
  const bar = el(`<div class="dcb-bar">
    <div class="row g12" style="min-width:0;align-items:center">
      <button class="iconbtn" id="bBack" title="이전 화면으로" aria-label="이전 화면으로">${ic14('chevl')}</button>
      <div class="col" style="gap:2px;min-width:0">
        <input class="dcb-name" id="bName" placeholder="분석 이름"
          value="${esc(BUILD.name || '')}">
        <span class="row g6" style="align-items:center;min-width:0">
          <span class="dcb-src trunc">${esc(model ? (model.phys || model.id) : '데이터 미선택')}</span>
        </span>
      </div>
    </div>
    <div class="row" style="flex:none;align-items:center">
      <select class="inp sm" id="bDash" style="max-width:190px">
        <option value="">대시보드 미지정</option>
        ${((ANA.data && ANA.data.dashboards) || []).map(d =>
          `<option value="${d.id}">${esc(d.name)}</option>`).join('')}
        <option value="__new">＋ 새 대시보드…</option>
      </select>
      <input class="inp sm" id="bNewDash" placeholder="새 대시보드 이름"
        style="max-width:170px;display:none">
      <button class="btn sm" id="bRun" ${BUILD.running ? 'disabled' : ''}>
        ${ic14('play')}${BUILD.running ? '실행 중…' : '실행'}</button>
      <button class="btn pri sm" id="bSave" ${BUILD.saving ? 'disabled' : ''}>
        ${ic14('save')}${BUILD.saving ? '저장 중…' : '저장'}</button>
    </div>
  </div>`);
  $('#bBack', bar).onclick = () => { S.bPick = null; anaBack(BUILD.fromPicker ? 'pick' : ''); };
  p.appendChild(bar);

  const scroll = el('<div class="ana-scroll"></div>');
  const grid = el('<div class="dcb-grid"></div>');
  scroll.appendChild(grid); p.appendChild(scroll);

  if (!BUILD.opts) {
    grid.appendChild(el(`<div class="ana-empty">${
      BUILD.error ? esc(BUILD.error) : '불러오는 중…'}</div>`));
    return;
  }

  /* 좌 — 설정 패널 */
  const panel = el('<div class="dcb-panel"></div>');
  const viz = el(`<div class="dcb-viz">
    <span class="lb">시각화 유형</span>
    <div class="tiles"></div></div>`);
  const tiles = $('.tiles', viz);
  (BUILD.opts.viz || []).forEach(v => {
    const on = BUILD.spec.viz === v.key;
    const b = el(`<button class="dcb-tile ${on ? 'on' : ''}">
      ${ic14({ table: 'tbl', bar: 'chart', line: 'spark', pie: 'cube', kpi: 'code' }[v.key] || 'chart')}
      <span>${esc(v.label)}</span></button>`);
    b.onclick = () => { BUILD.spec.viz = v.key; BUILD.result = null; render(); };
    tiles.appendChild(b);
  });
  panel.appendChild(viz);
  B_ZONES.forEach(z => panel.appendChild(bZone(z)));
  const foot = el(`<div class="dcb-pfoot">
    <span class="t12 fnt">${esc(BUILD.spec.viz)} · 기준 ${BUILD.spec.dimensions.length} · 값 ${BUILD.spec.metrics.length} · 조건 ${BUILD.spec.filters.length}</span>
    <button class="lnk" id="bReset">초기화</button></div>`);
  $('#bReset', foot).onclick = () => {
    buildReset(BUILD.spec.modelId);
    buildLoadColumns(BUILD.spec.modelId); render();
  };
  panel.appendChild(foot);
  grid.appendChild(panel);

  /* 우 — 결과 */
  const right = el('<div class="col" style="min-width:0"></div>');
  bResult(right);
  grid.appendChild(right);

  /* 동작 */
  const sel = $('#bDash', bar), nd = $('#bNewDash', bar);
  sel.onchange = () => { nd.style.display = sel.value === '__new' ? '' : 'none'; };
  $('#bName', bar).oninput = (e) => { BUILD.name = e.target.value; };
  $('#bRun', bar).onclick = buildRun;
  $('#bSave', bar).onclick = async () => {
    const name = (BUILD.name || '').trim();
    if (!name) { toast('분석 이름을 입력해 주세요.', 'warn'); $('#bName', bar).focus(); return; }
    const why = buildBlocked();
    if (why) { toast(why, 'warn'); return; }
    const body = { name, spec: BUILD.spec };
    if (sel.value === '__new') {
      const t = (nd.value || '').trim();
      if (!t) { toast('새 대시보드 이름을 입력해 주세요.', 'warn'); return; }
      body.newDashboardTitle = t;
    } else if (sel.value) body.dashboardId = Number(sel.value);

    BUILD.saving = true; render();
    try {
      const r = await api('/analytics/build/save',
        { method: 'POST', body: JSON.stringify(body) });
      toast(`「${r.name}」 저장됨` + (r.dashboardId ? ' · 대시보드에 추가' : ''));
      S.anaView = ''; ANA.data = null; await anaLoad(true);
      if (r.dashboardId) { delete ANA.frames[r.dashboardId]; anaOpenTab(r.dashboardId); }
    } catch (e) {
      toast((e && e.message) || '저장에 실패했습니다.', 'err');
    } finally { BUILD.saving = false; render(); }
  };

  if (S.bPick) bPicker();
}
