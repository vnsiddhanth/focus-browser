import { describe, expect, it } from 'vitest';
import data from '../../../data/domains.json';
import { Classifier, classifyPageSignals, type DomainDatabase } from './classifier';

const c = new Classifier(data as DomainDatabase);

describe('Classifier', () => {
  it('loads the curated database and skips nothing silently', () => {
    const listed = Object.values((data as DomainDatabase).categories).flat().length;
    // Duplicates across categories collapse; malformed entries are dropped.
    expect(c.size).toBeGreaterThan(listed * 0.95);
  });

  it('classifies registrable domains and subdomains', () => {
    expect(c.classify('instagram.com')).toEqual({ category: 'social', source: 'database' });
    expect(c.classify('www.instagram.com').category).toBe('social');
    expect(c.classify('m.youtube.com').category).toBe('video');
    expect(c.classify('github.com').category).toBe('development');
  });

  it('prefers the most specific database entry', () => {
    expect(c.classify('docs.google.com').category).toBe('productivity');
    expect(c.classify('mail.google.com').category).toBe('communication');
  });

  it('falls back to keywords on the registrable label', () => {
    expect(c.classify('free-porn-site.example')).toEqual({ category: 'adult', source: 'keyword' });
    expect(c.classify('bestcasinoonline.example').category).toBe('gambling');
    expect(c.classify('quietlake.example')).toEqual({ category: 'other', source: 'default' });
  });

  it('avoids common substring false positives', () => {
    expect(c.classify('sussex.ac.uk').category).toBe('education');
    expect(c.classify('www.essex.gov.uk').category).toBe('other');
    expect(c.classify('analyticsvidhya.com').category).toBe('other');
    expect(c.classify('cocktailrecipes.example').category).toBe('other');
    expect(c.classify('restoredhomes.example').category).toBe('other');
    expect(c.classify('timeslots.example').category).toBe('other');
  });

  it('classifies academic domains as education', () => {
    expect(c.classify('cs.cmu.edu').category).toBe('education');
    expect(c.classify('iitb.ac.in').category).toBe('education');
  });

  it('user overrides win', () => {
    const local = new Classifier(data as DomainDatabase);
    local.setOverrides(new Map([['youtube.com', 'education']]));
    expect(local.classify('www.youtube.com')).toEqual({ category: 'education', source: 'user' });
  });

  it('page signals classify unknown domains', () => {
    const local = new Classifier(data as DomainDatabase);
    local.recordPageSignal('www.unknown.example', 'adult');
    expect(local.classify('unknown.example')).toEqual({ category: 'adult', source: 'page' });
  });
});

describe('classifyPageSignals', () => {
  it('detects the RTA label and explicit titles', () => {
    expect(classifyPageSignals('Welcome', 'RTA-5042-1996-1400-1577-RTA')).toBe('adult');
    expect(classifyPageSignals('Free XXX videos', null)).toBe('adult');
    expect(classifyPageSignals('Sussex University', null)).toBeNull();
  });
});
