import { dark, pale, type Paint } from '../kit';
import { ivory, navy } from './palette';

/** How far down the arm the cloth reaches. */
type SleeveLength = 'short' | 'rolled' | 'bare';
export type SleeveShape = 'bell' | 'gathered' | 'puff';

/** A sleeve with cloth: its colours, how long it is and how it is cut. */
export interface FabricStyle {
  upper: Paint;
  /** The forearm cloth; the upper-arm colour when missing. */
  lower?: Paint;
  cuff: Paint;
  length?: Exclude<SleeveLength, 'bare'>;
  shape?: SleeveShape;
  volume?: number;
}
/** A sleeveless top: the bare arm shows. */
export interface BareStyle {
  length: 'bare';
}
export type SleeveStyle = FabricStyle | BareStyle;

const sleeveRecipes = new Map<string, (c: Paint) => SleeveStyle>([
  ['varsity', (c) => ({ upper: ivory, lower: ivory, cuff: dark(c, 0.6) })],
  ['denim', (c) => ({ upper: c, cuff: dark(c, 0.23), volume: 0.96 })],
  ['breton', (c) => ({ upper: ivory, cuff: c, volume: 0.92 })],
  ['blazer', (c) => ({ upper: c, cuff: c, volume: 0.92 })],
  ['overalls', () => ({ upper: '#e8d4b7', length: 'short', cuff: '#c89070' })],
  ['wrap', (c) => ({ upper: c, cuff: pale(c, 0.32), shape: 'bell', volume: 1.03 })],
  ['poncho', () => ({ upper: '#584a55', cuff: '#70515d', volume: 0.78 })],
  ['track', (c) => ({ upper: c, cuff: dark(c, 0.53), volume: 0.91 })],
  ['knight', (c) => ({ upper: '#635e65', cuff: dark(c, 0.3), volume: 0.92 })],
  ['spacesuit', (c) => ({ upper: c, cuff: '#686a78', volume: 1.13 })],
  ['sailor', (c) => ({ upper: c, length: 'short', cuff: navy })],
  ['cableknit', (c) => ({ upper: c, cuff: dark(c, 0.22), volume: 1.03 })],
  ['crop', (c) => ({ upper: ivory, length: 'short', cuff: dark(c, 0.16), volume: 0.97 })],
  ['moto', (c) => ({ upper: c, cuff: dark(c, 0.48), volume: 0.96 })],
  ['slicker', (c) => ({ upper: c, cuff: dark(c, 0.18), volume: 1.02 })],
  ['folk', (c) => ({ upper: pale(c, 0.13), cuff: dark(c, 0.38), shape: 'gathered' })],
  ['turtleneck', (c) => ({ upper: c, cuff: dark(c, 0.13), volume: 0.82 })],
  ['jersey', () => ({ length: 'bare' })],
  ['blouse', (c) => ({ upper: c, cuff: dark(c, 0.21), shape: 'puff' })],
  ['ranger', (c) => ({ upper: c, length: 'rolled', cuff: pale(c, 0.18), volume: 0.94 })],
  ['chef', (c) => ({ upper: c, length: 'rolled', cuff: dark(c, 0.13) })],
  ['bowling', (c) => ({ upper: c, length: 'short', cuff: ivory, volume: 1.02 })],
  ['mage', (c) => ({ upper: c, cuff: dark(c, 0.29), shape: 'bell', volume: 1.07 })],
  ['western', (c) => ({ upper: c, cuff: pale(c, 0.24), volume: 0.95 })],
]);

/** The sleeve of the outfit `id` in the given colour; undefined for an id that is not one. */
export function sleeveStyle(id: string, color: Paint): SleeveStyle | undefined {
  return sleeveRecipes.get(id)?.(color);
}
