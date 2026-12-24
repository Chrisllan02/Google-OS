import { TaskItem, TaskList, TaskRecurrence } from './GASBridge';

export type SortMode = 'manual' | 'date' | 'starred' | 'title' | 'completedAt';

export const RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  none: 'Sem repetição',
  daily: 'Diária',
  weekly: 'Semanal',
  monthly: 'Mensal',
  yearly: 'Anual',
};

export function parseTaskDate(value: string): Date {
  return new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
}

export function toTaskDay(value: string | undefined): string {
  if (!value) return '';
  const d = parseTaskDate(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isGoogleTask(task: Pick<TaskItem, 'id' | 'accountId'>): boolean {
  return Boolean(task.accountId) && !/^(tk_|sub_)/.test(String(task.id));
}

export function flattenTasks(tasks: TaskItem[]): TaskItem[] {
  return tasks.flatMap((t) => [t, ...flattenTasks(t.subtasks || [])]);
}

/** Estrela, hora, repetição, origem e subtarefas locais só existem neste aparelho: a sincronização não pode apagar. */
export function keepLocalTaskFields(
  remote: TaskItem[],
  cached: TaskItem[],
  keyOf: (task: TaskItem) => string,
): TaskItem[] {
  const cachedByKey = new Map(flattenTasks(cached).map((t) => [keyOf(t), t]));
  const merge = (t: TaskItem): TaskItem => {
    const own = cachedByKey.get(keyOf(t));
    const subtasks = [
      ...(t.subtasks || []).map(merge),
      ...(own?.subtasks || []).filter((s) => String(s.id).startsWith('tk_')),
    ];
    return {
      ...t,
      ...(own
        ? { starred: own.starred, time: own.time, recurrence: own.recurrence, linkedSource: own.linkedSource }
        : {}),
      ...(subtasks.length > 0 ? { subtasks } : {}),
    };
  };
  return remote.map(merge);
}

export function findTaskById(tasks: TaskItem[], id: string): TaskItem | undefined {
  for (const t of tasks) {
    if (t.id === id) return t;
    const sub = (t.subtasks || []).find((s) => s.id === id);
    if (sub) return { ...sub, listId: sub.listId || t.listId, accountId: sub.accountId || t.accountId };
  }
  return undefined;
}

export function patchTaskById(tasks: TaskItem[], id: string, patch: Partial<TaskItem>): TaskItem[] {
  return tasks.map((t) => {
    if (t.id === id) return { ...t, ...patch };
    if (!(t.subtasks || []).some((s) => s.id === id)) return t;
    return { ...t, subtasks: (t.subtasks || []).map((s) => (s.id === id ? { ...s, ...patch } : s)) };
  });
}

export function toRemoteTaskPatch(updates: Partial<TaskItem>): Partial<TaskItem> {
  const patch: Partial<TaskItem> = {};
  if ('title' in updates) patch.title = updates.title;
  if ('details' in updates) patch.details = updates.details;
  if ('completed' in updates) patch.completed = updates.completed;
  if ('date' in updates) patch.date = toTaskDay(updates.date);
  return patch;
}

export function computeNextRecurrenceDate(
  currentIso: string | undefined,
  recurrence: TaskRecurrence
): string {
  const parsed = currentIso ? parseTaskDate(currentIso) : new Date();
  const base = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const next = new Date(base);
  if (recurrence === 'daily') {
    next.setDate(next.getDate() + 1);
  } else if (recurrence === 'weekly') {
    next.setDate(next.getDate() + 7);
  } else if (recurrence === 'monthly') {
    const originalDay = base.getDate();
    const targetYear = base.getFullYear();
    const targetMonth = base.getMonth() + 1;
    const daysInTargetMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    next.setDate(1);
    next.setMonth(targetMonth);
    next.setDate(Math.min(originalDay, daysInTargetMonth));
  } else if (recurrence === 'yearly') {
    const originalDay = base.getDate();
    const originalMonth = base.getMonth();
    const targetYear = base.getFullYear() + 1;
    const daysInTargetMonth = new Date(targetYear, originalMonth + 1, 0).getDate();
    next.setDate(1);
    next.setFullYear(targetYear, originalMonth, Math.min(originalDay, daysInTargetMonth));
  }
  return next.toISOString();
}

export function sortTaskItems(items: TaskItem[], sortMode: SortMode): TaskItem[] {
  const copy = [...items];
  if (sortMode === 'title') {
    return copy.sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  }
  if (sortMode === 'starred') {
    return copy.sort((a, b) => (b.starred ? 1 : 0) - (a.starred ? 1 : 0));
  }
  if (sortMode === 'completedAt') {
    return copy.sort((a, b) => {
      const ca = a.completedAt ? new Date(a.completedAt).getTime() : 0;
      const cb = b.completedAt ? new Date(b.completedAt).getTime() : 0;
      return cb - ca;
    });
  }
  if (sortMode === 'date') {
    return copy.sort((a, b) => {
      const da = a.date ? new Date(a.date).getTime() : Number.MAX_SAFE_INTEGER;
      const db = b.date ? new Date(b.date).getTime() : Number.MAX_SAFE_INTEGER;
      return da - db;
    });
  }
  return copy;
}

export function indentTaskIntoPrevious(
  allTasks: TaskItem[],
  visiblePendingTasks: TaskItem[],
  taskId: string
): { updatedTasks: TaskItem[]; parentTask: TaskItem | null } {
  const currentVisibleIdx = visiblePendingTasks.findIndex((t) => t.id === taskId);
  if (currentVisibleIdx <= 0) {
    return { updatedTasks: allTasks, parentTask: null };
  }
  const parentCandidate = visiblePendingTasks[currentVisibleIdx - 1];
  const targetTask = allTasks.find((t) => t.id === taskId);
  if (!parentCandidate || !targetTask) {
    return { updatedTasks: allTasks, parentTask: null };
  }

  const { subtasks: _droppedSubtasks, ...restTarget } = targetTask;
  const asSubtask: TaskItem = {
    ...restTarget,
    parent: parentCandidate.id,
    listId: parentCandidate.listId || 'default',
  };

  const promotedExistingSubs = (targetTask.subtasks || []).map((s) => ({
    ...s,
    parent: parentCandidate.id,
  }));

  const updatedTasks = allTasks
    .filter((t) => t.id !== taskId)
    .map((t) =>
      t.id === parentCandidate.id
        ? {
            ...t,
            subtasks: [...(t.subtasks || []), asSubtask, ...promotedExistingSubs],
          }
        : t
    );

  const updatedParent = updatedTasks.find((t) => t.id === parentCandidate.id) || null;
  return { updatedTasks, parentTask: updatedParent };
}

export function promoteSubtaskToMain(
  allTasks: TaskItem[],
  parentTaskId: string,
  subtaskId: string,
  newId = `tk_prom_${Date.now()}`
): { updatedTasks: TaskItem[]; promotedTask: TaskItem | null } {
  const parentIdx = allTasks.findIndex((t) => t.id === parentTaskId);
  if (parentIdx === -1) return { updatedTasks: allTasks, promotedTask: null };
  const parentTask = allTasks[parentIdx];
  const sub = (parentTask.subtasks || []).find((s) => s.id === subtaskId);
  if (!sub) return { updatedTasks: allTasks, promotedTask: null };

  const promotedTask: TaskItem = {
    id: newId,
    title: sub.title,
    completed: sub.completed,
    completedAt: sub.completedAt,
    listId: parentTask.listId || 'default',
    recurrence: 'none',
    subtasks: [],
  };

  const updatedTasks = [...allTasks];
  updatedTasks[parentIdx] = {
    ...parentTask,
    subtasks: (parentTask.subtasks || []).filter((s) => s.id !== subtaskId),
  };
  updatedTasks.splice(parentIdx + 1, 0, promotedTask);
  return { updatedTasks, promotedTask };
}

export function reorderTaskListColumns(
  lists: TaskList[],
  listId: string,
  direction: 'first' | 'left' | 'right'
): TaskList[] {
  const idx = lists.findIndex((l) => l.id === listId);
  if (idx === -1) return lists;
  const next = [...lists];
  const [item] = next.splice(idx, 1);
  if (direction === 'first') {
    next.unshift(item);
  } else if (direction === 'left') {
    next.splice(Math.max(0, idx - 1), 0, item);
  } else {
    next.splice(Math.min(next.length, idx + 1), 0, item);
  }
  return next;
}

export type TaskDueFilter = 'all' | 'today' | 'overdue';

function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function isTaskDueToday(dateIso: string | undefined, now = new Date()): boolean {
  if (!dateIso) return false;
  const parsed = parseTaskDate(dateIso);
  if (Number.isNaN(parsed.getTime())) return false;
  return startOfLocalDay(parsed) === startOfLocalDay(now);
}

export function isTaskOverdue(
  dateIso: string | undefined,
  completed = false,
  now = new Date()
): boolean {
  if (!dateIso || completed) return false;
  const parsed = parseTaskDate(dateIso);
  if (Number.isNaN(parsed.getTime())) return false;
  return startOfLocalDay(parsed) < startOfLocalDay(now);
}

export function filterTasksByQuery(
  tasks: TaskItem[],
  query: string,
  dueFilter: TaskDueFilter = 'all',
  now = new Date()
): TaskItem[] {
  const q = query.trim().toLowerCase();
  const matchesDue = (t: TaskItem) =>
    dueFilter === 'today'
      ? isTaskDueToday(t.date, now)
      : dueFilter === 'overdue'
        ? isTaskOverdue(t.date, t.completed, now)
        : true;
  return tasks.filter((t) => {
    // A subtask only shows inside its parent, so its deadline brings the parent along.
    if (!matchesDue(t) && !(t.subtasks || []).some(matchesDue)) return false;
    if (!q) return true;
    const inTitle = t.title.toLowerCase().includes(q);
    const inDetails = (t.details || '').toLowerCase().includes(q);
    const inSubtasks = (t.subtasks || []).some((s) => s.title.toLowerCase().includes(q));
    return inTitle || inDetails || inSubtasks;
  });
}

export function deleteSubtaskFromTask(
  tasks: TaskItem[],
  parentTaskId: string,
  subtaskId: string
): TaskItem[] {
  return tasks.map((t) =>
    t.id === parentTaskId
      ? { ...t, subtasks: (t.subtasks || []).filter((s) => s.id !== subtaskId) }
      : t
  );
}

export function updateSubtaskTitle(
  tasks: TaskItem[],
  parentTaskId: string,
  subtaskId: string,
  newTitle: string
): TaskItem[] {
  const clean = newTitle.trim();
  if (!clean) return tasks;
  return tasks.map((t) =>
    t.id === parentTaskId
      ? {
          ...t,
          subtasks: (t.subtasks || []).map((s) =>
            s.id === subtaskId ? { ...s, title: clean } : s
          ),
        }
      : t
  );
}

export function moveTaskToTopOfList(tasks: TaskItem[], taskId: string): TaskItem[] {
  const idx = tasks.findIndex((t) => t.id === taskId);
  if (idx <= 0) return tasks;
  const next = [...tasks];
  const [target] = next.splice(idx, 1);
  next.unshift(target);
  return next;
}
