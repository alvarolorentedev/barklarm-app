/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRPCClient } from '../runtime/types';
import { setupTrayBridge } from './tray-bridge';
import { TRAY_HELLO, TRAY_READY, TRAY_RPC_REQUEST, TRAY_RPC_RESPONSE, TRAY_WINDOW } from './tray-ipc';

const { listen, emitTo, logDiagnostic } = vi.hoisted(() => ({
  listen: vi.fn(),
  emitTo: vi.fn(),
  logDiagnostic: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({ listen, emitTo }));
vi.mock('./diagnostics', () => ({ logDiagnostic }));

const handlers = new Map<string, (event: { payload: unknown }) => Promise<void> | void>();

function readySession(): string {
  const ready = emitTo.mock.calls.find((call) => call[1] === TRAY_READY);
  return (ready?.[2] as { session: string }).session;
}

describe('tray bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    handlers.clear();
    listen.mockImplementation((event: string, handler: (event: { payload: unknown }) => Promise<void> | void) => {
      handlers.set(event, handler);
      return Promise.resolve(vi.fn());
    });
    emitTo.mockResolvedValue(undefined);
  });

  it('forwards tray requests to the main client, including browser-aware external links', async () => {
    const api = {
      openExternal: vi.fn().mockResolvedValue(true),
      setObserverMuted: vi.fn().mockResolvedValue({ status: 'updated', muted: true, synchronized: true }),
      hideWindow: vi.fn(),
    } as unknown as AppRPCClient;
    const cleanup = await setupTrayBridge(api);
    const session = readySession();

    await handlers.get(TRAY_RPC_REQUEST)?.({
      payload: { id: 7, session, method: 'openExternal', args: ['https://example.test/run/1'] },
    });

    expect(api.openExternal).toHaveBeenCalledWith('https://example.test/run/1');
    expect(emitTo).toHaveBeenCalledWith(TRAY_WINDOW, TRAY_RPC_RESPONSE, { id: 7, session, ok: true, result: true });

    await handlers.get(TRAY_RPC_REQUEST)?.({
      payload: { id: 9, session, method: 'setObserverMuted', args: ['o1', true] },
    });

    expect(api.setObserverMuted).toHaveBeenCalledWith('o1', true);
    expect(emitTo).toHaveBeenCalledWith(TRAY_WINDOW, TRAY_RPC_RESPONSE, {
      id: 9,
      session,
      ok: true,
      result: { status: 'updated', muted: true, synchronized: true },
    });
    cleanup();
  });

  it('rejects window-local methods instead of forwarding them to the main window', async () => {
    const api = { hideWindow: vi.fn() } as unknown as AppRPCClient;
    await setupTrayBridge(api);
    const session = readySession();

    await handlers.get(TRAY_RPC_REQUEST)?.({ payload: { id: 8, session, method: 'hideWindow', args: [] } });

    expect(api.hideWindow).not.toHaveBeenCalled();
    expect(emitTo).toHaveBeenCalledWith(TRAY_WINDOW, TRAY_RPC_RESPONSE, {
      id: 8,
      session,
      ok: false,
      error: 'Unsupported tray RPC method: hideWindow',
    });
  });

  it('rejects obsolete sessions with the current session and a protocol code', async () => {
    const api = { setStore: vi.fn() } as unknown as AppRPCClient;
    await setupTrayBridge(api);
    const session = readySession();

    await handlers.get(TRAY_RPC_REQUEST)?.({
      payload: { id: 4, session: 'old-session', method: 'setStore', args: ['browser', 'firefox'] },
    });

    expect(api.setStore).not.toHaveBeenCalled();
    expect(logDiagnostic).toHaveBeenCalledWith({ kind: 'tray_renderer_session_changed' });
    expect(emitTo.mock.calls.at(-1)?.[2]).toMatchObject({
      id: 4,
      session,
      ok: false,
      code: 'session_mismatch',
    });
  });

  it('answers tray hello messages so a reloaded tray can reconnect', async () => {
    await setupTrayBridge({} as AppRPCClient);
    const session = readySession();
    emitTo.mockClear();

    await handlers.get(TRAY_HELLO)?.({ payload: {} });

    expect(emitTo).toHaveBeenCalledWith(TRAY_WINDOW, TRAY_READY, { session });
  });
});
