/* Tauri에서도 첫 화면과 여섯 서비스는 기존 앱이 그린다.
   데이터 모델의 목록 보기와 통합 검색만 React에 연결한다. */
if (location.pathname.startsWith('/studio/')) {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/studio/assets/studio.css';
  document.head.appendChild(css);

  const listRoot = document.createElement('div');
  listRoot.className = 'dm-list';
  let moduleUI;
  function catalog() {
    return {
      catalog: CATALOG,
      items: D.map(({id, name, phys, kind, isMart, desc, cols, sql, __colDesc}) => ({
        id, name, phys, kind, isMart, desc, cols, sql, colDesc: __colDesc || {},
      })),
      pipelines: PIPES,
    };
  }
  function navigate(page, id) {
    if (page === 'tables') return window.studio.list(id);
    if (page === 'modeling' && id) {
      S.mView = 'graph';
      if (linHidden(id)) S.linHide[id] = false;
      linPick(id);
    } else if (page === 'metadata' && id) {
      metaPick(id);
    } else if (page === 'pipeline' && id) {
      go('pipeline');
      DM.openPipeTab(id);
    } else {
      if (page === 'modeling') S.mView = 'graph';
      go(page);
    }
  }
  function jump(page, id) {
    if ($('.scrim')) return toast('열린 창을 먼저 닫아 주세요.');
    if (META.edit?.dirty) return metaGo(() => navigate(page, id));
    navigate(page, id);
  }
  window.studio = {
    selected: null,
    list(id) {
      S.mView = 'list';
      this.selected = byId(id)?.id || D[0]?.id;
      go('modeling');
    },
    attach(host) {
      if (!host) {
        moduleUI?.closeList();
        return;
      }
      if (!moduleUI) {
        host.textContent = '목록을 불러오는 중…';
        return;
      }
      host.replaceChildren(listRoot);
      moduleUI.showList({
        catalog: catalog(), id: this.selected, go: navigate,
        favorites: catalogStars.ids(), toggle: catalogStars.toggle,
      });
    },
  };
  import('/studio/assets/studio.js').then(ui => {
    moduleUI = ui;
    ui.init(listRoot);
    const host = $('#tableExplorer');
    if (host) window.studio.attach(host);
  }).catch(error => {
    console.error('목록 보기 초기화 실패', error);
    S.mView = 'graph';
    delete window.studio;
    render();
    toast('목록 보기를 불러오지 못했습니다. 앱을 다시 열어 주세요.', 'err');
  });

  addEventListener('keydown', e => {
    if (!(e.ctrlKey || e.metaKey) || e.isComposing || $('.scrim, dialog[open]')) return;
    if (e.key.toLowerCase() === 'k' && moduleUI) {
      e.preventDefault();
      moduleUI.search(catalog(), META.graph?.datasets ? metaAll(META.graph) : [], jump);
    } else if (e.key === ',') {
      e.preventDefault();
      settingsModal();
    }
  });
  addEventListener('studio:pipeline', ({detail}) => {
    if (detail.catalog && detail.catalog !== CATALOG) {
      metaGo(() => openCatalog(detail.catalog, '#/pipeline/' + encodeURIComponent(detail.id)));
    } else jump('pipeline', detail.id);
  });
}
