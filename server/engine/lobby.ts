import { dejavuFiltersSchema } from '../../shared/dejavu.ts';
import { roomHumanCapacity } from '../rooms/activity.ts';
import { isDynamicGoal } from '../../shared/match-goals.ts';
import { clearGhostLobby } from './ghost-lobby.ts';
import { reclaimExistingPlayer } from './reclaim.ts';
import { cameraPatch, planMixedCamera } from './camera.ts';
import { BOT_NAME_MAX_LEN, PRESET_CONFIGS, type DifficultyPreset } from '../../shared/bot-tools.ts';
import { avatarAppearanceSchema, type AvatarAppearance } from '../../shared/avatar.ts';
import { occupiedSeats, remainingBotSeats, nextBotColor } from './seats.ts';
import { MAX_SAVED_BOTS, type LobbySettingsPatch } from '../../shared/protocol.ts';
import type { FrameSize } from '../../shared/nmpz.ts';
import { apiRoleProblem } from '../../shared/play-style.ts';
import { apiModelCheckId } from './bot-eligibility.ts';
import { replyLanguageSchema } from '../../shared/reply-languages.ts';
import { isKnownRegion } from '../../shared/regions.ts';
import {
  cameraSelectionFields,
  lastRoundGrowthStart,
  roundGrowthSettingsSchema,
  type BotSlotConfig,
  type HarnessId,
  type SettingsFile,
} from '../../shared/storage-schemas.ts';
import {
  defaultSlotName,
  hasDefaultSlotName,
  eyesPatchInvalid,
  keepVisionCheck,
  mergeBotSlotPatch,
} from './bot-slot-patch.ts';
import type { PlayerState, ReduceOutput, RoomState } from './types.ts';

let botSeqCounter = 0;

export function newBotDefaults(state: RoomState): {
  harness: HarnessId;
  model: string;
  enabled: boolean;
  disabledReason?: string;
} {
  const { availableHarnesses } = state;
  const usable = availableHarnesses.find((h) => h.available);
  if (usable) {
    return {
      harness: usable.id,
      model:
        usable.models[0] ??
        (usable.id === 'claude'
          ? 'claude-haiku-5-5'
          : usable.id === 'codex'
            ? 'gpt-6-luna'
            : 'gemini-3.8-flash-low'),
      enabled: usable.id !== 'api' && remainingBotSeats(state) > 0,
    };
  }
  const first = availableHarnesses[0];
  return {
    harness: first?.id ?? 'claude',
    model: first?.models[0] ?? 'claude-haiku-5-5',
    enabled: false,
    disabledReason: first?.reason ?? 'нет доступных харнессов',
  };
}

function enforceMinRoundWithBots(settings: SettingsFile): {
  settings: SettingsFile;
  notice?: string;
} {
  const hasEnabledBot = settings.bots.some((b) => b.enabled);
  if (!hasEnabledBot || settings.roundDurationSec >= 60) {
    return { settings };
  }
  return {
    settings: { ...settings, roundDurationSec: 60 },
    notice: 'Длительность раунда поднята до 60 с: минимальное время при игре с ИИ',
  };
}

/**
 * Keeps the growth start inside the match: a start past the last round (typed, or left behind by
 * fewer rounds) moves to the last round, and the host reads about it when growth is on.
 */
function clampRoundGrowthStart(settings: SettingsFile, notices: string[]): SettingsFile {
  if (isDynamicGoal(settings)) return settings;
  const last = lastRoundGrowthStart(settings.rounds);
  if (settings.roundGrowthStartRound <= last) return settings;
  // With one round there is no round to grow; the lobby hint says so instead.
  if (settings.roundGrowthEnabled && last === settings.rounds) {
    notices.push(`Рост очков начнётся с раунда ${last}: это последний раунд партии`);
  }
  return { ...settings, roundGrowthStartRound: last };
}

/** Fixed rounds and score share one growth rule; damage remembers a separate one. */
function growthForGoal(settings: SettingsFile, patch: LobbySettingsPatch): SettingsFile {
  const damage = patch.winCondition === 'damage';
  if (patch.winCondition === undefined || damage === (settings.winCondition === 'damage')) {
    return settings;
  }
  const defaults = roundGrowthSettingsSchema.parse({});
  const saved = roundGrowthSettingsSchema.parse(settings);
  // A combined first switch can also supply the initial values for unused growth controls.
  if (
    damage &&
    !settings.otherGoalGrowth &&
    !saved.roundGrowthEnabled &&
    saved.roundGrowthPercent === defaults.roundGrowthPercent &&
    saved.roundGrowthStartRound === defaults.roundGrowthStartRound
  ) {
    saved.roundGrowthPercent = patch.roundGrowthPercent ?? saved.roundGrowthPercent;
    saved.roundGrowthStartRound = patch.roundGrowthStartRound ?? saved.roundGrowthStartRound;
  }
  return {
    ...settings,
    ...(settings.otherGoalGrowth ?? { ...defaults, roundGrowthEnabled: damage }),
    otherGoalGrowth: saved,
  };
}

export function handleUpdateLobby(
  state: RoomState,
  playerId: string,
  patch: LobbySettingsPatch,
): ReduceOutput {
  if (state.phase !== 'LOBBY') return { state, effects: [], ack: 'forbidden' };
  const player = state.players[playerId];
  if (!player?.isHost) return { state, effects: [], ack: 'forbidden' };

  if (
    'bots' in patch ||
    ('replyLanguage' in patch && !replyLanguageSchema.safeParse(patch.replyLanguage).success)
  ) {
    return { state, effects: [], ack: 'invalid' };
  }
  const { ghostMode = state.ghostMode, dejavuFilters, ...saved } = patch;
  const filters = dejavuFiltersSchema.optional().safeParse(dejavuFilters);
  if (!filters.success) return { state, effects: [], ack: 'invalid' };
  if (patch.ghostMode && (patch.map ?? state.settings.map) !== 'dejavu')
    return { state, effects: [], ack: 'invalid' };
  patch = saved;
  const hasEnabledBot = state.settings.bots.some((b) => b.enabled);
  let requestedDuration = patch.roundDurationSec ?? state.settings.roundDurationSec;
  // One patch can be corrected twice; the host reads about both.
  const notices: string[] = [];
  if (hasEnabledBot && requestedDuration < 60) {
    requestedDuration = 60;
    notices.push('Длительность раунда не может быть меньше 60 с при включённых ИИ');
  }

  // A country this build does not know (a stale client, a forged message) keeps the old region.
  let region = state.settings.region;
  if (patch.region !== undefined) {
    if (isKnownRegion(patch.region)) region = patch.region;
    else notices.push('Такого региона нет в этой версии игры. Обновите страницу');
  }
  const goal = { ...state.settings, ...patch };
  const pauseEveryRounds = isDynamicGoal(goal)
    ? goal.pauseEveryRounds
    : Math.min(goal.pauseEveryRounds, goal.rounds);
  if (patch.cameraModes !== undefined) {
    const modes = cameraSelectionFields.cameraModes.safeParse(patch.cameraModes);
    if (!modes.success) return { state, effects: [], ack: 'invalid' };
    patch = { ...patch, cameraModes: modes.data };
  }
  patch = cameraPatch(patch, state.settings);
  const nextSettings = clampRoundGrowthStart(
    {
      ...growthForGoal(state.settings, patch),
      ...patch,
      region,
      pauseEveryRounds,
      roundDurationSec: requestedDuration,
    },
    notices,
  );
  if (state.ghostMode && (!ghostMode || nextSettings.map !== 'dejavu'))
    state = clearGhostLobby(state);
  return {
    state: {
      ...state,
      ...(ghostMode && nextSettings.map === 'dejavu' && { ghostMode: true as const }),
      dejavuFilters:
        nextSettings.map === 'dejavu' && !ghostMode
          ? (filters.data ?? state.dejavuFilters)
          : undefined,
      dejavuUnfilteredCount: ghostMode ? undefined : state.dejavuUnfilteredCount,
      settings: nextSettings,
      cameraSchedule: planMixedCamera(nextSettings, state),
      settingsNotice: notices.join('. ') || undefined,
    },
    effects: [{ type: 'save_settings', settings: nextSettings }],
    ack: 'ok',
  };
}

function rejectBotAppend(state: RoomState, playerId: string): ReduceOutput | undefined {
  if (state.phase !== 'LOBBY' || !state.players[playerId]?.isHost) {
    return { state, effects: [], ack: 'forbidden' };
  }
  if (state.settings.bots.length >= MAX_SAVED_BOTS) {
    return { state, effects: [], ack: 'invalid' };
  }

  return undefined;
}

function copyName(source: BotSlotConfig, bots: BotSlotConfig[]): string {
  // The lobby numbers duplicate labels without turning a model name into a manual one.
  if (hasDefaultSlotName(source))
    return source.harness === 'api' ? defaultSlotName(source, bots) : source.name;
  for (let index = 2; ; index++) {
    const suffix = ` ${index}`;
    let stem = '';
    for (const character of source.name) {
      if (stem.length + character.length + suffix.length > BOT_NAME_MAX_LEN) break;
      stem += character;
    }
    const name = stem.trimEnd() + suffix;
    if (!hasDefaultSlotName({ ...source, name }) && !bots.some((bot) => bot.name === name))
      return name;
  }
}

export function handleCopyBot(state: RoomState, playerId: string, botId: string): ReduceOutput {
  const rejected = rejectBotAppend(state, playerId);
  if (rejected) return rejected;
  const source = state.settings.bots.find((bot) => bot.id === botId);
  if (!source) return { state, effects: [], ack: 'invalid' };

  const copy = mergeBotSlotPatch(
    structuredClone(source),
    { enabled: false },
    state.availableHarnesses,
    state.settings.bots,
  );
  delete copy.lastVisionCheck;
  delete copy.winResetAt;
  copy.name = copyName(source, state.settings.bots);
  return appendBot(state, copy);
}

export function handleAddBot(state: RoomState, playerId: string): ReduceOutput {
  const rejected = rejectBotAppend(state, playerId);
  if (rejected) return rejected;
  const def = newBotDefaults(state);
  const preset = PRESET_CONFIGS.amateur;
  return appendBot(state, {
    name: defaultSlotName(def, state.settings.bots),
    enabled: def.enabled,
    harness: def.harness,
    model: def.model,
    effort: preset.effort,
    moveLimit: preset.moveLimit,
    imageSize: preset.imageSize,
    budgetSec: Math.max(60, state.settings.roundDurationSec),
    difficultyPreset: 'amateur',
    personalityPreset: 'neutral',
    personalityText: '',
    disabledReason: def.disabledReason,
  });
}

function appendBot(state: RoomState, config: Omit<BotSlotConfig, 'id' | 'color'>): ReduceOutput {
  let id: string;
  do {
    id = `bot-${Date.now().toString(36)}-${++botSeqCounter}`;
  } while (state.settings.bots.some((bot) => bot.id === id));
  const newBot: BotSlotConfig = {
    ...config,
    id,
    color: nextBotColor(state),
  };

  const rawSettings: SettingsFile = {
    ...state.settings,
    bots: [...state.settings.bots, newBot],
  };
  const { settings, notice } = enforceMinRoundWithBots(rawSettings);
  return {
    state: { ...state, settings, settingsNotice: notice },
    effects: [{ type: 'save_settings', settings }],
    ack: 'ok',
  };
}

export function handleRemoveBot(state: RoomState, playerId: string, botId: string): ReduceOutput {
  if (state.phase !== 'LOBBY' || !state.players[playerId]?.isHost) {
    return { state, effects: [], ack: 'forbidden' };
  }
  const bots = state.settings.bots.filter((b) => b.id !== botId);
  if (bots.length === state.settings.bots.length) {
    return { state, effects: [], ack: 'invalid' };
  }
  const settings: SettingsFile = { ...state.settings, bots };
  return {
    state: { ...state, settings, settingsNotice: undefined },
    effects: [{ type: 'save_settings', settings }],
    ack: 'ok',
  };
}

export function handleUpdateBot(
  state: RoomState,
  playerId: string,
  botId: string,
  patch: Record<string, unknown>,
): ReduceOutput {
  if (state.phase !== 'LOBBY' || !state.players[playerId]?.isHost) {
    return { state, effects: [], ack: 'forbidden' };
  }
  const idx = state.settings.bots.findIndex((b) => b.id === botId);
  const existingBot = idx >= 0 ? state.settings.bots[idx] : undefined;
  if ('lastVisionCheck' in patch || 'apiCheckId' in patch)
    return { state, effects: [], ack: 'invalid' };
  if (!existingBot) return { state, effects: [], ack: 'invalid' };
  const appearance =
    patch.avatar === undefined ? undefined : avatarAppearanceSchema.safeParse(patch.avatar);
  if (appearance && !appearance.success) return { state, effects: [], ack: 'invalid' };
  if (eyesPatchInvalid(existingBot, patch, state.availableHarnesses)) {
    return { state, effects: [], ack: 'invalid' };
  }
  const updated = mergeBotSlotPatch(
    existingBot,
    patch,
    state.availableHarnesses,
    state.settings.bots,
  );
  if (apiRoleProblem(updated)) return { state, effects: [], ack: 'invalid' };
  // A stale saved model can still be disabled or replaced, never selected or enabled.
  if (
    updated.harness === 'api' &&
    (patch.harness !== undefined || patch.model !== undefined || patch.enabled === true) &&
    !apiModelCheckId(updated, state.availableHarnesses)
  ) {
    return { state, effects: [], ack: 'invalid' };
  }
  if (!existingBot.enabled && updated.enabled && remainingBotSeats(state) <= 0) {
    return { state, effects: [], ack: 'invalid' };
  }
  if (appearance) updated.avatar = appearance.data;
  const bots = state.settings.bots.map((b, i) => (i === idx ? updated : b));
  const { settings, notice } = enforceMinRoundWithBots({ ...state.settings, bots });
  return {
    state: { ...state, settings, settingsNotice: notice },
    effects: [{ type: 'save_settings', settings }],
    ack: 'ok',
  };
}

export function handleApplyBotPreset(
  state: RoomState,
  playerId: string,
  botId: string,
  preset: Exclude<DifficultyPreset, 'custom'>,
): ReduceOutput {
  if (state.phase !== 'LOBBY' || !state.players[playerId]?.isHost) {
    return { state, effects: [], ack: 'forbidden' };
  }
  const idx = state.settings.bots.findIndex((b) => b.id === botId);
  const cur = idx >= 0 ? state.settings.bots[idx] : undefined;
  if (!cur) return { state, effects: [], ack: 'invalid' };
  const cfg = PRESET_CONFIGS[preset];
  const tuned: BotSlotConfig = {
    ...cur,
    imageSize: cfg.imageSize,
    moveLimit: cfg.moveLimit,
    effort: cfg.effort,
    difficultyPreset: preset,
  };
  const updated: BotSlotConfig = { ...tuned, lastVisionCheck: keepVisionCheck(tuned) };
  const bots = state.settings.bots.map((b, i) => (i === idx ? updated : b));
  const settings: SettingsFile = { ...state.settings, bots };
  return {
    state: { ...state, settings },
    effects: [{ type: 'save_settings', settings }],
    ack: 'ok',
  };
}

type SeatAction =
  | {
      kind: 'join';
      viewport?: FrameSize;
      profileId?: string;
      playerId: string;
      avatar?: AvatarAppearance;
      secret: string;
      name: string;
      color: BotSlotConfig['color'];
      isHost: boolean;
    }
  | {
      kind: 'reconnect';
      viewport?: FrameSize;
      playerId: string;
      isHost: boolean;
      profileId?: string;
      avatar?: AvatarAppearance;
    }
  | {
      kind: 'reclaim';
      profileId?: string;
      playerId: string;
      oldPlayerId: string;
      newSecret: string;
      isHost?: boolean;
    };
export function handlePlayerJoinOrReclaim(state: RoomState, opts: SeatAction): ReduceOutput {
  const player =
    opts.kind === 'reclaim' ? state.players[opts.oldPlayerId] : state.players[opts.playerId];
  if (
    state.ghosts?.length &&
    (opts.kind === 'join' || player?.leftRoom) &&
    occupiedSeats(state).length >= roomHumanCapacity(state)
  )
    return { state, effects: [], ack: 'invalid' };
  if (opts.kind === 'reconnect') {
    if (
      state.ghostMode &&
      player?.profileId &&
      opts.profileId &&
      player.profileId !== opts.profileId
    )
      return { state, effects: [], ack: 'forbidden' };
    const existing = state.players[opts.playerId];
    if (!existing) return { state, effects: [] };
    const updated: PlayerState = {
      ...existing,
      viewport: opts.viewport,
      profileId: existing.profileId ?? opts.profileId,
      avatar: opts.avatar ?? existing.avatar,
      connected: true,
      disconnectedAt: undefined,
      leftRoom: undefined,
      isHost: existing.isHost || opts.isHost,
    };
    return {
      state: { ...state, players: { ...state.players, [opts.playerId]: updated } },
      effects: [{ type: 'cancel_guest_seat_expiry', playerId: opts.playerId }],
    };
  }
  if (opts.kind === 'reclaim') {
    return reclaimExistingPlayer(state, opts);
  }

  const isSpectator = state.phase !== 'LOBBY';
  const joined: PlayerState = {
    viewport: opts.viewport,
    id: opts.playerId,
    profileId: opts.profileId,
    secret: opts.secret,
    name: opts.name,
    color: opts.color,
    avatar: opts.avatar,
    isHost: opts.isHost,
    connected: true,
    isSpectator,
    panoLoaded: false,
    totalScore: 0,
    answeredRounds: 0,
    totalDistanceKm: 0,
  };
  return {
    state: {
      ...state,
      players: { ...state.players, [opts.playerId]: joined },
      playerOrder: [...state.playerOrder, opts.playerId],
    },
    effects: [],
  };
}
