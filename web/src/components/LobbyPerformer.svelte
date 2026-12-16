<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity';
  import { Clock3, Eye, Settings2, Shirt, Trophy, WifiOff } from '@lucide/svelte';
  import type { AvatarAppearance } from '$shared/avatar';
  import type { ParticipantColorId } from '$shared/colors';
  import { RU } from '../i18n/ru';
  import { gestureLabels } from '../lib/lobby-avatars.svelte';
  import type { OrbitGesture } from '../lib/orbit/types';
  import ReadyMark from './ReadyMark.svelte';
  import GestureIcon from './GestureIcon.svelte';
  import TurnableAvatar from './TurnableAvatar.svelte';

  interface Member {
    name: string;
    wins6h: number;
    color: ParticipantColorId;
    slotLabel: string | null;
    note?: string;
    appearance: AvatarAppearance;
    ai: boolean;
    isHost: boolean;
    available: boolean;
    viewingFinal?: true;
  }
  let {
    member,
    position,
    count,
    self,
    gesture,
    onSpin,
    manualYaw,
    onTurn,
    canSpin,
    paused,
    onEdit,
    editable,
    ready,
  }: {
    member: Member;
    position: number;
    count: number;
    self: boolean;
    gesture?: OrbitGesture;
    onSpin: () => void;
    manualYaw: number;
    onTurn: (yaw: number, final: boolean) => void;
    canSpin: boolean;
    paused: boolean;
    onEdit: (event: MouseEvent) => void;
    editable: boolean;
    ready: boolean;
  } = $props();
  const name = $derived(member.slotLabel ?? member.name);
  const action = $derived(
    self
      ? `Мой персонаж: ${name}`
      : member.ai
        ? `Настройки ИИ: ${name}`
        : `Открыть гардероб: ${name}`,
  );
  const noteId = $props.id();
  const away = $derived(!member.available);
  const status = $derived(
    away
      ? member.ai
        ? 'Выключен'
        : 'Не в сети'
      : member.viewingFinal
        ? RU.lobby.viewingFinal
        : undefined,
  );
  // Percent from the lineup's left edge. Each row gets its own horizontal spacing.
  const compactColumns = [
    [],
    [50],
    [50, 78],
    [50, 16, 84],
    [50, 16, 84, 50],
    [50, 16, 84, 31, 69],
    [50, 16, 84, 17, 83, 50],
  ];
  const wideStage = new MediaQuery(
    '(min-width: 760px) and (min-height: 481px) and (min-aspect-ratio: 6/5)',
  );
  // Stagger the rear podiums between the shoulders of the foreground players.
  const wideColumns: Record<number, number[]> = {
    4: [50, 18, 80, 35],
    5: [50, 16, 84, 33, 67],
    6: [50, 24, 84, 37, 67, 10],
  };
  const ensemble = $derived(wideStage.current && count >= 4);
  const column = $derived((ensemble ? wideColumns : compactColumns)[count]?.[position] ?? 50);
  const facingYaw = $derived((50 - column) * 0.012);
  const caption = $derived(
    member.slotLabel ??
      `${member.name} · ${self ? 'Вы' : member.ai ? 'ИИ' : member.isHost ? 'Хост' : 'Игрок'}`,
  );
</script>

<article
  aria-label={name}
  class="performer pos-{position}"
  class:ensemble
  class:crowded={count >= 4}
  class:away
  class:viewing-final={member.viewingFinal}
  data-gesture={gesture?.kind}
  data-base={member.appearance.base}
  style:left={`${String(column)}%`}
  style:--participant-color={'var(--' + member.color + ')'}
>
  <div class="figure">
    <TurnableAvatar
      appearance={member.appearance}
      {name}
      {gesture}
      {onSpin}
      {onTurn}
      {manualYaw}
      {facingYaw}
      followPointer={self}
      disabled={!canSpin}
      {paused}
    />
  </div>
  <button
    type="button"
    class="nameplate edit"
    aria-label={action}
    aria-describedby={status || member.note ? noteId : undefined}
    title={[action, status, member.note].filter(Boolean).join(' · ')}
    aria-haspopup="dialog"
    onclick={onEdit}
  >
    {#if away}<WifiOff size={16} aria-hidden="true" />
    {:else if member.viewingFinal}<Clock3 size={16} aria-hidden="true" />
    {:else if member.ai}<Settings2 size={16} aria-hidden="true" />
    {:else if editable}<Shirt size={16} aria-hidden="true" />
    {:else}<Eye size={16} aria-hidden="true" />{/if}
    <span>{caption}</span>
    {#if ready}<ReadyMark />{/if}
  </button>
  {#if status || member.note}
    <span id={noteId} class="sr-only">{[status, member.note].filter(Boolean).join('. ')}</span>
  {/if}
  <div class="wins-plate" role="img" aria-label={`Побед за 6 часов: ${member.wins6h} — ${name}`}>
    <Trophy size={14} aria-hidden="true" /><span aria-hidden="true">{member.wins6h}</span>
  </div>
  <div class="action-cue" role="status" aria-atomic="true">
    {#if gesture}
      <span class="sr-only">{name} — {gestureLabels[gesture.kind]}</span>
      <GestureIcon kind={gesture.kind} />
    {/if}
  </div>
</article>

<style>
  .nameplate,
  .wins-plate,
  .action-cue:not(:empty) {
    border: 1px solid var(--orbit-edge);
    border-radius: var(--radius-sm);
    color: var(--paper);
    background: var(--orbit-plate);
  }
  /* Recent wins hang under the figure on a plate of their own, just above the nameplate.
     The plate is out of flow: rear podiums are short, and taking flex height from the
     figure would shrink its turn target below the usable size. */
  .wins-plate {
    position: absolute;
    left: 50%;
    bottom: calc(var(--control-h) + var(--sp-1));
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    padding: 0.12rem 0.55rem;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--paper-dim);
    white-space: nowrap;
  }
  .performer {
    position: absolute;
    width: 26%;
    bottom: 0;
    height: 100%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    z-index: 3;
    pointer-events: none;
  }
  .performer.pos-1,
  .performer.pos-2 {
    width: 22%;
    height: 85%;
    bottom: 6%;
    z-index: 2;
  }
  .crowded.pos-0 {
    height: 53%;
  }
  .crowded.pos-1,
  .crowded.pos-2 {
    height: 51%;
    bottom: 1%;
  }
  .crowded.pos-3,
  .crowded.pos-4,
  .crowded.pos-5 {
    width: 25%;
    height: 46%;
    bottom: 54%;
    z-index: 1;
  }
  .ensemble {
    --turn-target-width: 62%;
  }
  .ensemble.pos-0 {
    width: 36%;
    height: 95%;
    bottom: 1%;
  }
  .ensemble.pos-1,
  .ensemble.pos-2 {
    width: 30%;
    height: 81%;
    bottom: 9%;
  }
  .ensemble.pos-3,
  .ensemble.pos-4,
  .ensemble.pos-5 {
    width: 25%;
    height: 67%;
    bottom: 27%;
  }
  .ensemble.pos-5 {
    width: 20%;
  }
  .figure {
    width: 100%;
    flex: 1;
    min-height: 0;
  }
  .away .figure {
    opacity: 0.65;
  }
  .viewing-final .figure {
    opacity: 0.5;
  }
  .nameplate {
    flex: 0 0 auto;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    padding: 0.12rem 0.55rem;
    font-size: 0.82rem;
    font-weight: 650;
    border-bottom: 2px solid var(--participant-color);
  }
  .action-cue:not(:empty) {
    position: absolute;
    right: 5%;
    top: 3%;
    padding: 5px;
    display: grid;
    place-items: center;
    border-radius: 50%;
  }
  .edit {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
    min-height: var(--control-h);
    pointer-events: auto;
    cursor: pointer;
  }
  .edit span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .edit :global(svg) {
    flex-shrink: 0;
  }
  @media (max-width: 600px),
    (orientation: landscape) and (max-height: 480px) and (max-width: 899px) {
    .performer {
      width: 41%;
    }
    .performer.pos-1,
    .performer.pos-2 {
      width: 30%;
      height: 79%;
      bottom: 12%;
    }
    .crowded {
      width: 32%;
    }
    .crowded.pos-1,
    .crowded.pos-2 {
      width: 32%;
      height: 52%;
      bottom: 0;
    }
    .crowded.pos-3,
    .crowded.pos-4,
    .crowded.pos-5 {
      width: 32%;
    }
    .nameplate {
      font-size: 0.72rem;
      padding-inline: 0.35rem;
    }
  }
</style>
