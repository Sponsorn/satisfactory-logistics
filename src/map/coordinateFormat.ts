/** The in-game map shows world meters rounded to whole numbers: "-1467, -1130". */
export function formatInGameCoords(gameX: number, gameY: number): string {
  const meters = (cm: number) => Math.round(cm / 100) || 0;
  return `${meters(gameX)}, ${meters(gameY)}`;
}

/** World centimeters, the unit the save and the map data use. */
export function formatPreciseCoords(gameX: number, gameY: number): string {
  const cm = (value: number) => Math.round(value).toLocaleString('en-US');
  return `${cm(gameX)} / ${cm(gameY)}`;
}
