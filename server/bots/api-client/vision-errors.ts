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
      return 'Не удалось запустить клиент API для проверки зрения.';
    case exits.provider:
      return 'Сервис ИИ недоступен, отклонил запрос или вернул некорректный ответ.';
    case exits.timeout:
      return 'Сервис ИИ не ответил вовремя.';
    case exits.limited:
      return 'Сервис ИИ ограничил частоту запросов (429).';
    case exits.relay:
      return 'Клиент API не получил подтверждение от игры.';
    case exits.frame:
      return 'Игра не передала корректное изображение JPEG.';
    case exits.context:
      return 'Превышен размер контекста модели.';
    case exits.calls:
      return 'Модель не выполнила требуемые вызовы инструментов observe и final_guess.';
    case exits.end:
      return 'Модель исчерпала лимит времени или шагов без итогового ответа.';
    default:
      return 'Клиент API не запустился или аварийно завершил работу.';
  }
}
