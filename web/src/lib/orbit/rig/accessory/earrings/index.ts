import type { Object3D } from 'three';
import { oval, pale, type Paint } from '../../kit';
import { GOLD, SILVER, jewel, placed, ringXY } from '../helpers';
import { dropOf } from './drops';

function earPin(anchor: Object3D, c: Paint): void {
  oval(anchor, pale(c, 0.28), [0, 0, 0.004], [0.036, 0.036, 0.027], null, 'metal', true);
  oval(anchor, c, [0, 0, 0.025], [0.023, 0.023, 0.014], null, 'gloss', true);
}

function stud(anchor: Object3D, c: Paint): void {
  oval(anchor, pale(c, 0.59), [0, -0.002, 0.006], [0.066, 0.068, 0.027], null, 'metal', true);
  jewel(anchor, c, [0, 0, 0.023], 0.064);
}

/** Three small hoops climbing the rim of the ear. */
function cuff(anchor: Object3D, c: Paint, side: number): void {
  const pos = placed(anchor, side * 0.002, 0.042, -0.006, 0, side * 0.58, side * 0.28);
  const hoops: readonly (readonly [number, number, number])[] = [
    [0, 0.014, 0.062],
    [side * 0.014, 0.069, 0.054],
    [side * 0.015, 0.114, 0.043],
  ];
  for (const [x, y, r] of hoops) {
    const hoop = placed(pos, x, y, 0, 0.72, side * 0.18);
    ringXY(hoop, r, r * 0.7, 0.012, c);
  }
  earPin(anchor, c);
}

function hoop(anchor: Object3D, c: Paint, side: number): void {
  const ring = placed(anchor, side * 0.022, -0.099, 0.008, 0, side * 0.3, side * 0.09);
  ringXY(ring, 0.067, 0.099, 0.015, c);
}

function drawEar(anchor: Object3D, id: string, c: Paint, side: number): void {
  if (id === 'studs') {
    stud(anchor, c);
    return;
  }
  if (id === 'cuffs') {
    cuff(anchor, c, side);
    return;
  }
  earPin(anchor, id === 'pearl-drops' ? GOLD : c);
  if (id === 'hoops') {
    hoop(anchor, c, side);
    return;
  }
  const metal = id === 'bolts' || id === 'star-drops' || id === 'pearl-drops' ? GOLD : SILVER;
  const jump = placed(anchor, 0, -0.044, 0.017, 0, side * 0.13);
  ringXY(jump, 0.02, 0.031, 0.007, metal);
  const drop = placed(anchor, side * 0.008, -0.143, 0.017, -0.04, side * 0.1, side * 0.08);
  dropOf(drop, id, c, side, metal);
}

export function drawEarrings(head: Object3D, id: string, color: Paint): void {
  if (!id || id === 'none') return;
  for (const side of [-1, 1]) {
    const ear = placed(head, side * 0.708, 0.395, 0.086, 0, side * 0.34, -side * 0.035);
    drawEar(ear, id, color, side);
  }
}
