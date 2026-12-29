use serde::Deserialize;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrayOperation {
    Create,
    Icon,
    Menu,
    Tooltip,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TrayIpcOperation {
    Handshake,
    Request,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind")]
pub enum DiagnosticEvent {
    #[serde(rename = "tray_update_failed")]
    UpdateFailed { operation: TrayOperation },
    #[serde(rename = "tray_ipc_timeout")]
    IpcTimeout {
        operation: TrayIpcOperation,
        duration_ms: u64,
    },
    #[serde(rename = "tray_ipc_send_failed")]
    IpcSendFailed { operation: TrayIpcOperation },
    #[serde(rename = "tray_renderer_session_changed")]
    RendererSessionChanged,
}

pub fn is_approved_log_target(target: &str) -> bool {
    target.starts_with("barklarm.")
}

fn diagnostic_record(event: &DiagnosticEvent) -> (&'static str, String) {
    match event {
        DiagnosticEvent::UpdateFailed { operation } => {
            let operation = match operation {
                TrayOperation::Create => "create",
                TrayOperation::Icon => "icon",
                TrayOperation::Menu => "menu",
                TrayOperation::Tooltip => "tooltip",
            };
            ("tray_update_failed", format!("operation={operation}"))
        }
        DiagnosticEvent::IpcTimeout {
            operation,
            duration_ms,
        } => {
            let operation = ipc_operation(operation);
            (
                "tray_ipc_timeout",
                format!("operation={operation} duration_ms={duration_ms}"),
            )
        }
        DiagnosticEvent::IpcSendFailed { operation } => (
            "tray_ipc_send_failed",
            format!("operation={}", ipc_operation(operation)),
        ),
        DiagnosticEvent::RendererSessionChanged => ("tray_renderer_session_changed", String::new()),
    }
}

fn ipc_operation(operation: &TrayIpcOperation) -> &'static str {
    match operation {
        TrayIpcOperation::Handshake => "handshake",
        TrayIpcOperation::Request => "request",
    }
}

#[tauri::command]
pub fn log_diagnostic(event: DiagnosticEvent) {
    let (kind, fields) = diagnostic_record(&event);
    if fields.is_empty() {
        log::info!(target: "barklarm.diagnostics", "{kind}");
    } else {
        log::info!(target: "barklarm.diagnostics", "{kind} {fields}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_barklarm_targets_can_reach_the_log_file() {
        assert!(is_approved_log_target("barklarm.diagnostics"));
        assert!(!is_approved_log_target("tauri_plugin_http"));
        assert!(!is_approved_log_target("reqwest"));
    }

    #[test]
    fn protocol_event_names_deserialize_to_the_approved_types() {
        let event: DiagnosticEvent = serde_json::from_value(serde_json::json!({
            "kind": "tray_ipc_send_failed",
            "operation": "request"
        }))
        .unwrap();
        assert!(matches!(
            event,
            DiagnosticEvent::IpcSendFailed {
                operation: TrayIpcOperation::Request
            }
        ));
    }

    #[test]
    fn diagnostic_records_contain_only_approved_fields() {
        let (kind, fields) = diagnostic_record(&DiagnosticEvent::UpdateFailed {
            operation: TrayOperation::Tooltip,
        });
        assert_eq!(kind, "tray_update_failed");
        assert_eq!(fields, "operation=tooltip");

        let (kind, fields) = diagnostic_record(&DiagnosticEvent::IpcTimeout {
            operation: TrayIpcOperation::Request,
            duration_ms: 10_000,
        });
        assert_eq!(kind, "tray_ipc_timeout");
        assert_eq!(fields, "operation=request duration_ms=10000");

        let (kind, fields) = diagnostic_record(&DiagnosticEvent::RendererSessionChanged);
        assert_eq!(kind, "tray_renderer_session_changed");
        assert!(fields.is_empty());
    }
}
