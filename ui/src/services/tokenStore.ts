/**
 * The session token: the one place it is read and written.
 *
 * Storage can be blocked (a privacy mode, a site setting, a full quota) and
 * then every access throws. That reads as "not signed in" rather than an
 * error that leaves a page blank (audit F6): AdminGuard and the rest of the
 * app render signed out.
 */

const TOKEN_KEY = "civic_auth_token";

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function storeToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Signed in for this page only; the next visit asks again.
  }
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // Nothing stored, or nothing reachable: either way no token remains here.
  }
}

/**
 * The token another tab of this hub just stored (a storage event), or null.
 * The email's "Sign in" link opens a new tab; the tab the person asked for the
 * code in hears of it here and signs in too (Adam, 2026-12-15).
 */
export function tokenStoredElsewhere(e: StorageEvent): string | null {
  return e.key === TOKEN_KEY && e.newValue ? e.newValue : null;
}
