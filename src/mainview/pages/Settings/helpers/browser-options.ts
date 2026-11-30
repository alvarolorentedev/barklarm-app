import type { BrowserOption } from '../../../../types/Browser';

const MAX_DETAIL_LENGTH = 64;

export type BrowserLabel = {
  text: string;
  title: string;
};

export function browserDetail(option: BrowserOption): string {
  const path = option.path?.trim();
  return path ? path : option.id;
}

export function shortenMiddle(value: string, maxLength = MAX_DETAIL_LENGTH): string {
  if (value.length <= maxLength) return value;
  const head = Math.ceil((maxLength - 1) / 2);
  const tail = Math.floor((maxLength - 1) / 2);
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function hasDuplicateName(browsers: BrowserOption[], name: string): boolean {
  return browsers.filter((option) => option.name === name).length > 1;
}

export function browserLabels(browsers: BrowserOption[]): Map<string, BrowserLabel> {
  const nameCounts = new Map<string, number>();
  for (const option of browsers) {
    nameCounts.set(option.name, (nameCounts.get(option.name) ?? 0) + 1);
  }

  const labels = new Map<string, BrowserLabel>();
  for (const option of browsers) {
    const duplicate = (nameCounts.get(option.name) ?? 0) > 1;
    const detail = browserDetail(option);
    labels.set(option.id, {
      text: duplicate ? `${option.name} — ${shortenMiddle(detail)}` : option.name,
      title: duplicate ? `${option.name} — ${detail}` : option.name,
    });
  }

  // Long paths can share both ends and collapse to the same truncated label.
  // Fall back to the full path for collisions so duplicate entries stay distinct.
  const truncated = new Map<string, BrowserOption[]>();
  for (const option of browsers) {
    if ((nameCounts.get(option.name) ?? 0) < 2) continue;
    const label = labels.get(option.id);
    if (!label) continue;
    const group = truncated.get(label.text) ?? [];
    group.push(option);
    truncated.set(label.text, group);
  }
  for (const group of truncated.values()) {
    if (group.length < 2) continue;
    for (const option of group) {
      const detail = browserDetail(option);
      labels.set(option.id, { text: `${option.name} — ${detail}`, title: `${option.name} — ${detail}` });
    }
  }

  return labels;
}
