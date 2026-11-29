import React from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { DiagnosticSnapshot, DiagnosticStatus, EvidenceItem } from '../../../types/Diagnostics';
import { translate } from '../../i18n';
import { client } from '../../rpc-client';

const STATUS_LABEL: Record<DiagnosticStatus, string> = {
  unsupported: 'Unsupported',
  disabled: 'Disabled',
  not_collected: 'Not collected',
  queued: 'Queued',
  collecting: 'Collecting',
  available: 'Complete',
  partial: 'Partial',
  unavailable: 'Unavailable',
  failed: 'Collection failed',
};

const STATUS_CLASS: Record<DiagnosticStatus, string> = {
  unsupported: 'idle',
  disabled: 'idle',
  not_collected: 'idle',
  queued: 'checking',
  collecting: 'checking',
  available: 'success',
  partial: 'checking',
  unavailable: 'failure',
  failed: 'failure',
};

const CATEGORY_LABEL: Record<EvidenceItem['category'], string> = {
  execution: 'Execution',
  job: 'Job',
  step: 'Step',
  error: 'Error',
  exception: 'Exception',
  stack: 'Stack trace',
  log: 'Log',
  alert: 'Alert',
  condition: 'Condition',
  metric: 'Metric',
  event: 'Event',
  resource: 'Resource',
};

const LIMITATION_LABEL: Record<string, string> = {
  auth_failed: 'The source rejected the configured credentials.',
  forbidden: 'The configured credentials cannot read this source.',
  rate_limited: 'The source rate limited the diagnostic request.',
  not_found: 'The requested source record was not found.',
  run_not_found: 'The workflow run was deleted or is inaccessible.',
  run_mismatch: 'The evidence did not match the requested workflow run.',
  run_incomplete: 'The workflow run has not completed.',
  non_failure_conclusion: 'The workflow did not end in a diagnostic failure.',
  jobs_unavailable: 'Job metadata could not be retrieved.',
  logs_unavailable: 'Some job logs could not be retrieved.',
  log_empty: 'A failed job produced an empty log.',
  log_too_large: 'A job log was larger than the collection limit.',
  log_truncated: 'Some log content was truncated.',
  no_error_signal: 'No recognizable error signal was found in the logs.',
  content_truncated: 'Some evidence was truncated.',
  evidence_truncated: 'The evidence envelope reached its size limit.',
  items_truncated: 'Some evidence items were omitted.',
  content_redacted: 'Recognizable credentials were redacted.',
  invalid_diagnostic_metadata: 'A structured observation was malformed and was not used as a diagnostic signal.',
  invalid_source_url: 'A source link was invalid and was omitted.',
  metadata_truncated: 'Some metadata was omitted.',
  jobs_truncated: 'Only part of the job list was collected.',
  failed_jobs_truncated: 'Only some failed jobs were collected.',
  log_requests_truncated: 'Log collection stopped at the configured limit.',
  job_steps_unavailable: 'Step metadata was not available for a failed job.',
  redirect_rejected: 'A job log redirect was rejected for safety.',
  invalid_response: 'The source returned an unexpected response.',
  response_too_large: 'The source response was too large.',
  request_failed: 'The source request failed.',
  no_failed_jobs: 'No failed job was returned for the failed run.',
  invalid_failure_reference: 'The failure reference does not identify a supported source record.',
  build_not_found: 'The Azure DevOps build was not found.',
  build_mismatch: 'Azure DevOps returned a different build.',
  definition_mismatch: 'The build belongs to a different pipeline definition.',
  build_incomplete: 'The Azure DevOps build has not completed.',
  non_failure_result: 'The source record is not a diagnostic failure.',
  unsupported_api_version: 'The source API version is not supported.',
  timeline_unavailable: 'The build timeline could not be retrieved.',
  no_failed_records: 'The failed build returned no failed records.',
  failed_records_truncated: 'Only some failed build records were collected.',
  log_budget_exhausted: 'Log collection stopped at the configured byte budget.',
  subtimeline_not_collected: 'A nested timeline was not collected.',
  record_mismatch: 'A build record did not match the requested build.',
  pipeline_mismatch: 'Bitbucket returned a different pipeline.',
  pipeline_incomplete: 'The Bitbucket pipeline has not completed.',
  steps_unavailable: 'Bitbucket step metadata could not be retrieved.',
  no_failed_steps: 'The failed pipeline returned no failed steps.',
  failed_steps_truncated: 'Only some failed steps were collected.',
  steps_truncated: 'Only part of the Bitbucket step list was collected.',
  pagination_rejected: 'A pagination link was rejected for safety.',
  invalid_url: 'The configured URL is not HTTP(S).',
  unsafe_url: 'The configured URL contains embedded credentials.',
  auth_required: 'The source requires authentication.',
  unsafe_document: 'The XML document contains a DTD or entity declaration.',
  no_matching_project: 'The configured project pattern matched nothing.',
  failure_mismatch: 'The failure set changed before evidence could be collected.',
  identity_only: 'This source provides identity evidence only.',
  no_source_logs: 'This source provides no logs or failure detail.',
  projects_truncated: 'Only part of the project list was parsed.',
  failed_projects_truncated: 'Only some failed projects were collected.',
  unknown_status: 'A project reported an unknown status.',
  missing_build_time: 'A build time was missing; the build label was used.',
  unstable_failure_identity: 'The source did not provide stable build identity fields.',
  invalid_project: 'A malformed project entry was skipped.',
  issue_not_found: 'The Sentry issue was not found.',
  issue_not_unresolved: 'The Sentry issue is not unresolved.',
  issue_identity_mismatch: 'Sentry returned a different issue.',
  event_not_found: 'The Sentry event was not found.',
  event_forbidden: 'The configured credentials cannot read the Sentry event.',
  event_identity_mismatch: 'The Sentry event did not match the issue.',
  latest_event_unavailable: 'The latest event was unavailable; the oldest event was used.',
  no_exception_interface: 'The event has no exception interface.',
  no_inapp_frames: 'The stack trace contained no in-app frames.',
  no_stacktrace: 'The event contained no stack trace.',
  stream_required: 'Graylog legacy alerts require a stream id.',
  invalid_stream_id: 'The configured Graylog stream id is not a valid 24-character stream identifier.',
  insecure_transport: 'Remote Graylog URLs must use HTTPS when sending Basic credentials.',
  query_invalid: 'The Graylog condition field could not be converted to a safe bounded query.',
  legacy_alerts_removed: 'The Graylog legacy alerts API is not available.',
  alert_not_found: 'The Graylog alert was not found.',
  alert_not_unresolved: 'The Graylog alert is already resolved.',
  alert_not_open: 'The Opsgenie alert is closed.',
  search_forbidden: 'The configured credentials cannot search Graylog messages.',
  log_window_clamped: 'The Graylog log window was clamped to the safe limit.',
  query_truncated: 'The Graylog condition query was truncated.',
  streams_truncated: 'Only some configured Graylog streams were searched.',
  unsupported_site: 'The configured Datadog site is not supported.',
  failure_identity_mismatch: 'The failing set changed before evidence could be collected.',
  occurrence_group_missing: 'The source did not return group-level occurrence data.',
  group_states_unavailable: 'Group states required the fallback query.',
  events_unavailable: 'Related events could not be retrieved.',
  events_truncated: 'Only some related events were collected.',
  groups_truncated: 'Only some failing groups were collected.',
  tags_truncated: 'Only some allowlisted tags were collected.',
  rules_api_unavailable: 'The Grafana runtime rules API is unavailable.',
  rules_response_too_large: 'The Grafana rules response exceeded the diagnostic limit.',
  rules_truncated: 'The Grafana rule list exceeded the parse limit.',
  rule_error_empty: 'A failing Grafana rule returned no execution error text.',
  no_execution_errors: 'No rule has a runtime execution error.',
  alert_identity_mismatch: 'Opsgenie returned a different alert.',
  status_unverified: 'The alert status could not be verified.',
  product_unavailable: 'The source product API is no longer available.',
  activity_unavailable: 'The source did not provide activity fields.',
  unsupported_host: 'The configured host is not supported.',
  permission_denied: 'The configured read-only key was rejected.',
};

export const limitationLabel = (limitation: string): string => translate(LIMITATION_LABEL[limitation] || limitation);

type EvidenceViewProps = {
  snapshot: DiagnosticSnapshot | null;
  loading: boolean;
  error: boolean;
  onRetry: () => void;
  onRecollect: () => void;
  onEnableDiagnostics?: () => void;
};

export const EvidenceView = ({
  snapshot,
  loading,
  error,
  onRetry,
  onRecollect,
  onEnableDiagnostics,
}: EvidenceViewProps) => {
  const status = snapshot?.status;
  const canCollect =
    status === 'available' ||
    status === 'partial' ||
    status === 'not_collected' ||
    status === 'unavailable' ||
    status === 'failed';
  const busy = loading || status === 'collecting' || status === 'queued';
  const evidence = snapshot?.evidence;

  return (
    <section className="diagnostics" aria-label={translate('Diagnostic evidence')} aria-busy={busy}>
      <div className="diagnostics-header">
        <div>
          <h3 className="diagnostics-title">{translate('Diagnostic evidence')}</h3>
          <p className="diagnostics-note">{translate('Source evidence, not an AI explanation.')}</p>
        </div>
        {canCollect ? (
          <button type="button" className="button diagnostics-action" onClick={onRecollect}>
            <RefreshCw size={12} aria-hidden="true" />
            {status === 'available' || status === 'partial'
              ? translate('Collect again')
              : translate('Collect evidence')}
          </button>
        ) : null}
      </div>

      {status ? (
        <span className={`status-pill diagnostics-status ${STATUS_CLASS[status]}`}>
          <span className="status-pill-dot" aria-hidden="true" />
          {translate(STATUS_LABEL[status])}
        </span>
      ) : null}

      <div className="diagnostics-body" aria-live="polite">
        {error ? (
          <div className="diagnostics-error">
            <p className="diagnostics-message">{translate('Diagnostic evidence could not be loaded.')}</p>
            <button type="button" className="button diagnostics-action" onClick={onRetry}>
              {translate('Retry')}
            </button>
          </div>
        ) : null}

        {loading && !snapshot ? (
          <p className="diagnostics-message" role="status">
            {translate('Loading diagnostic evidence…')}
          </p>
        ) : null}

        {!loading && status === 'disabled' ? (
          <div className="diagnostics-message">
            <p>{translate('Diagnostics are disabled. Enable them in Settings.')}</p>
            {onEnableDiagnostics ? (
              <button type="button" className="button diagnostics-action" onClick={onEnableDiagnostics}>
                {translate('Turn on diagnostic evidence')}
              </button>
            ) : null}
          </div>
        ) : null}

        {!loading && status === 'unsupported' ? (
          <p className="diagnostics-message">{translate('This integration does not provide diagnostic evidence.')}</p>
        ) : null}

        {!loading && (status === 'collecting' || status === 'queued') ? (
          <p className="diagnostics-message" role="status">
            {translate('Collecting diagnostic evidence…')}
          </p>
        ) : null}

        {!loading && status === 'not_collected' ? (
          <p className="diagnostics-message">{translate('No diagnostic evidence has been collected yet.')}</p>
        ) : null}

        {!loading && status === 'failed' ? (
          <p className="diagnostics-message">{translate('Evidence collection failed.')}</p>
        ) : null}

        {!loading && (status === 'available' || status === 'partial' || status === 'unavailable') ? (
          evidence ? (
            <>
              <p className="diagnostics-summary">{evidence.summary}</p>

              {evidence.limitations.length > 0 ? (
                <div className="diagnostics-limitations">
                  <h4>{translate('Limitations')}</h4>
                  <ul>
                    {evidence.limitations.map((limitation) => (
                      <li key={limitation}>{limitationLabel(limitation)}</li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {evidence.items.length > 0 ? (
                <div className="evidence-list">
                  {evidence.items.map((item) => {
                    const sourceUrl = item.source?.url;
                    return (
                      <article className="evidence-item" key={item.id} id={`evidence-${item.id}`} tabIndex={-1}>
                        <div className="evidence-item-header">
                          <span className="evidence-category">{translate(CATEGORY_LABEL[item.category])}</span>
                          <h4 className="evidence-title">{item.title}</h4>
                          {item.timestamp ? <span className="evidence-time">{item.timestamp}</span> : null}
                        </div>
                        <pre className="evidence-content">{item.content}</pre>
                        {item.truncation ? <p className="evidence-note">{translate('Content truncated')}</p> : null}
                        {sourceUrl ? (
                          <button
                            type="button"
                            className="link-button"
                            onClick={() => {
                              void client.openExternal(sourceUrl).catch(() => undefined);
                            }}
                          >
                            {translate('Open source')}
                            <ExternalLink size={11} aria-hidden="true" />
                          </button>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <p className="diagnostics-message">{translate('No diagnostic evidence is available.')}</p>
              )}
            </>
          ) : (
            <p className="diagnostics-message">{translate('No diagnostic evidence is available.')}</p>
          )
        ) : null}
      </div>
    </section>
  );
};
