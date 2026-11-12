import { describe, expect, it } from 'vitest';
import { enforceSafeSearch, isInternalUrl, NEW_TAB_URL, resolveInput } from './urls';

describe('resolveInput', () => {
  it('navigates to URLs and bare hosts', () => {
    expect(resolveInput('https://example.com/a', 'duckduckgo')).toBe('https://example.com/a');
    expect(resolveInput('github.com', 'duckduckgo')).toBe('https://github.com');
    expect(resolveInput('news.ycombinator.com/item?id=1', 'duckduckgo')).toBe('https://news.ycombinator.com/item?id=1');
    expect(resolveInput('localhost:3000', 'duckduckgo')).toBe('http://localhost:3000');
    expect(resolveInput('192.168.1.1', 'duckduckgo')).toBe('http://192.168.1.1');
  });
  it('searches everything else with the chosen engine', () => {
    expect(resolveInput('how to focus', 'google')).toBe('https://www.google.com/search?q=how%20to%20focus');
    expect(resolveInput('react', 'duckduckgo')).toBe('https://duckduckgo.com/?q=react');
  });
  it('maps internal aliases and refuses unknown focus: URLs', () => {
    expect(isInternalUrl(resolveInput('focus://dashboard', 'bing'))).toBe(true);
    expect(resolveInput('focus://evil.example/x', 'bing')).toBe(NEW_TAB_URL);
  });
});

describe('enforceSafeSearch', () => {
  it('rewrites major engines', () => {
    expect(enforceSafeSearch('https://www.google.com/search?q=x')).toBe('https://www.google.com/search?q=x&safe=active');
    expect(enforceSafeSearch('https://www.google.co.in/search?q=x')).toContain('safe=active');
    expect(enforceSafeSearch('https://www.bing.com/search?q=x')).toContain('adlt=strict');
    expect(enforceSafeSearch('https://duckduckgo.com/?q=x')).toContain('kp=1');
  });
  it('is idempotent and ignores other pages', () => {
    expect(enforceSafeSearch('https://www.google.com/search?q=x&safe=active')).toBeNull();
    expect(enforceSafeSearch('https://www.google.com/maps')).toBeNull();
    expect(enforceSafeSearch('https://example.com/search?q=x')).toBeNull();
  });
});
