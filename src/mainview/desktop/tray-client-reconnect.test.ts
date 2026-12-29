/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTrayClient } from './tray-client';
import { TRAY_HELLO, TRAY_READY, TRAY_RPC_REQUEST, TRAY_RPC_RESPONSE } from './tray-ipc';

const { listen, emitTo, invoke } = vi.hoisted(() => ({
  listen: vi.fn(),
  emitTo: vi.fn(),
  invoke: vi.fn(),
}));

vi.mock('@tauri-apps/api/event', () => ({ listen, emitTo }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));

const handlers = new Map<string, (event: { payload: unknown }) => void>();

function emitReady(session: string): void {
  handlers.get(TRAY_READY)?.({ payload: { session } });
}

function rpcCalls(): Array<Record<string, unknown>> {
  return emitTo.mock.calls
    .filter((call) => call[1] === TRAY_RPC_REQUEST)
    .map((call) => call[2] as Record<string, unknown>);
}

function helloCount(): number {
  return emitTo.mock.calls.filter((call) => call[1] === TRAY_HELLO).length;
}

function diagnosticsCalls(): Array<Record<string, unknown>> {
  return invoke.mock.calls.filter((call) => call[0] === 'log_diagnostic').map((call) => call[1].event);
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('tray client reconnection', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    handlers.clear();
    listen.mockImplementation((event: string, handler: (event: { payload: unknown }) => void) => {
      handlers.set(event, handler);
      return Promise.resolve(vi.fn());
    });
    emitTo.mockResolvedValue(undefined);
    invoke.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops HELLO after the readiness timeout and reconnects on a later request', async () => {
    const client = await createTrayClient();
    const first = client.getObserverStates().catch((error: Error) => error);
    expect(helloCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(helloCount()).toBe(2);
    await vi.advanceTimersByTimeAsync(4000);
    expect(((await first) as Error).message).toContain('not responding');

    const afterTimeout = helloCount();
    await vi.advanceTimersByTimeAsync(5000);
    expect(helloCount()).toBe(afterTimeout);
    expect(rpcCalls()).toHaveLength(0);
    expect(diagnosticsCalls()).toContainEqual({
      kind: 'tray_ipc_timeout',
      operation: 'handshake',
      duration_ms: 5000,
    });

    const second = client.getObserverStates();
    expect(helloCount()).toBe(afterTimeout + 1);
    emitReady('s1');
    await flush();
    expect(rpcCalls()[0]).toMatchObject({ id: 1, session: 's1', method: 'getObserverStates' });
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 1, session: 's1', ok: true, result: [] } });
    await expect(second).resolves.toEqual([]);
  });

  it('requires a fresh handshake after an RPC timeout without replaying the request', async () => {
    const client = await createTrayClient();
    emitReady('s1');
    const first = client.setStore('browser', 'firefox').catch((error: Error) => error);
    await flush();
    expect(rpcCalls()).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(((await first) as Error).message).toContain('timed out');
    const afterTimeout = helloCount();
    await vi.advanceTimersByTimeAsync(5000);
    expect(helloCount()).toBe(afterTimeout);
    expect(diagnosticsCalls()).toContainEqual({
      kind: 'tray_ipc_timeout',
      operation: 'request',
      duration_ms: 10_000,
    });

    const second = client.getObserverStates();
    expect(helloCount()).toBe(afterTimeout + 1);
    emitReady('s1');
    await flush();
    expect(rpcCalls()).toHaveLength(2);
    expect(rpcCalls()[0]).toMatchObject({ method: 'setStore', args: ['browser', 'firefox'] });
    expect(rpcCalls()[1]).toMatchObject({ id: 2, method: 'getObserverStates' });
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 2, session: 's1', ok: true, result: [] } });
    await expect(second).resolves.toEqual([]);
  });

  it('rehandshakes after a send failure and does not replay the failed mutation', async () => {
    const client = await createTrayClient();
    emitReady('s1');
    emitTo.mockRejectedValueOnce(new Error('private URL in transport error'));
    const first = client.setStore('browser', 'firefox').catch((error: Error) => error);
    expect(((await first) as Error).message).toBe('private URL in transport error');
    expect(diagnosticsCalls()).toContainEqual({ kind: 'tray_ipc_send_failed', operation: 'request' });

    const beforeReconnect = helloCount();
    const second = client.getObserverStates();
    expect(helloCount()).toBe(beforeReconnect + 1);
    emitReady('s1');
    await flush();
    expect(rpcCalls().filter((call) => call.method === 'setStore')).toHaveLength(1);
    expect(rpcCalls()[1]).toMatchObject({ id: 2, method: 'getObserverStates' });
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 2, session: 's1', ok: true, result: [] } });
    await expect(second).resolves.toEqual([]);
  });

  it('invalidates an obsolete session on a protocol session-mismatch response', async () => {
    const client = await createTrayClient();
    emitReady('s1');
    const first = client.getObserverStates().catch((error: Error) => error);
    await flush();

    handlers.get(TRAY_RPC_RESPONSE)?.({
      payload: {
        id: 1,
        session: 's2',
        ok: false,
        code: 'session_mismatch',
        error: 'raw error must not be logged',
      },
    });
    expect(((await first) as Error).message).toBe('Barklarm main window restarted');
    expect(diagnosticsCalls()).not.toContainEqual(expect.objectContaining({ error: expect.anything() }));

    const beforeReconnect = helloCount();
    const second = client.getObserverStates();
    expect(helloCount()).toBe(beforeReconnect + 1);
    emitReady('s2');
    await flush();
    expect(rpcCalls()[1]).toMatchObject({ id: 2, session: 's2', method: 'getObserverStates' });
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 2, session: 's2', ok: true, result: 'fresh' } });
    await expect(second).resolves.toBe('fresh');
  });

  it('ignores responses and send failures from an obsolete session', async () => {
    let rejectOldSend: ((error: Error) => void) | undefined;
    const client = await createTrayClient();
    emitReady('s1');
    emitTo.mockImplementationOnce(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectOldSend = reject;
        })
    );
    const old = client.getObserverStates().catch((error: Error) => error);
    await flush();
    emitReady('s2');
    expect(((await old) as Error).message).toBe('Barklarm main window restarted');

    const current = client.getObserverStates();
    await flush();
    expect(rpcCalls()[1]).toMatchObject({ id: 2, session: 's2' });

    rejectOldSend?.(new Error('old transport failed'));
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 1, session: 's2', ok: false, code: 'session_mismatch' } });
    await flush();
    expect(diagnosticsCalls().filter((event) => event.kind === 'tray_ipc_send_failed')).toHaveLength(0);

    const followUp = client.getObserverStates();
    await flush();
    expect(rpcCalls()[2]).toMatchObject({ id: 3, session: 's2' });
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 2, session: 's2', ok: true, result: 'current' } });
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 3, session: 's2', ok: true, result: 'follow-up' } });
    await expect(current).resolves.toBe('current');
    await expect(followUp).resolves.toBe('follow-up');
  });

  it('shares one HELLO handshake across concurrent requests and stops it after success', async () => {
    const client = await createTrayClient();
    const first = client.getObserverStates();
    const second = client.getObserverStates();
    expect(helloCount()).toBe(1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(helloCount()).toBe(2);
    emitReady('s1');
    await flush();
    expect(rpcCalls().map((call) => call.id)).toEqual([1, 2]);

    const hellos = helloCount();
    await vi.advanceTimersByTimeAsync(5000);
    expect(helloCount()).toBe(hellos);
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 1, session: 's1', ok: true, result: 'one' } });
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 2, session: 's1', ok: true, result: 'two' } });
    await expect(first).resolves.toBe('one');
    await expect(second).resolves.toBe('two');
  });

  it('keeps the HELLO timer alive when a staggered older request times out during a new handshake', async () => {
    const client = await createTrayClient();
    emitReady('s1');
    const first = client.getObserverStates().catch((error: Error) => error);
    await flush();
    await vi.advanceTimersByTimeAsync(500);
    const second = client.setStore('browser', 'firefox').catch((error: Error) => error);
    await flush();

    await vi.advanceTimersByTimeAsync(9500);
    expect(((await first) as Error).message).toContain('timed out');
    const third = client.getObserverStates();
    const hellosBeforeSecondTimeout = helloCount();
    expect(hellosBeforeSecondTimeout).toBeGreaterThan(0);

    await vi.advanceTimersByTimeAsync(500);
    expect(((await second) as Error).message).toContain('timed out');
    expect(helloCount()).toBe(hellosBeforeSecondTimeout);

    await vi.advanceTimersByTimeAsync(1000);
    expect(helloCount()).toBe(hellosBeforeSecondTimeout + 1);
    emitReady('s1');
    await flush();
    expect(rpcCalls().map((call) => call.id)).toEqual([1, 2, 3]);
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 3, session: 's1', ok: true, result: 'recovered' } });
    await expect(third).resolves.toBe('recovered');
  });

  it('keeps the HELLO timer alive when staggered send failures overlap a new handshake', async () => {
    let rejectFirst: ((error: Error) => void) | undefined;
    let rejectSecond: ((error: Error) => void) | undefined;
    const client = await createTrayClient();
    emitReady('s1');
    emitTo
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectFirst = reject;
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectSecond = reject;
          })
      );
    const first = client.setStore('browser', 'chrome').catch((error: Error) => error);
    const second = client.setObserverMuted('o1', true).catch((error: Error) => error);
    await flush();

    rejectFirst?.(new Error('first send failed'));
    expect(((await first) as Error).message).toBe('first send failed');
    const third = client.getObserverStates();
    const hellosBeforeSecondFailure = helloCount();

    rejectSecond?.(new Error('second send failed'));
    expect(((await second) as Error).message).toBe('second send failed');
    expect(helloCount()).toBe(hellosBeforeSecondFailure);
    await vi.advanceTimersByTimeAsync(1000);
    expect(helloCount()).toBe(hellosBeforeSecondFailure + 1);

    emitReady('s1');
    await flush();
    expect(rpcCalls().map((call) => call.id)).toEqual([1, 2, 3]);
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 3, session: 's1', ok: true, result: [] } });
    await expect(third).resolves.toEqual([]);
  });

  it('keeps the HELLO timer alive when session invalidation overlaps a new handshake', async () => {
    const client = await createTrayClient();
    emitReady('s1');
    const timedOut = client.getObserverStates().catch((error: Error) => error);
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    const mismatched = client.getStore('observables').catch((error: Error) => error);
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    const other = client.setObserverMuted('o1', true).catch((error: Error) => error);
    await flush();

    await vi.advanceTimersByTimeAsync(9800);
    expect(((await timedOut) as Error).message).toContain('timed out');
    const replacement = client.getObserverStates();
    const hellosBeforeInvalidation = helloCount();

    handlers.get(TRAY_RPC_RESPONSE)?.({
      payload: { id: 2, session: 's2', ok: false, code: 'session_mismatch' },
    });
    expect(((await mismatched) as Error).message).toBe('Barklarm main window restarted');
    expect(((await other) as Error).message).toBe('Barklarm main window restarted');
    expect(helloCount()).toBe(hellosBeforeInvalidation);

    await vi.advanceTimersByTimeAsync(1000);
    expect(helloCount()).toBe(hellosBeforeInvalidation + 1);
    emitReady('s2');
    await flush();
    expect(rpcCalls().at(-1)).toMatchObject({ id: 4, session: 's2', method: 'getObserverStates' });
    handlers.get(TRAY_RPC_RESPONSE)?.({ payload: { id: 4, session: 's2', ok: true, result: 'new renderer' } });
    await expect(replacement).resolves.toBe('new renderer');
  });

  it('never logs raw response errors or mutation arguments', async () => {
    const client = await createTrayClient();
    emitReady('s1');
    const pending = client.setProviderKey('secret-key', 'private-fingerprint').catch((error: Error) => error);
    await flush();
    handlers.get(TRAY_RPC_RESPONSE)?.({
      payload: { id: 1, session: 's1', ok: false, error: 'https://user:token@example.test/provider' },
    });
    await expect(pending).resolves.toMatchObject({ message: 'https://user:token@example.test/provider' });
    expect(diagnosticsCalls()).toEqual([]);
  });
});
