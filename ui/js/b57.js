
(function () {

  /* ============================================================
     1. 공통 조각
     ============================================================ */


  const CK = {
    api:  { label: 'REST API',    icon: 'link', unit: '커넥터' },
    file: { label: '파일 업로드', icon: 'doc',  unit: '커넥터' },
  };
  const CKINDS = ['api', 'file'];
  const ckOf = (j) => CK[j.kind] || CK.api;

  /* 적재 방식과 수집 범위는 다른 축이다.
       적재 방식(mode)   증분 적재 · 전체 적재  — 가져온 행을 테이블에 어떻게 넣나
       수집 범위(scope)  증분 수집 · 전체 수집  — 원천에서 얼마나 끌어오나
     둘을 한 줄로 합치면 «전체 적재 + 증분 수집» 같은 실제 조합을 적을 수 없다.
     이름이 비슷해 헷갈리므로 화면에서는 항상 «적재 방식» · «수집 범위» 라는
     제목을 함께 달아 어느 축인지 먼저 보이게 한다. */
  const LOAD_MODE  = { append: '증분 적재', overwrite: '전체 적재' };
  const SCOPE_MODE = { full: '전체 수집', incremental: '증분 수집' };
  const AUTH_LABEL = { '': '없음', bearer: 'Bearer 토큰', header: '헤더 키', param: '쿼리 파라미터' };

  /* 상태. 디자인의 정상 · 미확인 · 실패 에 이 앱이 실제로 아는 두 가지를 더한다
     (실행 중 · 예약 꺼짐). 색은 파이프라인 화면(b56)과 같은 값이라 메뉴를 오가도
     같은 점이 같은 뜻으로 읽힌다. */
  const CST = {
    ok:   { label: '정상',      fg: 'var(--w-success)', bg: 'var(--w-success-soft)' },
    run:  { label: '실행 중',   fg: 'var(--w-info)',    bg: 'var(--w-info-soft)' },
    err:  { label: '실패',      fg: 'var(--w-danger)',  bg: 'var(--w-danger-soft)' },
    warn: { label: '미확인',    fg: 'var(--w-text-2)',  bg: 'var(--w-hover)' },
    off:  { label: '예약 꺼짐', fg: 'var(--w-text-3)',  bg: 'var(--w-hover)' },
  };
  const CSTS = ['ok', 'run', 'err', 'warn', 'off'];

  /* «예약이 꺼져 있다» 고 말할 수 있는 경우.

     j.paused 는 Airflow DAG 의 pause 플래그를 그대로 내린 값이라, 수동 실행으로
     만든 커넥터도 늘 true 다(예약이 없으니 DAG 을 꺼 두는 것이 정상이다).
     그것을 그대로 «예약 꺼짐» 이라고 적으면, 사용자가 수동으로 고른 설정이
     고장난 상태처럼 보인다. 예약 실행으로 정해 둔 커넥터가 꺼졌을 때만 그렇게 말한다. */
  const cnPaused = (j) => j.kind === 'api' && j.trigger_type === 'schedule' && j.paused === true;

  /* 이 커넥터는 지금 어떤가.

     «미확인» 은 실패가 아니다 — 한 번도 적재된 적이 없어서 정말로 붙는지
     아무도 모르는 상태다. 그래서 회색이고, 다음 행동은 «고치기» 가 아니라 «연결 확인» 이다. */
  function cnState(j) {
    const chk = CHECK[j.id];
    if (chk && chk.state === 'err') return 'err';
    if (j.kind === 'file') {
      // 파일 커넥터에는 예약 실행이 없다. 적재된 적이 있으면(SOURCE 가 생겼으면) 정상이다.
      if (cnSource(j)) return 'ok';
      return chk && chk.state === 'ok' ? 'ok' : 'warn';
    }
    const st = RUN_ST[(j.lastRun || {}).state];
    if (st === 'run') return 'run';
    if (st === 'err') return 'err';
    if (st === 'ok') return cnPaused(j) ? 'off' : 'ok';
    // 행이 0건이어도 «붙는다» 는 확인된 것이다. 그 조건에 자료가 없는 것과
    // 커넥터가 고장난 것을 같은 색으로 칠하면 확인 자체가 쓸모없어진다.
    if (chk && (chk.state === 'ok' || chk.state === 'empty')) return cnPaused(j) ? 'off' : 'ok';
    return cnPaused(j) ? 'off' : 'warn';
  }

  const cnBadge = (st) => `<span class="wc-badge" style="background:${CST[st].bg};color:${CST[st].fg}">`
    + `<span class="wc-badge__dot"></span>${CST[st].label}</span>`;
  const cnTag = (t) => `<span class="wc-tag cn-tag">${esc(t)}</span>`;

  function cnBtn(label, kind, icon, onclick, o) {
    const b = el(`<button type="button" class="wc-btn wc-btn--${kind} wc-btn--${(o && o.size) || 'sm'}"`
      + `${o && o.title ? ` title="${esc(o.title)}"` : ''}>`
      + `${icon ? ic14(icon) : ''}<span>${esc(label)}</span></button>`);
    if (o && o.off) b.disabled = true;
    else if (onclick) b.onclick = onclick;
    return b;
  }

  /* 속성 표 — 상세의 왼쪽 2열. rows = [[라벨, 값HTML]]. 값이 없는 줄은 넣지 않는다. */
  function cnKv(rows) {
    const t = el('<div class="cn-kv"></div>');
    rows.filter(Boolean).forEach(([k, v]) => t.appendChild(el(
      `<div class="cn-kv-r"><span class="cn-kv-k">${esc(k)}</span>`
      + `<span class="cn-kv-v">${v}</span></div>`)));
    return t;
  }

  /* 카드 틀 — DS 의 .wc-card 를 쓰되 머리·바닥을 여기서 한 번만 조립한다 */
  function cnCard(title, o) {
    const c = el(`<div class="wc-card cn-card">
      <div class="wc-card__head"><div style="min-height:0;justify-content:center">
        <span class="wc-card__title">${esc(title)}</span>
        ${o && o.sub ? `<span class="wc-card__sub">${esc(o.sub)}</span>` : ''}</div></div>
      <div class="wc-card__body ${o && o.flush ? 'wc-card__body--flush' : ''}"></div></div>`);
    if (o && o.right) $('.wc-card__head', c).appendChild(o.right);
    return c;
  }

  const cnBody = (card) => $('.wc-card__body', card);

  /* 시각. 서버가 주는 값이 두 갈래다 — 실행 시각은 ISO 문자열(시간대 포함),
     만든·고친 시각은 epoch 초(float)다. 한 곳에서 흡수한다. */
  const cnAt = (v) => (v == null || v === '' ? ''
    : shortTime(typeof v === 'number' ? new Date(v * 1000) : v));

  /* ============================================================
     2. 파생 사실 — 커넥터 → SOURCE → 데이터 모델 → 파이프라인
     ------------------------------------------------------------
     원본의 «파이프라인 N개에서 사용» 은 커넥터가 파이프라인을 직접 안다고
     전제하는데, 실제 사슬은 한 칸 더 길다. 커넥터가 적재한 테이블이 SOURCE 가
     되고, 그 SOURCE 를 참조하는 데이터 모델이 생기고, 그 모델을 만드는
     파이프라인이 따로 있다. 그 사슬을 그대로 따라간다.
     ============================================================ */

  function cnSource(j) {
    return D.find(d => d.kind === 'source' && (d.id === j.target || d.phys === j.phys)) || null;
  }

  function cnModels(j) {
    const src = cnSource(j);
    return src ? D.filter(d => (d.up || []).includes(src.id)) : [];
  }

  /* 그 모델들을 만드는 파이프라인. 한 모델을 여러 파이프라인이 만들지는 않지만
     («한 모델의 적재는 파이프라인 하나»), 커넥터 하나가 여러 모델을 먹이면
     파이프라인도 여럿이 된다. */
  function cnPipes(j) {
    const ids = new Set(cnModels(j).map(m => m.id));
    if (!ids.size) return [];
    return PIPES.filter(p => (p.targets || []).some(t => ids.has(t)));
  }

  /* ---------------------------------------------------------- 수집 데이터

     적재된 결과를 웨어하우스에서 직접 읽는다(/catalog/{id}/preview). 원본이
     «원본 응답에서 앞 4건» 이라고 한 자리인데, 응답 표본보다 **실제로 들어간
     값**이 이 화면에서 더 쓸모 있다 — 연결이 되는지는 위저드의 연결 테스트가
     답하고, 상세가 답해야 할 것은 «지금 저 테이블에 무엇이 들어 있는가» 다. */
  const PREV = {};

  function cnPreview(j) {
    const src = cnSource(j);
    if (!src) return null;
    const c = PREV[j.id];
    if (c) return c;
    const box = PREV[j.id] = { loading: true, cols: null, rows: null, err: null, total: null };
    api(`/catalog/${enc(src.id)}/preview?limit=5`)
      .then(r => {
        box.cols = r.columns || [];
        box.rows = r.rows || [];
        box.total = r.totalRows;
      })
      .catch(e => { box.err = e.message; })
      .finally(() => { box.loading = false; if (S.page === 'ingest') render(); });
    return box;
  }

  /* ---------------------------------------------------------- 버전 이력

     커넥터의 정의는 이 DB 에만 있다(모델은 SQL 파일이 원천이라 되돌릴 근거가 밖에
     있지만, 커넥터는 없다). 그래서 서버가 저장할 때마다 그때의 정의를 통째로
     남긴다 — 화면은 그것을 읽기만 한다. */
  const VERS = {};

  function cnVersions(j) {
    const c = VERS[j.id];
    if (c) return c;
    const box = VERS[j.id] = { loading: true, items: null, err: null };
    api(`/ingest/jobs/${enc(j.id)}/versions?limit=6`)
      .then(r => { box.items = r.items || []; })
      .catch(e => { box.err = e.message; })
      .finally(() => { box.loading = false; if (S.page === 'ingest') render(); });
    return box;
  }

  /* ---------------------------------------------------------- 자격증명

     비밀 값은 커넥터가 아니라 여기에 산다. 커넥터는 참조(credential_id)만 들고,
     서버가 요청을 보낼 때 펼친다 — 같은 키를 쓰는 커넥터가 여럿이어도 사본이
     생기지 않고, 키를 갈 때 한 곳만 고치면 된다. 만료일도 키의 속성이라 여기 있다. */
  const CREDS = [];

  async function loadCreds() {
    try {
      const r = await api('/credentials');
      CREDS.splice(0, CREDS.length, ...(r.items || []));
    } catch (e) { console.warn('[Data Mates] 자격증명을 불러오지 못했습니다.', e); }
  }
  loadCreds();

  const credById = (id) => CREDS.find(c => c.id === id) || null;

  /* 만료 한 줄. 서버가 정한 state(ok · soon · expired · none)를 그대로 읽는다 —
     «며칠 남으면 주의» 를 화면이 다시 정하면 목록과 상세가 다른 색을 칠한다. */
  function credExpiry(c) {
    if (!c || !c.expiresAt) return '<span class="cn-mute">만료 없음</span>';
    const d = String(c.expiresAt).slice(0, 10).replace(/-/g, '.');
    if (c.state === 'expired') {
      return `<span style="color:var(--w-danger)">${esc(d)} 만료됨</span>`;
    }
    if (c.state === 'soon') {
      return `<span style="color:var(--w-warning)">${esc(d)} 만료 · ${c.daysLeft}일 남음</span>`;
    }
    return `<span class="cn-mute">${esc(d)} 만료</span>`;
  }

  /* ---------------------------------------------------------- 연결 확인

     서버에 «마지막으로 언제 붙어 봤는가» 를 남기는 자리가 없다. 그래서 확인은
     기록을 읽는 일이 아니라 **지금 두드리는 일**이다. 결과는 이 세션 동안만
     기억하고, 화면에도 그렇게 적는다(«이번 세션»). */
  const CHECK = {};

  async function cnCheck(j) {
    if (j.kind === 'file') {
      // 파일 커넥터는 붙을 원천이 없다 — 파일을 올릴 때 그 자리에서 읽는다.
      CHECK[j.id] = { state: 'skip', at: nowLabel(), msg: '파일 커넥터는 연결 확인 대상이 아닙니다.' };
      return CHECK[j.id];
    }
    const t0 = Date.now();
    try {
      const r = await api('/ingest/preview', {
        method: 'POST',
        body: JSON.stringify({ kind: 'api', config: j.config || {}, job_id: j.id }),
      });
      const cols = (r.columns || []).length;

      CHECK[j.id] = { state: cols ? 'ok' : 'empty', at: nowLabel(), ms: Date.now() - t0,
                      rows: r.sampled, cols, probe: r.probe || null };
    } catch (e) {
      CHECK[j.id] = { state: 'err', at: nowLabel(), ms: Date.now() - t0,
                      msg: e.message || '요청이 실패했습니다.' };
    }
    return CHECK[j.id];
  }

  /* 일괄 확인이 도는 중인가. 버튼의 DOM 이 아니라 여기에 담는다 —
     render() 가 페이지를 통째로 다시 만들어 버튼 노드가 매번 갈리기 때문이다.
     («버튼이 아직 화면에 붙어 있나» 로 중단을 판단하면 첫 한 건만 확인하고 멈춘다.) */
  let CHECKING = null;                        // null | { done, total, id: 지금 확인 중인 커넥터 }

  /* 연결 일괄 확인 — API 커넥터를 하나씩 두드린다. 동시에 던지지 않는다:
     같은 공공 API 를 여러 커넥터가 쓰는 경우가 흔해서, 한꺼번에 나가면
     초당 호출 제한에 걸려 «실패» 가 원천 탓인지 우리 탓인지 알 수 없게 된다. */
  async function cnCheckAll(jobs) {
    if (CHECKING) return;
    const list = (jobs || ING).filter(j => j.kind === 'api');
    if (!list.length) { toast('확인할 REST API 커넥터가 없습니다.'); return; }
    CHECKING = { done: 0, total: list.length };
    let bad = 0, empty = 0;
    for (let i = 0; i < list.length; i++) {
      CHECKING.id = list[i].id;
      render();
      const r = await cnCheck(list[i]);
      // 0건은 «못 쓴다» 가 아니다 — 붙었고 인증도 통했고, 그 조건에 자료가 없을 뿐이다.
      if (r.state === 'err') bad++;
      else if (r.state === 'empty') empty++;
      CHECKING.done = i + 1;
      if (S.page !== 'ingest') break;         // 화면을 떠났으면 그만둔다
    }
    CHECKING = null;
    const n = list.length;
    toast(bad ? `${n}개 중 ${bad}개가 연결에 실패했습니다.`
          : empty ? `${n}개 모두 연결됩니다. ${empty}개는 조건에 해당하는 데이터가 없습니다.`
          : `${n}개 모두 연결됩니다.`,
          bad ? 'warn' : '');
    render();
  }

  /* 카드·상세가 함께 쓰는 «연결 확인» 한 줄 */
  /* 확인에 쓴 조건을 사람이 읽는 한 줄로. 0건일 때 «어떤 조건으로 0건인가» 가
     곧 다음 단서라, 숨기면 사용자가 주소부터 다시 뒤지게 된다. */
  function cnProbeLine(c) {
    const p = c && c.probe;
    if (!p || !Object.keys(p).length) return '';
    return ' ' + Object.entries(p).map(([k, v]) => `${k}=${v}`).join(' · ');
  }

  function cnCheckLine(j) {
    const c = CHECK[j.id];
    if (!c) return '<span class="cn-mute">미확인</span>';
    if (c.state === 'skip') return `<span class="cn-mute">${esc(c.msg)}</span>`;
    const when = ` <span class="cn-mute">· ${esc(c.at)} (이번 세션)</span>`;
    if (c.state === 'err') return `<span style="color:var(--w-danger)">연결 실패</span>${when}`;
    if (c.state === 'empty') {
      return '<span style="color:var(--w-success)">연결됨</span>'
        + `<span class="cn-mute"> · 조건에 해당하는 데이터 없음${esc(cnProbeLine(c))}`
        + ` · ${esc(c.at)} (이번 세션)</span>`;
    }
    return '<span style="color:var(--w-success)">연결됨</span>'
      + ` <span class="cn-mute">· 컬럼 ${c.cols}개 · ${esc(c.at)} (이번 세션)</span>`;
  }

  /* 최근 실행 한 줄 — 예약 실행은 파이프라인이 돌린다. 여기서는 결과만 읽는다. */
  function cnRunLine(j, short) {
    if (j.kind === 'file' && short) return '<span class="cn-mute">업로드 시 적재</span>';
    if (j.kind === 'file') return '<span class="cn-mute">파일 업로드 시 적재</span>';
    const r = j.lastRun;
    if (!r || !(r.end || r.start)) return '<span class="cn-mute">실행 이력 없음</span>';
    const st = RUN_ST[r.state] || 'wait';
    const when = cnAt(r.end || r.start).slice(short ? 5 : 0);
    const took = r.seconds != null ? ' · ' + durLabel(r.seconds) : '';
    if (st === 'err') return `<span style="color:var(--w-danger)">실패</span> <span class="cn-mute">· ${esc(when)}</span>`;
    if (st === 'run') return `<span style="color:var(--w-info)">실행 중</span>`;
    return `<span class="cn-mute">${esc(when)}${esc(took)}</span>`;
  }


  /* ============================================================
     3. 서비스 메뉴
     ============================================================ */

  S.cnFKind = S.cnFKind || 'all';
  S.cnFStat = S.cnFStat || 'all';
  S.cnPick = S.cnPick || {};                  // 표에서 고른 커넥터 { id: true }
  S.cnNotice = S.cnNotice !== false;

  function cnNav() {
    const list = (k) => () => { S.openIng = 'list'; S.cnFKind = k; render(); };
    const on = (k) => S.openIng !== 'wiz' && S.cnFKind === k;
    /* 만들던 것이 있으면 버리지 않고 그 자리로 돌아간다 — 목록을 잠깐 보러 나왔을 수 있다 */
    const act = WIZ ? { label: WIZ.job ? '수정 계속' : '등록 계속', go: () => { S.openIng = 'wiz'; render(); } }
      : { label: '커넥터 생성', go: () => openWizard(null) };
    return svcNav(act, [
      ['커넥터', [{ label: '커넥터 목록', icon: 'tbl', n: ING.length, on: on('all'), go: list('all') }]
        .concat(CKINDS.map(k => ({ label: CK[k].label, icon: CK[k].icon,
          n: ING.filter(j => j.kind === k).length, on: on(k), go: list(k) })))],
      ['연결', [{ label: '자격증명 관리', icon: 'set', n: CREDS.length, go: () => credModal(null) }]],
    ]);
  }

  const cnClose = () => { S.openIng = 'list'; render(); };
  const cnOpen = (j) => { openIngTab(j.id); const p = $('.cn-panel'); if (p) p.focus(); };


  /* ============================================================
     4. 커넥터 목록
     ============================================================ */

  const cnAuthLabel = (j) => AUTH_LABEL[(j.kind === 'api' && ((j.config || {}).auth || {}).kind) || ''] || '없음';

  /* 표 한 칸에 들어가는 연결 확인 결과. 긴 설명은 title 과 상세 패널이 맡는다. */
  function cnCheckCell(j) {
    if (CHECKING && CHECKING.id === j.id) return '<span class="cn-mute">확인 중…</span>';
    const c = CHECK[j.id];
    if (!c || c.state === 'skip') return '<span class="cn-mute">미확인</span>';
    if (c.state === 'err') return `<span class="cn-bad" title="${esc(c.msg)}">${esc(c.at)} 응답 없음</span>`;
    return `<span class="cn-mute">${esc(c.at)} ${c.state === 'empty' ? '자료 없음' : '정상'}</span>`;
  }

  function cnUse(j) {
    const m = cnModels(j).length, p = cnPipes(j).length;
    return [m && `모델 ${m}`, p && `파이프라인 ${p}`].filter(Boolean).join(' · ') || '없음';
  }

  function cnRow(j) {
    const tr = el(`<tr class="${S.openIng === j.id ? 'is-selected' : ''}">
      <td class="wc-table__check"><input type="checkbox" aria-label="${esc(j.name)} 선택" ${S.cnPick[j.id] ? 'checked' : ''}></td>
      <td><button class="cn-nm" title="${esc(j.name)}"><i>${ic(ckOf(j).icon)}</i><b>${esc(j.name)}</b></button></td>
      <td class="mono" title="${esc(j.phys)}">${esc(j.phys)}</td>
      <td>${esc(LOAD_MODE[j.mode] || j.mode)} · 컬럼 ${(j.columns || []).length}개</td>
      <td class="cn-mute">${esc(cnAuthLabel(j))}</td>
      <td>${cnCheckCell(j)}</td><td>${cnRunLine(j, true)}</td>
      <td class="cn-mute">${esc(cnUse(j))}</td><td>${cnBadge(cnState(j))}</td></tr>`);
    $('input', tr).onchange = (e) => {
      if (e.target.checked) S.cnPick[j.id] = true; else delete S.cnPick[j.id];
      render();
    };
    tr.onclick = (e) => { if (!e.target.closest('.wc-table__check')) cnOpen(j); };
    return tr;
  }

  async function cnDeleteMany(jobs) {
    const ok = await confirmModal({
      title: '커넥터 삭제',
      body: `${jobs.map(j => j.name).join(', ')} — ${jobs.length}개를 삭제합니다. 이미 적재된 테이블은 그대로 유지됩니다.`,
      ok: '삭제', danger: true, tone: 'warn',
    });
    if (!ok) return;
    let n = 0;
    try {
      for (const j of jobs) { await api(`/ingest/jobs/${enc(j.id)}`, { method: 'DELETE' }); delete S.cnPick[j.id]; n++; }
      toast(`${n}개를 삭제했습니다.`);
    } catch (e) { fail(e); }
    if (!n) return;
    await loadIngest();
    await boot({ keep: true });
    render();
  }

  ingListView = function () {
    const main = el('<main class="wc-shell__main cn-scroll" data-k="list"></main>');
    const body = qHead(main, {
      title: '수집 커넥터',
      sub: `전체 ${ING.length}개`,
      actions: [CHECKING
        ? cnBtn(`확인 중… ${CHECKING.done}/${CHECKING.total}`, 'secondary', 'rot', null, { size: 'md', off: true })
        : ING.length && cnBtn('연결 일괄 확인', 'secondary', 'link', () => cnCheckAll(), { size: 'md' })],
    });

    /* ── 빈 화면 ── */
    if (!ING.length) {
      const empty = el(`<div class="wc-card cn-empty">
        <span class="cn-empty-i">${ic('link')}</span>
        <div class="t13 b6">커넥터가 없습니다.</div>
        <div class="t12 fnt cn-empty-d">
          적재한 테이블은 <b>SOURCE</b> 로 등록되며 데이터 모델의 입력으로 사용합니다.<br>
          원본 그대로 적재하며, 정제는 데이터 모델에서 처리합니다.</div>
      </div>`);
      empty.appendChild(cnBtn('커넥터 생성', 'primary', 'plus', () => openWizard(null), { size: 'md' }));
      body.appendChild(empty);
      return main;
    }

    const by = (st) => ING.filter(j => cnState(j) === st);
    const kindN = (k) => ING.filter(j => j.kind === k).length;
    const bad = by('err');
    const last = ING.map(j => (j.lastRun || {}).end || (j.lastRun || {}).start || '').sort().pop();
    const kp = el('<div class="kpis"></div>');
    kp.appendChild(qKpi('커넥터', ING.length, CKINDS.map(k => `${CK[k].label} ${kindN(k)}`).join(' · ')));
    kp.appendChild(qKpi('연결 정상', by('ok').length, `전체 ${ING.length}개 중`));
    kp.appendChild(qKpi('연결 실패', bad.length,
      bad.length ? bad.slice(0, 2).map(j => j.name).join(', ') + (bad.length > 2 ? ` 외 ${bad.length - 2}개` : '') : '실패한 커넥터 없음',
      { tone: bad.length ? 'var(--w-danger)' : '', go: bad.length ? () => { S.cnFStat = 'err'; render(); } : null }));
    kp.appendChild(qKpi('최근 실행', last ? hhmm(last) : '—', last ? fmtDT(last).slice(0, 10) : '실행 이력 없음'));
    body.appendChild(kp);

    /* ── 안내 줄 — 이 화면과 파이프라인의 경계 ── */
    if (S.cnNotice) {
      const note = el(`<div class="note info cn-note">${ic14('info')}
        <span class="f1">커넥터는 연결과 적재 규칙만 정의합니다. 수집 주기와 실행은 데이터 파이프라인에서 관리합니다.</span></div>`);
      note.appendChild(cnBtn('파이프라인으로 이동', 'text', null, () => go('pipeline')));
      const x = el(`<button class="iconbtn" title="안내 닫기" aria-label="안내 닫기">${ic14('x')}</button>`);
      x.onclick = () => { S.cnNotice = false; render(); };
      note.appendChild(x);
      body.appendChild(note);
    }

    /* ── 거르기 + 표 ── */
    const q = (S.cnQ || '').trim().toLowerCase();
    const inKind = ING.filter(j => (S.cnFKind === 'all' || j.kind === S.cnFKind)
      && (!q || j.name.toLowerCase().includes(q) || String(j.phys || '').toLowerCase().includes(q)));
    const nOf = (s) => inKind.filter(j => cnState(j) === s).length;
    if (S.cnFStat !== 'all' && !nOf(S.cnFStat) && !by(S.cnFStat).length) S.cnFStat = 'all';
    const shown = inKind.filter(j => S.cnFStat === 'all' || cnState(j) === S.cnFStat);

    const card = el(`<section class="wc-card cn-list"><div class="cn-filter">
      <div class="srch">${ic('search')}<input class="inp" id="cnQ" aria-label="커넥터 검색"
        placeholder="커넥터명 또는 적재 대상 검색" value="${esc(S.cnQ || '')}"></div></div></section>`);
    const bar = $('.cn-filter', card);
    /* 정상·실패·미확인은 늘 보이고, 나머지 둘은 있을 때만 — 없는 상태의 칩은 소음이다 */
    const sts = CSTS.filter(s => !['run', 'off'].includes(s) || by(s).length);
    bar.appendChild(fChips('연결 상태', [['전체', inKind.length]].concat(sts.map(s => [CST[s].label, nOf(s), s === 'err' ? 'err' : ''])),
      S.cnFStat === 'all' ? '전체' : CST[S.cnFStat].label,
      v => { S.cnFStat = CSTS.find(s => CST[s].label === v) || 'all'; render(); }));
    const ty = el(`<select class="sel" aria-label="유형"><option value="all">유형 전체</option>${
      CKINDS.map(k => `<option value="${k}" ${S.cnFKind === k ? 'selected' : ''}>${CK[k].label}</option>`).join('')}</select>`);
    ty.onchange = () => { S.cnFKind = ty.value; render(); };
    bar.appendChild(ty);
    const clear = () => { S.cnQ = ''; S.cnFKind = S.cnFStat = 'all'; render(); };
    bar.appendChild(el(`<span class="cn-hits">조회 <b>${shown.length}</b>건</span>`));
    if (q || S.cnFKind !== 'all' || S.cnFStat !== 'all') bar.insertBefore(cnBtn('필터 초기화', 'text', null, clear), bar.lastChild);
    body.appendChild(card);
    const inp = $('#cnQ', bar);
    inp.oninput = (e) => {
      S.cnQ = e.target.value;
      const c = e.target.selectionStart;
      render();
      const i2 = $('#cnQ');
      if (i2) { i2.focus(); i2.setSelectionRange(c, c); }
    };

    if (!shown.length) {
      const e = el(`<div class="empty" style="padding:40px">${ic('search')}
        <span class="empty-t">조건에 맞는 커넥터가 없습니다.</span></div>`);
      e.appendChild(cnBtn('필터 초기화', 'secondary', null, clear));
      card.appendChild(e);
      return main;
    }

    const t = qTable([{ check: true }, { label: '커넥터', w: 160 }, { label: '적재 대상' }, { label: '적재 방식', w: 140 }, { label: '인증', w: 84 },
      { label: '연결 확인', w: 130 }, { label: '최근 실행', w: 180 }, { label: '사용처', w: 150 }, { label: '상태', w: 100 }], 'compact', true);
    t.classList.add('q-flushtable', 'cn-tb', 'wc-table--clickable');
    const all = shown.every(j => S.cnPick[j.id]);
    const allBox = el(`<input type="checkbox" aria-label="보이는 커넥터 모두 선택" ${all ? 'checked' : ''}>`);
    allBox.indeterminate = !all && shown.some(j => S.cnPick[j.id]);
    allBox.onchange = () => { shown.forEach(j => { if (all) delete S.cnPick[j.id]; else S.cnPick[j.id] = true; }); render(); };
    $('th', t).appendChild(allBox);
    CKINDS.forEach(kind => {
      const items = shown.filter(j => j.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
      if (!items.length) return;
      qBody(t).appendChild(el(`<tr class="cn-grp"><td></td><td colspan="8">${CK[kind].label} <span>${items.length}개</span></td></tr>`));
      items.forEach(j => qBody(t).appendChild(cnRow(j)));
    });
    card.appendChild(t);

    /* ── 고른 것에 할 일 ── */
    const picked = ING.filter(j => S.cnPick[j.id]);
    if (picked.length) {
      const foot = el(`<div class="cn-sel"><b>${picked.length}개 선택됨</b></div>`);
      const api = picked.filter(j => j.kind === 'api');
      foot.appendChild(cnBtn('연결 확인', 'secondary', 'link', () => cnCheckAll(picked),
        { off: !api.length || !!CHECKING, title: api.length ? '' : '파일 커넥터는 연결 확인 대상이 아닙니다.' }));
      foot.appendChild(cnBtn('삭제', 'secondary', 'trash', () => cnDeleteMany(picked)));
      foot.appendChild(cnBtn('선택 해제', 'text', null, () => { S.cnPick = {}; render(); }));
      card.appendChild(foot);
    }
    return main;
  };


  /* ============================================================
     5. 자격증명 관리
     ------------------------------------------------------------
     원본 «연결 정보» 카드의 «자격증명 관리» 가 여는 곳이다. 목록 한 장에서
     더하고 고치고 지운다 — 항목이 보통 한둘이라 별도 화면을 만들 이유가 없다.

     비밀 값은 저장 뒤 다시 내려오지 않는다(서버가 응답에 싣지 않는다).
     그래서 수정할 때 인증 값 칸은 «저장됨» 으로 비워 두고, 비운 채로 저장하면
     기존 값이 그대로 남는다.
     ============================================================ */

  const CRED_KIND = { param: '쿼리 파라미터', header: '헤더 키', bearer: 'Bearer 토큰' };

  function credModal(onPick) {
    const { m, close } = modal(`<div class="modal-h">
        <span class="modal-t">자격증명 관리</span>
        <button class="iconbtn sp" data-close>${ic('x')}</button></div>
      <div class="modal-b"><div class="col g12" id="crBody"></div></div>
      <div class="modal-f"><button class="btn sp" data-close>닫기</button></div>`);

    const body = $('#crBody', m);
    let editing = null;                       // null | 'new' | credential id

    function paint() {
      body.innerHTML = '';

      body.appendChild(el(`<div class="t12 fnt" style="line-height:1.7">
        커넥터는 등록된 자격증명을 <b>참조</b> 합니다. 자격증명 변경 시 연결된 모든 커넥터에 적용됩니다.</div>`));

      if (!CREDS.length) {
        body.appendChild(el(`<div class="t12 fnt" style="padding:14px 0">등록된 자격증명이 없습니다.</div>`));
      } else {
        const list = el('<div class="wc-list wc-list--divided" style="border:1px solid var(--line);border-radius:var(--r-m)"></div>');
        CREDS.forEach(c => {
          const row = el(`<div class="wc-list__item cn-li" style="align-items:center">
            <div class="wc-list__main">
              <div class="wc-list__title trunc">${esc(c.name)}</div>
              <div class="wc-list__desc">${esc(CRED_KIND[c.kind] || c.kind)}${
                c.param ? ` · <span class="mono">${esc(c.param)}</span>` : ''} · ${credExpiry(c)}</div>
              ${c.usedBy.length ? `<div class="wc-list__desc cn-mute">커넥터 ${c.usedBy.length}개가 사용 — ${esc(c.usedBy.slice(0, 3).join(', '))}</div>`
                : '<div class="wc-list__desc cn-mute">사용 커넥터 없음</div>'}
            </div>
            <span class="row g4" style="flex:none"></span></div>`);
          const acts = $('.row.g4', row);
          if (onPick) {
            acts.appendChild(cnBtn('선택', 'primary', null, () => { close(); onPick(c); }));
          }
          acts.appendChild(cnBtn('수정', 'secondary', null, () => { editing = c.id; paint(); }));
          const del = el(`<button class="iconbtn" title="삭제">${ic14('trash')}</button>`);
          del.onclick = async () => {
            const ok = await confirmModal({
              title: '자격증명 삭제',
              body: `${c.name} 을(를) 삭제합니다.`
                + (c.usedBy.length ? ` 커넥터 ${c.usedBy.length}개가 사용 중이므로 삭제할 수 없습니다.` : ''),
              ok: '삭제', danger: true, tone: 'warn',
            });
            if (!ok) return;
            try {
              await api(`/credentials/${enc(c.id)}`, { method: 'DELETE' });
              toast(`${c.name} 을(를) 삭제했습니다.`);
              await loadCreds(); paint(); render();
            } catch (e) { fail(e); }
          };
          acts.appendChild(del);
          list.appendChild(row);
        });
        body.appendChild(list);
      }

      if (!editing) {
        const add = cnBtn('자격증명 추가', 'secondary', 'plus',
                          () => { editing = 'new'; paint(); }, { size: 'md' });
        body.appendChild(add);
        return;
      }

      /* ── 편집 폼 ── */
      const cur = editing === 'new' ? null : credById(editing);
      const form = el(`<div class="wz-form" style="border-top:1px solid var(--line-2);padding-top:14px">
        ${fld('이름', inp('crName', cur ? cur.name : '', '예) 공공데이터포털 서비스 키'), { req: true,
          msg: '계정을 식별할 수 있는 이름을 입력해 주세요.' })}
        <div class="wz-row" style="grid-template-columns:200px minmax(0,1fr)">
          ${fld('인증 방식', sel('crKind', cur ? cur.kind : 'param',
            [['param', '쿼리 파라미터'], ['header', '헤더 키'], ['bearer', 'Bearer 토큰']]))}
          <div id="crParamBox" style="${(cur ? cur.kind : 'param') === 'bearer' ? 'display:none' : ''}">
            ${fld('파라미터·헤더 이름', inp('crParam', cur ? cur.param : '', 'serviceKey', 'mono'), { req: true })}</div>
        </div>
        <div class="wz-row" style="grid-template-columns:minmax(0,1fr) 200px">
          ${fld('인증 값', `<div class="wc-input wc-input--md"><input class="wc-input__el" type="password"
            id="crSecret" placeholder="${cur ? '저장됨 — 변경 시에만 입력' : '인증 값'}"></div>`, {
            req: !cur, msg: '저장 후 화면과 API 응답에서 마스킹됩니다.' })}
          ${fld('만료일', `<div class="wc-input wc-input--md"><input class="wc-input__el" type="date"
            id="crExp" value="${esc(cur && cur.expiresAt ? String(cur.expiresAt).slice(0, 10) : '')}"></div>`, {
            msg: '없으면 비워 두세요.' })}
        </div>
        <div class="row g6"></div></div>`);
      $('#crKind', form).onchange = (e) => {
        $('#crParamBox', form).style.display = e.target.value === 'bearer' ? 'none' : '';
      };
      const acts = $('.row.g6', form);
      acts.appendChild(cnBtn(cur ? '저장' : '추가', 'primary', null, async function () {
        const payload = {
          name: $('#crName', form).value.trim(),
          kind: $('#crKind', form).value,
          param: $('#crParam', form) ? $('#crParam', form).value.trim() : '',
          secret: $('#crSecret', form).value,
          expires_at: $('#crExp', form).value || null,
        };
        if (!payload.name) { toast('자격증명 이름을 입력해 주세요.', 'warn'); return; }
        if (!cur && !payload.secret) { toast('인증 값을 입력해 주세요.', 'warn'); return; }
        this.disabled = true;
        try {
          if (cur) await api(`/credentials/${enc(cur.id)}`, { method: 'PATCH', body: JSON.stringify(payload) });
          else await api('/credentials', { method: 'POST', body: JSON.stringify(payload) });
          toast(cur ? `${payload.name} 을(를) 저장했습니다.` : `${payload.name} 을(를) 등록했습니다.`);
          await loadCreds();
          editing = null; paint(); render();
        } catch (e) { fail(e); this.disabled = false; }
      }, { size: 'md' }));
      acts.appendChild(cnBtn('취소', 'ghost', null, () => { editing = null; paint(); }, { size: 'md' }));
      body.appendChild(form);
    }

    paint();
    return { m, close };
  }


  /* ============================================================
     6. 커넥터 상세
     ============================================================ */
  /* ── 연결된 파이프라인 ──────────────────────────────────────
     원본은 이 카드에 «쓰는 쪽» 과 «읽는 쪽» 을 함께 담는다(pipesWrite + pipesRead).
     둘은 커넥터와의 관계가 반대다:

       쓰는 쪽 — 이 커넥터를 실제로 돌려 raw 에 넣는 실행. 커넥터마다 하나뿐이고,
                예약을 켜면 Airflow DAG 으로 선다.
       읽는 쪽 — 그렇게 들어간 원천을 참조하는 모델을 만드는 파이프라인들.

     한 카드에 두는 이유는 «이걸 건드리면 무엇이 흔들리는가» 가 한눈에 보여야
     해서다. 대신 줄마다 어느 쪽인지 적는다 — 섞어 놓고 구분이 없으면
     읽는 쪽 파이프라인을 «이 커넥터를 돌리는 것» 으로 오해한다. */
  function cnPipeRows(j) {
    const out = [];
    out.push({
      id: j.kind === 'api' ? j.id : null,
      name: `${j.name} 수집`,
      desc: j.kind === 'file'
        ? '파일 업로드 시 적재'
        : `적재 · ${j.trigger_type === 'manual' ? '수동 실행'
            : `${j.freq || '예약 실행'}${cnPaused(j) ? ' (꺼짐)' : ''}`}`,
      write: true,
    });
    const models = cnModels(j);
    cnPipes(j).forEach(p => {
      const mine = (p.targets || []).filter(t => models.some(m => m.id === t));
      out.push({
        id: p.id, name: p.name,
        desc: `조회 · ${mine.slice(0, 2).join(', ')}${mine.length > 2 ? ` 외 ${mine.length - 2}개` : ''} 생성`,
        write: false, status: p.status,
      });
    });
    return out;
  }

  function cnPipeCard(j) {
    const rows = cnPipeRows(j);
    const card = cnCard('연결된 파이프라인', {
      flush: true,
      right: el(`<span class="t12 fnt">${rows.length}개</span>`),
    });
    const list = el('<div class="wc-list wc-list--clickable wc-list--divided"></div>');
    rows.forEach(p => {
      const it = el(`<div class="wc-list__item cn-li">
        <span class="wc-list__lead">${ic14(p.write ? 'down' : 'flow', 'fnt')}</span>
        <div class="wc-list__main"><div class="wc-list__title trunc">${esc(p.name)}</div>
          <div class="wc-list__desc trunc">${esc(p.desc)}</div></div>
        ${p.status ? pipeBadge(p.status) : ''}</div>`);
      if (p.id) it.onclick = () => { openPipeTab(p.id); go('pipeline'); };
      else it.style.cursor = 'default';
      list.appendChild(it);
    });
    cnBody(card).appendChild(list);

    card.appendChild(el(`<div class="wc-card__foot cn-cf">
      <span class="cn-mute">수집 주기·실행은 파이프라인에서 설정합니다.</span></div>`));
    return card;
  }

  /* ── 버전 이력 ──────────────────────────────────────────────
     서버가 저장할 때마다 그때의 정의를 통째로 남긴다(ingest_version). 여기서는
     번호·요약·시각만 읽는다. 요약은 서버가 «무엇이 달라졌는지» 를 비교해 만든
     문장이라(_change_note), «2026-08-11 수정» 이 아니라 «컬럼 2개 추가 (…)» 다. */
  function cnVersionCard(j) {
    const box = cnVersions(j);
    const card = cnCard('버전 이력', {
      flush: true,
      right: el(`<span class="t12 fnt">v${j.version || 1}</span>`),
    });
    const b = cnBody(card);

    if (box.loading) { b.appendChild(el('<div class="cn-list-empty">불러오는 중…</div>')); return card; }
    if (box.err) { b.appendChild(el(`<div class="cn-list-empty">불러오지 못했습니다 — ${esc(box.err)}</div>`)); return card; }
    if (!box.items.length) { b.appendChild(el('<div class="cn-list-empty">이력이 없습니다.</div>')); return card; }

    const list = el('<div class="wc-list wc-list--divided"></div>');
    box.items.forEach(v => {
      list.appendChild(el(`<div class="wc-list__item cn-li" style="align-items:flex-start">
        <span class="wc-list__lead cn-ver">v${v.ver}</span>
        <div class="wc-list__main">
          <div class="wc-list__title" style="font-weight:var(--fw-reg);white-space:normal">${esc(v.note)}</div>
          <div class="wc-list__desc cn-mute">${esc(cnAt(v.at))}</div></div></div>`));
    });
    b.appendChild(list);

    const foot = el(`<div class="wc-card__foot cn-cf">
      <span class="cn-mute">저장 시점의 정의가 기록됩니다.</span></div>`);
    card.appendChild(foot);
    return card;
  }

  ingDetailView = function (j) {
    const st = cnState(j);
    const cfg = j.config || {};
    const sc = j.scope || {};
    const cols = j.columns || [];
    const src = cnSource(j);
    const chk = CHECK[j.id];

    const wrap = el(`<aside class="cn-panel" tabindex="-1" aria-label="커넥터 상세">
      <div class="cn-ph"><span class="cn-nm"><i>${ic(ckOf(j).icon)}</i></span>
        <h2 title="${esc(j.name)}">${esc(j.name)}</h2>${cnBadge(st)}
        <button class="iconbtn sp" title="닫기" aria-label="패널 닫기">${ic('x')}</button></div>
      <div class="cn-pb cn-scroll" data-k="${esc(j.id)}"></div><div class="cn-pf"></div></aside>`);
    $('.cn-ph .iconbtn', wrap).onclick = cnClose;
    wrap.onkeydown = (e) => { if (e.key === 'Escape') cnClose(); };
    const main = $('.cn-pb', wrap);

    /* ── 요약 ── */
    if (chk && chk.state === 'err') {
      main.appendChild(el(`<div class="note err">${ic14('warn')}<span>연결 확인에서 원천이 응답하지 않았습니다.
        주소와 자격증명을 확인해 주세요. <span class="cn-mute">${esc(chk.msg)}</span></span></div>`));
    }
    main.appendChild(cnKv([
      ['적재 대상', `<span class="mono cn-break">${esc(j.phys)}</span>`],
      ['유형', esc(ckOf(j).label)],
      ['적재 방식', `${esc(LOAD_MODE[j.mode] || j.mode)} <span class="cn-mute">· 컬럼 ${cols.length}개</span>`],
      ['인증', esc(cnAuthLabel(j))],
      ['연결 확인', cnCheckLine(j)],
      ['최근 실행', cnRunLine(j)],
      ['사용처', esc(cnUse(j))],
    ]));
    const links = el('<div class="cn-links"></div>');
    const link = (svc, label, fn) => {
      const b = el(`<button>${svcIcon(svc, 20)}<span>${label}</span>${ic14('chev')}</button>`);
      if (fn) b.onclick = fn; else { b.disabled = true; b.title = '적재 이력이 없습니다.'; }
      links.appendChild(b);
    };
    link('pipeline', '데이터 파이프라인에서 보기', () => { if (j.kind === 'api') openPipeTab(j.id); go('pipeline'); });
    link('modeling', '데이터 모델에서 보기', src && (() => {
      go('modeling', src.id); S.dockTab = 'preview'; S.dockMin = false; render();
    }));
    main.appendChild(links);

    /* ── 할 일 ── */
    const acts = $('.cn-pf', wrap);
    acts.appendChild(cnBtn('편집', 'secondary', 'pen', () => openWizard(j), { size: 'md' }));
    acts.appendChild(cnBtn(j.kind === 'file' ? '파일 업로드' : '지금 실행',
      'secondary', j.kind === 'file' ? 'save' : 'play', () => ingRunNow(j), { size: 'md' }));
    const testBtn = cnBtn('연결 테스트', 'secondary', 'link', async function () {
      const b = this;
      b.disabled = true;
      const label = b.querySelector('span');
      const prev = label.textContent;
      label.textContent = '확인 중…';
      const r = await cnCheck(j);
      delete PREV[j.id];
      if (b.isConnected) { b.disabled = false; label.textContent = prev; }
      toast(r.state === 'ok' ? `연결 성공 — 컬럼 ${r.cols}개 · 샘플 ${r.rows}건`
            : r.state === 'skip' ? r.msg
            : r.state === 'empty'
              ? `연결 성공 — 조건(${cnProbeLine(r).trim() || '조건 없음'})에 해당하는 데이터 없음`
              : `연결 실패 — ${r.msg}`,
            r.state === 'err' ? 'err' : '');
      render();
    }, { size: 'md', off: j.kind === 'file' });
    if (j.kind === 'file') testBtn.title = '파일 커넥터는 연결 확인 대상이 아닙니다.';
    acts.appendChild(testBtn);
    const del = cnBtn('삭제', 'text', null, () => ingDelete(j), { size: 'md' });
    del.classList.add('sp', 'cn-bad');
    acts.appendChild(del);

    /* ① 연결 정보 — 원본의 «자격증명 관리» 가 여기 붙는다 */
    const credBtn = cnBtn('자격증명 관리', 'ghost', null, () => credModal(null));
    const c1 = cnCard('연결 정보', { right: j.kind === 'api' ? credBtn : null });
    const cred = j.credential;
    const authKind = (cfg.auth || {}).kind || '';
    const params = cfg.params || {};
    const secrets = new Set(cfg.secret_params || []);


    const authCell = !authKind
      ? '없음'
      : cred
        ? `${esc(AUTH_LABEL[authKind])} ${cnTag(cred.name)} ${credExpiry(cred)}`
        : `${esc(AUTH_LABEL[authKind])} ${cnTag((cfg.auth || {}).name || 'Authorization')}`
          + ' <span class="cn-mute">· 커넥터에 직접 입력됨 — 편집에서 자격증명으로 전환할 수 있습니다</span>';

    cnBody(c1).appendChild(cnKv(j.kind === 'api'
      ? [
          ['요청 주소', `<span class="mono cn-break">${esc(cfg.method || 'GET')} ${esc(cfg.url || '—')}</span>`],
          ['레코드 경로', `<span class="mono">${esc(cfg.record_path || '(응답 전체)')}</span>`],
          ['인증', authCell],
          Object.keys(params).length
            ? ['요청 파라미터', Object.keys(params).map(k =>
                `<span class="cn-p">${cnTag(k)}<span class="mono cn-mute">${
                  secrets.has(k) ? '••••••' : esc(String(params[k]))}</span></span>`).join('')]
            : null,
          (cfg.page || {}).param
            ? ['페이지 나눔', `<span class="mono">${esc(cfg.page.param)}</span>`
                + ` <span class="cn-mute">· 한 번에 ${esc(String(cfg.page.size || '—'))}건</span>`]
            : ['페이지 나눔', '<span class="cn-mute">미사용 · 1회 호출</span>'],
        ]
      : [
          ['파일 형식', cfg.format === 'jsonl' ? 'JSON Lines' : 'CSV'],
          ['시트·구분자', cfg.format === 'jsonl'
            ? '<span class="cn-mute">한 줄에 JSON 하나 · 헤더 없음</span>'
            : `<span class="mono">${esc(cfg.delimiter || ',')}</span> 구분 · 헤더 1행`],
          ['업로드', '<span class="cn-mute">파일 업로드 시 즉시 적재 · 원본 파일 미보관</span>'],
        ]));
    main.appendChild(c1);

    /* ② 적재 설정 */
    const c2 = cnCard('적재 설정');
    const fan = sc.fanout || {};
    const dedupeCell = j.dedupe
      ? `<span class="mono">${esc(j.dedupe)}</span> 기준 마지막 값 유지`
        + (j.mode === 'append'
          ? ' <span class="cn-mute">· 1회 적재분에만 적용됩니다</span>'
          : ' <span class="cn-mute">· 테이블 전체에 적용됩니다</span>')
      : '없음 <span class="cn-mute">· 원본 그대로 적재</span>';
    cnBody(c2).appendChild(cnKv([
      ['적재 방식', `${esc(LOAD_MODE[j.mode] || j.mode)}`
        + ` <span class="cn-mute">· ${j.mode === 'append' ? '기존 데이터에 추가'
            : '기존 데이터 대체'}</span>`],
      ['중복 기준', dedupeCell],
      j.kind === 'api' ? ['수집 범위', `${esc(SCOPE_MODE[sc.mode || 'full'])}`
        + (sc.mode === 'incremental'
          ? ` <span class="cn-mute">· ${esc(sc.unit === 'month' ? '월' : '일')} 단위 · ${esc(sc.format || 'YYYY-MM-DD')}`
            + `${sc.overlap ? ` · 겹침 ${sc.overlap}` : ''}</span>`
          : '')] : null,
      (sc.mode === 'incremental' && j.watermark)
        ? ['마지막 수집 지점', `<span class="mono">${esc(j.watermark)}</span>`
            + ' <span class="cn-mute">· 다음 실행 시작 지점</span>'] : null,
      fan.param ? ['반복 파라미터', `<span class="mono">${esc(fan.param)}</span>`
        + ` <span class="cn-mute">· 값 ${(fan.values || []).length}개</span>`] : null,
      j.kind === 'api' ? ['실행 방식', j.trigger_type === 'manual' ? '수동 실행'
        : `예약 실행 <span class="cn-mute">· ${esc(j.freq || '')}</span>`
          + (cnPaused(j) ? ' <span style="color:var(--w-warning)">· 예약 꺼짐</span>' : '')] : null,
    ]));
    main.appendChild(c2);

    /* ③ 적재 컬럼 */
    const c3 = cnCard('적재 컬럼', { right: el(`<span class="t12 fnt">${cols.length}개</span>`) });
    const b3 = cnBody(c3);
    b3.appendChild(el(`<div class="cn-cols">${cols.length
      ? cols.map(c => `<span class="wc-tag cn-tag mono">${esc(c.name)}</span>`).join('')
      : '<span class="t12 fnt">없음</span>'}</div>`));
    b3.appendChild(el(`<p class="cn-hint">전체 문자열로 적재합니다. 타입 변환과 정제는 데이터 모델에서 처리합니다.</p>`));
    main.appendChild(c3);

    /* ④ 수집 데이터 미리보기 — 적재된 결과를 웨어하우스에서 직접 읽는다 */
    const rf = el(`<button class="iconbtn" title="다시 읽기">${ic14('rot')}</button>`);
    rf.onclick = () => { delete PREV[j.id]; render(); };
    const p = src ? cnPreview(j) : null;
    const note = el(`<span class="t12 fnt">${!src ? '적재 이력 없음'
      : p.loading ? '조회 중…'
      : p.err ? '읽지 못함'
      : `${esc(j.phys)} 기준`}</span>`);
    const c4 = el(`<div class="wc-card cn-card">
      <div class="wc-card__head">
        <div style="min-height:0;justify-content:center;flex-direction:row;align-items:center;gap:4px">
          <span class="wc-card__title">수집 데이터 미리보기</span></div></div>
      <div class="wc-card__body wc-card__body--flush"></div></div>`);
    const c4h = $('.wc-card__head > div', c4);
    if (src) c4h.appendChild(rf);
    $('.wc-card__head', c4).appendChild(note);
    const b4 = $('.wc-card__body', c4);

    if (!src) {
      b4.appendChild(el(`<div class="cn-list-empty">적재 이력이 없습니다.
        ${j.kind === 'file' ? '파일 업로드 시' : '실행 시'} 적재된 데이터가 표시됩니다.</div>`));
    } else if (p.loading) {
      b4.appendChild(el('<div class="cn-list-empty">불러오는 중…</div>'));
    } else if (p.err) {
      b4.appendChild(el(`<div class="cn-list-empty">불러오지 못했습니다 — ${esc(p.err)}</div>`));
    } else if (!p.rows.length) {
      b4.appendChild(el('<div class="cn-list-empty">테이블이 비어 있습니다.</div>'));
    } else {
      b4.appendChild(el(`<div class="wc-table wc-table--compact cn-tbl">
        <div class="wc-table__scroll"><table>
          <thead><tr>${p.cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
          <tbody>${p.rows.map(r => `<tr>${r.map(v =>
            `<td class="mono">${esc(fmtCell(v))}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div></div>`));
    }
    c4.appendChild(el(`<div class="wc-card__foot cn-cf"><span class="cn-mute">${src && p && p.rows && p.rows.length
      ? `앞 ${p.rows.length}행만 표시합니다${p.total != null ? ` · 전체 ${Number(p.total).toLocaleString()}행` : ''}. 전체 값은 데이터 모델에서 확인합니다.`
      : '적재된 값은 데이터 모델에서 확인합니다.'}</span></div>`));
    main.appendChild(c4);
    main.appendChild(cnPipeCard(j));
    main.appendChild(cnVersionCard(j));
    return wrap;
  };


  /* ============================================================
     7. 커넥터 만들기 · 수정 — 4단계 위저드
     ------------------------------------------------------------
     모달을 탭 화면으로 옮긴다. 옮기면서 지켜야 하는 것 두 가지:

     ① **입력 상태는 렌더를 넘어 살아남아야 한다.** 이 앱의 render() 는 페이지를
        통째로 다시 만든다. 위저드를 매번 다시 그리면 글자를 치는 동안 포커스와
        캐럿이 날아간다. 그래서 위저드의 DOM 은 한 번만 만들고(WIZ.node) 렌더마다
        같은 노드를 다시 붙인다 — 모달이 그랬던 것처럼 자기 안은 자기가 갱신한다.
     ② **모든 값의 원천은 WIZ.st 하나다.** 단계를 넘길 때 지금 단계의 입력을
        st 로 걷어 들이고(readStep), 되돌아오면 st 에서 다시 그린다. 그래야 3단계에
        갔다 2단계로 돌아와도 값이 남는다.

     서버 규약은 모달과 완전히 같다 — 미리보기(/ingest/preview)로 컬럼을 확정하고,
     저장은 POST/PATCH /ingest/jobs 하나다. 마스킹된 인증 값을 그대로 돌려보내면
     서버가 저장된 값을 되살린다(_keep_secrets).
     ============================================================ */

  let WIZ = null;

  const STEPS = [
    { key: 'kind', label: '유형 선택' },
    { key: 'conn', label: '연결 정보' },
    { key: 'load', label: '적재 설정' },
    { key: 'done', label: '확인' },
  ];

  function openWizard(job) {
    WIZ = { key: job ? job.id : 'new', job: job || null, node: null, st: wizInit(job) };
    S.openIng = 'wiz';
    render();
  }

  function closeWizard() {
    if (WIZ && WIZ.abort) WIZ.abort();
    const back = WIZ && WIZ.job ? WIZ.job.id : 'list';
    WIZ = null;
    S.openIng = (back !== 'list' && S.openIngs.includes(back)) ? back : 'list';
    render();
  }

  function wizInit(job) {
    const cfg = Object.assign({ method: 'GET', format: 'csv', delimiter: ',' },
                              job ? (job.config || {}) : {});
    const sc = (job && job.scope) || {};
    return {
      step: job ? 1 : 0,                    // 수정은 유형을 바꿀 수 없어 연결 정보부터
      edit: !!job,
      name: job ? job.name : '',
      kind: job ? job.kind : 'api',
      target: job ? job.target : '',
      mode: job ? job.mode : 'append',
      /* 중복 기준은 컬럼 이름의 목록이다. 문자열로 들고 있다가 오타가 나면
         («regoin_cd») 그 기준으로는 모든 행이 같은 키가 되어 테이블이 1행으로
         줄어든다 — 오류도 나지 않는다. 그래서 화면은 감지된 컬럼에서 고르게만 한다. */
      dedupe: (job && job.dedupe ? String(job.dedupe).split(',').map(s => s.trim()).filter(Boolean) : []),
      trigger: job ? (job.trigger_type || 'schedule') : 'schedule',
      freq: (job && job.freq && job.freq !== '수동 실행') ? job.freq
            : FREQS.filter(f => f !== '수동 실행')[0],
      cfg,
      /* 요청 파라미터는 객체가 아니라 줄의 배열로 들고 있는다 — 객체로 두면
         이름을 지우는 동안(빈 키) 줄이 서로 합쳐진다. */
      params: Object.keys(cfg.params || {}).map(k => ({
        k, v: String((cfg.params || {})[k]),
        secret: (cfg.secret_params || []).includes(k),
      })),
      scope: {
        mode: sc.mode || 'full', shape: sc.shape || 'range', unit: sc.unit || 'day',
        format: sc.format || 'YYYY-MM-DD', initial_start: sc.initial_start || '',
        overlap: Number(sc.overlap || 0),
        start_param: sc.start_param || '', end_param: sc.end_param || '', param: sc.param || '',
        fanoutParam: (sc.fanout || {}).param || '',
        fanoutValues: ((sc.fanout || {}).values || []).join('\n'),
        maxCalls: sc.max_calls_per_run || '',
      },
      cols: job ? (job.columns || []).slice() : [],
      rows: [], sampled: null, file: null,
      prev: { state: job ? 'idle' : 'idle' },
    };
  }

  /* ---------------------------------------------------------- 설정 조립 */

  /* st → 서버가 받는 config. 모달의 readCfg 와 같은 모양이어야 한다. */
  function wizCfg(st) {
    if (st.kind === 'file') {
      return { format: st.cfg.format || 'csv', delimiter: st.cfg.delimiter || ',' };
    }
    const cfg = { url: (st.cfg.url || '').trim(), method: st.cfg.method || 'GET',
                  record_path: (st.cfg.record_path || '').trim() };
    const a = st.cfg.auth || {};
    if (a.credential_id) {
      /* 참조만 보낸다. 이름·값·만료는 자격증명이 들고 있고, 서버가 요청을 보낼 때
         펼친다(ingest.resolve_auth). 여기서 값을 함께 실어 보내면 사본이 생긴다. */
      const c = credById(a.credential_id);
      cfg.auth = { kind: (c && c.kind) || a.kind || 'param', credential_id: a.credential_id };
    } else if (a.kind === 'bearer') cfg.auth = { kind: 'bearer', token: a.token || '' };
    else if (a.kind === 'header' || a.kind === 'param')
      cfg.auth = { kind: a.kind, name: (a.name || '').trim(), value: a.value || '' };

    const rows = st.params.filter(p => (p.k || '').trim());
    if (rows.length) {
      cfg.params = {};
      rows.forEach(p => { cfg.params[p.k.trim()] = p.v; });
      const sec = rows.filter(p => p.secret).map(p => p.k.trim());
      if (sec.length) cfg.secret_params = sec;
    }
    const pg = st.cfg.page || {};
    if ((pg.param || '').trim()) {
      cfg.page = { param: pg.param.trim(), size_param: (pg.size_param || '').trim(),
                   size: Number(pg.size) || 0, total_path: (pg.total_path || '').trim() };
    }
    if (Number(st.cfg.pause) > 0) cfg.pause = Number(st.cfg.pause);
    return cfg;
  }

  function wizScope(st) {
    if (st.kind === 'file') return { mode: 'full' };
    const s = st.scope;
    const out = s.mode === 'incremental'
      ? { mode: 'incremental', shape: s.shape, unit: s.unit, format: s.format,
          initial_start: s.initial_start, overlap: Number(s.overlap) || 0 }
      : { mode: 'full' };
    if (s.mode === 'incremental') {
      if (s.shape === 'range') {
        out.start_param = (s.start_param || '').trim();
        out.end_param = (s.end_param || '').trim();
      } else {
        out.param = (s.param || '').trim();
      }
    }
    const fp = (s.fanoutParam || '').trim();
    if (fp) out.fanout = { param: fp, values: wizFanValues(s.fanoutValues) };
    const mx = Number(s.maxCalls);
    if (mx > 0) out.max_calls_per_run = mx;
    return out;
  }

  const wizFanValues = (text) =>
    String(text || '').split(/[\s,]+/).map(x => x.trim()).filter(Boolean);

  /* ---------------------------------------------------------- 미리보기(=연결 테스트)

     모달의 자동 미리보기를 그대로 옮긴다 — 디바운스 · 이전 요청 취소 · 느릴 때 안내.
     위저드에서는 결과가 오른쪽 레일에 고정돼 입력과 나란히 보인다. */

  const SLOW_MS = 2500, DEBOUNCE_MS = 700;

  function wizAbort() {
    if (!WIZ) return;
    clearTimeout(WIZ.slowTimer);
    if (WIZ.ctrl) { WIZ.ctrl.abort(); WIZ.ctrl = null; }
  }

  function wizCanPrev(st) {
    if (st.kind === 'file') return !!st.file;
    return /^https?:\/\/\S+/i.test((st.cfg.url || '').trim());
  }

  function wizSig(st) {
    return st.kind === 'api'
      ? JSON.stringify(wizCfg(st))
      : `${st.file ? st.file.name + ' ' + st.file.size : ''}|${st.cfg.format}|${st.cfg.delimiter}`;
  }

  function wizSchedule(delay) {
    if (!WIZ) return;
    clearTimeout(WIZ.timer);
    WIZ.timer = setTimeout(() => wizRunPrev(), delay == null ? DEBOUNCE_MS : delay);
  }

  async function wizRunPrev(force) {
    const w = WIZ;
    if (!w || !w.node || !w.node.isConnected) return;
    const st = w.st;
    if (!wizCanPrev(st)) {
      wizAbort();
      st.cols = []; st.rows = []; st.sampled = null; w.sig = '';
      if (st.prev.state !== 'canceled') st.prev = { state: 'idle' };
      wizPaint();
      return;
    }
    const sig = wizSig(st);
    if (!force && sig === w.sig && st.prev.state === 'ok') return;
    w.sig = sig;

    wizAbort();
    const ctrl = new AbortController();
    w.ctrl = ctrl;
    st.prev = { state: 'loading', slow: false };
    wizPaint();
    w.slowTimer = setTimeout(() => {
      if (w.ctrl === ctrl && st.prev.state === 'loading') { st.prev.slow = true; wizPaint(); }
    }, SLOW_MS);

    try {
      const cfg = wizCfg(st);
      let r;
      if (st.kind === 'api') {
        // 수정 화면은 비밀 값이 마스킹되어 내려온다. job_id 를 함께 보내야
        // 서버가 저장된 인증키를 채워 넣어 원천에 붙을 수 있다.
        r = await api('/ingest/preview', { method: 'POST', signal: ctrl.signal,
          body: JSON.stringify({ kind: 'api', config: cfg, job_id: w.job ? w.job.id : null }) });
      } else {
        const fd = new FormData(); fd.append('file', st.file);
        r = await apiForm(`/ingest/preview/file?format=${enc(cfg.format)}&delimiter=${enc(cfg.delimiter)}`,
                          fd, ctrl.signal);
      }
      if (ctrl.signal.aborted || !w.node.isConnected) return;
      const got = r.columns || [];
      st.rows = r.rows || []; st.sampled = r.sampled;
      if (got.length) {
        st.cols = got;
        st.prev = { state: 'ok', at: nowLabel() };
      } else {
        /* 붙기는 했는데 행이 하나도 오지 않았다.

           이것을 «성공» 이라고 부르면 안 된다 — 컬럼을 하나도 못 봤으니 적재할
           것을 아직 모르는 상태다. 그리고 **이미 알던 컬럼을 지우지 않는다.**
           수정 화면에서 조회 조건이 마침 빈 구간을 가리키면(공공 API 는 흔하다)
           저장돼 있던 컬럼이 통째로 날아가고, 그 상태로는 저장도 막혀서
           «이름 한 글자 고치기» 조차 못 하게 된다. */
        st.prev = { state: 'empty', at: nowLabel(), kept: st.cols.length };
      }
      // 대상 이름을 비워 뒀으면 파일 이름에서 하나 지어 준다
      if (!st.target.trim() && st.kind === 'file' && st.file) {
        st.target = 'raw_' + st.file.name.replace(/\.[^.]+$/, '')
          .toLowerCase().replace(/[^a-z0-9_]/g, '_');
      }
    } catch (e) {
      if (e.name === 'AbortError' || ctrl.signal.aborted) return;   // 끊은 것은 실패가 아니다

      st.rows = []; st.sampled = null;
      w.sig = '';                                  // 같은 설정으로 다시 시도할 수 있게 둔다
      st.prev = { state: 'error', error: e.message || '요청이 실패했습니다.',
                  kept: st.cols.length };
    } finally {
      clearTimeout(w.slowTimer);
      if (w.ctrl === ctrl) w.ctrl = null;
      if (w.node.isConnected) wizPaint();
    }
  }

  /* ---------------------------------------------------------- 위저드 그리기 */

  /* 지금 단계의 입력을 st 로 걷어 들인다. 단계를 넘기기 전에 반드시 부른다. */
  function wizRead() {
    const w = WIZ, n = w && w.node;
    if (!n) return;
    const st = w.st;
    const v = (id) => { const x = $('#' + id, n); return x ? x.value : null; };
    const setIf = (key, id) => { const x = v(id); if (x != null) st[key] = x; };

    setIf('name', 'wzName');
    setIf('target', 'wzTarget');
    setIf('mode', 'wzMode');
    setIf('trigger', 'wzTrig');
    setIf('freq', 'wzFreq');

    if (st.kind === 'api') {
      ['method', 'url', 'record_path'].forEach(k => {
        const x = v('wz_' + k); if (x != null) st.cfg[k] = x;
      });
      const ak = v('wzAuthK');
      if (ak != null) {
        const a = st.cfg.auth || (st.cfg.auth = {});
        a.kind = ak;
        const byCred = $('#wzAuthSrc button.on', n)
          && $('#wzAuthSrc button.on', n).dataset.v === 'cred';
        if (byCred) {
          const cv = v('wzCred');
          if (cv != null) a.credential_id = cv;
          const c = credById(a.credential_id);
          if (c) a.kind = c.kind;
        } else {
          delete a.credential_id;
          const an = v('wzAuthN'), av = v('wzAuthV');
          if (an != null) a.name = an;
          if (av != null) { if (ak === 'bearer') a.token = av; else a.value = av; }
        }
      }
      // 중복 기준 — 칩으로 고른 것만 들어온다(자유 입력 없음)
      const chips = $$('.wz-dd.on', n);
      if ($('.wz-dd', n)) st.dedupe = chips.map(c => c.dataset.col);
      const pg = st.cfg.page || (st.cfg.page = {});
      [['param', 'wzPgP'], ['size_param', 'wzPgS'], ['size', 'wzPgN'], ['total_path', 'wzPgT']]
        .forEach(([k, id]) => { const x = v(id); if (x != null) pg[k] = x; });
      const ps = v('wzPause'); if (ps != null) st.cfg.pause = ps;

      const s = st.scope;
      [['shape', 'wzScShape'], ['unit', 'wzScUnit'], ['format', 'wzScFmt'],
       ['initial_start', 'wzScInit'], ['overlap', 'wzScOv'],
       ['start_param', 'wzScSp'], ['end_param', 'wzScEp'], ['param', 'wzScP'],
       ['fanoutParam', 'wzFoP'], ['fanoutValues', 'wzFoV'], ['maxCalls', 'wzMaxCalls']]
        .forEach(([k, id]) => { const x = v(id); if (x != null) s[k] = x; });

      // 요청 파라미터 — 줄 단위로 읽는다
      const rows = $$('.wz-prow', n);
      if (rows.length) {
        st.params = rows.map(r => ({
          k: $('.wz-pk', r).value,
          v: $('.wz-pv', r).value,
          secret: $('.wz-ps', r).classList.contains('on'),
        }));
      }
    } else {
      ['format', 'delimiter'].forEach(k => {
        const x = v('wz_' + k); if (x != null) st.cfg[k] = x;
      });
    }
  }

  /* 오른쪽 레일(연결 테스트)만 다시 그린다 — 입력 칸은 건드리지 않는다 */
  function wizPaint() {
    const w = WIZ;
    if (!w || !w.node) return;
    const host = $('#wzRail', w.node);
    if (host) { host.innerHTML = ''; host.appendChild(wizTestCard()); }
    const foot = $('#wzFoot', w.node);
    if (foot) wizFoot(foot);
    // 확인 단계는 미리보기 결과가 본문이라 통째로 다시 그린다
    if (w.st.step === 3) wizStepBody();
  }

  /* 단계 표시줄 */
  function wizSteps() {
    const st = WIZ.st;
    const bar = el('<div class="wz-steps"></div>');
    STEPS.forEach((s, i) => {
      if (i) bar.appendChild(el('<span class="wz-steps-l"></span>'));
      const done = i < st.step, cur = i === st.step;
      const b = el(`<button type="button" class="wz-step ${cur ? 'on' : ''} ${done ? 'done' : ''}"
        ${st.edit && i === 0 ? 'disabled title="등록 후에는 유형을 변경할 수 없습니다."' : ''}>
        <span class="wz-step-n">${done ? ic14('check') : `<span class="mono">${i + 1}</span>`}</span>
        <span class="wz-step-l">${esc(s.label)}</span></button>`);
      // 이미 지난 단계로는 되돌아갈 수 있다 — 앞으로는 «다음» 이 검사를 거친다
      if (done && !(st.edit && i === 0)) b.onclick = () => wizGo(i);
      bar.appendChild(b);
    });
    return bar;
  }

  function wizGo(to) {
    const st = WIZ.st;
    if (to > st.step) { if (!wizValidate(st.step)) return; }
    else wizRead();
    st.step = to;
    wizStepBody();
    wizPaint();
    const sc = $('.wz-scroll', WIZ.node);
    if (sc) sc.scrollTop = 0;
  }

  /* 앞으로 넘어가기 전 검사. 못 넘어가는 이유를 그 자리에서 말한다. */
  function wizValidate(step) {
    wizRead();
    const st = WIZ.st;
    if (step === 1) {
      if (!st.name.trim()) { toast('커넥터 이름을 입력해 주세요.', 'warn'); return false; }
      if (st.kind === 'api' && !/^https?:\/\/\S+/i.test((st.cfg.url || '').trim())) {
        toast('요청 주소를 http:// 또는 https:// 로 시작하게 입력해 주세요.', 'warn'); return false;
      }
      if (!st.cols.length) {
        toast(st.prev.state === 'empty'
          ? '조회된 행이 없어 적재 컬럼을 확인할 수 없습니다. 레코드 경로와 조회 조건을 확인해 주세요.'
          : '연결 테스트를 먼저 실행해 주세요.', 'warn');
        return false;
      }
    }
    if (step === 2) {
      if (!st.target.trim()) { toast('적재 대상 테이블 이름을 입력해 주세요.', 'warn'); return false; }
      if (!/^[a-z][a-z0-9_]*$/.test(st.target.trim())) {
        toast('테이블 이름은 소문자로 시작하고 소문자·숫자·밑줄만 사용합니다.', 'warn'); return false;
      }
      const sc = wizScope(st);
      if (sc.mode === 'incremental') {
        const missing = sc.shape === 'range'
          ? (!sc.start_param || !sc.end_param) && '시작일·종료일 파라미터 이름'
          : !sc.param && '기준 파라미터 이름';
        if (missing) { toast(`증분 수집의 ${missing}을(를) 입력해 주세요.`, 'warn'); return false; }
        if (!sc.initial_start) { toast('초기 수집 시작일을 선택해 주세요.', 'warn'); return false; }
      }
      if (sc.fanout && !sc.fanout.values.length) {
        toast('반복 파라미터의 부를 값을 한 줄에 하나씩 입력해 주세요.', 'warn'); return false;
      }
      if (!sc.fanout && String(st.scope.fanoutValues || '').trim()) {
        toast('반복 파라미터의 이름을 입력해 주세요.', 'warn'); return false;
      }
    }
    return true;
  }

  /* ---------------------------------------------------------- 입력 조각 */

  const fld = (label, inner, o) => `<div class="wz-f ${(o && o.cls) || ''}">
    <span class="wz-f-l">${esc(label)}${o && o.req ? '<b class="wz-req">*</b>' : ''}</span>
    ${inner}${o && o.msg ? `<span class="wz-f-m">${o.msg}</span>` : ''}</div>`;

  const inp = (id, val, ph, cls) => `<div class="wc-input wc-input--md">
    <input class="wc-input__el ${cls || ''}" id="${id}" value="${esc(val == null ? '' : String(val))}"
      placeholder="${esc(ph || '')}"></div>`;

  const sel = (id, val, opts) => `<div class="wc-input wc-select wc-input--md">
    <select class="wc-select__el" id="${id}">${opts.map(([v, l]) =>
      `<option value="${esc(v)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
    <span class="wc-select__caret">${ic14('chevd', 'fnt')}</span></div>`;

  /* ---------------------------------------------------------- 단계별 본문 */

  function wizStepBody() {
    const w = WIZ;
    const host = $('#wzBody', w.node);
    if (!host) return;
    host.innerHTML = '';
    host.appendChild(wizSteps());
    const cols = el(`<div class="wz-cols ${w.st.step === 0 ? 'one' : ''}"></div>`);
    host.appendChild(cols);

    const main = el('<div class="wz-main"></div>');
    cols.appendChild(main);
    if (w.st.step !== 0) {
      const rail = el('<div class="wz-rail" id="wzRail"></div>');
      rail.appendChild(wizTestCard());
      cols.appendChild(rail);
    }

    ({ 0: wizKindStep, 1: wizConnStep, 2: wizLoadStep, 3: wizDoneStep })[w.st.step](main);

    const foot = el('<div class="wz-foot" id="wzFoot"></div>');
    main.appendChild(foot);
    wizFoot(foot);
  }

  /* ── 단계 1 — 유형 선택 ── */
  function wizKindStep(main) {
    const st = WIZ.st;
    const card = el(`<div class="wc-card cn-card"><div class="wc-card__head">
      <div style="min-height:0"><span class="wc-card__title">커넥터 유형</span></div></div>
      <div class="wc-card__body"><div class="wz-kinds"></div></div></div>`);
    const host = $('.wz-kinds', card);
    [['api', 'REST API', 'HTTP API 에서 수집합니다. 예약 실행을 지원합니다.'],
     ['file', '파일 업로드', 'CSV · JSON Lines 파일을 업로드해 적재합니다. 예약 실행은 지원하지 않습니다.']]
      .forEach(([k, label, desc]) => {
        const b = el(`<button type="button" class="wz-kind ${st.kind === k ? 'on' : ''}">
          <span class="wz-kind-i">${ic(CK[k].icon)}</span>
          <span class="col g4" style="min-width:0;text-align:left">
            <span class="t13 b6">${esc(label)}</span>
            <span class="t12 fnt" style="line-height:1.6">${esc(desc)}</span></span>
          <span class="wz-kind-c">${st.kind === k ? ic14('checkc') : ''}</span></button>`);
        b.onclick = () => {
          if (st.kind !== k) {
            st.kind = k;
            // 유형이 바뀌면 앞서 잡은 컬럼은 뜻이 없다 — 다시 확인해야 한다.
            st.cols = []; st.rows = []; st.sampled = null; st.file = null;
            st.prev = { state: 'idle' };
            WIZ.sig = '';
          }
          wizStepBody();
        };
        host.appendChild(b);
      });
    main.appendChild(card);
  }

  /* ── 단계 2 — 연결 정보 ── */
  function wizConnStep(main) {
    const st = WIZ.st;
    const a = st.cfg.auth || {};
    const card = el(`<div class="wc-card cn-card">
      <div class="wc-card__head"><div style="min-height:0">
        <span class="wc-card__title">연결 정보</span>
        <span class="wc-card__sub">${esc(CK[st.kind].label)}</span></div></div>
      <div class="wc-card__body wz-form"></div></div>`);
    const f = $('.wz-form', card);
    if (!st.edit) {
      const chg = cnBtn('유형 변경', 'ghost', null, () => wizGo(0));
      $('.wc-card__head', card).appendChild(chg);
    }

    f.appendChild(el(fld('커넥터명', inp('wzName', st.name, '예) 아파트 매매 실거래'), { req: true })));

    if (st.kind === 'api') {
      f.appendChild(el(`<div class="wz-row" style="grid-template-columns:110px minmax(0,1fr)">
        ${fld('메서드', sel('wz_method', st.cfg.method, [['GET', 'GET'], ['POST', 'POST']]))}
        ${fld('요청 주소', inp('wz_url', st.cfg.url, 'https://apis.data.go.kr/...', 'mono'), {
          req: true,
          msg: `날짜 변수: <span class="mono">{{ ymd }}</span> ·
                <span class="mono">{{ ym }}</span> · <span class="mono">{{ date }}</span>,
                뒤에 <span class="mono">-1</span> 추가 시 1일(ym 은 1개월) 전`,
        })}</div>`));

      f.appendChild(el(`<div class="wz-row" style="grid-template-columns:minmax(0,1fr) 200px">
        ${fld('레코드 경로', inp('wz_record_path', st.cfg.record_path, '예) response.body.items.item', 'mono'), {
          msg: '응답 내 레코드 배열 경로. 응답이 배열이면 비워 두세요.' })}
        ${fld('인증', sel('wzAuthK', a.kind || '', [['', '없음'], ['bearer', 'Bearer 토큰'],
          ['header', '헤더 키'], ['param', '쿼리 파라미터']]))}</div>`));

      /* 인증 값을 어디에 둘 것인가 — 저장된 자격증명을 가리키거나, 이 커넥터
         안에 직접 넣거나. 자격증명 쪽이 기본이다: 같은 키를 여러 커넥터가 쓸 때
         사본이 생기지 않고, 만료일을 한 곳에서 관리할 수 있다. 직접 입력은
         자격증명이 생기기 전에 만든 커넥터를 그대로 열 수 있게 남겨 둔다. */
      const auth = el(`<div class="wz-auth" id="wzAuthBox" style="${a.kind ? '' : 'display:none'}">
        <div class="wz-seg" id="wzAuthSrc" style="margin-bottom:14px">
          <button type="button" data-v="cred" class="${a.credential_id || !st.edit ? 'on' : ''}">저장된 자격증명</button>
          <button type="button" data-v="inline" class="${a.credential_id || !st.edit ? '' : 'on'}">직접 입력</button>
        </div>
        <div id="wzCredBox" style="${a.credential_id || !st.edit ? '' : 'display:none'}">
          <div class="wz-row" style="grid-template-columns:minmax(0,1fr) auto;align-items:end">
            ${fld('자격증명', sel('wzCred', a.credential_id || '',
              [['', '— 선택 —']].concat(CREDS.map(c =>
                [c.id, `${c.name}${c.expiresAt ? ` (${String(c.expiresAt).slice(0, 10).replace(/-/g, '.')} 만료)` : ''}`]))), {
              msg: '자격증명 변경 시 연결된 모든 커넥터에 적용됩니다.' })}
            <div id="wzCredMng"></div>
          </div>
        </div>
        <div id="wzInlineBox" style="${a.credential_id || !st.edit ? 'display:none' : ''}">
          <div class="wz-row" style="grid-template-columns:200px minmax(0,1fr)">
            <div id="wzAuthNBox" style="${['header', 'param'].includes(a.kind) ? '' : 'display:none'}">
              ${fld(a.kind === 'param' ? '파라미터 이름' : '헤더 이름',
                    inp('wzAuthN', a.name, a.kind === 'param' ? 'serviceKey' : 'Authorization', 'mono'))}</div>
            ${fld('인증 값', `<div class="wc-input wc-input--md"><input class="wc-input__el" type="password"
              id="wzAuthV" value="${esc(a.token || a.value || '')}"
              placeholder="${st.edit ? '저장됨 — 변경 시에만 입력' : '인증 값'}"></div>`, {
              msg: `인증 값은 저장 후 마스킹됩니다. 요청 주소에 직접 입력한 키는 마스킹되지 않습니다. URL 인코딩된 키(<span class="mono">%2F</span>·<span
                    class="mono">%3D</span> 포함)는 그대로 입력하세요.` })}
          </div>
        </div></div>`);
      f.appendChild(auth);

      $('#wzCredMng', auth).appendChild(cnBtn('관리', 'secondary', null, () => {
        wizRead();
        // 관리 창에서 «고르기» 를 누르면 그대로 이 칸에 꽂는다 — 새로 만들고 나서
        // 목록을 다시 찾아 고르게 하면 방금 만든 것이 어느 것인지 헷갈린다.
        credModal((c) => {
          st.cfg.auth = Object.assign({}, st.cfg.auth, { credential_id: c.id, kind: c.kind });
          wizStepBody();
          wizSchedule(0);
        });
      }, { size: 'md' }));

      $$('#wzAuthSrc button', auth).forEach(b => b.onclick = () => {
        wizRead();
        const v = b.dataset.v;
        $$('#wzAuthSrc button', auth).forEach(x => x.classList.toggle('on', x === b));
        $('#wzCredBox', auth).style.display = v === 'cred' ? '' : 'none';
        $('#wzInlineBox', auth).style.display = v === 'inline' ? '' : 'none';
        const au = st.cfg.auth || (st.cfg.auth = {});
        if (v === 'inline') delete au.credential_id;
        else au.credential_id = $('#wzCred', auth) ? $('#wzCred', auth).value : '';
        wizSchedule(0);
      });
      const credSel = $('#wzCred', auth);
      if (credSel) credSel.onchange = (e) => {
        const au = st.cfg.auth || (st.cfg.auth = {});
        au.credential_id = e.target.value;
        const c = credById(e.target.value);
        if (c) au.kind = c.kind;               // 방식은 자격증명이 정한다
        wizSchedule(0);
      };


      const pbox = el(`<div class="wz-params">
        <div class="wz-params-h"><span class="wz-f-l">요청 파라미터</span></div>
        <div class="wz-prows" id="wzPRows"></div>
        <p class="wz-f-m">요청에 추가할 이름·값. 날짜 변수를 사용할 수 있으며, <b>비밀</b> 값은 저장 후 마스킹됩니다.</p></div>`);
      const prows = $('#wzPRows', pbox);
      const drawParams = () => {
        prows.innerHTML = '';
        if (!st.params.length) {
          prows.appendChild(el('<div class="t12 fnt" style="padding:2px 0 6px">없음</div>'));
        }
        st.params.forEach((p, i) => {
          const r = el(`<div class="wz-prow">
            <div class="wc-input wc-input--md"><input class="wc-input__el mono wz-pk"
              value="${esc(p.k)}" placeholder="LAWD_CD"></div>
            <div class="wc-input wc-input--md"><input class="wc-input__el mono wz-pv"
              value="${esc(p.v)}" placeholder="11680"></div>
            <button type="button" class="wz-ps ${p.secret ? 'on' : ''}"
              title="${p.secret ? '비밀 값 (저장 후 마스킹)' : '비밀 값으로 지정'}">${ic14(p.secret ? 'eyeoff' : 'eye')}</button>
            <button type="button" class="iconbtn wz-pd" title="행 삭제">${ic14('trash')}</button></div>`);
          $('.wz-ps', r).onclick = () => { wizRead(); st.params[i].secret = !st.params[i].secret; drawParams(); wizSchedule(0); };
          $('.wz-pd', r).onclick = () => { wizRead(); st.params.splice(i, 1); drawParams(); wizSchedule(0); };
          $$('.wc-input__el', r).forEach(x => x.addEventListener('input', () => wizSchedule()));
          prows.appendChild(r);
        });
      };
      drawParams();
      const add = cnBtn('추가', 'ghost', 'plus', () => {
        wizRead(); st.params.push({ k: '', v: '', secret: false }); drawParams();
      });
      $('.wz-params-h', pbox).appendChild(add);
      f.appendChild(pbox);

      /* 인증 방식이 바뀌면 딸린 칸을 여닫는다 */
      $('#wzAuthK', f).onchange = (e) => {
        const k = e.target.value;
        $('#wzAuthBox', f).style.display = k ? '' : 'none';
        $('#wzAuthNBox', f).style.display = ['header', 'param'].includes(k) ? '' : 'none';
        const n = $('#wzAuthN', f);
        if (n) n.placeholder = k === 'param' ? 'serviceKey' : 'Authorization';
        const lb = $('#wzAuthNBox .wz-f-l', f);
        if (lb) lb.textContent = k === 'param' ? '파라미터 이름' : '헤더 이름';
        wizSchedule(0);
      };
    } else {
      f.appendChild(el(`<div class="wz-row" style="grid-template-columns:200px 160px">
        ${fld('파일 형식', sel('wz_format', st.cfg.format, [['csv', 'CSV'], ['jsonl', 'JSON Lines']]))}
        <div id="wzDelBox" style="${st.cfg.format === 'csv' ? '' : 'display:none'}">
          ${fld('구분자', inp('wz_delimiter', st.cfg.delimiter || ',', ',', 'mono'))}</div></div>`));
      const pick = el(`<div class="wz-file">
        <span class="wz-file-n t12 ${st.file ? 'b6' : 'fnt'}">${esc(st.file ? st.file.name : '선택한 파일 없음')}</span></div>`);
      pick.insertBefore(cnBtn('파일 선택', 'secondary', 'doc', async () => {
        const file = await pickFile('.csv,.json,.jsonl,.txt');
        if (!file) return;
        wizRead();
        st.file = file;
        wizStepBody();
        wizSchedule(0);
      }, { size: 'md' }), pick.firstChild);
      f.appendChild(el(fld('샘플 파일', '<div id="wzFileSlot"></div>', {
        msg: '컬럼 확인용 파일입니다. 적재는 저장 후 파일 업로드로 진행합니다.',
      })));
      $('#wzFileSlot', f).appendChild(pick);
      $('#wz_format', f).onchange = (e) => {
        $('#wzDelBox', f).style.display = e.target.value === 'csv' ? '' : 'none';
        wizSchedule(0);
      };
    }

    /* 값이 바뀌면 연결 테스트를 다시 — 고르는 것은 바로, 치는 것은 잠깐 기다렸다 */
    $$('input.wc-input__el', f).forEach(x => x.addEventListener('input', () => wizSchedule()));
    $$('select.wc-select__el', f).forEach(x => x.addEventListener('change', () => wizSchedule(0)));

    main.appendChild(card);
    // 열자마자 지금 상태를 보여준다(수정 화면·되돌아온 경우)
    if (wizCanPrev(st) && st.prev.state === 'idle') wizSchedule(250);
  }

  /* ── 단계 3 — 적재 설정 ── */
  function wizLoadStep(main) {
    const st = WIZ.st;
    const s = st.scope;

    /* 적재 대상 */
    const c1 = el(`<div class="wc-card cn-card">
      <div class="wc-card__head"><div style="min-height:0">
        <span class="wc-card__title">적재 대상</span></div></div>
      <div class="wc-card__body wz-form">
        <div class="wz-row" style="grid-template-columns:minmax(0,1fr) 220px">
          ${fld('대상 테이블', `<div class="wc-input wc-input--md">
            <span class="wc-input__affix mono">raw.</span>
            <input class="wc-input__el mono" id="wzTarget" value="${esc(st.target)}"
              placeholder="apt_trade"></div>`, {
            req: true, msg: '소문자로 시작하고 소문자·숫자·밑줄만 사용합니다.' })}
          ${fld('적재 방식', sel('wzMode', st.mode,
            [['append', '증분 적재'], ['overwrite', '전체 적재']]), {
            msg: '<b>증분 적재</b>는 기존 데이터에 추가하고, <b>전체 적재</b>는 기존 데이터를 대체합니다.' })}
        </div>
        <div class="wz-f"><span class="wz-f-l">중복 기준</span>
          <div class="cn-cols" id="wzDedupe"></div>
          <span class="wz-f-m" id="wzDedupeHint"></span></div>
      </div></div>`);
    main.appendChild(c1);

    /* 중복 기준 — 감지된 컬럼에서만 고르게 한다.
       자유 입력으로 두면 오타 하나에 모든 행이 같은 키가 되어 테이블이 1행으로
       줄어드는데, 오류도 경고도 나지 않는다(엔진의 apply_dedupe 는 없는 컬럼을
       빈 값으로 읽는다). 고를 것이 없으면 «없음» 만 남는다. */
    const ddHost = $('#wzDedupe', c1);
    const drawDedupe = () => {
      ddHost.innerHTML = '';
      if (!st.cols.length) {
        ddHost.appendChild(el('<span class="t12 fnt">연결 테스트 후 선택할 수 있습니다.</span>'));
      }
      st.cols.forEach(c => {
        const on = st.dedupe.includes(c.name);
        const chip = el(`<button type="button" class="wc-tag cn-tag mono wz-dd ${on ? 'on' : ''}"
          data-col="${esc(c.name)}">${esc(c.name)}</button>`);
        chip.onclick = () => {
          const i = st.dedupe.indexOf(c.name);
          if (i >= 0) st.dedupe.splice(i, 1); else st.dedupe.push(c.name);
          drawDedupe();
        };
        ddHost.appendChild(chip);
      });
      const h = $('#wzDedupeHint', c1);
      h.innerHTML = !st.dedupe.length
        ? '미선택 시 중복 행도 그대로 적재합니다.'
        : `<b>${esc(st.dedupe.join(', '))}</b> 이(가) 같은 행은 마지막 값만 유지합니다.`
          + (st.mode === 'overwrite'
            ? ' 테이블 전체에 적용됩니다.'
            : ' <b>증분 적재는 1회 적재분에만</b> 적용됩니다 —'
              + ' 기존 행과는 비교하지 않습니다.');
    };
    drawDedupe();
    $('#wzMode', c1).addEventListener('change', () => { wizRead(); drawDedupe(); });

    if (st.kind === 'file') {
      main.appendChild(el(`<div class="cn-note" style="margin:0">
        ${ic14('info')}<span class="f1">파일 커넥터는 예약 실행을 지원하지 않습니다.
        저장 후 상세에서 파일을 업로드해 적재합니다.</span></div>`));
      return;
    }

    /* 수집 범위 */
    const c2 = el(`<div class="wc-card cn-card">
      <div class="wc-card__head"><div style="min-height:0">
        <span class="wc-card__title">수집 범위</span></div></div>
      <div class="wc-card__body wz-form">
        <div class="wz-seg" id="wzScMode">
          <button type="button" data-v="full" class="${s.mode !== 'incremental' ? 'on' : ''}">전체 수집</button>
          <button type="button" data-v="incremental" class="${s.mode === 'incremental' ? 'on' : ''}">증분 수집</button>
        </div>
        <div id="wzInc" class="wz-inc" style="${s.mode === 'incremental' ? '' : 'display:none'}">
          <div class="wz-row" style="grid-template-columns:repeat(3,minmax(0,1fr))">
            ${fld('요청 형태', sel('wzScShape', s.shape,
              [['range', '시작·종료 파라미터'], ['point', '시점 파라미터 1개']]))}
            ${fld('증분 단위', sel('wzScUnit', s.unit, [['day', '일'], ['month', '월']]))}
            ${fld('날짜 형식', sel('wzScFmt', s.format,
              ['YYYY-MM-DD', 'YYYYMMDD', 'YYYY-MM', 'YYYYMM'].map(x => [x, x])))}
          </div>
          <div id="wzScRange" style="${s.shape === 'range' ? '' : 'display:none'}">
            <div class="wz-row" style="grid-template-columns:repeat(2,minmax(0,1fr))">
              ${fld('시작일 파라미터', inp('wzScSp', s.start_param, 'start_date', 'mono'))}
              ${fld('종료일 파라미터', inp('wzScEp', s.end_param, 'end_date', 'mono'))}</div></div>
          <div id="wzScPoint" style="${s.shape === 'point' ? '' : 'display:none'}">
            ${fld('기준 파라미터', inp('wzScP', s.param, 'DEAL_YMD', 'mono'), {
              msg: '증분 단위별로 나누어 호출합니다.' })}</div>
          <div class="wz-row" style="grid-template-columns:repeat(2,minmax(0,1fr))">
            ${fld('초기 수집 시작일', `<div class="wc-input wc-input--md">
              <input class="wc-input__el" type="date" id="wzScInit" value="${esc(s.initial_start)}"></div>`)}
            ${fld('재수집 구간', sel('wzScOv', s.overlap,
              [0, 1, 2, 3, 6].map(n => [n, n === 0 ? '없음' : n + ' 단위 전부터'])))}</div>
          <p class="wz-f-m" id="wzScHint"></p>
        </div></div></div>`);
    main.appendChild(c2);

    /* 반복 파라미터 · 페이지 나눔 */
    const c3 = el(`<div class="wc-card cn-card">
      <div class="wc-card__head"><div style="min-height:0">
        <span class="wc-card__title">반복 호출</span></div></div>
      <div class="wc-card__body wz-form">
        <div class="wz-row" style="grid-template-columns:220px minmax(0,1fr)">
          ${fld('반복 파라미터', inp('wzFoP', s.fanoutParam, '예) LAWD_CD', 'mono'), {
            msg: '미입력 시 사용하지 않습니다.' })}
          ${fld('반복 값', `<div class="wc-input wc-input--md" style="height:auto;padding:0">
            <textarea class="wc-input__el mono" id="wzFoV" rows="3"
              style="resize:vertical;padding:8px 10px;line-height:1.6"
              placeholder="11680&#10;11110&#10;11170">${esc(s.fanoutValues)}</textarea></div>`, {
            msg: '줄바꿈 또는 쉼표로 구분. 증분 단위마다 모든 값을 호출합니다.'
               + '(예: 지역 코드)' })}
        </div>
        <p class="wz-f-m" id="wzFoHint" style="margin-top:-4px"></p>
        <div class="wz-row" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          ${fld('페이지 번호 파라미터', inp('wzPgP', (st.cfg.page || {}).param, '예) pageNo', 'mono'))}
          ${fld('페이지 크기 파라미터', inp('wzPgS', (st.cfg.page || {}).size_param, '예) numOfRows', 'mono'))}
          ${fld('페이지 크기', `<div class="wc-input wc-input--md"><input class="wc-input__el"
            type="number" min="1" id="wzPgN" value="${esc(String((st.cfg.page || {}).size || ''))}"
            placeholder="1000"></div>`)}
        </div>
        <div class="wz-row" style="grid-template-columns:repeat(3,minmax(0,1fr))">
          ${fld('전체 건수 경로', inp('wzPgT', (st.cfg.page || {}).total_path, '예) response.body.totalCount', 'mono'))}
          ${fld('호출 간 간격', `<div class="wc-input wc-input--md"><input class="wc-input__el"
            type="number" min="0" max="5" step="0.1" id="wzPause"
            value="${esc(String(st.cfg.pause == null ? '' : st.cfg.pause))}" placeholder="0.2"></div>`, {
            msg: '단위: 초. 원천의 호출 제한이 있을 때 설정합니다.' })}
          ${fld('한 번에 최대 요청 수', `<div class="wc-input wc-input--md"><input class="wc-input__el"
            type="number" min="0" id="wzMaxCalls" value="${esc(String(s.maxCalls || ''))}"
            placeholder="제한 없음"></div>`, {
            msg: '초과 시 완료된 구간까지 적재하고, 남은 구간은 다음 실행에서 이어서 수집합니다.' })}
        </div>
        <p class="wz-f-m">페이지 번호 파라미터 미입력 시 1회만 호출합니다.
          <b>페이지가 나뉘는 원천은 반드시 입력하세요</b> —
          미입력 시 오류 없이 일부 데이터가 누락됩니다.</p>
      </div></div>`);
    main.appendChild(c3);

    /* 실행 방식 — 정하는 것은 여기지만 돌리는 것은 파이프라인이다 */
    const c4 = el(`<div class="wc-card cn-card">
      <div class="wc-card__head"><div style="min-height:0">
        <span class="wc-card__title">실행 방식</span></div></div>
      <div class="wc-card__body wz-form">
        <div class="wz-row" style="grid-template-columns:repeat(2,minmax(0,1fr))">
          ${fld('실행 방식', sel('wzTrig', st.trigger, [['schedule', '예약 실행'], ['manual', '수동 실행']]))}
          <div id="wzFreqBox" style="${st.trigger === 'schedule' ? '' : 'display:none'}">
            ${fld('실행 주기', sel('wzFreq', st.freq, FREQS.filter(f => f !== '수동 실행').map(x => [x, x])))}</div>
        </div></div></div>`);
    main.appendChild(c4);

    /* ── 연동 ── */
    const host = main;
    $$('#wzScMode button', host).forEach(b => b.onclick = () => {
      wizRead();
      s.mode = b.dataset.v;
      $$('#wzScMode button', host).forEach(x => x.classList.toggle('on', x === b));
      $('#wzInc', host).style.display = s.mode === 'incremental' ? '' : 'none';
      scopeHint();
    });
    $('#wzScShape', host).onchange = (e) => {
      $('#wzScRange', host).style.display = e.target.value === 'range' ? '' : 'none';
      $('#wzScPoint', host).style.display = e.target.value === 'point' ? '' : 'none';
      scopeHint();
    };
    ['wzScUnit', 'wzScFmt', 'wzScOv', 'wzScInit'].forEach(id => {
      const x = $('#' + id, host); if (x) x.addEventListener('change', scopeHint);
    });
    ['wzFoP', 'wzFoV'].forEach(id => {
      const x = $('#' + id, host); if (x) x.addEventListener('input', scopeHint);
    });
    $('#wzTrig', host).onchange = (e) => {
      $('#wzFreqBox', host).style.display = e.target.value === 'schedule' ? '' : 'none';
    };

    /* 기준 시점·조회 범위는 사람이 고르는 값이 아니라 계산 결과다.
       다음 실행이 실제로 무엇을 가져올지 그대로 적는다. */
    function scopeHint() {
      wizRead();
      const h = $('#wzScHint', host);
      const sc2 = wizScope(st);
      const fan = (sc2.fanout && sc2.fanout.values.length) || 0;
      if (h) {
        if (sc2.mode !== 'incremental') h.textContent = '';
        else {
          const wm = WIZ.job ? WIZ.job.watermark : null;
          const unit = sc2.unit === 'month' ? '개월' : '일';
          const from = wm
            ? `${wm}${sc2.overlap ? ` (재수집 구간 ${sc2.overlap}${unit} 적용)` : ''}`
            : (sc2.initial_start || '초기 수집 시작일');
          h.innerHTML = `기준 시점: ${wm
            ? `마지막으로 <b>${esc(wm)}</b> 까지 가져왔습니다.`
            : '수집 이력이 없어 <b>초기 수집 시작일</b>부터 시작합니다.'}
            조회 범위: <b>${esc(from)}</b> ~ <b>실행 시점</b>.
            ${sc2.shape === 'point' ? '단위별로 나누어 호출합니다(최대 120회).' : '한 번에 호출합니다.'}`;
        }
      }
      /* 팬아웃이 붙으면 실제 호출 수가 시간 칸 수 × 값 개수로 늘어난다.
         그 곱을 적어 두지 않으면 «24개월» 만 보고 600번을 부르게 된다. */
      const fh = $('#wzFoHint', host);
      if (fh) {
        const steps = sc2.mode === 'incremental' && sc2.shape === 'point' ? null : 1;
        fh.innerHTML = !fan ? ''
          : steps === 1 ? `값 <b>${fan}개</b> → 실행마다 <b>${fan}번</b> 호출합니다.`
          : `값 <b>${fan}개</b> → 증분 단위마다 ${fan}회 호출. 24개 단위 기준 <b>${(fan * 24).toLocaleString()}번</b>입니다.`;
      }
    }
    scopeHint();
  }

  /* ── 단계 4 — 확인 ── */
  function wizDoneStep(main) {
    const st = WIZ.st;
    const cfg = wizCfg(st), sc = wizScope(st);

    const c1 = cnCard('등록 정보 확인');
    cnBody(c1).appendChild(cnKv([
      ['커넥터명', esc(st.name || '—')],
      ['유형', esc(CK[st.kind].label)],
      st.kind === 'api' ? ['요청 주소', `<span class="mono cn-break">${esc(cfg.method)} ${esc(cfg.url || '—')}</span>`] : null,
      st.kind === 'api' ? ['레코드 경로', `<span class="mono">${esc(cfg.record_path || '(응답 전체)')}</span>`] : null,
      st.kind === 'api' ? ['인증', (() => {
        const au = cfg.auth || {};
        if (!au.kind) return '없음';
        const c2 = credById(au.credential_id);
        return esc(AUTH_LABEL[au.kind]) + (c2 ? ` ${cnTag(c2.name)} ${credExpiry(c2)}`
          : ' <span class="cn-mute">· 커넥터에 직접 입력</span>');
      })()] : null,
      st.kind === 'api' && cfg.params
        ? ['요청 파라미터', Object.keys(cfg.params).map(k =>
            `<span class="cn-p">${cnTag(k)}<span class="mono cn-mute">${
              (cfg.secret_params || []).includes(k) ? '••••••' : esc(String(cfg.params[k]))}</span></span>`).join('')]
        : null,
      st.kind === 'file' ? ['파일 형식', cfg.format === 'jsonl' ? 'JSON Lines' : `CSV · 구분자 «${esc(cfg.delimiter)}»`] : null,
      ['적재 대상', `<span class="mono b6">${esc(S.rawSchema || 'raw')}.${esc(st.target || '—')}</span>`],
      ['적재 방식', esc(LOAD_MODE[st.mode])],
      ['중복 기준', st.dedupe.length
        ? `<span class="mono">${esc(st.dedupe.join(', '))}</span> 기준 마지막 값 유지`
        : '없음 <span class="cn-mute">· 원본 그대로 적재</span>'],
      st.kind === 'api' ? ['수집 범위', esc(SCOPE_MODE[sc.mode])
        + (sc.mode === 'incremental' ? ` <span class="cn-mute">· ${esc(sc.unit === 'month' ? '월' : '일')} 단위</span>` : '')] : null,
      sc.fanout ? ['반복 파라미터', `<span class="mono">${esc(sc.fanout.param)}</span>`
        + ` <span class="cn-mute">· 값 ${sc.fanout.values.length}개</span>`] : null,
      st.kind === 'api' ? ['실행 방식', st.trigger === 'schedule'
        ? `예약 실행 <span class="cn-mute">· ${esc(st.freq)}</span>` : '수동 실행'] : null,
    ]));
    main.appendChild(c1);

    const c2 = cnCard('적재 컬럼', { right: el(`<span class="t12 fnt">${st.cols.length}개</span>`) });
    const b2 = cnBody(c2);
    b2.appendChild(el(`<div class="cn-cols">${st.cols.length
      ? st.cols.map(c => `<span class="wc-tag cn-tag mono">${esc(c.name)}</span>`).join('')
      : '<span class="t12 fnt">연결 테스트로 컬럼을 확인해 주세요.</span>'}</div>`));
    b2.appendChild(el(`<p class="cn-hint">전체 문자열로 적재합니다. 타입 변환과 정제는 데이터 모델에서 처리합니다.</p>`));
    main.appendChild(c2);

    if (st.rows.length) {
      const c3 = cnCard('조회 샘플', { flush: true,
        right: el(`<span class="t12 fnt">${st.sampled}건 중 앞 ${Math.min(5, st.rows.length)}건</span>`) });
      cnBody(c3).appendChild(el(`<div class="wc-table wc-table--compact cn-tbl">
        <div class="wc-table__scroll"><table>
          <thead><tr>${st.cols.map(c => `<th>${esc(c.name)}</th>`).join('')}</tr></thead>
          <tbody>${st.rows.slice(0, 5).map(r => `<tr>${st.cols.map(c =>
            `<td class="mono">${esc(fmtCell(r[c.name]))}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div></div>`));
      main.appendChild(c3);
    }

    main.appendChild(el(`<div class="cn-note" style="margin:0">${ic14('info')}
      <span class="f1">저장하면 <span class="mono">${esc(S.rawSchema || 'raw')}.${esc(st.target || '…')}</span> 이(가)
      SOURCE 로 등록됩니다. 수집 주기와 실행 상태는 데이터 파이프라인에서 관리합니다.</span></div>`));
  }

  /* ── 오른쪽 레일 — 연결 테스트 ── */
  function wizTestCard() {
    const st = WIZ.st;
    const p = st.prev;
    const stateBadge = p.state === 'ok' ? cnBadge('ok')
      : p.state === 'error' ? cnBadge('err')
      : p.state === 'empty' ? cnBadge('warn')
      : p.state === 'loading' ? `<span class="wc-badge" style="background:${CST.run.bg};color:${CST.run.fg}">
          <span class="wc-badge__dot"></span>확인 중</span>`
      : `<span class="wc-badge" style="background:${CST.off.bg};color:${CST.off.fg}">대기</span>`;

    const card = el(`<div class="wc-card cn-card">
      <div class="wc-card__head"><div style="min-height:0;justify-content:center">
        <span class="wc-card__title">연결 테스트</span></div>${stateBadge}</div>
      <div class="wc-card__body" id="wzTestB"></div></div>`);
    const b = $('#wzTestB', card);

    if (p.state === 'ok') {
      b.appendChild(cnKv([
        ['감지 컬럼', `${st.cols.length}개`],
        ['감지 레코드', `${st.sampled}건`],
        ['확인 시각', `<span class="cn-mute">${esc(p.at || '')}</span>`],
      ]));
      const f = el('<div class="row g6" style="margin-top:10px;flex-wrap:wrap"></div>');
      f.appendChild(cnBtn('다시 확인', 'secondary', 'rot', () => wizRunPrev(true)));
      b.appendChild(f);
      const foot = el('<div class="wc-card__foot cn-cf"></div>');
      foot.appendChild(el('<span class="cn-mute">표시된 컬럼으로 저장됩니다.</span>'));
      card.appendChild(foot);
    } else if (p.state === 'empty') {
      b.appendChild(el(`<div class="t12" style="line-height:1.7">
        <b>연결 성공 · 조회된 행 없음</b><br>
        <span class="cn-mute">응답에 레코드가 없습니다. 레코드 경로가
        맞는지, 조회 조건(요청 파라미터·수집 범위)이 값이 있는 구간을 가리키는지 확인해 주세요.</span></div>`));
      b.appendChild(cnKv([
        ['감지 컬럼', '0개'],
        ['확인 시각', `<span class="cn-mute">${esc(p.at || '')}</span>`],
        p.kept ? ['저장된 컬럼', `${p.kept}개 <span class="cn-mute">· 유지</span>`] : null,
      ]));
      const f = el('<div class="row g6" style="margin-top:10px"></div>');
      f.appendChild(cnBtn('다시 확인', 'secondary', 'rot', () => wizRunPrev(true)));
      b.appendChild(f);
    } else if (p.state === 'error') {
      b.appendChild(el(`<div class="wz-err">${esc(p.error)}</div>`));
      if (p.kept) {
        b.appendChild(el(`<p class="wz-f-m" style="margin-top:10px">기존 저장 컬럼
          <b>${p.kept}개</b>는 유지됩니다.</p>`));
      }
      const f = el('<div class="row g6" style="margin-top:10px"></div>');
      f.appendChild(cnBtn('다시 시도', 'secondary', 'rot', () => wizRunPrev(true)));
      b.appendChild(f);
    } else if (p.state === 'loading') {
      b.appendChild(el(`<div class="t12 fnt">${p.slow
        ? '원천 응답 대기 중입니다. 요청을 취소할 수 있습니다.'
        : '샘플을 가져오는 중…'}</div>`));
      if (p.slow) {
        const f = el('<div class="row g6" style="margin-top:10px"></div>');
        f.appendChild(cnBtn('요청 취소', 'secondary', 'x', () => {
          wizAbort(); WIZ.st.prev = { state: 'canceled' }; wizPaint();
        }));
        b.appendChild(f);
      }
    } else {
      b.appendChild(el(`<div class="t12 fnt" style="line-height:1.6">${p.state === 'canceled'
        ? '요청을 취소했습니다.'
        : st.kind === 'api'
          ? '요청 주소 입력 시 자동으로 연결을 테스트하고, 응답 컬럼을 적재 컬럼으로 설정합니다.'
          : '파일 선택 시 샘플을 자동 조회합니다.'}</div>`));
      if (p.state === 'canceled' || wizCanPrev(st)) {
        const f = el('<div class="row g6" style="margin-top:10px"></div>');
        f.appendChild(cnBtn('연결 확인', 'secondary', 'link', () => wizRunPrev(true)));
        b.appendChild(f);
      }
    }

    const note = el(`<div class="wz-rail-note">${ic14('info', 'fnt')}
      <span>${WIZ.st.step === 1
        ? '연결 성공 시 다음 단계로 진행할 수 있습니다.'
        : '설정 변경 시 연결 테스트를 다시 실행해 주세요.'}</span></div>`);
    const box = el('<div class="col g12"></div>');
    box.appendChild(card);
    box.appendChild(note);
    return box;
  }

  /* ── 바닥 — 이전 / 다음 · 저장 ── */
  function wizFoot(foot) {
    foot.innerHTML = '';
    const st = WIZ.st;
    const first = st.edit ? 1 : 0;

    const prev = cnBtn('이전', 'secondary', null, () => wizGo(st.step - 1),
                       { size: 'md', off: st.step <= first });
    foot.appendChild(prev);
    foot.appendChild(el('<span class="f1"></span>'));

    foot.appendChild(cnBtn('취소', 'ghost', null, () => closeWizard(), { size: 'md' }));

    if (st.step < 3) {
      foot.appendChild(cnBtn('다음', 'primary', null, () => wizGo(st.step + 1), { size: 'md' }));
    } else {
      const save = cnBtn(st.edit ? '저장' : '커넥터 생성', 'primary', st.edit ? 'save' : 'plus',
        function () { wizSave(this); }, { size: 'md' });
      foot.appendChild(save);
    }
  }

  async function wizSave(btn) {
    const w = WIZ;
    const st = w.st;
    if (!st.name.trim()) { toast('커넥터 이름을 입력해 주세요.', 'warn'); return; }
    if (!st.target.trim()) { toast('적재 대상 테이블 이름을 입력해 주세요.', 'warn'); return; }
    if (!st.cols.length) { toast('연결 테스트를 먼저 실행해 주세요.', 'warn'); return; }

    const payload = {
      name: st.name.trim(), kind: st.kind, target: st.target.trim(),
      mode: st.mode, scope: wizScope(st), config: wizCfg(st), columns: st.cols,
      dedupe: st.dedupe.join(','),
      trigger_type: st.kind === 'api' ? st.trigger : 'manual',
      freq: st.kind === 'api' && st.trigger === 'schedule' ? st.freq : '수동 실행',
    };
    btn.disabled = true;
    try {
      const saved = w.job
        ? await api(`/ingest/jobs/${enc(w.job.id)}`, { method: 'PATCH', body: JSON.stringify(payload) })
        : await api('/ingest/jobs', { method: 'POST', body: JSON.stringify(payload) });
      toast(w.job ? `${payload.name} 을(를) 저장했습니다.`
                  : `${payload.name} 을(를) 생성했습니다. ${saved.phys} 원천이 데이터 모델에 등록됩니다.`);
      wizAbort();
      WIZ = null;
      delete PREV[saved.id];
      await loadIngest();
      await boot({ keep: true });
      openIngTab(saved.id);
    } catch (e) { fail(e); btn.disabled = false; }
  }

  /* 위저드 화면 — 한 번만 만들고 렌더마다 같은 노드를 되붙인다 */
  function wizView() {
    if (WIZ.node) return WIZ.node;
    const st = WIZ.st;
    const node = el('<main class="wc-shell__main cn-scroll" data-k="wiz"></main>');
    const body = qHead(node, {
      title: st.edit ? '커넥터 수정' : '커넥터 생성',
    });
    body.id = 'wzBody';
    body.classList.add('wz-body');
    WIZ.node = node;
    wizStepBody();
    return node;
  }


  ingestModal = function (job) { openWizard(job || null); };


  /* ============================================================
     8. 페이지 조립
     ============================================================ */

  pageIngest = function () {
    if (S.openIng === 'wiz' && !WIZ) S.openIng = 'list';
    if (S.openIng !== 'wiz' && !ingById(S.openIng)) S.openIng = 'list';
    /* 상세는 한 번에 하나만 연다 — 수정하던 커넥터만 돌아갈 자리로 남긴다 */
    const keep = [S.openIng, WIZ && WIZ.job && WIZ.job.id];
    S.openIngs = ING.map(j => j.id).filter(id => keep.includes(id));

    const page = el('<div class="page flush q-shell"></div>');
    page.appendChild(cnNav());
    if (S.openIng === 'wiz') page.appendChild(wizView());
    else {
      page.appendChild(ingListView());
      if (S.openIng !== 'list') page.appendChild(ingDetailView(ingById(S.openIng)));
    }
    return page;
  };

  /* 실행·삭제 뒤에는 이 화면이 들고 있던 파생 값도 버린다 — 적재가 끝났는데
     «테이블이 비어 있습니다» 가 그대로 남아 있으면 방금 한 일이 실패로 읽힌다. */
  const _run = ingRunNow;
  ingRunNow = async function (j) {
    await _run(j);
    delete PREV[j.id];
    render();
  };

  /* ── 보던 자리 지키기 ────────────────────────────────────────
     render() 는 페이지를 통째로 다시 만들어서 스크롤 상자도 맨 위에서 시작한다.
     연결 확인의 매 건마다 render() 가 도니, 상자마다 무엇을 보고 있었는지(data-k)를
     적어 두고 렌더 뒤에 같은 것이 있으면 그 자리로 돌린다. */
  const _render = render;
  render = function () {
    const pos = {};
    $$('.cn-scroll').forEach(b => { pos[b.dataset.k] = b.scrollTop; });
    _render();
    $$('.cn-scroll').forEach(b => { if (pos[b.dataset.k]) b.scrollTop = pos[b.dataset.k]; });
  };


  /* ============================================================
     9. 도움말 — 바뀐 어휘와 조작을 반영한다
     ============================================================ */
  if (typeof HELP === 'object' && HELP.ingest) {
    HELP.ingest.t = '데이터 수집';
    HELP.ingest.items = [
      '커넥터는 연결 정보와 적재 대상을 정의합니다. 수집 주기와 실행 상태는 데이터 파이프라인에서 관리합니다.',
      '커넥터 목록에서 이름·적재 대상으로 검색하고 유형·연결 상태로 필터링할 수 있습니다.',
      '커넥터를 클릭하면 오른쪽에 상세가 열립니다. 실행·연결 테스트·편집·삭제는 상세 하단에서 할 수 있습니다.',
      '여러 커넥터를 선택해 일괄로 연결을 확인하거나 삭제할 수 있습니다.',
      '연결 일괄 확인 을 실행하면 모든 REST API 커넥터의 연결을 테스트합니다. 결과는 현재 세션 동안 유지됩니다.',
      '커넥터 생성 은 4단계입니다 — 유형 선택 → 연결 정보 → 적재 설정 → 확인. 연결 테스트 결과의 컬럼이 적재 컬럼으로 설정됩니다.',
      '인증키는 인증 항목 또는 비밀 파라미터로 입력하세요. 요청 주소에 입력한 값은 마스킹되지 않습니다.',
      '원본을 문자열 그대로 적재하며, 타입 변환과 정제는 데이터 모델에서 처리합니다.',
    ];
  }
})();
