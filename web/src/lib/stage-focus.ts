import { tick } from 'svelte';

// Confirmation can restore focus to the opposite action while Enter is still held.
export function preventReadyRepeat(event: KeyboardEvent): void {
  if (event.repeat && event.key === 'Enter') event.preventDefault();
}

function focusOwner(stage: HTMLElement, lost: Element): HTMLElement | null {
  if (lost.matches('.ready-prompt, .ready-footer button')) {
    return (
      stage.querySelector<HTMLElement>('.ready-footer button:enabled') ??
      stage.querySelector<HTMLElement>('.action-area')
    );
  }
  const pager = lost.closest('.stage-pages')?.querySelector<HTMLElement>('nav button:enabled');
  return pager && stage.contains(pager) ? pager : stage.querySelector<HTMLElement>('.nameplate');
}

const pendingFocus = new WeakMap<HTMLElement, HTMLElement>();

/**
 * Call before the stage updates. If the update removes or disables the focused performer, pager
 * or ready prompt, focus moves to the control that took over its job.
 */
export function keepStageFocus(stage: HTMLElement): void {
  const focused = stage.querySelector<HTMLElement>(
    '.stage-pages :focus, .lineup article :focus, .ready-footer .confirm:focus, .action-area:focus',
  );
  const pending = pendingFocus.get(stage);
  if (!focused?.matches('.action-area')) pendingFocus.delete(stage);
  if (!focused) return;
  void tick().then(() => {
    const active = document.activeElement;
    if (active !== document.body && active !== focused) return;
    if (!stage.isConnected || document.querySelector('dialog:modal')) return;
    if (focused.matches('.action-area') && pending?.isConnected && pending.matches(':enabled')) {
      pendingFocus.delete(stage);
      pending.focus({ preventScroll: true });
      return;
    }
    if (focused.isConnected && !focused.matches(':disabled')) return;
    if (focused.matches('[aria-busy=true]')) pendingFocus.set(stage, focused);
    focusOwner(stage, focused)?.focus({ preventScroll: true });
  });
}
