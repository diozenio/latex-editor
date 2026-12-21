use tauri::plugin::TauriPlugin;
use tauri::{AppHandle, Manager, WebviewWindow, Wry};
use tauri_plugin_window_state::{Builder, StateFlags, DEFAULT_FILENAME};

pub fn plugin() -> TauriPlugin<Wry> {
    Builder::new()
        .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED | StateFlags::FULLSCREEN)
        .build()
}

pub fn is_first_launch(app: &AppHandle) -> bool {
    app.path().app_config_dir().is_ok_and(|dir| !dir.join(DEFAULT_FILENAME).exists())
}

#[cfg(target_os = "macos")]
pub fn fill_screen(window: &WebviewWindow) -> tauri::Result<()> {
    if let Some(monitor) = window.current_monitor()? {
        let area = monitor.work_area();
        window.set_position(area.position)?;
        window.set_size(tauri::PhysicalSize::new(area.size.width, area.size.height))?;
    }
    Ok(())
}

#[cfg(not(target_os = "macos"))]
pub fn fill_screen(window: &WebviewWindow) -> tauri::Result<()> {
    window.maximize()
}
