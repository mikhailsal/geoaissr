import { createHmac } from 'node:crypto';
import type { ApiModelInfo } from '../../../shared/protocol.ts';
import { exactId, type CatalogConfig } from './config.ts';

type Row = Record<string, unknown>;

function record(value: unknown): Row | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Row)
    : undefined;
}

export function modelIndex(response: unknown): Map<string, Row> {
  const data = record(response)?.data;
  if (!Array.isArray(data)) throw new Error('models');
  const index = new Map<string, Row>();
  const duplicates = new Set<string>();
  for (const item of data) {
    const row = record(item);
    if (!row || !exactId(row.id)) continue;
    if (index.has(row.id)) duplicates.add(row.id);
    index.set(row.id, row);
  }
  for (const id of duplicates) index.delete(id);
  return index;
}

function support(flag: unknown, list: unknown, feature: string): boolean | undefined {
  if (flag === false) return false;
  if (Array.isArray(list)) return list.includes(feature);
  return flag === true ? true : undefined;
}

function capabilities(row?: Row) {
  const arch = record(row?.architecture);
  const modality = arch?.modality;
  const legacyInput =
    typeof modality === 'string' ? modality.split('->')[0]?.split('+') : undefined;
  const input = arch?.input_modalities ?? row?.input_modalities ?? legacyInput;
  const params = row?.supported_parameters;
  return {
    vision: support(row?.supports_vision, input, 'image'),
    tools: support(row?.supports_tools, params, 'tools'),
  };
}

function compatible(route: Row, metadata: Row | undefined, arena: boolean): boolean {
  const proxy = capabilities(route);
  const upstream = capabilities(metadata);
  for (const field of ['vision', 'tools'] as const) {
    if (proxy[field] === false || upstream[field] === false) return false;
    if (!arena && !proxy[field] && !upstream[field]) return false;
  }
  return true;
}

function price(raw: unknown): number | undefined {
  if (typeof raw !== 'string' && typeof raw !== 'number') return;
  if (!/^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(String(raw))) return;
  const value = Number(raw) * 1_000_000;
  if (value === 0 && !/^0+(?:\.0+)?(?:e[+-]?\d+)?$/i.test(String(raw))) return;
  return Number.isFinite(value) ? value : undefined;
}

function freePricing(id: string, route: Row, metadata?: Row): boolean {
  const pricing = record(metadata?.pricing);
  // OpenRouter omits image and request fields for its explicit :free variants.
  const required = id.endsWith(':free')
    ? ['prompt', 'completion']
    : ['prompt', 'completion', 'image', 'request'];
  if (!pricing || !required.every((k) => price(pricing[k]) === 0)) return false;
  const local = record(route.pricing);
  if (route.pricing !== undefined && !local) return false;
  return [...Object.values(pricing), ...Object.values(local ?? {})].every(
    (value) => price(value) === 0,
  );
}

function modelInfo(
  config: CatalogConfig,
  id: string,
  source: ApiModelInfo['source'],
  pricing?: Row,
): ApiModelInfo {
  const checkId = createHmac('sha256', config.key)
    .update(
      JSON.stringify([
        config.baseUrl,
        id,
        source,
        [...config.configured],
        config.free && [...config.free],
        config.arena && [...config.arena],
      ]),
    )
    .digest('hex');
  return {
    id,
    source,
    checkId,
    inputUsdPerMillion: price(pricing?.prompt),
    outputUsdPerMillion: price(pricing?.completion),
  };
}

export function eligibleModels(
  config: CatalogConfig,
  routes: Map<string, Row>,
  upstream: Map<string, Row>,
): ApiModelInfo[] {
  const models: ApiModelInfo[] = [];
  for (const [id, route] of routes) {
    const arena = id.endsWith('+arena');
    const metadata = upstream.get(id.replace(/\+arena$/, ''));
    if (id.includes(config.key) || !compatible(route, metadata, arena)) continue;
    if (arena) {
      if (config.arena && !config.arena.has(id)) continue;
      // OpenRouter may describe the base model's capabilities, never its native Arena price.
      models.push(modelInfo(config, id, 'arena', record(route.pricing)));
    } else if ((!config.free || config.free.has(id)) && freePricing(id, route, metadata)) {
      models.push(modelInfo(config, id, 'free', record(metadata?.pricing)));
    } else if (config.configured.has(id)) {
      models.push(
        modelInfo(config, id, 'configured', {
          ...record(metadata?.pricing),
          ...record(route.pricing),
        }),
      );
    }
  }
  return models;
}
