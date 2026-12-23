
(function () {

  /* ============================================================
     1. 공통 조각
     ============================================================ */


  const STAGE = {
    ingest:    { label: 'INGEST',    word: '수집' },
    transform: { label: 'TRANSFORM', word: '가공' },
  };
  const stageOf = (n) => (n.kind === 'ingest' ? STAGE.ingest : STAGE.transform);
  /* 예약이 꺼져 아직 돈 적 없는 항목 — 상태 색을 쓰면 «곧 돌 것» 처럼 읽힌다 */
  const OFF = 'var(--w-border-strong)';

  const TONE = {
    ok:   { label: '성공',    fg: 'var(--w-success)', bg: 'var(--w-success-soft)', dot: 'var(--w-success-dot)' },
    err:  { label: '실패',    fg: 'var(--w-danger)',  bg: 'var(--w-danger-soft)',  dot: 'var(--w-danger-dot)' },
    run:  { label: '실행 중', fg: 'var(--w-info)',    bg: 'var(--w-info-soft)',    dot: 'var(--w-info-dot)' },
    wait: { label: '대기',    fg: 'var(--w-text-2)',  bg: 'var(--w-hover)',        dot: 'var(--w-text-3)' },
  };
  const tone = (st) => TONE[st] || TONE.wait;
  const plDot = (st, off) => `<span class="pl-dot" style="background:${off && st === 'wait' ? OFF : tone(st).dot}"></span>`;
  const plBadge = (st) => {
    const t = tone(st);
    return `<span class="wc-badge" style="background:${t.bg};color:${t.fg}">`
      + `<span class="wc-badge__dot"></span>${t.label}</span>`;
  };

  /* 고른 것의 앞(up) 또는 뒤(down)에 이어진 모두. 한 단계만 보면 «이것이 결국 무엇을
     멈추게 하나» 가 보이지 않으므로 간선을 끝까지 따라간다. */
  function plReach(edges, sel, dir) {
    const out = new Set(), q = sel ? [sel] : [];
    while (q.length) {
      const cur = q.shift();
      edges.forEach(e => {
        const [a, b] = dir === 'up' ? [e.to, e.from] : [e.from, e.to];
        if (a === cur && b !== sel && !out.has(b)) { out.add(b); q.push(b); }
      });
    }
    return out;
  }
  /* 한 상자로 들어오는 선이 한 점에 겹치지 않게 세로로 조금씩 벌린다 */
  function plInY(edges, e, yOf, h) {
    const ins = edges.filter(x => x.to === e.to).sort((a, b) => yOf(a.from) - yOf(b.from));
    return (ins.indexOf(e) - (ins.length - 1) / 2) * Math.min(5, (h - 16) / ins.length);
  }
  const plRel = (t) => (t ? `<span class="pl-rel">${t}</span>` : '');

  /* 최근 실행 — 수집과 가공이 필드 이름을 달리 준다(/pipelines/flow).
       수집 : state · start · end · seconds
       가공 : status · startedAt · endedAt
     여기서 한 모양으로 흡수한다. 두 갈래를 화면 곳곳에서 각각 보면 언젠가 한쪽만
     고쳐져 같은 실행이 자리마다 다르게 보인다. */
  const plSpan = (a, b) => {
    if (!a || !b) return null;
    const s = (new Date(b) - new Date(a)) / 1000;
    return isFinite(s) && s >= 0 ? s : null;
  };
  function plLast(n) {
    const r = n && n.latestRun;
    if (!r) return null;
    const start = r.startedAt || r.start || null;
    const end = r.endedAt || r.end || null;
    return { at: end || start, sec: r.seconds != null ? r.seconds : plSpan(start, end) };
  }

  /* 상자 오른쪽에 붙는 «지금 어떤가» 한 조각. 오늘이면 시각만, 아니면 날짜까지 적는다.
     초까지 있는 전체 시각은 상자의 title 과 아래 상세가 보여준다. */
  function plWhen(n, st) {
    if (st === 'run') return { text: '실행 중', tone: 'var(--w-info)' };
    const l = plLast(n);
    if (n.paused && !l) return { text: '예약 꺼짐', tone: 'var(--w-text-3)' };
    if (!l || !l.at) return { text: '실행 이력 없음', tone: 'var(--w-text-3)' };
    const at = fmtDT(l.at), when = at.slice(0, 10) === fmtDT(new Date()).slice(0, 10) ? at.slice(11, 16) : at.slice(5, 16);
    if (st === 'err') return { text: when + ' · 실패', tone: 'var(--w-danger)' };
    return { text: when + (l.sec != null ? ' · ' + durLabel(l.sec) : ''), tone: 'var(--w-text-3)' };
  }

  /* 카드 가운데 줄 — 이 항목이 만드는 것. 수집은 적재할 테이블, 가공은 모델 수. */
  const plWhat = (n) => (n.kind === 'ingest' ? (n.phys || '') : `모델 ${n.modelCount || 0}개`);

  /* 실행 방식 한 줄 */
  function plTrigger(n) {
    if (n.paused) return '예약 꺼짐';
    const nx = nextRunLabel(n.nextRun);
    const base = n.kind === 'ingest'
      ? (n.freq || '수동 실행')
      : (TRIG_LABEL[n.triggerType] || n.freq || '수동 실행');
    return nx ? `${base} · ${nx}` : base;
  }

  /* 저장 위치 칩. 누르면 그 데이터를 데이터 모델에서 연다 — 원본의 ↗ 가 그 뜻이다. */
  function plChip(text, goId) {
    const c = el(`<button class="pl-chip" type="button" title="${esc(text)}">`
      + `<span class="mono trunc">${esc(text)}</span>${ic14('ext', 'fnt')}</button>`);
    if (goId && byId(goId)) c.onclick = () => go('modeling', goId);
    else c.disabled = true;
    return c;
  }

  function plBtn(label, kind, icon, onclick, o) {
    const b = el(`<button type="button" class="wc-btn wc-btn--${kind} wc-btn--${(o && o.size) || 'sm'}"`
      + `${o && o.title ? ` title="${esc(o.title)}"` : ''}>`
      + `${icon ? ic14(icon) : ''}<span>${esc(label)}</span></button>`);
    if (o && o.off) { b.disabled = true; return b; }
    if (onclick) b.onclick = onclick;
    return b;
  }

  /* 접힌 탭 줄 — 원본의 «실행 정보 / 알림 N / 연결» 처럼 밑줄로 현재를 표시한다.
     items = [{key, label, badge, badgeTone}] */
  function plTabs(items, cur, pick) {
    const row = el('<div class="pl-tabs"></div>');
    items.forEach(it => {
      const b = el(`<button type="button" class="pl-tab ${it.key === cur ? 'on' : ''}">`
        + esc(it.label)
        + (it.badge != null ? `<span class="pl-tab-b" style="color:${it.badgeTone || 'var(--w-text-3)'}">${esc(it.badge)}</span>` : '')
        + '</button>');
      b.onclick = () => pick(it.key);
      row.appendChild(b);
    });
    return row;
  }

  /* ── 독의 틀 — 접기 · 높이 · 그립 · 자동 맞춤 ────────────────────
     b35 의 pipeDockChrome 과 같은 규칙이지만, 이 화면의 독은 탭 줄 위에 «무엇을
     보고 있는가» 줄(.dk-head)이 하나 더 있다. 그쪽 함수는 그 높이를 세지 않아
     자동 맞춤이 늘 머리 높이만큼 모자랐다(내용이 잘려 보였다). 여기서 다시 쓴다 —
     상태(S.pdockH · S.pdockMin · S.pdockUser)와 한계(dockMaxH)는 그대로 공유한다. */
  function plChrome(p) {
    p.classList.toggle('min', S.pdockMin);
    const tabs = $('.dock-h', p);
    if (tabs) {
      const t = el(`<button class="iconbtn sp" title="${S.pdockMin ? '상세 펼치기' : '상세 접기'}">`
        + ic14(S.pdockMin ? 'chev' : 'chevd') + '</button>');
      t.onclick = () => { S.pdockMin = !S.pdockMin; render(); };
      tabs.appendChild(t);
    }
    const grip = $('.grip-h', p);
    if (S.pdockMin) { if (grip) grip.remove(); p.style.height = ''; return p; }

    /* 첫 진입 높이는 데이터 맵과 같은 규칙을 쓴다(dockInitH — b09).
       두 화면이 각자 상수를 들고 있으면 화면을 옮길 때마다 상세가 위아래로
       튄다. 사용자가 그립으로 조절하면 그 값(S.pdockH)이 이긴다. */
    p.style.height = Math.min(S.pdockH || dockInitH(), dockMaxH(p)) + 'px';
    if (grip) grip.onmousedown = (ev) => {
      ev.preventDefault(); grip.classList.add('on');
      const prev = p.style.transition; p.style.transition = 'none';
      S.pdockUser = true;
      const move = (e) => {
        const r = p.getBoundingClientRect();
        S.pdockH = Math.max(PDOCK_MIN, Math.min(dockMaxH(p), r.bottom - e.clientY));
        p.style.height = S.pdockH + 'px';
      };
      const up = () => {
        grip.classList.remove('on'); p.style.transition = prev;
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        render();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    };

    if (!S.pdockUser) {
      const fit = () => {
        if (S.page !== 'pipeline' || S.pdockUser || S.pdockMin) return;
        const dock = $('.pl-dock');
        if (!dock || !dock.parentElement) return;
        const hd = $('.dk-head', dock), tb = $('.dock-h', dock), bd = $('.dock-b', dock);
        if (!bd || !tb || !bd.scrollHeight) return;
        const cs = getComputedStyle(bd);
        const need = (hd ? hd.offsetHeight : 0) + tb.offsetHeight + bd.scrollHeight
          + parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom) + 6;
        const room = Math.round(dock.parentElement.getBoundingClientRect().height * 0.52);
        const hgt = Math.max(PDOCK_MIN, Math.min(need, 420, room));
        if (Math.abs(hgt - (S.pdockH || dockInitH())) < 4) return;
        S.pdockH = hgt;
        const prev = dock.style.transition;
        dock.style.transition = 'none';
        dock.style.height = hgt + 'px';
        void dock.offsetHeight;
        dock.style.transition = prev;
      };
      setTimeout(fit, 0); setTimeout(fit, 80);
    }
    return p;
  }

  /* 속성 표 — 원본의 왼쪽 2열 표. rows = [[라벨, 값HTML]] */
  function plKv(rows, o) {
    const t = el('<div class="pl-kv"></div>');
    if (o && o.title) {
      const h = el(`<div class="pl-kv-h"><span class="f1">${esc(o.title)}</span></div>`);
      if (o.edit) {
        const a = el('<button class="lnk" type="button">편집</button>');
        a.onclick = o.edit; h.appendChild(a);
      }
      t.appendChild(h);
    }
    rows.forEach(([k, v]) => t.appendChild(el(
      `<div class="pl-kv-r"><span class="pl-kv-k">${esc(k)}</span><span class="pl-kv-v">${v}</span></div>`)));
    return t;
  }

  /* ── 최근 실행 막대 ──────────────────────────────────────────
     높이는 소요 시간, 색은 결과다. 왼쪽이 과거 — 실행 목록은 최신이 먼저 오므로
     뒤집어 그린다. 실행이 없는 자리는 채우지 않는다(0 으로 채우면 전부 실패로 읽힌다). */
  const BAR_H = 44, BAR_MIN = 10;

  function plBars(runs) {
    /* 빈 상태는 막대 칸을 만들지 않는다 — .pl-bars 안의 span 은 막대로 취급돼
       (flex:1 · max-width:44) 글자가 세로로 접힌다. */
    if (!runs || !runs.length) return el('<span class="t12 fnt">실행 이력이 없습니다.</span>');
    const box = el('<div class="pl-bars"></div>');
    const max = Math.max(...runs.map(r => r.sec || 0), 1);
    runs.slice().reverse().forEach(r => {
      const h = r.sec ? Math.max(BAR_MIN, Math.round(r.sec / max * BAR_H)) : BAR_MIN;
      box.appendChild(el(`<span title="${esc(r.id)}\n${esc(tone(r.st).label)}`
        + `${r.start ? '\n' + esc(shortTime(r.start)) : ''}${r.sec != null ? '\n' + esc(durLabel(r.sec)) : ''}"`
        + ` style="height:${h}px;background:${r.st === 'wait' ? OFF : tone(r.st).dot}"></span>`));
    });
    return box;
  }

  /* 실행 목록 캐시. 노드를 옮겨 다닐 때마다 같은 목록을 다시 받지 않는다.
     실행이 끝나면(refreshRun) 통째로 비운다 — 아래 5절 참고. */
  const RUNS = {};
  const plNormRun = (r) => ({
    id: r.runId || r.run_id || '',
    st: RUN_ST[r.state] || RUN_ST[r.status] || (r.status === 'ok' ? 'ok' : 'wait'),
    start: r.start || r.startedAt || null,
    end: r.end || r.endedAt || null,
    type: r.type || String(r.runId || r.run_id || '').split('__')[0] || '',
    sec: r.seconds != null ? r.seconds : plSpan(r.start || r.startedAt, r.end || r.endedAt),
  });

  /* 노드의 최근 실행 N건. 받아 오면 화면을 다시 그린다(호출부는 캐시만 읽는다). */
  function plRuns(id, kind, limit) {
    const key = id + '/' + (limit || 10);
    const c = RUNS[key];
    if (c) return c;
    const box = RUNS[key] = { loading: true, items: null, err: null };
    const path = kind === 'ingest'
      ? `/ingest/jobs/${enc(id)}/runs?limit=${limit || 10}`
      : `/pipelines/${enc(id)}/runs?limit=${limit || 10}`;
    api(path).then(r => {
      const items = Array.isArray(r) ? r : (r.items || []);
      box.items = items.map(plNormRun);
    }).catch(e => { box.err = e.message; })
      .finally(() => {
        box.loading = false;
        if (S.page === 'pipeline') render();
      });
    return box;
  }

  /* ============================================================
     2. 좌측 목록 — INGEST · TRANSFORM
     ============================================================ */

  S.plQ = S.plQ || '';
  S.plOpen = S.plOpen || { ingest: true, transform: true };

  function plSideRow(item, kind) {
    const st = kind === 'ingest' ? runState(item.lastRun) : item.status;
    const on = item.id === (S.openPipe && S.openPipe !== 'deps' ? S.openPipe : S.plSel);
    const sub = kind === 'ingest' ? (item.phys || '') : `모델 ${taskCount(item)}개`;
    const row = el(`<div class="pl-r ${on ? 'on' : ''}" title="${esc(item.name)}\n${esc(sub)}">
      <span class="pl-r-n trunc">${esc(item.name)}</span>
      ${plDot(st, item.paused)}</div>`);

    row.onclick = () => {
      if (S.openPipes.includes(item.id)) { S.openPipe = item.id; S.pipe = item.id; render(); return; }
      S.openPipe = 'deps'; S.plSel = item.id; render();
    };
    row.ondblclick = () => openPipeTab(item.id);
    return row;
  }

  /* 폭 조절 — b03 의 wireGrips 는 #gripL 하나와 데이터맵 캔버스에 묶여 있어 따로 둔다 */
  function plWireGrip(aside) {
    const g = $('.grip.l', aside);
    if (!g) return;
    g.onmousedown = (ev) => {
      ev.preventDefault();
      g.classList.add('on');
      const prev = aside.style.transition;
      aside.style.transition = 'none';          // 끄는 동안 폭이 뒤따라오면 손과 어긋난다
      const move = (e) => {
        const r = aside.getBoundingClientRect();
        S.leftW = Math.max(176, Math.min(360, e.clientX - r.left));
        aside.style.width = S.leftW + 'px';
      };
      const up = () => {
        g.classList.remove('on');
        aside.style.transition = prev;
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        render();
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    };
  }

  pipeSidebar = function () {
    const open = S.pipeSideOpen;
    const aside = el(`<aside class="mod-l pl-side ${open ? '' : 'closed'}" style="${open ? `width:${S.leftW}px` : ''}" aria-label="파이프라인 목록">
      ${R().canPipeEdit ? `<button class="svc-act" id="plNew" title="데이터맵에서 실행할 모델을 선택해 파이프라인을 생성합니다.">${ic('plus')}<span>파이프라인 생성</span></button>` : ''}
      <div class="mod-l-body f1 col" style="min-height:0">
        <div class="pl-srch"><div class="srch">${ic('search')}
          <input class="inp" id="plQ" aria-label="파이프라인 검색" placeholder="이름으로 검색" value="${esc(S.plQ)}"></div></div>
        <div class="f1 col" style="overflow:auto;padding:2px 12px 12px" id="plList"></div>
      </div>${open ? '<div class="grip l" title="폭 조절"></div>' : ''}</aside>`);
    aside.appendChild(foldBtn('pipeSideOpen'));
    const nw = $('#plNew', aside);
    /* 실행할 모델은 데이터맵에서만 고른다 — 여기서는 그 자리로 데려간다 */
    if (nw) nw.onclick = () => { go('modeling'); toast('데이터맵에서 실행할 모델을 선택한 뒤 「파이프라인 생성」을 클릭해 주세요.'); };
    if (!open) return aside;

    const host = $('#plList', aside);
    const q = S.plQ.trim().toLowerCase();
    const hit = (x) => !q || x.name.toLowerCase().includes(q)
      || String(x.phys || '').toLowerCase().includes(q);

    const section = (kind, items) => {
      const s = STAGE[kind];
      const opened = S.plOpen[kind] !== false;
      const head = el(`<div class="pl-g ${opened ? '' : 'off'}">
        ${ic14('chevd', 'fnt')}
        <span class="pl-g-l f1">${s.label}</span>
        <span class="pl-g-n">${items.length}</span></div>`);
      head.onclick = () => { S.plOpen[kind] = !opened; render(); };
      head.title = `${s.label} — ${s.word} ${items.length}개 (${opened ? '접기' : '펼치기'})`;
      host.appendChild(head);
      if (!opened) return;
      if (!items.length) host.appendChild(sideEmpty(q ? '검색 결과가 없습니다.'
        : kind === 'ingest' ? '등록된 수집 작업이 없습니다.' : '등록된 파이프라인이 없습니다.'));
      items.forEach(x => host.appendChild(plSideRow(x, kind)));
    };

    section('ingest', ingsByNextRun().filter(hit));
    section('transform', pipesByNextRun().filter(hit));

    const inp = $('#plQ', aside);
    inp.oninput = (e) => {
      S.plQ = e.target.value;
      const c = e.target.selectionStart;
      render();
      const i2 = $('#plQ');
      if (i2) { i2.focus(); i2.setSelectionRange(c, c); }
    };
    /* 폭 조절 — 품질 화면과 같은 그립을 쓴다(S.leftW 공유). 카탈로그·품질에서 접거나
       넓힌 것이 여기서도 그대로여야 메뉴를 오갈 때 왼쪽 경계가 튀지 않는다. */
    plWireGrip(aside);
    return aside;
  };

  /* ============================================================
     3. 탭 줄 — 아이콘 대신 상태 점
     ============================================================ */

  pipeTabStrip = function () {
    const strip = el('<div class="ptabs"></div>');
    /* 첫 탭은 이름이 고정이라 폭도 글자에 맞춘다 — 뒤에 열리는 파이프라인 탭들과
       달리 사용자 데이터가 아니므로, 176px 을 잡아 두면 남는 자리가 그대로 빈다. */
    const dep = tabBtn({ label: '파이프라인 흐름', icon: 'flow', on: S.openPipe === 'deps' });
    dep.classList.add('tab-fit');
    dep.onclick = () => { S.openPipe = 'deps'; render(); };
    strip.appendChild(dep);
    S.openPipes.forEach(pid => {
      const ig = ingById(pid);
      const pp = ig || PIPES.find(x => x.id === pid);
      if (!pp) return;
      const st = ig ? runState(pp.lastRun) : pp.status;
      const t = tabBtn({ label: pp.name, on: S.openPipe === pid, closable: true });

      t.insertBefore(el(plDot(st, pp.paused)), t.firstChild);
      t.onclick = (ev) => {
        if (ev.target.closest('.ptab-x')) { closePipeTab(pid); return; }
        S.openPipe = pid; S.pipe = pid; render();
      };
      strip.appendChild(t);
    });
    return strip;
  };

  /* ============================================================
     4. 파이프라인 흐름 — 두 단계를 열로 나눈 DAG + 하단 상세
     ============================================================ */

  S.plEdit = !!S.plEdit;
  S.plDockTab = S.plDockTab || 'info';   /* info | alert | link */

  /* 상자 크기. 높이는 실제로 그려지는 높이와 같아야 한다 — 연결선이 이 값으로 세로 가운데를 잡는다.
     수집은 한 줄(40), 가공은 모델 수까지 두 줄(56)이다. */
  const X0 = 40, NW_I = 252, NW_T = 272, NH_I = 40, NH_T = 56, GAPX = 160, STEP_I = 48, STEP_T = 72, TOP = 48;

  /* 배치 — 수집 한 열, 가공은 파이프라인 사이 실행 의존성의 깊이만큼 열.
     가공 카드의 세로 위치는 «선행들의 평균» 이다. 그래야 연결선이 짧고, 어느
     수집이 어느 마트로 가는지가 선을 눈으로 따라가지 않아도 읽힌다. */
  function plLayout(d) {
    const ing = d.nodes.filter(n => n.kind === 'ingest');
    const tr = d.nodes.filter(n => n.kind !== 'ingest');
    const byId2 = {}; d.nodes.forEach(n => { byId2[n.id] = n; });
    const upOf = {}; d.nodes.forEach(n => { upOf[n.id] = []; });
    d.edges.forEach(e => { if (upOf[e.to]) upOf[e.to].push(e.from); });

    /* 열 = 가공끼리의 선행 깊이. 수집은 열을 만들지 않는다(항상 맨 왼쪽). */
    const depth = {};
    const dep = (id, guard) => {
      if (depth[id] != null) return depth[id];
      if (guard.has(id)) return 0;
      guard.add(id);
      const ups = upOf[id].filter(u => byId2[u] && byId2[u].kind !== 'ingest');
      depth[id] = ups.length ? Math.max(...ups.map(u => dep(u, guard))) + 1 : 0;
      return depth[id];
    };
    tr.forEach(n => dep(n.id, new Set()));

    const pos = {};
    ing.forEach((n, i) => { pos[n.id] = { x: X0, y: TOP + i * STEP_I, w: NW_I, h: NH_I }; });

    /* 가공의 첫 열 — 수집이 없으면 맨 왼쪽에서 시작한다 */
    const xT = ing.length ? X0 + NW_I + GAPX : X0;
    const cols = {};
    tr.forEach(n => (cols[depth[n.id]] = cols[depth[n.id]] || []).push(n));
    Object.keys(cols).map(Number).sort((a, b) => a - b).forEach(c => {
      const x = xT + c * (NW_T + GAPX);
      const want = cols[c].map(n => {
        const ys = upOf[n.id].filter(u => pos[u]).map(u => pos[u].y + pos[u].h / 2);
        return { n, y: ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length - NH_T / 2 : TOP };
      }).sort((a, b) => a.y - b.y);
      let prev = -Infinity;
      want.forEach(({ n, y }) => {
        const yy = Math.max(TOP, Math.round(Math.max(y, prev + STEP_T)));
        pos[n.id] = { x, y: yy, w: NW_T, h: NH_T };
        prev = yy;
      });
    });

    const maxCol = Object.keys(cols).length ? Math.max(...Object.keys(cols).map(Number)) : 0;
    /* 마지막 열의 오른쪽 끝 + 여백. 열 간격을 한 번 더 더하면 오른쪽에 빈 칸이
       한 칸 생겨 «화면에 맞추기» 가 실제보다 작게 줄인다. */
    const w = Math.max(820, xT + maxCol * (NW_T + GAPX) + NW_T + X0);
    const h = Math.max(240, ...d.nodes.map(n => pos[n.id].y + pos[n.id].h + 60));
    return { ing, tr, pos, w, h, xT };
  }


  /* 고른 것에 이어진 선만 진하다 */
  const E_ON = 'var(--node-sel)', E_OFF = 'var(--edge)';

  /* 범례 — 앞은 상자에 붙는 꼬리표의 뜻, 뒤는 점의 뜻 */
  const plLegend = (rels) => el(`<div class="pl-leg">${rels.map(([t, d]) => `<span>${plRel(t)}${d}</span>`).join('')}<i></i>
    <span>${plDot('ok')}성공</span><span>${plDot('run')}실행 중</span><span>${plDot('err')}실패</span></div>`);

  window.pdagView = function () {
    const box = el('<div class="f1 col pl-flow" style="min-height:0;position:relative"></div>');
    if (!PF.data) {
      if (!PF.loading && !PF.err) pdagLoad();
      box.appendChild(el(`<div class="empty" style="margin:auto">${ic(PF.err ? 'alert' : 'clock')}
        <span class="empty-t">${PF.err ? '흐름을 불러오지 못했습니다.' : '파이프라인 흐름을 불러오는 중…'}</span>
        ${PF.err ? `<span>${esc(PF.err)}</span>` : ''}</div>`));
      return box;
    }
    const d = PF.data;
    const L = plLayout(d);
    const edit = S.plEdit && R().canPipeEdit;

    /* 고른 카드 — 아래 상세가 늘 무언가를 보여주므로 «아무것도 안 고름» 은 없다 */
    if (!d.nodes.some(n => n.id === S.plSel)) S.plSel = null;
    if (!S.plSel) {
      const bad = d.nodes.find(n => n.status === 'err');
      S.plSel = (bad || d.nodes[0] || {}).id || null;
    }
    const sel = S.plSel;
    const selNode = d.nodes.find(n => n.id === sel) || null;

    /* ── 요약 줄 ── */
    const fails = d.nodes.filter(n => n.status === 'err').length;
    const runs = d.nodes.filter(n => n.status === 'run').length;
    const bar = el(`<div class="mod-bar pl-bar">
      <span class="pl-sum"><span>전체 <b>${d.nodes.length}</b></span>
        <span class="${fails ? 'is-err' : ''}">${fails ? plDot('err') : ''}실패 ${fails}</span>
        <span class="${runs ? 'is-run' : ''}">${runs ? plDot('run') : ''}실행 중 ${runs}</span>
        <span>기준 ${esc(PF.__at || nowLabel())}</span></span>
      <div class="row g8" style="flex:none">
        ${R().canPipeEdit ? `<button type="button" class="wc-btn wc-btn--md wc-btn--${edit ? 'primary' : 'secondary'}" id="plEdit" aria-pressed="${edit}"
          title="연결점 드래그: 선행 연결 · 연결 라벨 클릭: 해제">
          ${ic14('link')}<span>연결 편집</span></button>` : ''}
        ${R().canPipeEdit ? `<button type="button" class="wc-btn wc-btn--md wc-btn--secondary" id="plRunAll">
          ${ic14('play')}<span>전체 실행</span></button>` : ''}
      </div></div>`);
    box.appendChild(bar);
    if (edit) box.appendChild(el(`<div class="note info" style="margin:8px 16px">${ic14('info')}<span>연결점 드래그: 선행 연결 · 연결 라벨 클릭: 해제</span></div>`));

    /* ── 캔버스 ── */
    const wrap = el(`<div class="erd-wrap f1" id="pdagWrap"><div><div id="pdagC">
        <svg style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible"></svg>
      </div></div></div>`);
    const c = $('#pdagC', wrap), svg = $('svg', wrap);

    /* 열 머리말 */
    const laneHead = (x, s, n) => el(`<div class="pl-lane" style="left:${x}px">${s.label} ${n}</div>`);
    if (L.ing.length) c.appendChild(laneHead(X0, STAGE.ingest, L.ing.length));
    if (L.tr.length) c.appendChild(laneHead(L.xT, STAGE.transform, L.tr.length));

    /* 연결선. 편집 모드에서만 라벨(= 끊는 자리)을 단다. */
    const ups = plReach(d.edges, sel, 'up'), downs = plReach(d.edges, sel, 'down');
    const near = (id) => id === sel || ups.has(id) || downs.has(id);
    const es = d.edges.filter(e => L.pos[e.from] && L.pos[e.to]);
    svg.innerHTML = es.map(e => {
      const a = L.pos[e.from], b = L.pos[e.to];
      const x0 = a.x + a.w, y0 = a.y + a.h / 2, x1 = b.x, y1 = b.y + b.h / 2 + plInY(es, e, id => L.pos[id].y, b.h);
      const dx = Math.max(40, (x1 - x0) / 2);
      const src = d.nodes.find(n => n.id === e.from) || {};
      const dst = d.nodes.find(n => n.id === e.to) || {};
      const dim = src.paused || dst.paused;
      const col = near(e.from) && near(e.to) ? E_ON : E_OFF;
      const path = `<path d="M ${x0} ${y0} C ${x0 + dx} ${y0}, ${x1 - dx} ${y1}, ${x1} ${y1}"
        fill="none" style="stroke:${col}" stroke-width="1.4"
        ${dim ? 'stroke-dasharray="5 5"' : ''}></path>`;
      if (!edit) return path;
      const asset = e.cond === 'asset';
      const lw = asset ? 78 : 52, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
      return path + `<g transform="translate(${mx},${my})"
          ${asset ? '' : `data-edel="${esc(e.to)}" data-efrom="${esc(e.from)}"`}
          style="pointer-events:auto;cursor:${asset ? 'default' : 'pointer'}">
          <rect x="${-lw / 2}" y="-9" width="${lw}" height="18" rx="5"
            fill="var(--w-surface)" style="stroke:${col}"/>
          <text text-anchor="middle" dominant-baseline="central" font-size="10"
            style="fill:var(--w-text-2)">${asset ? '적재 완료 시' : '성공 시'}</text>
          <title>${asset
            ? '원천 수집 완료 시 실행됩니다. 모델 참조로 생성된 연결은 해제할 수 없습니다.'
            : '클릭하여 연결 해제'}</title></g>`;
    }).join('');

    /* 카드 */
    d.nodes.forEach(n => {
      const p = L.pos[n.id];
      if (!p) return;
      const st = n.status || 'wait';
      const off = !!n.paused && st === 'wait';
      const w = plWhen(n, st), l = plLast(n);

      const card = el(`<div class="pl-n pf-n ${n.id === sel ? 'sel' : ''} ${off ? 'off' : ''}"
          data-pf="${esc(n.id)}" style="left:${p.x}px;top:${p.y}px;width:${p.w}px;height:${p.h}px"
          title="${esc(n.name)}\n${esc(plWhat(n))}\n${esc(plTrigger(n))}${l && l.at ? '\n최근 실행 ' + esc(shortTime(l.at)) : ''}">
        ${plDot(st, n.paused)}
        <span class="pl-n-t"><b><span class="trunc">${esc(n.name)}</span>${plRel(ups.has(n.id) ? '선행' : downs.has(n.id) ? '후속' : '')}</b>
          ${n.kind === 'ingest' ? '' : `<span class="trunc">${esc(plWhat(n))}</span>`}</span>
        <span class="pl-n-w" style="color:${w.tone}">${esc(w.text)}</span>
        ${edit ? `<span class="pl-port i"></span><span class="pl-port o" data-pconn="${esc(n.id)}" title="드래그하여 후속 파이프라인에 연결"></span>` : ''}
      </div>`);
      card.onclick = () => { S.plSel = n.id; S.plDockTab = 'info'; render(); };
      card.ondblclick = () => openPipeTab(n.id);
      card.oncontextmenu = (ev) => {
        const pp = PIPES.find(x => x.id === n.id);
        if (!pp) return;
        ev.preventDefault(); ev.stopPropagation();
        pipeNodeMenu(pp, ev.clientX, ev.clientY);
      };
      c.appendChild(card);
    });

    /* 범례·배율은 캔버스 위에 떠 있어야 한다 — 아래 상세가 붙으므로 흐름 전체가
       아닌 캔버스 칸(.pl-stage)을 좌표계로 잡는다. */
    const stage = el('<div class="pl-stage"></div>');
    stage.appendChild(wrap);
    stage.appendChild(plLegend([['선행', '선행 작업'], ['후속', '후속 작업']]));
    box.appendChild(stage);
    wireCanvas({ host: stage, wrap, w: L.w, h: L.h, zoom: 'pdagZoom', pos: '__pfScroll' });

    /* ── 하단 상세 ── */
    if (selNode) box.appendChild(plFlowDock(selNode, d));

    /* ── 요약 줄의 동작 ── */
    const eb = $('#plEdit', bar);
    if (eb) eb.onclick = () => { S.plEdit = !S.plEdit; render(); };
    const ra = $('#plRunAll', bar);
    if (ra) ra.onclick = () => plRunAll(d);

    if (edit) plWireEdit(wrap, c, svg, d, L);

    /* 돌고 있으면 상태를 따라간다 — 화면은 그대로 두고 값만 바꿔 끼운다(pdagTick) */
    if (d.nodes.some(n => n.status === 'run') && !PF.__t) pdagTick();
    return box;
  };

  /* 전체 실행 — 여러 DAG 을 한꺼번에 깨우는 동작이라 무엇이 도는지 먼저 보여준다. */
  async function plRunAll(d) {
    const pipes = PIPES.filter(pp => !pp.paused);
    const jobs = ING.filter(j => j.kind === 'api' && !j.paused);
    if (!pipes.length && !jobs.length) {
      toast('실행 가능한 항목이 없습니다. 모든 예약이 꺼져 있습니다.', 'warn');
      return;
    }
    const list = [...jobs.map(j => j.name), ...pipes.map(p => p.name)];
    const ok = await confirmModal({
      title: '전체 실행',
      ok: '전체 실행',
      body: `아래 ${list.length}개를 지금 실행합니다.<br>`
        + `<b>${esc(list.slice(0, 8).join(', '))}${list.length > 8 ? ` 외 ${list.length - 8}개` : ''}</b><br>`
        + '예약이 꺼진 항목은 실행하지 않습니다. 가공은 선행 수집 완료 후 실행됩니다.',
    });
    if (!ok) return;
    let done = 0;
    for (const j of jobs) {
      try { await api(`/ingest/jobs/${enc(j.id)}/runs`, { method: 'POST' }); done++; }
      catch (e) { fail(e); }
    }
    for (const pp of pipes) {
      try { await api(`/pipelines/${enc(pp.id)}/runs`, { method: 'POST', body: JSON.stringify({ triggered_by: '' }) }); done++; }
      catch (e) { fail(e); }
    }
    toast(`${done}개를 실행했습니다. 잠시 후 상태가 갱신됩니다.`);
    PF.data = null;
    await boot({ keep: true });
    render();
  }


  function plWireEdit(wrap, c, svg, d, L) {
    const setTrigger = async (pid, body, msg) => {
      try {
        await api(`/pipelines/${enc(pid)}/config`, { method: 'PUT', body: JSON.stringify(body) });
        PF.data = null; toast(msg); await boot({ keep: true }); render();
      } catch (e) { fail(e); }
    };

    $$('g[data-edel]', svg).forEach(g => {
      g.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        const to = g.dataset.edel;
        const pp = PIPES.find(x => x.id === to) || {};
        const from = PIPES.find(x => x.id === g.dataset.efrom) || {};
        const nx = (pp.freq && pp.freq !== '수동 실행') ? 'schedule' : 'manual';
        const ok = await confirmModal({
          title: '파이프라인 연결 해제', tone: 'warn', ok: '연결 해제',
          body: `${esc(from.name)} → ${esc(pp.name)} 트리거 연결을 해제합니다.<br>`
            + `해제하면 ${esc(pp.name)} 은(는) <b>${nx === 'schedule' ? esc(pp.freq) + ' 예약' : '수동'}</b> 실행으로 돌아갑니다.<br>`
            + '모델 사이의 데이터 의존성은 변경되지 않습니다.',
        });
        if (!ok) return;
        setTrigger(to, { trigger_type: nx, clear_upstream: true },
                   `연결을 해제했습니다 — ${pp.name} 은(는) 이제 독립 실행됩니다.`);
      });
    });

    $$('[data-pconn]', c).forEach(port => {
      port.addEventListener('mousedown', (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        const from = port.dataset.pconn;
        const zz = S.pdagZoom || 1;
        const r0 = c.getBoundingClientRect(), p0 = port.getBoundingClientRect();
        const x0 = (p0.left - r0.left + 4) / zz, y0 = (p0.top - r0.top + 4) / zz;
        const tmp = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        tmp.setAttribute('fill', 'none');
        tmp.setAttribute('stroke-width', '1.6');
        tmp.setAttribute('stroke-dasharray', '5 4');
        tmp.style.stroke = E_ON;
        svg.appendChild(tmp);
        const mv = (e2) => {
          const x1 = (e2.clientX - r0.left) / zz, y1 = (e2.clientY - r0.top) / zz;
          const dx = Math.max(30, (x1 - x0) / 2);
          tmp.setAttribute('d', `M ${x0} ${y0} C ${x0 + dx} ${y0}, ${x1 - dx} ${y1}, ${x1} ${y1}`);
          const hit = document.elementFromPoint(e2.clientX, e2.clientY);
          const node = hit && hit.closest('.pl-n');
          $$('.pl-n', c).forEach(nn => nn.classList.toggle('drop', nn === node && nn.dataset.pf !== from));
        };
        const up = (e2) => {
          document.removeEventListener('mousemove', mv);
          document.removeEventListener('mouseup', up);
          tmp.remove();
          const hit = document.elementFromPoint(e2.clientX, e2.clientY);
          const node = hit && hit.closest('.pl-n');
          $$('.pl-n', c).forEach(nn => nn.classList.remove('drop'));
          if (!node || node.dataset.pf === from) return;
          const to = node.dataset.pf;
          const pp = PIPES.find(x => x.id === to);
          if (!pp) { toast('수집 작업은 후속 작업으로 연결할 수 없습니다.', 'warn'); return; }
          if (!PIPES.some(x => x.id === from)) {
            toast('수집 → 가공 연결은 모델의 원천 참조로 자동 생성됩니다.', 'warn');
            return;
          }
          setTrigger(to, { trigger_type: 'upstream', upstream_pipeline_id: from },
                     `${(PIPES.find(x => x.id === from) || {}).name} 성공 후 ${pp.name} 이(가) 실행됩니다.`);
        };
        document.addEventListener('mousemove', mv);
        document.addEventListener('mouseup', up);
      });
    });
  }

  /* ── 흐름 하단 상세 ─────────────────────────────────────────── */
  function plFlowDock(n, d) {
    const s = stageOf(n), st = n.status || 'wait';
    const isIng = n.kind === 'ingest';
    const pp = isIng ? null : PIPES.find(x => x.id === n.id);
    const job = isIng ? ingById(n.id) : null;
    const downs = d.edges.filter(e => e.from === n.id)
      .map(e => (d.nodes.find(x => x.id === e.to) || {}).name).filter(Boolean);
    const ups = d.edges.filter(e => e.to === n.id)
      .map(e => (d.nodes.find(x => x.id === e.from) || {}).name).filter(Boolean);
    const badUp = d.edges.filter(e => e.to === n.id)
      .map(e => d.nodes.find(x => x.id === e.from)).filter(x => x && x.status === 'err');

    const p = el(`<div class="dock pdock pl-dock" style="flex:0 1 auto;max-height:calc(100% - 132px)">
      <div class="grip-h" id="gripPH" title="높이 조절"></div>
      <div class="dock-scroll"></div></div>`);
    const scroll = $('.dock-scroll', p);

    /* 머리 — 무엇을 보고 있는가 + 그것에 대한 동작. 탭 위에 두어, 탭을 옮겨도
       «지금 무엇을 보고 있는지» 가 같은 자리에 남는다(모델 상세와 같은 규칙). */
    const head = el(`<div class="dk-head pl-head-w">
      <div class="pl-dock-h">
        <span class="pl-dock-t trunc" title="${esc(n.name)}">${esc(n.name)}</span>
        <span class="pl-dock-k">${s.label}</span>
        ${plBadge(st)}
        <span class="pl-chip-h"></span>
        <div class="pl-act"></div></div></div>`);
    $('.pl-chip-h', head).appendChild(
      plChip(isIng ? (n.phys || '—') : plSchemaOf(pp), isIng ? (job && job.target) : null));
    const act = $('.pl-act', head);
    act.appendChild(plBtn('상세 열기', 'secondary', null, () => openPipeTab(n.id),
                          { size: 'md', title: '탭으로 열어 실행 이력과 모델 확인' }));
    if (R().canPipeEdit) {
      act.appendChild(plBtn(st === 'err' ? '다시 실행' : '지금 실행', 'primary',
        st === 'err' ? 'rot' : 'play', () => plRunOne(n), { size: 'md', off: !!(isIng && job && job.kind === 'file') }));
    }
    /* 설명 — 서버가 준 것만. 없으면 그 줄을 두지 않는다. */
    const desc = isIng ? plIngDesc(job, n) : (pp && pp.desc) || '';
    if (desc) head.appendChild(el(`<p class="pl-desc">${esc(desc)}</p>`));
    scroll.appendChild(head);

    const alerts = badUp.length || st === 'err' ? 1 : 0;
    const tabrow = el('<div class="dock-h pl-tabrow"></div>');
    tabrow.appendChild(plTabs([
      { key: 'info', label: '실행 정보' },
      { key: 'alert', label: '알림', badge: String(alerts),
        badgeTone: alerts ? 'var(--w-danger)' : 'var(--w-text-3)' },
      { key: 'link', label: '연결' },
    ], S.plDockTab, (k) => { S.plDockTab = k; render(); }));
    scroll.appendChild(tabrow);

    const b = el('<div class="dock-b pl-dock-b"></div>');
    const grid = el('<div class="pl-dock-g"></div>');
    b.appendChild(grid);
    scroll.appendChild(b);

    if (S.plDockTab === 'link') {
      const list = (title, names, empty) => `<div class="pl-kv"><div class="pl-kv-h">${esc(title)}</div>
        ${names.length ? names.map(x => `<div class="pl-linkrow trunc">${esc(x)}</div>`).join('')
          : `<div class="pl-linkrow mut">${esc(empty)}</div>`}</div>`;
      grid.classList.add('one');
      grid.appendChild(el(`<div class="pl-links">
        ${list('선행 ' + ups.length + '개', ups, '선행 작업 없음')}
        ${list('후속 ' + downs.length + '개', downs, '후속 작업 없음')}</div>`));
      return plChrome(p);
    }

    if (S.plDockTab === 'alert') {
      grid.classList.add('one');
      grid.appendChild(plAlertBox(n, st, badUp));
      return plChrome(p);
    }

    /* 실행 정보 — 왼쪽 속성, 오른쪽 최근 실행 */
    const l = plLast(n);
    const left = el('<div class="col g8"></div>');
    grid.appendChild(left);
    left.appendChild(plKv([
      ['실행 방식', esc(plTrigger(n))],
      ['최근 실행', `<span class="num">${esc(l && l.at ? shortTime(l.at) : '실행 이력 없음')}</span>`],
      ['소요', `<span class="num">${esc(l && l.sec != null ? durLabel(l.sec) : '—')}</span>`],
      ['다음 단계', esc(downs.length ? downs.join(' · ') : '후속 작업 없음')],
    ], {
      title: '속성',
      edit: R().canPipeEdit && pp ? () => pipeCfgModal(pp)
        : R().canPipeEdit && job ? () => ingestModal(job) : null,
    }));

    if (n.paused) left.appendChild(el('<span class="t12 mut">예약 꺼짐 · 수동 실행만 가능</span>'));

    const right = el('<div class="col g10" style="min-width:0"></div>');
    right.appendChild(plRecent(plRuns(n.id, n.kind, 10)));
    right.appendChild(plAlertBox(n, st, badUp));
    grid.appendChild(right);
    return plChrome(p);
  }

  /* 최근 실행 카드 — 흐름 상세와 수집 탭이 함께 쓴다 */
  function plRecent(rr) {
    const n = (rr.items || []).length;
    const c = el(`<div class="pl-tile"><div class="pl-tile-h"><b>최근 실행</b>
      ${n ? `<span class="t12 mut sp">최근 ${n}회 · 왼쪽부터 오래된 순</span>` : ''}</div></div>`);
    c.appendChild(rr.loading ? el('<span class="t12 fnt">실행 이력을 불러오는 중…</span>')
      : rr.err ? el(`<span class="t12 fnt">실행 이력을 불러오지 못했습니다: ${esc(rr.err)}</span>`) : plBars(rr.items));
    return c;
  }

  /* 알림 상자 — 실패했거나 선행이 실패해 대기 중일 때만 붉은 상자다.
     아무 문제가 없으면 그렇다고 한 줄로 말한다(빈 자리로 두면 «못 받았나» 로 읽힌다). */
  function plAlertBox(n, st, badUp) {
    const l = plLast(n);
    if (st === 'err') {
      const w = el(`<div class="pl-alert">${ic('alert')}
        <div class="f1 col g4">
          <span class="b6 t13">마지막 실행이 실패했습니다${l && l.at ? ` (${esc(shortTime(l.at))})` : ''}.</span>
          <span class="t12">${esc(n.kind === 'ingest'
            ? '실행 이력에서 실패 건을 선택하면 원천 응답 로그를 확인할 수 있습니다.'
            : '실패한 모델을 선택하면 그 모델의 dbt 로그가 열립니다.')}</span>
        </div></div>`);
      const b = plBtn('이력 보기', 'secondary', null, () => openPipeTab(n.id));
      w.appendChild(b);
      return w;
    }
    if (badUp.length) {
      const w = el(`<div class="pl-alert">${ic('alert')}
        <div class="f1 col g4">
          <span class="b6 t13">선행 실패로 대기 중입니다.</span>
          <span class="t12">${esc(badUp.map(x => x.name).join(' · '))} 실패로 실행되지 않았습니다.</span>
        </div></div>`);
      const b = plBtn('선행 보기', 'secondary', null, () => { S.plSel = badUp[0].id; render(); });
      w.appendChild(b);
      return w;
    }
    const [k, icon, msg] = st === 'run' ? ['info', 'clock', '지금 실행 중입니다.']
      : !l || !l.at ? ['info', 'info', '실행 이력이 없습니다.']
      : ['ok', 'checkc', '최근 실행이 정상 완료되었습니다.'];
    return el(`<div class="note ${k}">${ic14(icon)}<span>${esc(msg)}</span></div>`);
  }

  /* 가공 파이프라인이 쓰는 스키마 — 실행 대상 모델의 저장 위치에서 뽑는다 */
  function plSchemaOf(pp) {
    if (!pp) return 'analytics.*';
    const first = (pp.targets || []).map(byId).find(Boolean);
    const phys = first && first.phys ? String(first.phys) : '';
    return phys.includes('.') ? phys.split('.')[0] + '.*' : 'analytics.*';
  }

  /* 수집 작업의 설명 — 서버가 설명 칸을 주지 않으므로 원천·대상으로 한 줄을 만든다 */
  function plIngDesc(job, n) {
    if (!job) return '';
    const src = job.kind === 'file' ? '업로드 파일' : (ingUrl(job) ? '원천 API' : '외부 원천');
    return `${src}에서 수집하여 ${n.phys || job.phys || ''} 에 적재합니다.`
      + (job.kind === 'file' ? ' 파일 업로드 시 적재됩니다.' : '');
  }

  async function plRunOne(n) {
    try {
      if (n.kind === 'ingest') {
        await api(`/ingest/jobs/${enc(n.id)}/runs`, { method: 'POST' });
        toast(`${n.name} 을(를) 실행했습니다. 잠시 후 이력에 나타납니다.`);
      } else {
        await api(`/pipelines/${enc(n.id)}/runs`, { method: 'POST', body: JSON.stringify({ triggered_by: '' }) });
        toast(`${n.name} 을(를) 실행합니다.`);
      }
      Object.keys(RUNS).forEach(k => { if (k.startsWith(n.id + '/')) delete RUNS[k]; });
      PF.data = null;
      await boot({ keep: true });
      render();
    } catch (e) { fail(e); }
  }

  /* ============================================================
     5. 수집 작업 탭
     ============================================================ */

  S.plIngTab = S.plIngTab || 'runs';    /* runs | cfg | log */

  ingTabBody = function (j, r) {
    const st = runState(j.lastRun);
    const s = STAGE.ingest;
    const center = el('<div class="mod-c col pl-ing" style="min-height:0"></div>');
    const body = el('<div class="f1 col" style="overflow:auto"></div>');

    /* 머리 — 원본의 제목줄 그대로. 이름·단계·상태·저장 위치·동작이 한 줄이다. */
    const head = el(`<div class="pl-head">
      <span class="pl-head-t trunc" title="${esc(j.name)}">${esc(j.name)}</span>
      <span class="pl-dock-k">${s.label}</span>
      ${plBadge(st)}
      <span class="pl-chip-h"></span>
      <div class="row g6" style="margin-left:auto;flex:none"></div></div>`);
    $('.pl-chip-h', head).appendChild(plChip(j.phys || '—', j.target));
    const act = $('.row.g6', head);
    if (r.canPipeEdit) {
      act.appendChild(plBtn('설정', 'secondary', null, () => ingestModal(j), { size: 'md' }));
      if (j.kind === 'api') {
        act.appendChild(plBtn(st === 'err' ? '다시 실행' : '지금 실행', 'primary',
          st === 'err' ? 'rot' : 'play', () => plRunOne({ id: j.id, kind: 'ingest', name: j.name }), { size: 'md' }));
      }
    }
    body.appendChild(head);

    /* 실패 안내 — 무엇이 실패했고 여기서 무엇을 할 수 있는지 */
    if (st === 'err') {
      const lr = j.lastRun || {};
      const w = el(`<div class="pl-alert big">${ic('alert')}
        <div class="f1 col g6">
          <span class="b6 t14">마지막 수집이 실패했습니다${lr.start ? ` (${esc(shortTime(lr.start))})` : ''}.</span>
          <span class="t13">원천 응답은 실행 로그에서 확인할 수 있습니다.</span>
          <div class="row g6"></div>
        </div></div>`);
      const row = $('.row.g6', w);
      row.appendChild(plBtn('로그 보기', 'secondary', null, () => {
        S.plIngTab = 'log'; S.plLogRun = lr.runId || null; render();
      }));
      if (r.canPipeEdit) row.appendChild(plBtn('수집 설정 열기', 'secondary', null, () => ingestModal(j)));
      body.appendChild(w);
    }

    body.appendChild(plTabs([
      { key: 'runs', label: '실행 이력' },
      { key: 'cfg', label: '수집 설정' },
      { key: 'log', label: '로그' },
    ], S.plIngTab, (k) => { S.plIngTab = k; render(); }));

    const pane = el('<div class="pl-pane"></div>');
    body.appendChild(pane);
    center.appendChild(body);

    if (S.plIngTab === 'cfg') { pane.appendChild(plIngCfg(j, r)); return center; }
    if (S.plIngTab === 'log') { pane.appendChild(plIngLog(j)); return center; }

    /* 실행 이력 — 왼쪽 최근 실행·속성, 오른쪽 표 */
    const grid = el('<div class="pl-dock-g"></div>');
    pane.appendChild(grid);

    const left = el('<div class="col g10"></div>');
    const rr = plRuns(j.id, 'ingest', 10);
    left.appendChild(plRecent(rr));
    const okRun = (rr.items || []).find(x => x.st === 'ok');
    left.appendChild(plKv([
      ['실행 방식', esc(j.paused ? '예약 꺼짐' : (nextRunLabel(j.nextRun) || j.freq || '수동 실행'))],
      ['최근 성공', `<span class="num">${esc(okRun && okRun.start ? shortTime(okRun.start) : '없음')}</span>`],
      ['적재 대상', `<span class="mono t12">${esc(j.phys || '—')}</span>`],
    ]));
    grid.appendChild(left);

    const right = el('<div class="col g8" style="min-width:0"></div>');
    if (j.kind === 'file') {
      right.appendChild(el('<span class="t12 fnt">파일 커넥터는 업로드 시 적재되며 예약 실행 이력이 없습니다.</span>'));
    } else {
      const t = el(`<div class="wc-table wc-table--compact"><div class="wc-table__scroll">
        <table><thead><tr><th>실행</th><th style="width:96px">상태</th>
        <th style="width:180px">시작</th><th style="width:88px" class="wc-table__num">소요</th></tr></thead>
        <tbody></tbody></table></div></div>`);
      const tb = $('tbody', t);
      const rows = plRuns(j.id, 'ingest', 20);
      if (rows.loading) $('.wc-table__scroll', t).appendChild(el('<div class="wc-table__empty">불러오는 중…</div>'));
      else if (rows.err) $('.wc-table__scroll', t).appendChild(el(`<div class="wc-table__empty">${esc(rows.err)}</div>`));
      else if (!(rows.items || []).length) $('.wc-table__scroll', t).appendChild(el('<div class="wc-table__empty">실행 이력이 없습니다.</div>'));
      else rows.items.forEach(x => {
        const tr = el(`<tr style="cursor:pointer" title="클릭하여 로그 보기">
          <td><span class="mono t12 trunc">${esc(x.id)}</span></td>
          <td>${plBadge(x.st)}</td>
          <td class="num" style="color:var(--w-text-2)">${esc(x.start ? shortTime(x.start) : '—')}</td>
          <td class="wc-table__num num">${esc(x.sec != null ? durLabel(x.sec) : '—')}</td></tr>`);
        tr.onclick = () => { S.plIngTab = 'log'; S.plLogRun = x.id; render(); };
        tb.appendChild(tr);
      });
      right.appendChild(t);
    }
    grid.appendChild(right);
    return center;
  };

  /* 수집 설정 — 읽기 전용 요약. 값을 고치는 곳은 기존 설정 모달 하나다.
     원천 주소는 config 안에 있다(인증 키는 서버가 이미 가려서 준다). */
  const ingUrl = (j) => (j && j.config && j.config.url) || '';

  function plIngCfg(j, r) {
    const url = ingUrl(j);
    const w = el('<div class="col g12" style="max-width:720px"></div>');
    w.appendChild(plKv([
      ['수집 방식', esc(ING_KIND[j.kind] || j.kind || '—')],
      ['원천', url ? `<span class="mono t12 trunc" title="${esc(url)}">${esc(url)}</span>` : '—'],
      ['적재 대상', `<span class="mono t12">${esc(j.phys || '—')}</span>`],
      ['적재 방식', esc(j.mode === 'replace' ? '전체 적재' : j.mode === 'append' ? '증분 적재' : j.mode || '—')],
      ['실행 방식', esc(j.paused ? '예약 꺼짐' : (j.freq || '수동 실행'))],
      ['다음 실행', esc(nextRunLabel(j.nextRun) || '—')],
    ], { title: '수집 설정', edit: r.canPipeEdit ? () => ingestModal(j) : null }));
    return w;
  }

  /* 로그 — 고른 실행 하나. 고르지 않았으면 가장 최근 실행. */
  function plIngLog(j) {
    const w = el('<div class="col g8" style="min-width:0"></div>');
    const rr = plRuns(j.id, 'ingest', 20);
    if (rr.loading) { w.appendChild(el('<span class="t12 fnt">불러오는 중…</span>')); return w; }
    const items = rr.items || [];
    if (!items.length) { w.appendChild(el('<span class="t12 fnt">실행 이력이 없습니다.</span>')); return w; }
    const cur = items.find(x => x.id === S.plLogRun) || items.find(x => x.st === 'err') || items[0];

    const pick = el(`<div class="row g8"><span class="sect-t">실행</span>
      <select class="inp" style="max-width:420px">${items.map(x =>
        `<option value="${esc(x.id)}" ${x.id === cur.id ? 'selected' : ''}>${esc(x.id)} — ${esc(tone(x.st).label)}</option>`).join('')}</select>
      </div>`);
    $('select', pick).onchange = (e) => { S.plLogRun = e.target.value; render(); };
    w.appendChild(pick);

    const box = el('<div class="code" style="max-height:340px;overflow:auto;white-space:pre-wrap">로그를 가져오는 중…</div>');
    w.appendChild(box);
    api(`/ingest/jobs/${enc(j.id)}/runs/${enc(cur.id)}/log`).then(r2 => {
      const t = (r2.log || '').trim() || '(로그가 비어 있습니다)';
      box.textContent = t.length > 20000 ? '…\n' + t.slice(-20000) : t;
    }).catch(e => { box.textContent = (e && e.message) || '로그를 가져오지 못했습니다.'; });
    return w;
  }

  /* ============================================================
     6. 가공 파이프라인 탭 — 모델 카드 + 빌드 결과
     ============================================================ */


  pnodeEl = function (pp, n, runs, edit) {
    const md = byId(n.id);
    const marker = n.kind === 'marker';
    const d = md || {
      name: n.name || n.id,
      phys: marker ? '이 위의 Task 가 모두 성공하면 완료됩니다' : ((n.models || []).join(' · ') || '—'),
      kind: n.kind || 'task', mat: '—', layer: '', group: 'DATA MODEL',
    };
    const rn = runs ? (runs[n.key] || { st: 'wait' }) : null;
    const src = d.kind === 'source';
    const seq = n.seq != null ? n.seq : execSeq(pp)[n.key];
    const st = rn ? rn.st : 'wait';

    const ro = !!n.ro;
    const owner = ro ? PIPES.find(x => x.id !== pp.id && x.__flow
      && (x.__flow.order || []).includes(n.id)) : null;
    const e = el(`<div class="pn pl-pn ${src ? 'src' : ''} ${marker ? 'done' : ''} ${ro ? 'pn-ro' : ''} ${S.pipeNodeK === n.key ? 'sel' : ''}"
        data-pk="${n.key}"
        title="${esc(d.name)}\n${esc(d.phys)}${ro ? '\n조회 전용 — 적재는 담당 파이프라인에서 수행합니다'
          + (owner ? '\n적재 담당: ' + esc(owner.name) : '')
          : src ? '\n참조 전용 · 실행하지 않음' : marker ? '' : '\n실행 순서 ' + seq}"
        style="left:${n.x}px;top:${n.y}px">
      ${marker ? ic14('checkc') : ro ? '' : plDot(st)}
      <span class="pl-n-t"><b><span class="trunc">${esc(d.name)}</span>${plRel(n.rel)}</b>
        ${marker ? '' : `<span class="trunc">${esc(d.phys)}</span>`}</span>
      <span class="pl-n-w">${ro ? '조회 전용' : esc(rn && rn.dur && rn.dur !== '—' ? rn.dur
        : src ? '참조' : marker ? '' : tone(st).label)}</span>
      ${edit ? `<span class="pport i"></span><span class="pport o" data-pport="${n.key}"></span>` : ''}
      ${edit ? `<button class="pn-x" data-prm="${n.key}" title="캔버스에서 제거">${ic14('x')}</button>` : ''}</div>`);
    return e;
  };

  /* 하단 상세 — 고른 모델의 빌드 결과. 원본의 탭 순서를 따른다.
     이력(dbt 호출 단위 전체 이력)은 원본에 그려지지 않았지만 다른 자리에 갈 곳이
     없는 실제 기능이라 마지막 탭으로 남긴다. */
  const MTABS = [['result', '실행 결과'], ['quality', '품질 결과'], ['log', '로그'], ['hist', '이력']];
  const MTAB_KO = { '빌드 정보': 'result', '품질 결과': 'quality', '로그': 'log', '이력': 'hist' };

  pipeDock = function (pp) {
    const g = pgraph(pp), runs = runsG(pp), r = R();

    if (MTAB_KO[S.pipeTab]) S.pipeTab = MTAB_KO[S.pipeTab];
    if (!MTABS.some(([k]) => k === S.pipeTab)) S.pipeTab = 'result';

    const n = S.pipeNodeK && nodeOf(g, S.pipeNodeK);
    const d = n && byId(n.id);
    const rn = (n && runs[n.key]) || { st: 'wait' };

    const p = el(`<div class="dock pdock pl-dock" style="flex:0 1 auto;max-height:calc(100% - 132px)">
      <div class="grip-h" id="gripPH" title="높이 조절"></div>
      <div class="dock-scroll"></div></div>`);
    const scroll = $('.dock-scroll', p);

    const head = el(`<div class="dk-head pl-head-w">
      <div class="pl-dock-h">
        <span class="pl-dock-t trunc ${d ? 'mono' : ''}" title="${esc(d ? d.name : '')}">${esc(d ? d.name : '모델을 선택하세요')}</span>
        ${d ? `<span class="pl-dock-k">${esc(grpOf(d))}</span>${plBadge(rn.st)}` : ''}
        <span class="pl-chip-h"></span>
        <div class="pl-act"></div></div></div>`);
    if (d) $('.pl-chip-h', head).appendChild(plChip(d.phys || '—', d.id));
    const act = $('.pl-act', head);
    if (d) {
      if (r.canPipeEdit && rn.st !== 'wait') {
        act.appendChild(plBtn('재실행', 'secondary', 'rot', () => rerunConfirm(pp, n), { size: 'md' }));
      }
      act.appendChild(plBtn('모델 열기', 'secondary', 'doc', () => {
        S.mView = 'def'; S.mTab = 'SQL'; go('modeling', n.id);
      }, { size: 'md' }));
    }
    scroll.appendChild(head);

    const qn = d ? rulesOf(n.id).filter(x => x.active).length : 0;
    const tabrow = el('<div class="dock-h pl-tabrow"></div>');
    tabrow.appendChild(plTabs(MTABS.map(([k, label]) => ({
      key: k, label,
      badge: k === 'quality' && d ? String(qn) : null,
    })), S.pipeTab, (k) => { S.pipeTab = k; render(); }));
    scroll.appendChild(tabrow);

    const b = el('<div class="dock-b pl-dock-b"></div>');
    const pane = el('<div class="pl-pane"></div>');
    b.appendChild(pane);
    scroll.appendChild(b);

    if (S.pipeTab === 'hist') {
      pane.appendChild(typeof historyView === 'function' ? historyView()
        : el(`<div class="empty">${ic('clock')}<span class="empty-t">실행 이력을 불러올 수 없습니다.</span></div>`));
    } else if (!d) {
      pane.appendChild(el(`<div class="empty">${ic('model')}
        <span class="empty-t">흐름도에서 모델을 선택해 주세요.</span></div>`));
    } else if (S.pipeTab === 'result') {
      const grid = el('<div class="pl-dock-g"></div>');
      pane.appendChild(grid);
      const ord = n.seq != null ? n.seq : execSeq(pp)[n.key];
      const left = el('<div class="col g8"></div>');
      left.appendChild(plKv([
        ['빌드 시간', `<span class="num">${esc(rn.dur || '—')}</span>`],
        ['처리 행 수', `<span class="num">${rn.st === 'ok' && rn.rows != null ? esc(Number(rn.rows).toLocaleString('ko-KR')) + '건'
          : rn.st === 'err' ? '0건 (실패)' : '—'}</span>`],
        ['실행 순서', `<span class="num">${esc(ord != null ? ord + ' / ' + taskCount(pp) : '—')}</span>`],
        ['생성 방식', esc(d.mat === '—' ? 'SOURCE — 외부 적재' : matKo(d.mat))],
      ]));
      grid.appendChild(left);
      grid.appendChild(plModelTrend(d));
    } else if (S.pipeTab === 'log') {

      const wait = rn.st === 'wait' ? '실행하지 않았습니다.'
        : rn.st === 'skip' ? '선행 단계 실패로 건너뜀 (SKIP)'
        : '로그를 불러오는 중…';
      const box = el(`<div class="code" style="max-height:100%">${esc(wait)}</div>`);
      const cap = el('<span class="t11 fnt"></span>');
      pane.appendChild(box);
      pane.appendChild(cap);
      /* 실행 번호는 그 노드가 실제로 돈 실행을 먼저 본다 — 파이프라인의 최신 실행만
         보면, 노드는 성공인데 __runId 가 비어 로그를 못 부르는 경우가 생긴다. */
      const runId = rn.runId || pp.__runId;
      if (rn.st !== 'wait' && rn.st !== 'skip') {
        if (!runId) box.textContent = '실행 ID 가 없어 로그를 불러올 수 없습니다. 화면을 새로고침해 주세요.';
        else api(`/pipelines/${enc(pp.id)}/runs/${enc(runId)}/nodes/${enc(n.id)}/log`)
          .then(r2 => {
            box.textContent = r2.log || '(로그가 비어 있습니다)';
            cap.textContent = r2.log ? 'dbt 실행 로그 원본입니다.' : '';
          })
          .catch(e => { box.textContent = '로그를 불러오지 못했습니다: ' + e.message; });
      }
    } else {
      const rs = rulesOf(n.id).filter(x => x.active);
      if (!rs.length) pane.appendChild(el(`<div class="empty">${ic('shield')}
        <span class="empty-t">등록된 품질 규칙이 없습니다.</span></div>`));
      else {
        const t = el(`<div class="wc-table wc-table--compact"><div class="wc-table__scroll">
          <table><thead><tr><th>규칙</th><th style="width:220px">검사 방식</th>
          <th style="width:80px" class="wc-table__num">위반</th><th style="width:88px">결과</th></tr></thead>
          <tbody></tbody></table></div></div>`);
        const tb = $('tbody', t);
        rs.forEach(x => {

          const tr = el(`<tr style="cursor:pointer">
            <td><span class="t13 trunc">${esc(x.name)}</span></td>
            <td><span class="t11 mono fnt trunc">${esc(x.cond)}</span></td>
            <td class="wc-table__num num">${x.cnt ? esc(x.cnt) + '건' : '—'}</td>
            <td>${x.status === 'ok' ? '<span class="bdg ok">통과</span>'
              : x.status === 'warn' ? '<span class="bdg warn">주의</span>' : '<span class="bdg err">실패</span>'}</td></tr>`);
          tr.onclick = () => go('quality', x.id);
          tb.appendChild(tr);
        });
        pane.appendChild(t);
      }
    }
    return plChrome(p);
  };

  /* ── 빌드 추이 — 처리 행 수(막대) · 빌드 시간(선) ────────────────
     원본의 조합 차트다. 자료는 /history/models/{id} 로, dbt 가 남긴 실행 결과다. */
  const MHIST = {};
  function plModelHist(id) {
    if (MHIST[id]) return MHIST[id];
    const box = MHIST[id] = { loading: true, items: null, err: null };
    api(`/history/models/${enc(id)}?days=90&limit=10`).then(r => { box.items = r.items || []; })
      .catch(e => { box.err = e.message; })
      .finally(() => { box.loading = false; if (S.page === 'pipeline') render(); });
    return box;
  }

  /* 이 칸의 «지금» 은 이력의 마지막 회차다 — 왼쪽 표의 빌드 시간(현재 실행의
     노드 결과)과 출처가 다르므로 여기서 그 값을 끌어다 쓰지 않는다. */
  function plModelTrend(d) {
    const w = el('<div class="col g12" style="min-width:0"></div>');

    const h = plModelHist(d.id);
    const note = (t) => { w.appendChild(el('<span class="sect-t">빌드 추이</span>'));
      w.appendChild(el(`<span class="t12 fnt">${esc(t)}</span>`)); return w; };
    if (h.loading) return note('추이를 불러오는 중…');
    if (h.err) return note('추이를 불러오지 못했습니다: ' + h.err);

    const items = (h.items || []).slice().reverse();      /* 최신이 먼저 오므로 뒤집는다 */
    if (!items.length) return note('빌드 이력이 없습니다.');

    /* 처리 행 수는 실행 엔진이 남길 때만 있다(Spark 는 rows_affected 를 주지 않는다).
       하나도 없으면 그 칸을 아예 만들지 않는다 — 0 으로 채운 막대는 «행이 0건이었다»
       로 읽히는데 실제로는 «세지 않았다» 다. */
    const secs = items.map(x => Number(x.executionTime) || 0);
    const rows = items.map(x => (x.rowsAffected == null ? null : Number(x.rowsAffected)));
    const hasRows = rows.some(v => v != null);

    w.appendChild(plTrendTile({
      label: '빌드 시간', items, values: secs, fmt: sec1,
      caption: `최근 ${items.length}회 · 왼쪽부터 오래된 순`,
    }));
    if (hasRows) w.appendChild(plTrendTile({ label: '처리 행 수', items, values: rows, fmt: cnt }));
    else w.lastChild.appendChild(el('<span class="t12 mut">처리 행 수 기록이 없어 빌드 시간만 표시합니다.</span>'));
    return w;
  }

  /* ── 추이 한 칸 ─────────────────────────────────────────────────
     막대 = 회차별 값, 왼쪽이 과거. 값 하나짜리 계열이라 범례를 두지 않는다
     (제목이 곧 계열 이름이다). 색은 회차의 «상태» 만 말한다 —
     지난 회차는 중립 회색, 마지막 회차는 강조, 실패한 회차는 실패색.

     **두 지표를 한 판에 겹치지 않는다.** 원본은 행 수(막대)와 빌드 시간(선)을 한
     상자에 그렸는데, 두 축의 눈금을 맞출 근거가 없어서 화면이 없는 상관관계를
     지어낸다(초 단위 선이 백만 단위 막대 위에서 오르내리는 것처럼 보였다).
     지표가 둘이면 판을 둘로 나눈다.

     o = { label, items, values, fmt, caption } */
  const sec1 = (v) => (v == null ? '—' : Number(v).toFixed(1) + '초');
  const cnt = (v) => (v == null ? '—' : Number(v).toLocaleString('ko-KR') + '건');
  const HB = 56;                                   /* 막대 칸 높이 */

  function plTrendTile(o) {
    const vals = o.values;
    const known = vals.map(v => v != null);
    const max = Math.max(...vals.filter(v => v != null), 0) || 1;
    const lastI = [...vals.keys()].reverse().find(i => known[i]);
    const shown = vals.filter(v => v != null).slice().sort((a, b) => a - b);
    const mid = shown.length ? shown[Math.floor(shown.length / 2)] : null;
    const maxI = vals.reduce((b, v, i) => (v != null && (b < 0 || v > vals[b]) ? i : b), -1);

    const t = el('<div class="pl-tile"></div>');
    t.appendChild(el(`<div class="pl-tile-h">
      <b>${esc(o.label)}</b>
      ${o.caption ? `<span class="t12 mut sp">${esc(o.caption)}</span>` : ''}</div>`));

    /* 값 + 기준. 마지막 회차가 이 칸의 «지금» 이고, 중앙값이 그것을 읽는 기준이다.
       큰 숫자는 비례 숫자(tabular 아님) — 자릿수를 맞출 상대가 없다. */
    t.appendChild(el(`<div class="pl-tile-v">
      <span class="pl-tile-n">${esc(o.fmt(lastI == null ? null : vals[lastI]))}</span>
      ${mid != null ? `<span class="t12 mut num">중앙값 ${esc(o.fmt(mid))}</span>` : ''}
      ${maxI >= 0 && maxI !== lastI ? `<span class="t12 mut num">최대 ${esc(o.fmt(vals[maxI]))}</span>` : ''}
    </div>`));

    const plot = el(`<div class="pl-plot" style="height:${HB}px"></div>`);
    o.items.forEach((x, i) => {
      const bad = x.status && x.status !== 'success';
      const hh = known[i] ? Math.max(3, Math.round(vals[i] / max * HB)) : 0;
      const tone = bad ? 'var(--w-danger-dot)' : i === lastI ? 'var(--w-success-dot)' : '#D4D8E0';
      /* 칸 전체가 hit 영역이다 — 3px 짜리 막대를 정확히 짚게 하지 않는다 */
      const col = el(`<span class="pl-col" title="${esc(fmtDT(x.ranAt))}\n${esc(o.label)} ${esc(o.fmt(vals[i]))}${bad ? '\n실패' : ''}"></span>`);
      col.appendChild(el(`<i style="height:${hh}px;background:${tone}"></i>`));
      plot.appendChild(col);
    });
    t.appendChild(plot);

    /* 눈금은 양 끝 날짜만. 열 개 칸에 열 개 날짜를 적으면 서로 겹쳐 읽히지 않는다 —
       가운데 값은 막대에 올린 tooltip 이 답한다. */
    const day = (x) => fmtDT(x.ranAt).slice(5, 10);
    t.appendChild(el(`<div class="pl-axis">
      <span>${esc(day(o.items[0]))}</span>
      <span>${esc(day(o.items[o.items.length - 1]))}</span></div>`));


    if (lastI != null && mid && vals[lastI] > mid * 1.5) {
      t.appendChild(el(`<span class="t11 num" style="color:var(--w-warning);font-weight:var(--fw-med)">
        마지막 회차가 중앙값의 ${esc((vals[lastI] / mid).toFixed(1))}배입니다.</span>`));
    }
    return t;
  }


  const _drawPEdges = drawPEdges;
  drawPEdges = function (pp, host, svg, edit, gOv) {
    if (edit) return _drawPEdges(pp, host, svg, edit, gOv);
    const g = gOv || pgraph(pp);
    const sel = S.pipeNodeK;

    const near = plReach(g.edges, sel, 'up');
    plReach(g.edges, sel, 'down').forEach(k => near.add(k));
    near.add(sel);
    svg.innerHTML = '';
    const es = g.edges.filter(e => nodeOf(g, e.from) && nodeOf(g, e.to));
    es.forEach(e => {
      const a = nodeOf(g, e.from), b = nodeOf(g, e.to);
      const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      p.setAttribute('d', bez(a.x + PW, a.y + PH / 2, b.x, b.y + PH / 2 + plInY(es, e, k => nodeOf(g, k).y, PH)));
      p.setAttribute('fill', 'none');
      p.style.stroke = near.has(e.from) && near.has(e.to) && b.kind !== 'marker' ? E_ON : E_OFF;   /* SVG 의 stroke 속성으로는 var() 가 풀리지 않는다 */
      p.setAttribute('stroke-width', '1.4');
      svg.appendChild(p);
    });
  };

  /* 상자 자리와 «상위·하위» 꼬리표. 서버가 준 열·순서는 그대로 쓰고, 간격만 이 화면의
     상자 크기에 맞춘다. 열마다 가장 긴 열의 세로 가운데에 모은다. */
  const _taskGraph = taskGraph;
  taskGraph = function (pp) {
    const g = _taskGraph(pp);
    const xs = [...new Set(g.nodes.map(n => n.x))].sort((a, b) => a - b);
    const cols = xs.map(x => g.nodes.filter(n => n.x === x).sort((a, b) => a.y - b.y));
    const most = Math.max(...cols.map(c => c.length), 1);
    const up = plReach(g.edges, S.pipeNodeK, 'up'), down = plReach(g.edges, S.pipeNodeK, 'down');
    return { edges: g.edges, seq: g.seq, nodes: cols.flatMap((c, k) => c.map((n, i) => ({ ...n,
      x: 16 + k * (PW + 64), y: 24 + ((most - c.length) / 2 + i) * (PH + 8),
      rel: n.kind === 'marker' ? '' : up.has(n.key) ? '상위' : down.has(n.key) ? '하위' : '' }))) };
  };

  /* ── 가공 탭 본문 — 상단 요약 줄 + 캔버스 + 하단 상세 ── */
  pipeTabBody = function () {
    const r = R();
    const ig = ingById(S.openPipe);
    if (ig) return ingTabBody(ig, r);
    S.pipe = S.openPipe;
    S.pipeView = 'flow';
    const pp = PIPES.find(x => x.id === S.pipe);
    if (!pp) return el('<div class="mod-c"></div>');
    const g = pgraph(pp), runs = runsG(pp);

    if (S.pipeNodeK) {
      const n0 = nodeOf(g, S.pipeNodeK);
      if (n0 && (byId(n0.id) || {}).kind === 'source') S.pipeNodeK = null;
    }
    if (!S.pipeNodeK || !nodeOf(g, S.pipeNodeK)) {
      const bad = Object.entries(runs).find(([, v]) => v.st === 'err');
      S.pipeNodeK = bad ? bad[0] : null;
    }

    const center = el('<div class="mod-c col pl-tr" style="min-height:0"></div>');
    const meta = [TRIG_LABEL[pp.trigger] || pp.freq || '수동 실행',
                  pp.last && pp.last !== '실행 전' ? pp.last : '실행 이력 없음',
                  `모델 ${taskCount(pp)}개`,
                  pp.dur && pp.dur !== '—' ? pp.dur : null].filter(Boolean).join(' · ');
    const bar = el(`<div class="mod-bar pl-bar">
      <span class="row g8" id="pdHead" style="min-width:0;flex:1 1 auto;overflow:hidden;cursor:context-menu"
        title="${esc(meta)} — 우클릭: 설정 메뉴">
        ${plBadge(pp.status)}
        <span class="t12 fnt trunc" style="min-width:0">${esc(meta)}</span></span>
      <div class="row g6" style="flex:none">
        ${r.canPipeEdit ? `<button type="button" class="wc-btn wc-btn--md wc-btn--secondary" id="pdCfg">설정</button>` : ''}
        ${r.canPipeEdit ? `<button type="button" class="wc-btn wc-btn--md wc-btn--primary" id="pdRunAll">
          ${ic14(pp.status === 'err' ? 'rot' : 'play')}<span>전체 실행</span></button>` : ''}
        <button class="iconbtn" id="pdMore" title="파이프라인 메뉴">${ic14('dots')}</button>
      </div></div>`);
    center.appendChild(bar);

    const stage = el('<div class="col" style="flex:1 1 0;min-height:120px;overflow:hidden"></div>');
    const canvas = pipeCanvas(pp, false);
    canvas.appendChild(plLegend([['상위', '선택 모델의 상위'], ['하위', '선택 모델의 하위']]));
    stage.appendChild(canvas);
    center.appendChild(stage);
    center.appendChild(pipeDock(pp));

    const openMenu = (x, y) => pipeNodeMenu(pp, x, y);
    const hd = $('#pdHead', center);
    if (hd) hd.oncontextmenu = (e) => { e.preventDefault(); openMenu(e.clientX, e.clientY); };
    const mb = $('#pdMore', center);
    if (mb) mb.onclick = () => { const b0 = mb.getBoundingClientRect(); openMenu(b0.left - 150, b0.bottom + 6); };
    const cf = $('#pdCfg', center); if (cf) cf.onclick = () => pipeCfgModal(pp);
    const ra = $('#pdRunAll', center); if (ra) ra.onclick = () => rerunG(pp, null);
    return center;
  };

  /* ============================================================
     7. 갱신 — 실행이 끝나면 이 화면의 캐시도 낡는다
     ============================================================ */
  const _refresh = refreshRun;
  refreshRun = async function (pp, quiet) {
    const st = await _refresh(pp, quiet);
    if (st === 'success' || st === 'failed') {
      Object.keys(RUNS).forEach(k => delete RUNS[k]);
      Object.keys(MHIST).forEach(k => delete MHIST[k]);
      /* 흐름도는 «비우지» 않는다. 이 갱신은 10초마다 배경에서 돌기 때문에,
         비워 두면 그 다음 그리기가 무엇이든(창 크기 변경·클릭·탭 이동)
         캔버스를 「불러오는 중」 으로 만든다. 보고 있으면 배경으로 바꿔 끼우고,
         보고 있지 않으면 그때 새로 받게 표시만 남긴다. */
      if (S.page === 'pipeline') pdagReload(); else PF.data = null;
    }
    return st;
  };

  /* 흐름을 받아온 시각을 남긴다 — 요약 줄의 «기준» 이 그것이다.
     원본의 «마지막 갱신» 자리인데, 그 값은 «이 화면이 언제의 사실을 보여주고
     있는가» 라 받아온 순간을 적어야 맞는다. 래핑 대신 전체를 다시 쓴다 —
     한 줄(PF.__at) 때문에 요청을 두 번 보낼 이유가 없다. */
  pdagLoad = function () {
    if (PF.loading) return;
    PF.loading = true; PF.err = null;
    api('/pipelines/flow')
      .then(d => { PF.data = d; PF.__at = nowLabel(); PF.__sig = pdagSig(d); })
      .catch(e => { PF.err = e.message; })
      .finally(() => { PF.loading = false; render(); });
  };


  function pdagSig(d) {
    return JSON.stringify((d.nodes || []).map(n => [n.id, n.status])
      .concat((d.edges || []).map(e => [e.from, e.to])));
  }

  function pdagReload() {
    if (PF.loading) return Promise.resolve();
    PF.loading = true;
    return api('/pipelines/flow')
      .then(d => {
        const sig = pdagSig(d);
        const changed = sig !== PF.__sig;
        PF.data = d; PF.__at = nowLabel(); PF.__sig = sig; PF.err = null;
        if (changed && S.page === 'pipeline') render();
      })
      /* 배경 갱신이 실패해도 화면은 건드리지 않는다. 한 번 못 받은 것 때문에
         보고 있던 흐름도를 오류 화면으로 바꾸면, 다음 5초에 성공해도 이미
         놀란 뒤다. 다음 차례에 다시 받는다. */
      .catch(() => {})
      .finally(() => { PF.loading = false; });
  }


  function pdagTick() {
    clearTimeout(PF.__t);
    PF.__t = setTimeout(async () => {
      PF.__t = null;
      if (S.page !== 'pipeline' || S.openPipe !== 'deps') return;   // 안 보면 쉰다
      if (document.visibilityState !== 'visible') { pdagTick(); return; }
      await pdagReload();
      if (((PF.data || {}).nodes || []).some(n => n.status === 'run')) pdagTick();
    }, 5000);
  }

  /* 도움말 — 바뀐 조작을 반영한다 */
  if (typeof HELP === 'object' && HELP.pipeline) {
    HELP.pipeline.items = [
      '왼쪽 목록은 INGEST(수집)와 TRANSFORM(가공) 두 단계입니다. 이름으로 검색하고, 영역 제목을 클릭하여 접습니다.',
      '새 파이프라인은 왼쪽 위의 「파이프라인 생성」에서 시작합니다. 실행할 모델은 데이터맵에서 선택합니다.',
      '흐름도의 점과 오른쪽 문구는 현재 상태입니다. 선택한 항목의 선행·후속 작업이 표시됩니다.',
      '카드를 클릭하면 아래에 상세가 열리고, 상세 열기 를 클릭하면 탭으로 열립니다.',
      '연결 편집 을 켜면 연결점을 드래그해 선행 연결을 추가하고, 연결 라벨을 클릭해 해제합니다.',
      '수집 → 가공 연결은 모델의 원천 참조로 자동 생성되며 직접 편집할 수 없습니다.',
      '가공 탭에서 모델 카드를 클릭하면 그 모델의 빌드 결과·품질 결과·로그를 확인합니다.',
    ];
  }
})();
