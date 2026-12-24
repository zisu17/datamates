/* ── b01 — ── b01 — 앱 셸 · 라우팅 ── (index.html 블록에서 기계적 추출, 동작 불변) */

/* ============================================================
   앱 셸 · 라우팅
   ============================================================ */
function go(page, arg) {
  // 다른 파이프라인으로 옮기면 보던 스크롤 위치는 무의미하다
  if (page === 'pipeline' && arg && arg !== S.pipe) S.pipeScroll = null;

  if (page === 'catalog' || (page === 'modeling' && arg)) {

    /* 관계도를 먼저 채우고 나서 «있는가» 를 본다.
       seedCanvas 는 첫 호출에 카탈로그 전체를 올리는데, 그 전에 물어보면 항상
       «없다» 가 나와 addNodeFromCatalog 가 상류까지 다시 올리려 든다. 그러면
       이미 올라온 카드마다 «이미 캔버스에 있습니다» 토스트가 한 줌씩 뜬다 —
       화면 이동은 조용해야 한다. */
    if (arg && byId(arg)) {
      seedCanvas();
      if (!nodeAt(arg)) addNodeFromCatalog(arg);
      S.sel = arg; if (S.mView !== 'def') S.mTab = '기본 정보';   // 'def' 는 부른 쪽이 탭을 골랐다는 뜻(b17)
    }
    page = 'modeling'; arg = null;
  } else if (page === 'settings') { settingsModal(); return; }
  else if (page === 'quality' && arg) {
    /* 품질 화면의 인자는 두 가지 모양으로 들어온다.
         dbt 테스트 id  — 데이터 모델 화면의 품질 규칙 탭, 홈 알림이 준다
         묶음 규칙 id   — 주소(#/quality/R-1234)가 준다
       둘 다 «그 규칙의 상세를 열어라» 는 뜻이다. dbt 테스트 id 로 들어오면
       그 테스트가 속한 묶음을 찾아 열고, 그 테스트를 오류 행의 기본 대상으로
       잡아 둔다(qOpenRule). */
    if (ruleById(arg)) qOpenRule(arg);
    else if (qGroupOf(arg)) { S.qSel = arg; S.qView = 'detail'; S.qDTab = '적용 대상'; }
  }
  if (page === 'pipeline' && !arg) S.pipeNode = null;

  const r = R();
  if (!r.menus.includes(page)) { toast('이 역할에서는 사용할 수 없는 화면입니다.', 'warn'); return; }
  if (S.mView === 'list' && (page !== 'modeling' || arg)) S.mView = 'graph';
  if (S.page === 'analytics' && page !== 'analytics') S.anaView = '';
  S.page = page;
  if (page === 'pipeline') S.pipe = arg || null;
  if (page === 'quality') S.quality = arg || null;
  render();
}

/* 다시 그려도 목록과 상세가 보던 자리에 남는다. [찾는 법, 무엇을 보고 있는가] — 보는 것이 같을 때만 되돌린다
   (다른 모델을 고르거나 탭을 바꾸면 처음부터 본다). */
const KEEP_SCROLL = [
  ['#mList', () => S.page],
  ['#plList', () => S.page],
  ['.dock-scroll', () => [S.page, S.sel, S.dockTab, S.openPipe, S.pipeNodeK, S.pipeTab, S.plSel, S.plDockTab].join('|')],
];
let listSel = null;      // 카탈로그에서 마지막으로 보이게 한 모델
function render() {
  $$('.menu,.lin-tx').forEach(x => x.remove());   // 떠 있는 드롭다운은 앵커를 잃으므로 렌더마다 정리
  const r = R();
  if (!r.menus.includes(S.page)) S.page = 'home';
  const app = $('#app');
  const t = widthTier();
  app.classList.toggle('nar', t.nar);
  app.classList.toggle('xnar', t.xnar);
  markService();
  disposeMetricChart();
  const kept = KEEP_SCROLL.map(([q]) => { const e = $(q, app); return e && e.scrollTop ? [e.scrollTop, e.__sig] : null; });
  app.innerHTML = '';
  app.classList.toggle('on-home', S.page === 'home');
  app.classList.toggle('lp-float', S.page !== 'home' && !pinned());
  app.appendChild(rail());
  const shell = el('<div class="shell"></div>');
  shell.appendChild(sidebar());
  const main = el('<div class="main"></div>');
  main.appendChild(pageView());
  shell.appendChild(main);
  app.appendChild(shell);
  if (S.page === 'modeling') afterModelingRender();
  fixTerms(app);          // 화면 용어 통일(데이터 모델링→데이터 모델 등)은 항상 마지막 DOM 에

  window.studio?.attach($('#tableExplorer', app));

  // 파이프라인 목록의 고정폭을 카탈로그와 같은 값으로
  if (S.page === 'pipeline') {
    const l = $('#app .mod-l');
    if (l && !l.classList.contains('closed')) l.style.width = S.leftW + 'px';
  }
  // 화면별 배경 층 — 계보·파이프라인·수집은 헤더/캔버스가 회색 층을 쓴다
  app.classList.toggle('lin-view', S.page === 'modeling' && S.mView === 'graph');
  app.classList.toggle('pipe-view', S.page === 'pipeline' || S.page === 'ingest');
  // 다시 그린 캔버스에 보던 위치를 되돌린다 (DOM 에 붙은 뒤라야 한다)
  KEEP_SCROLL.forEach(([q, sig], i) => {
    const e = $(q, app);
    if (!e) return;
    e.__sig = sig();
    if (kept[i] && kept[i][1] === e.__sig) e.scrollTop = kept[i][0];
  });
  /* 맵에서 고른 모델이 카탈로그에서 가려져 있으면 보이는 데까지만 옮긴다. 고른 것이 바뀔 때 한 번만 —
     그 뒤에 목록을 직접 내린 것은 건드리지 않는다. */
  const list = $('#mList', app), row = list && S.sel !== listSel && $('.tg-r.i.on', list);
  if (list) listSel = S.sel;
  if (row) {
    const a = list.getBoundingClientRect(), b = row.getBoundingClientRect();
    if (b.top < a.top) list.scrollTop -= a.top - b.top + 8;
    else if (b.bottom > a.bottom) list.scrollTop += b.bottom - a.bottom + 8;
  }
  $$('.cv').forEach(c => c.cv.restore());
}

/* 좁은 화면에서는 좌우 패널을 접어 캔버스를 확보한다 */
function applyTierDefaults() {
  S.leftOpen = true;                    // 상세 사이드바는 접지 않는다 — 고정하지 않은 서비스에서는 화면 위에 뜬다(pinned)
  S.rightOpen = !widthTier().xnar;      // 좁으면 오른쪽 상세는 오버레이로 열린다
  S.mPanelOpen = true;
}
/* 캔버스 폭이 부족하면 보조 버튼을 더보기로 넘긴다 */

function barBudget() {
  const left = pinned() ? S.leftW : 0;
  return appW() - left;
}

/* 창 크기가 바뀌면 폭 단계와 연결선 위치를 다시 맞춘다 */
let _rzT = null;
window.addEventListener('resize', () => {
  clearTimeout(_rzT);
  _rzT = setTimeout(() => {
    const app = $('#app'); if (!app) return;
    const t = widthTier();
    const sig = (t.xnar ? 'x' : t.nar ? 'n' : appW() < 1340 ? 'm' : 'w');
    app.classList.toggle('nar', t.nar);
    app.classList.toggle('xnar', t.xnar);
    if (sig !== window.__tier) { window.__tier = sig; applyTierDefaults(); render(); return; }
    if (S.page === 'modeling') { render(); }
  }, 90);
});

/* 지금 서비스의 색·탭 제목·파비콘. 색은 <html data-service> 하나로 바뀐다(ds/tokens.css) —
   창·메뉴·토스트가 #app 밖(body)에 붙으므로 #app 이 아니라 html 에 건다. */
function markService() {
  const root = document.documentElement, id = S.page === 'home' ? '' : S.page;
  if (root.dataset.service === id) return;
  root.dataset.service = id;
  const m = MENUS.find(x => x.id === id);
  root.style.setProperty('--svc-n', JSON.stringify(m ? m.label : ''));      // 왼쪽 칸 맨 위의 서비스 이름(app.css)
  document.title = m ? `${m.label} · datamates` : 'datamates';
  const mark = $('#' + (id ? 'svc-' + id : 'dm-mark')), icon = $('link[rel="icon"]');
  if (mark && icon) icon.href = 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${mark.innerHTML}</svg>`);
}

/* 앱 틀 — 맥 창에는 제목줄이 없고 창 단추가 화면 왼쪽 위에 얹힌다. 서비스 화면에는 왼쪽 아이콘 줄이,
   홈에는 위쪽 한 줄이 붙는다. 도움말·알림·환경 설정은 어느 쪽에서나 여기 있다(환경 설정은 맥 메뉴의 ⌘, 로도 열린다). */
const RAIL_N = { ingest: '수집', modeling: '모델', pipeline: '파이프라인', quality: '품질', analytics: '분석', metadata: '시맨틱' };
function rail() {
  const home = S.page === 'home';
  const nNoti = NOTIS.filter(n => n.k === 'err' || n.k === 'warn').length;
  const t = el(`<header class="rail">
    ${home ? '' : `<button class="rail-h" title="홈으로" aria-label="홈으로"><svg width="34" height="34" viewBox="0 0 64 64"
      aria-hidden="true"><use href="#dm-mark"/></svg></button>
    <nav class="rail-g" aria-label="서비스">${MENUS.filter(m => m.id !== 'home' && R().menus.includes(m.id)).map(m =>
      `<button data-svc="${m.id}" title="${esc(m.label)}" aria-label="${esc(m.label)}" ${S.page === m.id ? 'aria-current="page"' : ''}>${
        svcIcon(m.id, 38)}<span>${RAIL_N[m.id]}</span></button>`).join('')}</nav>`}
    <div class="rail-b"><button class="iconbtn" id="btnHelp" title="도움말" aria-label="도움말" aria-expanded="false">${ic('help')}</button>
    <button class="iconbtn" id="btnNoti" title="알림" aria-label="알림${nNoti ? ` ${nNoti}건` : ''}" aria-expanded="false">${ic('bell')}${
      /* 개수는 볼 알림(실패·주의)이 있을 때만 — 늘 떠 있으면 «알림 있음» 을 알릴 수 없다 */
      nNoti ? `<span class="dot-n">${nNoti}</span>` : ''}</button>
    <button class="iconbtn" id="btnSet" title="환경 설정" aria-label="환경 설정">${ic('set')}</button></div>
  </header>`);
  if (!home) $('.rail-h', t).onclick = () => go('home');
  $$('[data-svc]', t).forEach(b => b.onclick = () => { if (S.page !== b.dataset.svc) go(b.dataset.svc); });
  $('#btnHelp', t).onclick = (e) => openHelp(e.currentTarget);
  $('#btnNoti', t).onclick = (e) => notiPop(e.currentTarget);
  $('#btnSet', t).onclick = () => { hpopClose(); settingsModal(); };
  return t;
}

/* 창 끌기 — 제목줄이 없으니 맨 위 58px(위쪽 띠 10 + 첫 줄 48)의 빈 곳을 잡고 창을 옮긴다. 두 번 누르면 확대다.
   실제로 옮기는 일은 맥이 한다(desktop/app.py). 브라우저로 열면 아무 일도 없다. */
document.addEventListener('mousedown', (e) => {
  const api = window.pywebview && window.pywebview.api;
  if (!api || !api.drag || e.button || e.clientY >= 58) return;
  if (e.target.closest('button,a,input,select,textarea,label,[draggable="true"],.scrim,.hpop,.menu')) return;
  if (!['auto', 'default'].includes(getComputedStyle(e.target).cursor)) return;      // 누를 수 있는 것 · 폭 조절 · 지도
  if (e.detail > 1) api.zoom(); else api.drag();
});

/* 앱 틀에서 여는 상자(도움말 · 알림) — 한 번에 하나만 열린다. 같은 버튼을 다시 누르거나, 바깥을 누르거나,
   Esc 를 누르면 닫힌다. 이미 열려 있던 버튼이면 닫고 null 을 돌려준다. */
function hpopClose() {
  $$('.hpop').forEach(x => x.remove());
  $$('.rail [aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
}
function hpop(btn, cls, html) {
  const again = btn.getAttribute('aria-expanded') === 'true';
  hpopClose();
  if (again) return null;
  const p = el(`<div class="hpop ${cls}">${html}</div>`);
  $('.rail').appendChild(p);
  btn.setAttribute('aria-expanded', 'true');
  return p;
}
document.addEventListener('mousedown', (e) => {
  if ($('.hpop') && !e.target.closest('.hpop, .rail [aria-expanded="true"]')) hpopClose();
});
document.addEventListener('keydown', (e) => {
  const b = e.key === 'Escape' && $('.rail [aria-expanded="true"]');
  if (b) { hpopClose(); b.focus(); }
});

/* 서비스 메뉴(왼쪽) — 수집 · 품질 · 분석 · 데이터 시맨틱이 함께 쓴다.
   act {label, go} 는 그 서비스에서 가장 자주 하는 일, groups 는 [묶음 이름, [{label, icon, n, on, go}]].
   모델·파이프라인의 왼쪽 목록과 함께 «상세 사이드바»(.lpane)다 — 고정하거나 띄운다(pinBtn). */
function svcNav(act, groups) {
  const nav = el(`<nav class="svc-nav lpane" aria-label="서비스 메뉴"></nav>`);
  if (act) {
    const b = el(`<button class="svc-act" title="${esc(act.label)}">${ic('plus')}<span>${esc(act.label)}</span></button>`);
    b.onclick = act.go;
    nav.appendChild(b);
  }
  groups.forEach(([name, items]) => {
    const g = el(`<div class="svc-g"><span>${esc(name)}</span></div>`);
    items.forEach(it => {
      const b = el(`<button class="svc-n" title="${esc(it.label)}" ${it.on ? 'aria-current="page"' : ''}>${ic(it.icon)}
        <span>${esc(it.label)}</span>${it.todo ? `<em class="todo">${it.todo}</em>` : it.n == null ? '' : `<em>${it.n}</em>`}</button>`);
      b.onclick = it.go;
      g.appendChild(b);
    });
    nav.appendChild(g);
  });
  nav.appendChild(pinBtn());
  return nav;
}
/* 상세 사이드바(.lpane) 고정 — 서비스마다 따로 기억한다. 고정하지 않은 서비스에서는 아이콘 줄만 보이고,
   아이콘 줄에 마우스를 가져가면 사이드바가 화면 위로 나온다(app.css lp-float). ⌘\ 로도 바꾼다. */
const PIN = (() => { try { return JSON.parse(localStorage.getItem('datamates.pin')) || {}; } catch (e) { return {}; } })();
const pinned = () => !!PIN[S.page];
function lpPin(on) {
  PIN[S.page] = on;
  try { localStorage.setItem('datamates.pin', JSON.stringify(PIN)); } catch (e) { /* 기억하지 못해도 이번에는 된다 */ }
  render();
}
function pinBtn() {
  const on = pinned(), t = on ? '고정 해제' : '고정';
  const b = el(`<button class="iconbtn lp-pin" title="${t}  ⌘\\" aria-label="상세 사이드바 ${t}" aria-pressed="${on}">${ic('pin')}</button>`);
  b.onclick = () => lpPin(!on);
  return b;
}
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === '\\' && S.page !== 'home') { e.preventDefault(); lpPin(!pinned()); }
});

/* 띄운 사이드바를 보일지 — 아이콘 줄의 서비스 아이콘 구역이나 사이드바 위에 마우스가 있는 동안이다.
   다시 그려도(render) 이어지도록 요소가 아니라 좌표로 본다. 스치기만 해도 튀어나오지 않게 조금 기다렸다 열고,
   나갈 때도 잠깐 기다린다. 메뉴가 떠 있거나 사이드바 안에서 글자를 치는 동안에는 닫지 않는다. */
let lpWant = false, lpT = null;
function lpSet(on, ms) {
  if (on === lpWant) return;
  lpWant = on;
  clearTimeout(lpT);
  lpT = setTimeout(function go() {
    const app = $('#app'), pane = $('.lpane'), f = document.activeElement;
    if (!on && ($('.menu,.tg-pop') || (pane && pane.contains(f) && f.matches('input,textarea')))) { lpT = setTimeout(go, 400); return; }
    app.classList.toggle('lp-peek', on);
  }, ms);
}
document.addEventListener('mousemove', (e) => {
  const app = $('#app');
  if (e.buttons || !app.classList.contains('lp-float') || app.classList.contains('lp-hold')) return;      // 끄는 중 · 도움말이 잡고 있는 중
  const pane = $('.lpane', app), foot = $('.rail-b', app);
  const rail = e.clientX < 88 && e.clientY > 48 && (!foot || e.clientY < foot.getBoundingClientRect().top);
  const over = rail || (app.classList.contains('lp-peek') && pane && e.clientX >= 88 && e.clientX < pane.getBoundingClientRect().right + 12);
  lpSet(!!over, over ? 120 : 260);
});
document.documentElement.addEventListener('mouseleave', () => lpSet(false, 260));

function sidebar() { return el('<nav class="side" aria-hidden="true"></nav>'); }

function pageView() {
  switch (S.page) {
    case 'home': return pageHome();
    case 'ingest': return pageIngest();
    case 'modeling': return pageModeling();

    case 'pipeline': return pagePipeline();
    case 'quality': return pageQuality();
    case 'metadata': return pageMetadata();
    /* 분석은 b53.js 가 정의한다 — 파일이 없으면 메뉴도 없으므로 여기 오지 않는다 */
    case 'analytics': return pageAnalytics();
  }
}

function modal(html, opts) {
  const scrim = el(`<div class="scrim"></div>`);
  const m = el(`<div class="modal ${opts && opts.sm ? 'sm' : ''}">${html}</div>`);
  scrim.appendChild(m);

  // 바깥을 눌러 닫기 — click 이 아니라 누른 곳과 놓은 곳을 함께 본다.
  // click 의 타깃은 mousedown 과 mouseup 의 «공통 조상» 이라, 입력칸에서 글자를
  // 끌어 선택하다 스크림 위에서 손을 떼면 타깃이 스크림이 된다. click 만 보면
  // 그 순간 창이 닫혀 작성하던 내용이 통째로 날아간다.
  let downOnScrim = false;
  scrim.onmousedown = (e) => { downOnScrim = e.target === scrim; };
  scrim.onmouseup = (e) => {
    const bg = downOnScrim && e.target === scrim;
    downOnScrim = false;
    if (!bg) return;
    scrim.remove();
    if (opts && opts.onBackdrop) opts.onBackdrop();
  };

  document.body.appendChild(scrim);
  $$('[data-close]', m).forEach(b => b.onclick = () => scrim.remove());
  fixTerms(scrim);
  return { scrim, m, close: () => scrim.remove() };
}

function notiPop(btn) {
  const p = hpop(btn, 'noti', `<div class="hpop-h">알림</div>${NOTIS.map((n, i) => `<button class="hpop-i" data-n="${i}">
    <span style="color:var(--${{ err: 'err', warn: 'warn', info: 'info' }[n.k] || 'ok'})">${
      ic({ err: 'xc', warn: 'alert', info: 'clock' }[n.k] || 'checkc')}</span>
    <span class="col f1"><span style="font-weight:var(--fw-med)">${esc(n.t)}</span><span class="t11 mut">${esc(n.d)}</span></span>
    ${ic14('chev', 'fnt')}</button>`).join('')}`);
  if (p) $$('[data-n]', p).forEach(b => b.onclick = () => { const n = NOTIS[+b.dataset.n]; hpopClose(); go(n.go[0], n.go[1]); });
}

/* ============================================================
   1. 홈
   ============================================================ */
function kpi(label, val, sub, tone, onclick) {
  const c = el(`<div class="kpi ${onclick ? 'act' : ''}">
    <span class="kpi-l">${esc(label)}</span>
    <span class="kpi-v" ${tone ? `style="color:var(--${tone})"` : ''}>${esc(val)}</span>
    <span class="kpi-s">${esc(sub)}</span></div>`);
  if (onclick) c.onclick = onclick;
  return c;
}
function pipeBadge(s) {
  if (s === 'ok') return `<span class="bdg ok">${ic14('checkc')}성공</span>`;
  if (s === 'run') return `<span class="bdg info">${ic14('clock')}실행 중</span>`;
  if (s === 'err') return `<span class="bdg err">${ic14('xc')}실패</span>`;
  return `<span class="bdg wait">대기</span>`;
}
