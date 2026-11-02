import { describe, expect, it } from 'vitest';
import { route } from '../src/routes';

const r = (path: string) => route(new URL(`https://www.tasteray.com${path}`));

describe('route', () => {
  it('sends the index to its canonical trailing-slash URL and keeps the query', () => {
    expect(r('/articles')).toEqual({ kind: 'redirect', location: 'https://www.tasteray.com/articles/' });
    expect(r('/articles?page=2')).toEqual({ kind: 'redirect', location: 'https://www.tasteray.com/articles/?page=2' });
  });

  it('strips trailing slashes from every other page', () => {
    expect(r('/articles/movies-similar-to-apocalypto/')).toEqual({ kind: 'redirect', location: 'https://www.tasteray.com/articles/movies-similar-to-apocalypto' });
    expect(r('/articles/a-z/m//?x=1')).toEqual({ kind: 'redirect', location: 'https://www.tasteray.com/articles/a-z/m?x=1' });
  });

  it('maps pages to the tenant and assets to the origin root', () => {
    expect(r('/articles/')).toEqual({ kind: 'proxy', originUrl: 'https://landing-farm.wondelai.workers.dev/tasteray.com/', asset: null });
    expect(r('/articles/about')).toEqual({ kind: 'proxy', originUrl: 'https://landing-farm.wondelai.workers.dev/tasteray.com/about', asset: null });
    expect(r('/articles/_astro/page.DHf85uEI.js')).toEqual({ kind: 'proxy', originUrl: 'https://landing-farm.wondelai.workers.dev/_astro/page.DHf85uEI.js', asset: 'hashed' });
    expect(r('/articles/css/sites/tasteray.com.css')).toEqual({ kind: 'proxy', originUrl: 'https://landing-farm.wondelai.workers.dev/css/sites/tasteray.com.css', asset: 'css' });
    expect(r('/articles/fonts/figtree-latin.woff2')).toEqual({ kind: 'proxy', originUrl: 'https://landing-farm.wondelai.workers.dev/fonts/figtree-latin.woff2', asset: 'font' });
    expect(r('/articles/favicon.svg')).toEqual({ kind: 'proxy', originUrl: 'https://landing-farm.wondelai.workers.dev/favicon.svg', asset: 'static' });
  });

  it('does not redirect asset paths that end in a slash-free file', () => {
    expect(r('/articles/_astro/page.DHf85uEI.js').kind).toBe('proxy');
  });

  it('drops tracking parameters from the origin URL only', () => {
    expect(r('/articles/about?utm_source=x&fbclid=1&q=a%20b')).toEqual({
      kind: 'proxy',
      originUrl: 'https://landing-farm.wondelai.workers.dev/tasteray.com/about?q=a+b',
      asset: null,
    });
    expect(r('/articles/about?utm_source=x')).toMatchObject({ originUrl: 'https://landing-farm.wondelai.workers.dev/tasteray.com/about' });
  });

  it('rejects paths that merely start with the word articles', () => {
    expect(r('/articlesfoo')).toEqual({ kind: 'not-found' });
    expect(r('/')).toEqual({ kind: 'not-found' });
    expect(r('/pricing')).toEqual({ kind: 'not-found' });
  });
});
