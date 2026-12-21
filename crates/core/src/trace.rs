//! Timing hooks for `pnpm app:dev`. Without the `trace` feature every call is a no-op.

#[cfg(feature = "trace")]
pub use enabled::*;

#[cfg(not(feature = "trace"))]
pub use disabled::*;

#[cfg(feature = "trace")]
mod enabled {
    use std::collections::BTreeMap;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::{Mutex, OnceLock};
    use std::thread::ThreadId;
    use std::time::Instant;

    use serde_json::{json, Value};

    type Sink = Box<dyn Fn(&str, Option<f64>, Value) + Send + Sync>;

    struct Active {
        name: &'static str,
        detail: String,
        started: Instant,
        on_main: bool,
    }

    static SINK: OnceLock<Sink> = OnceLock::new();
    static MAIN_THREAD: OnceLock<ThreadId> = OnceLock::new();
    static NEXT_ID: AtomicU64 = AtomicU64::new(0);
    static ACTIVE: Mutex<BTreeMap<u64, Active>> = Mutex::new(BTreeMap::new());

    /// Starts recording. Must be called from the main thread.
    pub fn set_sink(sink: impl Fn(&str, Option<f64>, Value) + Send + Sync + 'static) {
        let _ = MAIN_THREAD.set(std::thread::current().id());
        let _ = SINK.set(Box::new(sink));
    }

    pub fn elapsed_ms(started: Instant) -> f64 {
        (started.elapsed().as_secs_f64() * 10_000.0).round() / 10.0
    }

    #[must_use = "the span ends when it is dropped"]
    pub struct Span(Option<u64>);

    pub fn span(name: &'static str, detail: impl FnOnce() -> String) -> Span {
        if SINK.get().is_none() {
            return Span(None);
        }
        let id = NEXT_ID.fetch_add(1, Ordering::Relaxed);
        let on_main = MAIN_THREAD.get() == Some(&std::thread::current().id());
        let active = Active { name, detail: detail(), started: Instant::now(), on_main };
        ACTIVE.lock().unwrap().insert(id, active);
        Span(Some(id))
    }

    impl Drop for Span {
        fn drop(&mut self) {
            let Some(id) = self.0 else { return };
            let Some(a) = ACTIVE.lock().unwrap().remove(&id) else { return };
            if let Some(sink) = SINK.get() {
                sink(a.name, Some(elapsed_ms(a.started)), json!({ "detail": a.detail, "main": a.on_main }));
            }
        }
    }

    pub fn mark(name: &str, detail: impl FnOnce() -> Value) {
        if let Some(sink) = SINK.get() {
            sink(name, None, detail());
        }
    }

    /// What is running right now, so a freeze can name its cause before it ends.
    pub fn in_progress() -> Value {
        ACTIVE
            .lock()
            .unwrap()
            .values()
            .map(|a| json!({ "ev": a.name, "detail": a.detail, "ms": elapsed_ms(a.started), "main": a.on_main }))
            .collect()
    }
}

#[cfg(not(feature = "trace"))]
mod disabled {
    #[must_use = "the span ends when it is dropped"]
    pub struct Span;

    #[inline(always)]
    pub fn span(_: &'static str, _: impl FnOnce() -> String) -> Span {
        Span
    }

    #[inline(always)]
    pub fn mark(_: &str, _: impl FnOnce() -> serde_json::Value) {}
}
