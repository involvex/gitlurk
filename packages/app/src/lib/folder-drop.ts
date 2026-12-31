/** First non-empty path from a Tauri drop payload; extra paths are ignored. */
export function firstDroppedPath(paths: readonly string[]): string | null {
  const path = paths[0]?.trim() ?? '';
  return path.length > 0 ? path : null;
}
