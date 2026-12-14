/**
 * Helpers for natural Portuguese pluralization in UI copy and notifications.
 */
export function pluralizePt(count: number, singular: string, plural: string): string {
  return `${count} ${Math.abs(count) === 1 ? singular : plural}`;
}
