import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { bridge, type ChatSpace, type ContactItem, type GoogleChatMessage } from '../../utils/GASBridge';
import { stripChatMarkupForPreview } from '../../utils/chatFormat';
import { formatChatTimeShort } from '../../utils/chatLogic';
import { normalizeAccountId } from '../../utils/accountsStore';
import { toTaskDay } from '../../utils/tasksLogic';
import type { Conversation } from './model';
import { AccountChips, chatTheme, focusRing, IconButton, Modal, primaryButton, type AccountOption } from './shared';
import { sendMessage } from './store';

interface Common {
  isDarkMode: boolean;
  onClose: () => void;
  showToast?: (msg: string) => void;
}

type Failure = { email: string; reason: string };

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const errorText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

function PeoplePicker({ people, onChange, isDarkMode }: { people: string[]; onChange: (people: string[]) => void; isDarkMode: boolean }) {
  const t = chatTheme(isDarkMode);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<ContactItem[]>([]);

  useEffect(() => {
    if (query.trim().length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      bridge.searchContacts(query.trim()).then(
        (list) => !cancelled && setResults(list.slice(0, 6)),
        () => !cancelled && setResults([]),
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const add = (email: string) => {
    const clean = email.trim().toLowerCase();
    if (!EMAIL.test(clean)) return;
    if (!people.includes(clean)) onChange([...people, clean]);
    setQuery('');
  };

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap gap-1">
        {people.map((p) => (
          <span key={p} className="inline-flex items-center gap-1 max-w-full pl-2.5 rounded-full bg-[#1a73e8]/15 text-xs">
            <span className="truncate">{p}</span>
            <IconButton label={`Remover ${p}`} onClick={() => onChange(people.filter((x) => x !== p))}>
              <X className="w-3 h-3" />
            </IconButton>
          </span>
        ))}
      </div>
      <input
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault();
            add(EMAIL.test(query.trim()) || !results[0] ? query : results[0].email);
          }
        }}
        onBlur={() => EMAIL.test(query.trim()) && add(query)}
        placeholder="Nome ou e-mail"
        aria-label="Buscar pessoa por nome ou e-mail"
        className={`w-full px-3.5 py-2 rounded-2xl border text-sm outline-none ${t.field}`}
      />
      {results.length > 0 && (
        <ul className={`rounded-2xl border ${t.border}`}>
          {results.map((c) => (
            <li key={c.email}>
              <button type="button" onClick={() => add(c.email)} className={`w-full text-left px-3 py-1.5 text-xs cursor-pointer ${t.hover} ${focusRing}`}>
                <span className="font-medium">{c.name}</span> <span className={t.muted}>{c.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Failures({ failed }: { failed: Failure[] }) {
  return (
    <div role="alert" className="rounded-2xl border border-rose-500/50 bg-rose-500/10 p-2.5 text-xs space-y-1">
      <p className="font-semibold">Não foi possível adicionar:</p>
      {failed.map((f) => (
        <p key={f.email}>
          {f.email}: {f.reason}
        </p>
      ))}
    </div>
  );
}

export function NewConversationDialog({
  accounts,
  initialAccountId,
  onCreated,
  isDarkMode,
  onClose,
  showToast,
}: Common & {
  accounts: AccountOption[];
  initialAccountId: string;
  onCreated: (space: ChatSpace, spaces: ChatSpace[]) => void;
}) {
  const t = chatTheme(isDarkMode);
  const [type, setType] = useState<'DIRECT_MESSAGE' | 'GROUP_CHAT' | 'SPACE'>('DIRECT_MESSAGE');
  const [accountId, setAccountId] = useState(initialAccountId || accounts[0]?.id || '');
  const [title, setTitle] = useState('');
  const [people, setPeople] = useState<string[]>([]);
  const [failed, setFailed] = useState<Failure[]>([]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const direct = type === 'DIRECT_MESSAGE';
  const group = type === 'GROUP_CHAT';
  const ready = Boolean(accountId) && (direct ? people.length === 1 : group ? people.length >= 2 : Boolean(title.trim()));

  const create = async () => {
    if (!ready || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const res = await bridge.createChatSpace({
        displayName: direct ? people[0] : group ? people.join(', ') : title.trim(),
        spaceType: type,
        accountId,
        recipientEmail: direct ? people[0] : undefined,
        memberEmails: group ? people : undefined,
      });
      onCreated(res.space, res.spaces);
      if (type === 'SPACE' && people.length) {
        try {
          const added = await bridge.addChatMembers(res.space.id, people);
          if (added.failed.length) {
            setFailed(added.failed);
            showToast?.(`Espaço criado. ${added.failed.length} pessoa(s) não entraram.`);
            return;
          }
        } catch (err) {
          setFailed(people.map((email) => ({ email, reason: errorText(err, 'falha ao adicionar') })));
          return;
        }
      }
      showToast?.(direct ? 'Conversa iniciada.' : group ? 'Grupo criado.' : 'Espaço criado.');
      onClose();
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível criar a conversa.'));
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal title="Nova conversa" isDarkMode={isDarkMode} onClose={onClose}>
      {accounts.length === 0 ? (
        <p className="text-sm">Conecte ou reconecte uma conta Google para criar conversas.</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-current/5">
            {(['DIRECT_MESSAGE', 'GROUP_CHAT', 'SPACE'] as const).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={type === v}
                onClick={() => {
                  setType(v);
                  if (v === 'DIRECT_MESSAGE') setPeople((p) => p.slice(0, 1));
                }}
                className={`py-1.5 rounded-full text-xs font-semibold cursor-pointer ${type === v ? 'bg-[#1a73e8] text-white' : ''} ${focusRing}`}
              >
                {v === 'DIRECT_MESSAGE' ? 'Direta' : v === 'GROUP_CHAT' ? 'Grupo' : 'Espaço'}
              </button>
            ))}
          </div>
          <AccountChips label="Conta" accounts={accounts} value={accountId} onChange={setAccountId} />
          {type === 'SPACE' && (
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Nome do espaço" aria-label="Nome do espaço" className={`w-full px-3.5 py-2 rounded-2xl border text-sm outline-none ${t.field}`} />
          )}
          <PeoplePicker people={people} onChange={(p) => setPeople(direct ? p.slice(-1) : p)} isDarkMode={isDarkMode} />
          {failed.length > 0 ? (
            <Failures failed={failed} />
          ) : (
            <button type="button" onClick={() => void create()} disabled={!ready || busy} className={`${primaryButton} w-full`}>
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {direct ? 'Iniciar conversa' : group ? 'Criar grupo' : 'Criar espaço'}
            </button>
          )}
        </>
      )}
    </Modal>
  );
}

export function AddPeopleDialog({ space, isDarkMode, onClose, showToast }: Common & { space: ChatSpace }) {
  const [people, setPeople] = useState<string[]>([]);
  const [failed, setFailed] = useState<Failure[]>([]);
  const [busy, setBusy] = useState(false);
  const add = async () => {
    setBusy(true);
    setFailed([]);
    try {
      const res = await bridge.addChatMembers(space.id, people);
      if (res.added.length) showToast?.(`${res.added.length} pessoa(s) adicionada(s).`);
      if (res.failed.length === 0) {
        onClose();
        return;
      }
      setFailed(res.failed);
      setPeople(res.failed.map((f) => f.email));
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível adicionar.'));
    }
    setBusy(false);
  };
  return (
    <Modal title={`Adicionar pessoas em ${space.displayName}`} isDarkMode={isDarkMode} onClose={onClose}>
      <p className="text-xs opacity-80">Pela conta {space.accountEmail}</p>
      <PeoplePicker people={people} onChange={setPeople} isDarkMode={isDarkMode} />
      {failed.length > 0 && <Failures failed={failed} />}
      <button type="button" onClick={() => void add()} disabled={busy || people.length === 0} className={`${primaryButton} w-full`}>
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        Adicionar
      </button>
    </Modal>
  );
}

export function ForwardDialog({
  message,
  conversations,
  isDarkMode,
  onClose,
  showToast,
}: Common & { message: GoogleChatMessage; conversations: Conversation[] }) {
  const t = chatTheme(isDarkMode);
  const links = (message.attachments || [])
    .filter((a) => a.driveFileId)
    .map((a) => `https://drive.google.com/file/d/${encodeURIComponent(a.driveFileId!)}/view`);
  const files = (message.attachments || []).filter((a) => !a.driveFileId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState([message.text, ...links].filter(Boolean).join('\n'));
  const [query, setQuery] = useState('');
  const [target, setTarget] = useState<Conversation | null>(null);
  const [spaceId, setSpaceId] = useState('');
  const sentRef = useRef(false);
  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations
      .filter((c) => !q || `${c.space.displayName} ${c.instances.map((i) => i.accountEmail).join(' ')}`.toLowerCase().includes(q))
      .slice(0, 40);
  }, [conversations, query]);

  const canSend = Boolean(target && (text.trim() || files.length));

  const send = async () => {
    if (!target || !canSend || sentRef.current) return;
    sentRef.current = true;
    setBusy(true);
    setError('');
    // Baixa tudo pela conta de origem antes de enviar: ou vai completo, ou nada vai.
    const copies: File[] = [];
    for (const att of files) {
      try {
        const blob = await bridge.downloadChatAttachment(message.spaceId, message.id, att.resourceName || att.name);
        copies.push(new File([blob], att.name, { type: att.contentType || blob.type }));
      } catch (err) {
        setError(`Nada foi enviado. Não foi possível baixar "${att.name}" pela conta ${message.accountEmail}: ${errorText(err, 'falha no download')}`);
        sentRef.current = false;
        setBusy(false);
        return;
      }
    }
    const name = target.space.displayName;
    onClose();
    void sendMessage({ key: target.key, spaceId, text: text.trim(), files: copies }).then((ok) =>
      showToast?.(ok ? `Encaminhada para ${name}.` : `Falha ao encaminhar para ${name}. Abra a conversa para tentar de novo.`),
    );
  };

  return (
    <Modal title="Encaminhar mensagem" isDarkMode={isDarkMode} onClose={onClose}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} aria-label="Texto a encaminhar" className={`w-full px-3 py-2 rounded-2xl border text-sm ${t.field}`} />
      {files.length > 0 && <p className="text-xs opacity-80">Anexos: {files.map((f) => f.name).join(', ')}</p>}
      {error && <p role="alert" className="text-xs text-rose-600">{error}</p>}
      <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar conversa de qualquer conta" aria-label="Buscar conversa de destino" className={`w-full px-3.5 py-2 rounded-2xl border text-sm outline-none ${t.field}`} />
      <ul className={`max-h-44 overflow-y-auto rounded-2xl border ${t.border}`}>
        {list.map((c) => (
          <li key={c.key}>
            <button
              type="button"
              aria-pressed={target?.key === c.key}
              onClick={() => {
                setTarget(c);
                setSpaceId(c.space.id);
              }}
              className={`w-full flex items-center gap-2 text-left px-3 py-2 text-xs cursor-pointer ${target?.key === c.key ? 'bg-[#1a73e8]/15' : t.hover} ${focusRing}`}
            >
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.space.accountColor }} />
              <span className="font-medium truncate flex-1">{c.space.displayName}</span>
              <span className={`truncate max-w-[45%] ${t.muted}`}>{c.space.accountEmail}</span>
            </button>
          </li>
        ))}
        {list.length === 0 && <li className={`px-3 py-3 text-xs ${t.muted}`}>Nenhuma conversa encontrada.</li>}
      </ul>
      {target && target.instances.length > 1 && (
        <AccountChips
          label="Enviar como"
          accounts={target.instances.map((i) => ({ id: i.id, email: i.accountEmail, color: i.accountColor }))}
          value={spaceId}
          onChange={setSpaceId}
        />
      )}
      <button type="button" onClick={() => void send()} disabled={!canSend || busy} className={`${primaryButton} w-full`}>
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        {target ? `Encaminhar como ${target.instances.find((i) => i.id === spaceId)?.accountEmail}` : 'Escolha a conversa'}
      </button>
    </Modal>
  );
}

export interface SearchHit {
  message: GoogleChatMessage;
  space: ChatSpace;
}

export function SearchDialog({
  accountId,
  conversations,
  onOpen,
  onOpenConversation,
  isDarkMode,
  onClose,
}: Common & {
  accountId: string;
  conversations: Conversation[];
  onOpen: (hit: SearchHit) => void;
  onOpenConversation: (spaceId: string) => void;
}) {
  const t = chatTheme(isDarkMode);
  const [query, setQuery] = useState('');
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'done' | 'error'; hits: SearchHit[]; error?: string }>({ status: 'idle', hits: [] });
  const [deep, setDeep] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; failed: number } | null>(null);

  useEffect(() => {
    if (query.trim().length < 2) {
      setState({ status: 'idle', hits: [] });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, status: 'loading' }));
    setProgress(null);
    const timer = setTimeout(() => {
      const onProgress = (done: number, total: number, failed: number) => !cancelled && setProgress({ done, total, failed });
      bridge.searchChat(query.trim(), accountId === 'all' ? undefined : accountId, deep ? { deep, onProgress } : undefined).then(
        (hits) =>
          !cancelled &&
          setState({ status: 'done', hits: [...hits].sort((a, b) => b.message.timestampMs - a.message.timestampMs).slice(0, 80) }),
        (err) => !cancelled && setState({ status: 'error', hits: [], error: errorText(err, 'A busca falhou.') }),
      );
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, accountId, deep]);

  const q = query.trim().toLowerCase();
  const matches =
    q.length < 2
      ? []
      : conversations
          .filter((c) => `${c.space.displayName} ${c.instances.map((i) => i.accountEmail).join(' ')}`.toLowerCase().includes(q))
          .slice(0, 6);

  return (
    <Modal title={accountId === 'all' ? 'Buscar em todas as contas' : `Buscar em ${accountId}`} isDarkMode={isDarkMode} onClose={onClose}>
      <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Conversas e mensagens" aria-label="Buscar conversas e mensagens" className={`w-full px-3.5 py-2 rounded-2xl border text-sm outline-none ${t.field}`} />
      <div role="status" className={`text-xs ${t.muted}`}>
        {state.status === 'loading' &&
          (progress && progress.done < progress.total
            ? `Lendo mensagens antigas: ${progress.done} de ${progress.total} conversas`
            : 'Buscando...')}
        {state.status === 'error' && state.error}
        {state.status === 'done' && (state.hits.length ? `${state.hits.length} mensagem(ns)` : deep ? 'Nada encontrado, incluindo mensagens antigas.' : 'Nada nas mensagens já carregadas neste aparelho.')}
      </div>
      {deep ? (
        <p className={`text-[11px] ${t.muted}`}>
          Inclui mensagens antigas das 10 conversas mais recentes de cada conta.
          {state.status === 'done' && progress?.failed ? ` ${progress.failed} não puderam ser lidas.` : ''}
        </p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-2">
          <p className={`text-[11px] ${t.muted}`}>Busca no que já foi carregado neste aparelho.</p>
          <button type="button" onClick={() => setDeep(true)} disabled={q.length < 2} className={`text-xs font-semibold cursor-pointer disabled:opacity-50 ${t.link} ${focusRing}`}>
            Buscar também em mensagens antigas
          </button>
        </div>
      )}
      {matches.length > 0 && (
        <ul aria-label="Conversas encontradas">
          {matches.map((c) => (
            <li key={c.key}>
              <button type="button" onClick={() => onOpenConversation(c.space.id)} className={`w-full flex items-center gap-2 text-left px-3 py-1.5 rounded-2xl text-xs cursor-pointer ${t.hover} ${focusRing}`}>
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: c.space.accountColor }} />
                <strong className="truncate">{c.space.displayName}</strong>
                <span className={`truncate ${t.muted}`}>{c.space.accountEmail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <ul className="space-y-1">
        {state.hits.map((hit) => (
          <li key={`${hit.space.id}_${hit.message.id}`}>
            <button type="button" onClick={() => onOpen(hit)} className={`w-full text-left px-3 py-2 rounded-2xl cursor-pointer ${t.hover} ${focusRing}`}>
              <span className="flex items-center gap-1.5 text-xs">
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: hit.space.accountColor }} />
                <strong className="truncate">{hit.space.displayName}</strong>
                <span className={`truncate ${t.muted}`}>{hit.space.accountEmail}</span>
                <span className={`ml-auto shrink-0 ${t.muted}`}>{formatChatTimeShort(hit.message.timestampMs)}</span>
              </span>
              <span className="block text-xs truncate">
                {hit.message.senderName}: {stripChatMarkupForPreview(hit.message.text)}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

export function TaskEventDialog({
  message,
  accounts,
  onSaved,
  isDarkMode,
  onClose,
  showToast,
}: Common & { message: GoogleChatMessage; accounts: AccountOption[]; onSaved: () => void }) {
  const t = chatTheme(isDarkMode);
  const next = new Date(Date.now() + 3600000);
  const [kind, setKind] = useState<'task' | 'event'>('task');
  const [accountId, setAccountId] = useState(
    accounts.find((a) => normalizeAccountId(a.id) === normalizeAccountId(message.accountId))?.id || accounts[0]?.id || '',
  );
  const [title, setTitle] = useState((stripChatMarkupForPreview(message.text) || 'Mensagem do Google Chat').slice(0, 120));
  const [date, setDate] = useState(`${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`);
  const [time, setTime] = useState(`${pad(next.getHours())}:00`);
  const [duration, setDuration] = useState(30);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const account = accounts.find((a) => a.id === accountId);
    if (!account || !title.trim() || !date) return;
    setBusy(true);
    const details = `Origem: ${message.senderName} no Google Chat (${message.accountEmail})\n${message.text}`;
    try {
      let ok: boolean;
      if (kind === 'task') {
        const lists = await bridge.getTaskLists();
        // A lista precisa ser da conta escolhida: nunca gravar na lista de outra conta.
        const list =
          lists.find((l) => normalizeAccountId(l.accountId || '') === normalizeAccountId(accountId)) ||
          (lists.every((l) => !l.accountId) ? lists[0] : undefined);
        if (!list) throw new Error(`Sincronize as tarefas de ${account.email} antes de criar.`);
        const res = await bridge.createTask(title.trim(), details, list.id, toTaskDay(new Date(`${date}T12:00:00`).toISOString()), undefined, {
          accountId,
          accountEmail: account.email,
        });
        ok = res.success;
      } else {
        const start = new Date(`${date}T${time || '09:00'}:00`);
        const res = await bridge.createCalendarEvent({
          title: title.trim(),
          description: details,
          start: start.toISOString(),
          end: new Date(start.getTime() + duration * 60000).toISOString(),
          accountId,
          accountEmail: account.email,
        });
        ok = res.success;
      }
      if (ok) {
        showToast?.(kind === 'task' ? `Tarefa criada em ${account.email}.` : `Evento criado em ${account.email}.`);
        onSaved();
        onClose();
        return;
      }
    } catch (err) {
      showToast?.(errorText(err, 'Não foi possível criar.'));
    }
    setBusy(false);
  };

  const field = `px-3 py-2 rounded-2xl border text-sm outline-none ${t.field}`;
  return (
    <Modal title="Criar a partir da mensagem" isDarkMode={isDarkMode} onClose={onClose}>
      <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-current/5">
        {(['task', 'event'] as const).map((v) => (
          <button key={v} type="button" aria-pressed={kind === v} onClick={() => setKind(v)} className={`py-1.5 rounded-full text-xs font-semibold cursor-pointer ${kind === v ? 'bg-[#1a73e8] text-white' : ''} ${focusRing}`}>
            {v === 'task' ? 'Tarefa' : 'Evento'}
          </button>
        ))}
      </div>
      <AccountChips label="Salvar na conta" accounts={accounts} value={accountId} onChange={setAccountId} />
      <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Título" className={`w-full ${field}`} />
      <div className="flex flex-wrap gap-2">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Data" className={field} />
        {kind === 'event' && (
          <>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Hora" className={field} />
            <select value={duration} onChange={(e) => setDuration(Number(e.target.value))} aria-label="Duração" className={field}>
              {[15, 30, 45, 60, 90, 120].map((m) => (
                <option key={m} value={m} className="text-black">
                  {m} min
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <button type="button" onClick={() => void save()} disabled={busy || !accountId || !title.trim() || !date} className={`${primaryButton} w-full`}>
        {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        {kind === 'task' ? 'Criar tarefa' : 'Criar evento'}
      </button>
    </Modal>
  );
}
