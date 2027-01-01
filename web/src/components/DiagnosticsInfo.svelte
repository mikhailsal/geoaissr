<script lang="ts">
  import { diagnosticText as defaultText } from '../i18n/shell';
  let {
    beforeEntry = false,
    diagnosticText = defaultText,
  }: {
    beforeEntry?: boolean;
    diagnosticText?: typeof defaultText;
  } = $props();
</script>

<details>
  <summary>{beforeEntry ? diagnosticText.more : diagnosticText.title}</summary>
  <p>
    {diagnosticText.required}
  </p>
  <p>{diagnosticText.logged}</p>
  <ul>
    <li>
      {diagnosticText.errors}
    </li>
    <li>
      {diagnosticText.frames}
    </li>
    <li>
      {diagnosticText.system}
    </li>
    <li>
      {diagnosticText.rendering}
    </li>
  </ul>
  <p>
    {diagnosticText.maps}
  </p>
  <p>{diagnosticText.retention}</p>
</details>

<style>
  details {
    min-width: 0;
    color: var(--paper-dim);
    font-size: var(--text-xs);
    line-height: 1.5;
    text-align: left;
    overflow-wrap: anywhere;
    white-space: normal;
  }
  summary {
    width: fit-content;
    padding-block: var(--sp-1);
    color: var(--paint);
    font-weight: 600;
    cursor: pointer;
  }
  p,
  ul,
  li + li {
    margin: var(--sp-2) 0 0;
  }
  ul {
    padding-left: var(--sp-4);
  }
</style>
