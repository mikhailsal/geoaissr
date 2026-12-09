/** One choice of a face slot; the studio only reads its `id`. */
export interface StyleItem {
  readonly id: string;
}

export const eyeStyles: readonly StyleItem[] = [
  { id: 'classic' },
  { id: 'round' },
  { id: 'almond' },
  { id: 'sleepy' },
  { id: 'wide' },
  { id: 'winged' },
  { id: 'doe' },
  { id: 'cat' },
  { id: 'star' },
  { id: 'bead' },
];
export const browStyles: readonly StyleItem[] = [
  { id: 'classic' },
  { id: 'straight' },
  { id: 'bold' },
  { id: 'arched' },
  { id: 'rounded' },
  { id: 'slim' },
  { id: 'angular' },
  { id: 'notched' },
  { id: 'feathered' },
  { id: 'none' },
];
export const noseStyles: readonly StyleItem[] = [
  { id: 'button' },
  { id: 'small' },
  { id: 'broad' },
  { id: 'upturn' },
  { id: 'straight' },
  { id: 'aquiline' },
  { id: 'round' },
  { id: 'softsquare' },
];
export const freckleStyles: readonly StyleItem[] = [
  { id: 'none' },
  { id: 'light' },
  { id: 'bridge' },
  { id: 'cluster' },
  { id: 'dense' },
  { id: 'pearl' },
];
export const faceMarks: readonly StyleItem[] = [
  { id: 'none' },
  { id: 'spot' },
  { id: 'bandage' },
  { id: 'star' },
  { id: 'heart' },
  { id: 'bolt' },
  { id: 'scar' },
  { id: 'stripes' },
  { id: 'constellation' },
  { id: 'whiskers' },
  { id: 'moon' },
  { id: 'daisy' },
  { id: 'birthmark' },
  { id: 'patches' },
];
