import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';
import {
  bridge,
  type CalendarEvent,
  type ContactItem,
  type DashboardData,
  type DriveItem,
  type EmailItem,
} from '../../utils/GASBridge';
import { normalizeAccountId, type ConnectedAccountRecord } from '../../utils/accountsStore';
import { createLatestGuard, rankEntries, type PaletteEntry } from '../../utils/commandPalette';
import { deduplicateUnifiedCalendarEvents, getBaseCalendarEventId } from '../../utils/calendarLogic';
import { eventAccountId, flattenTasks } from '../../utils/activityFeed';
import { openFile, openTarget, type OpenApp } from './openTarget';
import type { QuickCreateMode } from './QuickCreate';
import { setHubFilter } from './hubStore';

interface Props {
  data: DashboardData;
  accounts: ConnectedAccountRecord[];
  apps: Array<{ id: string; label: string }>;
  scope: ReadonlySet<string> | null;
  openApp: OpenApp;
  onClose: () => void;
  onCreate: (mode: QuickCreateMode, accountId?: string, email?: string) => void;
  onAddAccount: () => void;
  onToggleTheme: () => void;
}

interface Remote {
  emails: EmailItem[];
  files: DriveItem[];
  events: CalendarEvent[];
  chats: Array<{ spaceId: string; name: string; text: string; accountId: string; timeMs: number; messageId: string }>;
  people: ContactItem[];
}

const EMPTY_REMOTE: Remote = { emails: [], files: [], events: [], chats: [], people: [] };

export default function CommandPalette({
  data,
  accounts,
  apps,
  scope,
  openApp,
  onClose,
  onCreate,
  onAddAccount,
  onToggleTheme,
}: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Remote>(EMPTY_REMOTE);
  const [searching, setSearching] = useState(false);
  const [remoteFailed, setRemoteFailed] = useState(false);
  const guardRef = useRef(createLatestGuard());
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => previous?.focus?.();
  }, []);

  useEffect(() => {
    const isCurrent = guardRef.current();
    const q = query.trim();
    setRemote(EMPTY_REMOTE);
    setRemoteFailed(false);
    setActive(0);
    if (q.length < 2 || !navigator.onLine) {
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = window.setTimeout(() => {
      let pending = 4;
      const run = <T,>(job: () => Promise<T>, apply: (value: T) => Partial<Remote>) => {
        job()
          .then((value) => {
            if (isCurrent()) setRemote((prev) => ({ ...prev, ...apply(value) }));
          })
          .catch(() => {
            if (isCurrent()) setRemoteFailed(true);
          })
          .finally(() => {
            pending -= 1;
            if (pending === 0 && isCurrent()) setSearching(false);
          });
      };
      run(() => bridge.searchGmailRemote(q), (emails) => ({ emails }));
      run(() => bridge.searchAll(q), (res) => ({ files: res.files, events: res.events }));
      run(
        () => bridge.searchChat(q),
        (hits) => ({
          chats: hits.map(({ message, space }) => ({
            spaceId: space.id,
            name: space.displayName,
            text: message.text,
            accountId: normalizeAccountId(space.accountId),
            timeMs: space.lastMessageTimeMs,
            messageId: message.id,
          })),
        }),
      );
      run(() => bridge.searchContacts(q), (people) => ({ people }));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const list: PaletteEntry[] = [];
    const add = (entry: PaletteEntry) => list.push(entry);
    // The filtered account comes first.
    const inScope = (a: ConnectedAccountRecord) => Number(!scope || scope.has(normalizeAccountId(a.id || a.email)));
    const google = accounts.filter((a) => a.provider === 'google').sort((a, b) => inScope(b) - inScope(a));

    for (const a of google) {
      const id = normalizeAccountId(a.id || a.email);
      add({ id: `act:mail:${id}`, group: 'Ações', title: `Escrever e-mail como ${a.email}`, keywords: 'novo compor', run: () => onCreate('mail', a.id) });
      add({ id: `act:event:${id}`, group: 'Ações', title: `Novo evento em ${a.email}`, keywords: 'agenda reunião', run: () => onCreate('event', a.id) });
      add({ id: `acc:${id}`, group: 'Contas', title: `Mostrar só ${a.email}`, subtitle: a.name, keywords: 'filtro trocar conta', run: () => setHubFilter({ orgId: 'all', accountId: id }) });
    }
    if (google.length > 0) {
      add({ id: 'act:chat', group: 'Ações', title: 'Nova conversa', keywords: 'chat mensagem', run: () => onCreate('chat') });
      add({ id: 'acc:all', group: 'Contas', title: 'Mostrar todas as contas', keywords: 'filtro trocar conta', run: () => setHubFilter({ orgId: 'all', accountId: 'all' }) });
    }
    add({ id: 'act:task', group: 'Ações', title: 'Nova tarefa', run: () => onCreate('task') });
    add({ id: 'act:account', group: 'Ações', title: 'Adicionar conta', keywords: 'google conectar', run: onAddAccount });
    add({ id: 'act:theme', group: 'Ações', title: 'Alternar tema', keywords: 'escuro claro dark', run: onToggleTheme });
    for (const app of apps) add({ id: `app:${app.id}`, group: 'Apps', title: app.label, run: () => openApp(app.id) });

    const person = (email: string, name: string, remoteHit = false) => {
      if (!email.includes('@')) return;
      add({
        id: `person:${email.toLowerCase()}`,
        group: 'Pessoas',
        title: name || email,
        subtitle: email,
        remote: remoteHit,
        run: () => onCreate('mail', undefined, email),
      });
    };

    const mail = (e: EmailItem, remoteHit: boolean) => {
      const acc = normalizeAccountId(e.accountId || e.accountEmail);
      add({
        id: `mail:${acc}:${e.id}`,
        group: 'E-mails',
        title: e.subject || '(Sem assunto)',
        subtitle: `${e.sender} · ${e.accountEmail || acc}`,
        keywords: e.preview,
        accountIds: acc ? [acc] : [],
        timeMs: e.timestampMs,
        remote: remoteHit,
        run: () => void openTarget({ kind: 'mail', id: String(e.id), accountId: acc }, openApp),
      });
    };
    (data.emails || []).forEach((e) => {
      mail(e, false);
      person(e.senderEmail || '', e.sender);
    });
    remote.emails.forEach((e) => mail(e, true));

    for (const sp of data.chatSpaces || []) {
      const acc = normalizeAccountId(sp.accountId || sp.accountEmail);
      add({
        id: `chat:${sp.id}`,
        group: 'Conversas',
        title: sp.displayName,
        subtitle: sp.accountEmail,
        keywords: sp.lastMessageText,
        accountIds: [acc],
        timeMs: sp.lastMessageTimeMs,
        run: () => void openTarget({ kind: 'chat', id: sp.id, accountId: acc }, openApp),
      });
    }
    for (const hit of remote.chats) {
      add({
        id: `chatmsg:${hit.messageId}`,
        group: 'Conversas',
        title: hit.text || hit.name,
        subtitle: `${hit.name} · ${hit.accountId}`,
        accountIds: [hit.accountId],
        timeMs: hit.timeMs,
        remote: true,
        run: () => void openTarget({ kind: 'chat', id: hit.spaceId, accountId: hit.accountId }, openApp),
      });
    }

    const event = (ev: CalendarEvent, remoteHit: boolean) => {
      const acc = eventAccountId(ev);
      add({
        id: `event:${acc}:${getBaseCalendarEventId(ev.id)}`,
        group: 'Eventos',
        title: ev.title,
        subtitle: `${new Date(ev.start).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${ev.accountEmail || acc}`,
        keywords: ev.location,
        accountIds: acc ? [acc] : [],
        // Upcoming events come before past ones.
        timeMs: -Math.abs(new Date(ev.start).getTime() - Date.now()),
        remote: remoteHit,
        run: () => openApp('calendar', { event: ev }, { kind: 'event', id: getBaseCalendarEventId(ev.id), accountId: acc }),
      });
    };
    deduplicateUnifiedCalendarEvents(data.events || []).forEach((ev) => {
      event(ev, false);
      (ev.guests || []).forEach((g) => person(g.email, g.name || ''));
    });
    remote.events.forEach((ev) => event(ev, true));
    remote.people.forEach((p) => person(p.email, p.name, true));

    const file = (f: DriveItem, remoteHit: boolean) => {
      const acc = normalizeAccountId(f.accountId || f.accountEmail);
      add({
        id: `file:${f.id}`,
        group: 'Arquivos',
        title: f.name,
        subtitle: f.accountEmail || acc || 'Neste dispositivo',
        accountIds: acc ? [acc] : [],
        remote: remoteHit,
        run: () => openFile(f, openApp),
      });
    };
    (data.files || []).filter((f) => !f.trashed).forEach((f) => file(f, false));
    remote.files.forEach((f) => file(f, true));

    for (const t of flattenTasks(data.tasks || [])) {
      const acc = normalizeAccountId(t.accountId || t.accountEmail);
      add({
        id: `task:${t.id}`,
        group: 'Tarefas',
        title: t.title,
        subtitle: `${t.completed ? 'Concluída · ' : ''}${t.accountEmail || 'Neste dispositivo'}`,
        keywords: t.details,
        accountIds: acc ? [acc] : [],
        run: () => void openTarget({ kind: 'task', id: String(t.id), accountId: acc }, openApp),
      });
    }
    return list;
  }, [data, accounts, apps, scope, remote, openApp, onCreate, onAddAccount, onToggleTheme]);

  const results = useMemo(() => rankEntries(entries, query, { scope }), [entries, query, scope]);
  const activeIndex = Math.min(active, Math.max(0, results.length - 1));

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  const choose = (entry: PaletteEntry | undefined) => {
    if (!entry) return;
    onClose();
    entry.run();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((activeIndex + step + results.length) % Math.max(1, results.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(results[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-start justify-center p-2 sm:pt-[10vh] bg-black/45" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buscar e executar comandos"
        onMouseDown={(e) => e.stopPropagation()}
        className="w-full max-w-xl flex flex-col max-h-[80vh] rounded-2xl overflow-hidden shadow-2xl bg-white text-[#1f1f1f] dark:bg-[#1b1f27] dark:text-white"
      >
        <div className="flex items-center gap-2 px-3 border-b border-black/10 dark:border-white/10">
          <Search className="w-4 h-4 shrink-0 opacity-60" aria-hidden="true" />
          <input
            ref={inputRef}
            role="combobox"
            aria-expanded="true"
            aria-controls="hub-palette-list"
            aria-activedescendant={results[activeIndex] ? `hub-palette-${activeIndex}` : undefined}
            aria-autocomplete="list"
            aria-label="Buscar em todas as contas"
            data-testid="command-palette-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Buscar em todas as contas..."
            className="flex-1 min-w-0 bg-transparent outline-none focus-visible:!outline-none focus-visible:!shadow-none py-3 text-sm"
          />
          {searching && <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-label="Buscando" />}
          <button type="button" aria-label="Fechar" onClick={onClose} className="w-9 h-9 shrink-0 flex items-center justify-center rounded-lg cursor-pointer hover:bg-black/5 dark:hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div ref={listRef} id="hub-palette-list" role="listbox" aria-label="Resultados" className="overflow-y-auto p-1.5">
          {results.map((entry, index) => (
            <React.Fragment key={entry.id}>
              {(index === 0 || results[index - 1].group !== entry.group) && (
                <div role="presentation" className="px-2 pt-2 pb-1 text-[11px] font-semibold text-[#5f6368] dark:text-[#9aa0a6]">
                  {entry.group}
                </div>
              )}
              <div
                id={`hub-palette-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                onMouseMove={() => setActive(index)}
                onClick={() => choose(entry)}
                className={`px-3 py-2 rounded-xl cursor-pointer ${index === activeIndex ? 'bg-[#e8f0fe] dark:bg-[#8ab4f8]/20' : ''}`}
              >
                <div className="text-sm truncate">{entry.title}</div>
                {entry.subtitle && <div className="text-xs truncate text-[#5f6368] dark:text-[#9aa0a6]">{entry.subtitle}</div>}
              </div>
            </React.Fragment>
          ))}
        </div>
        <div role="status" className="px-3 text-xs text-[#5f6368] dark:text-[#9aa0a6]">
          {results.length === 0 && !searching && <p className="py-3 text-center">Nada encontrado.</p>}
          {remoteFailed && <p className="py-1.5">Parte da busca no Google falhou. Mostrando o que está salvo aqui.</p>}
        </div>
      </div>
    </div>
  );
}
