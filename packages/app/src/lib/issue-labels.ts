/** Normalize issue/PR label names: trim, drop empties, keep first spelling. */
export function normalizeLabelNames(labels: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of labels) {
    const name = raw.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out;
}

/** True when two label lists contain the same names, ignoring order/case. */
export function sameLabelSet(a: string[], b: string[]): boolean {
  const left = normalizeLabelNames(a)
    .map((n) => n.toLowerCase())
    .sort();
  const right = normalizeLabelNames(b)
    .map((n) => n.toLowerCase())
    .sort();
  if (left.length !== right.length) return false;
  return left.every((name, i) => name === right[i]);
}
