import { tick } from 'svelte';

function focusOwner(stage: HTMLElement, lost: Element): HTMLElement | null {
  if (lost.matches('.ready-prompt')) {
    return (
      stage.querySelector<HTMLElement>('.ready-footer button:enabled') ??
      stage.querySelector<HTMLElement>('.action-area')
    );
  }
  const pager = lost.closest('.stage-pages')?.querySelector<HTMLElement>('nav button:enabled');
  return pager && stage.contains(pager) ? pager : stage.querySelector<HTMLElement>('.nameplate');
}

/**
 * Call before the stage updates. If the update removes or disables the focused performer, pager
 * or ready prompt, focus moves to the control that took over its job.
 */
export function keepStageFocus(stage: HTMLElement): void {
  const focused = stage.querySelector('.stage-pages :focus, .lineup article :focus');
  if (!focused) return;
  void tick().then(() => {
    const active = document.activeElement;
    if (active !== document.body && active !== focused) return;
    if (!stage.isConnected || document.querySelector('dialog:modal')) return;
    if (focused.isConnected && !focused.matches(':disabled')) return;
    focusOwner(stage, focused)?.focus({ preventScroll: true });
  });
}
