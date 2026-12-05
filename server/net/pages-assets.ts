import { join } from 'node:path';
import { ASSET_BUILD_FILE, ASSET_CDN_META } from '../../shared/build-assets.ts';

export interface PagesAssets {
  getBase(): Promise<string | null>;
  worker(name: string): Promise<Response | null>;
}

async function readBuildId(path: string): Promise<string | null> {
  const id = await Bun.file(path)
    .text()
    .then(
      (text) => text.trim(),
      () => null,
    );
  return id && /^[a-f0-9]{64}$/.test(id) ? id : null;
}

async function findPublishedBuild(url: string, id: string): Promise<string | null> {
  try {
    const response = await fetch(url + ASSET_BUILD_FILE, {
      redirect: 'error',
      signal: AbortSignal.timeout(800),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return null;
    }
    return (await response.text()).trim() === id ? url : null;
  } catch {
    return null;
  }
}

export function createPagesAssets(staticDir: string, pagesUrl: string): PagesAssets {
  let cached: { id: string; until: number; lookup: Promise<string | null> } | undefined;

  async function getBase(): Promise<string | null> {
    const id = await readBuildId(join(staticDir, ASSET_BUILD_FILE));
    if (!id) return null;
    if (cached?.id !== id || cached.until <= Date.now()) {
      const url = new URL(id + '/', pagesUrl.replace(/\/?$/, '/')).href;
      cached = { id, until: Date.now() + 60_000, lookup: findPublishedBuild(url, id) };
    }
    return cached.lookup;
  }

  async function worker(name: string): Promise<Response | null> {
    if (!/^worker-[\w-]+\.js$/.test(name)) return null;
    if (!(await Bun.file(join(staticDir, 'assets', name)).exists())) return null;
    const file = 'assets/' + name;
    const local = 'import(' + literal('/' + file) + ')';
    const base = await getBase();
    const source = base
      ? 'await import(' + literal(base + file) + ').catch(() => ' + local + ')'
      : 'await ' + local;
    return new Response(source, {
      headers: {
        'content-type': 'application/javascript; charset=utf-8',
        'cache-control': 'no-store',
      },
    });
  }

  return { getBase, worker };
}

function literal(value: string): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export function usePagesAssets(response: Response, base: string): Response {
  return new HTMLRewriter()
    .on('head', {
      element(head) {
        head.prepend('<meta name="' + ASSET_CDN_META + '">', { html: true });
      },
    })
    .on('script[type="module"][src^="/assets/"]', {
      element(script) {
        const local = script.getAttribute('src');
        if (!local) return;
        script.removeAttribute('src');
        script.setInnerContent(
          'import(' +
            literal(new URL(local.slice(1), base).href) +
            ').catch(() => import(' +
            literal(local) +
            '))',
          { html: true },
        );
      },
    })
    .on('link[rel="stylesheet"][href^="/assets/"]', {
      element(link) {
        const local = link.getAttribute('href');
        if (!local) return;
        link.setAttribute('href', new URL(local.slice(1), base).href);
        link.setAttribute('onerror', 'this.onerror=null;this.href=' + literal(local));
      },
    })
    .transform(response);
}
