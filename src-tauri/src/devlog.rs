//! Writes `logs/actions.jsonl` and `logs/performance.jsonl` during `pnpm app:dev`.
//! The Vite plugin in `scripts/devlog-plugin.mjs` appends the webview's side to the same files.

use std::collections::{HashMap, HashSet};
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::sync::{mpsc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde_json::{json, Value};
use sysinfo::{Pid, Process, ProcessRefreshKind, ProcessesToUpdate, System};
use tauri::{AppHandle, WebviewWindow, WindowEvent};

use quilltex_core::trace;

const PING_INTERVAL: Duration = Duration::from_millis(250);
const BLOCKED_AFTER: Duration = Duration::from_millis(500);
const SLOW_PING_MS: f64 = 50.0;
const SAMPLE_INTERVAL: Duration = Duration::from_secs(2);
const WINDOW_BURST: Duration = Duration::from_millis(500);

enum Log {
    Actions,
    Performance,
}

static WRITER: OnceLock<mpsc::Sender<(Log, String)>> = OnceLock::new();

pub fn start(app: &AppHandle, window: &WebviewWindow) {
    if let Err(e) = start_writer() {
        eprintln!("quilltex: could not open the dev logs: {e}");
        return;
    }
    trace::set_sink(|name, ms, detail| write(Log::Performance, name, ms, detail));
    write_session();
    watch_window(window);
    let app = app.clone();
    std::thread::spawn(move || watch_main_thread(&app));
    std::thread::spawn(sample_system);
}

pub fn action(name: &str, detail: Value) {
    write(Log::Actions, name, None, detail);
}

fn start_writer() -> std::io::Result<()> {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../logs");
    std::fs::create_dir_all(&dir)?;
    let open = |name: &str| OpenOptions::new().create(true).append(true).open(dir.join(name));
    let mut actions: File = open("actions.jsonl")?;
    let mut performance: File = open("performance.jsonl")?;
    let (tx, rx) = mpsc::channel::<(Log, String)>();
    let _ = WRITER.set(tx);
    std::thread::spawn(move || {
        for (log, line) in rx {
            let file = match log {
                Log::Actions => &mut actions,
                Log::Performance => &mut performance,
            };
            let _ = file.write_all(line.as_bytes());
        }
    });
    Ok(())
}

fn write(log: Log, name: &str, ms: Option<f64>, detail: Value) {
    let Some(writer) = WRITER.get() else { return };
    let mut entry = json!({ "t": chrono::Utc::now().timestamp_millis(), "src": "rust", "ev": name });
    if let Some(ms) = ms {
        entry["ms"] = json!(ms);
    }
    if let Value::Object(fields) = detail {
        entry.as_object_mut().unwrap().extend(fields);
    }
    let _ = writer.send((log, format!("{entry}\n")));
}

fn write_session() {
    let Ok(mut sys) = System::new() else { return };
    sys.refresh_memory();
    let session = json!({
        "os": System::long_os_version().ok(),
        "arch": std::env::consts::ARCH,
        "cores": std::thread::available_parallelism().map(|n| n.get()).unwrap_or(0),
        "memoryMb": sys.total_memory() / 1_048_576,
        "debugBuild": cfg!(debug_assertions),
        "pid": std::process::id(),
    });
    action("session.start", session.clone());
    write(Log::Performance, "session.start", None, session);
}

fn watch_window(window: &WebviewWindow) {
    let burst = Mutex::new((Instant::now(), 0u32));
    window.on_window_event(move |event| match event {
        WindowEvent::Focused(focused) => action("window.focus", json!({ "focused": focused })),
        WindowEvent::CloseRequested { .. } => action("window.close", json!({})),
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            let mut burst = burst.lock().unwrap();
            burst.1 += 1;
            if burst.0.elapsed() >= WINDOW_BURST {
                action("window.geometry", json!({ "count": burst.1 }));
                *burst = (Instant::now(), 0);
            }
        }
        _ => {}
    });
}

fn watch_main_thread(app: &AppHandle) {
    loop {
        std::thread::sleep(PING_INTERVAL);
        let (tx, rx) = mpsc::channel();
        let sent = Instant::now();
        let ping = move || {
            let _ = tx.send(());
        };
        if app.run_on_main_thread(ping).is_err() {
            return;
        }
        let mut wait = BLOCKED_AFTER;
        let mut blocked = false;
        loop {
            match rx.recv_timeout(wait) {
                Ok(()) => break,
                Err(mpsc::RecvTimeoutError::Disconnected) => return,
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    blocked = true;
                    wait = SAMPLE_INTERVAL;
                    let running = trace::in_progress();
                    write(Log::Performance, "main.blocked", Some(trace::elapsed_ms(sent)), json!({ "running": running }));
                }
            }
        }
        let ms = trace::elapsed_ms(sent);
        if blocked {
            write(Log::Performance, "main.unblocked", Some(ms), json!({}));
        } else if ms > SLOW_PING_MS {
            write(Log::Performance, "main.slow", Some(ms), json!({}));
        }
    }
}

fn sample_system() {
    let own = Pid::from_u32(std::process::id());
    let mut sys = match System::new() {
        Ok(sys) => sys,
        Err(e) => return eprintln!("quilltex: system sampling is unavailable: {e}"),
    };
    loop {
        let started = Instant::now();
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_cpu().with_memory());
        let family = app_family(&sys, own);
        let (app, others): (Vec<&Process>, Vec<&Process>) = sys
            .processes()
            .values()
            .filter(|p| p.thread_kind().is_none() && p.pid().as_u32() != 0)
            .partition(|p| family.contains(&p.pid()) || is_mac_webview(p));
        let detail = json!({
            "cpu": round(sys.global_cpu_usage()),
            "memoryUsedMb": sys.used_memory() / 1_048_576,
            "memoryTotalMb": sys.total_memory() / 1_048_576,
            "processes": sys.processes().len(),
            "app": usage_by_name(app, usize::MAX),
            "others": usage_by_name(others, 5),
        });
        write(Log::Performance, "system", Some(trace::elapsed_ms(started)), detail);
        std::thread::sleep(SAMPLE_INTERVAL);
    }
}

fn app_family(sys: &System, own: Pid) -> HashSet<Pid> {
    let mut family = HashSet::from([own]);
    loop {
        let before = family.len();
        for (pid, process) in sys.processes() {
            if process.parent().is_some_and(|parent| family.contains(&parent)) {
                family.insert(*pid);
            }
        }
        if family.len() == before {
            return family;
        }
    }
}

/// WebKit runs outside the app's process tree on macOS, so other apps' views can be counted too.
fn is_mac_webview(process: &Process) -> bool {
    cfg!(target_os = "macos") && process.name().to_string_lossy().starts_with("com.apple.WebKit")
}

/// CPU is a percentage of one core, so a busy multi-threaded process goes past 100.
fn usage_by_name(processes: Vec<&Process>, limit: usize) -> Value {
    let mut totals: HashMap<String, (usize, f32, u64)> = HashMap::new();
    for p in processes {
        let total = totals.entry(p.name().to_string_lossy().into_owned()).or_default();
        total.0 += 1;
        total.1 += p.cpu_usage();
        total.2 += p.memory();
    }
    let mut rows: Vec<_> = totals.into_iter().collect();
    rows.sort_by(|a, b| b.1 .1.total_cmp(&a.1 .1));
    rows.into_iter()
        .take(limit)
        .map(|(name, (count, cpu, memory))| json!({ "name": name, "count": count, "cpu": round(cpu), "memoryMb": memory / 1_048_576 }))
        .collect()
}

fn round(n: f32) -> f64 {
    (f64::from(n) * 10.0).round() / 10.0
}
