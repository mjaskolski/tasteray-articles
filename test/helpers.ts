import { vi } from 'vitest';
import worker from '../src/index';

export interface OriginCall {
  url: string;
  headers: Headers;
  init: RequestInit;
}

/** Replaces the outbound fetch with a fake origin. Returns the recorded calls. */
export function fakeOrigin(respond: (url: string) => Response): Array<OriginCall> {
  const calls: Array<OriginCall> = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : 'url' in input ? input.url : input.href;
    calls.push({ url, headers: new Headers(init?.headers), init: (init ?? {}) });
    return respond(url);
  });
  return calls;
}

export function get(path: string, headers: Record<string, string> = {}, method = 'GET'): Promise<Response> {
  return worker.fetch(new Request(`https://www.tasteray.com${path}`, { method, headers }));
}

export const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { headers: { 'content-type': 'text/html', ...headers } });
