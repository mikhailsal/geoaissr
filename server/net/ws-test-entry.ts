/** Distinct simulated browsers unless a test explicitly shares an ID. */
export function entry(browserId = crypto.randomUUID()) {
  return { browserId, diagnosticsVersion: 1 };
}

export function invitation(token: string) {
  return { type: 'hello', ...entry(), token } as const;
}

export function acceptedJoin(
  seq: number,
  nick: string,
  color: string | undefined,
  profileId?: string,
) {
  return { type: 'join', diagnosticsAccepted: true, seq, nick, color, profileId } as const;
}
