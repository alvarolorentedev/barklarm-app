import { invoke } from '@tauri-apps/api/core';

export type TrayOperation = 'create' | 'icon' | 'menu' | 'tooltip';
export type TrayIpcOperation = 'handshake' | 'request';

export type DiagnosticEvent =
  | { kind: 'tray_update_failed'; operation: TrayOperation }
  | { kind: 'tray_ipc_timeout'; operation: TrayIpcOperation; duration_ms: number }
  | { kind: 'tray_ipc_send_failed'; operation: TrayIpcOperation }
  | { kind: 'tray_renderer_session_changed' };

/** Only fixed fields cross this boundary; callers never pass exception text. */
export function logDiagnostic(event: DiagnosticEvent): void {
  void invoke('log_diagnostic', { event }).catch(() => undefined);
}
