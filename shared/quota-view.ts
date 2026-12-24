export interface QuotaMetricView {
  used: number;
  ceiling: number;
  percent: number;
  dailyAvg: number | null;
  projectedMonth: number | null;
  status: 'ok' | 'warn' | 'danger';
}

export interface QuotaSummaryView {
  metrics: Record<'static' | 'pano' | 'map', QuotaMetricView> & { tiles?: QuotaMetricView };
  staticUsed: number;
  staticCeiling: number;
  staticWorstCase: number;
  panoUsed: number;
  panoCeiling: number;
  panoWorstCase: number;
  mapUsed: number;
  mapCeiling: number;
  mapWorstCase: number;
  needsResetConfirm: boolean;
  resetReason?: string;
  sufficient: boolean;
  exceedsMessage?: string;
}
