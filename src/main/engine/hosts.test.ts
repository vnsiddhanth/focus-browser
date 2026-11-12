import { describe, expect, it } from 'vitest';
import { candidateHosts, hostMatches, normalizeHost, normalizeUserDomain, reportingHost } from './hosts';

describe('normalizeHost', () => {
  it('lowercases and strips trailing dot', () => {
    expect(normalizeHost('https://WWW.Example.COM./a?b=1')).toBe('www.example.com');
  });
  it('converts IDN to punycode', () => {
    expect(normalizeHost('https://bücher.example/')).toBe('xn--bcher-kva.example');
  });
  it('returns empty for non-web schemes and garbage', () => {
    expect(normalizeHost('focus://app/')).toBe('');
    expect(normalizeHost('file:///C:/x')).toBe('');
    expect(normalizeHost('not a url')).toBe('');
  });
});

describe('normalizeUserDomain', () => {
  it('accepts bare domains and full URLs', () => {
    expect(normalizeUserDomain('Instagram.com')).toBe('instagram.com');
    expect(normalizeUserDomain('https://www.reddit.com/r/all')).toBe('reddit.com');
  });
  it('rejects junk', () => {
    expect(normalizeUserDomain('')).toBe('');
    expect(normalizeUserDomain('localhost')).toBe('');
  });
});

describe('candidateHosts', () => {
  it('walks up to the registrable domain', () => {
    expect(candidateHosts('a.b.example.co.uk')).toEqual(['a.b.example.co.uk', 'b.example.co.uk', 'example.co.uk']);
  });
  it('respects private registries', () => {
    expect(candidateHosts('www.someblog.blogspot.com')).toEqual(['www.someblog.blogspot.com', 'someblog.blogspot.com']);
  });
  it('handles IPs and registrable domains', () => {
    expect(candidateHosts('127.0.0.1')).toEqual(['127.0.0.1']);
    expect(candidateHosts('instagram.com')).toEqual(['instagram.com']);
  });
});

describe('hostMatches', () => {
  it('matches subdomains but not look-alike suffixes', () => {
    expect(hostMatches('old.reddit.com', 'reddit.com')).toBe(true);
    expect(hostMatches('notreddit.com', 'reddit.com')).toBe(false);
  });
});

describe('reportingHost', () => {
  it('groups subdomains under the registrable domain', () => {
    expect(reportingHost('m.youtube.com')).toBe('youtube.com');
    expect(reportingHost('docs.google.com')).toBe('google.com');
  });
});
