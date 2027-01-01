import { expect, type Page } from '@playwright/test';
import { test } from './russian-ui';
import { apiStartProblem } from '../../shared/api-opponents';
import type {
  ApiModelInfo,
  BotSlotLobbyView,
  ClientMessage,
  ServerMessage,
} from '../../shared/protocol';
import { assertNoHorizontalOverflow, startIsolatedFakeServer } from './helpers';

type State = Extract<ServerMessage, { type: 'state' }>;
const free = 'vision/example:free';
const arena = 'native/vision+arena';
const extra = 'operator/vision';
const zeroArena = 'native/zero+arena';
const zeroExtra = 'operator/zero';
const zeroRates = { inputUsdPerMillion: 0, outputUsdPerMillion: 0 };

function snapshot(state: State, bot: BotSlotLobbyView, models: ApiModelInfo[]): State {
  const view = structuredClone(state.view);
  view.bots = [bot];
  if (models.length) {
    view.availableHarnesses.push({
      id: 'api',
      models: models.map(({ id }) => id),
      apiModels: models,
      available: true,
      readsOwnerFiles: false,
    });
  }
  const problem = apiStartProblem(bot, view.availableHarnesses);
  if (problem) view.startBlockedReasons.unshift(problem);
  return { ...state, view, serverNow: Date.now() };
}

function visionResult(
  slot: BotSlotLobbyView,
  models: ApiModelInfo[],
  passed: boolean | string,
): ServerMessage {
  if (typeof passed === 'string') {
    return {
      type: 'vision_check_result',
      botId: slot.id,
      passed: false,
      message: passed,
      elapsedMs: 0,
      serverNow: Date.now(),
    };
  }
  const { id: botId, model, imageSize, effort } = slot;
  const apiCheckId = models.find((entry) => entry.id === model)?.checkId;
  const error = passed ? undefined : 'Модель не вызвала инструмент.';
  slot.lastVisionCheck = {
    model,
    imageSize,
    effort,
    apiCheckId,
    passed,
    error,
    elapsedMs: 3000,
    checkedAt: new Date().toISOString(),
  };
  return {
    type: 'vision_check_result',
    botId,
    passed,
    message: error ?? 'Готово',
    elapsedMs: 3000,
    serverNow: Date.now(),
  };
}

// Only the join flow uses the isolated room. Never forward a vision request or API slot to it.
async function interceptApi(page: Page) {
  const models: ApiModelInfo[] = [];
  let requestedCheckId: string | undefined;
  let refresh: (() => void) | undefined;
  let pending: ((result: boolean | string) => void) | undefined;
  await page.routeWebSocket('**/*', (socket) => {
    const room = socket.connectToServer();
    let bot: BotSlotLobbyView | undefined;
    const send = (reply: ServerMessage) => {
      socket.send(JSON.stringify(reply));
    };
    room.onMessage((message) => {
      const reply = JSON.parse(message.toString()) as ServerMessage;
      if (reply.type !== 'state' || !reply.view.viewerIsHost || !reply.view.bots[0]) {
        socket.send(message);
        return;
      }
      bot ??= reply.view.bots[0];
      const slot = bot;
      refresh = () => {
        send(snapshot(reply, slot, models));
      };
      refresh();
    });
    socket.onMessage((message) => {
      const command = JSON.parse(message.toString()) as ClientMessage;
      if (command.type !== 'update_bot' && command.type !== 'check_bot_vision') {
        room.send(message);
        return;
      }
      if (!bot || command.botId !== bot.id) throw new Error('Unexpected bot');
      send({ type: 'ack', seq: command.seq, result: 'ok', serverNow: Date.now() });
      if (command.type === 'update_bot') {
        Object.assign(bot, command.patch);
        if (command.patch.harness === 'api' && !command.patch.model) bot.model = free;
        refresh?.();
        return;
      }
      const slot = bot;
      requestedCheckId = command.apiCheckId;
      pending = (passed) => {
        const result = visionResult(slot, models, passed);
        refresh?.();
        send(result);
      };
    });
  });
  return {
    publish() {
      models.push(
        { id: free, source: 'free', checkId: 'free-1' },
        { id: arena, source: 'arena', checkId: 'arena-1' },
        { id: zeroArena, source: 'arena', checkId: 'arena-zero', ...zeroRates },
        {
          id: extra,
          source: 'configured',
          checkId: 'extra-1',
          inputUsdPerMillion: 2.5,
          outputUsdPerMillion: 10,
        },
        { id: zeroExtra, source: 'configured', checkId: 'extra-zero', ...zeroRates },
      );
      refresh?.();
    },
    finish(passed: boolean | string) {
      if (!pending) throw new Error('No pending vision check');
      pending(passed);
      pending = undefined;
    },
    waiting: () => !!pending,
    requestedCheckId: () => requestedCheckId,
    changeRoute() {
      for (const entry of models) entry.checkId += '-new';
      refresh?.();
    },
  };
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function openSettings(page: Page): Promise<void> {
  await button(page, 'Список ИИ').click();
  await button(page, 'Настройки: Клод').click();
}

async function selectApi(page: Page): Promise<void> {
  const effort = page.getByRole('combobox', { name: 'Усилия (effort)' });
  await expect(effort).toBeVisible();
  await button(page, 'Детектив').click();
  for (const name of ['CLI-харнесс мозга', 'CLI-харнесс глаз']) {
    const cli = page.getByRole('combobox', { name });
    await expect(cli).toBeVisible();
    await expect(cli.locator('option[value="api"]')).toHaveCount(0);
  }
  await button(page, 'Интуит').click();
  await page.getByRole('combobox', { name: 'Харнесс (CLI или API)' }).selectOption('api');
  const model = page.getByRole('combobox', { name: 'Модель API' });
  await expect(button(page, 'Детектив')).toBeDisabled();
  await expect(effort).toHaveCount(0);
  await expect(model.locator('option')).toHaveText([
    `${free} · бесплатно`,
    `${arena} · цена неизвестна`,
    `${zeroArena} · вход $0 · выход $0 за 1 млн токенов`,
    `${extra} · вход $2,5 · выход $10 за 1 млн токенов`,
    `${zeroExtra} · вход $0 · выход $0 за 1 млн токенов`,
  ]);
  for (const label of ['OpenRouter · бесплатно', 'Arena', 'Добавлены владельцем']) {
    await expect(model.locator(`optgroup[label="${label}"]`)).toHaveCount(1);
  }
  await expect(page.getByRole('textbox', { name: /Модель/ })).toHaveCount(0);
  await model.selectOption(extra);
  await expect(model).toHaveAccessibleDescription(
    `${extra} · вход $2,5 · выход $10 за 1 млн токенов`,
  );
  await expect(page.getByText(/Проверка и игра могут быть платными/)).toBeVisible();
  for (const id of [zeroArena, zeroExtra]) {
    await model.selectOption(id);
    await expect(model).toHaveAccessibleDescription(`${id} · вход $0 · выход $0 за 1 млн токенов`);
    await expect(page.getByText(/Проверка и игра могут быть платными/)).toBeVisible();
  }
  await model.selectOption(arena);
  await expect(model).toHaveAccessibleDescription(`${arena} · цена неизвестна`);
}

test('API requires the current vision and tools check and only offers approved Intuit models', async ({
  page,
}) => {
  const room = await startIsolatedFakeServer({ seedBot: true });
  try {
    const api = await interceptApi(page);
    await page.goto(room.hostUrl);
    await page.getByLabel('Ваше имя').fill('Луна');
    await page.getByTestId('diagnostics-consent').check();
    await button(page, 'Войти').click();
    await button(page, 'Понятно').click();
    await openSettings(page);
    const cli = page.getByRole('combobox', { name: 'CLI-харнесс' });
    await expect(cli).toBeVisible();
    await expect(cli.locator('option[value="api"]')).toHaveCount(0);
    api.publish();
    await expect(page.getByRole('combobox', { name: 'Харнесс (CLI или API)' })).toBeVisible();
    await selectApi(page);
    const verify = button(page, 'Проверить зрение');
    await expect(verify).toHaveAccessibleDescription(/код на картинке и вызвать инструменты/);
    await expect(verify).toHaveAccessibleDescription(/Перед игрой нажмите/);
    await verify.click();
    await expect(button(page, 'Проверяем зрение…')).toBeDisabled();
    await expect(page.getByRole('combobox', { name: 'Модель API' })).toBeDisabled();
    await expect.poll(api.waiting).toBe(true);
    expect(api.requestedCheckId()).toBe('arena-1');
    const skipped = 'Лимит процессов ИИ занят. Повторите проверку позже.';
    api.finish(skipped);
    await expect(verify).toHaveAccessibleDescription(/Лимит процессов ИИ занят/);
    await verify.click();
    await expect.poll(api.waiting).toBe(true);
    api.finish(false);
    await expect(page.getByText(/повторите проверку или выберите другую модель/)).toContainText(
      'Модель не вызвала инструмент.',
    );
    await verify.click();
    await expect.poll(api.waiting).toBe(true);
    api.finish(true);
    await expect(page.getByText('Проверка пройдена', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Настройки: Клод')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Начать')).toBeEnabled();
    api.changeRoute();
    await expect(button(page, 'Начать')).toBeDisabled();
    await openSettings(page);
    await expect(page.getByText('Проверка пройдена', { exact: true })).toHaveCount(0);
    await expect(verify).toHaveAccessibleDescription(/Перед игрой нажмите/);
    await expect(verify).toHaveAccessibleDescription(/Предыдущая проверка больше не действует/);
    await verify.click();
    await expect.poll(api.waiting).toBe(true);
    expect(api.requestedCheckId()).toBe('arena-1-new');
    api.changeRoute();
    api.finish('Параметры слота изменились во время проверки');
    await expect(verify).toHaveAccessibleDescription(
      /Параметры слота изменились во время проверки/,
    );
    await page.setViewportSize({ width: 375, height: 812 });
    await assertNoHorizontalOverflow(page);
  } finally {
    await room.stop();
  }
});
