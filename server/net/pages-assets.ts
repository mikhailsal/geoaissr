import { join } from 'node:path';
import {
  ASSET_BUILD_FILE,
  ASSET_CDN_META,
  PAGES_ENTRY_BOOTSTRAP,
} from '../../shared/build-assets.ts';

/**
 * `published`: Pages serves this very build. `missing`: Pages answered and has another build or
 * none. `unreachable`: Pages gave no usable answer.
 */
export type PagesBuildState = 'published' | 'missing' | 'unreachable';

export interface PagesBuild {
  id: string;
  state: PagesBuildState;
}

export interface PagesAssets {
  getBase(): Promise<string | null>;
  /** The local client build and what Pages knows of it; null while there is no build marker. */
  build(): Promise<PagesBuild | null>;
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

async function findPublishedBuild(url: string, id: string): Promise<PagesBuildState> {
  try {
    const response = await fetch(url + ASSET_BUILD_FILE, {
      redirect: 'error',
      signal: AbortSignal.timeout(800),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return response.status === 404 ? 'missing' : 'unreachable';
    }
    return (await response.text()).trim() === id ? 'published' : 'missing';
  } catch {
    return 'unreachable';
  }
}

export function createPagesAssets(staticDir: string, pagesUrl: string): PagesAssets {
  let cached:
    { id: string; url: string; until: number; lookup: Promise<PagesBuildState> } | undefined;

  async function find(): Promise<{ id: string; url: string; state: PagesBuildState } | null> {
    const id = await readBuildId(join(staticDir, ASSET_BUILD_FILE));
    if (!id) return null;
    if (cached?.id !== id || cached.until <= Date.now()) {
      const url = new URL(id + '/', pagesUrl.replace(/\/?$/, '/')).href;
      cached = { id, url, until: Date.now() + 60_000, lookup: findPublishedBuild(url, id) };
    }
    const { url, lookup } = cached;
    return { id, url, state: await lookup };
  }

  async function getBase(): Promise<string | null> {
    const found = await find();
    return found?.state === 'published' ? found.url : null;
  }

  async function build(): Promise<PagesBuild | null> {
    const found = await find();
    return found && { id: found.id, state: found.state };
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
    return bootstrapResponse(source);
  }

  return { getBase, build, worker };
}

function bootstrapResponse(source: string): Response {
  return new Response(source, {
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export function pagesEntry(): Response {
  // Keep the bootstrapping code same-origin for hosts with a restrictive proxy CSP.
  return bootstrapResponse(`
for (const sheet of document.querySelectorAll('link[data-pages-style]')) {
  sheet.addEventListener('error', () => { sheet.href = sheet.dataset.localStyle; }, { once: true });
  sheet.href = sheet.dataset.pagesStyle;
}
const entry = document.querySelector('script[data-pages-entry]');
if (entry) await import(entry.dataset.pagesEntry).catch(() => import(entry.dataset.localEntry));
`);
}

function literal(value: string): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export function usePagesAssets(response: Response, base: string): Response {
  return new HTMLRewriter()
    .on('head', {
      element(head) {
        head.prepend(`<meta name="${ASSET_CDN_META}" content="${Bun.escapeHTML(base)}">`, {
          html: true,
        });
      },
    })
    .on('script[type="module"][src^="/assets/"]', {
      element(script) {
        const local = script.getAttribute('src');
        if (!local) return;
        script.setAttribute('src', PAGES_ENTRY_BOOTSTRAP);
        script.setAttribute('data-pages-entry', new URL(local.slice(1), base).href);
        script.setAttribute('data-local-entry', local);
      },
    })
    .on('link[rel="stylesheet"][href^="/assets/"]', {
      element(link) {
        const local = link.getAttribute('href');
        if (!local) return;
        link.removeAttribute('href');
        link.setAttribute('data-pages-style', new URL(local.slice(1), base).href);
        link.setAttribute('data-local-style', local);
      },
    })
    .transform(response);
}
