export function normalizeIdKey(raw: string): string {
  return (raw || '').normalize('NFKC').trim().toLowerCase();
}

export function numericCanonicalKey(raw: string): string | null {
  const cleaned = (raw || '').normalize('NFKC').trim();
  const m = cleaned.match(/^0*(\d+)(?:\.0+)?$/);
  if (!m) return null;
  return String(Number(m[1]));
}

export function idsEqual(a: string, b: string): boolean {
  const ka = normalizeIdKey(a);
  const kb = normalizeIdKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const na = numericCanonicalKey(a);
  const nb = numericCanonicalKey(b);
  return Boolean(na && nb && na === nb);
}

export function buildIdLookup<T>(
  items: T[],
  getId: (item: T) => string,
  getExtraKeys?: (item: T) => string[]
): (rawId: string) => T | undefined {
  const exactMap = new Map<string, T>();
  const numMap = new Map<string, T>();
  const extraMap = new Map<string, T>();

  for (const item of items) {
    const id = getId(item);
    const k = normalizeIdKey(id);
    if (k && !exactMap.has(k)) exactMap.set(k, item);
    const nk = numericCanonicalKey(id);
    if (nk && !numMap.has(nk)) numMap.set(nk, item);
    if (getExtraKeys) {
      for (const extra of getExtraKeys(item)) {
        const ek = normalizeIdKey(extra);
        if (ek && !extraMap.has(ek)) extraMap.set(ek, item);
      }
    }
  }

  return (rawId: string) => {
    const k = normalizeIdKey(rawId);
    if (!k) return undefined;
    const exact = exactMap.get(k);
    if (exact) return exact;
    const nk = numericCanonicalKey(rawId);
    if (nk) {
      const byNum = numMap.get(nk);
      if (byNum) return byNum;
    }
    return extraMap.get(k);
  };
}
