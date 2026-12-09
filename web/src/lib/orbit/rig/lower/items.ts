/** The garments and shoes the wardrobe lists; the catalog only reads their ids. */
export interface LowerItem {
  id: string;
}

export const bottoms: readonly LowerItem[] = [
  { id: 'cargo' },
  { id: 'jeans' },
  { id: 'slacks' },
  { id: 'joggers' },
  { id: 'trackpants' },
  { id: 'wideleg' },
  { id: 'flares' },
  { id: 'shorts' },
  { id: 'boardshorts' },
  { id: 'pleats' },
  { id: 'kilt' },
  { id: 'leggings' },
  { id: 'bloomers' },
  { id: 'wrapskirt' },
  { id: 'riding' },
];

export const shoes: readonly LowerItem[] = [
  { id: 'sneakers' },
  { id: 'hightops' },
  { id: 'combat' },
  { id: 'loafers' },
  { id: 'runners' },
  { id: 'sandals' },
  { id: 'skate' },
  { id: 'maryjanes' },
  { id: 'chelsea' },
  { id: 'moonboots' },
  { id: 'moccasins' },
  { id: 'ballet' },
  { id: 'westernboots' },
];
