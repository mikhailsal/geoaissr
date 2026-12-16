<script lang="ts">
  import type { ClientViewState, ConfirmedReaders } from '$shared/protocol';
  import { RU } from '../i18n/ru';
  import ReadyFooter from './ReadyFooter.svelte';

  let {
    view,
    connected,
    starting,
    readyAction,
    onStart,
    onReady,
  }: {
    view: ClientViewState;
    connected: boolean;
    starting: boolean;
    readyAction: 'idle' | 'pending' | 'failed';
    onStart: (confirmed?: ConfirmedReaders) => void;
    onReady: () => void;
  } = $props();

  function question(names: string[]): string {
    return names.every((name) => view.players.some((p) => p.name === name && p.viewingFinal))
      ? RU.lobby.notReadyBody(names)
      : RU.results.notReadyBody(names);
  }

  function start(force: boolean, playerIds: string[]): void {
    onStart(force ? { gen: view.gen, playerIds } : undefined);
  }
</script>

<ReadyFooter
  {view}
  readyIds={view.lobbyReadyIds ?? []}
  compact
  {connected}
  waitText="Ждём хоста"
  goLabel={RU.lobby.startBtn}
  goPendingLabel={RU.lobby.preparingFirstRound}
  actionState={starting ? 'pending' : readyAction}
  goAnywayLabel={RU.lobby.startBtn}
  {question}
  onGo={start}
  {onReady}
/>
