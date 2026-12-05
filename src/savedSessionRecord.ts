export function encodeSavedSession(origin: string, refreshToken: string): string {
  return JSON.stringify({ version: 1, origin, refreshToken });
}

export function readSavedSessionRecord(value: string | null, origin: string): string | null {
  if (!value) return null;
  try {
    const record = JSON.parse(value);
    if (record?.version === 1 && record.origin === origin &&
      typeof record.refreshToken === 'string' && record.refreshToken.length > 0) {
      return record.refreshToken;
    }
  } catch {
    // Older or invalid entries cannot authorize a session.
  }
  return null;
}
