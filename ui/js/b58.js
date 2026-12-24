/* ── b58 — 데이터 시맨틱: 지표와 모델 설명 ──
   역할은 이렇게 나눈다.
   - 모델(테이블)은 데이터맵에서 만들고 고친다. SQL·컬럼은 여기서 바꾸지 않는다.
   - 그 모델의 «뜻» — 설명과 지표 — 은 여기서만 적는다. 데이터맵은 보여 주기만 한다.
   정본은 앱 데이터 폴더의 지표 정의 파일(Ossie yaml)이다.
   - 승인된 정의를 읽는다(/semantic/graph). 지표 값과 SQL 은 t2s 가 정의대로 만든다 — LLM 을 쓰지 않는다.
   - 저장하면 «초안» 이 된다(/semantic/local). 「초안」의 「전체 승인」이 초안을 승인된 정의로 바꾼다.
   - 정의에 없는 모델의 설명만 모델 파일(dbt)에 바로 저장한다(/models). */
'use strict';

const META = {
  graph: null, local: null, loading: false,
  view: 'metric',
  sel: null,          // 지표 ref. 승인 대기는 'local:' + ref, 모델은 'ds:' + 이름
  tab: 'list',        // 지표 보기 방식 list 목록 · graph 그래프
  query: '', model: '', status: '',   // 목록·그래프가 함께 쓰는 조건
  open: {}, more: {}, // 펼친 묶음, 묶음마다 그리는 수
  prev: null,         // 계산 상세·값 조회 상태
  edit: null,         // 상세 자리에서 고치는 내용
  sqls: {},           // 만들어 둔 지표 SQL
};

async function metaLoad(refresh) {
  if (META.loading) return;
  META.loading = true;
  const q = refresh ? '?refresh=true' : '';
  const [g, l] = await Promise.all([
    api('/semantic/graph' + q).catch(e => ({ error: (e && e.message) || String(e) })),
    api('/semantic/local').catch(e => ({ configured: false, error: (e && e.message) || String(e) })),
  ]);
  META.graph = g; META.local = l; META.loading = false;
  /* 홈 카드는 지표 수를, 데이터맵은 모델 설명과 지표를 쓴다 */
  if (['metadata', 'home', 'modeling'].includes(S.page) ||
      (S.page === 'analytics' && ['pick', 'metrics'].includes(S.anaView))) render();
}
const metaClear = () => Object.assign(META, { query: '', model: '', status: '', open: {}, more: {} });
const metaAll = g => [...g.datasets.flatMap(d => d.metrics), ...(g.modelMetrics || [])];

function metaReload(refresh) {
  META.graph = META.local = META.prev = META.edit = null; META.sqls = {}; semInvalidate(); metaLoad(refresh); render();
}

/* 화면 이름 — 설명의 첫 마디가 이름이면 그것을 쓴다. 「고유 고객 수. 조회 범위에서 …」 → 고유 고객 수
   문장으로 시작하거나(「주문 1건이 1행이다」) 길면 영문 이름을 그대로 쓴다. */
function metaName(x) {
  const id = x.name || x.ref || '', text = (x.description || '').trim(), m = text.match(/^(.{1,30}?)(?:\.\s+|\.?$)([\s\S]*)$/);
  return !m || /다$/.test(m[1]) ? { title: id, id: '', body: text, pct: false }
    : { title: m[1].replace(/\s*\(%\)$/, ''), id, body: m[2], pct: m[1].endsWith('(%)') };
}
/* 숫자 — 소수는 둘째 자리까지, 1보다 작으면 유효 숫자 세 자리 */
const metaNum = (v, pct) => v == null ? '—' : !/^-?[\d.]+(e[+-]?\d+)?$/i.test(String(v)) ? String(v)
  : new Intl.NumberFormat('ko-KR', Math.abs(v) >= 1 || !+v ? { minimumFractionDigits: Math.min(2, (String(v).split('.')[1] || '').length), maximumFractionDigits: 2 } : { maximumSignificantDigits: 3 }).format(v) + (pct ? '%' : '');

const metaStatus = s => s === 'approved' ? '<span class="bdg ok"><span class="dt"></span>승인</span>'
  : s === 'deprecated' ? '<span class="bdg">폐기</span>' : '<span class="bdg wait" title="승인 전">초안</span>';
const META_CHANGE = { new: '신규', changed: '수정', removed: '삭제' };
const META_TYPE = { Integer: '정수', Decimal: '소수' };

/* 다른 곳으로 옮기기 — 고치던 내용이 있으면 먼저 묻는다 */
function metaGo(fn) {
  const run = () => { META.edit = META.prev = null; fn(); render(); };
  if (!(META.edit && META.edit.dirty)) { run(); return; }
  confirmBox({ title: '편집 취소', body: '저장하지 않은 변경 사항이 삭제됩니다.', ok: '편집 취소', danger: true }, run);
}

/* 지표 하나로 — 데이터맵의 지표 이름도 부른다 */
const metaPick = ref => { metaGo(() => { semSelect(semMetricView(ref), ref); go('metadata'); }); metaReveal(); };
/* 목록 ↔ 그래프 — 고른 지표와 조회한 값은 그대로. 그래프의 모델은 «보던 곳» 이라 목록의 조건으로 넘기지 않는다 */
function metaTab(tab) {
  const st = META.prev;
  metaGo(() => { if (META.tab === 'graph' && META.sel) META.model = ''; META.view = tab === 'graph' ? 'metric' : semMetricView(META.sel); META.tab = tab; META.prev = st && !st.by ? st : null; });
  metaReveal();
}
const metaReveal = () => { const x = $('.meta-item[aria-current]'); if (x) x.scrollIntoView({ block: 'center' }); };

/* ── 모델과 정의 잇기 — 데이터맵도 쓴다 ── */
const metaIsSql = ds => /\s/.test((ds.source || '').trim());      // 테이블 이름이 아니라 SELECT 로 만든 계산용 테이블
const metaDs = d => ((META.graph && META.graph.datasets) || []).find(x => x.source === d.id);
const metaDsDraft = ds => ((META.local && META.local.changes) || []).find(c => c.kind === 'dataset' && c.ref === ds.name);
/* 모델 설명 → { text, draft }. 정의에 있으면 정의가 우선이고, 없으면 모델 파일의 설명이다. */
function metaDesc(d) {
  const ds = d.kind === 'model' && metaDs(d), draft = ds && metaDsDraft(ds);
  return { text: ((draft || ds || {}).description) || d.desc || '', draft: !!draft };
}
/* 모델 설명 화면으로 — 데이터맵의 「설명 고치기」가 부른다 */
function metaOpenDesc(d) {
  const ds = metaDs(d);
  metaGo(() => {
    semSelect('ds', 'ds:' + (ds ? ds.name : d.id));
    META.edit = { description: metaDesc(d).text, dirty: false };
    go('metadata');
  });
}

function pageMetadata() {
  if (!META.graph && !META.loading) metaLoad();
  const l = META.local, V = META.view;
  const ready = !!(META.graph && !META.graph.error && META.graph.configured);
  const g = ready ? META.graph : { datasets: [], modelMetrics: [], joins: [] };
  const local = ready && !!(l && l.configured);
  const changes = (local && l.changes) || [];
  const all = metaAll(g), models = metaModels(g);
  /* 정의에는 이미 올라갔지만 상태가 초안인 지표도 승인을 기다리는 것이다 */
  const drafts = all.filter(m => m.status === 'draft' && !changes.some(c => c.ref === m.ref));
  const todo = changes.length + drafts.length;
  const p = el('<div class="page flush q-shell"></div>');
  p.appendChild(semNav(g, local, all, todo));
  const main = el(`<main class="meta-main${V === 'metric' && META.tab === 'graph' ? ' graph' : ''}"></main>`);
  p.appendChild(main);
  const empty = (html, retry) => {
    const e = el(`<div class="meta-empty">${html}</div>`);
    if (retry) e.appendChild(qBtn('새로고침', 'secondary', () => metaReload(true), { icon: 'rot' }));
    main.appendChild(e); return p;
  };
  if (!META.graph) return empty('불러오는 중…');
  if (META.graph.error) return empty(`<p>지표 정의를 불러오지 못했습니다. ${esc(META.graph.error)}</p>`, true);
  if (!ready && V !== 'ds') {
    return empty('지표 정의 파일 없음 — 앱 데이터 폴더의 semantic 폴더에 정의 파일(*.ossie.yaml)을 추가하세요.');
  }

  if (V === 'history') { semHistory(main); return p; }
  if (V === 'chg' && !todo) return empty('승인 대기 항목이 없습니다.');
  metaWork(main, g, l, changes, drafts, models);
  return p;
}

/* 설명을 적는 대상 — 데이터맵의 모델 전부와, 정의에만 있는 계산용 테이블 */
function metaModels(g) {
  const ms = D.filter(d => d.kind === 'model');
  const row = (d, ds) => ({ key: 'ds:' + (ds ? ds.name : d.id), name: ds ? ds.name : d.id, d, ds,
    description: d ? metaDesc(d).text : ((metaDsDraft(ds) || ds).description || ''), draft: !!(ds && metaDsDraft(ds)) });
  return [...ms.map(d => row(d, metaDs(d))),
    ...g.datasets.filter(x => !ms.some(d => d.id === x.source)).map(ds => row(null, ds))];
}

/* 조건 줄 + 목록 + 상세, 또는 조건 줄 + 그래프 + 요약 */
const META_CAP = 50;      // 목록의 묶음 하나, 그래프의 한 열에 한 번에 그리는 수. 지표가 수만 개여도 이만큼만 그린다.
function metaWork(main, g, l, changes, drafts, models) {
  const V = META.view, graph = V === 'metric' && META.tab === 'graph';
  const show = m => ({ ...m, key: m.ref }), q = META.query.trim().toLowerCase();
  const hit = x => (!META.status || x.status === META.status)
    && (!q || `${x.ref || x.name} ${x.description || ''} ${(x.synonyms || []).join(' ')}`.toLowerCase().includes(q));
  const include = m => graph || !!m.derived === (V === 'derived');
  const groups = (V === 'ds' ? [['시맨틱 데이터셋', models.filter(x => x.ds)], ['정의 미등록 모델', models.filter(x => !x.ds)]]
    : V === 'dimension' ? g.datasets.map(d => [d.name, d.fields.map(f => ({ ...f, dataset: d.name,
        ref: d.name + '.' + f.name, key: d.name + '.' + f.name, status: 'approved' }))])
    : V === 'relation' ? [['관계', g.joins.map(j => ({ ...j, key: j.name, description: j.from + ' → ' + j.to }))]]
    : V === 'chg' ? [['변경 사항', changes.map(c => ({ ...c, key: 'local:' + c.ref }))], ['초안 지표', drafts.map(show)]]
    : [...g.datasets.map(d => [d.name, d.metrics.filter(include).map(show)]), ['공통', (g.modelMetrics || []).filter(include).map(show)]]
      .filter(([name]) => !META.model || name === META.model)).map(([name, xs]) => [name, xs.filter(hit)]).filter(([, xs]) => xs.length);
  const items = groups.flatMap(([, xs]) => xs);

  /* 그래프는 고른 것이 없으면 전체 모델을 보여 주므로 첫 항목을 대신 고르지 않는다 */
  let x = graph ? metaAll(g).find(m => m.ref === META.sel) : items.find(i => i.key === META.sel);
  if (!x && !(graph && !META.sel)) { META.sel = graph ? null : (items[0] || {}).key || null; META.prev = META.edit = null; x = graph ? null : items[0]; }
  if (graph) {
    const split = el('<div class="meta-split"></div>'), ds = !x && META.model && models.find(m => m.ds && m.ds.name === META.model);
    split.appendChild(metaGraph(g, x, items));
    if (!q && (x || ds)) split.appendChild(metaAside(l, x, ds));
    main.append(metaBar(g, V, (x && !q && x.dataset) || META.model), split);
    return;
  }
  const side = el('<section class="meta-side"></section>');
  side.appendChild(metaBar(g, V));
  if (V === 'derived') {
    side.appendChild(el('<p class="meta-how">집계 결과에 사칙연산을 적용한 지표입니다. 새 파생 지표에서 승인된 지표의 계산식을 조합할 수 있습니다.</p>'));
  }
  if (V === 'chg') {
    const ok = qBtn('전체 승인', 'primary', () => confirmBox({ title: '전체 승인',
      body: `초안 ${changes.length + drafts.length}건을 승인합니다. 승인한 정의가 지표와 홈에 바로 반영됩니다.`, ok: '승인' }, async () => {
      try {
        await api('/semantic/local/approve', { method: 'POST' });
        Object.entries(ANA.frames).forEach(([id, frame]) => {
          if (!frame.src.includes('&edit=1')) anaDropFrame(id);
        });
        toast('승인했습니다.'); metaReload(true);
      }
      catch (e) { fail(e); }
    }));
    ok.style.margin = '0 16px 12px';
    side.appendChild(ok);
  }
  side.appendChild(metaList(groups));
  const host = el(`<section class="meta-detail cn-scroll" data-k="${esc('meta-detail:' + META.sel)}"><div></div></section>`);
  const model = x && (x.key.startsWith('ds:') ? x : x.kind === 'dataset' && models.find(m => m.ds && m.ds.name === x.ref));
  if (!x) host.firstChild.appendChild(el('<div class="meta-empty">항목을 선택하세요.</div>'));
  else if (V === 'dimension') host.firstChild.append(...semDimension(g, x));
  else if (V === 'relation') host.firstChild.append(...semRelation(g, x));
  else host.firstChild.append(...(model ? metaModel(l, model) : META.edit ? metaEdit(x) : metaDetail(l, x)));
  main.append(side, host);
}

/* at — 그래프에서 지금 보는 모델. 지표를 고르면 그 지표의 기준 테이블이다 */
function metaBar(g, V, at = META.model) {
  const opt = (v, label, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(label)}</option>`;
  const again = `<button class="iconbtn sp" title="새로고침" aria-label="새로고침">${ic('rot')}</button>`, graph = META.tab === 'graph';
  const caption = { ds: '데이터셋', dimension: '차원', relation: '관계', chg: '초안' }[V] || '지표';
  const find = `<div class="srch">${ic('search')}<input class="inp" id="metaQ" aria-label="검색" placeholder="${caption} 검색"></div>`;
  const bar = el(`<div class="meta-bar">${!['metric', 'derived'].includes(V) ? find + again : `<div class="seg" role="tablist" aria-label="보기 방식">
      ${[['list', '목록'], ['graph', '그래프']].map(([k, t]) => `<button role="tab" data-tab="${k}" class="${META.tab === k ? 'on' : ''}" aria-selected="${META.tab === k}">${t}</button>`).join('')}</div>
    ${graph ? '' : again}${find}
    <select class="inp" data-k="model" aria-label="모델">${opt('', '모델 전체', at)}${g.datasets.filter(d => d.metrics.length || d.name === at)
      .map(d => opt(d.name, d.name, at)).join('')}</select>
    <select class="inp" data-k="status" aria-label="상태">${opt('', '상태 전체', META.status)}${opt('approved', '승인', META.status)}${opt('draft', '초안', META.status)}</select>
    ${graph ? again : ''}`}</div>`);
  $$('[data-tab]', bar).forEach(t => t.onclick = () => metaTab(t.dataset.tab));
  $$('select', bar).forEach(s => s.onchange = () => { const k = s.dataset.k, v = s.value; s.value = k === 'model' ? at : META[k];
    metaGo(() => { META[k] = v; META.open = {}; META.more = {}; if (META.tab === 'graph' && k === 'model') META.sel = null; }); });
  $('.iconbtn', bar).onclick = () => metaGo(() => metaReload(true));
  const inp = $('#metaQ', bar);
  inp.value = META.query;
  inp.oninput = e => { const c = e.target.selectionStart; META.query = e.target.value; META.open = {}; META.more = {};
    if (META.tab === 'graph') META.model = '';      // 그래프의 모델은 «지금 보는 곳» 이라 검색을 그 안에 가두지 않는다
    render();
    const n = $('#metaQ'); n.focus(); n.setSelectionRange(c, c); };
  return bar;
}

/* ── 목록 — 묶음마다 접고 편다. 많으면 앞쪽 묶음만 펼치고, 묶음 안에서도 META_CAP 개씩 그린다.
   숫자는 접혀서 안이 안 보일 때만, 단위를 붙여 이름 옆에 쓴다 ── */
function metaList(groups) {
  const list = el('<div class="meta-list cn-scroll" data-k="meta-list" aria-label="목록"></div>');
  let drawn = 0;
  groups.forEach(([name, xs]) => {
    const sel = xs.find(x => x.key === META.sel);
    const open = META.open[name] ?? (!!sel || drawn < 200);
    const head = el(`<button class="meta-g" aria-expanded="${open}">${ic14('chev')}<span class="trunc">${esc(name)}</span>${
      open ? '' : `<em>${{ metric: '지표 ', derived: '파생 지표 ', ds: '데이터셋 ', dimension: '차원 ', relation: '관계 ', chg: '' }[META.view]}${xs.length.toLocaleString()}${META.view === 'chg' ? '건' : '개'}</em>`}</button>`);
    head.onclick = () => { META.open[name] = !open; render(); };
    list.appendChild(head);
    if (!open) return;
    const rows = xs.slice(0, META.more[name] || META_CAP);
    if (sel && !rows.includes(sel)) rows.unshift(sel);
    drawn += rows.length;
    rows.forEach(x => {
      const ds = x.key.startsWith('ds:'), n = ds || x.kind === 'dataset' || META.view === 'relation' ? { title: x.name || x.ref, body: x.description } : metaName(x);
      const badge = ds ? (x.draft ? '<span class="bdg wait">승인 대기</span>' : '')
        : x.change ? `<span class="bdg warn">${x.kind === 'dataset' ? '설명 수정' : META_CHANGE[x.change]}</span>` : x.status === 'approved' ? '' : metaStatus(x.status);
      const row = el(`<button class="meta-item" data-ref="${esc(x.ref || x.name)}" ${META.sel === x.key ? 'aria-current="true"' : ''}>
        <span><b class="trunc">${esc(n.title)}</b>
        <span class="trunc ${n.id ? 'mono' : ''}">${esc(n.id ? (x.change ? x.ref : n.id) : n.body || '설명이 없습니다.')}</span></span>${badge}</button>`);
      row.onclick = () => metaGo(() => { META.sel = x.key; });
      list.appendChild(row);
    });
    if (rows.length < xs.length) {
      const more = el('<button class="meta-item meta-add">더보기</button>');
      more.onclick = () => { META.more[name] = (META.more[name] || META_CAP) + META_CAP; render(); };
      list.appendChild(more);
    }
  });
  if (!groups.length) list.appendChild(el('<div class="meta-empty">조회 결과가 없습니다.</div>'));
  return list;
}

/* ── 그래프 — 전체를 다 그리지 않고 «고른 것과 이어진 것» 만 그린다 ──
   아무것도 안 고름: 모델과 조인 · 모델: 조인 모델 → 모델 → 지표 · 지표: 참조 모델 → 기준 → 지표 → 연관 지표 · 검색: 모델 → 찾은 지표 */
const metaColsBy = m => {                                   // 지표가 쓰는 컬럼을 모델별로 { 모델: [컬럼] }
  const out = {};
  (m.columns || []).forEach(({ column }) => {
    const at = column.lastIndexOf('.'), d = D.find(x => x.phys === column.slice(0, at)), ds = d && metaDs(d);
    const k = ds ? ds.name : d ? d.id : column.slice(0, at);
    (out[k] = out[k] || []).push(column.slice(at + 1));
  });
  return out;
};
/* 연관 지표 — 같은 컬럼을 쓰는 지표. 겹치는 비율이 큰 순서 */
function metaNear(m, all) {
  const mine = new Set((m.columns || []).map(c => c.column));
  return all.filter(x => x.ref !== m.ref).map(x => {
    const cs = (x.columns || []).map(c => c.column), both = cs.filter(c => mine.has(c));
    return { m: x, both, score: both.length / (mine.size + cs.length - both.length || 1) };
  }).filter(x => x.both.length).sort((a, b) => b.score - a.score || a.m.ref.localeCompare(b.m.ref));
}

function metaGraph(g, m, items) {
  const all = metaAll(g).filter(x => !META.status || x.status === META.status), q = META.query.trim(), joins = g.joins || [];
  const cap = META.more.graph || (m && !q ? 8 : META_CAP), cols = [], edges = [];
  const many = name => { const n = ((g.datasets.find(d => d.name === name) || {}).metrics || []).length; return n ? `지표 ${n.toLocaleString()}개` : ''; };
  const dsNode = (name, sub, on) => ({ id: 'ds:' + name, label: name, on, sub: sub ?? many(name), go: () => { META.model = name; META.sel = null; } });
  const mNode = (x, tip, on) => { const n = metaName(x); return { id: x.ref, label: n.title, sub: n.id || x.dataset, tip, metric: true, on, draft: x.status === 'draft',
    go: () => { META.sel = x.ref; META.model = x.dataset || ''; } }; };
  const col = (title, nodes) => {
    if (!nodes.length) return;
    const over = nodes.length - cap;
    cols.push({ title, nodes: over > 0 ? [...nodes.slice(0, cap), { id: '+' + title, label: '더보기', more: true }] : nodes });
  };
  const focus = !q && !m && META.model;

  if (q) {
    const ms = items.slice(0, cap);
    col('기준 테이블', [...new Set(ms.map(x => x.dataset))].filter(Boolean).map(n => dsNode(n)));
    col('지표', items.map(x => mNode(x)));
    ms.forEach(x => edges.push(['ds:' + x.dataset, x.ref]));
  } else if (m) {
    const by = metaColsBy(m), refs = Object.keys(by).filter(n => n !== m.dataset), near = metaNear(m, all);
    col('참조 모델', refs.map(n => dsNode(n, by[n].join(', '))));
    if (m.dataset) col('기준 테이블', [dsNode(m.dataset, (by[m.dataset] || []).join(', '))]);
    col('지표', [mNode(m, '', true)]);
    col('연관 지표', near.map(x => mNode(x.m, `공통 컬럼 ${x.both.map(c => c.split('.').pop()).join(', ')}`)));
    refs.forEach(n => edges.push(['ds:' + n, 'ds:' + m.dataset]));
    edges.push(['ds:' + m.dataset, m.ref]);
    near.forEach(x => edges.push([m.ref, x.m.ref]));
  } else if (focus) {
    const near = [...new Set(joins.filter(j => j.from === focus || j.to === focus).map(j => j.from === focus ? j.to : j.from))];
    const own = all.filter(x => x.dataset === focus), use = all.filter(x => x.dataset !== focus && metaColsBy(x)[focus]);
    col('조인 모델', near.map(n => dsNode(n)));
    col('모델', [dsNode(focus, undefined, true)]);
    col('지표', [...own.map(x => mNode(x)), ...use.map(x => mNode(x, `기준 테이블 ${x.dataset}`))]);
    near.forEach(n => edges.push(['ds:' + n, 'ds:' + focus]));
    [...own, ...use].forEach(x => edges.push(['ds:' + focus, x.ref]));
  } else {
    /* 조인 방향대로 왼쪽에서 오른쪽으로. 순환이 있어도 모델 수만큼만 밀고 멈춘다 */
    const lv = {}, ds = g.datasets;
    ds.forEach(d => { lv[d.name] = 0; });
    for (let i = 0, moved = true; moved && i < ds.length; i++) {
      moved = false;
      joins.forEach(j => { if (j.to in lv && j.from in lv && lv[j.to] <= lv[j.from]) { lv[j.to] = Math.min(lv[j.from] + 1, ds.length); moved = true; } });
    }
    /* 이어지는 모델 바로 앞 열로 당긴다 — 열을 건너뛴 선이 다른 상자 뒤로 숨지 않게 */
    [...ds].sort((a, b) => lv[b.name] - lv[a.name]).forEach(({ name }) => {
      const to = joins.filter(j => j.from === name && j.to in lv).map(j => lv[j.to]);
      if (to.length) lv[name] = Math.max(lv[name], Math.min(...to) - 1);
    });
    [...new Set(Object.values(lv))].sort((a, b) => a - b).forEach(k => {
      const prev = cols.length ? cols[cols.length - 1].nodes.map(n => n.id) : [];
      const at = n => { const xs = joins.filter(j => j.to === n).map(j => prev.indexOf('ds:' + j.from)).filter(i => i >= 0); return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 1e6; };
      col('모델', ds.filter(d => lv[d.name] === k).map(d => d.name).sort((a, b) => at(a) - at(b)).map(n => dsNode(n)));
    });
    cols.forEach(c => { c.title = ''; });
    joins.forEach(j => edges.push(['ds:' + j.from, 'ds:' + j.to]));
  }

  const W = 168, H = 54, GX = 65, GY = 14, top = cols.some(c => c.title) ? 104 : 72, pos = {};
  const tall = Math.max(1, ...cols.map(c => c.nodes.length)) * (H + GY) - GY;
  cols.forEach((c, i) => {
    c.x = 20 + i * (W + GX);
    c.y = top + Math.min((tall - (c.nodes.length * (H + GY) - GY)) / 2, 240);      // 긴 열 옆에서도 고른 것이 위쪽에 보이게
    c.nodes.forEach((n, k) => { pos[n.id] = [c.x, c.y + k * (H + GY)]; });
  });
  const line = ([a, b]) => { const [x1, y1] = pos[a], [x2, y2] = pos[b], sx = x1 + W, h = H / 2, dx = Math.max(32, (x2 - sx) / 2);
    return `<path class="lin-e" data-a="${esc(a)}" data-b="${esc(b)}" d="M${sx} ${y1 + h}C${sx + dx} ${y1 + h} ${x2 - dx} ${y2 + h} ${x2} ${y2 + h}"/>`; };
  const w = 40 + cols.length * (W + GX) - GX, hh = top + tall + 20, at = `${q}|${m ? m.ref : focus || ''}`;
  if (META.at !== at) { META.at = at; S.metaPos = null; }      // 다른 것을 고르면 처음 자리에서 본다. 배율은 그대로
  const box = el(`<section class="meta-graph" aria-label="지표 관계 그래프"><nav class="mg-h" aria-label="현재 위치"></nav>
    <div class="erd-wrap mg-c"><div><div>
      <svg width="${w}" height="${hh}" aria-hidden="true">${edges.filter(([a, b]) => pos[a] && pos[b]).map(line).join('')}</svg></div></div></div></section>`);
  const wrap = $('.mg-c', box), stage = $('svg', wrap).parentElement;
  cols.forEach(c => {
    if (c.title) stage.appendChild(el(`<span class="mg-t" style="left:${c.x}px;top:${c.y - 28}px">${esc(c.title)}</span>`));
    c.nodes.forEach(n => {
      const [x, y] = pos[n.id];
      const b = el(`<button class="mg-n ${n.metric ? 'm' : ''} ${n.on ? 'on' : ''} ${n.more ? 'more' : ''}" style="left:${x}px;top:${y}px;width:${W}px;height:${H}px"
        data-n="${esc(n.id)}" title="${esc([n.label, n.sub, n.tip].filter(Boolean).join('\n'))}"><span><b class="trunc ${n.metric || n.more ? '' : 'mono'}">${esc(n.label)}</b>
        ${n.sub ? `<span class="trunc ${n.metric || /_|^[a-z, ]+$/.test(n.sub) ? 'mono' : ''}">${esc(n.sub)}</span>` : ''}</span>${n.draft ? '<small class="bdg wait">초안</small>' : ''}</button>`);
      b.onclick = n.more ? () => { META.more.graph = cap + META_CAP; render(); } : () => metaGo(() => { META.query = ''; META.more = {}; n.go(); });
      /* 올려 둔 것과 이어진 선·상자만 진하게 */
      b.onmouseenter = b.onfocus = () => {
        const near = new Set([n.id]);
        $$('.lin-e', box).forEach(e => { const on = e.dataset.a === n.id || e.dataset.b === n.id; e.classList.toggle('on', on); if (on) near.add(e.dataset.a).add(e.dataset.b); });
        $$('.mg-n', box).forEach(e => e.classList.toggle('dim', !near.has(e.dataset.n)));
      };
      b.onmouseleave = b.onblur = () => { $$('.lin-e.on', box).forEach(e => e.classList.remove('on')); $$('.mg-n.dim', box).forEach(e => e.classList.remove('dim')); };
      stage.appendChild(b);
    });
  });
  if (cols.length) wireCanvas({ host: box, wrap, w, h: hh, zoom: 'metaZoom', pos: 'metaPos' });
  else wrap.replaceChildren(el('<div class="meta-empty">조회 결과가 없습니다.</div>'));

  const path = [['전체 모델', () => { META.model = ''; META.sel = null; }]];
  if (q) path.push([`검색 결과 ${items.length.toLocaleString()}개`]);
  else {
    const base = m ? m.dataset : focus;
    if (base) path.push([base, () => { META.model = base; META.sel = null; }]);
    if (m) path.push([metaName(m).title]);
  }
  path.forEach(([t, fn], i) => {
    if (i) $('.mg-h', box).appendChild(el(ic14('chev')));
    const last = i === path.length - 1, s = el(last ? `<b>${esc(t)}</b>` : `<button>${esc(t)}</button>`);
    if (!last) s.onclick = () => metaGo(() => { META.query = ''; META.more = {}; fn(); });
    $('.mg-h', box).appendChild(s);
  });
  return box;
}

/* 그래프 오른쪽 요약 — 고른 지표나 모델. 편집과 SQL 은 상세에서 한다 */
function metaAside(l, m, x) {
  const n = m ? metaName(m) : { title: x.name, id: x.d ? x.d.phys : '', body: x.description };
  const box = el(`<aside class="meta-aside" aria-label="선택 항목"></aside>`);
  box.appendChild(metaHead(n.title, n.id));
  if (n.body) box.appendChild(el(`<p class="meta-text">${esc(n.body)}</p>`));
  box.appendChild(metaFacts(m ? metaFactsOf(m, metaSyns(l, m)) : [['유형', x.d ? grpOf(x.d) : '지표 전용 테이블']]));
  const st = META.prev = META.prev || { by: '' };
  if (m) box.appendChild(metaValue(null, st, by => metaAsk(m, by, true), null, () => n));
  if (m?.status === 'approved') box.appendChild(analyzeMetricButton(m));
  box.appendChild(qBtn('상세 보기', 'secondary', () => {
    if (m) metaTab('list');
    else { metaGo(() => { semSelect('ds', x.key); }); metaReveal(); }
  }));
  return box;
}

const metaHead = (title, id) => el(`<div class="meta-h"><span><h1>${esc(title)}</h1>${id ? `<span class="mono">${esc(id)}</span>` : ''}</span></div>`);
const metaFacts = rows => el(`<dl class="meta-facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`);
const metaSec = (title, html) => el(`<section class="meta-sec"><h2>${title}</h2>${html}</section>`);
const metaChips = xs => `<div class="row g6" style="flex-wrap:wrap">${xs.map(([attr, v, label]) =>
  `<button class="meta-chip" data-${attr}="${esc(v)}">${esc(label)}</button>`).join('')}</div>`;
const metaState = s => `<span class="meta-st ${s === 'approved' ? 'ok' : ''}"><i></i>${s === 'approved' ? '승인' : s === 'deprecated' ? '폐기' : '초안'}</span>`;
/* 다른 이름은 정의 파일에만 있다 */
const metaSyns = (l, m) => ((l && l.configured && l.metrics[m.ref]) || {}).synonyms || m.synonyms || [];
const metaFactsOf = (m, syns) => [['상태', metaState(m.status)], ...(m.change ? [['변경', META_CHANGE[m.change]]] : []),
  ...(m.dataset ? [['기준 테이블', esc(m.dataset)]] : []), ...(META_TYPE[m.datatype] ? [['데이터 유형', META_TYPE[m.datatype]]] : []),
  ...(syns.length ? [['동의어', esc(syns.join(', '))]] : [])];
const metaAsk = (m, by, run) => api('/semantic/graph/preview', { method: 'POST', body: JSON.stringify({ metric: m.ref, by, local: !!m.change, run }) });

/* ── 모델 설명 ── */
function metaModel(l, x) {
  const { d, ds } = x, v = META.edit;
  const can = R().canModel && (!ds || (l && l.configured));
  const head = metaHead(x.name, d ? d.phys : '');
  if (v) {
    head.appendChild(qBtn('취소', 'secondary', () => metaGo(() => {})));
    const ok = qBtn('저장', 'primary', () => metaDescSave(x, v, ok));
    head.appendChild(ok);
  } else {
    if (d) head.appendChild(qBtn('데이터맵에서 보기', 'secondary', () => { S.mView = 'def'; S.mTab = 'SQL'; go('modeling', d.id); }, { icon: 'flow' }));
    if (can) head.appendChild(qBtn('설명 편집', 'secondary', () => { META.edit = { description: x.description, dirty: false }; render(); }, { icon: 'pen' }));
  }
  const cols = ds ? ds.fields.map(f => [f.name, f.datatype, f.description]) : d.cols.map(c => [c[0], c[2], c[1] === c[0] ? '' : c[1]]);
  const b = el('<div class="meta-body"></div>'), add = (...xs) => b.append(...xs);
  if (v) add(el(`<div class="meta-form"><label class="wide"><span>설명</span><textarea class="inp" id="metaDesc" rows="4"></textarea></label>
    <p class="wide t12 mut">${ds ? '저장 후 승인을 거쳐 반영됩니다.' : '저장 즉시 반영됩니다.'}</p></div>`));
  else {
    add(el(`<p class="meta-text">${esc(x.description || '설명이 없습니다.')}</p>`),
      metaFacts([['유형', d ? grpOf(d) : '지표 전용 테이블'], ...(x.draft ? [['상태', '승인 대기'], ['적용 중인 설명', esc(ds.description || '없음')]] : [])]));
  }
  if (ds) add(...semDatasetLinks(ds));
  add(metaSec('지표', !ds ? '<div class="mut">정의 파일 미등록 모델 — 지표를 등록할 수 없습니다.</div>'
    : ds.metrics.length ? metaChips([...ds.metrics.slice(0, 20).map(m => ['ref', m.ref, metaName(m).title]), ...(ds.metrics.length > 20 ? [['all', ds.name, `외 ${(ds.metrics.length - 20).toLocaleString()}개`]] : [])]) : '<div class="mut">없음</div>'));
  if (ds && metaIsSql(ds)) add(metaSec('생성 SQL', `<pre class="meta-code">${esc(ds.source)}</pre>`));
  const cs = metaSec(ds ? '차원' : '컬럼', '');
  add(cs);
  const t = qTable([{ label: '컬럼명', w: 200 }, { label: '유형', w: 110 }, { label: '설명' }], null, true);
  cols.forEach(([name, type, desc]) => qBody(t).appendChild(el(`<tr><td class="mono">${ds ? `<button class="meta-link" data-dim="${esc(name)}">${esc(name)}</button>` : esc(name)}</td>
    <td class="mut">${esc(type || '—')}</td><td>${esc(desc || '—')}</td></tr>`)));
  cs.appendChild(t);
  $$('[data-dim]', t).forEach(c => c.onclick = () => metaGo(() => semSelect('dimension', ds.name + '.' + c.dataset.dim)));
  $$('[data-ref]', b).forEach(c => c.onclick = () => metaPick(c.dataset.ref));
  $$('[data-all]', b).forEach(c => c.onclick = () => metaGo(() => { metaClear(); META.view = 'metric'; META.tab = 'list'; META.model = c.dataset.all; META.sel = null; }));
  if (v) {
    const ta = $('#metaDesc', b);
    ta.value = v.description;
    ta.oninput = () => { v.description = ta.value; v.dirty = true; };
  }
  return [head, b];
}

async function metaDescSave(x, v, btn) {
  const description = v.description.trim();
  if (!description) { toast('설명을 입력해 주세요.', 'err'); return; }
  btn.disabled = true; $('span', btn).textContent = '저장 중…';
  try {
    if (x.ds) META.local = await api('/semantic/local/datasets/' + enc(x.ds.name), { method: 'PUT', body: JSON.stringify({ description }) });
    else { await api('/models/' + enc(x.d.id), { method: 'PATCH', body: JSON.stringify({ description }) }); x.d.desc = description; }
    toast(x.ds ? '저장했습니다. (승인 대기)' : '저장했습니다.');
    META.edit = null; render();
  } catch (e) { metaFail(e, btn, '저장'); }
}

function metaFail(e, btn, label) {
  const probs = (e && e.detail && e.detail.problems) || [];
  toast(probs.length ? `${e.message} ${probs.join(' / ')}` : ((e && e.message) || String(e)), 'err');
  btn.disabled = false; $('span', btn).textContent = label;
}

/* ── 계산 상세 — 실행 SQL 과 지표 정의를 같은 조각끼리 나란히 보여 준다 ──
   조각마다 번호와 색이 있고, 한쪽을 고르면 다른 쪽의 짝이 함께 켜진다. 번호는 그 지표에 있는 조각만 차례로 센다.
   조인은 테이블마다 따로 짝을 짓는다. [이름, 단추에 마우스를 올리면 나오는 말] */
const META_PARTS = {
  src: ['조회 테이블', 'SQL 의 FROM = 정의의 source'],
  join: ['조인 테이블', 'SQL 의 JOIN … ON = 정의의 joins 한 항목'],
  cond: ['필터 조건', '계산식 안의 FILTER (WHERE …)'],
  dim: ['분할 기준', 'SQL 의 SELECT · GROUP BY = 정의의 fields'],
  calc: ['계산식', 'SQL 의 집계식 = 정의의 measures.expr'],
};
const META_ORDER = Object.keys(META_PARTS);

/* t2s 가 만든 SQL → [{ k, id, t }]. t2s 는 늘 같은 모양으로 쓴다: 맨 앞 칸에서 시작하는 줄이 새 절이고,
   SELECT 안에서는 나누는 기준이 먼저, 계산식이 나중이다. id 는 짝을 짓는 이름 — 조인은 «join:별칭», 나머지는 k 와 같다. */
function metaSplit(sql, by) {
  const last = by && ` AS ${by.split('.')[1]},`, out = [];
  let k = '';
  sql.split('\n').forEach(t => {
    const prev = out[out.length - 1], join = /^(\w+ )*JOIN\b/.test(t);
    if (/^SELECT\b/.test(t)) k = '';
    else if (/^FROM\b/.test(t)) k = 'src';
    else if (join) k = 'join';
    else if (/^WHERE\b/.test(t)) k = 'cond';
    else if (/^GROUP BY\b/.test(t)) k = 'dim';
    else if (/^(HAVING|ORDER BY|LIMIT)\b/.test(t)) k = '';
    else if (prev && !prev.k && /^\s/.test(t)) k = by ? 'dim' : 'calc';
    if (k && prev && prev.k === k && !join) prev.t += '\n' + t;
    else out.push({ k, id: join ? 'join:' + ((t.match(/ AS (\w+)/) || [])[1] || '') : k, t });
    if (k === 'dim' && last && t.endsWith(last)) k = 'calc';
  });
  return out;
}

/* 계산식 안의 FILTER (WHERE …) 만 «조건» 으로 떼어 낸다 → [[조건인가, 글]] */
function metaCond(t) {
  const out = [], re = /FILTER\s*\(\s*WHERE/gi;
  let at = 0, m;
  while ((m = re.exec(t))) {
    let i = t.indexOf('(', m.index), n = 0, quote = false;
    for (; i < t.length; i++) {
      if (t[i] === "'") quote = !quote;
      else if (!quote && t[i] === '(') n++;
      else if (!quote && t[i] === ')' && !--n) break;
    }
    out.push([false, t.slice(at, m.index)], [true, t.slice(m.index, i + 1)]);
    at = re.lastIndex = i + 1;
  }
  return [...out, [false, t.slice(at)]].filter(x => x[1]);
}

/* 같은 지표를 Databricks 메트릭 뷰 문법(YAML 1.1)으로 옮겨 쓴다 → [{ k, t }].
   읽는 테이블·연결·기준은 t2s SQL 에서, 계산식은 정의에서 가져온다. 보여 주기만 하고 창고에 만들지는 않는다. */
function metaYaml(m, parts, by) {
  const phys = n => (byId(n) || {}).phys || n, text = k => parts.filter(p => p.k === k).map(p => p.t);
  const str = (s, pad) => s.includes('\n') ? '|-\n' + s.trim().split('\n').map(x => pad + x).join('\n')
    : /^[\s'"&*!|>%@`{[#-]|: | #|:$/.test(s) ? JSON.stringify(s) : s;
  const base = m.dataset, path = {}, kids = {};
  text('join').forEach(t => {
    const [, src, name, on] = t.replace(/\s+/g, ' ').match(/JOIN (\S+) AS (\w+) ON (.*)/) || [];
    if (!name) return;
    const parent = (on.match(/\b\w+(?=\.)/g) || []).find(a => a !== name) || base;
    path[name] = parent === base ? name : `${path[parent]}.${name}`;
    (kids[parent] = kids[parent] || []).push({ name, src, on: on.split(base + '.').join('source.') });
  });
  /* 조인은 테이블마다 한 조각이다 — SQL 의 JOIN 한 줄과 짝을 짓는다. 안쪽 조인은 그 아래에 들여 쓴다 */
  const joins = (of, pad) => !kids[of] ? [] : [{ k: 'join', id: 'join', head: true, t: `${pad}joins:` }, ...kids[of].flatMap(j => [
    { k: 'join', id: 'join:' + j.name, t: `${pad}  - name: ${j.name}\n${pad}    source: ${phys(j.src)}\n${pad}    on: ${j.on}` },
    ...joins(j.name, pad + '    ')])];

  const from = text('src')[0] || '', sub = from.match(/^FROM \(\n([\s\S]*)\n\) AS/);
  const out = [{ k: '', t: 'version: 1.1' }, { k: 'src', t: 'source: ' + (sub ? str(sub[1].replace(/^ {2}/gm, ''), '  ') : phys((from.match(/^FROM (\S+)/) || [])[1])) }];
  out.push(...joins(base, ''));
  if (by) {
    const name = by.split('.')[1], sel = (text('dim')[0] || '').trim().replace(new RegExp(` AS ${name},$`), '');
    out.push({ k: 'dim', t: `fields:\n  - name: ${name}\n    expr: ` + str(sel.replace(/\b(\w+)\.(?=\w)/g, (s, a) => a === base ? '' : path[a] ? path[a] + '.' : s), '      ') });
  }
  out.push({ k: 'calc', t: `measures:\n  - name: ${m.name}\n    expr: ${str(m.expression || '', '      ')}` });
  return out;
}

function metaPair(m, by, sql, st) {
  const left = metaSplit(sql, by), right = metaYaml(m, left, by);
  /* 번호는 이 지표에 있는 조각만 차례로 센다(1 · 2 · 3). 없는 조각까지 세면 1 · 3 · 5 처럼 건너뛰어 무슨 번호인지 알 수 없다. */
  const have = new Set([...left, ...right].flatMap(p => !p.k ? [] : p.k === 'calc' && metaCond(p.t).some(([c]) => c) ? ['calc', 'cond'] : [p.k]));
  const seq = META_ORDER.filter(k => have.has(k));
  const num = k => `<i class="mx-n g-${k}" aria-hidden="true">${seq.indexOf(k) + 1}</i>`;
  const html = parts => parts.map(({ k, id, t, head }) => !k ? `<span class="mx-b">${esc(t)}</span>`
    : `<span class="mx-b g-${k}" data-p="${k}" data-id="${esc(id || k)}"${head ? ' data-head="1"' : ''}>${head ? '' : num(k)}${k === 'calc'
      ? metaCond(t).map(([c, s]) => c ? `<span class="mx-c g-cond" data-p="cond" data-id="cond">${esc(s)}</span>` : esc(s)).join('') : esc(t)}</span>`).join('');
  const box = el(`<div class="mx"><div class="mx-keys" role="group" aria-label="구성 요소"><span class="mx-now" aria-live="polite"></span></div>
    <div class="mx-two">${[['실행 SQL', left], ['지표 정의', right]].map(([t, parts]) => `<section><div class="mx-h">${t}
      <button class="iconbtn sp" title="복사" aria-label="${t} 복사">${ic14('copy')}</button></div><pre class="cn-scroll" data-k="mx:${t}">${html(parts)}</pre></section>`).join('')}</div></div>`);
  const panes = $$('pre', box), count = (p, sel) => $$('[data-p]', p).filter(x => hit(x, sel) && !x.dataset.head).length;      // «joins:» 머리줄은 세지 않는다
  /* sel 은 묶음(조인 전부)이거나 조각 하나(«join:orders») */
  const hit = (x, sel) => !!sel && (x.dataset.id === sel || x.dataset.p === sel);
  const pick = sel => {
    st.pick = sel;
    const grp = sel ? sel.split(':')[0] : null;
    $$('[data-p]', box).forEach(x => x.classList.toggle('on', hit(x, sel)));
    box.classList.toggle('picked', !!sel);
    $$('[data-key]', box).forEach(x => x.setAttribute('aria-pressed', String(x.dataset.key === grp)));
    $('.mx-now', box).innerHTML = !sel ? '' : `${num(grp)}<b>${META_PARTS[grp][0]}${sel === grp ? '' : ' ' + esc(sel.split(':')[1])}</b>
      <span>실행 SQL ${count(panes[0], sel)}곳 · 지표 정의 ${count(panes[1], sel)}곳</span>`;
    /* 짝이 화면 밖이면 그 칸만 내려서 보여 준다 */
    panes.forEach(p => {
      const on = $('.on', p);
      if (!on) return;
      const a = p.getBoundingClientRect(), b = on.getBoundingClientRect();
      if (b.top < a.top || b.bottom > a.bottom) p.scrollTop += b.top - a.top - 28;
    });
  };
  META_ORDER.forEach(k => {
    const n = new Set($$(`[data-p="${k}"]`, panes[0]).map(x => x.dataset.id)).size;
    if (!$(`[data-p="${k}"]`, box)) return;
    const b = el(`<button class="mx-key g-${k}" data-key="${k}" title="${esc(META_PARTS[k][1])}">${num(k)}${META_PARTS[k][0]}${n > 1 ? `<em>${n}</em>` : ''}</button>`);
    b.onclick = () => pick(st.pick === k ? null : k);
    $('.mx-keys', box).insertBefore(b, $('.mx-now', box));
  });
  $$('[data-p]', box).forEach(x => {
    x.onclick = ev => { ev.stopPropagation(); pick(st.pick === x.dataset.id ? null : x.dataset.id); };
    /* 올려 두면 짝이 옅게 켜진다 */
    x.onmouseover = ev => { ev.stopPropagation(); $$('[data-p]', box).forEach(y => y.classList.toggle('peek', y.dataset.id === x.dataset.id)); };
    x.onmouseleave = () => $$('.peek', box).forEach(y => y.classList.remove('peek'));
  });
  [left, right].forEach((parts, i) => $$('.mx-h button', box)[i].onclick = () => navigator.clipboard.writeText(parts.map(p => p.t).join('\n'))
    .then(() => toast('복사했습니다.')).catch(() => toast('복사하지 못했습니다.', 'err')));
  pick(st.pick && $$('[data-p]', box).some(x => hit(x, st.pick)) ? st.pick : null);
  return box;
}

/* 나누는 기준 후보 — 이 지표에서 이어지는 모델의, 숫자가 아닌 컬럼. 시간은 월·연으로 묶는다.
   이어지지 않는 모델을 고르면 t2s 가 거절하므로 아예 보여 주지 않는다. */
function metaByOptions(g, by, base) {
  const near = [base];
  for (const a of near) (g.joins || []).forEach(j => { if (j.from === a && !near.includes(j.to)) near.push(j.to); });   // forEach 는 도는 중에 늘어난 것을 안 본다
  const opts = ['<option value="">전체</option>'];
  near.map(n => g.datasets.find(d => d.name === n)).filter(d => d && !metaIsSql(d)).forEach(d => {
    const fs = d.fields.filter(f => !/int|decimal|float|double|number/i.test(f.datatype || ''));
    if (!fs.length) return;
    opts.push(`<optgroup label="${esc(d.name)}">`);
    fs.forEach(f => {
      const vals = /date|time/i.test(f.datatype || '')
        ? [['month', '월'], ['year', '연']].map(([u, k]) => [`${d.name}.${f.name}__${u}`, `${f.name} (${k})`])
        : [[`${d.name}.${f.name}`, f.name]];
      vals.forEach(([v, label]) => opts.push(`<option value="${esc(v)}" ${by === v ? 'selected' : ''}>${esc(label)}</option>`));
    });
    opts.push('</optgroup>');
  });
  return opts.join('');
}

/* 값 — 게시된 지표와 고치는 중인 지표가 함께 쓴다. base 는 지표가 놓인 데이터셋 이름을 주는 함수(없으면 분할 기준을 뺀다).
   st { by, res, err, busy } 는 다시 그려도 남는다: 계산하는 사이 화면이 새로 그려지면 새 상자에 결과를 넣는다.
   onBy 를 주면 기준을 바꿀 때마다 부른다. name 은 지금 이름(metaName)을 주는 함수. */
function metaValue(base, st, req, onBy, name) {
  const c = el(`<section class="meta-val" aria-label="값"><div class="meta-val-h"><div aria-live="polite"></div>${base ? `<label>분할 기준
    <select class="inp">${metaByOptions(META.graph, st.by, base())}</select></label>` : ''}</div></section>`);
  const b = qBtn('값 조회', 'primary', async () => {
    Object.assign(st, { busy: true, res: null, err: '' }); st.draw();
    try { st.res = await req(st.by || null); } catch (e) { st.err = (e && e.message) || String(e); }
    st.busy = false; st.draw();
  }, { icon: 'play' });
  $('.meta-val-h', c).appendChild(b);
  if (base) $('select', c).onchange = e => { Object.assign(st, { by: e.target.value, res: null, err: '' }); st.draw(); if (onBy) onBy(); };
  st.draw = () => {
    const o = st.res, one = o && !o.by, v = one && (o.rows[0] || [])[o.columns.length - 1];
    $('.meta-val-h>div', c).innerHTML = st.busy ? '<span class="mut">조회 중…</span>' : st.err ? `<span class="meta-err">${esc(st.err)}</span>`
      : one ? `<strong title="${esc(v == null ? '' : String(v))}">${esc(metaNum(v, name().pct))}</strong>` : o ? '' : '<span class="mut">조회 전</span>';
    $$('.wc-table,.meta-cut', c).forEach(x => x.remove());
    if (o && !one) c.append(...metaRows(o, $('select', c).selectedOptions[0].textContent, name()));
    b.disabled = !!st.busy;
  };
  st.draw();
  return c;
}

/* 분할 기준별 값 — 날짜는 시간 순, 나머지는 큰 값부터 */
function metaRows(o, label, { title, pct }) {
  const time = /__(month|year)$/.exec(o.by), MAX = 60;
  const key = (k) => k == null ? '—' : time ? String(k).slice(0, time[1] === 'year' ? 4 : 7) : String(k);  // 2025-03-01 00:00:00+00:00 → 2025-03
  const rows = [...o.rows].sort((a, b) => time ? String(a[0]).localeCompare(String(b[0])) : (b[1] == null ? -Infinity : +b[1]) - (a[1] == null ? -Infinity : +a[1]) || 0).slice(0, MAX);
  const top = Math.max(0, ...rows.map(x => +x[1] || 0));
  const t = el(`<div class="wc-table wc-table--compact"><div class="wc-table__scroll"><table><thead><tr><th>${esc(label)}</th><th class="wc-table__num">${esc(title)}</th><th aria-label="크기 비교"></th></tr></thead>
    <tbody>${rows.map(([k, v]) => `<tr><td>${esc(key(k))}</td><td class="wc-table__num" title="${esc(v == null ? '' : String(v))}">${esc(metaNum(v, pct))}</td>
      <td><i style="width:${top > 0 ? Math.max(0, 100 * (+v || 0) / top).toFixed(1) : 0}%"></i></td></tr>`).join('')}</tbody></table></div></div>`);
  return o.truncated || o.rows.length > MAX ? [t, el(`<p class="meta-cut">${o.truncated ? '조회 한도를 넘어 일부만 표시됩니다.' : `${o.rows.length.toLocaleString()}행 중 ${MAX}행 표시`}</p>`)] : [t];
}

/* ── 지표 상세 ── */
function metaDetail(l, m) {
  const local = !!(l && l.configured), isLocal = !!m.change, n = metaName(m), cols = m.columns || [];
  const file = local ? l.metrics[m.ref] : null;        // 정의 파일의 같은 지표
  const head = metaHead(n.title, n.id);
  if (!isLocal && m.status === 'approved') head.appendChild(analyzeMetricButton(m));
  if (local && m.change !== 'removed') head.appendChild(qBtn('편집', 'secondary', () => {
    META.edit = metaDraft({ ...m, ...(file || {}) }); render();
  }, { icon: 'pen' }));
  if (isLocal && m.change === 'new') head.appendChild(qBtn('삭제', 'secondary', () => confirmBox(
    { title: '지표 삭제', body: `${m.ref} 지표를 삭제합니다.`, ok: '삭제', danger: true },
    async () => {
      try { META.local = await api(`/semantic/local/metrics/${enc(m.dataset)}/${enc(m.name)}`, { method: 'DELETE' });
        toast('삭제했습니다.'); META.sel = null; render(); } catch (e) { fail(e); }
    }), { icon: 'trash' }));

  /* 참조 모델 — 기준 테이블과 다를 때만 보여 준다. 누르면 데이터맵에서 열린다 */
  const reads = [...new Set(cols.map(c => c.column.split('.').slice(0, -1).join('.')))]
    .map(phys => D.find(d => d.phys === phys)).filter(d => d && d.id !== m.dataset);
  const b = el(`<div class="meta-body">${n.body || !n.id ? `<p class="meta-text">${esc(n.body || '설명이 없습니다.')}</p>` : ''}</div>`);
  b.appendChild(metaFacts([...metaFactsOf(m, metaSyns(l, m)),
    ...(reads.length ? [['참조 모델', reads.map(d => `<button class="meta-link" data-model="${esc(d.id)}">${esc(d.name)}</button>`).join(', ')]] : [])]));
  $$('[data-model]', b).forEach(c => c.onclick = () => metaGo(() => { S.mView = 'def'; S.mTab = 'SQL'; go('modeling', c.dataset.model); }));
  if (m.change === 'removed') return [head, b];

  const st = META.prev = META.prev || { by: '' };
  const pair = metaSec('계산 상세', '<div class="meta-pair"></div>'), box = $('.meta-pair', pair);
  const explain = async () => {
    const by = st.by, key = [m.ref, by, isLocal].join('|');
    if (!META.sqls[key]) { if (box.firstChild) box.classList.add('busy'); else box.innerHTML = '<p class="mx-say">SQL 생성 중…</p>'; }
    try {
      const sql = META.sqls[key] = META.sqls[key] || (await metaAsk(m, by || null, false)).sql;
      if (st.by === by) box.replaceChildren(metaPair(m, by, sql, st));
    } catch (e) { if (st.by === by) box.innerHTML = `<p class="mx-say meta-err">${esc((e && e.message) || String(e))}</p>`; }
    if (st.by === by) box.classList.remove('busy');
  };
  b.append(metaValue(() => m.dataset, st, by => metaAsk(m, by, true), explain, () => n), pair);
  explain();

  return [head, b];
}

/* ── 지표 쓰기 — 새 지표는 창으로, 있던 지표는 상세 자리에서 ── */
const metaDraft = metric => ({ dataset: META.local.datasets[0] || '', name: '', description: '', expression: '', datatype: 'Decimal', ...metric,
  synonyms: ((metric && metric.synonyms) || []).join(', '), dirty: false, prev: { by: '' } });
const META_FX = [['합계', 'SUM()'], ['평균', 'AVG()'], ['건수', 'COUNT(*)'], ['고유 건수', 'COUNT(DISTINCT )'], ['필터 조건', " FILTER (WHERE )"]];

function metaForm(v, isNew) {
  const f = el(`<div class="meta-form">
    ${isNew ? `<label class="wide"><span>기준 테이블</span><select class="inp" data-f="dataset">${META.local.datasets.map(d =>
      `<option ${d === v.dataset ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
    <label><span>지표명 (영문 소문자·숫자·밑줄)</span><input class="inp mono" data-f="name" placeholder="예: repeat_customer_count"></label>` : ''}
    <label ${isNew ? '' : 'class="wide"'}><span>데이터 유형</span><select class="inp" data-f="datatype">${Object.entries(META_TYPE).map(([t, ko]) =>
      `<option value="${t}" ${t === v.datatype ? 'selected' : ''}>${ko}</option>`).join('')}</select></label>
    <label class="wide"><span>설명</span><textarea class="inp" data-f="description" rows="2" placeholder="예: 구매 고객 수. 상품을 산 고객을 한 번씩 센다"></textarea></label>
    <label class="wide"><span>동의어 (쉼표로 구분)</span><input class="inp" data-f="synonyms" placeholder="예: 매출, 판매액"></label>
    <div class="wide meta-fx"><label><span>계산식</span><textarea class="inp mono" data-f="expression" rows="3"
      placeholder="COUNT(DISTINCT customer_unique_id)"></textarea></label>
      <div class="row g6" data-fx="f"></div><div class="row g6" data-fx="c"></div></div>
    <p class="wide t12 mut">저장 후 승인을 거쳐 반영됩니다.</p></div>`);
  const ex = $('[data-f="expression"]', f);
  /* 누르면 커서 자리에 넣는다. 괄호가 비어 있으면 커서를 그 안에 둔다. */
  const chip = (host, label, text) => {
    const b = el(`<button type="button" class="meta-chip ${label === text ? 'mono' : ''}">${esc(label)}</button>`);
    b.onclick = () => {
      const at = ex.selectionStart + (/[( ]\)$/.test(text) ? text.length - 1 : text.length);
      ex.setRangeText(text, ex.selectionStart, ex.selectionEnd, 'end');
      ex.focus(); ex.setSelectionRange(at, at); ex.oninput();
    };
    host.appendChild(b);
  };
  const cols = () => {
    const host = $('[data-fx="c"]', f), ds = META.graph.datasets.find(d => d.name === v.dataset);
    host.replaceChildren(el('<span class="t12 mut">컬럼</span>'));
    if (isNew && META.view === 'derived') semFormula(f, ds, ex);
    ((ds && ds.fields) || []).forEach(c => chip(host, c.name, c.name));
  };
  $('[data-fx="f"]', f).appendChild(el('<span class="t12 mut">함수</span>'));
  META_FX.forEach(([label, text]) => chip($('[data-fx="f"]', f), label, text));
  const card = () => metaValue(() => v.dataset, v.prev, by => {
    // 이름이 비면 주소가 «…/metrics/ds//preview» 가 되어 앱이 모르는 경로(분석 엔진으로 넘어감)가 된다.
    if (!v.name.trim()) throw new Error('지표명을 입력해 주세요.');
    return api(metaUrl(v) + '/preview', { method: 'POST', body: JSON.stringify({ ...metaBody(v), by }) });
  }, null, () => metaName(v));
  const host = el('<div class="wide"></div>');
  f.append(el('<span class="wide meta-label">값 미리보기</span>'), host);
  $$('[data-f]', f).forEach(x => {
    if (x.tagName !== 'SELECT') x.value = v[x.dataset.f] || '';
    x.oninput = () => {
      v[x.dataset.f] = x.value; v.dirty = true;
      if (x.dataset.f === 'dataset') { v.prev = { by: '' }; cols(); host.replaceChildren(card()); }
    };
  });
  cols(); host.appendChild(card());
  return f;
}
const metaUrl = v => `/semantic/local/metrics/${enc(v.dataset)}/${enc(v.name.trim())}`;
const metaBody = v => ({ description: v.description, expression: v.expression, datatype: v.datatype,
  synonyms: v.synonyms.split(',').map(s => s.trim()).filter(Boolean) });

/* 저장 — 끝나면 「초안」에서 방금 쓴 지표를 보여 준다 */
async function metaSave(v, btn, done) {
  if (!v.name.trim()) { toast('지표명을 입력해 주세요.', 'err'); return; }
  btn.disabled = true; $('span', btn).textContent = '검증 중…';
  try {
    META.local = await api(metaUrl(v), { method: 'PUT', body: JSON.stringify(metaBody(v)) });
    toast('저장했습니다. (승인 대기)');
    const key = 'local:' + v.dataset + '.' + v.name.trim();
    const changed = (META.local.changes || []).some(c => 'local:' + c.ref === key);   // 고친 것이 없으면 변경 목록에 없다
    metaClear(); META.edit = META.prev = null; META.sqls = {};
    semSelect(changed ? 'chg' : semMetricView(key.slice(6)), changed ? key : key.slice(6));
    if (done) done();
    render();
  } catch (e) { metaFail(e, btn, '저장'); }
}

function metaEdit(m) {
  const v = META.edit, n = metaName(m), head = metaHead(n.title, n.id);
  head.appendChild(qBtn('취소', 'secondary', () => metaGo(() => {})));
  const ok = qBtn('저장', 'primary', () => metaSave(v, ok));
  head.appendChild(ok);
  const b = el('<div class="meta-body"></div>');
  b.appendChild(metaForm(v, false));
  return [head, b];
}

function metaNewModal() {
  const v = metaDraft(null);
  if (META.view === 'derived') {
    const base = META.graph.datasets.find(d => d.metrics.some(m => m.status === 'approved'));
    if (base) v.dataset = base.name;
  }
  const { m, close } = modal(`<div class="modal-h"><span class="modal-t">${META.view === 'derived' ? '새 파생 지표' : '새 지표'}</span>
    <button class="iconbtn sp" data-close aria-label="닫기">${ic('x')}</button></div><div class="modal-b"></div>
    <div class="modal-f"><button class="btn sp" data-close>취소</button></div>`);
  $('.modal-b', m).appendChild(metaForm(v, true));
  const ok = qBtn('저장', 'primary', () => metaSave(v, ok, close));
  $('.modal-f', m).appendChild(ok);
}

HELP.metadata = { t: '데이터 시맨틱', items: [
  '시맨틱 모델에서 데이터셋의 설명, 차원과 원본 컬럼, 관계의 연결 키를 확인합니다.',
  '지표 관리에서 계산식을 작성합니다. 집계 결과를 사칙연산한 식은 파생 지표로 분류합니다.',
  '시맨틱 그래프에서 데이터셋과 지표의 연결을 따라갑니다.',
  '승인된 지표에서 「이 지표로 분석」을 누르면 데이터 분석에서 차원과 필터를 추가할 수 있습니다.',
  '초안에서 전체 승인하면 변경 이력에 승인 전후의 정의가 남습니다.',
  '시맨틱 정의에 없는 모델은 설명을 저장하면 즉시 반영됩니다.'] };
