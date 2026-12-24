import type { StatisticsOverview, StatisticsUpdate } from '../../../shared/statistics';
import { fetchStatisticsOverview, saveStatisticsUpdate, type StatisticsAccess } from './statistics';

const pageSize = 12;

function applied(overview: StatisticsOverview, update: StatisticsUpdate): boolean {
  if ('filter' in update) return overview.filter === update.filter;
  return overview.excludedMatches?.some((game) => game.id === update.matchId) === update.excluded;
}

function sameUpdate(failed: StatisticsUpdate | null, update: StatisticsUpdate): boolean {
  if (!failed) return false;
  if ('filter' in update) return 'filter' in failed && failed.filter === update.filter;
  return (
    'matchId' in failed && failed.matchId === update.matchId && failed.excluded === update.excluded
  );
}

export class StatisticsData {
  overview = $state.raw<StatisticsOverview | null>(null);
  playerId = $state('self');
  loading = $state(true);
  error = $state(false);
  loadingMore = $state(false);
  moreError = $state(false);
  chartLimit = $state(pageSize);
  saving = $state(false);
  failed = $state.raw<StatisticsUpdate | null>(null);
  revision = $state(0);
  private request?: AbortController;

  constructor(
    private access: StatisticsAccess,
    private closeMatch: () => void,
  ) {}

  abort() {
    this.request?.abort();
  }

  private resetSample() {
    this.chartLimit = pageSize;
    this.moreError = false;
    this.revision++;
    this.closeMatch();
  }

  selectPlayer = (next: string) => {
    if (next === this.playerId || this.saving) return;
    this.playerId = next;
    this.resetSample();
    void this.load();
  };

  selectRange = (count: number) => {
    if (this.saving) return;
    this.chartLimit = count;
    this.moreError = false;
    if (this.overview && count > this.overview.matches.length) void this.load(count);
  };

  more = () => {
    if (this.overview)
      void this.load(Math.max(this.chartLimit, this.overview.matches.length + pageSize));
  };

  async load(limit?: number) {
    if (this.saving) return;
    this.abort();
    const request = new AbortController();
    this.request = request;
    // Reload the entire window so a new match cannot shift a game onto two pages.
    const extending = limit !== undefined;
    this.loading = !extending;
    this.loadingMore = extending;
    this.error = false;
    this.moreError = false;
    try {
      let next = await fetchStatisticsOverview(
        this.playerId,
        0,
        this.access,
        request.signal,
        limit,
      );
      if (request.signal.aborted) return;
      // Another window can change the sample while this one is paging through it.
      if (
        extending &&
        this.overview &&
        (next.filter !== this.overview.filter ||
          next.selectedPlayer.id !== this.playerId ||
          next.excludedMatches?.map((m) => m.id).join() !==
            this.overview.excludedMatches?.map((m) => m.id).join())
      ) {
        if (next.matches.length > pageSize) {
          next = { ...next, matches: next.matches.slice(0, pageSize), nextOffset: pageSize };
        }
        this.resetSample();
      }
      this.overview = next;
      this.playerId = next.selectedPlayer.id;
      if (this.failed && applied(next, this.failed)) this.failed = null;
    } catch {
      if (request.signal.aborted) return;
      if (extending) this.moreError = true;
      else this.error = true;
    } finally {
      if (!request.signal.aborted) {
        this.loading = false;
        this.loadingMore = false;
      }
    }
  }

  save = async (update: StatisticsUpdate) => {
    if (this.saving || this.loading || this.error) return;
    this.abort();
    const request = new AbortController();
    this.request = request;
    this.loadingMore = false;
    this.saving = true;
    const retry = sameUpdate(this.failed, update);
    this.failed = null;
    const reload = () => fetchStatisticsOverview(this.playerId, 0, this.access, request.signal);
    try {
      // A lost response can mean a committed write. Read before sending anything again.
      let next = retry ? await reload() : null;
      if (!next || !applied(next, update)) {
        await saveStatisticsUpdate(update, this.access, request.signal);
        next = await reload();
      }
      if (request.signal.aborted) return;
      this.overview = next;
      this.playerId = next.selectedPlayer.id;
      this.resetSample();
    } catch {
      if (!request.signal.aborted) this.failed = update;
    } finally {
      if (!request.signal.aborted) this.saving = false;
    }
  };
}
