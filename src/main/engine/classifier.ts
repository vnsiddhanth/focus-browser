import { CATEGORY_KEYS, isCategoryKey, type CategoryKey } from '../../shared/model';
import { candidateHosts, registrableDomain } from './hosts';

export interface DomainDatabase {
  version: number;
  categories: Partial<Record<CategoryKey, string[]>>;
  keywords: Partial<Record<CategoryKey, string[]>>;
}

export type ClassificationSource = 'user' | 'database' | 'list' | 'keyword' | 'page' | 'default';

/** Exact-host lookup in the large licensed list (domains.db); null if unlisted. */
export type ExternalLookup = (host: string) => CategoryKey | null;

export interface Classification {
  category: CategoryKey;
  source: ClassificationSource;
}

/** Keyword heuristics only ever assign these categories; others need the database. */
// Keywords are deliberately few and long: short substrings ("sex", "anal",
// "mart") cause false positives such as sussex.ac.uk or analytics sites.
const KEYWORD_PRIORITY: CategoryKey[] = ['adult', 'gambling', 'dating', 'education', 'gaming', 'news'];

/**
 * Local website classifier (docs/TECHNICAL_ASSESSMENT.md §7.3). Layers, highest first:
 *   1. user overrides (any of the host's candidates)
 *   2. listed domains, most specific host first: for each candidate host,
 *      the curated list, then the large licensed list (UT1). So an adult blog
 *      at name.tumblr.com is adult even though tumblr.com is not.
 *   3. page signals (RTA adult label / title keywords) recorded at runtime
 *   4. academic TLDs, then host keyword heuristics
 *   5. "other"
 * Nothing leaves the device.
 */
export class Classifier {
  private readonly db = new Map<string, CategoryKey>();
  private readonly keywords: [CategoryKey, RegExp][] = [];
  private readonly pageSignals = new Map<string, CategoryKey>();
  private overrides = new Map<string, CategoryKey>();
  private readonly cache = new Map<string, Classification>();
  readonly version: number;

  constructor(data: DomainDatabase, private readonly external: ExternalLookup | null = null) {
    this.version = data.version;
    for (const key of CATEGORY_KEYS) {
      for (const raw of data.categories[key] ?? []) {
        const host = raw.trim().toLowerCase();
        // Defensive: skip malformed entries rather than mis-classify.
        if (/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host)) this.db.set(host, key);
      }
    }
    for (const key of KEYWORD_PRIORITY) {
      const words = (data.keywords[key] ?? []).filter((w) => /^[a-z0-9-]+$/.test(w));
      if (words.length) this.keywords.push([key, new RegExp(words.join('|'))]);
    }
  }

  get size(): number {
    return this.db.size;
  }

  setOverrides(overrides: Map<string, CategoryKey>): void {
    this.overrides = overrides;
    this.cache.clear();
  }

  /** Records a runtime page signal (e.g. an RTA adult label) for a registrable domain. */
  recordPageSignal(host: string, category: CategoryKey): void {
    this.pageSignals.set(registrableDomain(host), category);
    this.cache.clear();
  }

  /** Cached: classification runs for every navigation and tracker tick. */
  classify(host: string): Classification {
    const hit = this.cache.get(host);
    if (hit) return hit;
    const result = this.classifyUncached(host);
    if (this.cache.size >= 5000) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(host, result);
    return result;
  }

  private classifyUncached(host: string): Classification {
    if (!host) return { category: 'other', source: 'default' };
    const candidates = candidateHosts(host);
    for (const h of candidates) {
      const o = this.overrides.get(h);
      if (o) return { category: o, source: 'user' };
    }
    for (const h of candidates) {
      const c = this.db.get(h);
      if (c) return { category: c, source: 'database' };
      const e = this.external?.(h);
      if (e) return { category: e, source: 'list' };
    }
    const signal = this.pageSignals.get(registrableDomain(host));
    if (signal) return { category: signal, source: 'page' };
    // Academic second-level domains: *.edu, *.edu.in, *.ac.uk, *.ac.in, ...
    if (/\.(edu|ac\.[a-z]{2}|edu\.[a-z]{2})$/.test(host)) return { category: 'education', source: 'keyword' };
    // Keywords run on the registrable domain's label part only, so a
    // subdomain like "sex-ed.university.edu" isn't flagged by a parent rule.
    const label = registrableDomain(host).split('.')[0] ?? '';
    for (const [category, re] of this.keywords) {
      if (re.test(label)) return { category, source: 'keyword' };
    }
    return { category: 'other', source: 'default' };
  }
}

/** Page-level signals extracted from a loaded page's title and meta tags. */
export function classifyPageSignals(title: string, rating: string | null): CategoryKey | null {
  // The RTA label (Restricted To Adults) is a voluntary self-label used widely
  // by adult sites: <meta name="rating" content="RTA-5042-1996-1400-1577-RTA">.
  if (rating && /RTA-5042-1996-1400-1577-RTA|^adult$|^mature$/i.test(rating.trim())) return 'adult';
  if (/\b(porn|xxx|hentai|nsfw)\b/i.test(title)) return 'adult';
  return null;
}

export function parseOverrides(rows: { host: string; category: string }[]): Map<string, CategoryKey> {
  const m = new Map<string, CategoryKey>();
  for (const r of rows) if (isCategoryKey(r.category)) m.set(r.host, r.category);
  return m;
}
