/* ── b58 — 메타 관리: 시맨틱 정의 탐색과 지표 초안 ──
   정본은 Git 의 시맨틱 정의(Ossie, semantic-definitions 저장소)다.
   - 그래프에 게시된 정의를 읽는다(/semantic/graph). 지표 값은 t2s 가 정의대로 계산한다 — LLM 을 쓰지 않는다.
   - 이 컴퓨터의 정의 파일에 지표 «초안» 을 쓴다(/semantic/local). 승인은 Git PR 병합이고,
     병합하면 CI 가 그래프에 게시한다. 화면에서 바로 승인하지 않는다. */
'use strict';

const META = {
  graph: null, local: null, loading: false,
  sel: null,          // 지표 ref. 로컬 변경은 'local:' + ref
  query: '', by: '', prev: null,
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
  if (S.page === 'metadata') render();
}

function metaReload(refresh) { META.graph = META.local = null; META.prev = null; metaLoad(refresh); render(); }

const metaStatus = s => s === 'approved' ? '<span class="bdg ok">승인</span>'
  : s === 'deprecated' ? '<span class="bdg">폐기</span>' : '<span class="bdg wait">초안</span>';
const META_CHANGE = { new: '새 지표', changed: '고침', removed: '빠짐' };

function pageMetadata() {
  if (!META.graph && !META.loading) metaLoad();
  const p = el('<div class="page meta-page"></div>');
  p.appendChild(el(`<div class="page-h"><div><h1 class="page-t">메타 관리</h1>
    <p class="page-d">Git 의 시맨틱 정의를 보고, 지표 초안을 씁니다. 승인은 Git PR 병합으로 합니다.</p></div></div>`));
  const g = META.graph, l = META.local;
  if (!g) { p.appendChild(el('<div class="meta-empty">시맨틱 정의를 불러오는 중…</div>')); return p; }
  if (g.error) { p.appendChild(el(`<div class="meta-empty">시맨틱 그래프를 읽지 못했습니다. ${esc(g.error)}</div>`)); return p; }
  if (!g.configured) {
    p.appendChild(el(`<div class="meta-empty">시맨틱 그래프 서버가 연결되지 않았습니다.
      .env 의 DATAMATES_GRAPH_URL · DATAMATES_GRAPH_TOKEN 을 채우면 Git 의 시맨틱 정의를 여기서 봅니다.</div>`));
    return p;
  }
  const local = !!(l && l.configured);
  const all = [...g.datasets.flatMap(d => d.metrics), ...(g.modelMetrics || [])];
  const changes = (local && l.changes) || [];
  const box = el('<div class="meta-kpis"></div>');
  [['데이터셋', g.datasets.length, g.model || ''],
   ['지표', all.length, '게시된 정의'],
   ['승인 지표', all.filter(m => m.status === 'approved').length, 'Git 에서 승인'],
   ['게시 전 변경', local ? changes.length : '—', local ? '이 컴퓨터의 정의 파일' : '정의 파일 없음'],
   ['정의 번호', g.revision ?? '—', local && l.revision !== g.revision ? `로컬 ${l.revision}` : '게시본'],
  ].forEach(([label, val, sub]) => box.appendChild(kpi(label, val, sub, label === '게시 전 변경' && val ? 'warn' : null)));
  p.appendChild(box);
  p.appendChild(metaGraphView(g, l, all, changes));
  return p;
}

function metaGraphView(g, l, all, changes) {
  const local = !!(l && l.configured);
  const groups = [...(changes.length ? [['게시 전 변경 (이 컴퓨터)', changes.map(c => ({ ...c, key: 'local:' + c.ref }))]] : []),
    ...g.datasets.map(d => [d.name, d.metrics.map(m => ({ ...m, key: m.ref }))]),
    ...((g.modelMetrics || []).length ? [['(모델 지표)', g.modelMetrics.map(m => ({ ...m, key: m.ref }))]] : [])];
  const items = groups.flatMap(([, ms]) => ms);
  if (!items.some(m => m.key === META.sel)) { META.sel = (items[0] || {}).key || null; META.prev = null; }

  const wrap = el('<div class="meta-tab-body"></div>');
  const head = el(`<div class="meta-tab-head"><div><span class="b6">${esc(g.model || '')} · 버전
    <span class="mono">${esc((g.versionId || '').slice(0, 12))}</span></span>
    <p class="page-d">${local
      ? `고친 지표는 이 컴퓨터의 정의 파일(<span class="mono">${esc(l.file)}</span>)에 <b>초안</b>으로 저장됩니다.
         semantic-definitions 에서 커밋하고 PR 을 올리세요. 병합하면 검사를 거쳐 그래프에 게시됩니다.`
      : '지표를 고치려면 .env 에 DATAMATES_SEMANTIC_DIR(semantic-definitions 저장소 위치)와 DATAMATES_SEMANTIC_DEFINITION(정의 파일 경로)을 넣습니다.'}</p></div>
    ${local ? `<button class="btn pri sm" id="gNew">${ic14('plus')}새 지표 초안</button>` : ''}
    <button class="btn sm" id="gReload">${ic14('rot')}다시 읽기</button></div>`);
  $('#gReload', head).onclick = () => metaReload(true);
  if (local) $('#gNew', head).onclick = () => metaMetricModal(null);
  wrap.appendChild(head);

  const work = el(`<div class="meta-work"><section class="meta-left"><div class="meta-left-h">
    <span class="b6 t13">데이터셋 / 지표</span><span class="t11 fnt">${all.length}개</span></div>
    <div class="srch meta-search">${ic14('search')}<input class="inp sm" placeholder="지표 검색"></div>
    <div class="meta-list"></div></section><section class="meta-detail"></section></div>`);
  const q = META.query.toLowerCase();
  const list = $('.meta-list', work);
  groups.forEach(([name, ms]) => {
    const hits = ms.filter(m => !q || `${m.ref} ${m.description || ''}`.toLowerCase().includes(q));
    if (!hits.length) return;
    list.appendChild(el(`<div class="t11 fnt" style="padding:8px 8px 2px">${esc(name)}</div>`));
    hits.forEach(m => {
      const row = el(`<button class="meta-item ${META.sel === m.key ? 'on' : ''}">
        <span class="c2 f1"><span class="b6 trunc">${esc(m.change ? m.ref : m.name)}</span>
        <span class="t11 mut trunc">${esc(m.description || '')}</span></span>
        ${m.change ? `<span class="bdg warn">${META_CHANGE[m.change]}</span>` : metaStatus(m.status)}</button>`);
      row.onclick = () => { META.sel = m.key; META.prev = null; META.by = ''; render(); };
      list.appendChild(row);
    });
  });
  $('input', work).value = META.query;
  $('input', work).oninput = e => { META.query = e.target.value; render(); };
  const m = items.find(x => x.key === META.sel);
  $('.meta-detail', work).appendChild(m ? metaDetail(g, l, m) : el('<div class="meta-empty">지표가 없습니다.</div>'));
  wrap.appendChild(work);
  return wrap;
}

function metaByOptions(g) {
  /* 묶음 기준 후보 — 숫자가 아닌 필드. 시간 필드는 월·연 단위로 묶는다. */
  const opts = ['<option value="">묶지 않음 (전체 값 하나)</option>'];
  g.datasets.forEach(d => {
    const fs = d.fields.filter(f => !/int|decimal|float|double|number/i.test(f.datatype || ''));
    if (!fs.length) return;
    opts.push(`<optgroup label="${esc(d.name)}">`);
    fs.forEach(f => {
      const vals = /date|time/i.test(f.datatype || '')
        ? [['month', '월'], ['year', '연']].map(([u, k]) => [`${d.name}.${f.name}__${u}`, `${f.name} (${k})`])
        : [[`${d.name}.${f.name}`, f.name]];
      vals.forEach(([v, label]) => opts.push(`<option value="${esc(v)}" ${META.by === v ? 'selected' : ''}>${esc(label)}</option>`));
    });
    opts.push('</optgroup>');
  });
  return opts.join('');
}

function metaDetail(g, l, m) {
  const local = !!(l && l.configured);
  const isLocal = !!m.change;
  const file = local ? l.metrics[m.ref] : null;        // 정의 파일의 같은 지표(동의어는 여기에만 있다)
  const ds = g.datasets.find(d => d.name === m.dataset);
  const syns = (file && file.synonyms) || m.synonyms || [];
  const cols = (m.columns || []).map(c => `<div class="meta-tech"><span class="mono">${esc(c.column)}</span>${
    (c.upstream || []).map(u => `<span>${ic14('chev')}</span><span class="mono fnt">${esc(u)}</span>`).join('')}</div>`).join('');
  const canEdit = local && m.change !== 'removed';
  const box = el(`<div class="meta-editor" style="min-width:0"><div class="meta-detail-h">
    <div class="c2 f1"><span class="meta-detail-t">${esc(m.name)}</span>
    <span class="sub">${esc(m.ref)}${ds ? ` · ${esc(ds.source && ds.source.length < 60 ? ds.source : 'SQL 데이터셋')}` : ''}</span></div>
    ${isLocal ? `<span class="bdg warn">로컬 · ${META_CHANGE[m.change]}</span>` : ''}${metaStatus(m.status)}
    ${canEdit ? `<button class="btn sm" id="gEdit">${ic14('pen')}${isLocal ? '고치기' : '초안으로 고치기'}</button>` : ''}
    ${isLocal && m.change === 'new' ? `<button class="btn sm" id="gDel">${ic14('trash')}초안 지우기</button>` : ''}</div>
    <div class="col g14" style="padding:16px">
      ${isLocal ? `<div class="note warn">${ic14('alert')}<span>${m.change === 'removed'
        ? '이 컴퓨터의 정의 파일에서 빠진 지표입니다. 게시본에는 아직 있습니다.'
        : m.change === 'changed' ? '게시본과 다른 초안입니다. 되돌리려면 semantic-definitions 에서 git 으로 되돌립니다.'
        : '아직 게시되지 않은 새 지표 초안입니다.'} PR 을 병합해야 에이전트가 씁니다.</span></div>` : ''}
      <div><span class="meta-label">설명</span><div class="meta-definition">${esc(m.description || '—')}</div></div>
      ${syns.length ? `<div><span class="meta-label">동의어</span><div>${esc(syns.join(', '))}</div></div>` : ''}
      ${m.expression ? `<div><span class="meta-label">식 · ${esc(m.datatype || '')}</span><div class="mono meta-tech" style="white-space:pre-wrap">${esc(m.expression)}</div></div>` : ''}
      ${isLocal ? '' : `<div><span class="meta-label">읽는 컬럼과 그 원천 (Silver ← Bronze)</span>
        <div class="col g6">${cols || '<span class="fnt">물리 컬럼이 없습니다.</span>'}</div></div>`}
      ${m.change === 'removed' ? '' : `<div class="card"><div class="card-h"><span class="card-t f1">값 미리보기${isLocal ? ' (초안)' : ''}</span>
        <select class="inp sm" id="gBy" style="max-width:260px">${metaByOptions(g)}</select>
        <button class="btn pri sm" id="gRun">${ic14('play')}값 보기</button></div>
        <div class="card-b" id="gPrev"></div></div>`}
    </div></div>`);
  if ($('#gEdit', box)) $('#gEdit', box).onclick = () => metaMetricModal({ ...m, ...(file || {}) });
  if ($('#gDel', box)) $('#gDel', box).onclick = () => confirmBox(
    { title: '초안 지우기', body: `${m.ref} 초안을 정의 파일에서 지웁니다.`, ok: '지우기', danger: true },
    async () => {
      try { META.local = await api(`/semantic/local/metrics/${enc(m.dataset)}/${enc(m.name)}`, { method: 'DELETE' });
        toast('초안을 지웠습니다.'); META.sel = null; render(); } catch (e) { fail(e); }
    });
  if ($('#gRun', box)) {
    $('#gBy', box).onchange = e => { META.by = e.target.value; };
    $('#gRun', box).onclick = () => metaPreview(m.key, m.ref, META.by, isLocal);
    metaPreviewDraw($('#gPrev', box), m.key);
  }
  return box;
}

function metaMetricModal(metric) {
  const l = META.local;
  const v = Object.assign({ dataset: l.datasets[0] || '', name: '', description: '', expression: '',
    datatype: 'Decimal', synonyms: [] }, metric || {});
  const editing = !!metric;
  const { m, close } = modal(`<div class="modal-h"><span class="modal-t">${editing ? `지표 초안 — ${esc(v.dataset)}.${esc(v.name)}` : '새 지표 초안'}</span>
    <button class="iconbtn sp" data-close>${ic('x')}</button></div>
    <div class="modal-b"><div class="meta-modal-form">
      <label><span>데이터셋</span><select class="inp" id="fmDs" ${editing ? 'disabled' : ''}>${l.datasets.map(d =>
        `<option ${d === v.dataset ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></label>
      <label><span>지표 이름 (영문 소문자·숫자·밑줄)</span><input class="inp mono" id="fmName" value="${esc(v.name)}" ${editing ? 'disabled' : ''}></label>
      <label class="wide"><span>설명 — 무엇을 세는지, 무엇을 빼는지</span><textarea class="inp" id="fmDesc" rows="2">${esc(v.description)}</textarea></label>
      <label class="wide"><span>식 (데이터셋 필드로 쓴 집계 SQL)</span><textarea class="inp mono" id="fmExpr" rows="3" placeholder="SUM(price) FILTER (WHERE order_status = 'delivered')">${esc(v.expression || '')}</textarea></label>
      <label><span>자료형</span><select class="inp" id="fmType">${['Integer', 'Decimal'].map(t => `<option ${t === v.datatype ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label><span>동의어 (쉼표로 나눔)</span><input class="inp" id="fmSyn" value="${esc((v.synonyms || []).join(', '))}"></label>
      <div class="card wide"><div class="card-h"><span class="card-t f1">저장 전 값 미리보기</span>
        <select class="inp sm" id="fmBy" style="max-width:260px">${metaByOptions(META.graph)}</select>
        <button class="btn sm" id="fmTry">${ic14('play')}계산해 보기</button></div>
        <div class="card-b" id="fmPrev"><span class="t12 fnt">정의 파일은 그대로 두고, 이 내용을 끼운 사본으로 계산합니다.</span></div></div>
    </div><p class="t11 fnt" style="margin:10px 0 0">저장하면 초안이 됩니다. 정의 검사와 한 번 계산을 거쳐야 저장됩니다(수십 초 걸릴 수 있습니다).</p></div>
    <div class="modal-f"><button class="btn sp" data-close>취소</button><button class="btn pri" id="fmOk">초안 저장</button></div>`, { sm: false });
  const body = () => ({ description: $('#fmDesc', m).value, expression: $('#fmExpr', m).value, datatype: $('#fmType', m).value,
    synonyms: $('#fmSyn', m).value.split(',').map(s => s.trim()).filter(Boolean) });
  $('#fmTry', m).onclick = async () => {
    const btn = $('#fmTry', m), host = $('#fmPrev', m);
    const ds = $('#fmDs', m).value, name = $('#fmName', m).value.trim();
    // 이름이 비면 주소가 «…/metrics/ds//preview» 가 되어 앱이 모르는 경로(분석 엔진으로 넘어감)가 된다.
    if (!name) { host.innerHTML = '<span class="t12" style="color:var(--err)">지표 이름을 먼저 적어 주세요.</span>'; return; }
    btn.disabled = true; host.innerHTML = '<span class="t12 fnt">계산하는 중…</span>';
    try {
      const out = await api(`/semantic/local/metrics/${enc(ds)}/${enc(name)}/preview`,
        { method: 'POST', body: JSON.stringify({ ...body(), by: $('#fmBy', m).value || null }) });
      host.innerHTML = metaResultHtml(out);
    } catch (e) {
      host.innerHTML = `<span class="t12" style="color:var(--err)">${esc((e && e.message) || String(e))}</span>`;
    } finally { btn.disabled = false; }
  };
  $('#fmOk', m).onclick = async () => {
    const ok = $('#fmOk', m);
    const ds = $('#fmDs', m).value, name = $('#fmName', m).value.trim();
    ok.disabled = true; ok.textContent = '검사하는 중…';
    try {
      META.local = await api(`/semantic/local/metrics/${enc(ds)}/${enc(name)}`, { method: 'PUT', body: JSON.stringify(body()) });
      close(); toast('초안을 저장했습니다. semantic-definitions 에서 PR 을 올리세요.');
      META.sel = 'local:' + ds + '.' + name; META.prev = null; render();
    } catch (e) {
      const probs = (e && e.detail && e.detail.problems) || [];
      toast(probs.length ? `${e.message} ${probs.join(' / ')}` : ((e && e.message) || String(e)), 'err');
    } finally { ok.disabled = false; ok.textContent = '초안 저장'; }
  };
}

async function metaPreview(key, ref, by, local) {
  META.prev = { key, state: 'loading' }; render();
  try {
    const out = await api('/semantic/graph/preview', { method: 'POST', body: JSON.stringify({ metric: ref, by: by || null, local }) });
    META.prev = { key, state: 'ok', out };
  } catch (e) { META.prev = { key, state: 'error', error: (e && e.message) || String(e) }; }
  if (S.page === 'metadata') render();
}

function metaPreviewDraw(host, key) {
  const p = META.prev;
  if (!p || p.key !== key) { host.innerHTML = '<span class="t12 fnt">기준을 고르고 «값 보기» 를 누르면 t2s 가 정의대로 계산합니다(창고가 꺼져 있으면 깨우는 데 수 초가 더 듭니다).</span>'; return; }
  if (p.state === 'loading') { host.innerHTML = '<span class="t12 fnt">계산하는 중…</span>'; return; }
  if (p.state === 'error') { host.innerHTML = `<span class="t12" style="color:var(--err)">${esc(p.error)}</span>`; return; }
  host.innerHTML = metaResultHtml(p.out);
}

function metaResultHtml(o) {
  /* 지표 값 표 — 게시된 지표의 미리보기와 초안 창의 저장 전 미리보기가 함께 쓴다.
     t2s 는 순서를 정하지 않는다. 묶음 기준(첫 컬럼) 순으로 보여 준다. */
  const rows = (o.by ? [...o.rows].sort((a, b) => String(a[0]).localeCompare(String(b[0]))) : o.rows).slice(0, 60);
  return `<div class="t11 fnt" style="margin-bottom:6px">${o.rows.length}행${o.truncated ? ' (잘림)' : ''} · ${o.elapsed}초</div>
    <div style="max-height:320px;overflow:auto"><table style="border-collapse:collapse;font-size:var(--fs-cap);white-space:nowrap">
      <thead><tr>${o.columns.map(c => `<th style="position:sticky;top:0;background:var(--surface);border-bottom:1px solid var(--line);
        padding:6px 10px;text-align:left;font-weight:650">${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(r => `<tr>${r.map(v => `<td class="mono" style="border-bottom:1px solid var(--line-2);padding:5px 10px">${
        esc(v == null ? '—' : String(v))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${o.sql ? `<details style="margin-top:8px"><summary class="t12 fnt">t2s 가 만든 SQL</summary>
      <pre class="mono t11" style="white-space:pre-wrap;margin:6px 0 0">${esc(o.sql)}</pre></details>` : ''}`;
}
