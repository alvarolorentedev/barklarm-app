import { RadiatorFailure } from '../../../core/presentation/radiator';
import { translate } from '../../i18n';

export function failureFacts(failure: RadiatorFailure): Array<{ label: string; value: string }> {
  const evidence = failure.validEvidence;
  if (!evidence) return [];
  const exception = evidence.items.find((item) => item.category === 'exception');
  const resource = evidence.items.find((item) => item.category === 'resource');
  const job = evidence.items.find((item) => item.category === 'job');
  const step = evidence.items.find((item) => item.category === 'step');
  const observed = evidence.items.find((item) => item.category === 'event' && item.timestamp);
  const facts: Array<{ label: string; value: string }> = [];
  if (exception) facts.push({ label: translate('Exception'), value: exception.title });
  if (resource) {
    facts.push({
      label: translate('Affected resource'),
      value: resource.title.replace(/^affected (?:service|resource):\s*/i, ''),
    });
  }
  if (job) facts.push({ label: translate('Failed job'), value: job.title.replace(/^Job:\s*/, '') });
  if (step) facts.push({ label: translate('Failed step'), value: step.title.replace(/^Step:\s*/, '') });
  if (observed?.timestamp) facts.push({ label: translate('Observed'), value: observed.timestamp });
  if (failure.runStartedAt) facts.push({ label: translate('Run started'), value: failure.runStartedAt });
  if (failure.evidenceCollectedAt) {
    facts.push({ label: translate('Evidence collected'), value: failure.evidenceCollectedAt });
  }
  return facts;
}
