import type { HarnessId } from './storage-schemas.ts';

/** Public catalog metadata only. The host resolves these IDs to private routes. */
export interface ApiModelInfo {
  id: string;
  source: 'free' | 'arena' | 'configured';
  inputUsdPerMillion?: number;
  outputUsdPerMillion?: number;
  checkId: string;
}

export interface HarnessCatalogEntry {
  id: HarnessId;
  available: boolean;
  reason?: string;
  fixCommand?: string;
  readsOwnerFiles: boolean;
  versionWarning?: string;
  models: string[];
  apiModels?: ApiModelInfo[];
}
