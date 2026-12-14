import { describe, expect, it } from 'vitest';
import { formatInGameCoords, formatPreciseCoords } from './coordinateFormat';

describe('formatInGameCoords', () => {
  it('shows world centimeters as whole meters, the way the in-game map does', () => {
    // Arrange
    const x = -146_712;
    const y = -112_960;

    // Act
    const result = formatInGameCoords(x, y);

    // Assert
    expect(result).toBe('-1467, -1130');
  });

  it('prints zero without a minus sign', () => {
    expect(formatInGameCoords(-20, 30)).toBe('0, 0');
  });
});

describe('formatPreciseCoords', () => {
  it('keeps the full centimeter values with thousands separators', () => {
    expect(formatPreciseCoords(-146_712, 12_163)).toBe('-146,712 / 12,163');
  });
});
