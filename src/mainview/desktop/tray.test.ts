/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Status } from '../../types/Status';
import type { State } from '../../types/State';
import { TrayPresenter } from './tray';

const { logDiagnostic } = vi.hoisted(() => ({ logDiagnostic: vi.fn() }));
vi.mock('./diagnostics', () => ({ logDiagnostic }));

type PresenterInternals = {
  tray: {
    setTooltip: (tooltip: string) => Promise<void>;
    setIconWithAsTemplate: (image: unknown, isTemplate: boolean) => Promise<void>;
  };
  tooltip: string;
  queue: Promise<void>;
};

function presenterWith(tray: PresenterInternals['tray']): TrayPresenter {
  const presenter = Object.create(TrayPresenter.prototype) as TrayPresenter;
  const internals = presenter as unknown as PresenterInternals;
  internals.tray = tray;
  internals.tooltip = 'previous';
  internals.queue = Promise.resolve();
  return presenter;
}

async function settle(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

const failed: State = { id: 'build', name: 'Build', status: Status.FAILURE, link: 'https://example.test/build' };

describe('TrayPresenter', () => {
  beforeEach(() => {
    logDiagnostic.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('retries a failed tooltip update when the desired tooltip is unchanged', async () => {
    let rejectFirst: ((error: Error) => void) | undefined;
    const setTooltip = vi
      .fn<(tooltip: string) => Promise<void>>()
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectFirst = reject;
          })
      )
      .mockResolvedValue(undefined);
    const presenter = presenterWith({ setTooltip, setIconWithAsTemplate: vi.fn().mockResolvedValue(undefined) });

    presenter.updateMenu([failed]);
    await settle();
    expect(setTooltip).toHaveBeenCalledTimes(1);

    rejectFirst?.(new Error('native tray unavailable'));
    await settle();
    presenter.updateMenu([failed]);
    await settle();

    expect(setTooltip).toHaveBeenCalledTimes(2);
    expect(logDiagnostic).toHaveBeenCalledWith({ kind: 'tray_update_failed', operation: 'tooltip' });
    expect(logDiagnostic).not.toHaveBeenCalledWith(expect.objectContaining({ error: expect.anything() }));
  });

  it('does not repeat a tooltip that was applied successfully', async () => {
    const setTooltip = vi.fn<(tooltip: string) => Promise<void>>().mockResolvedValue(undefined);
    const presenter = presenterWith({ setTooltip, setIconWithAsTemplate: vi.fn().mockResolvedValue(undefined) });

    presenter.updateMenu([failed]);
    await settle();
    presenter.updateMenu([failed]);
    await settle();

    expect(setTooltip).toHaveBeenCalledTimes(1);
  });
});
