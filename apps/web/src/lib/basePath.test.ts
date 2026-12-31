import { describe, expect, it } from 'vitest';
import { appPath, normalizeBasePath, safeNextPath } from './basePath';
import { dictionaries } from './i18n';

describe('GitHub Pages base path helpers', () => {
  it('normalizes project-site paths with leading and trailing slashes', () => {
    expect(normalizeBasePath(undefined)).toBe('/');
    expect(normalizeBasePath('')).toBe('/');
    expect(normalizeBasePath('/')).toBe('/');
    expect(normalizeBasePath('hk-bookstore-atlas')).toBe('/hk-bookstore-atlas/');
    expect(normalizeBasePath('/hk-bookstore-atlas')).toBe('/hk-bookstore-atlas/');
    expect(normalizeBasePath('/hk-bookstore-atlas/')).toBe('/hk-bookstore-atlas/');
    expect(normalizeBasePath('  /custom/path  ')).toBe('/custom/path/');
  });

  it('builds app paths from the Vite base (root in unit tests)', () => {
    expect(appPath('')).toBe('/');
    expect(appPath('bookstores/sample')).toBe('/bookstores/sample');
    expect(appPath('/contribute?type=REPORT_ERROR')).toBe('/contribute?type=REPORT_ERROR');
  });

  it('only accepts same-origin relative redirect targets', () => {
    expect(safeNextPath('/contribute')).toBe('/contribute');
    expect(safeNextPath('/bookstores?category=SECOND_HAND')).toBe(
      '/bookstores?category=SECOND_HAND',
    );
    expect(safeNextPath(null)).toBe('/');
    expect(safeNextPath('https://evil.example/steal')).toBe('/');
    expect(safeNextPath('//evil.example/steal')).toBe('/');
    expect(safeNextPath('/\\evil.example')).toBe('/');
    expect(safeNextPath('javascript:alert(1)')).toBe('/');
  });
});

describe('i18n shell dictionaries', () => {
  it('keeps English keys complete against zh-HK and defaults to Traditional Chinese', () => {
    const zhKeys = Object.keys(dictionaries['zh-HK']).sort();
    const enKeys = Object.keys(dictionaries.en).sort();
    expect(enKeys).toEqual(zhKeys);
    expect(dictionaries['zh-HK']['brand.name']).toBe('香港書店圖譜');
    expect(dictionaries.en['brand.name']).toBe('HK Bookstore Atlas');
    for (const key of zhKeys as Array<keyof (typeof dictionaries)['zh-HK']>) {
      expect(dictionaries['zh-HK'][key].length).toBeGreaterThan(0);
      expect(dictionaries.en[key].length).toBeGreaterThan(0);
    }
  });
});
