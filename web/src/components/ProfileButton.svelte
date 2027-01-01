<script lang="ts">
  import { shellText } from '../i18n/shell';
  import { ChevronDown } from '@lucide/svelte';
  import type { ParticipantColorId } from '$shared/colors';
  import Avatar from './Avatar.svelte';
  let {
    name,
    color,
    login,
    onclick,
  }: {
    name: string;
    color: ParticipantColorId;
    login?: string;
    onclick: (event: MouseEvent) => void;
  } = $props();
</script>

<button
  type="button"
  class="btn profile"
  aria-haspopup="dialog"
  aria-label={login ? `${shellText.account} · ${name} @${login}` : shellText.profile}
  title={login ? shellText.account : shellText.profile}
  {onclick}
>
  <Avatar {name} colorId={color} />
  <span class="identity"
    ><strong>{name}</strong>{#if login}<small>@{login}</small>{/if}</span
  >
  <span class="chevron"><ChevronDown size={16} aria-hidden="true" /></span>
</button>

<style>
  .profile {
    text-align: left;
    padding: var(--sp-1) var(--sp-2);
  }
  .identity {
    display: grid;
    line-height: 1.35;
    max-width: 14ch;
  }
  .identity > * {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  small,
  .chevron {
    color: var(--paper-dim);
    font-weight: 400;
  }
  @media (max-width: 1020px) {
    .identity,
    .chevron {
      display: none;
    }
    .profile {
      padding: 0;
      min-width: var(--control-h);
    }
  }
</style>
