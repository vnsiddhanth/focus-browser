// Builds data/generated/domains.db from the UT1 category lists
// (Université Toulouse Capitole, https://dsi.ut-capitole.fr/blacklists/),
// licensed CC BY-SA 4.0. The generated database is an adaptation of that data
// and is distributed under the same licence (see data/generated/NOTICE.txt).
//
//   node scripts/build-domain-db.mjs <path to extracted "blacklists" folder>
//
// Input files are treated as untrusted data: every line is validated, and
// nothing in them is executed.
import { createReadStream, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';

const src = process.argv[2];
if (!src || !existsSync(join(src, 'adult', 'domains'))) {
  console.error('Usage: node scripts/build-domain-db.mjs <extracted UT1 "blacklists" folder>');
  process.exit(2);
}

// UT1 category -> Focus Browser category. Order matters: a domain listed in
// several categories keeps the first (most restrictive) one.
// Deliberately NOT imported: mixed_adult (mainstream sites with some adult
// content), lingerie, sexual_education (must never be treated as adult),
// malware/phishing/etc. (no matching category yet), jobsearch, cooking.
const MAPPING = [
  ['adult', 'adult'],
  ['gambling', 'gambling'],
  ['arjel', 'gambling'],
  ['dating', 'dating'],
  ['drogue', 'drugs'],
  ['agressif', 'violence'],
  ['social_networks', 'social'],
  ['games', 'gaming'],
  ['audio-video', 'video'],
  ['manga', 'entertainment'],
  ['celebrity', 'entertainment'],
  ['radio', 'entertainment'],
  ['sports', 'entertainment'],
  ['shopping', 'shopping'],
  ['press', 'news'],
  ['bank', 'finance'],
  ['financial', 'finance'],
  ['bitcoin', 'finance'],
  ['chat', 'communication'],
  ['webmail', 'communication'],
  ['educational_games', 'education'],
  ['ai', 'productivity'],
  ['translation', 'productivity'],
];

// Stored as small ints; the list itself is saved in meta.categories.
const CATEGORY_KEYS = ['social', 'entertainment', 'video', 'education', 'productivity', 'development', 'shopping',
  'communication', 'news', 'gaming', 'finance', 'adult', 'gambling', 'dating', 'drugs', 'violence', 'other'];

const HOST_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/;

const outDir = resolve('data', 'generated');
mkdirSync(outDir, { recursive: true });
const dbPath = join(outDir, 'domains.db');
rmSync(dbPath, { force: true });
const db = new DatabaseSync(dbPath);
db.exec(`
  PRAGMA journal_mode = OFF; PRAGMA synchronous = OFF; PRAGMA page_size = 4096;
  CREATE TABLE domain (host TEXT PRIMARY KEY, category INTEGER NOT NULL) WITHOUT ROWID;
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
const insert = db.prepare('INSERT OR IGNORE INTO domain (host, category) VALUES (?, ?)');

const counts = {};
let rejected = 0;
const started = Date.now();
db.exec('BEGIN');
for (const [ut1, ours] of MAPPING) {
  const file = join(src, ut1, 'domains');
  if (!existsSync(file)) { console.warn(`missing ${ut1}`); continue; }
  const cat = CATEGORY_KEYS.indexOf(ours);
  let added = 0;
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const raw of rl) {
    const host = raw.trim().toLowerCase().replace(/^\*\./, '').replace(/\.$/, '');
    if (!host || host.startsWith('#')) continue;
    if (!HOST_RE.test(host)) { rejected++; continue; }
    if (Number(insert.run(host, cat).changes) > 0) added++;
  }
  counts[`${ut1} -> ${ours}`] = added;
  console.log(`${ut1.padEnd(18)} -> ${ours.padEnd(14)} ${added.toLocaleString()}`);
}
const total = Object.values(counts).reduce((a, b) => a + b, 0);
const meta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)');
meta.run('source', 'UT1 blacklists, Université Toulouse Capitole (https://dsi.ut-capitole.fr/blacklists/)');
meta.run('license', 'CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/)');
meta.run('built_at', new Date().toISOString());
meta.run('total', String(total));
meta.run('counts', JSON.stringify(counts));
// The app maps stored integers back to names using this list, not a code constant.
meta.run('categories', JSON.stringify(CATEGORY_KEYS));
db.exec('COMMIT');
db.exec('VACUUM');
db.close();

writeFileSync(join(outDir, 'NOTICE.txt'), [
  'Focus Browser domain category database (domains.db)',
  '',
  'Contains data adapted from the UT1 blacklists by Fabrice Prigent,',
  'Université Toulouse Capitole: https://dsi.ut-capitole.fr/blacklists/',
  'Licensed under Creative Commons Attribution-ShareAlike 4.0 International',
  '(CC BY-SA 4.0): https://creativecommons.org/licenses/by-sa/4.0/',
  '',
  'Changes: selected categories only, mapped to Focus Browser categories,',
  'hostnames validated and lower-cased, stored as an SQLite table.',
  'This database is distributed under the same licence (CC BY-SA 4.0).',
  '',
  `Built ${new Date().toISOString()}; ${total} domains.`,
].join('\n'));

console.log(`\n${total.toLocaleString()} domains, ${rejected.toLocaleString()} invalid lines skipped, ` +
  `${(statSync(dbPath).size / 1e6).toFixed(1)} MB, ${((Date.now() - started) / 1000).toFixed(1)} s`);
