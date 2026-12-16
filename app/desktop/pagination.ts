import { invariant } from "./errors.js";

export function validatePage(limit: number, offset: number): void {
  invariant(Number.isSafeInteger(limit) && limit >= 1 && limit <= 100 && Number.isSafeInteger(offset) && offset >= 0, "LOCAL_FILTER_INVALID", "Invalid pagination");
}

export function clampOffset(offset: number, limit: number, total: number): number {
  const lastPage = Math.floor(Math.max(0, total - 1) / limit) * limit;
  return Math.min(offset, lastPage);
}
