#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde_json::Value;
use std::{
    fs::{create_dir_all, OpenOptions},
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU16, Ordering},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent, Wry,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};
use tauri_plugin_notification::NotificationExt;

#[derive(Default)]
struct Engine {
    input: Mutex<Option<ChildStdin>>,
    status: Mutex<Value>,
    closing: AtomicBool,
}

impl Engine {
    fn send(&self, action: &str) -> bool {
        let mut input = self.input.lock().unwrap();
        if let Some(pipe) = input.as_mut() {
            return writeln!(pipe, "{action}").is_ok();
        }
        false
    }

    fn request_quit(&self) {
        if !self.closing.swap(true, Ordering::SeqCst) {
            self.send("checkQuit");
        }
    }
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

struct Tray {
    active: MenuItem<Wry>,
    last: MenuItem<Wry>,
    next: MenuItem<Wry>,
    hold: MenuItem<Wry>,
}

impl Tray {
    fn new(app: &AppHandle) -> tauri::Result<Self> {
        let item =
            |id: &str, text: &str, enabled| MenuItem::with_id(app, id, text, enabled, None::<&str>);
        let open = item("open", "datamates 열기", true)?;
        let quit = item("quit", "종료", true)?;
        let items = Self {
            active: item("active", "엔진 연결 중…", false)?,
            last: item("last", "최근 실행 없음", false)?,
            next: item("next", "다음 예약 없음", false)?,
            hold: item("hold", "예약 일시 정지", false)?,
        };
        let menu = Menu::with_items(
            app,
            &[
                &open,
                &items.active,
                &items.last,
                &items.next,
                &items.hold,
                &quit,
            ],
        )?;
        TrayIconBuilder::new().tooltip("datamates")
            .icon_templated(Image::from_bytes(include_bytes!("../icons/tray.png"))?)
            .menu(&menu)
            .on_menu_event(|app,event| {
                let engine = app.state::<Engine>();
                match event.id().as_ref() {
                    "open" => show(app),
                    "quit" => engine.request_quit(),
                    "hold" => {
                        let held = engine.status.lock().unwrap()["held"] == true;
                        engine.send(if held {"resume"} else {"pause"});
                    },
                    key @ ("last" | "next") => {
                        let info = engine.status.lock().unwrap()[key].clone();
                        show(app);
                        if let Some(window) = app.get_webview_window("main") {
                            let _ = window.eval(format!(
                                "window.dispatchEvent(new CustomEvent('studio:pipeline',{{detail:{info}}}))"
                            ));
                        }
                    },
                    _ => {}
                }
            })
            .build(app)?;
        Ok(items)
    }

    fn update(&self, info: &Value) {
        let running = info["running"].as_array().map_or(0, Vec::len);
        let held = info["held"] == true;
        let _ = self.active.set_text(if running > 0 {
            format!("실행 중 {running}건")
        } else {
            "실행 중인 작업 없음".into()
        });
        let _ = self.hold.set_text(if held {
            "예약 재개"
        } else {
            "예약 일시 정지"
        });
        let _ = self.hold.set_enabled(held || info["can_hold"] == true);
        for (key, label, item) in [
            ("last", "최근 실행", &self.last),
            ("next", "다음 예약", &self.next),
        ] {
            let job = &info[key];
            let _ = item.set_enabled(!job.is_null());
            let text = match job["name"].as_str() {
                Some(name) => {
                    let time = job["time"].as_str().unwrap_or_default();
                    let state = match job["ok"].as_bool() {
                        Some(true) => " · 성공",
                        Some(false) => " · 실패",
                        None => "",
                    };
                    format!("{label}  {time}  {name}{state}")
                }
                None => format!("{label} 없음"),
            };
            let _ = item.set_text(text);
        }
    }
}

fn launch(
    app: AppHandle,
    tray: Tray,
    port: Arc<AtomicU16>,
) -> Result<(), Box<dyn std::error::Error>> {
    let home = match std::env::var_os("DATAMATES_HOME") {
        Some(path) => PathBuf::from(path),
        None => app.path().local_data_dir()?.join("DataMates"),
    };
    let logs = home.join("logs");
    create_dir_all(&logs)?;
    let log = OpenOptions::new()
        .create(true)
        .append(true)
        .open(logs.join("app.log"))?;
    let runtime = app.path().resource_dir()?.join("runtime");
    let python = runtime.join("python");
    let exe = python.join(if cfg!(windows) {
        "python.exe"
    } else {
        "bin/python3.12"
    });
    let mut cmd = Command::new(&exe);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .args(["-P", "-m", "desktop.engine"])
        .current_dir(runtime.join("app"))
        .env("PYTHONHOME", &python)
        .env("PYTHONPATH", runtime.join("app"))
        .env("PYTHONDONTWRITEBYTECODE", "1")
        .env("PYTHONUTF8", "1")
        .env("PYTHONNOUSERSITE", "1")
        .env("DATAMATES_HOME", &home)
        .env("DATAMATES_PYTHON", &exe)
        .env("DATAMATES_DUCKDB_EXT", runtime.join("duckdb_ext"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(log)
        .spawn()?;
    let engine = app.state::<Engine>();
    *engine.input.lock().unwrap() = child.stdin.take();
    if engine.closing.load(Ordering::SeqCst) {
        engine.send("checkQuit");
    }
    let reader = BufReader::new(child.stdout.take().unwrap());
    let poll = app.clone();
    thread::spawn(move || {
        while poll.state::<Engine>().send("status") {
            thread::sleep(Duration::from_secs(15));
        }
    });
    let mut error = None;
    let mut stopping = false;
    for line in reader.lines().map_while(Result::ok) {
        let Ok(event) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if let Some(p) = event["port"].as_u64() {
            port.store(p as u16, Ordering::Release);
            let window = app.get_webview_window("main").unwrap();
            if let Err(e) = window.navigate(format!("http://127.0.0.1:{p}/studio/").parse()?) {
                error = Some(e.to_string());
                engine.send("stop");
            }
        } else if let Some(message) = event["error"].as_str() {
            error = Some(message.to_owned());
        } else if let Some(name) = event["failure"].as_str() {
            let _ = app
                .notification()
                .builder()
                .title("파이프라인 실패")
                .body(name)
                .show();
        } else if let Some(info) = event.get("status") {
            tray.update(info);
            *engine.status.lock().unwrap() = info.clone();
        } else if let Some(busy) = event["busy"].as_bool() {
            if !busy
                || app
                    .dialog()
                    .message("실행 중인 작업이 중단됩니다. 종료하시겠습니까?")
                    .buttons(MessageDialogButtons::OkCancel)
                    .blocking_show()
            {
                stopping = true;
                engine.send("stop");
            } else {
                engine.closing.store(false, Ordering::SeqCst);
            }
        }
    }
    engine.input.lock().unwrap().take();
    let status = child.wait()?;
    if let Some(message) = error {
        return Err(message.into());
    }
    if !stopping || !status.success() {
        return Err(format!(
            "데이터 엔진이 종료되었습니다. 로그를 확인하세요.\n{}",
            logs.join("app.log").display()
        )
        .into());
    }
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .manage(Engine::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let port = Arc::new(AtomicU16::new(0));
            let allowed = port.clone();
            WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("datamates")
                .disable_drag_drop_handler()
                .inner_size(1440.0, 900.0)
                .min_inner_size(1024.0, 680.0)
                .center()
                .on_navigation(move |url| {
                    let p = allowed.load(Ordering::Acquire);
                    matches!(url.scheme(), "tauri" | "about")
                        || url.host_str() == Some("tauri.localhost")
                        || (p != 0
                            && url.scheme() == "http"
                            && url.host_str() == Some("127.0.0.1")
                            && url.port() == Some(p))
                })
                .build()?;
            let handle = app.handle().clone();
            let tray = Tray::new(&handle)?;
            thread::spawn(move || {
                let result = launch(handle.clone(), tray, port);
                if let Err(e) = result {
                    handle
                        .dialog()
                        .message(e.to_string())
                        .title("datamates")
                        .blocking_show();
                    handle.exit(1);
                } else {
                    handle.exit(0);
                }
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .build(tauri::generate_context!())
        .expect("datamates 창을 열 수 없습니다.")
        .run(|app, event| match event {
            RunEvent::ExitRequested {
                code: None, api, ..
            } => {
                api.prevent_exit();
                app.state::<Engine>().request_quit();
            }
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show(app),
            _ => {}
        });
}
