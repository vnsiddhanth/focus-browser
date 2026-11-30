import { describe, expect, it } from 'vitest';
import data from '../../../data/adhosts.json';
import { AdBlocker, dataSaverSkips, isSlowConnection } from './adblock';

const ab = new AdBlocker(data);

describe('AdBlocker', () => {
  it('loads the curated list', () => {
    expect(ab.size).toBeGreaterThan(50);
  });

  it('blocks ad and tracker sub-resources, including subdomains', () => {
    expect(ab.shouldBlock('https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'script')).toBe(true);
    expect(ab.shouldBlock('https://www.google-analytics.com/analytics.js', 'script')).toBe(true);
    expect(ab.shouldBlock('https://connect.facebook.net/en_US/fbevents.js', 'script')).toBe(true);
    expect(ab.shouldBlock('https://bat.bing.com/bat.js', 'script')).toBe(true);
  });

  it('never blocks page navigations or ordinary sites', () => {
    expect(ab.shouldBlock('https://www.doubleclick.net/', 'mainFrame')).toBe(false);
    expect(ab.shouldBlock('https://www.facebook.com/', 'script')).toBe(false); // only connect.facebook.net
    expect(ab.shouldBlock('https://www.bing.com/search?q=x', 'xhr')).toBe(false); // only bat.bing.com
    expect(ab.shouldBlock('https://github.com/x.js', 'script')).toBe(false);
    expect(ab.shouldBlock('https://notdoubleclick.net/x.js', 'script')).toBe(false);
  });

  it('consults the optional extra list', () => {
    const withExtra = new AdBlocker(data, (h) => h === 'ads.example');
    expect(withExtra.shouldBlock('https://cdn.ads.example/a.js', 'script')).toBe(true);
  });
});

describe('Data Saver', () => {
  it('skips web fonts only', () => {
    expect(dataSaverSkips('font')).toBe(true);
    expect(dataSaverSkips('image')).toBe(false);
    expect(dataSaverSkips('script')).toBe(false);
  });

  it('detects slow connections', () => {
    expect(isSlowConnection('2g', false)).toBe(true);
    expect(isSlowConnection('slow-2g', false)).toBe(true);
    expect(isSlowConnection('3g', false)).toBe(true);
    expect(isSlowConnection('4g', false)).toBe(false);
    expect(isSlowConnection('4g', true)).toBe(true); // OS-level data saver
    expect(isSlowConnection(undefined, undefined)).toBe(false);
  });
});
