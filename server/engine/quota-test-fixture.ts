import type { QuotaSummaryView } from '../../shared/protocol.ts';
import { buildQuotaMetric } from '../storage/quota.ts';

export function makeQuotaSummary(): QuotaSummaryView {
  return {
    metrics: {
      static: buildQuotaMetric(0, 8000),
      pano: buildQuotaMetric(0, 4000),
      map: buildQuotaMetric(0, 8000),
    },
    staticUsed: 0,
    staticCeiling: 8000,
    staticWorstCase: 10,
    panoUsed: 0,
    panoCeiling: 4000,
    panoWorstCase: 2,
    mapUsed: 0,
    mapCeiling: 8000,
    mapWorstCase: 2,
    needsResetConfirm: false,
    sufficient: true,
  };
}
