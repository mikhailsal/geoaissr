import { vision } from '../../../shared/i18n/vision.ts';
import { ClientFailure } from './transport.ts';

// Private process protocol. Only the numeric exit status crosses into the vision result.
const exits = {
  launch: 40,
  provider: 41,
  timeout: 42,
  limited: 43,
  relay: 44,
  frame: 45,
  context: 46,
  calls: 47,
  end: 48,
} as const satisfies Record<ConstructorParameters<typeof ClientFailure>[0], number>;

// ClientFailure retains only its message. Match complete, locally constructed errors,
// never substrings of stderr or arbitrary exceptions.
const exitByMessage = new Map(
  (Object.keys(exits) as (keyof typeof exits)[]).map(
    (key) => [new ClientFailure(key).message, exits[key]] as const,
  ),
);

export function visionExitCode(error: unknown): number {
  if (!(error instanceof ClientFailure)) return 1;
  return exitByMessage.get(error.message) ?? 1;
}

export function visionFailureMessage(code: number | null): string {
  switch (code) {
    case exits.launch:
      return vision.en.launch;
    case exits.provider:
      return vision.en.provider;
    case exits.timeout:
      return vision.en.timeout;
    case exits.limited:
      return vision.en.limited;
    case exits.relay:
      return vision.en.relay;
    case exits.frame:
      return vision.en.frame;
    case exits.context:
      return vision.en.context;
    case exits.calls:
      return vision.en.calls;
    case exits.end:
      return vision.en.end;
    default:
      return vision.en.crash;
  }
}
