import type { ProfileOptions } from '../shapes';

/** The colours a look starts with; the wardrobe passes its own. */
export const CARGO = '#414351';
export const SNEAKER = '#464554';
export const SKIN = '#e5ac80';
export const RUBBER = '#ebe4d5';
export const GOLD = '#d5ad71';
export const METAL = '#bbc2c5';

export const pantOptions: ProfileOptions = { segments: 28, power: 0.86 };
/** A thin cord: laces, stitching and piping. */
export const fine = { sides: 6, steps: 8 };

const skirtKinds: ReadonlySet<string> = new Set(['pleats', 'kilt', 'wrapskirt']);
export const isSkirt = (id: string): boolean => skirtKinds.has(id);
