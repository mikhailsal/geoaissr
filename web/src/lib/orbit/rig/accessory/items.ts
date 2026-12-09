/** An accessory the wardrobe offers. `brim` is the height under which hair is tucked beneath a hat. */
export interface AccessoryItem {
  readonly id: string;
  readonly brim?: number;
}

export const extraHeadwear: readonly AccessoryItem[] = [
  { id: 'club-cap', brim: 0.85 },
  { id: 'bucket', brim: 0.84 },
  { id: 'trail-hat', brim: 0.86 },
  { id: 'beret', brim: 0.85 },
  { id: 'spellhat', brim: 0.86 },
  { id: 'toadstool', brim: 0.85 },
  { id: 'crown' },
  { id: 'cat-ears' },
  { id: 'sun-visor' },
  { id: 'flowers' },
  { id: 'halo' },
  { id: 'aviator-cap', brim: 0.83 },
  { id: 'silk-bow' },
  { id: 'horns' },
];

export const extraEyewear: readonly AccessoryItem[] = [
  { id: 'round' },
  { id: 'square' },
  { id: 'cat-eye' },
  { id: 'aviators' },
  { id: 'star-glasses' },
  { id: 'heart-glasses' },
  { id: 'wrap-visor' },
  { id: 'eye-patch' },
  { id: 'monocle' },
  { id: 'goggles' },
  { id: 'cinema' },
];

export const earrings: readonly AccessoryItem[] = [
  { id: 'none' },
  { id: 'studs' },
  { id: 'hoops' },
  { id: 'star-drops' },
  { id: 'pearl-drops' },
  { id: 'bolts' },
  { id: 'tassels' },
  { id: 'cuffs' },
  { id: 'crescents' },
];

export const neckwear: readonly AccessoryItem[] = [
  { id: 'none' },
  { id: 'bandana' },
  { id: 'scarf' },
  { id: 'bow-tie' },
  { id: 'tie' },
  { id: 'tags' },
  { id: 'crystal' },
  { id: 'beads' },
  { id: 'compass' },
];
