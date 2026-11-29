<script lang="ts">
  import { onMount } from 'svelte';
  import type { JournalFrame } from '$shared/bot-journal';
  import type { LoadArchivedFrame } from '../lib/statistics';
  import ImagePreview from './ImagePreview.svelte';

  let {
    frame,
    load,
    onClose,
  }: { frame: JournalFrame; load: LoadArchivedFrame; onClose: () => void } = $props();

  let source = $state<string | null>(null);
  let pending = $state(true);
  let error = $state<string | undefined>();

  onMount(() => {
    const request = new AbortController();
    let objectUrl: string | undefined;
    void load(frame.thumbUrl, request.signal)
      .then((blob) => {
        if (request.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        source = objectUrl;
      })
      .catch((cause: unknown) => {
        if (!request.signal.aborted && cause instanceof Error) error = cause.message;
      })
      .finally(() => {
        if (!request.signal.aborted) pending = false;
      });
    return () => {
      request.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  });
</script>

<ImagePreview
  src={source}
  loading={pending}
  {error}
  {onClose}
  onError={() => {
    source = null;
  }}
/>
