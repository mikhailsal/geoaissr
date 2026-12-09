/** One choice of a facial hair slot; the studio only reads its `id`. */
export interface StyleItem {
  readonly id: string;
}

export const mustaches: readonly StyleItem[] = [
  { id: 'none' },
  { id: 'chevron' },
  { id: 'handlebar' },
  { id: 'pencil' },
  { id: 'horseshoe' },
  { id: 'walrus' },
  { id: 'dali' },
  { id: 'english' },
  { id: 'imperial' },
  { id: 'lampshade' },
  { id: 'brush' },
  { id: 'hungarian' },
  { id: 'whiskers' },
  { id: 'pyramid' },
  { id: 'natural' },
];

export const beards: readonly StyleItem[] = [
  { id: 'none' },
  { id: 'stubble' },
  { id: 'boxed' },
  { id: 'goatee' },
  { id: 'chinstrap' },
  { id: 'full' },
  { id: 'ducktail' },
  { id: 'chops' },
  { id: 'anchor' },
  { id: 'soulpatch' },
  { id: 'garibaldi' },
  { id: 'forked' },
  { id: 'braided' },
  { id: 'balbo' },
  { id: 'sage' },
  { id: 'curly' },
];
