type MessagePair = readonly [english: string, russian: string];

/** The wire carries English text, not catalog keys. It must identify one translation. */
export function indexTranslations(...groups: Iterable<MessagePair>[]): ReadonlyMap<string, string> {
  const translations = new Map<string, string>();
  for (const group of groups) {
    for (const [english, russian] of group) {
      const previous = translations.get(english);
      if (previous !== undefined && previous !== russian) {
        throw new Error(
          `Conflicting Russian translations for "${english}": "${previous}" and "${russian}"`,
        );
      }
      translations.set(english, russian);
    }
  }
  return translations;
}

export function defineMessages<const T extends Record<string, MessagePair>>(
  entries: T,
): { en: { [K in keyof T]: T[K][0] }; ru: ReadonlyMap<string, string> } {
  const pairs = Object.entries(entries);
  // Object.fromEntries loses the association between each key and its English literal.
  const en = Object.fromEntries(pairs.map(([key, [english]]) => [key, english] as const)) as {
    [K in keyof T]: T[K][0];
  };
  return { en, ru: indexTranslations(Object.values(entries)) };
}
