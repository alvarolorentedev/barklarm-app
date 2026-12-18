import React, { useEffect, useRef, useState } from 'react';
import { Info, LogOut } from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { SettingsGroup, SettingsRow } from '../../components/SettingsGroup';
import Switch from '../../components/fields/Switch';
import { translate } from '../../i18n';
import { APP_VERSION } from '../../app-version';
import { storage } from './helpers/storage';
import { browserDetail, browserLabels, hasDuplicateName } from './helpers/browser-options';
import { IntelligenceSettings } from './Intelligence';
import type { BrowserOption } from '../../../types/Browser';

export const Settings = () => {
  const [sslDisabled, setSslDisabled] = useState(false);
  const [refreshInterval, setRefreshInterval] = useState(60000);
  const [issueGlobalEndpoint, setIssueGlobalEndpoint] = useState('');
  const [browser, setBrowser] = useState('');
  const [browsers, setBrowsers] = useState<BrowserOption[]>([]);
  const [autostart, setAutostart] = useState(true);
  const [diagnosticsEnabled, setDiagnosticsEnabled] = useState(false);
  const [browserPathsOpen, setBrowserPathsOpen] = useState(false);
  const dirty = useRef(false);
  const {
    getSslDisabled,
    saveSslDisabled,
    getRefreshInterval,
    saveRefreshInterval,
    getissueGlobalEndpoint,
    saveissueGlobalEndpoint,
    getBrowser,
    saveBrowser,
    listBrowsers,
    getAutostart,
    saveAutostart,
    getDiagnosticsEnabled,
    saveDiagnosticsEnabled,
    importConfig,
    exportConfig,
    quit,
  } = storage();

  useEffect(() => {
    if (window.location.hash.includes('#intelligence')) {
      requestAnimationFrame(() => document.getElementById('intelligence')?.scrollIntoView({ block: 'start' }));
    }
  }, []);

  useEffect(() => {
    Promise.all([
      getSslDisabled(),
      getRefreshInterval(),
      getissueGlobalEndpoint(),
      getBrowser(),
      listBrowsers(),
      getAutostart(),
      getDiagnosticsEnabled(),
    ]).then(([ssl, interval, endpoint, selectedBrowser, availableBrowsers, startAtLogin, diagnostics]) => {
      if (dirty.current) return;
      setSslDisabled(ssl);
      setRefreshInterval(interval);
      setIssueGlobalEndpoint(endpoint);
      setBrowser(selectedBrowser);
      setBrowsers(availableBrowsers);
      setAutostart(startAtLogin);
      setDiagnosticsEnabled(diagnostics);
    });
  }, []);

  const updateRefreshInterval = (event: React.ChangeEvent<HTMLInputElement>) => {
    const targetInterval = Number(event.target.value) * 60000;
    if (!Number.isFinite(targetInterval) || targetInterval < 60000) return;
    dirty.current = true;
    saveRefreshInterval(targetInterval);
    setRefreshInterval(targetInterval);
  };

  const labels = browserLabels(browsers);
  const duplicateBrowsers = browsers.filter((option) => hasDuplicateName(browsers, option.name));

  return (
    <div className="page">
      <PageHeader
        title={translate('Settings')}
        description={translate('Configure monitoring, diagnosis, and application behavior.')}
      />

      <SettingsGroup title={translate('Monitoring')} className="settings-group-overflow">
        <SettingsRow label={translate('Refresh interval')} description="How often observers are checked.">
          <div className="number-field">
            <input
              className="input input-number"
              type="number"
              min={1}
              value={refreshInterval / 60000}
              onChange={updateRefreshInterval}
              aria-label={translate('Refresh interval')}
            />
            <span className="input-suffix">{translate('minutes')}</span>
          </div>
        </SettingsRow>
        <SettingsRow
          label={translate('Issue endpoint')}
          description="Optional global endpoint used when opening an issue."
        >
          <input
            className="input input-wide"
            type="text"
            value={issueGlobalEndpoint}
            onChange={(event) => {
              dirty.current = true;
              saveissueGlobalEndpoint(event.target.value);
              setIssueGlobalEndpoint(event.target.value);
            }}
            placeholder="https://..."
            aria-label={translate('Issue endpoint')}
          />
        </SettingsRow>
        <SettingsRow
          label={translate('Browser')}
          description="App used for project links. Keep the system default to use your default browser."
        >
          <div className="browser-field">
            <div className="browser-select">
              <select
                className="input input-wide"
                value={browser}
                onChange={(event) => {
                  dirty.current = true;
                  saveBrowser(event.target.value);
                  setBrowser(event.target.value);
                }}
                aria-label={translate('Browser')}
              >
                <option value="">{translate('System default')}</option>
                {browsers.map((option) => {
                  const label = labels.get(option.id);
                  return (
                    <option key={option.id} value={option.id} title={label?.title ?? option.name}>
                      {label?.text ?? option.name}
                    </option>
                  );
                })}
                {browser && !browsers.some((option) => option.id === browser) ? (
                  <option value={browser}>{browser}</option>
                ) : null}
              </select>
              {duplicateBrowsers.length > 0 ? (
                <button
                  type="button"
                  className="browser-paths-trigger"
                  aria-label={translate('Show executable paths')}
                  aria-expanded={browserPathsOpen}
                  aria-describedby={browserPathsOpen ? 'browser-paths' : undefined}
                  onMouseEnter={() => setBrowserPathsOpen(true)}
                  onMouseLeave={() => setBrowserPathsOpen(false)}
                  onFocus={() => setBrowserPathsOpen(true)}
                  onBlur={() => setBrowserPathsOpen(false)}
                >
                  <Info size={14} aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {browserPathsOpen && duplicateBrowsers.length > 0 ? (
              <div className="browser-paths-tooltip" id="browser-paths" role="tooltip">
                {duplicateBrowsers.map((option) => (
                  <span className="browser-paths-entry" key={option.id}>
                    <span className="browser-paths-name">{option.name}</span>
                    <span className="browser-paths-path">{browserDetail(option)}</span>
                  </span>
                ))}
              </div>
            ) : null}
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={translate('Diagnostics')} id="diagnostics">
        <SettingsRow
          label={translate('Diagnostic evidence')}
          description={translate(
            'When a build fails, retrieve failed jobs, steps and bounded log excerpts from supported integrations. Data stays on this device; Barklarm redacts recognizable credentials but cannot guarantee every secret is removed. Disabled by default.'
          )}
        >
          <Switch
            checked={diagnosticsEnabled}
            ariaLabel={translate('Diagnostic evidence')}
            onChange={(event) => {
              dirty.current = true;
              saveDiagnosticsEnabled(event.target.checked);
              setDiagnosticsEnabled(event.target.checked);
            }}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={translate('Intelligence')} id="intelligence">
        <IntelligenceSettings />
      </SettingsGroup>

      <SettingsGroup title={translate('Startup')}>
        <SettingsRow label={translate('Start at login')} description="Start Barklarm in the tray when you log in.">
          <Switch
            checked={autostart}
            ariaLabel={translate('Start at login')}
            onChange={(event) => {
              dirty.current = true;
              saveAutostart(event.target.checked);
              setAutostart(event.target.checked);
            }}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={translate('Backup')}>
        <SettingsRow label={translate('Configuration')} description="Import or export your observers and settings.">
          <div className="button-row">
            <button type="button" className="button" onClick={() => void importConfig()}>
              {translate('Import')}
            </button>
            <button type="button" className="button" onClick={() => void exportConfig()}>
              {translate('Export')}
            </button>
          </div>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={translate('Advanced')}>
        <SettingsRow
          label={translate('Disable SSL verification')}
          description="Only use this for self-signed certificates. Restart required."
        >
          <Switch
            checked={sslDisabled}
            ariaLabel={translate('Disable SSL verification')}
            onChange={(event) => {
              dirty.current = true;
              saveSslDisabled(event.target.checked);
              setSslDisabled(event.target.checked);
            }}
          />
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title={translate('Application')}>
        <SettingsRow label={translate('Version')} description={translate('Installed application version.')}>
          <span className="app-version">v{APP_VERSION}</span>
        </SettingsRow>
        <SettingsRow label={translate('Quit Barklarm')} description="Stop monitoring and close the tray app.">
          <button type="button" className="button danger" onClick={() => void quit()}>
            <LogOut size={14} aria-hidden="true" />
            {translate('Quit')}
          </button>
        </SettingsRow>
      </SettingsGroup>
    </div>
  );
};
