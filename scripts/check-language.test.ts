import { expect, test } from 'bun:test';
import { languageIssues } from './check-language';

test('product copy, prompts, docs, and default catalogs reject even one Cyrillic letter', () => {
  for (const path of [
    'web/src/Lobby.svelte',
    'web/index.html',
    'web/src/i18n/en.ts',
    'web/src/i18n/new.ts',
    'web/src/lib/wardrobe/options.json',
    'bot-tools/bridge.ts',
    'server/bots/prompts/detective-eyes.txt',
    'server/cli/start.ts',
    'shared/errors.ts',
    'scripts/start.ts',
    'docs/bot-tools.md',
    'README.md',
  ]) {
    expect(languageIssues(path, 'English\nЁ\n日本語\nНачать')).toEqual([2, 4]);
  }
});

test('paired catalogs accept Russian only on the localized side of the pair', () => {
  expect(languageIssues('web/src/i18n/russian.ts', "const label = 'Вход';")).toEqual([]);
  const web = `text('Ready', 'Готов');
    option(
      'Орбита', 'Орбита');
    isRu ? 'Да' : 'Нет';
    text('Вход', 'Вход');`;
  expect(languageIssues('web/src/i18n/lobby.ts', web)).toEqual([3, 4, 5]);
  const wire = `const messages = {
    ok: ['Yes', 'Да'],
    no: ['Нет', 'Нет'],
  };`;
  expect(languageIssues('shared/i18n/wire.ts', wire)).toEqual([3]);
});

test('legacy data and native names do not exempt the rest of the file', () => {
  const examples = [
    ['shared/reply-languages.ts', "nativeName: 'Русский', nativeName: 'Українська'"],
    ['shared/legacy-countries.ts', "  ['США', 'USA'],"],
    ['shared/bot-tools.ts', "  'ИИ Агент',"],
    ['server/engine/bot-slot-patch.ts', String.raw`/^(?:Navigator #|Штурман №)[1-9]\d*$/u`],
    ['shared/colors.ts', "labelRu: 'синий'"],
    ['shared/detective-report.ts', "ru: 'Дорога'"],
    ['docs/evals/dataset/manifest.json', 'Пятиэтажки на Фестивальной улице (24477717211).jpg'],
  ] as const;
  for (const [path, value] of examples) {
    expect(languageIssues(path, `${value}\nconst message = 'Ошибка';`)).toEqual([2]);
  }
  const maps = `export const MAP_LABELS_RU: Labels = {
    cities: 'Города',
};
  export const MAP_LABELS = { cities: 'Города' };`;
  expect(languageIssues('shared/maps.ts', maps)).toEqual([4]);
});

test('new tests need explicit Russian coverage or fixture data, not just a test suffix', () => {
  const action = "expect(button).toHaveText('Начать игру');";
  const spec = 'web/tests/new.spec.ts';
  expect(languageIssues(spec, action)).toEqual([1]);
  expect(languageIssues(spec, "getByRole('button', { name: 'Начать игру' })")).toEqual([1]);
  expect(languageIssues(spec, `import { test } from './russian-ui';\n${action}`)).toEqual([]);
  const sample = `const player = { nick: 'Наталья' };
    expect(name).toBe('Саша');
    const sign = 'Улица мира'; // language-fixture: frame text
    ${action}`;
  expect(languageIssues('server/new.test.ts', sample)).toEqual([4]);
  expect(languageIssues('server/new.ts', sample)).toEqual([1, 2, 3, 4]);
});

test('only root history files are historical exceptions', () => {
  expect(languageIssues('CHANGELOG.md', 'История')).toEqual([]);
  expect(languageIssues('PLAN.md', 'История')).toEqual([]);
  expect(languageIssues('docs/PLAN.md', 'История')).toEqual([1]);
});
