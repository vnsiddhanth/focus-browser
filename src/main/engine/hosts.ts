import { getDomain } from 'tldts';

/**
 * Canonical host for rule matching: lowercase punycode host (WHATWG URL),
 * trailing dots removed. Returns '' for URLs without an http(s) host.
 */
export function normalizeHost(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return '';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
  return parsed.hostname.replace(/\.+$/, '').toLowerCase();
}

/**
 * Normalizes user input like "https://www.Instagram.com/foo" or "instagram.com"
 * into a bare host. Returns '' if it isn't a plausible host.
 */
export function normalizeUserDomain(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
  const host = normalizeHost(withScheme);
  if (!host || !host.includes('.')) return '';
  return host.replace(/^www\./, '');
}

/** Registrable domain (eTLD+1, private registries included), or the host itself. */
export function registrableDomain(host: string): string {
  if (!host) return '';
  return getDomain(host, { allowPrivateDomains: true }) ?? host;
}

/**
 * Hosts a rule may be keyed on, most specific first, down to the registrable
 * domain: "a.b.example.co.uk" -> [a.b.example.co.uk, b.example.co.uk, example.co.uk].
 */
export function candidateHosts(host: string): string[] {
  if (!host) return [];
  const out = [host];
  const reg = registrableDomain(host);
  if (!reg || reg.length >= host.length || !host.endsWith(`.${reg}`)) return out;
  let rest = host;
  while (rest.length > reg.length) {
    const dot = rest.indexOf('.');
    if (dot < 0) break;
    rest = rest.slice(dot + 1);
    out.push(rest);
  }
  return out;
}

/** True if `host` is `domain` or one of its subdomains. */
export function hostMatches(host: string, domain: string): boolean {
  return candidateHosts(host).includes(domain) || host === domain;
}

/** Host used as the key in usage reports: registrable domain, "www." dropped. */
export function reportingHost(host: string): string {
  return registrableDomain(host).replace(/^www\./, '');
}
