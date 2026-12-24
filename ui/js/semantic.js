'use strict';

function semSelect(view, sel = null) {
  metaClear();
  META.tab = view === 'graph' ? 'graph' : 'list';
  META.view = view === 'graph' ? 'metric' : view;
  META.sel = sel;
}
const semMetricView = ref => META.graph?.datasets && metaAll(META.graph).some(m => m.ref === ref && m.derived) ? 'derived' : 'metric';
const semOpt = (v, name, current) => `<option value="${esc(v)}" ${current === v ? 'selected' : ''}>${esc(name)}</option>`;
const semDate = field => /^(date|datetime|timestamp)$/i.test(field.datatype);
const semGrains = { day: '일', week: '주', month: '월', quarter: '분기', year: '연' };

function semNav(g, local, all, todo) {
  const active = META.view === 'metric' && META.tab === 'graph' ? 'graph' : META.view;
  const nav = (id, icon, label, n) => ({ label, icon, on: active === id,
    [id === 'chg' ? 'todo' : 'n']: n ? n.toLocaleString() : null,
    go: () => metaGo(() => semSelect(id)) });
  const derived = all.filter(m => m.derived).length;
  return svcNav(local ? { label: active === 'derived' ? '새 파생 지표' : '새 지표', go: () => metaGo(metaNewModal) } : null, [
    ['시맨틱 모델', [nav('ds', 'cube', '데이터셋', g.datasets.length),
      nav('dimension', 'grid', '차원', g.datasets.reduce((n, d) => n + d.fields.length, 0)), nav('relation', 'link', '관계', g.joins.length)]],
    ['지표 관리', [nav('metric', 'chart', '지표', all.length - derived), nav('derived', 'spark', '파생 지표', derived)]],
    ['탐색', [nav('graph', 'flow', '시맨틱 그래프')]],
    ['변경 관리', [nav('chg', 'pen', '초안', todo), nav('history', 'clock', '변경 이력')]],
  ]);
}

function semLinks(title, view, entries) {
  const block = metaSec(title, metaChips(entries.map(([id, label]) => ['key', id, label])));
  $$('[data-key]', block).forEach(b => b.onclick = () => metaGo(() => semSelect(view, b.dataset.key)));
  return block;
}

function semDatasetLinks(ds) {
  const links = META.graph.joins.filter(j => [j.from, j.to].includes(ds.name));
  return [metaFacts([['기본 키', esc(ds.primaryKey.join(', ') || '미지정')], ['차원', ds.fields.length + '개']]),
    ...(links.length ? [semLinks('관계', 'relation', links.map(j => [j.name, j.from + ' → ' + j.to]))] : [])];
}

function semDimension(g, f) {
  const n = metaName(f), head = metaHead(n.title, f.ref), body = el('<div class="meta-body"></div>');
  head.appendChild(qBtn('이 차원으로 분석', 'secondary', () => startMetricAnalysis([], [f.ref], '차원'), { icon: 'play' }));
  body.append(el(`<p class="meta-text">${esc(n.body || f.description || '설명이 없습니다.')}</p>`),
    metaFacts([['데이터 유형', esc(f.datatype || '미지정')], ['동의어', esc(f.synonyms.join(', ') || '없음')],
      ['원본 컬럼', esc(f.columns.join(', ') || '없음')], ...(semDate(f) ? [['시간 단위', Object.values(semGrains).join(' · ')]] : [])]),
    metaSec('표현식', `<pre class="meta-code">${esc(f.expression || f.name)}</pre>`),
    semLinks('데이터셋', 'ds', [['ds:' + f.dataset, f.dataset]]));
  const used = metaAll(g).filter(m => m.columns.some(c => f.columns.includes(c.column)));
  if (used.length) {
    const block = metaSec('같은 컬럼을 읽는 지표', metaChips(used.map(m => ['ref', m.ref, metaName(m).title])));
    $$('[data-ref]', block).forEach(b => b.onclick = () => metaPick(b.dataset.ref));
    body.appendChild(block);
  }
  return [head, body];
}

function semRelation(g, j) {
  const unique = (name, cols) => {
    const ds = g.datasets.find(d => d.name === name);
    return ds && [ds.primaryKey, ...ds.uniqueKeys].some(k => Array.isArray(k) && k.length && k.every(c => cols.includes(c)));
  };
  const from = unique(j.from, j.fromColumns), to = unique(j.to, j.toColumns);
  const cardinality = from || to ? (from ? '1' : 'N') + ' → ' + (to ? '1' : 'N') : '확인 필요';
  const body = el('<div class="meta-body"></div>');
  const join = j.fromColumns.map((key, i) => `${j.from}.${key} = ${j.to}.${j.toColumns[i]}`).join('\nAND ');
  body.append(metaFacts([['상태', metaState(j.status)], ['관계 유형', cardinality]]),
    el('<p class="meta-text">기본 키와 고유 키를 기준으로 추정한 관계입니다. 양쪽 키 모두 고유성이 확인되지 않으면 중복 집계에 주의하세요.</p>'),
    metaSec('연결 조건', `<pre class="meta-code">${esc(join || '연결 키 없음')}</pre>`),
    semLinks('연결된 데이터셋', 'ds', [j.from, j.to].map(k => ['ds:' + k, k])));
  return [metaHead(j.name, j.from + ' → ' + j.to), body];
}

/* 정의 파일은 지표 이름 참조 대신 완성된 집계식을 저장한다. */
function semFormula(form, ds, ex) {
  $('.sem-formula', form)?.remove();
  const ms = (ds?.metrics || []).filter(m => m.status === 'approved');
  const options = ms.map(m => semOpt(m.ref, metaName(m).title)).join('');
  const group = el(`<div class="wide sem-formula"><span class="meta-label">승인 지표로 계산식 만들기</span>
    ${ms.length ? `<div class="row g6"><select aria-label="첫 지표" class="inp">${options}</select>
    <select aria-label="연산" class="inp"><option value="%">비율 (%)</option><option value="/">나누기</option><option value="-">차이</option><option value="+">합</option><option value="*">곱</option></select>
    <select aria-label="둘째 지표" class="inp">${options}</select></div>
    <p class="t12 mut">현재 계산식을 복사합니다. 원본 지표를 수정해도 자동으로 바뀌지 않습니다.</p>`
    : '<p class="t12 mut">승인 지표가 있는 데이터셋을 선택하거나 아래에 직접 계산식을 입력하세요.</p>'}</div>`);
  $('.meta-fx', form).before(group);
  if (!ms.length) return;
  const [a, op, b] = $$('select', group);
  if (ms.length > 1) b.selectedIndex = 1;
  $('.row', group).appendChild(qBtn('식 적용', 'secondary', () => {
    const value = select => '(' + ms[select.selectedIndex].expression + ')';
    const parts = [value(a), value(b)];
    ex.value = ['%', '/'].includes(op.value) ? `${op.value === '%' ? '100.0 * ' : ''}${parts[0]} / NULLIF(${parts[1]}, 0)`
      : parts.join(' ' + op.value + ' ');
    ex.oninput(); ex.focus();
  }, { size: 'sm' }));
}

let semLog = null;
function semHistory(main) {
  if (!semLog) {
    const request = semLog = {};
    api('/semantic/history').then(items => { request.items = items; }).catch(e => { request.error = e.message; })
      .finally(() => { if (request === semLog && META.view === 'history' && S.page === 'metadata') render(); });
  }
  const host = el('<section class="meta-detail"><div></div></section>'), head = metaHead('변경 이력', META.local?.file);
  head.appendChild(qBtn('새로고침', 'secondary', () => { semLog = null; render(); }, { icon: 'rot' }));
  main.appendChild(host); host.firstChild.appendChild(head);
  const log = semLog.items;
  if (!log?.length) {
    const msg = semLog.error || (!log ? '불러오는 중…' : '아직 승인 이력이 없습니다. 초안을 승인하면 이전 값과 새 값이 여기에 기록됩니다.');
    host.firstChild.appendChild(el(`<p class="mut">${esc(msg)}</p>`)); return;
  }
  const labels = { description: '설명', expression: '계산식', datatype: '유형', synonyms: '동의어', status: '상태' };
  const display = (key, v) => key === 'status' && v ? metaStatus(v) : esc(Array.isArray(v) ? v.join(', ') || '—' : v || '—');
  log.forEach((entry, i) => {
    const rev = entry.revision == null ? '' : ` · v${entry.previous ?? '—'} → v${entry.revision}`;
    const block = el(`<details class="sem-log" ${i === 0 ? 'open' : ''}><summary>${esc(fmtDT(entry.at) + rev)} · ${entry.changes.length}건 승인</summary></details>`);
    entry.changes.forEach(({ ref, before, after }) => {
      const t = qTable([{ label: '항목', w: 90 }, { label: '이전' }, { label: '승인 후' }], 'compact');
      for (const [k, label] of Object.entries(labels)) {
        if (JSON.stringify(before?.[k] ?? []) === JSON.stringify(after?.[k] ?? [])) continue;
        qBody(t).appendChild(el(`<tr><td>${label}</td><td>${display(k, before?.[k])}</td><td>${display(k, after?.[k])}</td></tr>`));
      }
      block.append(el(`<h3>${esc(ref)} · ${!before ? '신규' : !after ? '삭제' : '수정'}</h3>`), t);
    });
    host.firstChild.appendChild(block);
  });
}

function analyzeMetricButton(m) {
  const button = qBtn('이 지표로 분석', 'secondary', () =>
    startMetricAnalysis([m.ref], [], META.tab === 'graph' ? '시맨틱 그래프' : m.derived ? '파생 지표' : '지표'), { icon: 'play' });
  button.dataset.analyze = '';
  return button;
}

function semInvalidate() {
  semLog = metricSession = null;
  analysisPicker.metrics = [];
}
