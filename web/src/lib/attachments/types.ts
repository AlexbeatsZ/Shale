export interface CleanupPreview {
  token: string; expiresAt: number;
  candidates: { path: string; size: number; mtime: number; revision: string }[];
  totalBytes: number;
  protected: { path: string; reason: string }[];
  issues: { path: string; code: string; message: string; blocking: boolean }[];
  canExecute: boolean; scannedSources: number;
}
export interface CleanupResult {
  moved: { path: string; trashPath: string }[];
  failed: { path: string; message: string }[];
  stopped: string | null;
}
/** Inject the existing authenticated request wrapper; no second fetch/error stack. */
export type CleanupRequest = <T>(url: string, options?: RequestInit) => Promise<T>;
