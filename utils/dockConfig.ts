export const DOCK_STORAGE_KEY = 'workspace_dock_apps_v1';

export const DEFAULT_DOCK_APP_IDS: readonly string[] = [
  'calendar',
  'mail',
  'chat',
  'drive',
  'meet',
  'keep',
  'tasks',
];

export const ALL_DOCKABLE_APP_IDS: readonly string[] = [
  'calendar',
  'mail',
  'chat',
  'drive',
  'meet',
  'keep',
  'tasks',
  'doc',
  'sheet',
  'slide',
  'forms',
  'search',
  'unified',
  'security',
  'permissions',
  'settings',
];

const VALID_DOCK_ID_SET = new Set(ALL_DOCKABLE_APP_IDS);

export function normalizeDockAppIds(candidateIds: readonly string[]): string[] {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of candidateIds) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (!id || !VALID_DOCK_ID_SET.has(id) || seen.has(id)) continue;
    seen.add(id);
    unique.push(id);
  }
  return unique.length > 0 ? unique : [...DEFAULT_DOCK_APP_IDS];
}

export function parseDockAppIds(raw: string | null): string[] {
  if (!raw) return [...DEFAULT_DOCK_APP_IDS];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_DOCK_APP_IDS];
    return normalizeDockAppIds(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return [...DEFAULT_DOCK_APP_IDS];
  }
}

export function loadDockAppIds(): string[] {
  if (typeof window === 'undefined') return [...DEFAULT_DOCK_APP_IDS];
  try {
    return parseDockAppIds(window.localStorage.getItem(DOCK_STORAGE_KEY));
  } catch {
    return [...DEFAULT_DOCK_APP_IDS];
  }
}

export function saveDockAppIds(ids: readonly string[]): string[] {
  const normalized = normalizeDockAppIds(ids);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(DOCK_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore storage quota errors
    }
  }
  return normalized;
}

export function toggleDockApp(ids: readonly string[], appId: string): string[] {
  const current = normalizeDockAppIds(ids);
  if (!VALID_DOCK_ID_SET.has(appId)) return current;
  if (current.includes(appId)) {
    // Keep at least 1 pinned app so the Dock never becomes empty.
    if (current.length <= 1) return current;
    return current.filter((id) => id !== appId);
  }
  return [...current, appId];
}

export function reorderDockApps(ids: readonly string[], fromIndex: number, toIndex: number): string[] {
  const current = normalizeDockAppIds(ids);
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= current.length ||
    toIndex >= current.length ||
    fromIndex === toIndex
  ) {
    return current;
  }
  const next = [...current];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function resetDockAppIds(): string[] {
  return [...DEFAULT_DOCK_APP_IDS];
}
