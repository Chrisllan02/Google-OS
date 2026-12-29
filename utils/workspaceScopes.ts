export const CORE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.freebusy',
  'https://www.googleapis.com/auth/calendar.calendars',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/contacts.other.readonly',
] as const;

export const WORKSPACE_CORPORATE_SCOPES = [
  'https://www.googleapis.com/auth/directory.readonly',
  'https://www.googleapis.com/auth/chat.spaces.readonly',
  'https://www.googleapis.com/auth/chat.spaces.create',
  'https://www.googleapis.com/auth/chat.messages',
  'https://www.googleapis.com/auth/chat.memberships',
  'https://www.googleapis.com/auth/chat.users.readstate',
] as const;

export const WORKSPACE_SCOPES = [
  ...CORE_WORKSPACE_SCOPES,
  ...WORKSPACE_CORPORATE_SCOPES,
] as const;

const CONSUMER_GOOGLE_DOMAINS = new Set(['gmail.com', 'googlemail.com']);

export function isConsumerGoogleEmail(email?: string | null): boolean {
  const clean = (email || '').trim().toLowerCase();
  const at = clean.lastIndexOf('@');
  if (at <= 0) return false;
  return CONSUMER_GOOGLE_DOMAINS.has(clean.slice(at + 1));
}

/**
 * Consumer @gmail.com accounts do not support Google Workspace Directory or Google Chat APIs.
 * Skipping those corporate-only scopes when a consumer loginHint is known keeps the consent screen
 * smaller and avoids unnecessary permission friction.
 */
export function getWorkspaceScopesForAccount(loginHint?: string | null): readonly string[] {
  if (isConsumerGoogleEmail(loginHint)) {
    return CORE_WORKSPACE_SCOPES;
  }
  return WORKSPACE_SCOPES;
}
