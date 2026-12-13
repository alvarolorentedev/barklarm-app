/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { HashRouter, MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { client } from '../../rpc-client';
import { APP_VERSION } from '../../app-version';
import { TrayShell } from './index';

vi.mock('../../rpc-client', () => ({
  client: {
    setTrayPanelHeight: vi.fn(),
    openMainWindow: vi.fn(),
    hideWindow: vi.fn(),
    quit: vi.fn(),
  },
}));

const mockClient = client as any;

describe('TrayShell', () => {
  const originalScrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollHeight');

  beforeEach(() => {
    vi.clearAllMocks();
    mockClient.setTrayPanelHeight.mockResolvedValue(undefined);
    mockClient.openMainWindow.mockResolvedValue(undefined);
    mockClient.hideWindow.mockResolvedValue(undefined);
    mockClient.quit.mockResolvedValue(true);
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        return this.classList?.contains('tray-content') ? 300 : 0;
      },
    });
  });

  afterEach(() => {
    if (originalScrollHeight) Object.defineProperty(HTMLElement.prototype, 'scrollHeight', originalScrollHeight);
  });

  it('reports the measured content height to the native window', async () => {
    render(
      <MemoryRouter initialEntries={['/tray']}>
        <TrayShell>
          <div className="tray-page">
            <div className="tray-content" />
          </div>
        </TrayShell>
      </MemoryRouter>
    );

    await waitFor(() => expect(mockClient.setTrayPanelHeight).toHaveBeenCalledWith(386));
    expect(screen.getByText(`v${APP_VERSION}`)).toBeInTheDocument();
  });

  it('hides the overlay on Escape and the close button', async () => {
    render(
      <MemoryRouter initialEntries={['/tray']}>
        <TrayShell>
          <div className="tray-page">
            <div className="tray-content" />
          </div>
        </TrayShell>
      </MemoryRouter>
    );

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(mockClient.hideWindow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(mockClient.hideWindow).toHaveBeenCalledTimes(2);
  });

  it('does not restore the main window on a StrictMode remount', async () => {
    window.location.hash = '#/tray';
    render(
      <React.StrictMode>
        <HashRouter>
          <TrayShell>
            <div className="tray-page">
              <div className="tray-content" />
            </div>
          </TrayShell>
        </HashRouter>
      </React.StrictMode>
    );

    await waitFor(() => expect(mockClient.setTrayPanelHeight).toHaveBeenCalled());
    expect(mockClient.openMainWindow).not.toHaveBeenCalled();
    window.history.replaceState(null, '', window.location.pathname);
  });
});
