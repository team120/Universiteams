import { PoliteHttpFetcher } from './page-fetcher';

const ok = (body: string) => new Response(body, { status: 200 });

describe('PoliteHttpFetcher', () => {
  const setup = (responses: (Response | Error)[]) => {
    const fetch = jest.fn(async () => {
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    });
    const sleep = jest.fn(async () => undefined);
    const fetcher = new PoliteHttpFetcher({
      fetch,
      sleep,
      warn: () => undefined,
      pauseMs: 4000,
      attempts: 3,
    });
    return { fetch, sleep, fetcher };
  };

  it('should pause between requests to the same host only', async () => {
    const { sleep, fetcher } = setup([ok('a'), ok('b'), ok('c')]);

    expect(await fetcher.text('https://frsn/list')).toBe('a');
    expect(sleep).not.toHaveBeenCalled();

    await fetcher.text('https://utn/table');
    expect(sleep).not.toHaveBeenCalled();

    await fetcher.bytes('https://frsn/01.pdf');
    expect(sleep.mock.calls).toEqual([[4000]]);
  });

  it('should retry with longer pauses, then read the page', async () => {
    const { fetch, sleep, fetcher } = setup([
      new Error('ECONNREFUSED'),
      new Response('', { status: 503 }),
      ok('page'),
    ]);

    expect(await fetcher.text('https://frsn/list')).toBe('page');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[8000], [16000]]);
  });

  it('should fail after the last attempt', async () => {
    const { fetch, fetcher } = setup([
      new Error('ECONNREFUSED'),
      new Error('ECONNREFUSED'),
      new Error('ECONNREFUSED'),
    ]);

    await expect(fetcher.text('https://frsn/list')).rejects.toThrow(
      'Could not read https://frsn/list',
    );
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
