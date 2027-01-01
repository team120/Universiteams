import { setTimeout as sleep } from 'node:timers/promises';

export interface PageFetcher {
  text(url: string): Promise<string>;
  bytes(url: string): Promise<ArrayBuffer>;
}

export const PAGE_FETCHER = Symbol('PAGE_FETCHER');

export interface PoliteFetcherOptions {
  // Pause between two requests to the same host. FRSN's server refuses connections when
  // requests come in a burst
  pauseMs: number;
  attempts: number;
  timeoutMs: number;
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<unknown>;
  warn: (message: string) => void;
}

const maxRedirects = 5;
const siteOf = (url: URL) => url.hostname.replace(/^www\./, '');

// A redirect is only followed within the site that was asked, over HTTPS: the pages read are
// not ours, and must not be able to send a request anywhere else, e.g. into our own network
export const redirectTarget = (from: string, location: string | null) => {
  if (!location) throw new Error(`Redirect without a location from ${from}`);
  const target = new URL(location, from);
  if (target.protocol !== 'https:' || siteOf(target) !== siteOf(new URL(from)))
    throw new Error(`Redirect from ${from} to another site: ${target}`);
  return target.toString();
};

const defaults: PoliteFetcherOptions = {
  pauseMs: 4000,
  attempts: 5,
  timeoutMs: 60_000,
  fetch: (input, init) => fetch(input, init),
  sleep,
  warn: (message) => console.warn(message),
};

// Reads pages slowly: one request at a time per host with a pause in between, and retries
// with longer pauses
export class PoliteHttpFetcher implements PageFetcher {
  private readonly options: PoliteFetcherOptions;
  private readonly hostsRead = new Set<string>();

  constructor(options: Partial<PoliteFetcherOptions> = {}) {
    this.options = { ...defaults, ...options };
  }

  async text(url: string) {
    return (await this.download(url)).text();
  }

  async bytes(url: string) {
    return (await this.download(url)).arrayBuffer();
  }

  private async download(url: string): Promise<Response> {
    const { pauseMs, attempts, timeoutMs, fetch, sleep, warn } = this.options;
    const { host } = new URL(url);
    if (this.hostsRead.has(host)) await sleep(pauseMs);
    this.hostsRead.add(host);
    for (let attempt = 1; ; attempt++) {
      try {
        let response: Response;
        let target = url;
        for (let redirects = 0; ; redirects++) {
          response = await fetch(target, {
            headers: {
              'User-Agent':
                'UniversiteamsCatalog/1.0 (+https://www.universiteams.com)',
            },
            redirect: 'manual',
            signal: AbortSignal.timeout(timeoutMs),
          });
          if (response.status < 300 || response.status >= 400) break;
          if (redirects === maxRedirects) throw new Error('Too many redirects');
          target = redirectTarget(target, response.headers.get('location'));
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response;
      } catch (error) {
        if (attempt === attempts) {
          throw new Error(`Could not read ${url}: ${error}`);
        }
        warn(`Retrying ${url}: ${error}`);
        await sleep(pauseMs * 2 ** attempt);
      }
    }
  }
}
