"""맥 앱 — 서버를 이 프로세스 안에서 켜고 창을 연다.

  창           제목줄이 없다. 창 단추는 화면 왼쪽 위에 얹히고, 맨 위 48px 의 빈 곳을 잡아 옮긴다(ui/js/b01.js).
  메뉴 막대     돛단배를 누르면 도는 작업 · 최근 실행 · 다음 예약이 나온다.
  창을 닫으면   숨기만 한다. 예약 실행이 뒤에서 계속 돈다. 메뉴 막대의 돛단배나 Dock 아이콘으로 다시 연다.
  종료(⌘Q)     서버와 돌고 있는 dbt 를 함께 끝낸다. 실행 중이면 먼저 묻는다.

개발할 때는 저장소에서 바로 켤 수 있다: .build/python/bin/python3.12 -m desktop.app
"""

from __future__ import annotations

import fcntl
import json
import os
import socket
import sys
import threading
import time
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOME = Path(os.environ.setdefault("DATAMATES_HOME", str(Path.home() / "Library/Application Support/DataMates")))
# 화면이 기억하는 것(접은 메뉴 등)은 주소에 묶인다. 켤 때마다 포트가 바뀌면 매번 잊는다.
PORT = 47615
quitting = False


def _listen() -> socket.socket:
    """듣기까지 마친 소켓. 포트 번호만 골라 두면 서버가 쓰기 전에 다른 프로그램이 가져갈 수 있다."""
    for p in (PORT, 0):
        s = socket.socket()
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            s.bind(("127.0.0.1", p))
            s.listen(128)
            return s
        except OSError:
            s.close()
    raise RuntimeError("쓸 수 있는 포트가 없습니다.")


def _serve(sock: socket.socket) -> None:
    import uvicorn
    from datamates.app.main import app
    server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))
    server.install_signal_handlers = lambda: None      # 신호는 창(메인 스레드)이 받는다
    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, name="server", daemon=True)
    thread.start()
    while not server.started:
        if not thread.is_alive():
            raise RuntimeError("서버가 켜지지 않았습니다.")
        time.sleep(0.05)


def _alert(message: str) -> None:
    """켜지 못한 이유를 창으로 보여 준다. Finder 로 켜면 달리 볼 곳이 없다."""
    import AppKit
    AppKit.NSApplication.sharedApplication().setActivationPolicy_(AppKit.NSApplicationActivationPolicyRegular)
    AppKit.NSApp.activateIgnoringOtherApps_(True)
    box = AppKit.NSAlert.alloc().init()
    box.setMessageText_("datamates 를 켜지 못했습니다.")
    box.setInformativeText_(message)
    box.runModal()


def _frame(window) -> None:
    """제목줄을 걷고 화면을 창 끝까지 채운다. 창이 보이기 전에 메인 스레드에서 불린다."""
    import AppKit
    from PyObjCTools import AppHelper

    win = window.native
    win.contentView().superview().subviews().lastObject().setBackgroundColor_(AppKit.NSColor.clearColor())      # pywebview 가 칠한 띠
    win.setStyleMask_(win.styleMask() | AppKit.NSWindowStyleMaskFullSizeContentView)
    win.setTitlebarAppearsTransparent_(True)
    win.setTitleVisibility_(AppKit.NSWindowTitleHidden)
    win.setTitlebarSeparatorStyle_(AppKit.NSTitlebarSeparatorStyleNone)
    win.setFrameAutosaveName_("main")      # 창 크기와 자리를 기억한다
    # 빈 도구 막대가 있으면 창 단추가 한 칸 내려와 아이콘 줄 가운데에 놓인다. 전체 화면에서는 이 띠가 화면을 가리므로 뗀다.
    bar = AppKit.NSToolbar.alloc().initWithIdentifier_("frame")
    win.setToolbarStyle_(AppKit.NSWindowToolbarStyleUnified)
    win.setToolbar_(bar)
    center = AppKit.NSNotificationCenter.defaultCenter()
    for note, b in ((AppKit.NSWindowWillEnterFullScreenNotification, None), (AppKit.NSWindowWillExitFullScreenNotification, bar)):
        _keep.append(center.addObserverForName_object_queue_usingBlock_(note, win, None, lambda _n, b=b: win.setToolbar_(b)))

    # 화면이 «빈 곳을 눌렀다» 고 알려 오면 그 누름을 그대로 맥에 넘겨 창을 옮긴다.
    down: list = [None]

    def remember(event):
        down[0] = event
        return event

    _keep.extend([bar, AppKit.NSEvent.addLocalMonitorForEventsMatchingMask_handler_(AppKit.NSEventMaskLeftMouseDown, remember)])

    def drag() -> None:
        def go() -> None:
            if down[0] is not None and AppKit.NSEvent.pressedMouseButtons() & 1:      # 이미 손을 뗐으면 옮길 것이 없다
                win.performWindowDragWithEvent_(down[0])
        AppHelper.callAfter(go)

    def zoom() -> None:
        AppHelper.callAfter(win.performZoom_, None)

    window.expose(drag, zoom)


def _when(ts: float) -> str:
    t = datetime.fromtimestamp(ts)
    day = {-1: "어제", 0: "오늘", 1: "내일"}.get((t.date() - date.today()).days) or f"{t.month}월 {t.day}일"
    return f"{day} {t:%H:%M}"


def _took(sec: float | None) -> str:
    if sec is None:
        return ""
    m, s = divmod(round(sec), 60)
    return " · " + (f"{m}분 {s}초" if m else f"{s}초")


def _mac(window) -> None:
    """창이 뜬 뒤 메뉴 막대·Dock·알림을 붙인다. 화면을 건드리는 일은 전부 메인 스레드에서 한다."""
    import AppKit
    import Foundation
    from PyObjCTools import AppHelper
    from webview.platforms.cocoa import BrowserView

    from datamates.app import runner, state

    def js(code: str) -> None:
        """화면에 시킨다. window.evaluate_js 는 답을 기다려서 메인 스레드에서 부르면 멈춘다."""
        BrowserView.instances[window.uid].webview.evaluateJavaScript_completionHandler_(code, None)

    def fill(menu, me) -> None:
        g = runner.glance()

        def add(title: str, action: str | None = None, key: str = "", sub: str = "", run: dict | None = None):
            item = menu.addItemWithTitle_action_keyEquivalent_(title, action, key)
            item.setTarget_(None if action == "terminate:" else me)
            if sub:
                item.setSubtitle_(sub)
            if run:
                item.setRepresentedObject_(json.dumps([run["catalog"], run["dag_id"].removeprefix(runner.DAG_PREFIX)]))
            return item

        run = g["running"]
        add(f"{run[0]} 실행 중" + (f" 외 {len(run) - 1}건" if len(run) > 1 else "") if run else "실행 중인 작업 없음")
        menu.addItem_(AppKit.NSMenuItem.separatorItem())
        menu.addItem_(AppKit.NSMenuItem.sectionHeaderWithTitle_("최근 실행"))
        if last := g["last"]:
            add(last["name"], "openRun:", sub=f"{'성공' if last['ok'] else '실패'} · {_when(last['at'])}{_took(last['took'])}",
                run=last).setImage_(dot(last["ok"]))
        else:
            add("없음")
        menu.addItem_(AppKit.NSMenuItem.sectionHeaderWithTitle_("다음 예약"))
        if nxt := g["next"]:
            add(nxt["name"], "openRun:", sub=_when(nxt["at"]), run=nxt)
        else:
            add("일시정지됨" if g["held"] else "없음")
        menu.addItem_(AppKit.NSMenuItem.separatorItem())
        add("datamates 열기", "open:", "o")
        add("모든 예약 재개" if g["held"] else "모든 예약 일시정지", "hold:" if g["held"] or g["can_hold"] else None)
        menu.addItem_(AppKit.NSMenuItem.separatorItem())
        add("datamates 종료", "terminate:", "q")

    def dot(ok: bool):
        conf = AppKit.NSImageSymbolConfiguration.configurationWithPaletteColors_(
            [AppKit.NSColor.systemGreenColor() if ok else AppKit.NSColor.systemRedColor()]).configurationByApplyingConfiguration_(
            AppKit.NSImageSymbolConfiguration.configurationWithPointSize_weight_(8, 0))
        return AppKit.NSImage.imageWithSystemSymbolName_accessibilityDescription_(
            "circle.fill", "성공" if ok else "실패").imageWithSymbolConfiguration_(conf)

    class Delegate(BrowserView.AppDelegate):
        def applicationShouldTerminate_(self, app):
            global quitting
            if runner.busy():
                ask = AppKit.NSAlert.alloc().init()
                ask.setMessageText_("실행 중인 작업이 있습니다.")
                ask.setInformativeText_("종료하면 실행이 중단됩니다.")
                ask.addButtonWithTitle_("취소")
                ask.addButtonWithTitle_("종료")
                if ask.runModal() == AppKit.NSAlertFirstButtonReturn:
                    return Foundation.NO
            quitting = True
            return Foundation.YES

        def applicationWillTerminate_(self, note):
            # 여기서 바로 끝낸다. 그냥 두면 macOS 가 exit() 로 끝내면서 DuckDB 의 뒷정리가 파이썬 밖에서
            # 돌아 «예기치 않게 종료되었습니다» 가 뜬다. 창고와 메타스토어는 커밋된 상태라 잃는 것이 없다.
            runner.stop()
            sys.stdout.flush()
            os._exit(0)

        def applicationShouldHandleReopen_hasVisibleWindows_(self, app, visible):
            window.show()
            return True

        def open_(self, sender):
            window.show()

        def openRun_(self, sender):
            window.show()
            cat, jid = json.loads(sender.representedObject())
            to = json.dumps(f"#/pipeline/{jid}")
            # 다른 데이터셋의 실행이면 그 데이터셋으로 옮겨 연다. 고치던 내용이 있으면 화면이 먼저 묻는다.
            js(f"if (CATALOG === {json.dumps(cat)}) location.hash = {to}; else metaGo(() => openCatalog({json.dumps(cat)}, {to}))")

        def settings_(self, sender):
            window.show()
            js("if (!document.querySelector('.scrim')) settingsModal()")

        def hold_(self, sender):
            runner.hold_all(not runner.glance()["held"])
            state.invalidate()
            js("if (!document.querySelector('.scrim')) DM.boot({ keep: true }).then(render)")

        def menuNeedsUpdate_(self, menu):
            menu.removeAllItems()
            fill(menu, self)

    def attach() -> None:
        me = Delegate.alloc().init()
        app = AppKit.NSApplication.sharedApplication()
        app.setDelegate_(me)
        item = AppKit.NSStatusBar.systemStatusBar().statusItemWithLength_(AppKit.NSSquareStatusItemLength)
        icon = AppKit.NSImage.alloc().initWithContentsOfFile_(str(ROOT / "desktop/mac/menubar.png"))
        icon.setSize_((18, 18))
        icon.setTemplate_(True)
        item.button().setImage_(icon)
        item.button().setToolTip_("datamates")
        menu = AppKit.NSMenu.alloc().init()
        menu.setDelegate_(me)      # 열 때마다 새로 채운다
        item.setMenu_(menu)
        conf = AppKit.NSMenuItem.alloc().initWithTitle_action_keyEquivalent_("설정…", "settings:", ",")
        conf.setTarget_(me)
        app.mainMenu().itemAtIndex_(0).submenu().insertItem_atIndex_(conf, 1)
        # 윈도우 메뉴 — 닫기(⌘W)는 창을 숨기기만 한다(closing 이 받는다)
        wins = AppKit.NSMenu.alloc().initWithTitle_("윈도우")
        for title, action, key in (("최소화", "performMiniaturize:", "m"), ("확대/축소", "performZoom:", ""), ("닫기", "performClose:", "w")):
            wins.addItemWithTitle_action_keyEquivalent_(title, action, key)
        holder = AppKit.NSMenuItem.alloc().initWithTitle_action_keyEquivalent_("윈도우", None, "")
        holder.setSubmenu_(wins)
        app.mainMenu().addItem_(holder)
        app.setWindowsMenu_(wins)
        # 창이 숨어 있어도 예약이 제시간에 돌게 한다(App Nap 끄기). 컴퓨터가 잠드는 것은 막지 않는다.
        nap = Foundation.NSProcessInfo.processInfo().beginActivityWithOptions_reason_(
            Foundation.NSActivityUserInitiatedAllowingIdleSystemSleep, "예약 실행")
        _keep.extend([me, item, nap])

    AppHelper.callAfter(attach)
    runner.LISTENERS.append(_notify)


_keep: list = []      # Objective-C 쪽이 약하게만 잡는 것들


def _notify(name: str, ok: bool, dag_id: str) -> None:
    """실패만 알린다. 파이프라인에서 알림을 끈 것은 건너뛴다."""
    from datamates.app import runner
    if ok or not (runner._job(dag_id) or {}).get("notify", True):
        return
    try:
        import UserNotifications as UN
        center = UN.UNUserNotificationCenter.currentNotificationCenter()
        body = UN.UNMutableNotificationContent.alloc().init()
        body.setTitle_(f"{name} 실행 실패")
        body.setBody_("데이터 파이프라인에서 로그를 확인하세요.")
        req = UN.UNNotificationRequest.requestWithIdentifier_content_trigger_(f"{dag_id}-{time.time()}", body, None)

        def allowed(granted, _error) -> None:
            if granted:
                center.addNotificationRequest_withCompletionHandler_(req, None)

        center.requestAuthorizationWithOptions_completionHandler_(UN.UNAuthorizationOptionAlert | UN.UNAuthorizationOptionSound, allowed)
    except Exception as e:      # noqa: BLE001 — 알림이 안 돼도 실행 기록은 화면에 있다
        print(f"[desktop] 알림을 띄우지 못했습니다: {e}", flush=True)


def main() -> None:
    (HOME / "logs").mkdir(parents=True, exist_ok=True)
    if not sys.stdout or not sys.stdout.isatty():      # Finder 로 켜면 볼 곳이 없다. 파일에 남긴다
        log = open(HOME / "logs" / "app.log", "a", buffering=1, encoding="utf-8")      # noqa: SIM115
        os.dup2(log.fileno(), 1)
        os.dup2(log.fileno(), 2)
    # 같은 데이터 폴더를 두 앱이 열면 예약이 두 번 돈다.
    lock = open(HOME / "app.lock", "w")      # noqa: SIM115
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        _alert("이미 켜져 있습니다. 메뉴 막대의 돛단배에서 열 수 있습니다.")
        sys.exit(1)

    import webview

    from desktop.setup_home import prepare
    prepare()
    sock = _listen()
    _serve(sock)
    webview.settings["ALLOW_DOWNLOADS"] = True
    window = webview.create_window("datamates", f"http://127.0.0.1:{sock.getsockname()[1]}/", width=1440, height=900,
                                   min_size=(1024, 680), text_select=True, background_color="#F1F3F7")      # 첫 화면의 바탕색 — 켜질 때 흰 화면이 번쩍이지 않는다

    def closing() -> bool:
        if not quitting:
            window.hide()
        return quitting

    window.events.closing += closing
    window.events.before_show += _frame
    webview.start(_mac, window, private_mode=False, storage_path=str(HOME / "webview"),
                  localization={"cocoa.menu.about": "정보", "cocoa.menu.services": "서비스", "cocoa.menu.view": "보기",
                                "cocoa.menu.edit": "편집", "cocoa.menu.hide": "가리기", "cocoa.menu.hideOthers": "기타 가리기",
                                "cocoa.menu.showAll": "모두 보기", "cocoa.menu.quit": "종료", "cocoa.menu.fullscreen": "전체 화면",
                                "cocoa.menu.cut": "오려두기", "cocoa.menu.copy": "복사", "cocoa.menu.paste": "붙여넣기",
                                "cocoa.menu.selectAll": "모두 선택"})


if __name__ == "__main__":
    try:
        main()
    except Exception as e:      # noqa: BLE001 — 말없이 꺼지는 것이 가장 나쁘다
        import traceback
        traceback.print_exc()
        _alert(f"{e}\n\n자세한 기록: {HOME / 'logs' / 'app.log'}")
        os._exit(1)
