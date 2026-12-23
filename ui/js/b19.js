/* ── b19 — ── b19 — 좁은 화면에서 툴바가 접히면 감춰진 기능을 더보기로 넘긴다 ── (index.html 블록에서 기계적 추출, 동작 불변) */

/* 데이터 맵의 「더 보기」 — 삭제는 자주 하는 일이 아니라 버튼으로 꺼내 두지 않는다 */
moreMenu = function (anchor) {
  $$('.menu').forEach(x => x.remove());
  const r = anchor.getBoundingClientRect(), d = S.sel && byId(S.sel);
  const owner = d && PIPES.find(pp => pp.__flow && (pp.__flow.order || []).includes(d.id));
  const why = !d ? '모델을 선택해 주세요'
    : d.kind === 'source' ? '원천은 이 화면에서 삭제할 수 없습니다'
    : !isDeletable(d.id) ? '하류 모델이 있어 삭제할 수 없습니다'
    : owner ? `파이프라인 ${owner.name} 이(가) 실행 대상으로 사용하고 있습니다` : '';
  const items = [['trash', '데이터 모델 삭제', why || '모델 정의(.sql · yml)를 삭제합니다', () => confirmDeleteNode(S.sel), !!why]];

  const m = el(`<div class="menu" style="top:${Math.round(r.bottom + 6)}px;left:${Math.round(Math.max(8, r.right - 224))}px;min-width:220px"></div>`);
  items.forEach(it => {
    const b = el(`<button class="dngr" ${it[4] ? 'disabled' : ''} title="${esc(it[2] || it[1])}">${ic14(it[0], 'fnt')}<span>${esc(it[1])}</span></button>`);
    if (!it[4]) b.onclick = () => { m.remove(); it[3](); };
    m.appendChild(b);
  });
  document.body.appendChild(m);
  setTimeout(() => { const c = (e) => { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', c); } };
    document.addEventListener('mousedown', c); }, 0);
};
