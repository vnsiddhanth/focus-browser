import type { CategoryKey } from '../../shared/model';

/**
 * Page-level ("dynamic") classification.
 *
 * The domain list says what a *site* usually is: youtube.com is video, reddit.com
 * is social. That's wrong for a physics lecture on YouTube or a programming
 * thread on Reddit. For sites whose content varies (video, social and
 * entertainment platforms) and for sites the list doesn't know ("other"), we
 * look at what's on the page and decide per page.
 *
 * Signals, strongest first:
 *   1. The user's own rule for this creator/channel (learned from a correction).
 *   2. The platform's own category label (e.g. YouTube's "Education" genre).
 *   3. Weighted keyword scoring over the title, channel, headings,
 *      description, keywords and search query.
 * If nothing is confident, the domain category stands.
 *
 * Everything runs locally on text the page already shows. Nothing is sent
 * anywhere, and safety categories (adult etc.) are never produced or relaxed
 * here; content safety has its own checks.
 */

export interface PageSignals {
  url: string;
  title: string;
  description: string;
  keywords: string;
  headings: string;
  /** Creator/channel/author name on platforms that have one (YouTube, Twitch, Medium…). */
  channel: string | null;
  /** The platform's own category label, already checked to belong to this page. */
  genre: string | null;
}

export interface PageVerdict {
  category: CategoryKey;
  /** 0–1. Learned rules and platform labels are 1 and 0.9; keyword scores vary. */
  confidence: number;
  /** Short, human-readable: "your rule for Physics Wallah", "YouTube category: Education", "page text: lecture, physics". */
  reason: string;
  /** Key under which a correction for this page's creator would be stored, if it has one. */
  creatorKey: string | null;
}

/** Domain categories whose pages are worth classifying individually. */
const MIXED: ReadonlySet<CategoryKey> = new Set<CategoryKey>(['video', 'social', 'entertainment', 'other']);

export function isContentClassifiable(domainCategory: CategoryKey, domainIsUserChoice: boolean): boolean {
  return !domainIsUserChoice && MIXED.has(domainCategory);
}

/** Categories a page can be put in by content (never the safety ones). */
export const PAGE_CATEGORIES: readonly CategoryKey[] = [
  'education', 'development', 'productivity', 'news', 'finance', 'communication', 'shopping', 'gaming', 'entertainment', 'video', 'social', 'other',
];

/** YouTube's category labels (and similar platform genres) mapped to ours. */
const GENRES: Record<string, CategoryKey> = {
  'education': 'education',
  'science & technology': 'education',
  'news & politics': 'news',
  'howto & style': 'other',
  'nonprofits & activism': 'other',
  'gaming': 'gaming',
  'music': 'entertainment',
  'entertainment': 'entertainment',
  'comedy': 'entertainment',
  'film & animation': 'entertainment',
  'people & blogs': 'entertainment',
  'sports': 'entertainment',
  'pets & animals': 'entertainment',
  'travel & events': 'entertainment',
  'autos & vehicles': 'entertainment',
  'shows': 'entertainment',
  'trailers': 'entertainment',
};

// Terms are matched as whole words or phrases in lower-cased text. Weight 2 =
// strongly indicative on its own; 1 = supporting evidence.
const LEXICON: Partial<Record<CategoryKey, Record<string, number>>> = {
  education: {
    lecture: 2, lectures: 2, lec: 1, 'one shot': 2, chapter: 1, syllabus: 2, ncert: 2, cbse: 2, icse: 2, jee: 2, 'jee mains': 2, 'jee advanced': 2,
    neet: 2, upsc: 2, gate: 1, ssc: 1, 'board exam': 2, boards: 1, 'class 9': 2, 'class 10': 2, 'class 11': 2, 'class 12': 2, pyq: 2, pyqs: 2,
    'previous year questions': 2, 'mock test': 2, revision: 1, 'full course': 2, course: 1, tutorial: 1, lesson: 2, lessons: 2, exam: 1, exams: 1,
    study: 1, notes: 1, 'study with me': 2, explained: 1, concept: 1, concepts: 1, derivation: 2, theorem: 2, 'crash course': 2, semester: 2,
    university: 1, professor: 1, nptel: 2, physics: 2, chemistry: 2, biology: 2, maths: 2, mathematics: 2, math: 1, calculus: 2, algebra: 2,
    trigonometry: 2, geometry: 1, statistics: 1, organic: 1, inorganic: 1, thermodynamics: 2, kinematics: 2, electrostatics: 2, optics: 1,
    'organic chemistry': 2, economics: 1, history: 1, geography: 1, grammar: 1, vocabulary: 1, 'physics wallah': 2, 'khan academy': 2,
    unacademy: 2, vedantu: 2, 'previous year': 1, solutions: 1, 'solved examples': 2, homework: 2, assignment: 1, 'learn english': 2,
  },
  development: {
    programming: 2, coding: 2, javascript: 2, typescript: 2, python: 2, java: 1, 'c++': 2, golang: 2, rust: 1, react: 1, 'node.js': 2, nodejs: 2,
    dsa: 2, 'data structures': 2, algorithms: 2, algorithm: 1, leetcode: 2, codeforces: 2, 'system design': 2, docker: 2, kubernetes: 2, git: 1,
    github: 1, api: 1, sql: 2, database: 1, 'machine learning': 2, 'deep learning': 2, 'web development': 2, frontend: 2, backend: 2,
    'full stack': 2, devops: 2, linux: 1, 'coding interview': 2, debugging: 2, compiler: 1, 'stack overflow': 2, framework: 1,
  },
  productivity: {
    productivity: 2, excel: 2, spreadsheet: 2, notion: 1, powerpoint: 2, presentation: 1, resume: 2, 'cover letter': 2, interview: 1,
    'time management': 2, 'how to focus': 2, meeting: 1, 'project management': 2, documentation: 1,
  },
  news: {
    news: 2, 'breaking news': 2, headlines: 2, 'live updates': 2, election: 1, elections: 1, parliament: 1, 'lok sabha': 2, budget: 1,
    'press conference': 2, bulletin: 2, 'prime time': 1,
  },
  finance: {
    'stock market': 2, stocks: 1, investing: 2, investment: 1, 'mutual fund': 2, 'mutual funds': 2, sip: 1, nifty: 2, sensex: 2,
    'personal finance': 2, 'income tax': 2, tax: 1, trading: 1, ipo: 2, crypto: 1,
  },
  gaming: {
    gameplay: 2, "let's play": 2, walkthrough: 2, gaming: 2, minecraft: 2, gta: 2, 'gta 5': 2, bgmi: 2, 'free fire': 2, valorant: 2, fortnite: 2,
    pubg: 2, 'call of duty': 2, roblox: 2, speedrun: 2, 'live stream': 1, 'rank push': 2, esports: 2,
  },
  entertainment: {
    funny: 2, comedy: 2, prank: 2, pranks: 2, vlog: 2, vlogs: 2, reaction: 2, reacts: 2, meme: 2, memes: 2, roast: 2, trailer: 2, teaser: 1,
    'music video': 2, song: 1, songs: 1, lyrics: 2, 'full movie': 2, movie: 1, 'web series': 2, episode: 1, 'bigg boss': 2, 'shark tank': 1,
    challenge: 1, dance: 1, shorts: 1, reels: 2, highlights: 1, 'cricket highlights': 2, ipl: 1, celebrity: 2, gossip: 2, 'try not to laugh': 2,
    unboxing: 1, asmr: 2, mukbang: 2, standup: 2, 'stand up comedy': 2, sketch: 1, podcast: 1,
  },
  shopping: {
    'buy now': 2, 'add to cart': 2, price: 1, sale: 1, deal: 1, deals: 1, discount: 1, offer: 1, 'best price': 2,
  },
};

const FIELD_WEIGHT = { title: 3, channel: 2, headings: 2, query: 2, description: 1, keywords: 1 } as const;
const LEARNED_CONFIDENCE = 1;
const GENRE_CONFIDENCE = 0.9;
/** A keyword verdict needs at least this much evidence and this share of all evidence. */
const MIN_SCORE = 6;
const MIN_SHARE = 0.6;

function normalize(text: string): string {
  return ` ${text.toLowerCase()
    .replace(/[^\p{L}\p{N}+#.'&]+/gu, ' ')
    .replace(/\.(?![\p{L}\p{N}])|(?<![\p{L}\p{N}])\./gu, ' ') // keep "node.js", drop sentence full stops
    .replace(/\s+/g, ' ').trim()} `;
}

function hasTerm(text: string, term: string): boolean {
  return text.includes(` ${term} `);
}

/** The search terms in a search or results URL (Google, Bing, DuckDuckGo, YouTube, Brave…). */
export function searchQuery(url: string): string {
  try {
    const u = new URL(url);
    return u.searchParams.get('q') ?? u.searchParams.get('search_query') ?? u.searchParams.get('query') ?? u.searchParams.get('p') ?? '';
  } catch {
    return '';
  }
}

/** "youtube.com|physics wallah": a creator on a given platform. */
export function makeCreatorKey(platformHost: string, channel: string | null): string | null {
  // Ignore spacing and punctuation: YouTube shows "Physics Wallah" on videos and "@PhysicsWallah" in the URL.
  const name = channel?.toLowerCase().replace(/^@/, '').replace(/[^\p{L}\p{N}]+/gu, '');
  return name ? `${platformHost}|${name.slice(0, 100)}` : null;
}

/** Keyword scores per category, highest first. Exposed for tests. */
export function scoreText(s: PageSignals): { category: CategoryKey; score: number; terms: string[] }[] {
  const fields: [keyof typeof FIELD_WEIGHT, string][] = [
    ['title', s.title], ['channel', s.channel ?? ''], ['headings', s.headings], ['query', searchQuery(s.url)],
    ['description', s.description.slice(0, 600)], ['keywords', s.keywords.slice(0, 300)],
  ];
  const texts = fields.map(([f, t]) => [f, normalize(t)] as const);
  const out: { category: CategoryKey; score: number; terms: string[] }[] = [];
  for (const [category, terms] of Object.entries(LEXICON) as [CategoryKey, Record<string, number>][]) {
    let score = 0;
    const hit = new Set<string>();
    for (const [term, weight] of Object.entries(terms)) {
      for (const [field, text] of texts) {
        if (hasTerm(text, term)) {
          score += weight * FIELD_WEIGHT[field];
          hit.add(term);
        }
      }
    }
    if (score > 0) out.push({ category, score, terms: [...hit] });
  }
  return out.sort((a, b) => b.score - a.score);
}

/**
 * Classifies one page. Returns null when there's no confident answer, in which
 * case the caller keeps the domain's category.
 */
export function classifyPage(s: PageSignals, platformHost: string, learned: ReadonlyMap<string, CategoryKey>): PageVerdict | null {
  const creatorKey = makeCreatorKey(platformHost, s.channel);

  if (creatorKey) {
    const rule = learned.get(creatorKey);
    if (rule) return { category: rule, confidence: LEARNED_CONFIDENCE, reason: `your rule for ${s.channel!.trim()}`, creatorKey };
  }

  const genre = s.genre ? GENRES[s.genre.trim().toLowerCase()] : undefined;
  const scores = scoreText(s);
  const total = scores.reduce((n, x) => n + x.score, 0);
  const top = scores[0];

  // A platform label is strong, but clear page text that disagrees wins
  // (creators often pick a generic genre such as "People & Blogs").
  if (genre && genre !== 'other') {
    const overruled = top && top.category !== genre && top.score >= MIN_SCORE * 2 && top.score / total >= MIN_SHARE;
    if (!overruled) return { category: genre, confidence: GENRE_CONFIDENCE, reason: `${platformLabel(platformHost)} category: ${s.genre!.trim()}`, creatorKey };
  }

  if (!top || top.score < MIN_SCORE) return null;
  let pick = top;
  let share = top.score / total;
  if (share < MIN_SHARE) {
    // No single winner, but the evidence may still agree on the kind of page:
    // "Python full course" is both development and education, and either way
    // it's productive. Pick the most specific category in the agreeing group.
    const group = GROUPS.find((g) => scores.filter((x) => g.includes(x.category)).reduce((n, x) => n + x.score, 0) / total >= MIN_SHARE);
    if (!group) return null;
    const inGroup = scores.filter((x) => group.includes(x.category));
    pick = inGroup.sort((a, b) => b.score - a.score || group.indexOf(a.category) - group.indexOf(b.category))[0]!;
    share = inGroup.reduce((n, x) => n + x.score, 0) / total;
  }
  const confidence = Math.min(0.85, 0.5 + (share - MIN_SHARE) + Math.min(0.2, pick.score / 100));
  return { category: pick.category, confidence: Math.round(confidence * 100) / 100, reason: `page text: ${pick.terms.slice(0, 3).join(', ')}`, creatorKey };
}

/** Categories that mean the same thing for the user, most specific first. */
const GROUPS: CategoryKey[][] = [
  ['development', 'productivity', 'education', 'finance', 'news'],
  ['gaming', 'entertainment'],
];

function platformLabel(host: string): string {
  if (host.endsWith('youtube.com')) return 'YouTube';
  return host;
}
