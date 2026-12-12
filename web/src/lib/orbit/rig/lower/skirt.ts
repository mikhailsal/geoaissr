import { BufferAttribute, Color, type BufferGeometry, type Group, type Object3D } from 'three';
import { CREAM, TAU, dark, group, mesh, oval, pale, tint, type Paint, type Vec3 } from '../kit';
import { cord, geometryGrid } from '../shapes';
import { belt, waistband } from './belts';
import { GOLD, fine } from './constants';
import { setSkirtData } from './skirt-data';

/** How many ribs of the smooth line the animator gets, at even angles around the figure. */
const SKIRT_RIBS = 48;

/**
 * A point of the skirt's surface: `u` runs around the figure, `v` from the hem (0) to the waist
 * (1). `plain` leaves the folds out, for the smooth line the stage animator drapes.
 */
function skirtPoint(id: string, u: number, v: number, offset = 0, plain = false): Vec3 {
  const angle = u * TAU,
    isWrap = id === 'wrapskirt',
    isTennis = id === 'pleats';
  const lowerY = isWrap ? -0.43 + 0.085 * Math.sin(angle + 0.25) : isTennis ? -0.36 : -0.43;
  const linearX = (isTennis ? 0.485 : isWrap ? 0.449 : 0.458) * (1 - v) + 0.303 * v;
  const linearZ = (isTennis ? 0.295 : isWrap ? 0.302 : 0.283) * (1 - v) + 0.184 * v;
  const folds = isTennis ? 18 : id === 'kilt' ? 14 : 7;
  const crest = plain ? 0.5 : (1 + Math.cos(folds * angle + v * (isWrap ? 0.62 : 0.14))) * 0.5;
  const fold = (isWrap ? 0.018 : 0.036) * (1 - v) ** 0.78 * crest;
  return [
    (linearX + fold + offset) * Math.sin(angle),
    lowerY * (1 - v) + 0.11 * v,
    (linearZ + fold * 0.74 + offset) * Math.cos(angle),
  ];
}

function skirtRibbon(
  hang: Object3D,
  id: string,
  [a0, a1]: readonly [number, number],
  [v0, v1]: readonly [number, number],
  color: Paint,
): void {
  const span = Math.abs(a1 - a0);
  const n = Math.max(6, Math.ceil(span * 105));
  mesh(
    hang,
    geometryGrid(
      n,
      2,
      (u, v) => skirtPoint(id, a0 + u * (a1 - a0), v0 + (v1 - v0) * v, 0.004),
      span >= 0.999,
    ),
    color,
  );
}

/**
 * The inside of the cloth, in shade. Only the outside of a surface is drawn, and a skirt lifted
 * by a leg shows its inside.
 */
function lining(geom: BufferGeometry): BufferGeometry {
  const inside = geom.clone(),
    index = inside.getIndex();
  if (!index) throw new Error('The skirt has no index');
  const triangles = index.array;
  for (let i = 0; i < triangles.length; i += 3) {
    const second = triangles[i + 1] ?? 0;
    triangles[i + 1] = triangles[i + 2] ?? 0;
    triangles[i + 2] = second;
  }
  const normal = inside.getAttribute('normal').array;
  for (let i = 0; i < normal.length; i++) normal[i] = -(normal[i] ?? 0);
  inside.deleteAttribute('color');
  return inside;
}

/** The smooth line of the skirt at even angles: a point on the waist and a point on the hem. */
function skirtRibs(id: string): (readonly [Vec3, Vec3])[] {
  return Array.from({ length: SKIRT_RIBS }, (_, k): readonly [Vec3, Vec3] => [
    skirtPoint(id, k / SKIRT_RIBS, 1, 0, true),
    skirtPoint(id, k / SKIRT_RIBS, 0, 0, true),
  ]);
}

/** The kilt's tartan, woven into the vertex colours. */
function tartan(col: Paint, uCount: number, vCount: number): BufferAttribute {
  const rgb = new Float32Array((uCount + 1) * (vCount + 1) * 3);
  const base = new Color(col),
    ink = new Color(dark(col, 0.58));
  const gold = new Color(tint(col, '#d7be8f', 0.36)),
    mixed = new Color();
  for (let j = 0; j <= vCount; j++)
    for (let i = 0; i <= uCount; i++) {
      const vertical = i % 18,
        horizontal = j % 10;
      const broad = (vertical < 7 ? 0.46 : 0) + (horizontal < 4 ? 0.3 : 0);
      mixed.copy(base).lerp(ink, broad);
      if (vertical === 11 || horizontal === 6) mixed.lerp(gold, 0.65);
      mixed.toArray(rgb, 3 * (j * (uCount + 1) + i));
    }
  return new BufferAttribute(rgb, 3);
}

function pleatedTrim(pelvis: Object3D, hang: Group, id: string, col: Paint): void {
  skirtRibbon(hang, id, [0, 1], [0.045, 0.08], CREAM);
  skirtRibbon(hang, id, [0, 1], [0.118, 0.145], pale(col, 0.48));
  waistband(pelvis, dark(col, 0.18));
}

function kiltTrim(pelvis: Object3D, hang: Group): void {
  belt(pelvis, '#534842');
  // A curved front pouch and straps sit in front of the woven pleats.
  for (const s of [-1, 1]) {
    cord(
      hang,
      [
        [s * 0.193, 0.038, 0.153],
        [s * 0.139, -0.017, 0.207],
        [s * 0.074, -0.076, 0.225],
      ],
      0.009,
      GOLD,
      fine,
    );
  }
  oval(hang, '#745846', [0, -0.121, 0.238], [0.1, 0.097, 0.027], null, 'soft', true);
  oval(hang, '#4d4040', [0, -0.083, 0.256], [0.1, 0.044, 0.018], null, 'soft', true);
  for (const x of [-0.045, 0, 0.045]) {
    cord(
      hang,
      [
        [x, -0.126, 0.264],
        [x, -0.164, 0.267],
        [x, -0.201, 0.26],
      ],
      [0.009, 0.014, 0.006],
      GOLD,
      fine,
    );
  }
}

function wrapTrim(pelvis: Object3D, hang: Group, id: string, col: Paint): void {
  waistband(pelvis, dark(col, 0.26));
  const seam: Vec3[] = [];
  for (let i = 0; i <= 8; i++) {
    const v = i / 8,
      u = -0.105 + 0.262 * v;
    seam.push(skirtPoint(id, u, v, 0.008));
  }
  cord(hang, seam, [0.007, 0.011, 0.008], pale(col, 0.25), { sides: 6, steps: 18 });
  const bow = group(hang, 0.279, 0.03, 0.165);
  oval(bow, pale(col, 0.18), [0.017, 0, 0], [0.059, 0.023, 0.016], [0, 0, 0.32], 'soft', true);
  cord(
    bow,
    [
      [0.016, 0, 0],
      [0.03, -0.04, 0.015],
      [0.055, -0.094, 0.03],
    ],
    [0.015, 0.017, 0.005],
    pale(col, 0.2),
    fine,
  );
  cord(
    bow,
    [
      [0.004, -0.003, 0.005],
      [-0.014, -0.05, 0.021],
      [-0.01, -0.133, 0.043],
    ],
    [0.014, 0.016, 0.005],
    pale(col, 0.2),
    fine,
  );
}

/**
 * Everything that hangs from the waist is a part of its own (the joint `hang`), so that the
 * stage animator can drape it over the legs.
 */
export function drawSkirt(pelvis: Object3D, id: string, col: Paint): void {
  const hang = group(pelvis, 0, 0, 0, true);
  setSkirtData(hang, { ribs: skirtRibs(id) });
  const detailed = id === 'kilt',
    uCount = detailed ? 144 : 96,
    vCount = detailed ? 30 : 7;
  const geom = geometryGrid(uCount, vCount, (u, v) => skirtPoint(id, u, v));
  if (detailed) geom.setAttribute('color', tartan(col, uCount, vCount));
  mesh(hang, geom, col);
  mesh(hang, lining(geom), dark(col, 0.4));
  if (id === 'pleats') pleatedTrim(pelvis, hang, id, col);
  else if (id === 'kilt') kiltTrim(pelvis, hang);
  else wrapTrim(pelvis, hang, id, col);
}
