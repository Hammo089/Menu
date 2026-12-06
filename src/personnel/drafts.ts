export type Flush = () => Promise<boolean>;
export type RegisterFlush = (flush: Flush | null) => void;
export function draftKey(scope: string, section: string, id: string) {
  return `blanco-hr-draft:${scope}:${section}:${id}`;
}
export function readDraft<T>(key: string): { version: number; value: T } | null {
  try {
    return JSON.parse(sessionStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}
export function writeDraft<T>(key: string, version: number, value: T) {
  try {
    sessionStorage.setItem(key, JSON.stringify({ version, value }));
  } catch {
    /* Server saving remains available when browser storage is full. */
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
