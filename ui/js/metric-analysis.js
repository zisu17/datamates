'use strict';

let metricSession, semChart, semResize;

function disposeMetricChart() {
  semResize?.disconnect();
  semChart?.dispose();
  semResize = semChart = null;
}

const approvedMetrics = g => metaAll(g).filter(m => m.status === 'approved');
const isCurrentAnalysis = spec => S.page === 'analytics' && S.anaView === 'metrics' && spec === metricSession?.spec;

function analysisGraph(host) {
  const g = META.graph;
  if (!g && !META.loading) metaLoad();
  if (g?.configured && !g.error) return g;
  const empty = el('<div class="meta-empty" role="status"></div>');
  empty.textContent = !g ? '불러오는 중…' : g.error ? '지표 정의를 불러오지 못했습니다. ' + g.error : '등록된 시맨틱 정의가 없습니다.';
  if (g) empty.appendChild(qBtn('새로고침', 'secondary', () => metaReload(true), { icon: 'rot' }));
  host.appendChild(empty);
  return null;
}

function metricDraft(metrics = [], dimensions = [], origin = '') {
  return { spec: { semantic: true, metrics: [...metrics], dimensions: [...dimensions], filters: [], viz: 'table' },
    tab: 'result', origin };
}

function startMetricAnalysis(metrics, dimensions, origin) {
  metricSession = metricDraft(metrics, dimensions, origin);
  S.anaView = 'metrics';
  go('analytics');
}

function resetMetricAnalysis() {
  metricSession = metricDraft([], [], metricSession.origin);
  render();
}

function renderMetricAnalysis(body) {
  const session = metricSession ||= metricDraft(), { spec, origin } = session;
  const bar = el('<div class="dcb-bar metric-bar"></div>');
  const heading = el('<div class="metric-heading"></div>');
  const label = !origin ? '새 분석으로' : origin === '차원' ? '차원으로' : origin + '로';
  const back = qBtn(label + ' 돌아가기', 'secondary',
    () => anaBack(origin ? 'metadata' : 'pick'), { icon: 'chevl' });
  back.id = 'metricBack';
  heading.append(back, el('<div class="col"><h1 class="metric-title trunc">시맨틱 지표 분석</h1><span class="dcb-src trunc"></span></div>'));
  const head = el('<div class="metric-actions row g8"></div>');
  bar.append(heading, head);
  const main = el('<main class="meta-main"></main>');
  body.append(bar, main);
  const g = analysisGraph(main);
  if (!g) return;
  $('.dcb-src', heading).textContent = g.model + (g.revision != null ? ' · v' + g.revision : '');
  const cols = g.datasets.flatMap(d => d.fields.map(f => ({ ...f, dataset: d.name, ref: d.name + '.' + f.name })));
  const approved = approvedMetrics(g);
  const field = ref => cols.find(c => c.ref === ref);
  const metric = ref => approved.find(m => m.ref === ref);
  const controls = el('<section class="meta-side sem-controls"><div class="sem-fields cn-scroll" data-k="sem-fields"></div></section>');
  const inputs = controls.firstChild;
  const content = el('<section class="meta-detail"><div></div></section>'), output = content.firstChild;
  main.append(controls, content);
  const invalidate = () => { session.result = session.error = session.request = null; session.tab = 'result'; spec.viz = 'table'; };
  const change = () => { invalidate(); render(); };
  const picker = (label, choices, exclude, add) => {
    const select = el(`<select class="inp" aria-label="${label}"><option value="">${label}</option></select>`);
    for (const d of g.datasets) {
      const options = choices.filter(x => x.dataset === d.name && !exclude.includes(x.ref));
      if (options.length) select.appendChild(el(`<optgroup label="${esc(d.name)}">${options.map(x =>
        semOpt(x.ref, metaName(x).title + (metaName(x).id ? ' · ' + x.name : ''))).join('')}</optgroup>`));
    }
    select.onchange = () => { if (select.value) { add(select.value); change(); } };
    return select;
  };
  const remove = (list, i, label) => {
    const b = el(`<button class="iconbtn" aria-label="${esc(label)} 삭제">${ic14('x')}</button>`);
    b.onclick = () => { list.splice(i, 1); change(); }; return b;
  };
  const group = (title, list, max, choices, get) => {
    const block = metaSec(title, '');
    $('h2', block).appendChild(el(`<small>${list.length} / ${max}</small>`));
    list.forEach((ref, i) => {
      const [base, grain] = get(ref) ? [ref, ''] : ref.split(/__(?=day$|week$|month$|quarter$|year$)/);
      const item = get(base);
      const row = el(`<div class="sem-pick"><span><b>${esc(metaName(item).title)}</b><small class="mono">${esc(base)}</small></span></div>`);
      if (semDate(item)) {
        const time = el(`<select class="inp" aria-label="시간 단위"><option value="">원본</option>${Object.entries(semGrains).map(([v, n]) => semOpt(v, n, grain)).join('')}</select>`);
        time.onchange = () => { list[i] = base + (time.value ? '__' + time.value : ''); change(); };
        row.appendChild(time);
      }
      row.appendChild(remove(list, i, base)); block.appendChild(row);
    });
    if (list.length < max) block.appendChild(picker(title + ' 추가', choices, list.map(s => get(s) ? s : s.replace(/__(day|week|month|quarter|year)$/, '')), v => list.push(v)));
    inputs.appendChild(block);
  };
  group('지표', spec.metrics, 4, approved, metric);
  group('차원', spec.dimensions, 2, cols, field);
  const filters = metaSec('필터', '');
  spec.filters.forEach((f, i) => {
    const col = field(f.field), bool = col.datatype === 'Boolean';
    const row = el(`<div class="sem-filter"><span class="mono">${esc(f.field)}</span>
      <div class="row g6"><select class="inp" aria-label="필터 연산자">${(bool ? ['=', '!='] : ['=', '!=', '>', '>=', '<', '<=']).map(k => semOpt(k, k, f.op)).join('')}</select>
      ${bool ? `<select class="inp" aria-label="필터 값">${semOpt('true', '참', f.value)}${semOpt('false', '거짓', f.value)}</select>` :
        `<input class="inp" aria-label="필터 값" value="${esc(f.value)}" placeholder="${semDate(col) ? 'YYYY-MM-DD' : '값 입력'}">`}</div></div>`);
    const [op, val] = $$('.inp', row);
    op.onchange = () => { f.op = op.value; change(); };
    val.oninput = () => {
      f.value = val.value;
      if (session.result || session.error || session.request) {
        invalidate(); output.replaceChildren(); $('[data-save]', head)?.remove(); empty();
        run.disabled = !spec.metrics.length; $('span', run).textContent = '실행';
      }
    };
    val.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) run.click(); };
    $('.row', row).appendChild(remove(spec.filters, i, f.field));
    filters.appendChild(row);
  });
  if (spec.filters.length < 8) filters.appendChild(picker('필터 추가', cols, [], ref =>
    spec.filters.push({ field: ref, op: '=', value: field(ref).datatype === 'Boolean' ? 'true' : '' })));
  inputs.appendChild(filters);
  const bottom = el('<div class="sem-actions row g8"></div>');
  const run = qBtn(session.request ? '실행 중…' : '실행', 'primary', async () => {
    if (spec.filters.some(f => !f.value.trim())) { toast('필터 값을 입력해 주세요.', 'warn'); return; }
    const request = session.request = {};
    session.result = session.error = null; session.tab = 'result'; render();
    try {
      const result = await api('/analytics/build/run', { method: 'POST', body: JSON.stringify(spec) });
      if (session.request === request) session.result = result;
    } catch (e) { if (session.request === request) session.error = e.message; }
    finally {
      if (session.request === request) {
        session.request = null;
        if (isCurrentAnalysis(spec)) render();
      }
    }
  }, { icon: 'play' });
  run.disabled = !spec.metrics.length || !!session.request;
  bottom.append(qBtn('초기화', 'secondary', () => resetMetricAnalysis(), { icon: 'rot' }), run);
  controls.appendChild(bottom);

  function empty() {
    disposeMetricChart();
    const message = session.error || (session.request ? '승인된 정의로 계산 중…' : !approved.length ? '승인된 지표가 없습니다.' :
      spec.metrics.length ? '실행을 누르면 결과와 계산에 사용한 SQL을 볼 수 있습니다.' : '왼쪽에서 승인된 지표를 선택하세요. 차원을 추가하면 항목별로 비교할 수 있습니다.');
    output.appendChild(el(`<div role="status" class="sem-empty ${session.error ? 'meta-err' : ''}">${ic(session.error ? 'alert' : 'chart')}<p>${esc(message)}</p></div>`));
  }
  const result = session.result;
  if (!result) { empty(); return; }
  const save = qBtn('대시보드에 저장', 'secondary', () => semSave(spec, spec.metrics.map(r => metaName(metric(r)).title).join(' · ')), { icon: 'save' });
  save.dataset.save = '1'; head.appendChild(save);
  const tabs = el('<div class="row g8 sem-tabs"></div>');
  const segment = (options, current, select) => {
    const box = el('<div class="seg"></div>');
    options.forEach(([key, label]) => {
      const b = el(`<button class="${current === key ? 'on' : ''}" aria-pressed="${current === key}">${label}</button>`);
      b.onclick = () => { select(key); render(); }; box.appendChild(b);
    });
    return box;
  };
  tabs.append(segment([['result', '결과'], ['explain', '계산 설명'], ['sql', 'SQL']], session.tab, t => { session.tab = t; }),
    el(`<span class="t12 mut">${result.truncated ? '처음 ' : ''}${result.rowCount.toLocaleString()}행 · ${result.elapsed}초</span>`));
  output.appendChild(tabs);
  if (session.tab === 'sql') {
    output.appendChild(el(`<pre class="meta-code">${esc(result.sql)}</pre>`)); return;
  }
  if (session.tab === 'explain') {
    const dims = spec.dimensions.map(x => x.replace(/__(\w+)$/, (_, k) => ' (' + (semGrains[k] || k) + ')'));
    output.append(metaFacts([['집계 기준', esc(dims.join(', ') || '전체')], ['필터', esc(spec.filters.map(f => [f.field, f.op, f.value].join(' ')).join(' AND ') || '없음')]]));
    spec.metrics.forEach(ref => {
      const m = metric(ref);
      output.appendChild(metaSec(esc(metaName(m).title), `<p class="meta-text">${esc(m.description)}</p><pre class="meta-code">${esc(m.expression)}</pre>`));
    });
    const refs = metaSec('참조 모델', '');
    for (const id of result.models) {
      const d = D.find(x => x.id === id);
      refs.appendChild(d ? qBtn(id, 'secondary', () => { S.mView = 'def'; S.mTab = 'SQL'; go('modeling', id); }, { icon: 'flow', size: 'sm' }) : el(`<span class="mono">${esc(id)}</span>`));
    }
    output.appendChild(refs); return;
  }
  const views = [['table', '표']];
  if (result.dims) views.push(['bar', '막대'], ['line', '꺾은선']);
  else if (spec.metrics.length === 1) views.push(['kpi', '숫자']);
  if (views.length > 1) tabs.appendChild(segment(views, spec.viz, v => { spec.viz = v; }));
  if (!result.rows.length) { output.appendChild(el('<p class="mut">조건에 맞는 데이터가 없습니다.</p>')); return; }
  if (spec.viz === 'table') {
    const t = qTable(result.headers.map((label, i) => ({ label, num: i >= result.dims })));
    result.rows.forEach(r => qBody(t).appendChild(el(`<tr>${r.map((v, i) =>
      `<td class="${i >= result.dims ? 'wc-table__num' : ''}">${esc(chartFmt(v))}</td>`).join('')}</tr>`)));
    output.appendChild(t);
  } else {
    const host = el('<div class="sem-chart"></div>'); output.appendChild(host);
    requestAnimationFrame(() => {
      if (!host.isConnected) return;
      semChart = drawChart(host, { ...result, viz: spec.viz });
      if (semChart) { semResize = new ResizeObserver(() => semChart?.resize()); semResize.observe(host); }
    });
  }
}

async function semSave(spec, name) {
  const copy = JSON.parse(JSON.stringify(spec));
  let dashboards;
  try { dashboards = (await api('/analytics/assets')).dashboards; }
  catch (e) { fail(e); return; }
  if (!isCurrentAnalysis(spec)) return;
  const { m, close } = modal(`<div class="modal-h"><span class="modal-t">대시보드에 저장</span>
    <button class="iconbtn sp" data-close aria-label="닫기">${ic('x')}</button></div>
    <div class="modal-b meta-form"><label class="wide"><span>차트 이름</span><input class="inp" value="${esc(name)}"></label>
      <label class="wide"><span>대시보드</span><select class="inp"><option value="">새 대시보드</option>
      ${dashboards.map(d => semOpt(d.id, d.name)).join('')}</select></label>
      <label class="wide"><span>새 대시보드 이름</span><input class="inp"></label>
      <p class="wide t12 mut">대시보드를 열 때 최신 승인 정의로 다시 계산합니다.</p></div>
    <div class="modal-f"><button class="btn sp" data-close>취소</button></div>`);
  const [title, dash, fresh] = $$('.inp', m);
  dash.onchange = () => { fresh.parentElement.style.display = dash.value ? 'none' : ''; };
  const save = qBtn('저장', 'primary', async () => {
    if (!title.value.trim() || (!dash.value && !fresh.value.trim())) { toast('차트와 대시보드 이름을 입력해 주세요.', 'warn'); return; }
    save.disabled = true;
    const body = { name: title.value.trim(), spec: copy, ...(dash.value ? { dashboardId: Number(dash.value) } : { newDashboardTitle: fresh.value.trim() }) };
    try {
      const r = await api('/analytics/build/save', { method: 'POST', body: JSON.stringify(body) });
      close(); toast('대시보드에 저장했습니다.');
      anaDropFrame(r.dashboardId); await anaLoad(true);
      if (isCurrentAnalysis(spec)) anaOpenTab(r.dashboardId);
    } catch (e) { fail(e); save.disabled = false; }
  });
  $('.modal-f', m).appendChild(save);
}
