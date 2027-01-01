<script lang="ts">
  import { botCopy as ui } from '../i18n/bots';

  import { onDestroy } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';
  import { Eye, Move, ScanEye } from '@lucide/svelte';
  import type { BotTurnThumbView } from '$shared/protocol';
  import { formatZoom } from '../i18n/format';
  import ImagePreview from './ImagePreview.svelte';
  let { thumbs }: { thumbs: BotTurnThumbView[] } = $props();
  let ordered = $derived([
    ...thumbs.filter((t) => t.action === 'observe'),
    ...thumbs.filter((t) => t.action !== 'observe'),
  ]);
  let broken = $state<Record<string, boolean>>({});
  const ready = new SvelteSet<string>();
  const preloaded = new SvelteMap<string, HTMLImageElement>();
  let zoomedThumb = $state<BotTurnThumbView | null>(null);
  const zoomedUrl = $derived(
    zoomedThumb?.fullUrl && ready.has(zoomedThumb.fullUrl) && !broken[zoomedThumb.fullUrl]
      ? zoomedThumb.fullUrl
      : (zoomedThumb?.thumbUrl ?? null),
  );
  let previewDialog = $state<HTMLDialogElement | null>(null);

  $effect(() => {
    const urls = new Set(thumbs.flatMap((thumb) => (thumb.fullUrl ? [thumb.fullUrl] : [])));
    for (const [url, image] of preloaded) {
      if (urls.has(url)) continue;
      preloaded.delete(url);
      image.removeAttribute('src');
      ready.delete(url);
    }
    for (const url of urls) {
      if (preloaded.has(url)) continue;
      // Retain decoded images while the card is open, including no-store responses.
      const image = new Image();
      preloaded.set(url, image);
      image.src = url;
      void image.decode().then(
        () => {
          if (preloaded.get(url) === image) ready.add(url);
        },
        () => {
          if (preloaded.get(url) === image) markBroken(url);
        },
      );
    }
  });

  onDestroy(() => {
    for (const image of preloaded.values()) image.removeAttribute('src');
    preloaded.clear();
  });

  $effect(() => {
    if (zoomedUrl && previewDialog && !previewDialog.open) previewDialog.showModal();
  });
  function markBroken(url: string): void {
    broken = { ...broken, [url]: true };
  }
  function previewError(): void {
    if (!zoomedUrl) return;
    const failed = zoomedUrl;
    markBroken(failed);
    if (failed === zoomedThumb?.thumbUrl) zoomedThumb = null;
  }
</script>

{#if thumbs.length}
  {#if ordered[0]?.action === 'observe'}<h4>{ui.observe}</h4>{/if}
  <div class="timeline" role="list" aria-label={ui.seen}>
    {#each ordered as thumb, index (`${thumb.thumbUrl}-${index}`)}
      <div class="thumb-item" role="listitem">
        {#if broken[thumb.thumbUrl]}<div class="thumb-fallback">
            {ui.expired}
          </div>
        {:else}
          <button
            type="button"
            class="thumb-btn"
            aria-haspopup="dialog"
            onclick={() => {
              zoomedThumb = thumb;
            }}
          >
            <img
              src={thumb.thumbUrl}
              alt={`${ui.turn} ${thumb.turn}: ${thumb.label}`}
              onerror={() => {
                markBroken(thumb.thumbUrl);
                if (thumb.fullUrl) markBroken(thumb.fullUrl);
              }}
            />
          </button>
        {/if}
        <div class="detail">
          <strong class="action">
            {#if thumb.action === 'observe'}<ScanEye size={16} aria-hidden="true" />{thumb.label}
            {:else if thumb.action === 'look'}<Eye size={16} aria-hidden="true" />{thumb.turn} · {ui.look}
            {:else}<Move size={16} aria-hidden="true" />{thumb.turn} · {ui.move}{/if}
          </strong>
          {#if thumb.params}
            <div class="params">
              <span>{ui.heading} {thumb.params.heading}°</span>
              {#if thumb.params.pitch}<span>{ui.pitch} {thumb.params.pitch}°</span>{/if}
              {#if thumb.params.fov !== undefined}<span
                  >{ui.zoom} {formatZoom(thumb.params.fov)}× (fov {thumb.params.fov}°)</span
                >{/if}
              {#if thumb.params.step !== undefined}<span>{ui.step} {thumb.params.step}</span>{/if}
              {#if thumb.params.distanceM !== undefined}<span
                  >{ui.drive} {thumb.params.distanceM} {ui.metres}</span
                >{/if}
            </div>
          {/if}
          {#if thumb.hypothesis}<p dir="auto">{thumb.hypothesis}</p>{/if}
        </div>
      </div>
    {/each}
  </div>
{/if}
{#if zoomedUrl && !broken[zoomedUrl]}
  <ImagePreview src={zoomedUrl} onClose={() => (zoomedThumb = null)} onError={previewError} />
{/if}

<style>
  .timeline {
    display: flex;
    flex-direction: column;
    gap: var(--sp-2);
    min-width: 0;
  }
  h4 {
    margin: 0;
    font-size: 0.9rem;
  }
  .thumb-item {
    display: grid;
    grid-template-columns: minmax(80px, 128px) minmax(0, 1fr);
    gap: var(--sp-2);
    align-items: start;
  }
  .thumb-btn {
    padding: 0;
    border: 1px solid var(--line);
    border-radius: var(--radius-sm);
    overflow: hidden;
    background: var(--asphalt-800);
    cursor: pointer;
  }
  .thumb-btn img {
    width: 100%;
    height: 84px;
    object-fit: cover;
    display: block;
  }
  .thumb-fallback {
    min-height: 84px;
    padding: var(--sp-1);
    border-radius: var(--radius-sm);
    border: 1px solid var(--line);
    background: var(--asphalt-800);
    color: var(--paper-dim);
    font-size: 0.875rem;
    display: flex;
    align-items: center;
    text-align: center;
  }
  .detail {
    min-width: 0;
    overflow-wrap: anywhere;
    font-size: 0.875rem;
  }
  .action {
    display: flex;
    align-items: center;
    gap: var(--sp-1);
  }
  .params {
    display: flex;
    flex-wrap: wrap;
    gap: var(--sp-1);
    margin-top: var(--sp-1);
  }
  .params span {
    background: var(--asphalt-700);
    border-radius: var(--radius-sm);
    padding: var(--sp-1);
  }
  p {
    font-size: 1rem;
    margin: var(--sp-1) 0 0;
    white-space: pre-line;
  }
</style>
