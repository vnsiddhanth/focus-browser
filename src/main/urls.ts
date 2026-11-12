import type { GeneralSettings } from '../shared/model';

export const INTERNAL_ORIGIN = 'focus://app';
export const APP_PAGE = `${INTERNAL_ORIGIN}/app.html`;
export const CHROME_PAGE = `${INTERNAL_ORIGIN}/chrome.html`;

export const internalUrl = (route: string, params?: Record<string, string>) => {
  const q = params ? `?${new URLSearchParams(params).toString()}` : '';
  return `${APP_PAGE}#/${route}${q}`;
};

export const NEW_TAB_URL = internalUrl('newtab');

export function isInternalUrl(url: string): boolean {
  return url.startsWith(`${INTERNAL_ORIGIN}/`);
}

const SEARCH: Record<GeneralSettings['searchEngine'], string> = {
  duckduckgo: 'https://duckduckgo.com/?q=',
  google: 'https://www.google.com/search?q=',
  bing: 'https://www.bing.com/search?q=',
  brave: 'https://search.brave.com/search?q=',
};

/** Friendly aliases typed into the address bar. */
const ALIASES: Record<string, string> = {
  'focus://dashboard': internalUrl('dashboard'),
  'focus://settings': internalUrl('settings'),
  'focus://history': internalUrl('history'),
  'focus://bookmarks': internalUrl('bookmarks'),
  'focus://downloads': internalUrl('downloads'),
  'focus://newtab': NEW_TAB_URL,
};

/**
 * Turns address-bar input into a URL: explicit URLs, bare hosts (with a dot or
 * localhost[:port]) and IPs are navigated to; anything else is searched.
 */
export function resolveInput(input: string, engine: GeneralSettings['searchEngine']): string {
  const text = input.trim();
  if (!text) return NEW_TAB_URL;
  const alias = ALIASES[text.toLowerCase()];
  if (alias) return alias;
  if (/^(https?|focus|file):/i.test(text)) {
    if (/^focus:/i.test(text) && !isInternalUrl(text)) return NEW_TAB_URL;
    return text;
  }
  if (/^about:blank$/i.test(text)) return text;
  const hasSpace = /\s/.test(text);
  const hostLike = /^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/.*)?$/i.test(text) ||
    /^localhost(:\d+)?(\/.*)?$/i.test(text) ||
    /^\d{1,3}(\.\d{1,3}){3}(:\d+)?(\/.*)?$/.test(text);
  if (!hasSpace && hostLike) {
    const isLocal = /^(localhost|127\.|\d{1,3}(\.\d{1,3}){3})/.test(text);
    return `${isLocal ? 'http' : 'https'}://${text}`;
  }
  return SEARCH[engine] + encodeURIComponent(text);
}

/** SafeSearch enforcement by URL rewriting. Returns null if no change is needed. */
export function enforceSafeSearch(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const host = u.hostname;
  const set = (k: string, v: string) => {
    if (u.searchParams.get(k) === v) return null;
    u.searchParams.set(k, v);
    return u.toString();
  };
  if (/(^|\.)google\.[a-z.]+$/.test(host) && (u.pathname === '/search' || u.pathname === '/images')) return set('safe', 'active');
  if (/(^|\.)bing\.com$/.test(host) && /^\/(search|images|videos)/.test(u.pathname)) return set('adlt', 'strict');
  if (/(^|\.)duckduckgo\.com$/.test(host) && u.searchParams.has('q')) return set('kp', '1');
  if (/(^|\.)search\.brave\.com$/.test(host) && u.pathname.startsWith('/search')) return set('safesearch', 'strict');
  return null;
}
