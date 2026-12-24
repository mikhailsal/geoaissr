import type { Opening } from '../../shared/dejavu.ts';
import type { TileAccess } from '../images/street-view-tiles.ts';
import type { NmpzFrameView } from '../../shared/nmpz.ts';
import type { ReplayFrame } from '../../shared/replay-frame.ts';
import type { MapId } from '../../shared/maps.ts';
import type { RegionId } from '../../shared/storage-schemas.ts';

export interface RoundTarget {
  opening?: Opening;
  nmpzFrame?: NmpzFrameView & { jpeg: Buffer; replay?: ReplayFrame; tiles?: TileAccess | null };
  panoId: string;
  lat: number;
  lng: number;
  countryId: string;
  countryNameRu: string;
  map: MapId;
  region: RegionId;
  fakeSceneIndex: number;
}
