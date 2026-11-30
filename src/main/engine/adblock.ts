import { candidateHosts, normalizeHost } from './hosts';

export interface AdHostData {
  version: number;
  hosts: string[];
}

/**
 * Blocks requests to known advertising and tracking hosts (and their
 * subdomains). Pages stay usable; they just skip the ad and tracker downloads,
 * which are often a large share of a page's bytes. Optional extra lookup: the
 * UT1 "publicite" list in domains.db.
 *
 * Main-frame navigations are never blocked here, so a link to an ad network's
 * own site still opens; only resources pulled in by pages are skipped.
 */
export class AdBlocker {
  private readonly hosts = new Set<string>();

  constructor(data: AdHostData, private readonly extra: ((host: string) => boolean) | null = null) {
    for (const h of data.hosts) {
      const host = h.trim().toLowerCase();
      if (/^[a-z0-9.-]+\.[a-z0-9-]+$/.test(host)) this.hosts.add(host);
    }
  }

  get size(): number {
    return this.hosts.size;
  }

  isAdHost(host: string): boolean {
    for (const h of candidateHosts(host)) {
      if (this.hosts.has(h)) return true;
      if (this.extra?.(h)) return true;
    }
    return false;
  }

  /** True if a sub-resource request to `url` should be skipped. */
  shouldBlock(url: string, resourceType: string): boolean {
    if (resourceType === 'mainFrame') return false;
    const host = normalizeHost(url);
    return !!host && this.isAdHost(host);
  }
}

/** Resource types Data Saver skips. Web fonts fall back to system fonts. */
export function dataSaverSkips(resourceType: string): boolean {
  return resourceType === 'font';
}

/**
 * Connections slow enough that Data Saver turns itself on in "auto" mode.
 * Values are the Network Information API's effectiveType.
 */
export function isSlowConnection(effectiveType: unknown, saveData: unknown): boolean {
  return saveData === true || effectiveType === 'slow-2g' || effectiveType === '2g' || effectiveType === '3g';
}
