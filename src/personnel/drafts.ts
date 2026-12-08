export type Flush = () => Promise<boolean>;
export type RegisterFlush = (flush: Flush | null, park?: () => boolean) => void;
export function draftKey(scope: string, section: string, id: string) {
  return `blanco-hr-draft:${scope}:${section}:${id}`;
}
export function readDraft<T>(
  key: string,
  valid?: (value: unknown) => value is T,
): { version: number; value: T } | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (
      !draft ||
      typeof draft !== 'object' ||
      !Number.isInteger(draft.version) ||
      draft.version < 0 ||
      !Object.prototype.hasOwnProperty.call(draft, 'value') ||
      (valid && !valid(draft.value))
    )
      return null;
    return draft;
  } catch {
    return null;
  }
}
export function writeDraft<T>(key: string, version: number, value: T) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ version, value }));
    return true;
  } catch {
    /* Server saving remains available when browser storage is full. */
    return false;
  }
}
export function clearDraft(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* unavailable storage */
  }
}
export function clearPersonnelDrafts() {
  for (const key of Object.keys(sessionStorage))
    if (key.startsWith('blanco-hr-draft:')) sessionStorage.removeItem(key);
}
