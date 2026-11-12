import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import data from '../../data/domains.json';
import { DomainList } from './domainList';
import { Classifier, type DomainDatabase } from './engine/classifier';

// A miniature domains.db in the same format scripts/build-domain-db.mjs writes.
let dir: string;
let list: DomainList;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'domainlist-'));
  const path = join(dir, 'domains.db');
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE domain (host TEXT PRIMARY KEY, category INTEGER NOT NULL) WITHOUT ROWID;
           CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
  // Deliberately NOT the app's CATEGORY_KEYS order: decoding must use meta.categories.
  const cats = ['adult', 'shopping', 'social', 'not-a-category'];
  const ins = db.prepare('INSERT INTO domain VALUES (?, ?)');
  ins.run('naughty.tumblr.com', 0);
  ins.run('unknownshop.example', 1);
  ins.run('reddit.com', 0); // conflicts with the curated list (social)
  ins.run('weird.example', 3);
  const meta = db.prepare('INSERT INTO meta VALUES (?, ?)');
  meta.run('categories', JSON.stringify(cats));
  meta.run('total', '4');
  meta.run('built_at', '2026-11-12T00:00:00Z');
  db.close();
  list = new DomainList(path);
});
afterAll(() => {
  list.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('DomainList', () => {
  it('reports metadata and decodes categories by stored names', () => {
    expect(list.info).toMatchObject({ available: true, total: 4 });
    expect(list.lookup!('unknownshop.example')).toBe('shopping');
    expect(list.lookup!('weird.example')).toBeNull(); // unknown category name is ignored
    expect(list.lookup!('nothing.example')).toBeNull();
  });

  it('is optional: a missing file means no lookup', () => {
    const missing = new DomainList(join(dir, 'missing.db'));
    expect(missing.info.available).toBe(false);
    expect(missing.lookup).toBeNull();
  });
});

describe('Classifier with the licensed list', () => {
  const c = () => new Classifier(data as DomainDatabase, list.lookup);

  it('uses the list for domains not in the curated set', () => {
    expect(c().classify('unknownshop.example')).toEqual({ category: 'shopping', source: 'list' });
  });

  it('the most specific listed host wins (adult blog on a non-adult platform)', () => {
    expect(c().classify('naughty.tumblr.com')).toEqual({ category: 'adult', source: 'list' });
    expect(c().classify('www.naughty.tumblr.com').category).toBe('adult');
    expect(c().classify('other.tumblr.com').category).toBe('social'); // curated tumblr.com
  });

  it('curated entries beat the list for the same host', () => {
    expect(c().classify('reddit.com')).toEqual({ category: 'social', source: 'database' });
  });

  it('user overrides beat both', () => {
    const k = c();
    k.setOverrides(new Map([['naughty.tumblr.com', 'other']]));
    expect(k.classify('naughty.tumblr.com')).toEqual({ category: 'other', source: 'user' });
  });
});
