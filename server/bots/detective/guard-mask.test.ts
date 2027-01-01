import { expect, test } from 'bun:test';
import { createPlaceGuard, maskPlaceWords } from './guard.ts';

const guard = createPlaceGuard();

test('dotted abbreviations leave no shorter place abbreviation in the report', () => {
  expect(maskPlaceWords(guard, 'U.S.A. or U.S. near «U.S.A.»')).toEqual({
    text: '[…].[…].[…]. or […].[…]. near «U.S.A.»',
    masked: ['u', 's', 'a', 'u', 's'],
  });
});

test('compound names mask every identifying part in source order, including ampersand aliases', () => {
  const text = 'Trinidad and Tobago, Trinidad & Tobago, New-York, «New York»';
  expect(maskPlaceWords(guard, text)).toEqual({
    text: '[…] and […], […] & […], […]-[…], «New York»',
    masked: ['trinidad', 'tobago', 'trinidad', 'tobago', 'new', 'york'],
  });
});

test('masking extra words does not change the first diagnostic or block ordinary words alone', () => {
  const text = 'new sign behind us, New York then Hong Kong';
  expect(guard.findPlaceWord(text)).toBe('york');
  expect(guard.findPlaceWord(`Paris then ${text}`)).toBe('paris');
  expect(maskPlaceWords(guard, text)).toEqual({
    text: 'new sign behind us, […] […] then […] […]',
    masked: ['new', 'york', 'hong', 'kong'],
  });
});
