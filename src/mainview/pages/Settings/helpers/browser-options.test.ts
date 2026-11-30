import { describe, expect, it } from 'vitest';
import type { BrowserOption } from '../../../../types/Browser';
import { browserDetail, browserLabels, hasDuplicateName, shortenMiddle } from './browser-options';

const chromiumPortable: BrowserOption = {
  id: String.raw`C:\Users\anton\AppData\Local\Portable\chromium-2026\Application\chrome.exe`,
  name: 'Chromium',
  path: String.raw`C:\Users\anton\AppData\Local\Portable\chromium-2026\Application\chrome.exe`,
};

const chromiumInstalled: BrowserOption = {
  id: String.raw`C:\Program Files\Chromium\Application\chrome.exe`,
  name: 'Chromium',
  path: String.raw`C:\Program Files\Chromium\Application\chrome.exe`,
};

describe('browser option labels', () => {
  it('keeps a unique browser name concise and unchanged', () => {
    const labels = browserLabels([{ id: 'firefox.desktop', name: 'Firefox' }]);

    expect(labels.get('firefox.desktop')).toEqual({ text: 'Firefox', title: 'Firefox' });
    expect(hasDuplicateName([{ id: 'firefox.desktop', name: 'Firefox' }], 'Firefox')).toBe(false);
  });

  it('distinguishes duplicate names with their distinct executable paths', () => {
    const browsers = [chromiumPortable, chromiumInstalled];
    const labels = browserLabels(browsers);

    expect(hasDuplicateName(browsers, 'Chromium')).toBe(true);
    expect(labels.get(chromiumPortable.id)?.text).toContain('Chromium — ');
    expect(labels.get(chromiumInstalled.id)?.text).toContain('Chromium — ');
    expect(labels.get(chromiumPortable.id)?.text).not.toEqual(labels.get(chromiumInstalled.id)?.text);
    expect(labels.get(chromiumPortable.id)?.title).toBe(`Chromium — ${chromiumPortable.path}`);
    expect(labels.get(chromiumInstalled.id)?.title).toBe(`Chromium — ${chromiumInstalled.path}`);
  });

  it('falls back to the existing identifier when a duplicate has no path', () => {
    const browsers: BrowserOption[] = [
      { id: 'chromium-portable.desktop', name: 'Chromium' },
      { id: 'chromium-installed.desktop', name: 'Chromium' },
    ];
    const labels = browserLabels(browsers);

    expect(browserDetail(browsers[0])).toBe('chromium-portable.desktop');
    expect(labels.get('chromium-portable.desktop')?.text).toBe('Chromium — chromium-portable.desktop');
    expect(labels.get('chromium-installed.desktop')?.text).toBe('Chromium — chromium-installed.desktop');
  });

  it('shortens a long path in the middle while keeping the start and filename', () => {
    const path = String.raw`C:\Users\anton\AppData\Local\Portable\chromium-2026\Application\chrome.exe`;
    const shortened = shortenMiddle(path, 40);

    expect(shortened).toHaveLength(40);
    expect(shortened.startsWith('C:\\Users')).toBe(true);
    expect(shortened.endsWith('chrome.exe')).toBe(true);
    expect(shortened).toContain('…');
  });

  it('keeps duplicate labels distinct when truncation would otherwise collide', () => {
    const prefix = 'x'.repeat(32);
    const suffix = 'y'.repeat(40) + 'chrome.exe';
    const first: BrowserOption = { id: 'first', name: 'Chromium', path: `${prefix}1${suffix}` };
    const second: BrowserOption = { id: 'second', name: 'Chromium', path: `${prefix}2${suffix}` };

    expect(shortenMiddle(first.path ?? '')).toEqual(shortenMiddle(second.path ?? ''));
    const labels = browserLabels([first, second]);

    expect(labels.get('first')?.text).toBe(`Chromium — ${first.path}`);
    expect(labels.get('second')?.text).toBe(`Chromium — ${second.path}`);
    expect(labels.get('first')?.text).not.toEqual(labels.get('second')?.text);
  });
});
