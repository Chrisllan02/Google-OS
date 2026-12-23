import React, { useMemo, useState } from 'react';
import { Archive, Calendar, Check, CheckSquare, Mail, MailOpen, MessageSquare, Reply, ReplyAll, Send, Video } from 'lucide-react';
import { bridge } from '../../utils/GASBridge';
import { normalizeAccountId, type ConnectedAccountRecord } from '../../utils/accountsStore';
import { buildFeedReply, FEED_KIND_LABELS, filterFeed, groupFeed, type FeedItem, type FeedKind } from '../../utils/activityFeed';
import { buildOfficialMeetUrl } from '../../utils/meetLogic';
import { escapeHtml } from '../../utils/sanitize';
import type { OpenRequest } from './openTarget';

interface Props {
  items: FeedItem[];
  accounts: ConnectedAccountRecord[];
  scope: ReadonlySet<string> | null;
  query: string;
  onOpen: (request: OpenRequest) => void;
  onChanged: () => Promise<void> | void;
  showToast?: (message: string) => void;
}

const ICONS: Record<FeedKind, React.ElementType> = {
  mail: Mail,
  chat: MessageSquare,
  invite: Calendar,
  event: Calendar,
  task: CheckSquare,
};

function formatWhen(item: FeedItem): string {
  if (!item.timeMs) return '';
  const date = new Date(item.timeMs);
  const today = date.toDateString() === new Date().toDateString();
  const day = today ? 'Hoje' : date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
  if (item.kind === 'task' || item.isAllDay) return day;
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return today ? time : `${day} ${time}`;
}

/** A new occurrence or a new message shows up again after an action. */
const hideKey = (item: FeedItem) => `${item.notifyKey}|${item.timeMs}`;

const button =
  'inline-flex items-center gap-1.5 px-2.5 min-h-[34px] rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50 border-black/10 dark:border-white/15 hover:bg-black/[0.04] dark:hover:bg-white/10';

export default function UnifiedFeed({ items, accounts, scope, query, onOpen, onChanged, showToast }: Props) {
  const [kinds, setKinds] = useState<Set<FeedKind>>(new Set());
  const [done, setDone] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [replyKey, setReplyKey] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [replyAll, setReplyAll] = useState(false);
  const [onlyThis, setOnlyThis] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(60);

  const byId = useMemo(
    () => new Map(accounts.map((a) => [normalizeAccountId(a.id || a.email), a])),
    [accounts],
  );
  const scoped = useMemo(() => filterFeed(items, { scope, query }), [items, scope, query]);
  const visible = useMemo(
    () => filterFeed(scoped, { kinds }).filter((i) => !done.has(hideKey(i))),
    [scoped, kinds, done],
  );
  const groups = useMemo(() => groupFeed(visible.slice(0, limit)), [visible, limit]);

  const needsReconnect = (item: FeedItem) => {
    const account = byId.get(item.accountId);
    return Boolean(account && account.status !== 'connected' && account.status !== 'paused');
  };

  const setDoneKey = (key: string, value: boolean) =>
    setDone((prev) => {
      const next = new Set(prev);
      if (value) next.add(key);
      else next.delete(key);
      return next;
    });

  /** Hides the item at once when the action removes it, and brings it back if the action fails. */
  const act = async (item: FeedItem, job: () => Promise<boolean>, success: string, removes = true) => {
    if (needsReconnect(item)) {
      showToast?.(`Reconecte a conta ${byId.get(item.accountId)!.email} para concluir esta ação.`);
      return false;
    }
    setBusy(item.key);
    if (removes) setDoneKey(hideKey(item), true);
    try {
      const ok = await job();
      if (!ok) {
        setDoneKey(hideKey(item), false);
        return false;
      }
      showToast?.(success);
      await onChanged();
      return true;
    } catch (err) {
      setDoneKey(hideKey(item), false);
      showToast?.(err instanceof Error ? err.message : 'Não foi possível concluir.');
      return false;
    } finally {
      setBusy(null);
    }
  };

  const findEmail = async (item: FeedItem) => {
    const email = (await bridge.getEmails()).find(
      (e) => String(e.id) === item.refId && normalizeAccountId(e.accountId || e.accountEmail) === item.accountId,
    );
    if (!email) throw new Error('E-mail não encontrado. Sincronize e tente de novo.');
    return email;
  };

  const sendReply = async (item: FeedItem) => {
    const text = reply.trim();
    if (!text) return;
    const ok = await act(
      item,
      async () => {
        if (item.kind === 'chat') return (await bridge.sendChatMessage(item.refId, text)).success;
        const email = await findEmail(item);
        const [thread, aliases] = await Promise.all([
          bridge.getThreadDetails(email.threadId || email.id, item.accountId),
          bridge.getMailSendAsAccounts(item.accountId).catch(() => ({}) as Record<string, Array<{ sendAsEmail: string }>>),
        ]);
        const { to, subject, ...headers } = buildFeedReply(
          email,
          thread.messages[thread.messages.length - 1],
          [byId.get(item.accountId)?.email || email.accountEmail, ...(aliases[item.accountId] || []).map((a) => a.sendAsEmail)],
          replyAll,
        );
        const res = await bridge.sendEmail(to, subject, `<p>${escapeHtml(text).replace(/\n/g, '<br/>')}</p>`, [], {
          ...headers,
          accountId: item.accountId,
        });
        return res.success;
      },
      'Resposta enviada.',
      false,
    );
    if (ok) {
      setReply('');
      setReplyKey(null);
    }
  };

  const answerInvite = async (item: FeedItem, status: 'accepted' | 'tentative' | 'declined') => {
    const copies = item.copies || [];
    // One call per event id; accounts that share it are answered together.
    const byEvent = new Map(copies.map((c) => [c.refId, c.accountId]));
    let answered = 0;
    for (const [refId, accountId] of byEvent) {
      const scope = item.recurring ? (onlyThis.has(item.key) ? 'this' : 'all') : undefined;
      if (!(await bridge.rsvpEvent(refId, status, { accountId, allAccounts: true, scope }))) {
        if (answered > 0) await onChanged();
        return false;
      }
      answered += 1;
    }
    return true;
  };

  const actions = (item: FeedItem) => {
    const disabled = busy === item.key;
    if (item.kind === 'invite') {
      const answers = [
        ['accepted', 'Sim'],
        ['tentative', 'Talvez'],
        ['declined', 'Não'],
      ] as const;
      if (!item.copies?.length) {
        return (
          <button type="button" className={button} onClick={() => onOpen({ kind: 'invite', id: item.refId, accountId: item.accountId })}>
            Abrir evento
          </button>
        );
      }
      return (
        <div role="group" aria-label={`Responder convite ${item.title}`} className="flex flex-wrap items-center gap-1.5">
          {item.recurring && (
            <>
              <span className="text-[11px] text-[#5f6368] dark:text-[#bdc1c6]">
                {onlyThis.has(item.key) ? 'Só esta data:' : 'Toda a série:'}
              </span>
              <button
                type="button"
                aria-pressed={onlyThis.has(item.key)}
                disabled={disabled}
                className={`${button} ${onlyThis.has(item.key) ? '!bg-[#e8f0fe] !text-[#1967d2] dark:!bg-[#8ab4f8]/20 dark:!text-[#8ab4f8]' : ''}`}
                onClick={() =>
                  setOnlyThis((prev) => {
                    const next = new Set(prev);
                    if (!next.delete(item.key)) next.add(item.key);
                    return next;
                  })
                }
              >
                Só este
              </button>
            </>
          )}
          {answers.map(([status, label]) => (
            <button
              key={status}
              type="button"
              disabled={disabled}
              className={button}
              onClick={() =>
                void act(item, () => answerInvite(item, status), `Resposta "${label}" enviada.`)
              }
            >
              {label}
            </button>
          ))}
        </div>
      );
    }
    if (item.kind === 'event') {
      const url = item.meetLink ? buildOfficialMeetUrl(item.meetLink) : null;
      const email = byId.get(item.accountId)?.email;
      return url ? (
        <a
          href={email ? `${url}?authuser=${encodeURIComponent(email)}` : url}
          target="_blank"
          rel="noopener noreferrer"
          className={`${button} text-[#00832d] dark:text-[#81c995]`}
        >
          <Video className="w-3.5 h-3.5" aria-hidden="true" />
          Entrar no Meet
        </a>
      ) : null;
    }
    if (item.kind === 'task') {
      return (
        <button
          type="button"
          disabled={disabled}
          className={button}
          onClick={() =>
            void act(
              item,
              () =>
                bridge.updateTask(
                  { id: item.refId, completed: true, completedAt: new Date().toISOString(), accountId: item.accountId || undefined, listId: item.listId },
                  { skipConfirm: true },
                ),
              'Tarefa concluída.',
            )
          }
        >
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
          Concluir
        </button>
      );
    }
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          disabled={disabled}
          aria-expanded={replyKey === item.key && !replyAll}
          className={button}
          onClick={() => {
            setReplyKey(replyKey === item.key && !replyAll ? null : item.key);
            setReplyAll(false);
            setReply('');
          }}
        >
          <Reply className="w-3.5 h-3.5" aria-hidden="true" />
          Responder
        </button>
        {item.canReplyAll && (
          <button
            type="button"
            disabled={disabled}
            aria-expanded={replyKey === item.key && replyAll}
            className={button}
            onClick={() => {
              setReplyKey(replyKey === item.key && replyAll ? null : item.key);
              setReplyAll(true);
              setReply('');
            }}
          >
            <ReplyAll className="w-3.5 h-3.5" aria-hidden="true" />
            Responder a todos
          </button>
        )}
        {item.kind === 'mail' && (
          <button
            type="button"
            disabled={disabled}
            className={button}
            onClick={() => void act(item, () => bridge.batchManageEmails([item.refId], 'archive'), 'E-mail arquivado.')}
          >
            <Archive className="w-3.5 h-3.5" aria-hidden="true" />
            Arquivar
          </button>
        )}
        <button
          type="button"
          disabled={disabled}
          className={button}
          onClick={() =>
            void act(
              item,
              async () => {
                if (item.kind === 'chat') await bridge.markChatSpaceRead(item.refId);
                else await bridge.markEmailReadSilent(await findEmail(item));
                return true;
              },
              'Marcado como lido.',
            )
          }
        >
          <MailOpen className="w-3.5 h-3.5" aria-hidden="true" />
          Lido
        </button>
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col">
      <div role="group" aria-label="Filtrar por tipo" className="flex gap-1.5 overflow-x-auto no-scrollbar px-3 py-2 shrink-0">
        {(Object.keys(FEED_KIND_LABELS) as FeedKind[]).map((kind) => {
          const pressed = kinds.has(kind);
          return (
            <button
              key={kind}
              type="button"
              aria-pressed={pressed}
              data-testid={`feed-filter-${kind}`}
              onClick={() =>
                setKinds((prev) => {
                  const next = new Set(prev);
                  if (next.has(kind)) next.delete(kind);
                  else next.add(kind);
                  return next;
                })
              }
              className={`${button} shrink-0 ${pressed ? '!bg-[#e8f0fe] !text-[#1967d2] dark:!bg-[#8ab4f8]/20 dark:!text-[#8ab4f8]' : ''}`}
            >
              {FEED_KIND_LABELS[kind]}
              <span className="tabular-nums opacity-70">{scoped.filter((i) => i.kind === kind).length}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-4" data-testid="unified-feed">
        {groups.length === 0 && (
          <p className="py-12 text-center text-sm text-[#5f6368] dark:text-[#9aa0a6]">
            {items.length === 0 ? 'Tudo em dia.' : 'Nada para este filtro.'}
          </p>
        )}
        {groups.map((group) => (
          <section key={group.id} aria-label={group.label} className="max-w-3xl mx-auto space-y-1.5">
            <h3 className="text-xs font-semibold text-[#5f6368] dark:text-[#9aa0a6] px-1">{group.label}</h3>
            {group.items.map((item) => {
              const Icon = ICONS[item.kind];
              const color = byId.get(item.accountId)?.color || '#5F6368';
              return (
                <article
                  key={item.key}
                  className="rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-white/[0.04] px-3 py-2 space-y-2 border-l-4"
                  style={{ borderLeftColor: color }}
                >
                  <div className="flex flex-col md:flex-row md:items-center gap-1.5 md:gap-3">
                    <button
                      type="button"
                      className="flex-1 min-w-0 text-left cursor-pointer"
                      onClick={() => onOpen({ kind: item.kind, id: item.refId, accountId: item.accountId })}
                    >
                      <span className="flex items-center justify-between gap-2 text-[11px] text-[#5f6368] dark:text-[#bdc1c6]">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <Icon className="w-3.5 h-3.5 shrink-0" aria-label={FEED_KIND_LABELS[item.kind]} />
                          <span className="truncate">{item.from || FEED_KIND_LABELS[item.kind]}</span>
                          {item.accountIds.filter(Boolean).map((id) => (
                            <span key={id} className="inline-flex items-center gap-1 min-w-0">
                              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: byId.get(id)?.color || '#5F6368' }} aria-hidden="true" />
                              <span className="truncate">{id}</span>
                            </span>
                          ))}
                        </span>
                        <span className="shrink-0 tabular-nums">{formatWhen(item)}</span>
                      </span>
                      <span className="block text-sm truncate">
                        <span className="font-semibold">{item.title}</span>
                        {item.preview && <span className="text-xs text-[#5f6368] dark:text-[#bdc1c6]"> · {item.preview}</span>}
                      </span>
                    </button>
                    <div className="shrink-0">{actions(item)}</div>
                  </div>
                  {replyKey === item.key && (
                    <form
                      className="flex items-end gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void sendReply(item);
                      }}
                    >
                      <textarea
                        autoFocus
                        rows={2}
                        value={reply}
                        onChange={(e) => setReply(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setReplyKey(null);
                        }}
                        aria-label={`Resposta pela conta ${item.accountId}`}
                        placeholder={`Responder${replyAll ? ' a todos' : ''} por ${item.accountId}...`}
                        className="flex-1 min-w-0 rounded-xl border border-black/15 dark:border-white/15 bg-transparent px-3 py-2 text-sm resize-none outline-none focus:border-[#1a73e8]"
                      />
                      <button
                        type="submit"
                        aria-label="Enviar resposta"
                        disabled={!reply.trim() || busy === item.key}
                        className="w-10 h-10 shrink-0 rounded-xl bg-[#1a73e8] text-white flex items-center justify-center cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-4 h-4" />
                      </button>
                    </form>
                  )}
                </article>
              );
            })}
          </section>
        ))}
        {visible.length > limit && (
          <div className="text-center">
            <button type="button" className={button} onClick={() => setLimit((n) => n + 60)}>
              Mostrar mais
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
