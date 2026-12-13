const DEFAULT_ADMIN_EMAILS = ['aiorevenco@gmail.com', 'maximrevencode@gmail.com'] as const;

function parseEnvAdminEmails(rawEnv?: string | null): string[] {
  if (!rawEnv || typeof rawEnv !== 'string') return [];
  return rawEnv
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Returns the normalized lowercase set of authorized admin emails, merging
 * the built-in default (`aiorevenco@gmail.com`) with any comma-separated
 * entries in `VITE_ADMIN_EMAILS`.
 */
export function getAdminEmailSet(extraEnvValue?: string | null): Set<string> {
  const envValue =
    extraEnvValue !== undefined
      ? extraEnvValue
      : typeof import.meta !== 'undefined' &&
          (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_ADMIN_EMAILS
        ? (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_ADMIN_EMAILS
        : '';

  return new Set<string>([
    ...DEFAULT_ADMIN_EMAILS,
    ...parseEnvAdminEmails(envValue),
  ]);
}

/**
 * Returns true if the given user email matches an authorized admin account.
 * Used to restrict internal System Status diagnostics inside Creator DNA.
 */
export function isAdminUser(
  email?: string | null,
  extraEnvValue?: string | null
): boolean {
  if (!email || typeof email !== 'string') return false;
  const normalized = email.trim().toLowerCase();
  if (!normalized) return false;
  return getAdminEmailSet(extraEnvValue).has(normalized);
}
