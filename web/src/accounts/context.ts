import { getContext, setContext } from 'svelte';
import type { Account, Directory } from './api';
import type { EndSession } from './session';

interface AccountContext {
  endSession: EndSession;
  readonly account: Account | null;
  readonly hasRetainedPano: boolean;
  readonly directory: Directory | null;
  readonly onReturn?: (event: MouseEvent) => void;
  refresh: () => Promise<void>;
}

const key = Symbol('account');
export function provideAccount(context: AccountContext) {
  setContext(key, context);
}

export function useAccount() {
  return getContext<AccountContext | undefined>(key);
}
