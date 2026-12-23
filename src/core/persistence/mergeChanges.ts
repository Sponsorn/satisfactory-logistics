type PlainObject = Record<string, unknown>;

function isPlainObject(value: unknown): value is PlainObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(v => typeof v === 'string');
}

/** Deep equality where a missing key and an `undefined` one are the same. */
export function isSameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => isSameData(v, b[i]));
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(key =>
    isSameData(a[key], b[key]),
  );
}

/**
 * Three-way merge: applies what changed between `base` and `theirs` to `mine`.
 * When both sides changed the same value, `mine` wins, except that an edit
 * always beats a deletion. Returns `mine` itself when it needs no change.
 */
export function mergeChanges<T>(base: unknown, mine: T, theirs: unknown): T;
export function mergeChanges(
  base: unknown,
  mine: unknown,
  theirs: unknown,
): unknown {
  if (isSameData(base, theirs) || isSameData(mine, theirs)) return mine;
  if (isSameData(base, mine)) return theirs;
  if (mine === undefined) return theirs;
  if (theirs === undefined) return mine;

  if (isPlainObject(mine) && isPlainObject(theirs)) {
    const from = isPlainObject(base) ? base : {};
    const merged: PlainObject = {};
    for (const key of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const value = mergeChanges(from[key], mine[key], theirs[key]);
      if (value !== undefined) merged[key] = value;
    }
    return merged;
  }

  if (isIdList(mine) && isIdList(theirs)) {
    const before = new Set(isIdList(base) ? base : []);
    const current = new Set(mine);
    const other = new Set(theirs);
    return [
      ...mine.filter(id => other.has(id) || !before.has(id)),
      ...theirs.filter(id => !current.has(id) && !before.has(id)),
    ];
  }

  return mine;
}
