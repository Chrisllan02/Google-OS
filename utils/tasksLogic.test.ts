import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeNextRecurrenceDate,
  sortTaskItems,
  indentTaskIntoPrevious,
  promoteSubtaskToMain,
  reorderTaskListColumns,
  isTaskDueToday,
  isTaskOverdue,
  filterTasksByQuery,
  deleteSubtaskFromTask,
  updateSubtaskTitle,
  moveTaskToTopOfList,
  toTaskDay,
  toRemoteTaskPatch,
  patchTaskById,
  keepLocalTaskFields,
} from './tasksLogic';
import { TaskItem, TaskList } from './GASBridge';

test('computeNextRecurrenceDate advances daily, weekly, monthly, and yearly dates accurately', () => {
  const base = '2026-04-10T12:00:00.000Z';

  const daily = new Date(computeNextRecurrenceDate(base, 'daily'));
  assert.equal(daily.toISOString(), '2026-04-11T12:00:00.000Z');

  const weekly = new Date(computeNextRecurrenceDate(base, 'weekly'));
  assert.equal(weekly.toISOString(), '2026-04-17T12:00:00.000Z');

  const monthly = new Date(computeNextRecurrenceDate(base, 'monthly'));
  assert.equal(monthly.getUTCMonth(), 4); // May (0-indexed)

  const yearly = new Date(computeNextRecurrenceDate(base, 'yearly'));
  assert.equal(yearly.getUTCFullYear(), 2027);
});

test('sortTaskItems sorts by title, starred, date, and completedAt', () => {
  const sample: TaskItem[] = [
    {
      id: '1',
      title: 'Zeta Task',
      completed: true,
      completedAt: '2026-04-10T10:00:00.000Z',
      starred: false,
      date: '2026-04-15T10:00:00.000Z',
    },
    {
      id: '2',
      title: 'Alpha Task',
      completed: true,
      completedAt: '2026-04-10T15:00:00.000Z',
      starred: true,
      date: '2026-04-11T10:00:00.000Z',
    },
  ];

  const byTitle = sortTaskItems(sample, 'title');
  assert.equal(byTitle[0].id, '2');

  const byStarred = sortTaskItems(sample, 'starred');
  assert.equal(byStarred[0].id, '2');

  const byDate = sortTaskItems(sample, 'date');
  assert.equal(byDate[0].id, '2');

  const byCompletedAt = sortTaskItems(sample, 'completedAt');
  assert.equal(byCompletedAt[0].id, '2');
});

test('indentTaskIntoPrevious converts a task into a subtask of the previous visible task and promoteSubtaskToMain restores it', () => {
  const initial: TaskItem[] = [
    { id: 't1', title: 'Tarefa Principal 1', completed: false, listId: 'default', subtasks: [] },
    { id: 't2', title: 'Tarefa Principal 2', completed: false, listId: 'default', subtasks: [] },
  ];

  const { updatedTasks, parentTask } = indentTaskIntoPrevious(initial, initial, 't2');
  assert.equal(updatedTasks.length, 1);
  assert.ok(parentTask);
  assert.equal(parentTask.subtasks?.length, 1);
  assert.equal(parentTask.subtasks?.[0].title, 'Tarefa Principal 2');

  const { updatedTasks: afterPromote, promotedTask } = promoteSubtaskToMain(
    updatedTasks,
    't1',
    't2',
    't2_promoted'
  );
  assert.equal(afterPromote.length, 2);
  assert.equal(afterPromote[0].subtasks?.length, 0);
  assert.equal(promotedTask?.title, 'Tarefa Principal 2');
});

test('reorderTaskListColumns moves columns left, right, and to the first position', () => {
  const lists: TaskList[] = [
    { id: 'default', title: 'Minhas Tarefas' },
    { id: 'work', title: 'Sprint & Produto' },
    { id: 'personal', title: 'Pessoal & Rotina' },
  ];

  const movedFirst = reorderTaskListColumns(lists, 'personal', 'first');
  assert.deepEqual(
    movedFirst.map((l) => l.id),
    ['personal', 'default', 'work']
  );

  const movedRight = reorderTaskListColumns(lists, 'default', 'right');
  assert.deepEqual(
    movedRight.map((l) => l.id),
    ['work', 'default', 'personal']
  );
});

test('isTaskDueToday, isTaskOverdue, and filterTasksByQuery classify and filter tasks accurately', () => {
  const now = new Date(2026, 10, 21, 14, 0, 0); // Nov 21, 2026 local
  const todayIso = new Date(2026, 10, 21, 18, 0, 0).toISOString();
  const yesterdayIso = new Date(2026, 10, 20, 10, 0, 0).toISOString();
  const tomorrowIso = new Date(2026, 10, 22, 10, 0, 0).toISOString();

  assert.equal(isTaskDueToday(todayIso, now), true);
  assert.equal(isTaskDueToday(yesterdayIso, now), false);
  assert.equal(isTaskOverdue(yesterdayIso, false, now), true);
  assert.equal(isTaskOverdue(yesterdayIso, true, now), false);
  assert.equal(isTaskOverdue(todayIso, false, now), false);

  const list: TaskItem[] = [
    { id: 'a', title: 'Relatório fiscal', completed: false, date: yesterdayIso, subtasks: [] },
    { id: 'b', title: 'Reunião Q4', completed: false, date: todayIso, details: 'KPIs', subtasks: [{ id: 's1', title: 'Exportar slides', completed: false }] },
    { id: 'c', title: 'Comprar café', completed: false, date: tomorrowIso, subtasks: [] },
  ];

  assert.deepEqual(filterTasksByQuery(list, '', 'overdue', now).map((t) => t.id), ['a']);
  assert.deepEqual(filterTasksByQuery(list, '', 'today', now).map((t) => t.id), ['b']);
  assert.deepEqual(filterTasksByQuery(list, 'slides', 'all', now).map((t) => t.id), ['b']);

  const nested = [{ ...list[0], id: 'parent', date: undefined, subtasks: [{ ...list[0], id: 'child' }] }];
  assert.deepEqual(filterTasksByQuery(nested, '', 'overdue', now).map((t) => t.id), ['parent']);
  assert.deepEqual(filterTasksByQuery(nested, '', 'today', now), []);
});

test('deleteSubtaskFromTask, updateSubtaskTitle, and moveTaskToTopOfList mutate cleanly without side effects', () => {
  const tasks: TaskItem[] = [
    { id: 't1', title: 'Primeira', completed: false, subtasks: [] },
    {
      id: 't2',
      title: 'Segunda',
      completed: false,
      subtasks: [
        { id: 's1', title: 'Sub antiga', completed: false },
        { id: 's2', title: 'Sub remover', completed: true },
      ],
    },
  ];

  const renamed = updateSubtaskTitle(tasks, 't2', 's1', 'Sub atualizada');
  assert.equal(renamed[1].subtasks?.[0].title, 'Sub atualizada');

  const deleted = deleteSubtaskFromTask(renamed, 't2', 's2');
  assert.equal(deleted[1].subtasks?.length, 1);

  const moved = moveTaskToTopOfList(deleted, 't2');
  assert.deepEqual(moved.map((t) => t.id), ['t2', 't1']);
});

test('computeNextRecurrenceDate clamps month-end dates and indentTaskIntoPrevious preserves rich metadata', () => {
  const jan31 = '2026-01-31T12:00:00.000Z';
  const febNext = new Date(computeNextRecurrenceDate(jan31, 'monthly'));
  assert.equal(febNext.getFullYear(), 2026);
  assert.equal(febNext.getMonth(), 1); // February
  assert.equal(febNext.getDate(), 28);

  const mar31 = '2026-03-31T12:00:00.000Z';
  const aprNext = new Date(computeNextRecurrenceDate(mar31, 'monthly'));
  assert.equal(aprNext.getMonth(), 3); // April
  assert.equal(aprNext.getDate(), 30);

  const leapFeb29 = '2024-02-29T12:00:00.000Z';
  const nextYear = new Date(computeNextRecurrenceDate(leapFeb29, 'yearly'));
  assert.equal(nextYear.getFullYear(), 2025);
  assert.equal(nextYear.getMonth(), 1);
  assert.equal(nextYear.getDate(), 28);

  const richTasks: TaskItem[] = [
    { id: 'p1', title: 'Pai', completed: false, listId: 'default', subtasks: [] },
    {
      id: 'c1',
      title: 'Filha com metadados',
      completed: false,
      listId: 'default',
      details: 'Revisar cláusula 4',
      date: '2026-12-15T12:00:00.000Z',
      time: '14:30',
      starred: true,
      recurrence: 'weekly',
      linkedSource: { type: 'doc', id: 'doc_1', label: 'Contrato.gdoc' },
      subtasks: [],
    },
  ];
  const { parentTask } = indentTaskIntoPrevious(richTasks, richTasks, 'c1');
  const sub = parentTask?.subtasks?.[0];
  assert.ok(sub);
  assert.equal(sub.details, 'Revisar cláusula 4');
  assert.equal(sub.date, '2026-12-15T12:00:00.000Z');
  assert.equal(sub.time, '14:30');
  assert.equal(sub.starred, true);
  assert.equal(sub.recurrence, 'weekly');
  assert.deepEqual(sub.linkedSource, { type: 'doc', id: 'doc_1', label: 'Contrato.gdoc' });
});

test('Google task patches send local days and reach nested subtasks', () => {
  assert.equal(toTaskDay('2026-04-10'), '2026-04-10');
  assert.equal(toTaskDay(new Date(2026, 3, 10, 12).toISOString()), '2026-04-10');
  assert.equal(isTaskDueToday('2026-04-10', new Date(2026, 3, 10, 9)), true);
  assert.deepEqual(toRemoteTaskPatch({ date: undefined, time: undefined }), { date: '' });
  assert.deepEqual(toRemoteTaskPatch({ starred: true }), {});
  const patched = patchTaskById(
    [{ id: 'p', title: 'P', completed: false, subtasks: [{ id: 's', title: 'S', completed: false }] }],
    's',
    { completed: true },
  );
  assert.equal(patched[0].subtasks?.[0].completed, true);
  assert.equal(patched[0].completed, false);
});

test('keepLocalTaskFields mantém estrela, hora e repetição da tarefa que virou subtarefa', () => {
  const task = (id: string, extra: Partial<TaskItem> = {}) =>
    ({ id, listId: 'l1', title: id, completed: false, accountId: 'a@x.com', ...extra }) as TaskItem;
  const cached = [
    task('mae', { starred: true, subtasks: [task('tk_local')] }),
    task('filha', { starred: true, time: '09:00', recurrence: 'daily' }),
  ];
  const remote = [task('mae', { title: 'Mãe nova', subtasks: [task('filha', { title: 'Filha nova' })] }), task('nova')];
  const [mae, nova] = keepLocalTaskFields(remote, cached, (t) => `${t.accountId}:${t.id}`);
  assert.equal(mae.title, 'Mãe nova');
  assert.equal(mae.starred, true);
  assert.deepEqual((mae.subtasks || []).map((s) => s.id), ['filha', 'tk_local']);
  const filha = (mae.subtasks || [])[0];
  assert.deepEqual([filha.title, filha.starred, filha.time, filha.recurrence], ['Filha nova', true, '09:00', 'daily']);
  assert.equal(nova.starred, undefined);
});
