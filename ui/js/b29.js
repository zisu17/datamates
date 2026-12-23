


S.pipeScroll = null;

/* 자동 정렬 뒤에는 정렬된 결과가 바로 보이도록 위치를 초기화 */
/* 캔버스에 모델을 넣고 뺄 때도 화면 밖으로 밀려나지 않게 */
const _addNodeV241 = addNodeFromCatalog;
addNodeFromCatalog = function (id) { const r = _addNodeV241(id); if (S.erdPos) delete S.erdPos[id]; return r; };

/* ── 파이프라인 흐름도도 같은 방식으로 ── */
/* 파이프라인을 바꾸면 처음 위치에서 시작 */
