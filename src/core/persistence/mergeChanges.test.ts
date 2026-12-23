import { describe, expect, it } from 'vitest';
import { mergeChanges } from './mergeChanges';

describe('mergeChanges', () => {
  it('keeps additions and edits from both sides', () => {
    // Arrange
    const base = { a: { amount: 1 }, b: { amount: 1 } };
    const mine = { a: { amount: 2 }, b: { amount: 1 }, c: { amount: 3 } };
    const theirs = { a: { amount: 1 }, b: { amount: 9 }, d: { amount: 4 } };

    // Act
    const merged = mergeChanges(base, mine, theirs);

    // Assert
    expect(merged).toEqual({
      a: { amount: 2 },
      b: { amount: 9 },
      c: { amount: 3 },
      d: { amount: 4 },
    });
  });

  it('removes what one side deleted and the other left alone', () => {
    const base = { a: 1, b: 2 };
    expect(mergeChanges(base, { a: 1, b: 2 }, { a: 1 })).toEqual({ a: 1 });
    expect(mergeChanges(base, { a: 1 }, { a: 1, b: 2 })).toEqual({ a: 1 });
  });

  it('keeps an edit when the other side deleted the same thing', () => {
    const base = { a: { amount: 1 } };
    const edited = { a: { amount: 2 } };
    expect(mergeChanges(base, edited, {})).toEqual(edited);
    expect(mergeChanges(base, {}, edited)).toEqual(edited);
  });

  it('combines additions and removals in id lists', () => {
    expect(
      mergeChanges(['a', 'b'], ['a', 'b', 'mine'], ['b', 'theirs']),
    ).toEqual(['b', 'mine', 'theirs']);
  });

  it('prefers my value when both sides changed it', () => {
    expect(mergeChanges({ n: 1 }, { n: 2 }, { n: 3 })).toEqual({ n: 2 });
  });

  it('returns my object untouched when the other side changed nothing', () => {
    const mine = { a: 1, b: undefined };
    expect(mergeChanges({ a: 1 }, mine, { a: 1 })).toBe(mine);
  });
});
