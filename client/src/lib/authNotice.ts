let currentNotice: string | null = null;

/**
 * One-shot notice shown on the sign-in screen after a session ends (for example
 * after signing out or forgetting the current device). Kept in memory so it
 * survives the auth-guard redirect without relying on navigation state.
 */
export function setAuthNotice(notice: string | null): void {
  currentNotice = notice;
}

export function getAuthNotice(): string | null {
  return currentNotice;
}
