/** Asks an exchange something over HTTP, and says in plain words why it did not work. */

const TIMEOUT = 15_000;
/** Exchanges count requests, mostly per minute, so a refused one is worth repeating for about that long. */
const WAITS_WHEN_REFUSED = [2_000, 5_000, 15_000, 30_000];
/** What exchanges answer to visitors from places that they do not serve. */
const NOT_HERE = [403, 451];

export class FeedError extends Error {}

export interface Question {
  /** The name of the exchange, for the reader of an error. */
  name: string;
  url: string;
  body?: object;
  signal?: AbortSignal;
}

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

async function askOnce({ name, url, body, signal }: Question): Promise<Response> {
  const timeout = AbortSignal.timeout(TIMEOUT);
  try {
    return await fetch(url, {
      ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new FeedError(timeout.aborted ? `${name} took too long to answer.` : `Could not reach ${name}.`);
  }
}

export async function ask<T>(question: Question): Promise<T> {
  const { name, signal } = question;
  for (let attempt = 0; ; attempt++) {
    const response = await askOnce(question);
    if (response.ok) return (await response.json()) as T;
    if (NOT_HERE.includes(response.status))
      throw new FeedError(
        `${name} refuses your connection (HTTP ${response.status}). Exchanges do that in some countries.`,
      );
    if (response.status !== 429) throw new FeedError(`${name} answered with an error (HTTP ${response.status}).`);
    const pause = WAITS_WHEN_REFUSED[attempt];
    if (pause === undefined) throw new FeedError(`${name} refuses more requests for now. Try again in a minute.`);
    await wait(pause, signal);
  }
}
