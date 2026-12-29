mod browser;
mod diagnostics;
mod intelligence;
mod store;

use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent};
use tauri::{Manager, PhysicalPosition, PhysicalSize, WindowEvent};

static MENU_IMAGES_OK: AtomicBool = AtomicBool::new(false);
static FOCUS_EPOCH: AtomicU64 = AtomicU64::new(0);
static TRAY_ANCHOR: Mutex<Option<TrayAnchor>> = Mutex::new(None);
static TRAY_HEIGHT: Mutex<f64> = Mutex::new(TRAY_PANEL_MAX_HEIGHT);
static TRAY_CLICK_STATE: Mutex<TrayClickState> = Mutex::new(TrayClickState {
    suppress_left_up: false,
});

const TRAY_ID: &str = "barklarm-tray";
const TRAY_PANEL_WIDTH: f64 = 380.0;
const TRAY_PANEL_MIN_HEIGHT: f64 = 200.0;
const TRAY_PANEL_MAX_HEIGHT: f64 = 520.0;
const TRAY_PANEL_GAP: i32 = 6;
const TRAY_PANEL_MARGIN: i32 = 8;

#[derive(Clone, Copy, Debug)]
struct TrayAnchor {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    work_x: i32,
    work_y: i32,
    work_width: u32,
    work_height: u32,
    scale: f64,
}

fn tray_panel_position(anchor: TrayAnchor, panel_width: i32, panel_height: i32) -> (i32, i32) {
    let icon_center = anchor.x + anchor.width as i32 / 2;
    let below = anchor.y + anchor.height as i32 / 2 < anchor.work_y + anchor.work_height as i32 / 2;
    let min_x = anchor.work_x + TRAY_PANEL_MARGIN;
    let max_x = anchor.work_x + anchor.work_width as i32 - panel_width - TRAY_PANEL_MARGIN;
    let x = (icon_center - panel_width / 2).clamp(min_x, max_x.max(min_x));

    let min_y = anchor.work_y + TRAY_PANEL_MARGIN;
    let max_y = anchor.work_y + anchor.work_height as i32 - panel_height - TRAY_PANEL_MARGIN;
    let preferred_y = if below {
        anchor.y + anchor.height as i32 + TRAY_PANEL_GAP
    } else {
        anchor.y - panel_height - TRAY_PANEL_GAP
    };
    (x, preferred_y.clamp(min_y, max_y.max(min_y)))
}

fn clamp_tray_height(height: f64) -> f64 {
    height.clamp(TRAY_PANEL_MIN_HEIGHT, TRAY_PANEL_MAX_HEIGHT)
}

#[cfg(target_os = "macos")]
tauri_nspanel::tauri_panel! {
    panel!(BarklarmTrayPanel {
        config: {
            can_become_key_window: true,
            is_floating_panel: true
        }
    })
}

// Only an NSPanel can be ordered above another app's full-screen Space on macOS.
#[cfg(target_os = "macos")]
fn configure_tray_panel(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    use objc2_app_kit::{NSStatusWindowLevel, NSWindowCollectionBehavior, NSWindowStyleMask};
    use tauri_nspanel::WebviewWindowExt;

    let panel = window.to_panel::<BarklarmTrayPanel>()?;
    if let Err(error) = panel.add_style_mask(NSWindowStyleMask::NonactivatingPanel) {
        println!("[tray] nonactivating panel style unavailable: {error}");
    }
    panel.set_collection_behavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary,
    );
    panel.set_level(NSStatusWindowLevel as i64);
    Ok(())
}

fn apply_tray_position(
    window: &tauri::WebviewWindow,
    anchor: TrayAnchor,
    height: f64,
) -> tauri::Result<()> {
    let panel_height = (height * anchor.scale).round() as i32;
    let panel_width = (TRAY_PANEL_WIDTH * anchor.scale).round() as i32;
    let (x, y) = tray_panel_position(anchor, panel_width, panel_height);
    window.set_size(PhysicalSize::new(panel_width as u32, panel_height as u32))?;
    window.set_position(PhysicalPosition::new(x, y))?;
    Ok(())
}

fn restore_main_window(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    let _ = window.unminimize();
    window.show()?;
    window.set_focus()?;
    Ok(())
}

// macOS 27 hides menu item images for apps linked against the macOS 27 SDK.
// Tauri/muda doesn't expose `preferredImageVisibility` yet, so restore it
// whenever a native menu begins tracking.
#[cfg(target_os = "macos")]
fn install_menu_image_visibility_fix() -> bool {
    use block2::RcBlock;
    use objc2::{class, msg_send, sel};
    use objc2_app_kit::{NSMenu, NSMenuDidBeginTrackingNotification};
    use objc2_foundation::{NSNotification, NSNotificationCenter};
    use std::ptr::NonNull;

    let supported: bool = unsafe {
        msg_send![
            class!(NSMenuItem),
            instancesRespondToSelector: sel!(setPreferredImageVisibility:)
        ]
    };
    if !supported {
        // Pre-macOS 27 draws menu item images normally.
        return true;
    }

    unsafe fn make_images_visible(menu: &NSMenu) {
        for item in menu.itemArray().iter() {
            let responds: bool =
                msg_send![&*item, respondsToSelector: sel!(setPreferredImageVisibility:)];
            if responds {
                let _: () = msg_send![&*item, setPreferredImageVisibility: 1isize];
            }
            if let Some(submenu) = item.submenu() {
                unsafe { make_images_visible(&submenu) };
            }
        }
        menu.update();
    }

    let block = RcBlock::new(|notification: NonNull<NSNotification>| unsafe {
        let notification = notification.as_ref();
        if let Some(object) = notification.object()
            && let Some(menu) = object.downcast_ref::<NSMenu>()
        {
            make_images_visible(menu);
        }
    });

    let observer = unsafe {
        NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
            Some(NSMenuDidBeginTrackingNotification),
            None,
            None,
            &block,
        )
    };

    // The notification center owns both the block and the observer for the
    // lifetime of the app; leaking these handles keeps them registered.
    std::mem::forget(observer);
    std::mem::forget(block);
    true
}

#[tauri::command]
fn menu_images_supported() -> bool {
    if std::env::var("BARKLARM_MENU_FALLBACK").as_deref() == Ok("1") {
        return false;
    }
    MENU_IMAGES_OK.load(Ordering::Relaxed)
}

#[tauri::command]
fn log_frontend(message: String) {
    // Frontend exception text can contain observer URLs or provider responses.
    log::warn!(
        target: "barklarm.frontend",
        "frontend error reported ({})",
        message.len()
    );
}

#[tauri::command]
fn show_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("tray") {
        window.hide().map_err(|error| error.to_string())?;
    }
    if let Some(window) = app.get_webview_window("main") {
        restore_main_window(&window).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_main_window(app: tauri::AppHandle) -> Result<(), String> {
    show_window(app)
}

#[tauri::command]
fn hide_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("tray") {
        window.hide().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn show_tray_panel(
    app: tauri::AppHandle,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
) -> Result<(), String> {
    let window = app
        .get_webview_window("tray")
        .ok_or_else(|| "tray window is unavailable".to_string())?;
    let monitor = app
        .monitor_from_point(
            x as f64 + width as f64 / 2.0,
            y as f64 + height as f64 / 2.0,
        )
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten())
        .or_else(|| window.primary_monitor().ok().flatten())
        .ok_or_else(|| "tray monitor is unavailable".to_string())?;
    let work = monitor.work_area();
    let anchor = TrayAnchor {
        x,
        y,
        width,
        height,
        work_x: work.position.x,
        work_y: work.position.y,
        work_width: work.size.width,
        work_height: work.size.height,
        scale: monitor.scale_factor(),
    };
    *TRAY_ANCHOR.lock().map_err(|error| error.to_string())? = Some(anchor);

    let height = *TRAY_HEIGHT.lock().map_err(|error| error.to_string())?;
    apply_tray_position(&window, anchor, clamp_tray_height(height))
        .map_err(|error| error.to_string())?;
    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::ManagerExt;

        if let Ok(panel) = app.get_webview_panel("tray") {
            app.run_on_main_thread(move || {
                panel.order_front_regardless();
                panel.make_key_window();
            })
            .map_err(|error| error.to_string())?;
        } else {
            window.show().map_err(|error| error.to_string())?;
            window.set_focus().map_err(|error| error.to_string())?;
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        window.show().map_err(|error| error.to_string())?;
        window.set_focus().map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn toggle_tray_window(
    app: tauri::AppHandle,
    x: i32,
    y: i32,
    width: u32,
    height: u32,
) -> Result<(), String> {
    let Some(window) = app.get_webview_window("tray") else {
        return Ok(());
    };
    if window.is_visible().map_err(|error| error.to_string())? {
        window.hide().map_err(|error| error.to_string())?;
        return Ok(());
    }
    show_tray_panel(app, x, y, width, height)
}

#[tauri::command]
fn resize_tray_panel(app: tauri::AppHandle, height: f64) -> Result<(), String> {
    let Some(window) = app.get_webview_window("tray") else {
        return Ok(());
    };
    let anchor = *TRAY_ANCHOR.lock().map_err(|error| error.to_string())?;
    if let Some(anchor) = anchor {
        let height = clamp_tray_height(height);
        *TRAY_HEIGHT.lock().map_err(|error| error.to_string())? = height;
        apply_tray_position(&window, anchor, height).map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum TrayAction {
    TogglePanel(Option<(i32, i32, u32, u32)>),
    ShowMain,
}

fn tray_rect_bounds(rect: tauri::Rect) -> (i32, i32, u32, u32) {
    let position = rect.position.to_physical::<i32>(1.0);
    let size = rect.size.to_physical::<u32>(1.0);
    (position.x, position.y, size.width, size.height)
}

fn tray_action(event: &TrayIconEvent) -> Option<TrayAction> {
    match event {
        TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            rect,
            ..
        } => {
            let (x, y, width, height) = tray_rect_bounds(*rect);
            Some(TrayAction::TogglePanel(
                (width > 0 && height > 0).then_some((x, y, width, height)),
            ))
        }
        TrayIconEvent::Click {
            button: MouseButton::Right,
            button_state: MouseButtonState::Up,
            ..
        } => Some(TrayAction::ShowMain),
        TrayIconEvent::DoubleClick {
            button: MouseButton::Left,
            ..
        } => Some(TrayAction::ShowMain),
        _ => None,
    }
}

#[derive(Default)]
struct TrayClickState {
    suppress_left_up: bool,
}

// A Windows double click arrives as Click(Up), DoubleClick, Click(Up). The
// DoubleClick restores the main window, so the trailing Up must not toggle the
// tray panel back open over it.
fn tray_gesture_action(state: &mut TrayClickState, event: &TrayIconEvent) -> Option<TrayAction> {
    match event {
        TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Down,
            ..
        } => {
            // A fresh press starts a new gesture; never carry suppression into it.
            state.suppress_left_up = false;
            None
        }
        TrayIconEvent::DoubleClick {
            button: MouseButton::Left,
            ..
        } => {
            state.suppress_left_up = true;
            Some(TrayAction::ShowMain)
        }
        TrayIconEvent::Click {
            button: MouseButton::Left,
            button_state: MouseButtonState::Up,
            ..
        } if state.suppress_left_up => {
            state.suppress_left_up = false;
            None
        }
        _ => tray_action(event),
    }
}

fn tray_anchor() -> Option<(i32, i32, u32, u32)> {
    let anchor = *TRAY_ANCHOR.lock().ok()?;
    anchor.map(|anchor| (anchor.x, anchor.y, anchor.width, anchor.height))
}

// Tray activation lives in Rust so a hung or suspended main renderer cannot take
// the only way back into the app with it.
fn handle_tray_icon_event(app: &tauri::AppHandle, event: TrayIconEvent) {
    if event.id().as_ref() != TRAY_ID {
        return;
    }
    let action = match TRAY_CLICK_STATE.lock() {
        Ok(mut state) => tray_gesture_action(&mut state, &event),
        Err(error) => {
            println!("[tray] click state unavailable: {error}");
            tray_action(&event)
        }
    };
    match action {
        Some(TrayAction::TogglePanel(rect)) => {
            let result = match rect.or_else(tray_anchor) {
                // Without a tray rectangle or a remembered anchor, the main window is the only safe surface.
                // The same applies when the tray window itself is unavailable.
                Some((x, y, width, height)) if app.get_webview_window("tray").is_some() => {
                    toggle_tray_window(app.clone(), x, y, width, height)
                }
                _ => show_window(app.clone()),
            };
            if let Err(error) = result {
                println!("[tray] panel toggle failed, opening the main window: {error}");
                if let Err(error) = show_window(app.clone()) {
                    println!("[tray] main window fallback failed: {error}");
                }
            }
        }
        Some(TrayAction::ShowMain) => {
            if let Err(error) = show_window(app.clone()) {
                println!("[tray] main window restore failed: {error}");
            }
        }
        None => {}
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .manage(intelligence::IntelligenceState::default())
        .plugin(
            tauri_plugin_log::Builder::new()
                .clear_targets()
                .target(
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir {
                        file_name: Some("barklarm".into()),
                    })
                    .filter(|metadata| diagnostics::is_approved_log_target(metadata.target())),
                )
                .level(log::LevelFilter::Info)
                .max_file_size(1_000_000)
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepSome(3))
                .build(),
        )
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .on_tray_icon_event(handle_tray_icon_event);
    #[cfg(target_os = "macos")]
    let builder = builder.plugin(tauri_nspanel::init());

    let app = builder
        .invoke_handler(tauri::generate_handler![
            store::load_config,
            store::save_config,
            store::import_config,
            store::export_config,
            store::quit_app,
            browser::list_browsers,
            browser::open_with_browser,
            log_frontend,
            diagnostics::log_diagnostic,
            show_window,
            open_main_window,
            hide_window,
            show_tray_panel,
            toggle_tray_window,
            resize_tray_panel,
            menu_images_supported,
            intelligence::intelligence_status,
            intelligence::start_model_download,
            intelligence::cancel_model_download,
            intelligence::remove_model,
            intelligence::ensure_managed_runtime,
            intelligence::stop_managed_runtime,
            intelligence::begin_managed_inference,
            intelligence::end_managed_inference,
            intelligence::get_provider_key,
            intelligence::set_provider_key,
            intelligence::delete_provider_key,
            intelligence::has_provider_key,
            intelligence::is_destination_approved,
            intelligence::approve_destination,
            intelligence::revoke_destination,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                app.handle()
                    .set_activation_policy(tauri::ActivationPolicy::Accessory)?;
                let supported = install_menu_image_visibility_fix();
                MENU_IMAGES_OK.store(supported, Ordering::Relaxed);
            }

            if let Some(window) = app.get_webview_window("main") {
                let window_for_close = window.clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        let _ = window_for_close.hide();
                    }
                });
            }

            if let Some(window) = app.get_webview_window("tray") {
                #[cfg(target_os = "macos")]
                if let Err(error) = configure_tray_panel(&window) {
                    println!("[tray] panel conversion unavailable: {error}");
                }
                let window_for_close = window.clone();
                window.on_window_event(move |event| match event {
                    WindowEvent::CloseRequested { api, .. } => {
                        api.prevent_close();
                        let _ = window_for_close.hide();
                    }
                    WindowEvent::Focused(true) => {
                        FOCUS_EPOCH.fetch_add(1, Ordering::Relaxed);
                    }
                    WindowEvent::Focused(false) => {
                        // Tray clicks can move focus before the native toggle runs.
                        let epoch = FOCUS_EPOCH.fetch_add(1, Ordering::Relaxed) + 1;
                        let window = window_for_close.clone();
                        std::thread::spawn(move || {
                            std::thread::sleep(Duration::from_millis(250));
                            if FOCUS_EPOCH.load(Ordering::Relaxed) == epoch {
                                let _ = window.hide();
                            }
                        });
                    }
                    _ => {}
                });
            }

            log::info!(target: "barklarm.lifecycle", "application started");
            intelligence::cleanup_stale(app.handle());
            intelligence::spawn_idle_reaper(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|handle, event| {
        if let tauri::RunEvent::Exit = event {
            log::info!(target: "barklarm.lifecycle", "application exiting");
            intelligence::shutdown(handle);
        }
    });
}

#[cfg(test)]
mod tray_tests {
    use super::{
        TRAY_ID, TrayAction, TrayAnchor, TrayClickState, tray_action, tray_gesture_action,
        tray_panel_position,
    };
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconEvent, TrayIconId};
    use tauri::{PhysicalPosition, PhysicalSize, Position, Rect, Size};

    fn anchor(y: i32, height: u32, work_y: i32, work_height: u32) -> TrayAnchor {
        TrayAnchor {
            x: 600,
            y,
            width: 24,
            height,
            work_x: 0,
            work_y,
            work_width: 1440,
            work_height,
            scale: 2.0,
        }
    }

    fn rect(x: i32, y: i32, width: u32, height: u32) -> Rect {
        Rect {
            position: Position::Physical(PhysicalPosition::new(x, y)),
            size: Size::Physical(PhysicalSize::new(width, height)),
        }
    }

    fn click(button: MouseButton, button_state: MouseButtonState, bounds: Rect) -> TrayIconEvent {
        TrayIconEvent::Click {
            id: TrayIconId::new(TRAY_ID),
            position: PhysicalPosition::new(0.0, 0.0),
            rect: bounds,
            button,
            button_state,
        }
    }

    fn double_click() -> TrayIconEvent {
        TrayIconEvent::DoubleClick {
            id: TrayIconId::new(TRAY_ID),
            position: PhysicalPosition::new(0.0, 0.0),
            rect: rect(600, 0, 24, 24),
            button: MouseButton::Left,
        }
    }

    #[test]
    fn places_below_a_top_menu_bar() {
        let (x, y) = tray_panel_position(anchor(0, 24, 0, 875), 760, 400);
        assert_eq!(x, 232);
        assert_eq!(y, 30);
    }

    #[test]
    fn places_above_a_bottom_taskbar() {
        let (x, y) = tray_panel_position(anchor(850, 24, 0, 875), 760, 400);
        assert_eq!(x, 232);
        assert_eq!(y, 444);
    }

    #[test]
    fn clamps_to_the_visible_work_area() {
        let mut edge = anchor(0, 24, 0, 875);
        edge.x = 1430;
        let (x, y) = tray_panel_position(edge, 760, 400);
        assert_eq!(x, 672);
        assert_eq!(y, 30);
    }

    #[test]
    fn clamps_a_tall_panel_inside_the_work_area() {
        let (_, y) = tray_panel_position(anchor(850, 24, 0, 875), 760, 900);
        assert_eq!(y, 8);
    }

    #[test]
    fn left_click_up_toggles_the_panel_at_the_icon() {
        let event = click(
            MouseButton::Left,
            MouseButtonState::Up,
            rect(600, 0, 24, 24),
        );
        assert_eq!(
            tray_action(&event),
            Some(TrayAction::TogglePanel(Some((600, 0, 24, 24))))
        );
    }

    #[test]
    fn left_click_without_an_icon_rect_falls_back() {
        let event = click(MouseButton::Left, MouseButtonState::Up, rect(0, 0, 0, 0));
        assert_eq!(tray_action(&event), Some(TrayAction::TogglePanel(None)));
    }

    #[test]
    fn left_click_down_is_ignored() {
        let event = click(
            MouseButton::Left,
            MouseButtonState::Down,
            rect(600, 0, 24, 24),
        );
        assert_eq!(tray_action(&event), None);
    }

    #[test]
    fn right_click_restores_the_main_window() {
        let event = click(
            MouseButton::Right,
            MouseButtonState::Up,
            rect(600, 0, 24, 24),
        );
        assert_eq!(tray_action(&event), Some(TrayAction::ShowMain));
    }

    #[test]
    fn left_double_click_restores_the_main_window() {
        assert_eq!(tray_action(&double_click()), Some(TrayAction::ShowMain));
    }

    #[test]
    fn double_click_does_not_reopen_the_panel_after_restoring_main() {
        let mut state = TrayClickState::default();
        let up = click(
            MouseButton::Left,
            MouseButtonState::Up,
            rect(600, 0, 24, 24),
        );
        assert_eq!(
            tray_gesture_action(&mut state, &up),
            Some(TrayAction::TogglePanel(Some((600, 0, 24, 24))))
        );
        assert_eq!(
            tray_gesture_action(&mut state, &double_click()),
            Some(TrayAction::ShowMain)
        );
        // Windows sends the second ButtonUp after the DoubleClick; it must not
        // toggle the panel back open over the restored main window.
        assert_eq!(tray_gesture_action(&mut state, &up), None);
    }

    #[test]
    fn a_new_left_press_clears_double_click_suppression() {
        let mut state = TrayClickState::default();
        assert_eq!(
            tray_gesture_action(&mut state, &double_click()),
            Some(TrayAction::ShowMain)
        );
        let down = click(
            MouseButton::Left,
            MouseButtonState::Down,
            rect(600, 0, 24, 24),
        );
        assert_eq!(tray_gesture_action(&mut state, &down), None);
        let up = click(
            MouseButton::Left,
            MouseButtonState::Up,
            rect(600, 0, 24, 24),
        );
        assert_eq!(
            tray_gesture_action(&mut state, &up),
            Some(TrayAction::TogglePanel(Some((600, 0, 24, 24))))
        );
    }

    #[test]
    fn right_click_down_does_not_restore_the_main_window() {
        let event = click(
            MouseButton::Right,
            MouseButtonState::Down,
            rect(600, 0, 24, 24),
        );
        assert_eq!(tray_action(&event), None);
    }

    #[test]
    fn hover_events_do_nothing() {
        let event = TrayIconEvent::Enter {
            id: TrayIconId::new(TRAY_ID),
            position: PhysicalPosition::new(0.0, 0.0),
            rect: rect(600, 0, 24, 24),
        };
        assert_eq!(tray_action(&event), None);
    }
}
