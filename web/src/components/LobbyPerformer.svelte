<script lang="ts">
  import { lobby } from '../i18n/lobby';
  import { Clock3, Eye, Settings2, Shirt, Trophy, WifiOff } from '@lucide/svelte';
  import type { AvatarAppearance } from '$shared/avatar';
  import type { ParticipantColorId } from '$shared/colors';
  import { UI } from '../i18n/messages';
  import { gestureLabels } from '../lib/lobby-avatars.svelte';
  import type { OrbitGesture } from '../lib/orbit/types';
  import type { LobbyReadiness as Readiness } from '../lib/lobby-readiness';
  import LobbyReadiness from './LobbyReadiness.svelte';
  import GestureIcon from './GestureIcon.svelte';
  import TurnableAvatar from './TurnableAvatar.svelte';

  interface Member {
    name: string;
    wins6h: number;
    isGhost?: true;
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
    narrowSix,
    self,
    gesture,
    onSpin,
    manualYaw,
    onTurn,
    canSpin,
    paused,
    onEdit,
    editable,
    readiness,
    prompted,
    connected,
    pending,
    onReady,
  }: {
    member: Member;
    position: number;
    count: number;
    narrowSix: boolean;
    self: boolean;
    gesture?: OrbitGesture;
    onSpin: () => void;
    manualYaw: number;
    onTurn: (yaw: number, final: boolean) => void;
    canSpin: boolean;
    paused: boolean;
    onEdit: (event: MouseEvent) => void;
    editable: boolean;
    readiness: Readiness | undefined;
    prompted: boolean;
    connected: boolean;
    pending: boolean;
    onReady: (() => void) | undefined;
  } = $props();
  const name = $derived(member.slotLabel ?? member.name);
  const action = $derived(
    self
      ? `${lobby.character}: ${name}`
      : member.ai
        ? `${lobby.aiSettings}: ${name}`
        : `${lobby.wardrobe}: ${name}`,
  );
  const noteId = $props.id();
  const away = $derived(!member.available);
  const status = $derived(
    away
      ? member.ai
        ? lobby.disabled
        : lobby.offline
      : member.viewingFinal
        ? UI.lobby.viewingFinal
        : undefined,
  );
  const description = $derived(
    [status, member.note, readiness && UI.lobby[readiness]].filter(Boolean).join('. '),
  );
  // Even groups leave one seat empty in the next odd layout. Only the viewer is centered.
  const layout = $derived(count % 2 === 0 ? count + 1 : count);
  const side = $derived(position === 0 ? 0 : count === 2 || position % 2 === 0 ? 1 : -1);
  // With six, spread the right rear seat outward opposite the leftmost seat.
  const outer = $derived(position >= 5 || (count === 6 && position === 4));
  // In three rows the right rear seat rejoins the middle pair.
  const inner = $derived(position === 3 || (position === 4 && (!outer || narrowSix)));
  const facingYaw = $derived(-side * (inner ? 0.17 : 0.36));
  const role = $derived(
    self ? lobby.you : member.ai ? lobby.ai : member.isHost ? lobby.host : lobby.player,
  );
  const caption = $derived(member.slotLabel ?? `${member.name} · ${role}`);
</script>

<article
  aria-label={member.isGhost ? `${lobby.ghost}: ${name}` : name}
  data-testid={member.isGhost ? 'ghost-performer' : undefined}
  class="performer group-{layout}"
  class:lead={position === 0}
  class:wing={position === 1 || position === 2}
  class:rear={position >= 3}
  class:outer
  class:back={position >= 5}
  class:crowded={count >= 4}
  class:away
  class:docked={readiness && !onReady}
  class:prompting={readiness && onReady}
  class:viewing-final={member.viewingFinal}
  data-gesture={gesture?.kind}
  data-base={member.appearance.base}
  style:--side={String(side)}
  style:--participant-color={'var(--' + member.color + ')'}
>
  <div class="figure" class:ghost={member.isGhost}>
    <TurnableAvatar
      appearance={member.appearance}
      {name}
      {gesture}
      {onSpin}
      {onTurn}
      {manualYaw}
      {facingYaw}
      followPointer={self}
      disabled={!canSpin || member.isGhost}
      {paused}
    />
  </div>
  {#if member.isGhost}
    <span class="nameplate"><span>{name}</span></span>
    <span class="wins-plate" data-testid="ghost-badge">{lobby.ghost}</span>
  {:else}
    <button
      type="button"
      class="nameplate edit"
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
    </button>
    {#if description}
      <span id={noteId} class="sr-only">{description}</span>
    {/if}
    <div class="wins-plate" role="img" aria-label={lobby.wins(member.wins6h, name)}>
      <Trophy size={14} aria-hidden="true" /><span aria-hidden="true">{member.wins6h}</span>
    </div>
  {/if}
  {#if readiness}
    <div class="readiness">
      <LobbyReadiness state={readiness} {onReady} {prompted} {connected} {pending} />
    </div>
  {/if}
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
    --seat: 30cqw;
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
  .group-1 {
    --seat: 36cqw;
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
    height: 46%;
    bottom: 54%;
    --seat: 42cqw;
    --distance: 23%;
  }
  .group-7.rear {
    --seat: 23cqw;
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
      --seat: 42cqw;
      --distance: 26%;
      --frame: 17cqh;
      height: 31%;
      bottom: 37%;
    }
    /* Fill the middle pair first; only the last one or two move to the back. */
    .group-7.back {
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
      --seat: 24cqw;
      --turn-target-width: min(100%, 13cqw);
    }
    .crowded.lead {
      --frame: 56cqh;
      height: 96%;
      bottom: 1%;
    }
    .crowded.wing {
      --distance: 28%;
      --frame: 49cqh;
      height: 84%;
      bottom: 7%;
    }
    .crowded.rear {
      --seat: 15cqw;
      --distance: 14%;
      --frame: 37cqh;
      height: 68%;
      bottom: 29%;
    }
    .group-7.outer {
      --distance: 42%;
    }
  }
  .figure.ghost {
    opacity: 0.55;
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
  /* Above the eyebrows of every build: the camera leaves 5% below the feet, and the face
     ends within 1.25 widths of the figure above them (framing.test.ts). */
  .readiness {
    position: absolute;
    z-index: 4;
    left: 50%;
    bottom: min(
      100% - 22px,
      var(--control-h) + var(--trophy-space) + 5% + 1.28 * min(var(--frame), var(--seat))
    );
    transform: translateX(-50%);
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
  }
  /* No headroom on phones and short stages: the status shares the trophy's row. */
  @container (max-width: 559px) or (max-height: 420px) {
    .docked .readiness {
      left: auto;
      right: calc(50% - 12px);
      bottom: calc(var(--control-h) + var(--sp-1));
      transform: none;
    }
    .docked .wins-plate {
      left: calc(50% + 16px);
      transform: none;
    }
  }
  /* Reserve the same strip in every request state. Cap the camera box as well as
     the button offset: even a tall hat stays inside the box below the action. */
  .prompting {
    --button-h: 48px;
    --headroom: min(
      100% - var(--button-h) - 4px,
      var(--control-h) + var(--trophy-space) + 5% + 1.28 * min(var(--frame), var(--seat))
    );
  }
  .prompting:not(.crowded) {
    --frame: min(
      60cqh,
      (95cqh - var(--control-h) - var(--trophy-space) - var(--button-h) - 4px) / 1.22
    );
  }
  .prompting .readiness {
    bottom: var(--headroom);
    display: flex;
  }
  .prompting .figure {
    margin-top: auto;
    max-height: calc(var(--headroom) - var(--control-h) - var(--trophy-space));
  }
  .prompting .action-cue:not(:empty) {
    top: auto;
    right: 0;
    bottom: calc(var(--headroom) - 40px);
  }
  @container (max-width: 559px) or ((max-width: 1080px) and (max-height: 420px)) {
    .prompting {
      --button-h: 38px;
    }
  }
  @container (min-height: 270px) and (max-height: 467px) and (max-width: 559px) {
    .crowded.prompting {
      --trophy-space: var(--sp-1);
    }
    .crowded.prompting .wins-plate {
      left: auto;
      right: 0;
      transform: none;
      padding-inline: var(--sp-1);
    }
  }
  /* When trophies move beside the plinth, keep the lead's emote on the other side. */
  @container (max-height: 269px) or ((max-height: 467px) and (max-width: 559px)) {
    .crowded.prompting .action-cue:not(:empty) {
      right: auto;
      left: 0;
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
    /* The status is the nameplate's second line; presses on it reach the nameplate. */
    .docked .readiness {
      right: auto;
      left: 50%;
      bottom: 4px;
      transform: translateX(-50%);
    }
    .docked:not(.crowded) .wins-plate {
      left: 50%;
      transform: translateX(-50%);
    }
    .docked .edit {
      align-items: flex-start;
      min-width: 72px;
      justify-content: center;
      padding-top: 2px;
      line-height: 1.2;
    }
    .docked .edit :global(svg) {
      display: none;
    }
  }
</style>
