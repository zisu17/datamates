


Object.assign(S, { mView: 'def', pipeView: 'flow' });

/* 모델 의존 관계 — SQL 의 ref()/source() 가 사실상의 정의다 */
function modelDeps(id) {
  const d = byId(id); if (!d || !d.sql) return [];
  return parseRefs(d.sql).filter(x => x !== id);
}
/* 실행 대상만 주면 순서·흐름은 의존 관계로 계산한다 */
/* ────────────────── 데이터 모델링 ────────────────── */
pageModeling = function () {

  if (window.studio && S.mView === 'list') return el('<div class="page flush" id="tableExplorer"></div>');
  if (S.mView === 'def') {
    S.dockTab = S.mTab === 'SQL' ? 'sql' : S.mTab === '품질 규칙' ? 'quality' : 'info';
    S.dockMin = false;
    if (S.dockTab !== 'info' && (S.dockH || 0) < 340) S.dockH = dockDefH();
  }
  S.mView = 'graph';
  if (!META.graph) metaLoad();            // 모델 설명과 지표는 데이터 시맨틱의 것을 보여 준다

  seedCanvas();
  if (!S.laidOut) { autoLayout(); S.laidOut = true; }
  const r = R(), canEdit = r.canModel;
  if (!S.fitOnce) { S.fitOnce = true; setTimeout(fitCanvasQuiet, 0); }
  const p = el('<div class="page flush"><div class="mod"></div></div>');
  const mod = $('.mod', p);
  mod.appendChild(modelList(r));

  const center = el('<div class="mod-c"></div>');
  const v = LIN.data && linView(), hid = linHideCount();
  /* 제외한 모델이 있으면 몇 개인지 반드시 말한다 — 가린 것과 없는 것은 다르다.
     «모델 N개» 는 그려진 수라 제외분이 이미 빠져 있다. */
  const top = el(`<div class="mod-bar lin-top"><h1>데이터 맵</h1>
    <span class="t13 mut num">${v ? `모델 ${v.d.nodes.length}개 · 연결 ${v.d.columnEdges.length}개${hid ? ` · <b class="lin-out">제외 ${hid}개</b>` : ''}` : ''}</span>
    <span class="row"><button class="iconbtn" id="mhOpen" title="컬럼 모두 펼치기" aria-label="컬럼 모두 펼치기">${ic14('plus')}</button>
      <button class="iconbtn" id="mhClose" title="컬럼 모두 접기" aria-label="컬럼 모두 접기">${ic14('minus')}</button></span>
    <span class="srch">${ic('search')}<input class="inp" type="search" id="mhQ" aria-label="컬럼 검색" placeholder="컬럼명 검색" value="${esc(S.linQ)}"></span>
    <span class="t12 mut num" id="mhHit"></span>
    <span class="row g8 sp"></span></div>`);
  center.appendChild(top);

  S.view = 'canvas';
  const stage = el('<div class="f1 col" style="min-height:0"></div>');
  /* 검색할 때는 맵만 다시 그린다 — 화면을 통째로 그리면 한글이 입력 도중에 끊긴다 */
  const drawMap = () => {
    const n = LIN.data && linView().hits;
    $('#mhHit', top).textContent = n == null ? '' : `컬럼 ${n}개`;
    stage.replaceChildren(canvasView());
    const w = $('#erdWrap', stage);
    if (w) w.cv.restore();
  };
  const bar = linBar();
  if (bar) center.appendChild(bar);
  center.appendChild(stage);
  drawMap();
  center.appendChild(dockView());
  mod.appendChild(center);

  $('#mhQ', top).oninput = (e) => { S.linQ = e.target.value; drawMap(); };
  /* 모두 펼치기 · 접기 — 상자마다 따로 정한 것은 지우고 새로 시작한다.
     배율·스크롤은 그대로다. 접을 때는 고른 컬럼도 모델로 되돌린다. */
  const openAll = (on) => () => {
    S.linAll = on; S.linOpen = {};
    if (!on) { S.linQ = ''; if (S.linSel) S.linSel = { id: S.linSel.id }; }
    render();
  };
  $('#mhOpen', top).onclick = openAll(true);
  $('#mhClose', top).onclick = openAll(false);

  const acts = $('.sp', top);
  const add = (id, label, kind, go, opt) => { const x = qBtn(label, kind, go, opt); x.id = id; acts.appendChild(x); return x; };
  if (window.studio) {
    add('showTables', '목록 보기', 'secondary', () => window.studio.list(S.sel), { icon: 'table' });
  }
  if (canEdit) {
    add('mNew', '새 모델', 'secondary', openNewModel, { icon: 'plus' });
  }
  if (r.canPipeEdit) {
    /* 만들 수 없을 때도 누르면 이유를 말한다 — 흐린 버튼만으로는 무엇을 골라야 하는지 모른다 */
    const st = pselState();
    const x = add('mNewPipe', '파이프라인 생성', 'secondary', () => {
      if (!st.ok || !LIN.data) { toast(st.reason, 'warn'); return; }
      const { load, read } = pselSplit();
      newPipelineModal(null, pselOrdered(LIN.data).filter(id => load.includes(id)), read);
    }, { icon: 'flow', title: st.reason });
    x.classList.toggle('off', !st.ok);
  }
  if (canEdit) {
    const x = el(`<button class="iconbtn" id="mMore" title="더 보기" aria-label="더 보기">${ic14('dots')}</button>`);
    x.onclick = () => moreMenu(x);
    acts.appendChild(x);
  }

  return p;
};

/* 왼쪽 모델 목록 — 정의 화면에서는 선택, 관계 화면에서는 캔버스에 추가 */
/* 정의 화면 — 모델 하나를 넓게 편집 */
/* 정의 화면에서는 다시 그릴 때 통째로 렌더한다 */
/* (refreshPanel — 이후 정의가 값 캡처 없이 전면 교체. 죽은 층 제거) */
/* (moreMenu — 이후 정의가 값 캡처 없이 전면 교체. 죽은 층 제거) */
