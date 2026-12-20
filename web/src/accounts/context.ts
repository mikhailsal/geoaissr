import { getContext, setContext } from 'svelte';
import type { Account, Directory } from './api';

interface AccountContext {
  readonly account: Account | null;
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
