import { nativeBridge } from "./transport";

export function storageScope() { return `.personal-v1.service.${encodeURIComponent(nativeBridge()?.origin ?? location.origin)}`; }
export function storageKey(key: string, scope = storageScope()) { return key + scope; }

type RecoveryStore = { key: string; maxLength: number; allowEmptyString?: boolean };
const MAX_RECORDS = 50;

// Bound the stored JSON before parsing. Each caller validates its own record shape and IDs.
export function readRecovery<T>(store: RecoveryStore, scope: string): T[] {
  const raw = localStorage.getItem(storageKey(store.key, scope));
  if (raw === null || (raw === "" && store.allowEmptyString)) return [];
  if (raw.length > store.maxLength) throw new Error();
  const records = JSON.parse(raw);
  if (!Array.isArray(records) || records.length > MAX_RECORDS) throw new Error();
  return records;
}

export function writeRecovery(store: RecoveryStore, scope: string, records: readonly unknown[]) {
  const key = storageKey(store.key, scope);
  if (!records.length) return localStorage.removeItem(key);
  if (records.length > MAX_RECORDS) throw new Error();
  const raw = JSON.stringify(records);
  if (raw.length > store.maxLength) throw new Error();
  localStorage.setItem(key, raw);
}
