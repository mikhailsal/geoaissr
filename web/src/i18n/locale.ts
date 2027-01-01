export type Language = 'en' | 'ru';
const key = 'geoaissr.uiLanguage';

/** Accessing localStorage itself can throw, not just reading or writing a key. */
export function languagePreference(storage: () => Pick<Storage, 'getItem' | 'setItem'>) {
  function read(): Language {
    try {
      return storage().getItem(key) === 'ru' ? 'ru' : 'en';
    } catch {
      return 'en';
    }
  }

  function save(next: Language): boolean {
    try {
      storage().setItem(key, next);
      return true;
    } catch {
      return false;
    }
  }

  return { read, save };
}

// The main UI uses the language at page load, independent of the match's AI settings.
// Only Auth can switch in memory, deferring reload while a one-use ticket is pending.
const preference = languagePreference(() => localStorage);
export const setLanguage = preference.save;
export const language = preference.read();
export const isRu = language === 'ru';
export const locale = isRu ? 'ru-RU' : 'en-US';

if (typeof document !== 'undefined') document.documentElement.lang = language;

export function text(en: string, ru: string): string {
  return isRu ? ru : en;
}
