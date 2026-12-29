import { emitTo, listen } from '@tauri-apps/api/event';
import type { AppRPCClient } from '../runtime/types';
import { logDiagnostic } from './diagnostics';
import {
  TRAY_HELLO,
  TRAY_READY,
  TRAY_RPC_REQUEST,
  TRAY_RPC_RESPONSE,
  TRAY_WINDOW,
  type TrayReady,
  type TrayRpcRequest,
  type TrayRpcResponse,
} from './tray-ipc';

function createSession(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

const PROXIED_METHODS = new Set<keyof AppRPCClient>([
  'getStore',
  'setStore',
  'setObserverMuted',
  'refreshObservers',
  'getObserverStates',
  'getDiagnosticEvidence',
  'recollectDiagnosticEvidence',
  'getAnalysis',
  'reanalyze',
  'getIntelligenceStatus',
  'startModelDownload',
  'cancelModelDownload',
  'removeModel',
  'ensureManagedRuntime',
  'stopManagedRuntime',
  'getProviderKey',
  'setProviderKey',
  'deleteProviderKey',
  'isDestinationApproved',
  'approveDestination',
  'revokeDestination',
  'testInferenceProvider',
  'writeClipboard',
  'openIssue',
  'openMainWindow',
  'listBrowsers',
  'openExternal',
  'importConfig',
  'exportConfig',
  'quit',
]);

async function respond(response: TrayRpcResponse): Promise<void> {
  await emitTo(TRAY_WINDOW, TRAY_RPC_RESPONSE, response).catch(() => undefined);
}

export async function setupTrayBridge(api: AppRPCClient): Promise<() => void> {
  const session = createSession();
  const ready: TrayReady = { session };
  const unlistenRequests = await listen<TrayRpcRequest>(TRAY_RPC_REQUEST, async (event) => {
    const { id, session: requestSession, method, args } = event.payload;
    if (requestSession !== session) {
      // This document is no longer the renderer the tray addressed.
      logDiagnostic({ kind: 'tray_renderer_session_changed' });
      await respond({
        id,
        session,
        ok: false,
        code: 'session_mismatch',
        error: 'Barklarm main window session changed',
      });
      return;
    }
    if (!PROXIED_METHODS.has(method)) {
      await respond({ id, session, ok: false, error: `Unsupported tray RPC method: ${String(method)}` });
      return;
    }

    try {
      const methodValue = api[method];
      const result = await Reflect.apply(methodValue, api, args);
      await respond({ id, session, ok: true, result });
    } catch (error) {
      await respond({ id, session, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
  });

  const unlistenHello = await listen(TRAY_HELLO, () => {
    void emitTo(TRAY_WINDOW, TRAY_READY, ready).catch(() => undefined);
  });
  void emitTo(TRAY_WINDOW, TRAY_READY, ready).catch(() => undefined);

  return () => {
    unlistenRequests();
    unlistenHello();
  };
}
