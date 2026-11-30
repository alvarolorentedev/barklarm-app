import type { BrowserOption } from '../../../../types/Browser';

const MAX_HINT_LENGTH = 32;

export type BrowserLabel = {
  text: string;
  title: string;
};

export function browserDetail(option: BrowserOption): string {
  const path = option.path?.trim();
  return path ? path : option.id;
}

export function shortenMiddle(value: string, maxLength = MAX_HINT_LENGTH): string {
  if (value.length <= maxLength) return value;
  const head = Math.ceil((maxLength - 1) / 2);
  const tail = Math.floor((maxLength - 1) / 2);
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function hasDuplicateName(browsers: BrowserOption[], name: string): boolean {
  return browsers.filter((option) => option.name === name).length > 1;
}

function pathParts(value: string): string[] {
  return value.split(/[\\/]+/).filter((part) => part.length > 0 && !/^[A-Za-z]:$/.test(part));
}

function normalizedPart(value: string): string {
  return value.replace(/\.app$/i, '').toLowerCase();
}

function shortHint(option: BrowserOption, group: BrowserOption[]): string {
  const parts = pathParts(browserDetail(option));
  const others = group
    .filter((candidate) => candidate.id !== option.id)
    .map((candidate) => pathParts(browserDetail(candidate)).map(normalizedPart));
  const name = normalizedPart(option.name);

  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index];
    const key = normalizedPart(part);
    if (key === name) continue;
    if (!others.some((other) => other.includes(key))) return shortenMiddle(part);
  }

  return shortenMiddle(browserDetail(option));
}

export function browserLabels(browsers: BrowserOption[]): Map<string, BrowserLabel> {
  const groups = new Map<string, BrowserOption[]>();
  for (const option of browsers) {
    const group = groups.get(option.name) ?? [];
    group.push(option);
    groups.set(option.name, group);
  }

  const labels = new Map<string, BrowserLabel>();
  for (const option of browsers) {
    const group = groups.get(option.name) ?? [];
    const detail = browserDetail(option);
    labels.set(option.id, {
      text: group.length > 1 ? `${option.name} — ${shortHint(option, group)}` : option.name,
      title: group.length > 1 ? `${option.name} — ${detail}` : option.name,
    });
  }

  // Very similar paths can still share the same short hint. Fall back to the
  // full path for collisions so duplicate entries stay distinguishable.
  const collisions = new Map<string, BrowserOption[]>();
  for (const option of browsers) {
    if ((groups.get(option.name)?.length ?? 0) < 2) continue;
    const label = labels.get(option.id);
    if (!label) continue;
    const group = collisions.get(label.text) ?? [];
    group.push(option);
    collisions.set(label.text, group);
  }
  for (const group of collisions.values()) {
    if (group.length < 2) continue;
    for (const option of group) {
      const detail = browserDetail(option);
      labels.set(option.id, { text: `${option.name} — ${detail}`, title: `${option.name} — ${detail}` });
    }
  }

  return labels;
}
