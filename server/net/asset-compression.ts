import { lstatSync } from 'node:fs';
import path from 'node:path';

export function isClientAsset(staticDir: string, filePath: string): boolean {
  const name = path.relative(staticDir, filePath);
  return name.startsWith('assets' + path.sep) && /\.(js|css)$/.test(name);
}

export function gzipAssetRoot(staticDir: string): string {
  return path.resolve(staticDir, '../.gzip-assets', path.basename(path.resolve(staticDir)));
}

export function gzipAssetPath(staticDir: string, filePath: string): string {
  if (!isClientAsset(staticDir, filePath)) throw new Error('Not a client asset');
  return path.resolve(gzipAssetRoot(staticDir), path.relative(staticDir, filePath) + '.gz');
}

function encodingWeights(header: string) {
  const weights: Partial<Record<'gzip' | 'identity' | '*', number>> = {};
  for (const item of header.toLowerCase().split(',')) {
    const [name, ...params] = item.split(';');
    const coding = name?.trim();
    if (coding !== 'gzip' && coding !== 'identity' && coding !== '*') continue;
    const weight = /^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.exec(params.join(';').trim());
    if (params.length && !weight) continue;
    const q = weight ? Number(weight[1]) : 1;
    weights[coding] = Math.min(weights[coding] ?? 1, q);
  }
  const { gzip, identity, '*': wildcard } = weights;
  // Implicit identity is a fallback, not a preference over positive gzip weights.
  return { gzip: gzip ?? wildcard ?? 0, identity: identity ?? (wildcard === 0 ? 0 : undefined) };
}

export async function clientAssetResponse(
  req: Request,
  staticDir: string,
  filePath: string,
  headers: Headers,
): Promise<Response> {
  headers.append('vary', 'Accept-Encoding');
  const { gzip, identity } = encodingWeights(req.headers.get('accept-encoding') ?? '');
  const hasRange = req.method === 'GET' && req.headers.has('range');
  const preferIdentity = hasRange && identity !== 0;
  let selected = filePath;
  if (!preferIdentity && gzip > 0 && gzip >= (identity ?? 0)) {
    const variant = gzipAssetPath(staticDir, filePath);
    if (lstatSync(variant, { throwIfNoEntry: false })?.isFile()) {
      selected = variant;
      headers.set('content-encoding', 'gzip');
    }
  }
  if (selected === filePath && identity === 0) {
    headers.set('cache-control', 'no-store');
    return new Response(null, { status: 406, headers });
  }
  const file = Bun.file(selected);
  headers.set('content-length', String(file.size));
  if (req.method === 'HEAD') return new Response(null, { headers });
  // Bun automatically slices file responses for Range, even with Content-Encoding.
  const body = hasRange && selected !== filePath ? await file.arrayBuffer() : file;
  return new Response(body, { headers });
}
