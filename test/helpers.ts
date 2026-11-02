import { vi } from 'vitest';
import worker from '../src/index';

export interface OriginCall {
  url: string;
  headers: Headers;
  init: RequestInit & { cf?: Record<string, unknown> };
}

/** Replaces the outbound fetch with a fake origin. Returns the recorded calls. */
export function fakeOrigin(respond: (url: string) => Response): OriginCall[] {
  const calls: OriginCall[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    calls.push({ url, headers: new Headers(init?.headers), init: (init ?? {}) as OriginCall['init'] });
    return respond(url);
  });
  return calls;
}

export function get(path: string, headers: Record<string, string> = {}, method = 'GET'): Promise<Response> {
  return worker.fetch(new Request(`https://www.tasteray.com${path}`, { method, headers }));
}

export const html = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, { headers: { 'content-type': 'text/html', ...headers } });
