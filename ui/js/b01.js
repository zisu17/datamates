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
  S.page = page;
  if (page === 'pipeline') S.pipe = arg || null;
  if (page === 'quality') S.quality = arg || null;
  render();
}

function render() {
  $$('.menu,.lin-tx').forEach(x => x.remove());   // 떠 있는 드롭다운은 앵커를 잃으므로 렌더마다 정리
  const r = R();
  if (!r.menus.includes(S.page)) S.page = 'home';
  const app = $('#app');
  const t = widthTier();
  app.classList.toggle('nar', t.nar);
  app.classList.toggle('xnar', t.xnar);
  markService();
  app.innerHTML = '';
  app.appendChild(topbar());
  const shell = el('<div class="shell"></div>');
  shell.appendChild(sidebar());
  const main = el('<div class="main"></div>');
  main.appendChild(pageView());
  shell.appendChild(main);
  app.appendChild(shell);
  if (S.page === 'modeling') afterModelingRender();
  fixTerms(app);          // 화면 용어 통일(데이터 모델링→데이터 모델 등)은 항상 마지막 DOM 에

  // 파이프라인 목록의 고정폭을 카탈로그와 같은 값으로
  if (S.page === 'pipeline') {
    const l = $('#app .mod-l');
    if (l && !l.classList.contains('closed')) l.style.width = S.leftW + 'px';
  }
  // 화면별 배경 층 — 계보·파이프라인·수집은 헤더/캔버스가 회색 층을 쓴다
  app.classList.toggle('lin-view', S.page === 'modeling' && S.mView === 'graph');
  app.classList.toggle('pipe-view', S.page === 'pipeline' || S.page === 'ingest');
  // 다시 그린 캔버스에 보던 위치를 되돌린다 (DOM 에 붙은 뒤라야 한다)
  $$('.cv').forEach(c => c.cv.restore());
  if (S.page === 'modeling') linReveal();
}

/* 좁은 화면에서는 좌우 패널을 접어 캔버스를 확보한다 */
function applyTierDefaults() {
  const w = window.innerWidth, t = widthTier();
  if (t.xnar) { S.leftOpen = false; S.rightOpen = false; }      // 상세는 오버레이로 열림
  else if (w < 1340) { S.leftOpen = false; S.rightOpen = true; } // 데이터 목록은 필요할 때 펼침
  else { S.leftOpen = true; S.rightOpen = true; }
  S.mPanelOpen = true;
}
/* 캔버스 폭이 부족하면 보조 버튼을 더보기로 넘긴다 */

function barBudget() {
  const left = S.leftOpen ? S.leftW : 52;
  return window.innerWidth - left;
}

/* 창 크기가 바뀌면 폭 단계와 연결선 위치를 다시 맞춘다 */
let _rzT = null;
window.addEventListener('resize', () => {
  clearTimeout(_rzT);
  _rzT = setTimeout(() => {
    const app = $('#app'); if (!app) return;
    const t = widthTier();
    const sig = (t.xnar ? 'x' : t.nar ? 'n' : window.innerWidth < 1340 ? 'm' : 'w');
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
  document.title = m ? `${m.label} · DATA MATES` : 'DATA MATES';
  const mark = $('#' + (id ? 'svc-' + id : 'dm-mark')), icon = $('link[rel="icon"]');
  if (mark && icon) icon.href = 'data:image/svg+xml,' + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${mark.innerHTML}</svg>`);
}

/* 전역 머리줄 — 여섯 서비스가 같은 띠를 쓴다. 왼쪽 격자 버튼이 서비스를 옮기는 통로이고,
   그 옆에 지금 서비스의 아이콘과 이름이 온다. 워드마크는 어디서나 홈으로 간다. */
function topbar() {
  const cur = MENUS.find(m => m.id === S.page && m.id !== 'home');
  const nNoti = NOTIS.filter(n => n.k === 'err' || n.k === 'warn').length;
  const t = el(`<header class="top">
    <button class="iconbtn" id="btnApps" title="서비스 전환" aria-label="서비스 전환" aria-expanded="false">${ic('grid')}</button>
    ${cur ? `<div class="top-id">${svcIcon(cur.id, 36)}<span class="top-n">${esc(cur.label)}</span><i></i>
      <button id="brandHome" title="홈으로" aria-label="홈으로">${wordmark('sm')}</button></div>`
    : `<button class="brand" id="brandHome" aria-label="DATA MATES 홈"><svg class="brand-m" viewBox="0 0 64 64"
      aria-hidden="true"><use href="#dm-mark"/></svg>${wordmark()}</button>`}
    ${TENANTS.length > 1 ? `<span class="top-ds" title="데이터셋">${ic14('db')}<span class="trunc">${
      esc((TENANTS.find(x => x.catalog === CATALOG) || {}).name || CATALOG)}</span></span>` : ''}
    <button class="iconbtn sp" id="btnHelp" title="도움말" aria-label="도움말" aria-expanded="false">${ic('help')}</button>
    <button class="iconbtn" id="btnNoti" title="알림" aria-label="알림${nNoti ? ` ${nNoti}건` : ''}" aria-expanded="false">${ic('bell')}${
      /* 개수는 볼 알림(실패·주의)이 있을 때만 — 늘 떠 있으면 «알림 있음» 을 알릴 수 없다 */
      nNoti ? `<span class="dot-n">${nNoti}</span>` : ''}</button>
    <button class="iconbtn" id="btnMe" title="계정" aria-label="계정" aria-expanded="false"><span class="top-acc">${ic('user')}</span></button>
  </header>`);
  $('#brandHome', t).onclick = () => { if (S.page !== 'home') go('home'); };
  $('#btnApps', t).onclick = (e) => appsPop(e.currentTarget);
  $('#btnHelp', t).onclick = (e) => openHelp(e.currentTarget);
  $('#btnNoti', t).onclick = (e) => notiPop(e.currentTarget);
  $('#btnMe', t).onclick = (e) => {
    const p = hpop(e.currentTarget, 'me', `<button class="hpop-m">${ic('set')}환경 설정</button>`);
    if (p) $('button', p).onclick = () => { hpopClose(); settingsModal(); };
  };
  return t;
}

/* 머리줄에서 여는 상자 — 한 번에 하나만 열린다. 같은 버튼을 다시 누르거나, 바깥을 누르거나,
   Esc 를 누르면 닫힌다. 이미 열려 있던 버튼이면 닫고 null 을 돌려준다. */
function hpopClose() {
  $$('.hpop').forEach(x => x.remove());
  $$('.top [aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
}
function hpop(btn, cls, html) {
  const again = btn.getAttribute('aria-expanded') === 'true';
  hpopClose();
  if (again) return null;
  const p = el(`<div class="hpop ${cls}">${html}</div>`);
  $('.top').appendChild(p);
  btn.setAttribute('aria-expanded', 'true');
  return p;
}
document.addEventListener('mousedown', (e) => {
  if ($('.hpop') && !e.target.closest('.hpop, .top [aria-expanded="true"]')) hpopClose();
});
document.addEventListener('keydown', (e) => {
  const b = e.key === 'Escape' && $('.top [aria-expanded="true"]');
  if (b) { hpopClose(); b.focus(); }
});

function appsPop(btn) {
  const p = hpop(btn, 'apps', `<button class="apps-h" title="홈으로"><svg width="20" height="20" viewBox="0 0 64 64"
      aria-hidden="true"><use href="#dm-mark"/></svg>${wordmark('md')}</button>
    <nav class="apps-g" aria-label="서비스">${MENUS.filter(m => m.id !== 'home' && R().menus.includes(m.id)).map(m =>
      `<button class="apps-i" data-svc="${m.id}" ${S.page === m.id ? 'aria-current="page"' : ''}>${svcIcon(m.id, 56)}${esc(m.label)}</button>`).join('')}</nav>`);
  if (!p) return;
  $('.apps-h', p).onclick = () => go('home');
  $$('[data-svc]', p).forEach(b => b.onclick = () => { if (S.page === b.dataset.svc) hpopClose(); else go(b.dataset.svc); });
}

/* 서비스 메뉴(왼쪽) — 수집 · 품질 · 분석 · 메타 관리가 함께 쓴다.
   act {label, go} 는 그 서비스에서 가장 자주 하는 일, groups 는 [묶음 이름, [{label, icon, n, on, go}]].
   접기 상태(S.leftOpen)는 모델·파이프라인의 왼쪽 목록과 같이 움직인다. */
function svcNav(act, groups) {
  const open = S.leftOpen;
  const nav = el(`<nav class="svc-nav ${open ? '' : 'closed'}" aria-label="서비스 메뉴"></nav>`);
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
  nav.appendChild(foldBtn('leftOpen'));
  return nav;
}
/* 왼쪽 메뉴·목록 접기 — key 는 펼침 여부를 담는 S 의 이름 */
function foldBtn(key) {
  const t = S[key] ? '왼쪽 접기' : '왼쪽 펼치기';
  const f = el(`<button class="iconbtn svc-fold" title="${t}" aria-label="${t}">${ic(S[key] ? 'chevll' : 'chevrr')}</button>`);
  f.onclick = () => { S[key] = !S[key]; render(); };
  return f;
}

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
