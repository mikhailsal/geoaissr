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
    ['server/engine/bot-slot-patch.ts', '/^(?:Navigator #|Штурман №)[1-9]\\d*$/u'],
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

test('statistics translations require the English fallback and leave other lines checked', () => {
  const path = 'web/src/i18n/service.ts';
  const source = [
    '  if (!russian) return `Statistics ${operation} returned ${status}`;',
    "  return operation === 'request'",
    '    ? `Запрос статистики вернул код ${status}`',
    '    : `Обновление статистики вернуло код ${status}`;',
    "const unrelated = 'Ошибка';",
  ].join('\n');
  expect(languageIssues(path, source)).toEqual([5]);
  expect(languageIssues(path, source.replace('!russian', 'russian'))).toEqual([3, 4, 5]);
  expect(languageIssues(path, source.replace('Statistics', 'Статистика'))).toContain(1);
  expect(
    languageIssues(
      'web/src/i18n/service.test.ts',
      "expect(botReason('сбой запуска')).toBe('Launch failed');",
    ),
  ).toEqual([]);
});

test('only explicitly translated assertions may expect Russian messages', () => {
  const engine = `expect(translateEngine(reason)).toBe(
    'Ошибка',
  );
  expect(reason).toBe('Ошибка');
  expect(translateEngine('Ошибка')).toBe('Ошибка');`;
  expect(languageIssues('server/engine/messages.test.ts', engine)).toEqual([4, 5]);
  const shortage = `expect(snapshotShortage(view, true)).toBe('Ошибка');
    expect(snapshotShortage(view)).toBe('Ошибка');
    expect(snapshotShortage(view, false)).toBe('Ошибка');`;
  expect(languageIssues('web/src/lib/dejavu-options.test.ts', shortage)).toEqual([2, 3]);
});

test('legacy slot recognition and journal migration do not allow Russian defaults', () => {
  const slot = '  ? /^(?:Navigator #|Штурман №)[1-9]\\d*$/u.test(slot.name)';
  expect(
    languageIssues('server/engine/bot-slot-patch.ts', `${slot}\nconst name = 'Штурман №1';`),
  ).toEqual([2]);
  const record = `countryNameRu: 'Россия',
    countryName: 'Россия',
    countryNameRu: 'Россия', finding: 'Дорога',`;
  expect(languageIssues('server/engine/journal.test.ts', record)).toEqual([2, 3]);
});

test('English service builders stay checked alongside pairs and Russian output templates', () => {
  const rules = [
    "const areas = new Map([['World', 'Весь мир']]);",
    'export function emptyRegion() { return `Ошибка`; }',
    'export function noPanorama(region: string) { return `No panorama: ${region} здесь`; }',
    "const counts = 'доступно';",
    'export function translateRules(message: string) {',
    '  const totals = `доступно ${message}`;',
    "  if (message === 'Ошибка') return `После фильтрации ${totals}`;",
    '  return `Ошибка ${message ?? "Ошибка"}`;',
    '}',
  ].join('\n');
  expect(languageIssues('shared/i18n/rules.ts', rules)).toEqual([2, 3, 4, 7, 8]);
});

test('translator output does not exempt other shared literals', () => {
  const engine = [
    "const messages = { ready: ['Ready', 'Готов'] }; const other = 'Ошибка';",
    'function translateEngine(name: string) { return `Харнесс ${name} недоступен`; }',
    'function harnessUnavailable(name: string) { return `Харнесс ${name} недоступен`; }',
    "const unrelated = ['Ready', 'Готов'];",
  ].join('\n');
  expect(languageIssues('shared/i18n/engine.ts', engine)).toEqual([1, 3, 4]);
  const vision = 'function translateVision(code: string) { return `Код ${code}`; }';
  expect(languageIssues('shared/i18n/vision.ts', vision)).toEqual([]);
  expect(
    languageIssues('shared/i18n/vision.ts', vision.replace('translateVision', 'report')),
  ).toEqual([1]);
});

test('web catalog exceptions distinguish status, preset and conditional translation sides', () => {
  const bots = [
    "status('Finished turn', 'завершил ход');",
    "status('Ошибка', 'Ошибка');",
    "const en = 'Ошибка';",
    "const label = isRu ? pluralizeRu(n, 'ход', 'хода', 'ходов') : 'turn';",
    "const bad = isRu ? text('Ошибка', 'Ошибка') : 'Error';",
  ].join('\n');
  expect(languageIssues('web/src/i18n/bots.ts', bots)).toEqual([2, 3, 5]);
  const lobby = [
    'const presetLabels = new Map([',
    "  ['Второй шанс', 'Second chance'],",
    "  ['Урок географии', 'Урок географии'],",
    ']);',
    'if (isRu) return `Сыграно ${rounds}`;',
    'return `Сыграно ${rounds}`;',
  ].join('\n');
  expect(languageIssues('web/src/i18n/lobby.ts', lobby)).toEqual([3, 6]);
});
