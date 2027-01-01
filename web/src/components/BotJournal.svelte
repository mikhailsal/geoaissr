<script lang="ts">
  import { tick } from 'svelte';
  import { ChevronDown, ChevronRight } from '@lucide/svelte';
  import type { JournalFrame } from '$shared/bot-journal';
  import type { RoundResultEntryView } from '$shared/protocol';
  import { BRAIN_BLIND_NOTE, confidenceLine } from '../lib/detective-format';
  import { disclosureLabel, NO_SUMMARY_TEXT } from '../lib/journal-format';
  import { RU } from '../i18n/ru';
  import type { LoadArchivedFrame } from '../lib/statistics';
  import ArchivedFramePreview from './ArchivedFramePreview.svelte';
  import BotTimeline from './BotTimeline.svelte';
  import ImagePreview from './ImagePreview.svelte';
  import JournalStep from './JournalStep.svelte';

  let {
    entry,
    legacy,
    open = $bindable(),
    loadArchivedFrame,
  }: {
    entry: Pick<RoundResultEntryView, 'journal' | 'explanation' | 'conclusion' | 'usedDraft'> & {
      thumbs?: RoundResultEntryView['thumbs'];
    };
    legacy: boolean;
    open: boolean;
    loadArchivedFrame?: LoadArchivedFrame;
  } = $props();

  const listId = `journal-steps-${Math.random().toString(36).slice(2, 9)}`;
  interface PreviewState {
    frame: JournalFrame;
    /** The full image finished decoding; until then the cached thumbnail is shown. */
    fullReady: boolean;
    fullFailed: boolean;
    thumbFailed: boolean;
  }
  let preview = $state<PreviewState | null>(null);
  /** Bumped on every open, so a late decode cannot update a different preview. */
  let previewSeq = 0;
  let trigger: HTMLElement | null = null;

  let journal = $derived(entry.journal);
  let summary = $derived(
    journal?.summary ??
      (journal && !loadArchivedFrame ? undefined : (entry.conclusion ?? entry.explanation)),
  );
  let confidence = $derived(confidenceLine(journal?.confidence));
  let previewSrc = $derived.by(() => {
    if (!preview) return null;
    const { frame, fullReady, fullFailed, thumbFailed } = preview;
    if (frame.fullUrl && fullReady && !fullFailed) return frame.fullUrl;
    if (!thumbFailed) return frame.thumbUrl;
    if (frame.fullUrl && !fullFailed) return frame.fullUrl;
    return null;
  });

  function openPreview(frame: JournalFrame, button: HTMLElement): void {
    trigger = button;
    preview = { frame, fullReady: false, fullFailed: false, thumbFailed: false };
    const seq = ++previewSeq;
    const full = frame.fullUrl;
    if (loadArchivedFrame || !full || full === frame.thumbUrl) return;
    // Show the thumbnail the step already loaded; switch once the full image is decoded.
    const image = new Image();
    image.src = full;
    void image.decode().then(
      () => {
        if (preview && seq === previewSeq) preview = { ...preview, fullReady: true };
      },
      () => {
        if (preview && seq === previewSeq) preview = { ...preview, fullFailed: true };
      },
    );
  }
  function previewFailed(): void {
    if (!preview) return;
    // A failed thumbnail falls through to the full image; both failed: «Кадр недоступен».
    if (previewSrc === preview.frame.thumbUrl) preview = { ...preview, thumbFailed: true };
    else preview = { ...preview, fullFailed: true };
  }
  async function closePreview(): Promise<void> {
    preview = null;
    await tick();
    trigger?.focus({ preventScroll: true });
  }
</script>

<section class="journal" aria-label="Рассказ бота">
  <div class="summary-block">
    <p class="caption">Рассказ бота</p>
    <p dir="auto" class="summary bot-story" class:placeholder={!summary}>
      {summary || (legacy ? 'Объяснение не сохранилось.' : NO_SUMMARY_TEXT)}
      {#if entry.usedDraft}<span class="draft">Черновик</span>{/if}
    </p>
    {#if confidence}<p class="verdict">{confidence}</p>{/if}
    {#if journal?.clue}<p class="verdict">
        Решающий признак: <bdi dir="auto">{journal.clue}</bdi>
      </p>{/if}
    {#if journal?.style === 'detective'}<p class="verdict">
        {journal.isolation === 'unconfirmed' ? RU.playStyle.isolationUnconfirmed : BRAIN_BLIND_NOTE}
      </p>{/if}
  </div>

  {#if journal?.steps.length}
    <button
      type="button"
      class="disclosure"
      aria-expanded={open}
      aria-controls={listId}
      onclick={() => (open = !open)}
    >
      {#if open}<ChevronDown size={18} aria-hidden="true" />{:else}<ChevronRight
          size={18}
          aria-hidden="true"
        />{/if}
      {disclosureLabel(journal.steps.length)}
    </button>
    <div id={listId} class="steps-wrap">
      {#if open}
        {#if loadArchivedFrame && journal.steps.some( (step) => step.frames.some((frame) => frame.replay && frame.replay.fakeSceneIndex === undefined) )}
          <p class="verdict">Открытие снимка расходует один запрос Street View.</p>
        {/if}
        <ol class="steps">
          {#each journal.steps as step (step.index)}
            <JournalStep {step} {loadArchivedFrame} onPreview={openPreview} />
          {/each}
        </ol>
      {/if}
    </div>
  {:else if !loadArchivedFrame && !journal && entry.thumbs?.length}
    <BotTimeline thumbs={entry.thumbs} />
  {/if}
</section>

{#if preview && loadArchivedFrame}
  <ArchivedFramePreview frame={preview.frame} load={loadArchivedFrame} onClose={closePreview} />
{:else if preview}
  <ImagePreview src={previewSrc} onClose={closePreview} onError={previewFailed} />
{/if}

<style>
  .journal {
    display: flex;
    flex-direction: column;
    gap: var(--sp-3);
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .summary-block {
    display: flex;
    flex-direction: column;
    gap: var(--sp-1);
  }
  p {
    margin: 0;
  }
  .caption {
    font-size: var(--text-xs);
    color: var(--paper-dim);
  }
  .summary {
    font-size: var(--text-base);
    white-space: pre-line;
    line-height: 1.6;
  }
  .placeholder,
  .verdict {
    color: var(--paper-dim);
  }
  .verdict {
    font-size: var(--text-xs);
  }
  .draft {
    color: var(--paper);
    background: var(--asphalt-700);
    border-radius: var(--radius-sm);
    padding: var(--sp-1);
    font-size: var(--text-xs);
    white-space: normal;
  }
  .disclosure {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    width: 100%;
    min-height: 44px;
    padding: 0 var(--sp-2);
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--paper);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 120ms ease-out;
  }
  .disclosure:hover {
    background: var(--asphalt-700);
  }
  .steps-wrap {
    container-type: inline-size;
    min-width: 0;
  }
  .steps {
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
