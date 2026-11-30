/**
 * @vitest-environment jsdom
 */
import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { Observers } from './index';
import { mutations } from '../../pages/Observers/helpers/mutations';
import { observersTitleBuilderMap } from '../../../extensions/observersTitleBuilderMap';
import { Status } from '../../../types/Status';
import { expect, describe, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../extensions/observersComponentBuilderMap', () => ({
  __esModule: true,
  observersComponentBuilderMap: {
    githubAction: vi.fn(() => <div data-testid="extension-form" />),
  },
}));

vi.mock('../../rpc-client', () => ({
  client: {
    getDiagnosticEvidence: vi.fn().mockResolvedValue({ status: 'disabled' }),
    recollectDiagnosticEvidence: vi.fn(),
    openExternal: vi.fn(),
  },
}));

vi.mock('../../../extensions/observersTitleBuilderMap', () => ({
  __esModule: true,
  observersTitleBuilderMap: {
    githubAction: vi.fn((observable: any) => `GitHub: ${observable.alias}`),
  },
}));

const translate = (value: string) => value;

describe('Observers', () => {
  const add = vi.fn();
  const remove = vi.fn();
  const update = vi.fn();
  const duplicate = vi.fn();
  const save = vi.fn();

  const renderObservers = (observables: any[], states: any[] = [], search = '') =>
    render(
      <Observers
        observables={observables}
        add={add}
        remove={remove}
        update={update}
        duplicate={duplicate}
        save={save}
        translate={translate}
        states={states}
        search={search}
      />
    );

  beforeEach(() => {
    vi.clearAllMocks();
    (observersTitleBuilderMap as any).githubAction.mockImplementation(
      (observable: any) => `GitHub: ${observable.alias}`
    );
  });

  afterEach(() => {
    delete (HTMLElement.prototype as any).scrollIntoView;
  });

  it('renders rows with type and live status', () => {
    renderObservers([{ type: 'githubAction', alias: 'build' }], [{ name: 'build', status: Status.SUCCESS, link: '' }]);

    expect(screen.getByText('GitHub: build')).toBeInTheDocument();
    expect(screen.getByText('GitHub Actions')).toBeInTheDocument();
    expect(screen.getByText('Healthy')).toBeInTheDocument();
    expect(document.querySelector('.observer-table-header')).toBeInTheDocument();
  });

  it('renders the empty state without the table header and adds a new observer', () => {
    renderObservers([]);

    expect(screen.getByText('No observers yet')).toBeInTheDocument();
    expect(document.querySelector('.observer-table-header')).not.toBeInTheDocument();
    expect(document.querySelector('.observer-table')).toHaveClass('is-empty');
    fireEvent.click(screen.getByRole('button', { name: /New observer/i }));

    expect(add).toHaveBeenCalledWith({ type: '' });
  });

  it('expands a row and renders its editor', () => {
    renderObservers([{ type: 'githubAction', alias: 'build', issueEndpoint: 'https://example.com' }]);

    fireEvent.click(screen.getByRole('button', { expanded: false }));

    expect(screen.getByLabelText('Type')).toHaveValue('githubAction');
    expect(screen.getByLabelText('Alias')).toHaveValue('build');
    expect(screen.getByLabelText('Issue Creation Endpoint')).toHaveValue('https://example.com');
    expect(screen.getByTestId('extension-form')).toBeInTheDocument();
    expect(screen.getByRole('switch')).toBeInTheDocument();
  });

  it('duplicates an observer, expands and scrolls to the copy, and edits it independently', () => {
    const scrollIntoView = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    const original = { id: 'observer-1', type: 'githubAction', alias: 'build' };

    const Harness = () => {
      const [observables, setObservables] = useState([original]);
      const { addObserver, removeObserver, updateObserver, duplicateObserver } = mutations(observables, setObservables);

      return (
        <Observers
          observables={observables}
          add={addObserver}
          remove={removeObserver}
          update={updateObserver}
          duplicate={duplicateObserver}
          save={save}
          translate={translate}
          states={[]}
          search=""
        />
      );
    };

    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate' }));

    expect(screen.getByText('GitHub: build')).toBeInTheDocument();
    expect(screen.getByRole('button', { expanded: true })).toHaveTextContent('GitHub: build (copy)');
    expect(screen.getByLabelText('Alias')).toHaveValue('build (copy)');
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });

    fireEvent.change(screen.getByLabelText('Alias'), { target: { value: 'build edited' } });

    expect(screen.getByText('GitHub: build edited')).toBeInTheDocument();
    expect(screen.getByText('GitHub: build')).toBeInTheDocument();
  });

  it('reflects authoritative mute changes while the editor keeps unrelated edits', () => {
    const observables = [{ id: 'observer-1', type: 'githubAction', alias: 'build edited', muted: false }];
    const renderWithState = (muted: boolean) => (
      <Observers
        observables={observables}
        add={add}
        remove={remove}
        update={update}
        duplicate={duplicate}
        save={save}
        translate={translate}
        states={[{ id: 'observer-1', name: 'build edited', status: Status.SUCCESS, link: '', muted }]}
        search=""
      />
    );
    const { rerender } = render(renderWithState(false));

    fireEvent.click(screen.getByRole('button', { expanded: false }));
    const mutedSwitch = screen.getByRole('switch', { name: 'Muted' });
    expect(mutedSwitch).not.toBeChecked();
    expect(screen.getByLabelText('Alias')).toHaveValue('build edited');

    rerender(renderWithState(true));

    expect(screen.getByRole('switch', { name: 'Muted' })).toBeChecked();
    expect(screen.getByLabelText('Alias')).toHaveValue('build edited');

    rerender(renderWithState(false));

    expect(screen.getByRole('switch', { name: 'Muted' })).not.toBeChecked();
    expect(screen.getByLabelText('Alias')).toHaveValue('build edited');
    expect(update).not.toHaveBeenCalled();
  });

  it('reflects an authoritative unmute when the local snapshot is still muted', () => {
    renderObservers(
      [{ id: 'observer-1', type: 'githubAction', alias: 'build edited', muted: true }],
      [{ id: 'observer-1', name: 'build edited', status: Status.SUCCESS, link: '', muted: false }]
    );

    fireEvent.click(screen.getByRole('button', { expanded: false }));

    expect(screen.getByRole('switch', { name: 'Muted' })).not.toBeChecked();
    expect(screen.getByLabelText('Alias')).toHaveValue('build edited');
  });

  it('does not attach the original failure diagnostics to the copy', () => {
    renderObservers(
      [
        { id: 'observer-1', type: 'githubAction', alias: 'build' },
        { id: 'observer-2', type: 'githubAction', alias: 'build (copy)' },
      ],
      [
        {
          id: 'observer-1',
          name: 'build',
          status: Status.FAILURE,
          link: '',
          error: { id: '1:1', description: 'failed' },
        },
      ]
    );

    fireEvent.click(screen.getAllByRole('button', { expanded: false })[1]);

    expect(screen.queryByText('Diagnostic evidence')).not.toBeInTheDocument();
  });

  it('removes an observer from its row', () => {
    renderObservers([{ type: 'githubAction', alias: 'build' }]);

    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    expect(remove).toHaveBeenCalledWith(0);
  });

  it('filters rows by search', () => {
    renderObservers(
      [
        { type: 'githubAction', alias: 'alpha' },
        { type: 'githubAction', alias: 'beta' },
      ],
      [],
      'alpha'
    );

    expect(screen.getByText('GitHub: alpha')).toBeInTheDocument();
    expect(screen.queryByText('GitHub: beta')).not.toBeInTheDocument();
    expect(document.querySelector('.observer-table-header')).toBeInTheDocument();
  });

  it('shows the diagnostic panel for an expanded failed observer', async () => {
    renderObservers(
      [{ id: 'observer-1', type: 'githubAction', alias: 'build' }],
      [
        {
          id: 'observer-1',
          name: 'build',
          status: Status.FAILURE,
          link: '',
          error: { id: '1:1', description: 'failed' },
        },
      ]
    );

    fireEvent.click(screen.getByRole('button', { expanded: false }));

    expect(screen.getByText('Diagnostic evidence')).toBeInTheDocument();
    expect(await screen.findByText('Disabled')).toBeInTheDocument();
  });
});
