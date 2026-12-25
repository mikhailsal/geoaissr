import type { MatchRecord } from '../../shared/storage-schemas.ts';
import type { RoomShell } from '../engine/shell.ts';
import type { ServerLogger } from '../log.ts';
import type { AppPaths } from '../paths.ts';
import { recoverLegacyAnswers } from '../storage/legacy-answers.ts';
import { recoverLegacyJournals } from '../storage/legacy-journals.ts';
import { attachOpenings, recoverLegacyOpenings } from '../storage/legacy-openings.ts';
import { readMatchRecords } from '../storage/matches.ts';

export function loadWinsHistory(
  file: string,
  logger: ServerLogger,
): { records: MatchRecord[]; warning?: string } {
  try {
    const { records, skippedNewer, skippedInvalid } = readMatchRecords(file);
    if (skippedNewer || skippedInvalid) {
      logger.log('shell_async_error', {
        context: 'read_match_history',
        message: `Skipped match records: newer=${skippedNewer}, invalid=${skippedInvalid}`,
      });
      return {
        records,
        warning: `История побед неполная: новых записей — ${skippedNewer}, повреждённых — ${skippedInvalid}.`,
      };
    }
    return { records };
  } catch (error) {
    logger.log('shell_async_error', {
      context: 'read_match_history',
      message: error instanceof Error ? error.message : String(error),
    });
    return {
      records: [],
      warning: 'Не удалось загрузить историю побед. Статистика может быть неполной.',
    };
  }
}

/** Match history for a room, including panoramas named only in the server logs. */
export function loadMatchHistory(paths: AppPaths, logger: ServerLogger) {
  const history = loadWinsHistory(paths.matchesFile, logger);
  const openings = recoverLegacyOpenings(
    paths.legacyAnswersFile,
    paths.logsDir,
    history.records,
    () => {
      logger.log('shell_async_error', { context: 'recover_legacy_openings' });
    },
  );
  return { ...history, records: attachOpenings(history.records, openings) };
}

export function recoverMatchReplay(paths: AppPaths, shell: RoomShell, logger: ServerLogger) {
  const records = shell.getMatchRecords();
  const errors: string[] = [];
  const answers = recoverLegacyAnswers(paths.legacyAnswersFile, paths.logsDir, records, () => {
    errors.push('recover_legacy_answers');
  });
  const journals = recoverLegacyJournals(paths.legacyJournalsFile, paths.logsDir, records, () => {
    errors.push('recover_legacy_journals');
  });
  // The room already has these. Repeat only what was not saved, before the logs can expire.
  recoverLegacyOpenings(paths.legacyAnswersFile, paths.logsDir, records, () => {
    errors.push('recover_legacy_openings');
  });
  for (const context of new Set(errors)) logger.log('shell_async_error', { context });
  // Retain the source logs when reading history or writing a replay archive needs a retry.
  if (!errors.length && !shell.getState().winsWarning) logger.pruneOld();
  return { answers, journals };
}
