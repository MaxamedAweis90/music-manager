export const MIN_PASSWORD_LENGTH = 12;
export const MAX_PASSWORD_LENGTH = 128;

export function passwordPolicyMessage(password: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) {
    return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return `Use at most ${MAX_PASSWORD_LENGTH} characters.`;
  }
  return null;
}

export function resetPasswordValidation(
  code: string,
  newPassword: string,
  confirmPassword: string,
): string | null {
  if (!/^\d{6}$/.test(code)) return 'Enter the 6-digit code from your email.';
  const policy = passwordPolicyMessage(newPassword);
  if (policy) return policy;
  if (newPassword !== confirmPassword) return 'The new passwords do not match.';
  return null;
}
