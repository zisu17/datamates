

/* ── 캔버스의 이동과 배율 — 데이터맵 · 파이프라인 흐름 · 실행 흐름 · 지표 그래프가 함께 쓴다 ──
   휠(두 손가락 벌리기)은 커서 자리에서 확대·축소, 드래그는 이동, 오른쪽 아래에 배율 상자.
   상자 위에서 끌어도 이동하고, 끌지 않고 누르면 그 상자의 클릭이다.
   wrap 은 스크롤 상자이고 그 안은 «크기 상자 > 그림» 두 겹이다. 둘레에 빈 자리를 둬서 그림이 화면보다 작아도 끌린다.
   zoom · pos 는 배율과 보던 위치를 담는 S 의 이름. pos 는 그림 왼쪽 위에서 잰 값이라 {0,0}(또는 없음)이 처음 자리다. */
const ZPAD = 620;
function wireCanvas({ host, wrap, w, h, zoom, pos, onBlank, onDragBox }) {
  const sizer = wrap.firstElementChild, canvas = sizer.firstElementChild, get = () => S[zoom] || 1;
  Object.assign(canvas.style, { position: 'absolute', left: ZPAD + 'px', top: ZPAD + 'px', width: w + 'px', height: h + 'px', transformOrigin: '0 0' });
  sizer.style.position = 'relative';
  wrap.classList.add('cv');

  const box = el(`<div class="zoomlbl"><button data-z="fit" title="전체가 보이도록 배율을 맞춥니다.">화면에 맞추기</button><i></i>
    <button data-z="-0.1" aria-label="축소" title="축소">${ic14('minus')}</button>
    <button data-z="0" title="배율을 100% 로 되돌립니다."></button>
    <button data-z="0.1" aria-label="확대" title="확대">${ic14('plus')}</button></div>`);
  host.appendChild(box);

  const size = () => {
    const z = get();
    sizer.style.width = Math.round(w * z + ZPAD + Math.max(ZPAD, wrap.clientWidth)) + 'px';
    sizer.style.height = Math.round(h * z + ZPAD + Math.max(ZPAD, wrap.clientHeight)) + 'px';
    canvas.style.transform = `scale(${z})`;
    $('[data-z="0"]', box).textContent = `배율 ${Math.round(z * 100)}%`;
  };
  /* 떼어 낸 화면에서 늦게 오는 scroll 이벤트가 위치를 지우지 않게, 보이는 동안만 적는다 */
  const keep = () => { if (wrap.clientWidth) S[pos] = { l: wrap.scrollLeft - ZPAD, t: wrap.scrollTop - ZPAD }; };
  let placed = false;
  const restore = () => {
    if (!wrap.clientWidth) return;
    placed = true;
    size();
    /* 되살린 위치에서 그림이 한 조각도 안 보이면 처음 자리로 */
    const p = S[pos], z = get(), seen = (at, len, view) => at < len * z - 40 && at + view > 40;
    const on = p && seen(p.l, w, wrap.clientWidth) && seen(p.t, h, wrap.clientHeight);
    wrap.scrollLeft = ZPAD + (on ? p.l : 0);
    wrap.scrollTop = ZPAD + (on ? p.t : 0);
    keep();
  };
  wrap.cv = { restore, keep, pos };
  size();
  requestAnimationFrame(() => { if (!placed) restore(); });      // 보통은 render(b01)가 붙인 직후에 부른다
  wrap.addEventListener('scroll', keep, { passive: true });

  /* cx · cy 자리를 붙잡고 배율을 바꾼다. 없으면 화면 가운데 */
  const zoomAt = (nz, cx, cy) => {
    const old = get(), r = wrap.getBoundingClientRect();
    nz = Math.max(0.3, Math.min(2, nz));
    if (Math.abs(nz - old) < 0.002) return;
    const vx = cx == null ? r.width / 2 : cx - r.left, vy = cy == null ? r.height / 2 : cy - r.top;
    const px = (vx + wrap.scrollLeft - ZPAD) / old, py = (vy + wrap.scrollTop - ZPAD) / old;
    S[zoom] = nz; size();
    wrap.scrollLeft = px * nz + ZPAD - vx;
    wrap.scrollTop = py * nz + ZPAD - vy;
    keep();
  };
  $$('button', box).forEach(b => b.onclick = () => {
    const d = Number(b.dataset.z);
    if (b.dataset.z !== 'fit') { zoomAt(d ? Math.round((get() + d) * 10) / 10 : 1); return; }
    S[zoom] = Math.round(Math.max(0.3, Math.min(1, (wrap.clientWidth - 48) / w, (wrap.clientHeight - 48) / h)) * 100) / 100;
    S[pos] = null; restore();
  });
  wrap.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    /* 확대 폭은 휠 이동량에 비례시키고 이벤트당 3% 로 묶는다. 고정 배수로 두면 트랙패드 한 번에 이벤트가
       10개씩 들어와 가볍게 밀어도 배율이 두 배가 된다. 두 손가락 벌리기(ctrlKey)는 이동량이 작아 계수를 키운다. */
    const step = Math.min(Math.abs(ev.deltaY) * (ev.ctrlKey ? 0.01 : 0.0006), 0.03);
    zoomAt(get() * (ev.deltaY < 0 ? 1 + step : 1 - step), ev.clientX, ev.clientY);
  }, { passive: false });

  wrap.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    const node = onDragBox && ev.target.closest('[data-pn]'), z = get(), x0 = ev.clientX, y0 = ev.clientY;
    const l0 = wrap.scrollLeft, t0 = wrap.scrollTop, r = node && node.getBoundingClientRect();
    let moved = false, on = node || wrap;
    if (node) { ev.preventDefault(); onDragBox.start(node.dataset.pn, node); }
    const mv = (e) => {
      if (!moved && Math.abs(e.clientX - x0) + Math.abs(e.clientY - y0) <= 3) return;
      moved = true;
      /* 끄는 사이 화면이 새로 그려지면(상태 갱신) 새 캔버스를 이어서 끈다 */
      if (!node && !on.isConnected) on = $$('.cv').find(c => c.cv.pos === pos) || wrap;
      on.classList.add('drag');
      if (!node) { on.scrollLeft = l0 - (e.clientX - x0); on.scrollTop = t0 - (e.clientY - y0); return; }
      const c = canvas.getBoundingClientRect();
      const x = Math.max(0, (e.clientX - x0 + r.left - c.left) / z), y = Math.max(0, (e.clientY - y0 + r.top - c.top) / z);
      node.style.left = x + 'px'; node.style.top = y + 'px';
      onDragBox.move(node.dataset.pn, x, y);
    };
    const up = () => {
      document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up);
      on.classList.remove('drag');
      if (node) return;
      if (moved) {      // 끌고 놓은 자리의 상자가 눌리지 않게 — 바로 뒤에 오는 click 하나만 막는다
        const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
        window.addEventListener('click', stop, true);
        setTimeout(() => window.removeEventListener('click', stop, true));
      } else if (onBlank && !ev.target.closest('.lin-node,.pf-n,.pn,.mg-n')) onBlank();
    };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  });
}
