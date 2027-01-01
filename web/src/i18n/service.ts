import type {
  BotSlotLobbyView,
  ClientViewState,
  RoundResultEntryView,
  ServerMessage,
} from '$shared/protocol';
import { engine } from '../../../shared/i18n/engine';
import { russianServiceMessage } from '../../../shared/i18n/service';
import { isRu } from './locale';

export function serviceMessage(message: string, russian = isRu): string {
  return russian ? russianServiceMessage(message) : message;
}

// Older replays stored the Russian exhaustion message before the wire switched to English.
export function matchStopReason(reason: string, russian = isRu): string {
  if (!russian && reason === engine.ru.get(engine.en.exhausted)) return engine.en.exhausted;
  return serviceMessage(reason, russian);
}

// Statistics failures have no response body. Never process archived answers as messages.
export function statisticsFailure(
  operation: 'request' | 'update',
  status: number,
  russian = isRu,
): string {
  if (!russian) return `Statistics ${operation} returned ${status}`;
  return operation === 'request'
    ? `Запрос статистики вернул код ${status}`
    : `Обновление статистики вернуло код ${status}`;
}

// Copy only the paths to changed fields, not every snapshot, journal or participant.
function replace<T, K extends keyof T>(source: T, key: K, value: T[K]): T {
  return source[key] === value ? source : { ...source, [key]: value };
}

function translatedList<T>(items: T[], translate: (item: T) => T): T[] {
  let result = items;
  items.forEach((item, index) => {
    const translated = translate(item);
    if (translated === item) return;
    if (result === items) result = items.slice();
    result[index] = translated;
  });
  return result;
}

function messages<T extends object>(source: T, ...keys: (keyof T)[]): T {
  let result = source;
  for (const key of keys) {
    const text = source[key];
    if (typeof text !== 'string') continue;
    const translated = russianServiceMessage(text);
    if (translated !== text) result = { ...result, [key]: translated };
  }
  return result;
}

function botSlot(bot: BotSlotLobbyView): BotSlotLobbyView {
  const slot = messages(bot, 'disabledReason');
  return bot.lastVisionCheck
    ? replace(slot, 'lastVisionCheck', messages(bot.lastVisionCheck, 'error'))
    : slot;
}

function resultEntry(entry: RoundResultEntryView): RoundResultEntryView {
  return entry.isAi ? messages(entry, 'terminationReason') : entry;
}

function roomState(view: ClientViewState): ClientViewState {
  let state = messages(view, 'settingsNotice', 'quotaWarning', 'matchWriteError', 'winsWarning');
  state = replace(
    state,
    'startBlockedReasons',
    translatedList(view.startBlockedReasons, russianServiceMessage),
  );
  state = replace(state, 'tunnel', messages(view.tunnel, 'errorReason'));
  state = replace(state, 'quota', messages(view.quota, 'resetReason', 'exceedsMessage'));
  state = replace(state, 'bots', translatedList(view.bots, botSlot));
  state = replace(
    state,
    'availableHarnesses',
    translatedList(view.availableHarnesses, (harness) =>
      messages(harness, 'reason', 'versionWarning'),
    ),
  );
  const { loading, active, results } = view;
  if (loading) state = replace(state, 'loading', messages(loading, 'prepError'));
  if (active) {
    const progress = translatedList(active.botProgress, (bot) => messages(bot, 'abortReason'));
    state = replace(state, 'active', replace(active, 'botProgress', progress));
  }
  if (results) {
    const entries = translatedList(results.entries, resultEntry);
    state = replace(state, 'results', replace(results, 'entries', entries));
  }
  return state;
}

/** Only server-owned display fields. In particular, mapsError and diagnosticsTail are opaque. */
export function localizeServerMessage(message: ServerMessage, russian = isRu): ServerMessage {
  if (!russian) return message;
  switch (message.type) {
    case 'hello_error':
    case 'join_error':
    case 'profile_login_error':
    case 'diagnostics_error':
    case 'ack':
    case 'vision_check_result':
      return messages(message, 'message');
    case 'state':
      return replace(message, 'view', roomState(message.view));
    case 'final_bot_card':
      return message.entry ? replace(message, 'entry', resultEntry(message.entry)) : message;
    default:
      return message;
  }
}
