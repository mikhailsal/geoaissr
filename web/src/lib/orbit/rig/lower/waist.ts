import type { Object3D } from 'three';
import { CREAM, dark, oval, pale, type Paint } from '../kit';
import { cord, profile } from '../shapes';
import { belt, drawstring, waistband } from './belts';
import { CARGO, GOLD, METAL, SKIN, fine, isSkirt } from './constants';
import { drawSkirt } from './skirt';

/** The button and the fly seam of jeans. */
function jeansFly(pelvis: Object3D, col: Paint): void {
  oval(pelvis, GOLD, [0, 0.061, 0.195], [0.015, 0.015, 0.008], null, 'metal', true);
  cord(
    pelvis,
    [
      [0.01, 0.038, 0.183],
      [0.023, 0.006, 0.179],
      [0.011, -0.043, 0.17],
    ],
    0.004,
    pale(col, 0.31),
    fine,
  );
}

/** What sits at the top of each garment; plain cargo trousers have nothing. */
function waistTrim(pelvis: Object3D, id: string, col: string): void {
  switch (id) {
    case 'cargo':
      break;
    case 'riding':
      belt(pelvis, '#73543d', GOLD);
      break;
    case 'slacks':
      belt(pelvis, dark(col, 0.68), METAL);
      break;
    case 'shorts':
      belt(pelvis, dark(col, 0.68), GOLD);
      break;
    case 'jeans':
    case 'wideleg':
      waistband(pelvis, dark(col, 0.13));
      jeansFly(pelvis, col);
      break;
    case 'flares':
      waistband(pelvis, dark(col, 0.27));
      jeansFly(pelvis, col);
      break;
    case 'joggers':
    case 'boardshorts':
    case 'trackpants':
      waistband(pelvis, dark(col, 0.27));
      drawstring(pelvis, CREAM);
      break;
    case 'bloomers':
      waistband(pelvis, dark(col, 0.27));
      drawstring(pelvis, pale(col, 0.5));
      break;
    default:
      waistband(pelvis, dark(col, 0.27));
  }
}

export function drawWaist(pelvis: Object3D, id: string, col = CARGO, _skin = SKIN): void {
  profile(
    pelvis,
    [
      [-0.151, 0.11, 0.071],
      [-0.12, 0.23, 0.132],
      [-0.054, 0.287, 0.17],
      [0.078, 0.31, 0.182],
      [0.137, 0.295, 0.173],
      [0.149, 0.176, 0.096],
    ],
    isSkirt(id) ? dark(col, 0.4) : col,
    { power: 0.87 },
  );
  if (isSkirt(id)) drawSkirt(pelvis, id, col);
  else waistTrim(pelvis, id, col);
}
