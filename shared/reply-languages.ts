import { z } from 'zod';

/** The lobby shows native names; prompts use only the corresponding English names. */
export const REPLY_LANGUAGES = [
  { id: 'en', nativeName: 'English', englishName: 'English' },
  { id: 'es', nativeName: 'Español', englishName: 'Spanish' },
  { id: 'fr', nativeName: 'Français', englishName: 'French' },
  { id: 'de', nativeName: 'Deutsch', englishName: 'German' },
  { id: 'pt', nativeName: 'Português', englishName: 'Portuguese' },
  { id: 'it', nativeName: 'Italiano', englishName: 'Italian' },
  { id: 'nl', nativeName: 'Nederlands', englishName: 'Dutch' },
  { id: 'pl', nativeName: 'Polski', englishName: 'Polish' },
  { id: 'uk', nativeName: 'Українська', englishName: 'Ukrainian' },
  { id: 'ru', nativeName: 'Русский', englishName: 'Russian' },
  { id: 'tr', nativeName: 'Türkçe', englishName: 'Turkish' },
  { id: 'ar', nativeName: 'العربية', englishName: 'Arabic' },
  { id: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi' },
  { id: 'id', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian' },
  { id: 'vi', nativeName: 'Tiếng Việt', englishName: 'Vietnamese' },
  { id: 'th', nativeName: 'ไทย', englishName: 'Thai' },
  { id: 'zh-Hans', nativeName: '简体中文', englishName: 'Chinese (Simplified)' },
  { id: 'ja', nativeName: '日本語', englishName: 'Japanese' },
  { id: 'ko', nativeName: '한국어', englishName: 'Korean' },
] as const;

export type ReplyLanguage = (typeof REPLY_LANGUAGES)[number]['id'];

const [first, ...rest] = REPLY_LANGUAGES;
export const replyLanguageSchema = z.enum([first.id, ...rest.map(({ id }) => id)]);

export function replyLanguageName(id: ReplyLanguage): string {
  const language = REPLY_LANGUAGES.find((entry) => entry.id === id);
  if (!language) throw new Error('Unknown AI reply language');
  return language.englishName;
}
