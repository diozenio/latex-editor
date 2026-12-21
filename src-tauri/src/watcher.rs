use std::collections::{BTreeMap, BTreeSet};
use std::sync::{mpsc, Mutex};
use std::time::Duration;

use notify::{RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

use quilltex_core::trace;

use crate::state::AppState;

#[derive(Default)]
pub struct WatcherHolder(Mutex<Option<notify::RecommendedWatcher>>);

#[derive(Serialize, Clone)]
struct FsChanged {
    project: String,
    paths: Vec<String>,
}

/// What the interface hears about a changed path. Windows also reports the parent folder of every
/// change, so `.git` and `.quilltex` themselves are noise: the files inside speak for them.
fn reported_path(rel: &str) -> Option<&str> {
    if let Some(inside) = rel.strip_prefix(".git/") {
        let relevant = inside == "HEAD" || inside == "index" || inside.starts_with("refs");
        return relevant.then_some(".git");
    }
    let internal = matches!(rel, ".git" | ".quilltex") || rel.starts_with(".quilltex/build") || rel.ends_with(".quilltex-tmp");
    (!internal).then_some(rel)
}

pub fn restart(app: &AppHandle) {
    let holder = app.state::<WatcherHolder>();
    let mut slot = holder.0.lock().unwrap();
    *slot = None;
    let root = app.state::<AppState>().ws().root().to_path_buf();

    let (tx, rx) = mpsc::channel::<notify::Result<notify::Event>>();
    let Ok(mut watcher) = notify::recommended_watcher(tx) else { return };
    if watcher.watch(&root, RecursiveMode::Recursive).is_err() {
        return;
    }
    *slot = Some(watcher);

    let app = app.clone();
    std::thread::spawn(move || {
        while let Ok(first) = rx.recv() {
            let mut batch = vec![first];
            while let Ok(ev) = rx.recv_timeout(Duration::from_millis(150)) {
                batch.push(ev);
            }
            let raw_events = batch.len();
            let mut by_project: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
            for ev in batch.into_iter().flatten() {
                for path in ev.paths {
                    let Ok(rel) = path.strip_prefix(&root) else { continue };
                    let mut comps = rel.components().map(|c| c.as_os_str().to_string_lossy().to_string());
                    let Some(project) = comps.next() else { continue };
                    let rest: Vec<String> = comps.collect();
                    let rel_path = rest.join("/");
                    if let Some(changed) = reported_path(&rel_path) {
                        by_project.entry(project).or_default().insert(changed.into());
                    }
                }
            }
            trace::mark("watcher.batch", || serde_json::json!({ "rawEvents": raw_events, "emitted": &by_project }));
            for (project, paths) in by_project {
                let _ = app.emit("fs-changed", FsChanged { project, paths: paths.into_iter().collect() });
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::reported_path;

    #[test]
    fn git_status_and_builds_are_not_reported() {
        for rel in [".git", ".git/index.lock", ".git/objects/24/39c1", ".quilltex", ".quilltex/build/main.pdf", "main.tex.quilltex-tmp"] {
            assert_eq!(reported_path(rel), None, "{rel}");
        }
    }

    #[test]
    fn commits_branches_and_files_are_reported() {
        for rel in [".git/HEAD", ".git/index", ".git/refs/heads/main"] {
            assert_eq!(reported_path(rel), Some(".git"), "{rel}");
        }
        for rel in ["", "main.tex", ".gitignore", ".quilltex/project.json"] {
            assert_eq!(reported_path(rel), Some(rel));
        }
    }
}
