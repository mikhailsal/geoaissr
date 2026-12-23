<script lang="ts">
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
  const description = $derived(
    [status, member.note, ready && RU.results.readyMark].filter(Boolean).join('. '),
  );
  // Fill mirrored pairs from the front. An unpaired last seat crowns the back row.
  const centered = $derived(
    position === 0 || (count >= 4 && count % 2 === 0 && position === count - 1),
  );
  const side = $derived(centered ? 0 : count === 2 || position % 2 === 0 ? 1 : -1);
  const facingYaw = $derived(-side * (position >= 3 && position <= 4 ? 0.17 : 0.36));
  const caption = $derived(
    member.slotLabel ??
      `${member.name} · ${self ? 'Вы' : member.ai ? 'ИИ' : member.isHost ? 'Хост' : 'Игрок'}`,
  );
</script>

<article
  aria-label={name}
  class="performer group-{count}"
  class:lead={position === 0}
  class:centered
  class:wing={position === 1 || position === 2}
  class:rear={position >= 3}
  class:outer={position >= 5 && !centered}
  class:staggered={count === 5 || count === 7}
  class:crowded={count >= 4}
  class:away
  class:viewing-final={member.viewingFinal}
  data-gesture={gesture?.kind}
  data-base={member.appearance.base}
  style:--side={String(side)}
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
    class:ready
    aria-label={action}
    aria-describedby={description ? noteId : undefined}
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
  {#if description}
    <span id={noteId} class="sr-only">{description}</span>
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
  /* The figure ends above the trophy, leaving the plinth and both feet visible. */
  .wins-plate {
    position: absolute;
    z-index: 3;
    left: 50%;
    bottom: calc(var(--control-h) + var(--sp-1));
    transform: translateX(-50%);
    display: inline-flex;
    align-items: center;
    gap: var(--sp-1);
    height: 22px;
    padding-inline: var(--sp-2);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--paper-dim);
    white-space: nowrap;
  }
  .performer {
    --seat: 30%;
    --distance: 32%;
    --frame: 60cqh;
    --trophy-space: var(--sp-8);
    position: absolute;
    width: var(--seat);
    left: calc(50% + var(--side) * var(--distance) - var(--seat) / 2);
    bottom: 0;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    pointer-events: none;
  }
  .wing {
    --frame: 50cqh;
    height: 85%;
    bottom: 6%;
  }
  .group-1,
  .group-2.lead {
    --seat: 36%;
  }
  .group-2.wing {
    --distance: 34%;
  }
  /* Don't pay for a canvas as wide as the nameplate on roomy stages. */
  @container (min-width: 600px) {
    .performer {
      --frame: min(26cqw, 60cqh);
    }
    .wing {
      --frame: min(22cqw, 50cqh);
    }
  }
  .figure {
    width: min(100%, var(--frame));
    flex: 1;
    min-height: 0;
    margin-bottom: var(--trophy-space);
    z-index: 2;
  }
  .rear .figure {
    z-index: 1;
  }
  /* Separate rows are also the fallback for short landscape stages beside the deck. */
  .crowded {
    --frame: 29cqh;
    height: 52%;
  }
  .crowded.wing {
    height: 50%;
    bottom: 1%;
  }
  .rear {
    --frame: 25cqh;
    --distance: 32%;
    height: 46%;
    bottom: 54%;
  }
  .staggered.rear {
    --seat: 42%;
    --distance: 23%;
  }
  .group-7.rear {
    --seat: 23%;
    --distance: 12.5%;
  }
  .group-7.outer {
    --distance: 37.5%;
  }
  /* A tall, narrow stage can fit three ranks without sacrificing turn targets. */
  @container (max-width: 559px) and (min-height: 400px) {
    .group-7 {
      --frame: 20cqh;
      height: 35%;
    }
    .group-7.wing {
      height: 34%;
    }
    .group-7.rear {
      --seat: 42%;
      --distance: 26%;
      --frame: 17cqh;
      height: 31%;
      bottom: 37%;
    }
    .group-7.outer {
      --distance: 22%;
      --frame: 16cqh;
      height: 30%;
      bottom: 70%;
    }
  }
  /* On a wide stage, pairs flank the viewer. Keep the turn zones narrower than
     the canvases so adjacent gestures never intercept a rear seat's controls. */
  @container (min-width: 760px) and (min-height: 290px) and (min-aspect-ratio: 3/2) {
    .crowded {
      --seat: 24%;
      --turn-target-width: min(100%, 13cqw);
      /* Share the center column without a gap. Reserve a turn target, trophy
         and nameplate for the back seat even on short landscape stages. */
      --back-height: max(39%, var(--control-h) * 2 + var(--trophy-space));
      --frame: 34cqh;
      height: calc(100% - var(--back-height));
    }
    .crowded.wing {
      --distance: 34%;
      --frame: 31cqh;
      height: 56%;
      bottom: 10%;
    }
    .rear {
      --distance: 17%;
      --seat: 16%;
      --frame: 26cqh;
      height: 49%;
      bottom: 40%;
    }
    .rear.centered {
      --frame: 21cqh;
      height: var(--back-height);
      bottom: calc(100% - var(--back-height));
    }
    .group-4.wing {
      --distance: 28%;
    }
    .staggered.lead {
      --frame: 56cqh;
      height: 96%;
      bottom: 1%;
    }
    .staggered.wing {
      --distance: 28%;
      --frame: 49cqh;
      height: 84%;
      bottom: 7%;
    }
    .staggered.rear {
      --seat: 15%;
      --distance: 14%;
      --frame: 37cqh;
      height: 68%;
      bottom: 29%;
    }
    .group-7.outer {
      --distance: 42%;
    }
  }
  .away .figure {
    opacity: 0.65;
  }
  .viewing-final .figure {
    opacity: 0.5;
  }
  .nameplate {
    z-index: 3;
    flex: 0 0 auto;
    max-width: 100%;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    padding: 0.12rem 0.55rem;
    font-size: var(--text-xs);
    font-weight: 650;
    border-bottom: 2px solid var(--participant-color);
  }
  .action-cue:not(:empty) {
    position: absolute;
    z-index: 3;
    right: max(var(--sp-1), 50% - var(--frame) / 2);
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
  @container (max-width: 699px) {
    .action-cue:not(:empty) {
      right: 0;
      top: 0;
      padding: 2px;
    }
    .action-cue :global(img),
    .action-cue :global(svg) {
      width: 20px;
      height: 20px;
    }
    .nameplate {
      padding-inline: var(--sp-1);
    }
    /* Give the name a full line even in a four-seat row. */
    .edit.ready {
      min-width: var(--control-h);
      flex-direction: column;
      justify-content: center;
      gap: 1px;
      padding-block: 0;
      line-height: 1.2;
    }
    .edit.ready :global(svg) {
      display: none;
    }
    .edit.ready span {
      max-width: 100%;
    }
    .edit.ready :global(.ready-mark) {
      margin-left: 0;
      padding-inline: 2px;
    }
  }
  /* With less than two full rows of height, dock trophies beside the plinth. */
  @container (max-height: 269px) {
    .crowded {
      --trophy-space: var(--sp-1);
    }
    .crowded .wins-plate {
      left: auto;
      right: 0;
      transform: none;
      padding-inline: var(--sp-1);
    }
  }
</style>
