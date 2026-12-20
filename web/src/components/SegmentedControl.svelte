<script lang="ts" generics="T extends string | number | boolean">
  let {
    label,
    options,
    value = $bindable(),
  }: {
    label: string;
    options: { label: string; value: T }[];
    value: T;
  } = $props();
</script>

<div class="segmented" role="group" aria-label={label}>
  {#each options as option (option.value)}
    <button
      type="button"
      aria-pressed={value === option.value}
      onclick={() => {
        value = option.value;
      }}>{option.label}</button
    >
  {/each}
</div>
