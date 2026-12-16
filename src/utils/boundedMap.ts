/**
 * Bounded Map utilities to prevent unbounded in-memory growth on long-lived servers.
 */

export function setBoundedMapEntry<K, V>(
  map: Map<K, V>,
  key: K,
  value: V,
  maxEntries: number,
  isExpired?: (value: V) => boolean
): void {
  if (map.has(key)) {
    map.delete(key);
  }
  map.set(key, value);

  if (map.size <= maxEntries) return;

  if (isExpired) {
    for (const [k, v] of map.entries()) {
      if (isExpired(v)) {
        map.delete(k);
        if (map.size <= maxEntries) return;
      }
    }
  }

  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

export function touchBoundedMapEntry<K, V>(map: Map<K, V>, key: K): V | undefined {
  if (!map.has(key)) return undefined;
  const val = map.get(key) as V;
  map.delete(key);
  map.set(key, val);
  return val;
}
