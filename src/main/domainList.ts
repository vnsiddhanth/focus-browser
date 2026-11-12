import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { isCategoryKey, type CategoryKey } from '../shared/model';
import type { ExternalLookup } from './engine/classifier';

export interface DomainListInfo {
  available: boolean;
  total: number;
  source: string;
  license: string;
  builtAt: string;
}

/**
 * Read-only access to the large licensed domain list (data/generated/domains.db,
 * built by scripts/build-domain-db.mjs from the UT1 lists, CC BY-SA 4.0).
 * Optional: if the file is absent, the curated list alone is used.
 */
export class DomainList {
  private readonly db: DatabaseSync | null;
  readonly info: DomainListInfo;
  readonly lookup: ExternalLookup | null;

  constructor(path: string) {
    if (!existsSync(path)) {
      this.db = null;
      this.lookup = null;
      this.info = { available: false, total: 0, source: '', license: '', builtAt: '' };
      return;
    }
    this.db = new DatabaseSync(path, { readOnly: true });
    const meta = new Map((this.db.prepare('SELECT key, value FROM meta').all() as { key: string; value: string }[]).map((r) => [r.key, r.value]));
    this.info = {
      available: true,
      total: Number(meta.get('total') ?? 0),
      source: meta.get('source') ?? '',
      license: meta.get('license') ?? '',
      builtAt: meta.get('built_at') ?? '',
    };
    // Category ints are decoded with the names stored in the file itself.
    let names: unknown = [];
    try { names = JSON.parse(meta.get('categories') ?? '[]'); } catch { /* invalid -> empty */ }
    const decode: (CategoryKey | null)[] = Array.isArray(names) ? names.map((n) => (isCategoryKey(n) ? n : null)) : [];
    const stmt = this.db.prepare('SELECT category FROM domain WHERE host = ?');
    this.lookup = (host: string): CategoryKey | null => {
      const row = stmt.get(host) as { category: number } | undefined;
      return row ? (decode[row.category] ?? null) : null;
    };
  }

  close(): void {
    this.db?.close();
  }
}
