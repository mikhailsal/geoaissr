<script module lang="ts">
  import { writable } from 'svelte/store';
  import { setTelemetryEnabled, telemetryEnabled } from '../lib/telemetry';

  // The round menu can remain mounted behind the profile dialog.
  const enabled = writable(false, (set) => {
    const refresh = (): void => {
      set(telemetryEnabled());
    };
    refresh();
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
    };
  });
</script>

<script lang="ts">
  const description = $props.id();
</script>

<div class="diagnostics">
  <label class="preference">
    <input
      type="checkbox"
      role="switch"
      aria-describedby={description}
      checked={$enabled}
      onchange={(event) => {
        setTelemetryEnabled(event.currentTarget.checked);
        enabled.set(telemetryEnabled());
      }}
    />
    Отправлять диагностику
  </label>
  <div id={description}>
    После входа в комнату хост сохраняет только у себя на компьютере ваше имя, ошибки, частоту
    кадров и данные о браузере, ОС, экране и видеокарте. Журналы старше 14 дней очищаются только
    после успешного восстановления истории игр и могут храниться дольше. Диагностику можно отключить
    в этом браузере. Коды ошибок Google Карт отправляются всегда.
  </div>
</div>

<style>
  .diagnostics {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--paper-dim);
    font-size: var(--text-xs);
    line-height: 1.35;
    text-align: left;
    white-space: normal;
  }
  .diagnostics .preference {
    display: flex;
    align-items: center;
    gap: var(--sp-2);
    min-height: 32px;
    cursor: pointer;
    font-weight: 600;
    color: var(--paper);
  }
  input {
    flex-shrink: 0;
    accent-color: var(--paint);
    width: 18px;
    height: 18px;
    margin: 0;
    cursor: pointer;
  }
</style>
