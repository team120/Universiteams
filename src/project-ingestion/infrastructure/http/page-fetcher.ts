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
        const response = await fetch(url, {
          headers: {
            'User-Agent':
              'UniversiteamsCatalog/1.0 (+https://www.universiteams.com)',
          },
          signal: AbortSignal.timeout(timeoutMs),
        });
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
