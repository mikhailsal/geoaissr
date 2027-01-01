import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const cyrillic = /\p{Script=Cyrillic}/u;
const source = /\.(?:[cm]?[jt]sx?|svelte|css|html|svg|jsonl?|mdx?|txt|sh|ya?ml)$/i;

// Only these modules mix locales. In particular, en.ts and new files are English by default.
const bilingual = new Set([
  'web/src/i18n/bots.ts',
  'web/src/i18n/format.ts',
  'web/src/i18n/geography.ts',
  'web/src/i18n/lobby.ts',
  'web/src/i18n/messages.ts',
  'web/src/i18n/results.ts',
  'web/src/i18n/round.ts',
  'web/src/i18n/shell.ts',
  'web/src/i18n/statistics.ts',
  'web/src/i18n/wardrobe-options.ts',
  'web/src/i18n/wardrobe.ts',
  'shared/i18n/engine.ts',
  'shared/i18n/rules.ts',
  'shared/i18n/vision.ts',
  'shared/i18n/wire.ts',
]);

function variable(node: ts.Node, name: string): boolean {
  return ts.isVariableDeclaration(node) && node.name.getText() === name;
}

function mapPair(node: ts.ArrayLiteralExpression, name: string): boolean {
  const rows = node.parent;
  return (
    ts.isArrayLiteralExpression(rows) &&
    ts.isNewExpression(rows.parent) &&
    rows.parent.expression.getText() === 'Map' &&
    variable(rows.parent.parent, name)
  );
}

// Match only the output expressions of known translators, not their English patterns,
// comparisons, interpolated arguments or the service builders alongside them.
function translatedTemplate(path: string, node: ts.TemplateExpression): boolean {
  const owner = ts.findAncestor(node, ts.isFunctionLike);
  if (!owner || !ts.isFunctionDeclaration(owner)) return false;
  const name = owner.name?.text;
  const parent = node.parent;
  if (path === 'shared/i18n/rules.ts' && name === 'translateRules') {
    return (
      ts.isReturnStatement(parent) || variable(parent, 'totals') || variable(parent, 'translated')
    );
  }
  if (path === 'shared/i18n/vision.ts')
    return name === 'translateVision' && ts.isReturnStatement(parent);
  if (path !== 'shared/i18n/engine.ts') return false;
  if (name === 'translateBot' || name === 'translateEngine') return ts.isReturnStatement(parent);
  return (
    name === 'translateSettings' &&
    ts.isCallExpression(parent) &&
    parent.expression.getText() === 'notices.push'
  );
}

function russianPair(path: string, node: ts.StringLiteralLike): boolean {
  const pair = node.parent;
  if (!ts.isArrayLiteralExpression(pair) || pair.elements.length !== 2) return false;
  const first = pair.elements.at(0);
  if (path === 'web/src/i18n/lobby.ts') return node === first && mapPair(pair, 'presetLabels');
  if (!path.startsWith('shared/') || node !== pair.elements[1] || !first) return false;
  if (ts.isStringLiteralLike(first)) {
    return (
      ts.isPropertyAssignment(pair.parent) ||
      (path === 'shared/i18n/rules.ts' && mapPair(pair, 'areas'))
    );
  }
  return (
    path === 'shared/i18n/engine.ts' &&
    /^quotaLabels\.(?:panoLoads|mapLoads)$/.test(first.getText())
  );
}

function localizedValue(path: string, node: ts.StringLiteralLike): boolean {
  const parent = node.parent;
  if (russianPair(path, node)) return true;
  if (path === 'web/src/i18n/geography.ts' && ts.isPropertyAssignment(parent)) {
    return parent.initializer === node && variable(parent.parent.parent, 'russianAreas');
  }
  if (path === 'web/src/i18n/shell.ts')
    return (
      ts.isPropertyAssignment(parent) &&
      parent.name.getText() === 'russian' &&
      node.text === 'Русский'
    );
  if (path === 'web/src/i18n/round.ts')
    return variable(parent, 'fakeStreetSign') && node.text === 'ПРОСПЕКТ · 55°N';
  return (
    path === 'web/src/i18n/bots.ts' &&
    variable(parent, 'ru') &&
    node.text === 'ошибка процесса (код '
  );
}

// Mask only localized literal tokens. Keep line offsets, comments and adjacent code intact.
function withoutTranslations(path: string, text: string): string {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const chars = text.split('');
  function mask(node: ts.Node): void {
    for (let i = node.getStart(file); i < node.end; i++) {
      if (chars[i] !== '\n') chars[i] = ' ';
    }
  }
  function visit(node: ts.Node, russian = false): void {
    if (ts.isStringLiteralLike(node) && (russian || localizedValue(path, node))) mask(node);
    if (ts.isTemplateExpression(node) && (russian || translatedTemplate(path, node))) {
      mask(node.head);
      for (const span of node.templateSpans) mask(span.literal);
    }
    if (path.startsWith('shared/')) {
      ts.forEachChild(node, (child) => {
        visit(child);
      });
      return;
    }
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText(file);
      if (
        name === 'text' ||
        name === 'option' ||
        (name === 'status' && path === 'web/src/i18n/bots.ts')
      ) {
        const translation = node.arguments[1];
        if (translation) visit(translation, true);
        return;
      }
    }
    if (
      ts.isConditionalExpression(node) &&
      ['isRu', 'russian'].includes(node.condition.getText(file))
    ) {
      visit(node.whenTrue, true);
      return;
    }
    if (
      ts.isIfStatement(node) &&
      node.expression.getText(file) === 'isRu' &&
      ts.isReturnStatement(node.thenStatement)
    ) {
      ts.forEachChild(node, (child) => {
        visit(child, child === node.thenStatement);
      });
      return;
    }
    ts.forEachChild(node, (child) => {
      visit(child, russian);
    });
  }
  visit(file);
  return chars.join('');
}

// Historical records, localized assertions, and quoted user/bot text.
const fixtures = new Set([
  'scripts/check-language.test.ts',
  'scripts/check-pushed-env.test.ts',
  'server/bots/issue-003.regression-2.test.ts',
  'server/engine/dejavu-pool.test.ts',
  'server/storage/match-migration.test.ts',
  'server/storage/snapshots.test.ts',
  'shared/colors.test.ts',
  'shared/detective-report.test.ts',
  'shared/regions.test.ts',
  'shared/score.test.ts',
  'web/src/lib/detective-format.test.ts',
  'web/src/lib/journal-format.test.ts',
  'web/src/lib/play-style.test.ts',
  'web/tests/ui-language.spec.ts',
]);

// Helpers shared by the Russian Playwright scenarios do not import the fixture themselves.
const browserHelpers = new Set(
  [
    'account-rooms-helpers',
    'bot-journal-fixture',
    'flag-history',
    'full-room',
    'helpers',
    'lobby-navigation',
    'location-links',
    'replay-layout',
    'results-fixture',
    'results-screens',
    'round-density',
    'round-roster',
    'statistics-bot-log',
    'statistics-wins',
    'storage-recovery-helpers',
  ].map((name) => `web/tests/${name}.ts`),
);

function localizedTest(path: string, text: string): boolean {
  if (fixtures.has(path) || browserHelpers.has(path)) return true;
  if (/^(?:web\/src|shared)\/i18n\/[^/]+\.test\.ts$/.test(path)) return true;
  return (
    /^web\/tests\/.*\.ts$/.test(path) && /^import \{[^}]+\} from ['"]\.\/russian-ui['"]/m.test(text)
  );
}

// Reused participant, room, and bot names. New multilingual fixtures can also mark a
// single test line with a reason, without exempting the rest of the test file.
const names = new Set(
  `Алиса Алёна Анна Атлас Боб Борис Бот Вера Восток Гена Гость Зависший
ИИ Игрок Ира Клод Кодекс Лейла Лена Лиса Мария Маша Миша Модель Нина Оля Паша Перевал Пилот
Призрак Саша Север Сыщик Тасс ТестБот Хост Штурман Яна`.split(/\s+/),
);

function testFixture(path: string, line: string): boolean {
  if (/\/\/ language-fixture: \S/.test(line)) return true;
  if (path === 'server/engine/dejavu-archive-reload.test.ts') {
    return !cyrillic.test(line.replace("countryNameRu: 'Россия'", ''));
  }
  if (path === 'server/engine/api-admission.test.ts' && line.includes('Штурман №2 А')) return true;
  if (path === 'server/engine/copy-bot.test.ts' && line.includes("'а'.repeat")) return true;
  if (path === 'server/paths.test.ts' && line.includes("'бот'")) return true;
  if (['server/storage/adapter-client.test.ts', 'server/storage/cutover.test.ts'].includes(path))
    return !cyrillic.test(line.replaceAll('я', ''));
  const rest = line.replace(/\bnick: (?:'[^']*'|"[^"]*")/g, '');
  return [...rest.matchAll(/\p{Script=Cyrillic}+/gu)].every((match) => names.has(match[0]));
}

// Only the expected literal of an explicitly translated result may be Russian.
function withoutTranslatedExpectations(path: string, text: string): string {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest);
  let result = text;
  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { expression: assertion, name } = node.expression;
      const expected = node.arguments[0];
      if (
        name.text === 'toBe' &&
        ts.isCallExpression(assertion) &&
        assertion.expression.getText(file) === 'expect' &&
        expected &&
        (ts.isStringLiteral(expected) || ts.isTemplateExpression(expected)) &&
        translatedCall(path, assertion.arguments[0], file)
      ) {
        const start = expected.getStart(file);
        const end = expected.getEnd();
        result =
          result.slice(0, start) +
          result.slice(start, end).replace(/[^\n]/g, ' ') +
          result.slice(end);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
  return result;
}

function translatedCall(
  path: string,
  actual: ts.Expression | undefined,
  file: ts.SourceFile,
): boolean {
  if (!actual || !ts.isCallExpression(actual)) return false;
  if (path === 'server/engine/messages.test.ts')
    return actual.expression.getText(file) === 'translateEngine';
  return (
    actual.expression.getText(file) === 'snapshotShortage' &&
    actual.arguments[1]?.kind === ts.SyntaxKind.TrueKeyword
  );
}

function withoutData(path: string, text: string): string {
  switch (path) {
    case 'server/engine/journal.test.ts':
      return text.replace("countryNameRu: 'Россия'", '');
    case 'server/engine/messages.test.ts':
    case 'web/src/lib/dejavu-options.test.ts':
      return withoutTranslatedExpectations(path, text);
    case 'web/src/i18n/service.ts':
      // Statistics is the only inline translation, after the English early return.
      return text.replace(
        [
          'if (!russian) return `Statistics ${operation} returned ${status}`;',
          "  return operation === 'request'",
          '    ? `Запрос статистики вернул код ${status}`',
          '    : `Обновление статистики вернуло код ${status}`;',
        ].join('\n'),
        (block) => block.replace(/[^\n]/g, ''),
      );
    case 'docs/evals/dataset/ATTRIBUTION.md':
    case 'docs/evals/dataset/manifest.json':
      return text.replace('Пятиэтажки на Фестивальной улице (24477717211).jpg', '');
    case 'shared/reply-languages.ts':
      return text.replace("nativeName: 'Українська'", '').replace("nativeName: 'Русский'", '');
    case 'shared/bot-tools.ts':
      return text.replace(/^ {2}'ИИ (?:Клод|Кодекс|Агент|[123])',$/gm, '');
    case 'server/engine/bot-slot-patch.ts':
      return text.replace('/^(?:Navigator #|Штурман №)[1-9]\\d*$/u', '');
    case 'shared/legacy-countries.ts':
      return text.replace(/^ {2}\['[^']+', '[A-Z]{3}'\],$/gm, '');
    case 'shared/colors.ts':
    case 'shared/detective-report.ts':
      return text.replace(/\b(?:labelRu|ru): '[^']*'/g, '');
    case 'shared/avatar-presets.json':
      // The English look names live in web/src/i18n/wardrobe.ts.
      return text.replace(/"label": "[^"]*"/g, '');
    case 'shared/dejavu.ts':
      return text.replace(/^ {2}'[^']+': \{/gm, '');
    case 'shared/maps.ts':
      return text.replace(
        /^export (?:const MAP_\w+_RU:|function getMapPromptNoteRu\()[\s\S]*?^\}/gm,
        (block) => block.replace(/[^\n]/g, ''),
      );
    default:
      return text;
  }
}

export function languageIssues(path: string, text: string): number[] {
  if (!source.test(path) || !cyrillic.test(text)) return [];
  if (
    ['CHANGELOG.md', 'PLAN.md', 'web/src/i18n/russian.ts', 'scripts/check-language.ts'].includes(
      path,
    )
  )
    return [];
  if (localizedTest(path, text)) return [];
  const test =
    /\.(?:test|spec)\.ts$/.test(path) || path === 'server/storage/statistics-fixtures.ts';
  const issues: number[] = [];
  const checked = bilingual.has(path) ? withoutTranslations(path, text) : withoutData(path, text);
  checked.split('\n').forEach((line, index) => {
    if (cyrillic.test(line) && !(test && testFixture(path, line))) issues.push(index + 1);
  });
  return issues;
}

if (import.meta.main) {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { encoding: 'utf8' },
  );
  for (const path of files.split('\0')) {
    if (!source.test(path)) continue;
    for (const line of languageIssues(path, readFileSync(path, 'utf8'))) {
      console.error(
        `${path}:${line}: unexpected Cyrillic; keep English defaults and move Russian UI copy into localized modules`,
      );
      process.exitCode = 1;
    }
  }
}
