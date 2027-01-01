import { expect, test } from 'bun:test';
import {
  botProblem,
  harnessUnavailable,
  incompleteHistory,
  quotaExceeded,
  translateEngine,
} from '../../shared/i18n/engine.ts';
import { apiRoleProblem } from '../../shared/play-style.ts';

test('engine warnings keep the record counts and recognize only known harnesses', () => {
  expect(translateEngine(incompleteHistory(0, 3))).toBe(
    'История побед неполная: новых записей — 0, повреждённых — 3.',
  );
  expect(translateEngine(harnessUnavailable('agy'))).toBe('Харнесс agy недоступен');
  expect(translateEngine(harnessUnavailable('not-a-harness'))).toBeUndefined();
  expect(translateEngine(`Note: ${incompleteHistory(0, 3)}`)).toBeUndefined();
});

test('a bot name stays literal when the engine adds a role or availability warning', () => {
  const name = 'Север”: #1';
  const reason = apiRoleProblem({ harness: 'api', playStyle: 'detective' });
  expect(translateEngine(botProblem(name, reason))).toBe(
    `ИИ-бот «${name}»: Модели API поддерживают только стиль «Интуит».`,
  );
  expect(translateEngine(botProblem(name))).toBe(`ИИ-бот «${name}» недоступен в текущей среде`);
  expect(translateEngine(botProblem(name, 'user input'))).toBeUndefined();
});

test('quota totals retain Static API and reject repeated or reordered metrics', () => {
  const api = quotaExceeded('staticRequests', 1, 2, 2);
  const map = quotaExceeded('mapLoads', 4, 1, 4);
  expect(translateEngine(`${api}; ${map}`)).toBe('Static API: 1 + 2 > 2; Карты: 4 + 1 > 4');
  expect(translateEngine(`${map}; ${api}`)).toBeUndefined();
  expect(translateEngine(`${map}; ${map}`)).toBeUndefined();
});
