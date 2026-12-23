

/* ── 캔버스의 이동과 배율 — 데이터맵 · 파이프라인 흐름 · 실행 흐름 · 지표 그래프가 함께 쓴다 ──
   휠(두 손가락 벌리기)은 커서 자리에서 확대·축소, 드래그는 이동, 오른쪽 아래에 배율 상자.
   상자 위에서 끌어도 이동하고, 끌지 않고 누르면 그 상자의 클릭이다.
   wrap 은 스크롤 상자이고 그 안은 «크기 상자 > 그림» 두 겹이다. 둘레에 빈 자리를 둬서 그림이 화면보다 작아도 끌린다.
   zoom · pos 는 배율과 보던 위치를 담는 S 의 이름. pos 는 그림 왼쪽 위에서 잰 값이라 {0,0}(또는 없음)이 처음 자리다. */
const ZPAD = 620;

/* 고른 상자 따라가기 — 고르면 그 상자가 가운데로 미끄러져 온다. 움직이는 사이에 화면을 새로 그려도(render)
   이어지도록, 움직임은 캔버스가 아니라 pos 이름에 묶는다. 끌거나 확대하면 그 자리에서 멈춘다. */
const CV_SEEN = {}, CV_RUN = {};
const cvStop = (pos) => { CV_RUN[pos] = (CV_RUN[pos] || 0) + 1; };
const cvForget = (pos) => { if (CV_SEEN[pos]) CV_SEEN[pos].key = undefined; };      // 같은 것을 다시 골라도 가운데로 온다
function cvGlide(pos, l, t, jump) {
  const live = () => $$('.cv').find(c => c.cv && c.cv.pos === pos), w0 = live();
  if (!w0) return;
  cvStop(pos);
  const id = CV_RUN[pos], l0 = w0.scrollLeft, t0 = w0.scrollTop;
  l = Math.max(0, Math.min(l, w0.scrollWidth - w0.clientWidth));
  t = Math.max(0, Math.min(t, w0.scrollHeight - w0.clientHeight));
  const far = Math.hypot(l - l0, t - t0), ms = Math.min(460, 220 + far * 0.3), at0 = performance.now();
  const put = (w, k) => { w.scrollLeft = l0 + (l - l0) * k; w.scrollTop = t0 + (t - t0) * k; w.cv.keep(); };
  if (jump || far < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) { put(w0, 1); return; }
  /* 창이 가려져 있으면 requestAnimationFrame 이 오지 않는다. 그때도 끝까지 가도록 타이머를 함께 걸고, 먼저 온 쪽만 쓴다. */
  let turn = 0;
  const next = () => { const me = ++turn, go = () => { if (me === turn) step(); }; requestAnimationFrame(go); setTimeout(go, 48); };
  const step = () => {
    const w = live();
    if (CV_RUN[pos] !== id || !w) return;
    const k = Math.min(1, (performance.now() - at0) / ms);
    put(w, 1 - Math.pow(1 - k, 3));      // 빨리 출발해 천천히 멈춘다
    if (k < 1) next();
  };
  next();
}

/* sel 은 지금 고른 것을 말하는 함수다: { ctx: 그림이 무엇인가, key: 고른 것(없으면 null), el: 그 상자, near: 가려졌을 때만 옮김 } */
function wireCanvas({ host, wrap, w, h, zoom, pos, onBlank, onDragBox, sel }) {
  const sizer = wrap.firstElementChild, canvas = sizer.firstElementChild, get = () => S[zoom] || 1;
  Object.assign(canvas.style, { position: 'absolute', left: ZPAD + 'px', top: ZPAD + 'px', width: w + 'px', height: h + 'px', transformOrigin: '0 0' });
  sizer.style.position = 'relative';
  wrap.classList.add('cv');

  const box = el(`<div class="zoomlbl"><button data-z="fit"></button><i></i>
    <button data-z="-0.1" aria-label="축소" title="축소">${ic14('minus')}</button>
    <button data-z="0" title="배율을 100% 로 되돌립니다."></button>
    <button data-z="0.1" aria-label="확대" title="확대">${ic14('plus')}</button></div>`);
  host.appendChild(box);
  /* 「화면에 맞추기」 — 고른 것이 있으면 그 상자를 화면 가운데로 옮긴다(배율은 그대로). 고른 것이 없을 때만 전체가 보이게
     배율을 맞추고, 그 상태에서는 같은 단추가 「처음 크기로」가 되어 처음 열었을 때의 배율과 자리로 돌아간다. */
  const fitted = zoom + 'Fit', fitBtn = $('[data-z="fit"]', box);
  const picked = () => { const s = sel && sel(); return s && s.key && s.el ? s.el : null; };
  const label = () => {
    const one = picked(), back = !one && S[fitted];
    fitBtn.textContent = back ? '처음 크기로' : '화면에 맞추기';
    fitBtn.title = one ? '고른 것을 화면 가운데로 옮깁니다.' : back ? '처음 열었을 때의 배율과 자리로 돌아갑니다.' : '전체가 보이도록 배율을 맞춥니다.';
  };
  label();

  const size = () => {
    const z = get();
    sizer.style.width = Math.round(w * z + ZPAD + Math.max(ZPAD, wrap.clientWidth)) + 'px';
    sizer.style.height = Math.round(h * z + ZPAD + Math.max(ZPAD, wrap.clientHeight)) + 'px';
    canvas.style.transform = `scale(${z})`;
    $('[data-z="0"]', box).textContent = `배율 ${Math.round(z * 100)}%`;
  };
  /* 떼어 낸 화면에서 늦게 오는 scroll 이벤트가 위치를 지우지 않게, 보이는 동안만 적는다 */
  const keep = () => { if (wrap.clientWidth) S[pos] = { l: wrap.scrollLeft - ZPAD, t: wrap.scrollTop - ZPAD }; };
  /* 고른 것이 바뀌었으면 그리로 간다. 그림을 처음 열 때와 컬럼을 고를 때는 가려진 만큼만 옮긴다 —
     열자마자 화면이 움직이거나, 컬럼을 누를 때마다 맵이 따라 움직이면 어지럽다. */
  const T = 48, X = 28, B = 60;      // 머리말 · 범례가 덮는 폭
  /* 상자를 가운데로 옮기려면 얼마나 가야 하나. 화면보다 긴 상자(컬럼을 펼친 모델)는 머리가 보이게 위쪽에 맞춘다 */
  const toMid = (r, v) => [r.left + r.width / 2 - (v.left + v.width / 2),
    r.height > v.height - T - B ? r.top - v.top - T - 8 : r.top + r.height / 2 - (v.top + (v.height + T - B) / 2)];
  const follow = () => {
    const s = sel && sel(), seen = CV_SEEN[pos];
    if (!s || (s.key && !s.el)) return;
    const v = wrap.getBoundingClientRect(), same = seen && seen.ctx === s.ctx && seen.key === s.key;
    /* 고른 직후에 아래 상세 칸의 높이가 바뀌면(내용이 늦게 온다) 가운데가 어긋난다. 잠깐 동안은 다시 맞춘다 */
    const settle = same && seen.mid && Math.abs(v.height - seen.h) > 4 && performance.now() - seen.at < 1500;
    if (same && !settle) return;
    const first = !seen || seen.ctx !== s.ctx, mid = !!s.key && !first && !s.near;
    CV_SEEN[pos] = { ctx: s.ctx, key: s.key, mid, h: v.height, at: settle ? seen.at : performance.now() };
    if (!s.key) return;
    const r = s.el.getBoundingClientRect();
    let dx, dy;
    if (!mid) {
      dx = r.left < v.left + X ? r.left - v.left - X : r.right > v.right - X ? r.right - v.right + X : 0;
      dy = r.top < v.top + T ? r.top - v.top - T : r.bottom > v.bottom - B ? r.bottom - v.bottom + B : 0;
      if (!dx && !dy) return;
    } else {
      [dx, dy] = toMid(r, v);
    }
    cvGlide(pos, wrap.scrollLeft + dx, wrap.scrollTop + dy, first);
  };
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
    follow();
  };
  wrap.cv = { restore, keep, pos };
  /* 상세 칸은 다시 그리지 않고도 높이가 바뀐다(내용이 늦게 채워진다). 캔버스 크기가 바뀔 때도 본다 */
  if (sel) new ResizeObserver(() => { if (placed) follow(); }).observe(wrap);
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
    if (S[fitted]) { S[fitted] = false; label(); }
    wrap.scrollLeft = px * nz + ZPAD - vx;
    wrap.scrollTop = py * nz + ZPAD - vy;
    keep();
  };
  $$('button', box).forEach(b => b.onclick = () => {
    cvStop(pos);
    const d = Number(b.dataset.z);
    if (b.dataset.z !== 'fit') { zoomAt(d ? Math.round((get() + d) * 10) / 10 : 1); return; }
    const one = picked();
    if (one) {
      const [dx, dy] = toMid(one.getBoundingClientRect(), wrap.getBoundingClientRect());
      cvGlide(pos, wrap.scrollLeft + dx, wrap.scrollTop + dy);
      return;
    }
    if (S[fitted]) {
      /* 데이터맵의 첫 배율은 창 크기를 따른다(b23). 그 값으로 돌려놓고, 다시 창을 따라가게 한다 */
      const auto = S.zoomAuto && zoom in S.zoomAuto;
      S[zoom] = auto ? canvasInitZoom() : 1;
      if (auto) S.zoomAuto[zoom] = S[zoom];
    } else {
      S[zoom] = Math.round(Math.max(0.3, Math.min(1, (wrap.clientWidth - 48) / w, (wrap.clientHeight - 48) / h)) * 100) / 100;
    }
    S[fitted] = !S[fitted];
    S[pos] = null; restore(); label();
  });
  wrap.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    cvStop(pos);
    /* 확대 폭은 휠 이동량에 비례시키고 이벤트당 4.5% 로 묶는다. 고정 배수로 두면 트랙패드 한 번에 이벤트가
       10개씩 들어와 가볍게 밀어도 배율이 두 배가 된다. 두 손가락 벌리기(ctrlKey)는 이동량이 작아 계수를 키운다. */
    const step = Math.min(Math.abs(ev.deltaY) * (ev.ctrlKey ? 0.012 : 0.001), 0.045);
    zoomAt(get() * (ev.deltaY < 0 ? 1 + step : 1 - step), ev.clientX, ev.clientY);
  }, { passive: false });

  wrap.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0) return;
    cvStop(pos);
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
