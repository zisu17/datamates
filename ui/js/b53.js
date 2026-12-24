
'use strict';

if (!MENUS.some(m => m.id === 'analytics')) {
  MENUS.push({ id: 'analytics', label: '데이터 분석', icon: 'chart' });
}
if (!CAPS.menus.includes('analytics')) CAPS.menus.push('analytics');

S.anaTab = S.anaTab || 'list';       // 'list' | 대시보드 id
S.anaTabs = S.anaTabs || [];         // 열린 대시보드 id (탭 순서)
S.anaView = S.anaView || '';
S.anaPart = S.anaPart || 'dash';     // 목록에서 보는 것 — 'dash' 전체 대시보드 | 'mart' 분석 대상 데이터
S.anaF = S.anaF || '전체';           // 전체 | 즐겨찾기 | 갱신 필요
S.anaMode = S.anaMode || 'card';     // 카드 | 목록
S.anaQuery = S.anaQuery || '';   // 대시보드 이름 검색

const ANA = { data: null, error: null, loading: false,
              hidden: {},
              /* 대시보드 id → iframe / 그 iframe 을 담은 상자.
                 둘 다 #app 바깥에 산다 — anaSyncFrames 참고. */
              frames: {}, boxes: {} };

/* 분석에 쓸 수 있는 데이터(DATA MART) 목록. 목록 화면이 「무엇으로 분석을
   시작할 수 있는가」를 보여주는 데 쓴다. 실패해도 화면이 죽지 않는다 —
   있으면 좋고 없어도 되는 섹션이다. */
async function anaLoadMarts() {
  if (ANA.marts || ANA.martsLoading) return;
  ANA.martsLoading = true;
  try {
    const r = await api('/analytics/build/options');
    ANA.marts = (r.models || []).filter(m => m.group === 'DATA MART');
  } catch (e) {
    ANA.marts = [];
  } finally {
    ANA.martsLoading = false;
    if (S.page === 'analytics') render();
  }
}

async function anaLoad(force) {
  if (ANA.loading) return;
  /* 실패도 받은 결과로 친다. 실패한 뒤 다시 그릴 때마다 또 부르면
     실패 → 다시 그리기 → 또 부르기 … 로 끝없이 돌아 화면이 멈춘다.
     다시 부르는 것은 force(다시 시도 버튼·삭제·저장 뒤)뿐이다. */
  if (!force && (ANA.data || ANA.error)) return;
  ANA.loading = true;
  try {
    const st = await api('/analytics/status');
    if (!st.ok) { ANA.error = '분석 엔진이 응답하지 않습니다.'; ANA.data = null; return; }
    ANA.data = await api('/analytics/assets');
    ANA.error = null;
  } catch (e) {
    ANA.error = (e && e.message) || '분석 목록을 불러오지 못했습니다.';
  } finally {
    ANA.loading = false;
    // 홈의 흐름 레일도 대시보드 수를 쓴다 — 늦게 도착하면 그 자리에 «—» 가
    // 남으므로 홈에서도 다시 그린다.
    if (S.page === 'analytics' || S.page === 'home') render();
  }
}

/* 시각 표시는 공통 규칙을 따른다 — fmtDT(b00.js), KST · 2026-08-12 14:45:08 */
const anaWhen = fmtDT;

const anaDash = (id) => ((ANA.data && ANA.data.dashboards) || []).find(d => d.id === id);

/* 탭 — 같은 대시보드를 다시 열면 새 탭을 만들지 않고 기존 탭을 활성화한다. */
function anaOpenTab(id) {
  if (!S.anaTabs.includes(id)) S.anaTabs.push(id);
  S.anaTab = id; S.anaView = '';
  render();
}

/* 활성 탭을 닫으면 마지막 탭으로, 탭이 없으면 목록으로 돌아간다. */
function anaCloseTab(id) {
  const i = S.anaTabs.indexOf(id);
  if (i >= 0) S.anaTabs.splice(i, 1);
  anaDropFrame(id);                 // 닫은 대시보드의 문서는 들고 있지 않는다
  if (S.anaTab === id) {
    S.anaTab = S.anaTabs.length ? S.anaTabs[S.anaTabs.length - 1] : 'list';
  }
  render();
}

function anaMenuAt(anchor, items) {
  $$('.menu').forEach(x => x.remove());
  const r = anchor.getBoundingClientRect();
  const m = el(`<div class="menu" style="top:${Math.round(r.bottom + 6)}px;`
    + `left:${Math.round(Math.max(8, r.right - 184))}px;min-width:176px"></div>`);
  items.forEach(it => {
    const b = el(`<button class="${it.danger ? 'dngr' : ''}">${ic14(it.icon, 'fnt')}`
      + `<span>${esc(it.label)}</span></button>`);
    b.onclick = () => { m.remove(); it.run(); };
    m.appendChild(b);
  });
  document.body.appendChild(m);
  setTimeout(() => {
    const close = (e) => {
      if (m.contains(e.target) || anchor.contains(e.target)) return;
      m.remove(); document.removeEventListener('mousedown', close);
    };
    document.addEventListener('mousedown', close);
  }, 0);
}

async function anaToggleFav(it) {
  const next = !it.favorite;
  try {
    await api(`/analytics/assets/${it.kind}/${it.id}/favorite`,
      { method: 'POST', body: JSON.stringify({ on: next }) });
    it.favorite = next;
    /* 왼쪽 메뉴의 즐겨찾기와 목록 정렬(맨 위로 올라간다)이 함께 바뀐다 */
    if (S.page === 'analytics') render();
  } catch (e) { toast((e && e.message) || '즐겨찾기에 실패했습니다.', 'err'); }
}

function anaAssetMenu(it, anchor) {
  const items = [{ icon: 'eye', label: '열기', run: () => anaOpenAsset(it) }];
  if (it.kind === 'dashboard') {
    items.push({ icon: 'ext', label: '편집', run: () => { anaOpenTab(it.id); anaEditDash(it.id); } });
  } else if (it.modelId) {
    items.push({ icon: 'model', label: '데이터 모델 보기', run: () => go('modeling', it.modelId) });
  }
  items.push({ icon: 'trash', label: '삭제', danger: true, run: () => {
    confirmBox({ title: it.name, body: '대시보드를 삭제합니다. 데이터는 삭제되지 않습니다.', ok: '삭제', danger: true }, async () => {
      try {
        await api(`/analytics/assets/${it.kind}/${it.id}`, { method: 'DELETE' });
        toast(`「${it.name}」 삭제됨`);
        if (it.kind === 'dashboard') anaCloseTab(it.id);
        ANA.data = null; anaLoad(true);
      } catch (e) { toast((e && e.message) || '삭제에 실패했습니다.', 'err'); }
    });
  } });
  anaMenuAt(anchor, items);
}

/* 분석(차트)을 열면 그 분석이 올라간 대시보드 탭을 연다.
   차트 단독 화면을 만들지 않는다 — 사용자가 보는 단위는 대시보드다. */
function anaOpenAsset(it) {
  if (it.kind === 'dashboard') { anaOpenTab(it.id); return; }
  const d = ((ANA.data && ANA.data.dashboards) || []).find(x =>
    (x.models || []).some(m => m.id === it.modelId));
  if (d) { anaOpenTab(d.id); return; }
  toast('연결된 대시보드가 없습니다.');
}



/* ── 탭 스트립 ──────────────────────────────────────────────── */

function anaTabStrip() {
  const strip = tabStrip('doc');

  /* 첫 탭은 목록이며 닫을 수 없다 — 돌아올 자리가 항상 있어야 한다.
     이름이 화면이 정한 고정 문구라 폭도 글자에 맞춘다(.tab-fit) — 뒤에 붙는
     대시보드 탭들과 달리 사용자 데이터가 아니어서 길이를 예측할 수 있다. */
  const first = tabBtn({ label: '전체 대시보드', icon: 'chart', on: S.anaTab === 'list',
    onClick: () => { S.anaTab = 'list'; S.anaView = ''; render(); } });
  first.classList.add('tab-fit');
  strip.appendChild(first);

  S.anaTabs.forEach(id => {
    const d = anaDash(id);
    if (!d) return;
    const t = tabBtn({ label: d.name, icon: 'tbl', on: S.anaTab === id, closable: true,
      onClick: () => anaOpenTab(id), onClose: () => anaCloseTab(id) });
    strip.appendChild(t);
  });
  return strip;
}

/* ── 목록 화면 ──────────────────────────────────────────────── */

/* 대시보드 하나의 상태 — 연결된 데이터가 없으면 «최신» 이라고도 말하지 않는다 */
const anaState = (it) => !(it.models || []).length ? ['', '연결된 데이터 없음']
  : it.needsRefresh ? ['warn', '갱신 필요'] : ['ok', '최신 상태'];
const anaStateHtml = (it) => { const [k, t] = anaState(it); return `<span class="dc-state ${k}"><i></i>${t}</span>`; };
const anaDay = (v) => anaWhen(v).slice(5, 16) || '—';      // 카드에는 월-일 시:분만. 전체 시각은 title
const anaNew = () => { buildReset(''); analysisPicker = newAnalysisPicker(); S.anaView = 'pick'; render(); };
const ANA_ICON = '<span class="dc-i">' + ic('chart') + '</span>';

/* 즐겨찾기 버튼 — 카드와 목록이 함께 쓴다 */
function anaStar(it) {
  const t = it.favorite ? '즐겨찾기 해제' : '즐겨찾기';
  const b = el(`<button class="iconbtn ana-fav ${it.favorite ? 'on' : ''}" title="${t}" aria-label="${t}" aria-pressed="${!!it.favorite}">${ic('star')}</button>`);
  b.onclick = (e) => { e.stopPropagation(); anaToggleFav(it); };
  return b;
}
function anaMore(it) {
  const b = el(`<button class="iconbtn" title="더 보기" aria-label="더 보기" aria-haspopup="menu">${ic('dots')}</button>`);
  b.onclick = (e) => { e.stopPropagation(); anaAssetMenu(it, b); };
  return b;
}

/* 카드에 소유자를 두지 않는다. 대시보드를 고를 때 쓰는 정보는
   이름 · 어떤 데이터인지 · 언제 바뀌었는지, 이 셋이다. */
function anaCard(it) {
  const tags = (it.models || []).map(m => m.name).filter(Boolean);
  const c = el(`<article class="dc-card">
    <div class="dc-card-h">${ANA_ICON}<span class="f1" style="min-width:0"><b class="trunc" title="${esc(it.name)}">${esc(it.name)}</b>
      <span>데이터 ${tags.length}개</span></span></div>
    <div class="dc-tags">${tags.length ? tags.slice(0, 3).map(t => `<span>${esc(t)}</span>`).join('')
      + (tags.length > 3 ? `<span title="${esc(tags.slice(3).join('\n'))}">+${tags.length - 3}</span>` : '') : '<span>연결된 데이터 없음</span>'}</div>
    <p title="업데이트 ${esc(anaWhen(it.dataUpdated) || '—')}\n수정 ${esc(anaWhen(it.changedAt) || '—')}">업데이트 ${esc(anaDay(it.dataUpdated))} · 수정 ${esc(anaDay(it.changedAt))}</p>
    <div class="dc-card-f">${anaStateHtml(it)}</div></article>`);
  $('.dc-card-h', c).append(anaStar(it), anaMore(it));
  $('.dc-card-f', c).appendChild(qBtn('열기', 'secondary', null, { size: 'sm' }));   // 누르면 카드의 클릭이 받는다
  c.onclick = () => anaOpenAsset(it);
  return c;
}

/* 「새 대시보드 만들기」 — 그리드의 마지막 칸 */
function anaNewCard() {
  const b = el(`<button class="dc-new">${ic('plus')}<b>새 대시보드 생성</b><span>분석을 생성해 대시보드에 추가합니다.</span></button>`);
  b.onclick = anaNew;
  return b;
}

/* 목록으로 보기 */
function anaTable(items) {
  const t = qTable([{ label: '대시보드' }, { label: '데이터', w: 260 }, { label: '상태', w: 150 }, { label: '업데이트', w: 130 },
    { label: '즐겨찾기', w: 76 }, { w: 116 }], null, true);
  t.classList.add('wc-table--clickable', 'dc-table');
  items.forEach(it => {
    const tr = el(`<tr><td><span class="dc-nm">${ANA_ICON}<b class="trunc">${esc(it.name)}</b></span></td>
      <td class="mut">${esc((it.models || []).map(m => m.name).join(' · ') || '—')}</td><td>${anaStateHtml(it)}</td>
      <td class="mut num" title="${esc(anaWhen(it.dataUpdated))}">${esc(anaDay(it.dataUpdated))}</td><td></td><td class="dc-acts"></td></tr>`);
    tr.children[4].appendChild(anaStar(it));
    tr.children[5].append(qBtn('열기', 'secondary', null, { size: 'sm' }), anaMore(it));
    tr.onclick = () => anaOpenAsset(it);
    qBody(t).appendChild(tr);
  });
  return t;
}

/* 분석 대상 데이터 — 훑어보고 고르는 것이라 설명을 나란히 읽을 수 있는 표로 둔다.
   행 수 대신 컬럼 수를 쓴다 — 행 수는 서버가 주지 않고(run.rows 가 null),
   따로 세려면 마트마다 질의를 돌려야 한다. */
function anaMartTable(marts, used) {
  const t = qTable([{ label: '데이터', w: 280 }, { label: '설명' }, { label: '컬럼', w: 80, num: true }, { label: '사용 대시보드', w: 120 }, { w: 90 }], null, true);
  t.classList.add('dc-table');
  marts.forEach(m => {
    const n = used[m.id] || 0;
    const tr = el(`<tr><td><b class="trunc">${esc(m.name || m.id)}</b><span class="mono t12 mut trunc">${esc(m.phys || '')}</span></td>
      <td class="mut">${esc((m.desc || '').split('\n')[0] || '설명이 없습니다.')}</td>
      <td class="wc-table__num num">${m.cols == null ? '—' : m.cols}</td><td>${n ? `${n}곳` : '—'}</td><td class="dc-acts"></td></tr>`);
    tr.lastChild.appendChild(qBtn('분석', 'secondary', () => {
      buildReset(m.id);
      BUILD.fromPicker = false;
      if (typeof buildLoadColumns === 'function') buildLoadColumns(m.id);
      S.anaView = 'build'; render();
    }, { size: 'sm' }));
    qBody(t).appendChild(tr);
  });
  return t;
}

const anaMarts = (main) => {
  const marts = ANA.marts;
  const body = qHead(main, { title: '분석 대상 데이터', badge: marts ? `<span class="q-cnt">${marts.length}</span>` : '', });
  if (!marts) { body.appendChild(el('<div class="ana-empty">불러오는 중…</div>')); return; }
  if (!marts.length) {
    body.appendChild(el(`<div class="ana-empty">분석에 사용할 수 있는 데이터가 없습니다.
      데이터 모델 화면에서 최종 모델을 「DATA MART 로 지정」해 주세요.</div>`));
    return;
  }
  const used = {};
  ((ANA.data && ANA.data.dashboards) || []).forEach(d => (d.models || []).forEach(m => { used[m.id] = (used[m.id] || 0) + 1; }));
  body.appendChild(anaMartTable(marts, used));
};

function anaListView(main) {
  if (S.anaPart === 'mart') { anaMarts(main); return; }
  const all = ((ANA.data && ANA.data.dashboards) || []).slice()
    .sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0));
  const srch = el(`<div class="srch ana-srch">${ic('search')}<input class="inp" id="anaQ" aria-label="대시보드 이름 검색"
    placeholder="대시보드 이름 검색" value="${esc(S.anaQuery)}"></div>`);
  const body = qHead(main, { title: '전체 대시보드', badge: ANA.data ? `<span class="q-cnt">${all.length}</span>` : '',
    actions: ANA.data ? [srch] : [] });

  if (ANA.error) {
    const box = el(`<div class="ana-empty">${esc(ANA.error)}<br>잠시 후 다시 시도해 주세요.<br><br></div>`);
    box.appendChild(qBtn('다시 시도', 'secondary', () => { ANA.error = null; anaLoad(true); render(); }));
    body.appendChild(box);
    return;
  }
  if (!ANA.data) { body.appendChild(el('<div class="ana-empty">불러오는 중…</div>')); return; }

  $('#anaQ', srch).oninput = (e) => {
    S.anaQuery = e.target.value;
    const at = e.target.selectionStart;
    render();
    const again = $('#anaQ');
    if (again) { again.focus(); again.setSelectionRange(at, at); }
  };

  const IS = { '전체': () => true, '즐겨찾기': d => d.favorite, '갱신 필요': d => d.needsRefresh };
  const q = S.anaQuery.trim().toLowerCase(), narrowed = q || S.anaF !== '전체';
  const hit = all.filter(d => IS[S.anaF](d) && String(d.name).toLowerCase().includes(q));
  const clear = () => { S.anaQuery = ''; S.anaF = '전체'; render(); };
  const bar = el('<div class="row g8 ana-bar"></div>');
  bar.appendChild(fChips('대시보드 필터', Object.keys(IS).map(k => [k, all.filter(IS[k]).length, k === '갱신 필요' ? 'warn' : '']),
    S.anaF, k => { S.anaF = k; render(); }));
  if (narrowed) {
    const c = el('<span class="t12 mut sp">조회 <b class="num"></b>건</span>');
    $('b', c).textContent = hit.length;
    bar.append(c, qBtn('필터 초기화', 'ghost', clear, { size: 'sm' }));
  }
  const seg = segCtl('보기 방식', [['card', ic('grid'), '카드 보기'], ['list', ic('menu'), '목록 보기']], S.anaMode, m => { S.anaMode = m; render(); });
  if (!narrowed) seg.classList.add('sp');
  bar.appendChild(seg);
  body.appendChild(bar);

  if (narrowed && !hit.length) {
    const box = el('<div class="card ana-empty"><b>조건에 맞는 대시보드가 없습니다.</b><br>검색어 또는 필터를 변경해 주세요.<br><br></div>');
    box.appendChild(qBtn('필터 초기화', 'secondary', clear));
    body.appendChild(box);
    return;
  }
  if (S.anaMode === 'list' && hit.length) { body.appendChild(anaTable(hit)); return; }
  const g = el('<div class="ana-grid"></div>');
  hit.forEach(it => g.appendChild(anaCard(it)));
  if (!narrowed) g.appendChild(anaNewCard());
  body.appendChild(g);
}

/* 대시보드는 dash.html 이 그린다. 이름·배치 편집도 그 안에서 한다. */
const anaEmbedUrl = (dashId, edit) => `${ORIGIN}/dash.html?id=${encodeURIComponent(dashId)}&catalog=${encodeURIComponent(CATALOG)}${edit ? '&edit=1' : ''}`;
function anaEditDash(id) {
  const f = ANA.frames[id];
  if (f) f.src = anaEmbedUrl(id, true);
}
window.addEventListener('message', (e) => {
  const f = e.data && e.data.dash && ANA.frames[e.data.dash];
  if (!f || e.source !== f.contentWindow) return;
  f.src = anaEmbedUrl(e.data.dash);
  if (e.data.saved) { toast('저장했습니다.'); anaLoad(true); }
});

/* ── 상세 화면 ──────────────────────────────────────────────── */

/* 원천이 마트보다 새것이면 알린다.
   숫자가 안 나오는 것보다 **오래된 숫자가 아무 표시 없이 그려지는 것** 이 위험하다.
   화면은 멀쩡해 보이는데 값만 어제 것이라, 보는 사람이 알아챌 방법이 없다.
   판정은 서버가 한다(analytics.py 의 _upstream_load) — 상류를 뿌리까지 훑어
   가장 최근 적재 시각과 마트의 적재 시각을 견준다. */
function anaStaleTag(d) {
  if (!d.needsRefresh) return '';
  const which = (d.staleModels || []).join(', ');
  return `<span class="ana-stale" title="${esc(which)} 의 원천이 이후에 적재되었습니다.
가공 파이프라인을 실행하면 최신 값으로 변경됩니다.">${ic14('alert')}마트 데이터 갱신 필요</span>`;
}

function anaDetailView(host, d) {
  /* 이 대시보드가 어떤 DATA MART 를 보고 있는지. 눌러서 그 모델로 되돌아간다 —
     분석은 흐름의 끝이지만 막다른 길은 아니다. */
  const links = (d.models || []).map(m =>
    `<a class="lnk" data-model="${esc(m.id)}"
      title="사용 데이터 모델 보기">${esc(m.name)}</a>`)
    .join('<span style="color:var(--faint)">,</span> ');
  const when = anaWhen(d.dataUpdated);

  const top = el(`<div class="ana-top row g8">
    <div class="f1 col" style="min-width:0">
      <h1 class="ana-ttl trunc">${esc(d.name)}</h1>
      <span class="row g6 t12 mut" style="flex-wrap:wrap">
        ${links || '<span>연결된 데이터를 찾지 못했습니다.</span>'}
        ${when ? `<span>·</span><span>마지막 업데이트 ${esc(when)}</span>` : ''}
        ${anaStaleTag(d)}</span>
    </div>
    <button class="btn" id="anaRefresh">${ic14('rot')}새로고침</button>
    <button class="btn pri" id="anaEdit">${ic14('pen')}편집</button>
  </div>`);
  host.appendChild(top);
  $$('[data-model]', top).forEach(a => a.onclick = () => go('modeling', a.dataset.model));

  /* 여기에는 **자리만** 놓는다. 진짜 iframe 은 #app 바깥의 고정 층에 살고,
     이 자리의 좌표에 맞춰 겹쳐 놓인다. 이유는 anaFrames 주석에 있다.
     스크롤은 iframe 안에서 한 겹으로 일어난다 — 바깥에 스크롤 컨테이너를 두면
     대시보드가 길어질 때 스크롤바가 두 개 생긴다. */
  const slot = el('<div class="ana-frame-slot f1" data-dash="' + esc(d.id) + '"></div>');
  host.appendChild(slot);

  // 새로고침은 프레임을 다시 띄운다 — 차트마다 값을 다시 계산한다.
  $('#anaRefresh', top).onclick = () => {
    const f = ANA.frames[d.id];
    if (f) f.src = anaEmbedUrl(d.id);
  };
  $('#anaEdit', top).onclick = () => anaEditDash(d.id);
}

/* ── 진입 ───────────────────────────────────────────────────── */

function pageAnalytics() {
  const page = el('<div class="page flush q-shell"></div>');
  anaLoad(false); anaLoadMarts();

  /* 지워진 대시보드의 탭은 정리한다 */
  if (ANA.data) {
    S.anaTabs = S.anaTabs.filter(id => anaDash(id));
    if (S.anaTab !== 'list' && !anaDash(S.anaTab)) S.anaTab = 'list';
  }

  const all = (ANA.data && ANA.data.dashboards) || [], fav = all.filter(d => d.favorite);
  const home = S.anaTab === 'list' && !S.anaView;
  const part = (id) => () => { S.anaTab = 'list'; S.anaView = ''; S.anaPart = id; render(); };
  page.appendChild(svcNav({ label: '새 분석', go: anaNew }, [
    ['대시보드', [
      { label: '전체 대시보드', icon: 'chart', n: ANA.data ? all.length : null, on: home && S.anaPart === 'dash', go: part('dash') },
      { label: '분석 대상 데이터', icon: 'tbl', n: ANA.marts ? ANA.marts.length : null, on: home && S.anaPart === 'mart', go: part('mart') }]],
    ...(fav.length ? [['즐겨찾기', fav.map(d => ({ label: d.name, icon: 'star', on: S.anaTab === d.id && !S.anaView, go: () => anaOpenTab(d.id) }))]] : []),
  ]));
  const body = el('<div class="f1 col" style="min-width:0;min-height:0"></div>');
  /* 열어 둔 대시보드가 있을 때만 탭 줄을 둔다 */
  if (S.anaTabs.length && !S.anaView) body.appendChild(anaTabStrip());
  page.appendChild(body);

  const d = S.anaTab !== 'list' && anaDash(S.anaTab);
  if (S.anaView === 'metrics') renderMetricAnalysis(body);
  else if (S.anaView === 'build') anaBuild(body);
  else if (!S.anaView && d) anaDetailView(body, d);
  else {
    const main = el(`<main class="wc-shell__main cn-scroll" data-k="ana-${S.anaView || S.anaPart}"></main>`);
    body.appendChild(main);
    if (S.anaView) anaPickData(main); else anaListView(main);   // b54.js
  }
  return page;
}


function anaFrameLayer() {
  let layer = document.getElementById('anaFrames');
  if (!layer) {
    layer = el('<div id="anaFrames"></div>');
    document.body.appendChild(layer);
  }
  return layer;
}

/* 프레임은 **상자 안에** 만든다. 상자가 자리표시자 크기로 잘라 내고, 그 안에서
   프레임은 최소 폭(--ana-frame-min)을 지킨다.

   최소 폭이 필요한 이유. 분석 엔진의 대시보드는 좁아지면 칸을 접는 것이 아니라
   **칸을 눌러서** 담는다. 그러면 「78,0」 처럼 숫자가 중간에서 끊기고, 표의 값도
   잘린다 — 화면은 멀쩡해 보이는데 숫자만 틀린 셈이라 가장 나쁜 실패다.
   최소 폭 아래로는 눌리는 대신 상자가 가로로 스크롤된다. 좁은 화면 방침
   (app.css «지원 폭»)과 같은 선택이다 — 접지 않고 훑는다.

   상자와 프레임은 한 번 만들고 부모를 바꾸지 않는다. 옮기면 재로드되기 때문이다. */
function anaFrameFor(dashId, name) {
  if (ANA.frames[dashId]) return ANA.frames[dashId];
  const box = el('<div class="ana-frame-box"></div>');
  const f = el(`<iframe class="ana-frame" src="${esc(anaEmbedUrl(dashId))}"
    title="${esc(name || '')}"></iframe>`);
  box.appendChild(f);
  anaFrameLayer().appendChild(box);
  ANA.frames[dashId] = f;
  ANA.boxes[dashId] = box;
  return f;
}

function anaDropFrame(dashId) {
  const box = ANA.boxes[dashId];
  if (box) box.remove();            // 탭을 닫으면 문서도 버린다
  delete ANA.frames[dashId];
  delete ANA.boxes[dashId];
}

/* 자리표시자 위에 프레임을 맞춘다. 보이지 않아야 할 프레임은 감춘다.
   좌표를 쓰는 대신 자리표시자를 그대로 부모로 삼을 수 없는 이유는 위 주석 참고. */
function anaSyncFrames() {
  const layer = document.getElementById('anaFrames');
  if (!layer) return;
  const slot = S.page === 'analytics' ? $('.ana-frame-slot') : null;
  const active = slot ? slot.dataset.dash : null;

  Object.keys(ANA.boxes).forEach(id => {
    const box = ANA.boxes[id];
    if (String(id) !== String(active)) { box.style.display = 'none'; return; }
    const r = slot.getBoundingClientRect();
    /* 폭·높이가 0 이면 아직 배치 전이다. 그 값으로 맞추면 상자가 접혔다가
       다시 펴지면서 깜빡인다 — 다음 프레임에 다시 시도한다. */
    if (r.width < 2 || r.height < 2) { requestAnimationFrame(anaSyncFrames); return; }
    box.style.display = 'block';
    box.style.top = `${Math.round(r.top)}px`;
    box.style.left = `${Math.round(r.left)}px`;
    box.style.width = `${Math.round(r.width)}px`;
    box.style.height = `${Math.round(r.height)}px`;
  });

  /* 자리표시자의 크기가 바뀌면(사이드바 접기의 width 전환 포함) 따라 움직인다.
     전환 중에도 계속 불리므로 프레임이 사이드바와 함께 미끄러진다. */
  if (slot && ANA.__ro !== slot) {
    if (ANA.__obs) ANA.__obs.disconnect();
    ANA.__obs = new ResizeObserver(() => anaSyncFrames());
    ANA.__obs.observe(slot);
    ANA.__ro = slot;
  } else if (!slot && ANA.__obs) {
    ANA.__obs.disconnect(); ANA.__obs = null; ANA.__ro = null;
  }
}


function anaResync() {
  anaSyncFrames();
  requestAnimationFrame(anaSyncFrames);
}
window.addEventListener('resize', anaResync);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', anaResync);
}

/* render() 뒤에 위치를 맞춘다. 화면을 다시 그려도 프레임은 그대로 살아 있고
   좌표만 새 배치에 맞춰진다. */
render = (function (base) {
  return function () {
    base.apply(this, arguments);
    if (S.page === 'analytics') {
      const slot = $('.ana-frame-slot');
      if (slot) {
        const d = anaDash(Number(slot.dataset.dash)) || anaDash(slot.dataset.dash);
        anaFrameFor(slot.dataset.dash, d && d.name);
      }
    }
    anaSyncFrames();
  };
})(render);
