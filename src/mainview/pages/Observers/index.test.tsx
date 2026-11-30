/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Observers } from './';
import { faker } from '@faker-js/faker';
import { expect, describe, it, vi, beforeEach } from 'vitest';
import { Status } from '../../../types/Status';

const status = vi.hoisted(() => ({ states: [] as any[], refresh: vi.fn() }));

vi.mock('../../status-context', () => ({
  __esModule: true,
  useStatus: () => status,
}));

const mutationsMock = {
  addObserver: vi.fn(),
  removeObserver: vi.fn(),
  updateObserver: vi.fn(),
  duplicateObserver: vi.fn(),
  parseDataransfer: vi.fn(),
};

vi.mock('./helpers/mutations', () => ({
  __esModule: true,
  mutations: vi.fn().mockImplementation(() => mutationsMock),
}));
vi.mock('../../components/Observers', () => ({
  __esModule: true,
  Observers: ({ update, pendingMuteIds }: any) => (
    <div data-testid="observers">
      <button type="button" onClick={() => update('muted', 0, true)}>
        toggle mute
      </button>
      <span data-testid="pending">{pendingMuteIds.join(',')}</span>
    </div>
  ),
}));
vi.mock('../../components/Dropzone', () => ({
  __esModule: true,
  DropZone: ({ open, children }: any) => (
    <div data-testid="dropzone" data-open={open}>
      {children}
    </div>
  ),
}));
vi.mock('../../rpc-client', () => ({
  client: {
    getStore: vi.fn().mockResolvedValue([]),
    setStore: vi.fn().mockResolvedValue(undefined),
    setObserverMuted: vi.fn().mockResolvedValue({ status: 'updated', muted: true, synchronized: true }),
    refreshObservers: vi.fn().mockResolvedValue(undefined),
    getObserverStates: vi.fn().mockResolvedValue([]),
  },
}));

import { client } from '../../rpc-client';

describe('Observers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    status.states = [];
    status.refresh.mockResolvedValue(true);
    vi.mocked(client.getStore).mockResolvedValue([]);
    vi.mocked(client.setObserverMuted).mockResolvedValue({ status: 'updated', muted: true, synchronized: true });
    mutationsMock.addObserver.mockClear();
    mutationsMock.removeObserver.mockClear();
    mutationsMock.updateObserver.mockClear();
    mutationsMock.duplicateObserver.mockClear();
    mutationsMock.parseDataransfer.mockClear();
  });

  it('should have box with ObserverComponent', async () => {
    render(<Observers />);
    await waitFor(() => screen.getByTestId('box'));
    const box = screen.getByTestId('box');
    expect(within(box).getByTestId('observers')).toBeInTheDocument();
  });

  it('routes the mute switch through the runtime mutation', async () => {
    vi.mocked(client.getStore).mockResolvedValue([{ id: 'observer-a', type: 'githubAction', alias: 'Build' }]);

    render(<Observers />);
    await waitFor(() => expect(screen.getByTestId('observers')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'toggle mute' }));

    await waitFor(() => expect(client.setObserverMuted).toHaveBeenCalledWith('observer-a', true));
    expect(mutationsMock.updateObserver).not.toHaveBeenCalledWith('muted', 0, true);
  });

  it('does not persist observer configuration again when live status changes', async () => {
    vi.mocked(client.getStore).mockResolvedValue([{ id: 'observer-a', type: 'githubAction', alias: 'Build' }]);
    const { rerender } = render(<Observers />);
    await waitFor(() => expect(client.setStore).toHaveBeenCalledTimes(1));
    const saves = vi.mocked(client.setStore).mock.calls.length;

    status.states = [{ id: 'observer-a', name: 'Build', status: Status.SUCCESS, link: '', muted: true }];
    rerender(<Observers />);
    await waitFor(() => expect(screen.getByTestId('observers')).toBeInTheDocument());

    expect(client.setStore).toHaveBeenCalledTimes(saves);
  });

  it('should show drop zone on drag and hide it on leave', async () => {
    render(<Observers />);
    await waitFor(() => screen.getByTestId('box'));
    const box = screen.getByTestId('box');

    fireEvent.dragEnter(box, {});
    await waitFor(() => screen.getByTestId('dropzone'));
    expect(screen.getByTestId('dropzone')).toHaveAttribute('data-open', 'true');
    expect(screen.getByText('Drop Link Here')).toBeInTheDocument();

    fireEvent.dragLeave(screen.getByTestId('dropzone'));
    await waitFor(() => expect(screen.queryByTestId('dropzone')).not.toBeInTheDocument());
  });

  it('should hide DropZone on drop and parse the link', async () => {
    const expectedDataTransferText = faker.string.uuid();
    render(<Observers />);
    await waitFor(() => screen.getByTestId('box'));
    const box = screen.getByTestId('box');

    fireEvent.dragEnter(box);
    await waitFor(() => screen.getByTestId('dropzone'));
    fireEvent.drop(screen.getByTestId('dropzone'), {
      dataTransfer: {
        text: expectedDataTransferText,
      },
    });

    await waitFor(() => expect(screen.queryByTestId('dropzone')).not.toBeInTheDocument());
    expect(mutationsMock.parseDataransfer).toBeCalledWith({
      text: expectedDataTransferText,
    });
  });
});
