import { useEffect, useRef, useState } from 'react';
import { bridge, type CalendarListEntry, type TaskItem } from '../../utils/GASBridge';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import { EnrichedCalendarEvent, getBaseCalendarEventId, isLocalCalendarId } from '../../utils/calendarLogic';
import {
  accountIdOf,
  calendarOf,
  errorText,
  findSource,
  inputDate,
  isEventWritable,
  isRecurringEvent,
  isSeriesMaster,
  sameEventKey,
} from './calendarUi';
import type { EventScope } from './ScopeDialog';
import type { RsvpStatus } from './InvitesDialog';

interface Options {
  events: EnrichedCalendarEvent[];
  setEvents: React.Dispatch<React.SetStateAction<EnrichedCalendarEvent[]>>;
  calendars: CalendarListEntry[];
  accounts: ConnectedAccountRecord[];
  tasks: TaskItem[];
  setTasks: (tasks: TaskItem[]) => void;
  onUpdateEvents?: (events: EnrichedCalendarEvent[]) => void;
  onUpdateTasks?: (tasks: TaskItem[]) => void;
  showToast?: (msg: string) => void;
  askScope: (action: string) => Promise<EventScope | null>;
  refreshRange: () => void;
}

export interface Snack {
  message: string;
  undo?: () => Promise<void>;
}

const isLocalEvent = (ev: EnrichedCalendarEvent) => isLocalCalendarId(ev.calendarId) || ev.id.startsWith('ev_');

export function useEventActions(options: Options) {
  const ref = useRef(options);
  ref.current = options;
  const [snack, setSnack] = useState<Snack | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  const toast = (msg: string) => ref.current.showToast?.(msg);
  const fail = (err: unknown, fallback: string) => toast(errorText(err, fallback));

  const notify = (message: string, undo?: () => Promise<void>) => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setSnack({ message, undo });
    timerRef.current = window.setTimeout(() => setSnack(null), 8000);
  };

  const reload = async () => {
    const all = await bridge.getAllEvents();
    ref.current.setEvents(all);
    ref.current.onUpdateEvents?.(all);
  };

  const commitLocal = async (change: (all: EnrichedCalendarEvent[]) => EnrichedCalendarEvent[]) => {
    await bridge.saveAllEvents(change(await bridge.getAllEvents()));
    await reload();
  };

  const without = (ev: EnrichedCalendarEvent) => (all: EnrichedCalendarEvent[]) =>
    all.filter((item) => sameEventKey(item) !== sameEventKey(ev));

  const occurrenceOf = async (master: EnrichedCalendarEvent) => {
    const find = (all: EnrichedCalendarEvent[]) =>
      all.find(
        (e) =>
          e.recurringEventId === master.id &&
          accountIdOf(e) === accountIdOf(master) &&
          Date.parse(e.start) === Date.parse(master.start),
      );
    const known = find(ref.current.events);
    if (known) return known;
    await bridge.ensureCalendarRange(master.start, master.end, accountIdOf(master));
    return find(await bridge.getAllEvents());
  };

  /** Asks "this or all" and says which event to act on. Null means stop. */
  const scopeFor = async (
    ev: EnrichedCalendarEvent,
    action: string,
    preset?: EventScope,
  ): Promise<{ scope?: EventScope; source: EnrichedCalendarEvent } | null> => {
    if (!isRecurringEvent(ev) || isLocalEvent(ev)) return { source: ev };
    const scope = preset || (await ref.current.askScope(action));
    if (!scope) return null;
    if (scope === 'all' || !isSeriesMaster(ev)) return { scope, source: ev };
    // On the series itself "only this" means the occurrence shown; the bridge finds it when it is not loaded.
    return { scope, source: (await occurrenceOf(ev)) || ev };
  };

  const mirrorInto = async (ev: EnrichedCalendarEvent) => {
    const res = await bridge.mirrorBusyHoldAcrossAccounts(ev, ref.current.accounts);
    await reload();
    return res.created.length;
  };

  const create = async (payload: EnrichedCalendarEvent, mirror = false): Promise<boolean> => {
    try {
      let persisted = payload;
      if (isLocalCalendarId(payload.calendarId)) {
        await commitLocal((all) => [payload, ...all]);
      } else {
        const res = await bridge.createCalendarEvent({ ...payload, id: undefined });
        if (!res.success) return false;
        persisted = { ...payload, ...(res.event || {}) };
        await reload();
        if (persisted.recurrence?.length) ref.current.refreshRange();
      }
      let message = isLocalCalendarId(payload.calendarId) ? 'Evento salvo somente neste dispositivo.' : 'Evento criado.';
      if (mirror) {
        try {
          const count = await mirrorInto(persisted);
          if (count > 0) message = `Evento criado e horário bloqueado em mais ${count} conta(s).`;
        } catch (err) {
          message = `Evento criado, mas o bloqueio falhou: ${errorText(err, 'erro desconhecido')}`;
        }
      }
      toast(message);
      return true;
    } catch (err) {
      fail(err, 'Não foi possível criar o evento.');
      return false;
    }
  };

  const saveEdit = async (
    original: EnrichedCalendarEvent,
    payload: EnrichedCalendarEvent,
    mirror = false,
  ): Promise<boolean> => {
    try {
      const toLocal = isLocalCalendarId(payload.calendarId);
      const fromLocal = isLocalEvent(original);
      if (toLocal && !fromLocal) {
        toast('Um evento do Google não pode ir para uma agenda só deste dispositivo.');
        return false;
      }
      if (toLocal) {
        await commitLocal((all) => [{ ...payload, id: original.id }, ...without(original)(all)]);
        toast('Evento salvo somente neste dispositivo.');
        return true;
      }
      if (fromLocal) {
        const res = await bridge.createCalendarEvent({ ...payload, id: undefined });
        if (!res.success) return false;
        await commitLocal(without(original));
        toast('Evento enviado para o Google Agenda.');
        return true;
      }

      const chosen = await scopeFor(original, 'Editar');
      if (!chosen) return false;
      const wasMaster = isSeriesMaster(original);
      original = chosen.source;
      const data: Partial<EnrichedCalendarEvent> = {
        ...payload,
        id: original.id,
        calendarId: original.calendarId,
        rawCalendarId: original.rawCalendarId,
        accountId: original.accountId,
        accountEmail: original.accountEmail,
        accountColor: original.accountColor,
        recurringEventId: original.recurringEventId,
      };
      const sameRule =
        (payload.recurrenceRule || 'none') === (original.recurrenceRule || 'none') &&
        (payload.recurrenceUntil || '') === (original.recurrenceUntil || '');
      if (sameRule || chosen.scope === 'this') {
        delete data.recurrence;
        delete data.recurrenceRule;
        delete data.recurrenceUntil;
      }
      const sameTime =
        new Date(payload.start).getTime() === new Date(original.start).getTime() &&
        new Date(payload.end).getTime() === new Date(original.end).getTime();
      if (chosen.scope === 'all' && sameTime) {
        delete data.start;
        delete data.end;
      }
      const res = await bridge.updateCalendarEvent(data as EnrichedCalendarEvent, { scope: chosen.scope });
      if (!res.success) return false;
      const updated = { ...original, ...data, ...(res.event || {}) } as EnrichedCalendarEvent;
      let message = 'Evento atualizado.';
      const target = calendarOf(ref.current.calendars, payload.calendarId);
      const seriesLeaving =
        wasMaster && chosen.scope === 'all' && accountIdOf(target || payload) !== accountIdOf(original);
      if (payload.calendarId !== original.calendarId && seriesLeaving) {
        message = 'Alterações salvas. A série inteira não pode ir para outra conta.';
      } else if (payload.calendarId !== original.calendarId) {
        try {
          const moved = await bridge.moveEvent(updated, {
            accountId: accountIdOf(target || payload),
            calendarId: payload.calendarId,
          });
          message = moved.success ? 'Evento atualizado e movido.' : 'Alterações salvas. O evento não foi movido.';
        } catch (err) {
          message = `Alterações salvas, mas não foi possível mover: ${errorText(err, 'erro desconhecido')}`;
        }
      }
      await reload();
      if (chosen.scope === 'all' || !sameRule) ref.current.refreshRange();
      if (mirror) {
        try {
          await mirrorInto(updated);
        } catch (err) {
          message = `${message} O bloqueio nas outras contas falhou.`;
        }
      }
      toast(message);
      return true;
    } catch (err) {
      fail(err, 'Não foi possível salvar o evento.');
      await reload();
      return false;
    }
  };

  const applyTimes = async (
    source: EnrichedCalendarEvent,
    times: { start: string; end: string },
    scope?: EventScope,
  ): Promise<boolean> => {
    const key = sameEventKey(source);
    const paint = (next: { start: string; end: string }) =>
      ref.current.setEvents((prev) => prev.map((e) => (sameEventKey(e) === key ? { ...e, ...next } : e)));
    paint(times);
    try {
      if (isLocalCalendarId(source.calendarId)) {
        await commitLocal((all) => all.map((e) => (sameEventKey(e) === key ? { ...e, ...times } : e)));
        return true;
      }
      const res = await bridge.updateCalendarEvent(
        {
          id: source.id,
          calendarId: source.calendarId,
          accountId: source.accountId,
          recurringEventId: source.recurringEventId,
          ...times,
        },
        { scope },
      );
      if (!res.success) {
        paint({ start: source.start, end: source.end });
        return false;
      }
      await reload();
      if (scope === 'all') ref.current.refreshRange();
      return true;
    } catch (err) {
      paint({ start: source.start, end: source.end });
      fail(err, 'Não foi possível alterar o horário.');
      return false;
    }
  };

  const reschedule = async (
    ev: EnrichedCalendarEvent,
    compute: (source: EnrichedCalendarEvent) => { start: string; end: string },
    action = 'Mover',
  ) => {
    const source = findSource(ref.current.events, ev);
    if (!isEventWritable(source, ref.current.calendars)) {
      toast('Agenda somente leitura.');
      return;
    }
    const before = { start: source.start, end: source.end };
    const times = compute(source);
    if (Date.parse(times.start) === Date.parse(before.start) && Date.parse(times.end) === Date.parse(before.end)) return;
    let chosen: Awaited<ReturnType<typeof scopeFor>>;
    try {
      chosen = await scopeFor(source, action);
    } catch (err) {
      fail(err, 'Não foi possível alterar o horário.');
      return;
    }
    if (!chosen) return;
    const picked = chosen.source;
    const { scope } = chosen;
    if (!(await applyTimes(picked, times, scope))) return;
    const when = new Date(times.start);
    notify(
      `"${picked.title}" agora em ${inputDate(when).split('-').reverse().join('/')} às ${when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`,
      async () => {
        const current = { ...picked, ...times };
        if (await applyTimes(current, before, scope)) notify('Alteração desfeita.');
      },
    );
  };

  const shift = (ev: EnrichedCalendarEvent, deltaMs: number) =>
    reschedule(ev, (s) => ({
      start: new Date(new Date(s.start).getTime() + deltaMs).toISOString(),
      end: new Date(new Date(s.end).getTime() + deltaMs).toISOString(),
    }));

  const resize = (ev: EnrichedCalendarEvent, deltaMs: number) =>
    reschedule(
      ev,
      (s) => ({ start: s.start, end: new Date(new Date(s.end).getTime() + deltaMs).toISOString() }),
      'Ajustar',
    );

  const drop = (ev: EnrichedCalendarEvent, day: Date, hour?: number, minutes = 0) =>
    reschedule(ev, (s) => {
      const oldStart = new Date(s.start);
      const duration = new Date(s.end).getTime() - oldStart.getTime();
      const start = new Date(day);
      if (hour === undefined || s.isAllDay) start.setHours(oldStart.getHours(), oldStart.getMinutes(), 0, 0);
      else start.setHours(hour, minutes, 0, 0);
      return { start: start.toISOString(), end: new Date(start.getTime() + duration).toISOString() };
    });

  const remove = async (ev: EnrichedCalendarEvent): Promise<boolean> => {
    try {
      if (ev.entryType === 'task' && ev.linkedTaskId) {
        if (!(await bridge.deleteTask(ev.linkedTaskId))) return false;
        const next = ref.current.tasks.filter((t) => t.id !== ev.linkedTaskId);
        ref.current.setTasks(next);
        ref.current.onUpdateTasks?.(next);
        toast('Tarefa removida.');
        return true;
      }
      const chosen = await scopeFor(findSource(ref.current.events, ev), 'Excluir');
      if (!chosen) return false;
      const { source } = chosen;
      if (isLocalCalendarId(source.calendarId)) {
        await commitLocal(without(source));
      } else {
        const ok = await bridge.deleteCalendarEvent(getBaseCalendarEventId(source.id), source.calendarId, {
          accountId: source.accountId,
          scope: chosen.scope,
        });
        if (!ok) return false;
        await reload();
        if (chosen.scope === 'all') ref.current.refreshRange();
      }
      const recurring = isRecurringEvent(source);
      notify(
        `Evento "${source.title}" excluído.`,
        recurring
          ? undefined
          : async () => {
              if (await create({ ...source, sendUpdates: 'none' })) setSnack(null);
            },
      );
      return true;
    } catch (err) {
      fail(err, 'Não foi possível excluir o evento.');
      return false;
    }
  };

  const duplicate = async (ev: EnrichedCalendarEvent) => {
    const source = findSource(ref.current.events, ev);
    await create({
      ...source,
      id: `ev_${Date.now()}`,
      title: `${source.title} (Cópia)`,
      recurringEventId: undefined,
      iCalUID: undefined,
      sendUpdates: 'none',
    });
  };

  const rsvp = async (ev: EnrichedCalendarEvent, status: RsvpStatus, allAccounts = false, preset?: EventScope) => {
    try {
      const chosen = await scopeFor(findSource(ref.current.events, ev), 'Responder', preset);
      if (!chosen) return;
      const { source, scope } = chosen;
      const opts = { accountId: source.accountId, allAccounts, scope };
      const ok = await bridge.rsvpEvent(getBaseCalendarEventId(source.id), status, opts);
      if (!ok) return;
      await reload();
      if (scope === 'all') ref.current.refreshRange();
      const label = status === 'accepted' ? 'Sim' : status === 'declined' ? 'Não' : 'Talvez';
      const where = `${scope === 'all' ? ' para a série inteira' : ''}${allAccounts ? ' em todas as contas' : ''}`;
      toast(`Resposta enviada: ${label}${where}.`);
    } catch (err) {
      fail(err, 'Não foi possível responder ao convite.');
      await reload();
    }
  };

  const move = async (ev: EnrichedCalendarEvent, calendarId: string) => {
    try {
      let source = findSource(ref.current.events, ev);
      const target = calendarOf(ref.current.calendars, calendarId);
      if (!target || calendarId === source.calendarId) return;
      if (isSeriesMaster(source) && !isLocalEvent(source)) {
        const chosen = await scopeFor(source, 'Mover');
        if (!chosen) return;
        const leaving = accountIdOf(target) !== accountIdOf(source);
        if (chosen.scope === 'all' && leaving) {
          toast('A série inteira não pode ir para outra conta. Escolha "Só este".');
          return;
        }
        if (chosen.scope === 'this' && !leaving) {
          toast('Na mesma conta só a série inteira muda de agenda. Escolha "Todos".');
          return;
        }
        if (chosen.scope === 'this' && isSeriesMaster(chosen.source)) {
          toast('Este dia ainda não carregou separado da série. Atualize a agenda e tente de novo.');
          return;
        }
        source = chosen.source;
      }
      if (isLocalEvent(source)) {
        const res = await bridge.copyEventToAccount(source, accountIdOf(target), calendarId);
        if (!res.success) return;
        await commitLocal(without(source));
        toast(`Evento movido para ${target.name}.`);
        return;
      }
      const res = await bridge.moveEvent(source, { accountId: accountIdOf(target), calendarId });
      if (!res.success) return;
      await reload();
      const moved = res.event;
      notify(
        `Evento movido para ${target.name}.`,
        moved
          ? async () => {
              try {
                const back = await bridge.moveEvent(moved, {
                  accountId: accountIdOf(source),
                  calendarId: source.calendarId,
                });
                if (!back.success) return;
                await reload();
                notify('Evento devolvido à agenda original.');
              } catch (err) {
                fail(err, 'Não foi possível desfazer.');
              }
            }
          : undefined,
      );
    } catch (err) {
      fail(err, 'Não foi possível mover o evento.');
      await reload();
    }
  };

  const copy = async (ev: EnrichedCalendarEvent, calendarId: string) => {
    try {
      const source = findSource(ref.current.events, ev);
      const target = calendarOf(ref.current.calendars, calendarId);
      if (!target) return;
      const res = await bridge.copyEventToAccount(source, accountIdOf(target), calendarId);
      if (!res.success) return;
      await reload();
      toast(`Evento copiado para ${target.name}${target.accountEmail ? ` (${target.accountEmail})` : ''}.`);
    } catch (err) {
      fail(err, 'Não foi possível copiar o evento.');
    }
  };

  const mirror = async (ev: EnrichedCalendarEvent) => {
    try {
      const count = await mirrorInto(ev);
      toast(count > 0 ? `Horário bloqueado em ${count} outra(s) conta(s).` : 'Nenhum bloqueio novo foi criado.');
    } catch (err) {
      fail(err, 'Não foi possível bloquear o horário.');
    }
  };

  const toggleTask = async (ev: EnrichedCalendarEvent) => {
    if (!ev.linkedTaskId) return;
    try {
      if (!(await bridge.toggleTask(ev.linkedTaskId))) return;
      const next = ref.current.tasks.map((t) => (t.id === ev.linkedTaskId ? { ...t, completed: !t.completed } : t));
      ref.current.setTasks(next);
      ref.current.onUpdateTasks?.(next);
      toast('Status da tarefa atualizado.');
    } catch (err) {
      fail(err, 'Não foi possível atualizar a tarefa.');
    }
  };

  return {
    snack,
    dismissSnack: () => setSnack(null),
    reload,
    create,
    saveEdit,
    shift,
    resize,
    drop,
    remove,
    duplicate,
    rsvp,
    move,
    copy,
    mirror,
    toggleTask,
  };
}

export type EventActions = ReturnType<typeof useEventActions>;
