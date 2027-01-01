<script lang="ts">
  import type { ClientViewState, ConfirmedReaders, PlayerView } from '$shared/protocol';
  import { UI } from '../i18n/messages';
  import ReadyFooter from './ReadyFooter.svelte';

  let {
    view,
    connected,
    starting,
    readyAction,
    prompted,
    onStart,
    onReady,
  }: {
    view: ClientViewState;
    connected: boolean;
    starting: boolean;
    readyAction: 'idle' | 'pending' | 'failed';
    /** The room waits only for the viewer. */
    prompted: boolean;
    onStart: (confirmed?: ConfirmedReaders) => void;
    onReady: () => void;
  } = $props();

  const host = $derived(view.players.find((player) => player.isHost));

  function question(players: PlayerView[]): string {
    const readers = players.filter((player) => player.viewingFinal).map(({ name }) => name);
    const unready = players.filter((player) => !player.viewingFinal).map(({ name }) => name);
    if (!readers.length) return UI.results.notReadyBody(unready);
    return UI.lobby.notReadyBody(readers, unready);
  }

  function start(force: boolean, playerIds: string[]): void {
    onStart(force ? { gen: view.gen, playerIds, cancellation: view.lobbyCancellation } : undefined);
  }
</script>

<ReadyFooter
  {view}
  readyIds={view.lobbyReadyIds ?? []}
  lobby
  {prompted}
  {connected}
  waitText={prompted
    ? UI.lobby.allWaiting
    : host
      ? UI.lobby.waitForHost(host.name)
      : UI.lobby.waitForHost()}
  goLabel={UI.lobby.startBtn}
  goPendingLabel={UI.lobby.preparingFirstRound}
  actionState={starting ? 'pending' : readyAction}
  goAnywayLabel={UI.lobby.startBtn}
  {question}
  onGo={start}
  {onReady}
/>
