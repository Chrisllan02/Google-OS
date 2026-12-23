import { foldText } from './activityFeed';

export type PaletteGroup =
  | 'Ações'
  | 'Apps'
  | 'Contas'
  | 'Pessoas'
  | 'E-mails'
  | 'Conversas'
  | 'Eventos'
  | 'Arquivos'
  | 'Tarefas';

export const PALETTE_GROUPS: PaletteGroup[] = [
  'Ações',
  'Apps',
  'Contas',
  'Pessoas',
  'E-mails',
  'Conversas',
  'Eventos',
  'Arquivos',
  'Tarefas',
];

const GROUPS_WITHOUT_QUERY = new Set<PaletteGroup>(['Ações', 'Apps', 'Contas']);

export interface PaletteEntry {
  id: string;
  group: PaletteGroup;
  title: string;
  subtitle?: string;
  keywords?: string;
  /** Accounts the entry belongs to; empty means it is global. */
  accountIds?: string[];
  timeMs?: number;
  /** Returned by a server search, so it is shown even if the local text does not match. */
  remote?: boolean;
  run: () => void;
}

export function scoreEntry(entry: PaletteEntry, tokens: string[]): number {
  if (tokens.length === 0) return 1;
  const title = foldText(entry.title);
  const all = `${title} ${foldText(`${entry.subtitle || ''} ${entry.keywords || ''}`)}`;
  if (!tokens.every((t) => all.includes(t))) return entry.remote ? 1 : 0;
  const joined = tokens.join(' ');
  if (title === joined) return 100;
  if (title.startsWith(joined)) return 60;
  if (title.split(/\s+/).some((w) => w.startsWith(tokens[0]))) return 40;
  return title.includes(joined) ? 25 : 10;
}

export function rankEntries(
  entries: PaletteEntry[],
  query: string,
  options: { scope?: ReadonlySet<string> | null; perGroup?: number } = {},
): PaletteEntry[] {
  const { scope, perGroup = 6 } = options;
  const tokens = foldText(query).split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  const scored: Array<{ entry: PaletteEntry; score: number }> = [];
  for (const entry of entries) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    if (tokens.length === 0 && !GROUPS_WITHOUT_QUERY.has(entry.group)) continue;
    if (scope && entry.accountIds?.length && !entry.accountIds.some((id) => scope.has(id))) continue;
    const score = scoreEntry(entry, tokens);
    if (score > 0) scored.push({ entry, score });
  }
  return PALETTE_GROUPS.flatMap((group) =>
    scored
      .filter((s) => s.entry.group === group)
      .sort((a, b) => b.score - a.score || (b.entry.timeMs || 0) - (a.entry.timeMs || 0))
      .slice(0, tokens.length === 0 ? 40 : perGroup)
      .map((s) => s.entry),
  );
}

export function isPaletteShortcut(e: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
}): boolean {
  return !e.defaultPrevented && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k';
}

export function createLatestGuard(): () => () => boolean {
  let latest = 0;
  return () => {
    const mine = ++latest;
    return () => mine === latest;
  };
}
