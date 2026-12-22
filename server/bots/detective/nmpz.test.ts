import { expect, test } from 'bun:test';
import { ASK, FINAL, TARGET, makeSession, stubImageService } from './test-helpers.ts';

function fixedRound(blinkExpired?: () => boolean) {
  const url = '/thumb/shared';
  const jpeg = Buffer.from('shared-image');
  const target = { ...TARGET, nmpzFrame: { url, width: 480, height: 270, heading: 127, jpeg } };
  const round = makeSession({
    target,
    blinkExpired,
    moveEnabled: true,
    moveLimit: 4,
    imageService: {
      ...stubImageService(),
      getObserveViews: ({ target }) =>
        Promise.resolve(
          target.nmpzFrame
            ? [
                {
                  jpeg: target.nmpzFrame.jpeg,
                  thumbId: 'shared',
                  thumbUrl: url,
                  fullId: 'shared',
                  fullUrl: url,
                  label: 'Азимут 127°',
                },
              ]
            : [],
        ),
      getLookView: () => {
        throw new Error('NMPZ must never render a look');
      },
      getMoveView: () => {
        throw new Error('NMPZ must never render a move');
      },
    },
  });
  return { ...round, url, jpeg };
}

// Value: protects=the eyes get the shared bytes, exchange text with an image-blind brain, and
// cannot spend a camera action even when the slot has turns; seam=two-role tool session.
test('an NMPZ Detective observes one still, exchanges descriptions, and guesses', async () => {
  const { session, log, url, jpeg } = fixedRound();
  try {
    const still = await session.call('eyes', 'observe', {});
    expect(still.text).toContain('Кадр 1 — общий кадр NMPZ. Азимут: 127°');
    expect(still.images).toEqual([
      { name: 'frame-1.jpg', base64: jpeg.toString('base64'), mimeType: 'image/jpeg' },
    ]);
    expect((await session.call('eyes', 'observe', {})).images).toEqual(still.images);
    for (const tool of ['look', 'move']) {
      expect(await session.call('eyes', tool, { heading: 90 })).toMatchObject({
        isError: true,
        text: 'В NMPZ доступен только общий кадр.',
      });
    }
    expect((await session.call('brain', 'observe', {})).isError).toBe(true);
    expect(
      (
        await session.call('eyes', 'report', {
          sections: { road: [{ text: 'Белая прерывистая осевая линия', frame: 1 }] },
        })
      ).isError,
    ).toBeUndefined();
    const brief = await session.call('brain', 'briefing', {});
    expect(brief.text).toContain('Белая прерывистая осевая линия (кадр 1)');
    expect(brief.images).toBeUndefined();
    const drive = { kind: 'drive', heading: 90, distance_m: 400, topic: 'дорожные указатели' };
    expect((await session.call('brain', 'ask', { ...ASK, requests: [drive] })).isError).toBe(true);
    const asked = session.call('brain', 'ask', {
      ...ASK,
      control: true,
      requests: [ASK.requests[0]],
    });
    const next = await session.call('eyes', 'next_request', {});
    expect(next.text).toContain('Отвечай только по кадру 1');
    expect(next.text).not.toContain('приблизь');
    const request = session.state.broker.current();
    if (!request) throw new Error('Missing Detective request');
    expect(
      (
        await session.call('eyes', 'answer', {
          request_id: request.id,
          answers: [{ n: 1, value: 'Светлые прямоугольные номера', confidence: 'sure', frame: 1 }],
        })
      ).isError,
    ).toBeUndefined();
    const answer = await asked;
    expect(answer.text).toContain('Светлые прямоугольные номера');
    expect(answer.images).toBeUndefined();
    expect((await session.call('brain', 'final_guess', FINAL)).isError).toBeUndefined();
    expect(session.submittedGuess()).toBe(true);
    expect(session.turnsUsed()).toBe(0);
    expect(log.frames).toHaveLength(1);
    expect(log.frames[0]).toMatchObject({
      n: 1,
      action: 'observe',
      thumbUrl: url,
      params: { heading: 127 },
    });
    expect(log.guesses.at(-1)?.finalized).toBe(true);
  } finally {
    session.end();
  }
});

test('Blink NMPZ closes the shared frame but still lets the Detective report and guess', async () => {
  let closed = false;
  const { session, log, jpeg } = fixedRound(() => closed);
  try {
    const still = await session.call('eyes', 'observe', {});
    expect(still.images?.map((image) => image.base64)).toEqual([jpeg.toString('base64')]);
    for (const tool of ['look', 'move']) {
      expect((await session.call('eyes', tool, { heading: 90 })).isError).toBe(true);
    }
    closed = true;
    const late = await session.call('eyes', 'observe', {});
    expect(late.isError).toBe(true);
    expect(late.images).toBeUndefined();
    const report = await session.call('eyes', 'report', {
      sections: { road: [{ text: 'Белая разметка', frame: 1 }] },
    });
    expect(report.isError).toBeUndefined();
    const brief = await session.call('brain', 'briefing', {});
    expect(brief.text).toContain('Белая разметка');
    expect(brief.images).toBeUndefined();
    expect((await session.call('brain', 'final_guess', FINAL)).isError).toBeUndefined();
    expect(log.frames).toHaveLength(1);
    expect(session.turnsUsed()).toBe(0);
  } finally {
    session.end();
  }
});
