import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import MinimalSelect from '../MinimalSelect';
import type { CalendarListEntry } from '../../utils/GASBridge';
import { normalizeAccountId, type ConnectedAccountRecord } from '../../utils/accountsStore';
import { isLocalCalendarId, isSystemSharedCalendarId } from '../../utils/calendarLogic';
import { accountIdOf, accountVisual, readStored, writeStored, type ThemeTokens } from './calendarUi';

const COLLAPSED_KEY = 'workspace_calendar_collapsed_groups_v1';

interface Props {
  calendars: CalendarListEntry[];
  accounts: ConnectedAccountRecord[];
  selectedAccountId: string;
  onSelectAccount: (accountId: string) => void;
  onSetChecked: (calendarIds: string[], checked: boolean) => void;
  onDeleteLocal: (calendarId: string) => void;
  onCreate: (name: string, color: string, accountId: string | null) => Promise<boolean>;
  isDarkMode: boolean;
  t: ThemeTokens;
}

export default function CalendarSidebar(props: Props) {
  const { calendars, accounts, selectedAccountId, t, isDarkMode } = props;
  const [collapsed, setCollapsed] = useState<string[]>(() => {
    try {
      return JSON.parse(readStored(COLLAPSED_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [showNew, setShowNew] = useState(false);
  const [name, setName] = useState('');
  const [color, setColor] = useState('#33B679');
  const [target, setTarget] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; color: string; items: CalendarListEntry[] }>();
    for (const cal of calendars) {
      const system = isSystemSharedCalendarId(cal.rawCalendarId || cal.id);
      const acc = accountIdOf(cal);
      const key = system ? '__system' : acc || '__local';
      let group = map.get(key);
      if (!group) {
        const visual = system ? null : accountVisual(acc, accounts, cal.accountColor);
        group = {
          key,
          label: system ? 'Feriados e datas' : visual?.email || 'Agendas locais',
          color: system ? '#059669' : visual?.color || cal.color,
          items: [],
        };
        map.set(key, group);
      }
      group.items.push(cal);
    }
    return Array.from(map.values()).sort((a, b) => Number(a.key.startsWith('__')) - Number(b.key.startsWith('__')));
  }, [calendars, accounts]);

  const toggleCollapsed = (key: string) => {
    const next = collapsed.includes(key) ? collapsed.filter((k) => k !== key) : [...collapsed, key];
    setCollapsed(next);
    writeStored(COLLAPSED_KEY, JSON.stringify(next));
  };

  const chosenTarget =
    target ?? (selectedAccountId !== 'all' ? normalizeAccountId(selectedAccountId) : accounts[0]?.id || '');

  const create = async () => {
    if (!name.trim() || creating) return;
    setCreating(true);
    const ok = await props.onCreate(name.trim(), color, chosenTarget || null);
    setCreating(false);
    if (ok) {
      setName('');
      setShowNew(false);
    }
  };

  const small = `w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${t.hoverItem}`;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <span className={`text-xs font-semibold ${t.textMuted}`}>Minhas agendas</span>
        <button
          type="button"
          data-testid="add-calendar-btn"
          onClick={() => setShowNew((v) => !v)}
          aria-expanded={showNew}
          className={small}
          title="Adicionar nova agenda"
          aria-label="Adicionar nova agenda"
        >
          <Plus size={13} />
        </button>
      </div>

      {showNew && (
        <div className={`p-2.5 rounded-2xl border ${t.borderSubtle} space-y-2`}>
          <input
            data-testid="new-calendar-name-input"
            type="text"
            aria-label="Nome da agenda"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void create();
            }}
            placeholder="Nome da agenda..."
            className={`w-full px-3 py-1.5 rounded-full text-xs border ${t.borderSubtle} bg-transparent outline-none focus:border-[#1A73E8]`}
          />
          <MinimalSelect
            testId="new-calendar-account-select"
            ariaLabel="Onde criar a agenda"
            value={chosenTarget}
            onChange={setTarget}
            isDarkMode={isDarkMode}
            compact
            className="w-full"
            options={[
              ...accounts.map((a) => ({ value: a.id, label: `Google: ${a.email}` })),
              { value: '', label: 'Só neste dispositivo (não vai ao Google)' },
            ]}
          />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              {['#039BE5', '#33B679', '#8E24AA', '#F4511E', '#F6BF26'].map((hex) => (
                <button
                  key={hex}
                  type="button"
                  aria-label={`Cor ${hex}`}
                  aria-pressed={color === hex}
                  onClick={() => setColor(hex)}
                  className={`w-4 h-4 rounded-full ${color === hex ? 'ring-2 ring-blue-500 scale-110' : ''}`}
                  style={{ backgroundColor: hex }}
                />
              ))}
            </div>
            <button
              type="button"
              data-testid="save-new-calendar-btn"
              disabled={creating}
              onClick={() => void create()}
              className="px-3 py-1 rounded-full bg-[#1A73E8] text-white text-[11px] font-medium disabled:opacity-60"
            >
              {creating ? 'Criando...' : 'Criar'}
            </button>
          </div>
        </div>
      )}

      {groups.map((group) => {
        const open = !collapsed.includes(group.key);
        const anyChecked = group.items.some((c) => c.checked);
        const isAccount = !group.key.startsWith('__');
        const only = isAccount && normalizeAccountId(selectedAccountId) === group.key;
        const dimmed = selectedAccountId !== 'all' && !only;
        return (
          <div key={group.key} className={`rounded-2xl border ${t.borderSubtle} p-1.5 space-y-1 ${dimmed ? 'opacity-50' : ''}`}>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => toggleCollapsed(group.key)}
                aria-expanded={open}
                className={`flex items-center gap-1.5 min-w-0 flex-1 text-left text-[11px] font-semibold px-1 py-1 rounded-full ${t.hoverItem}`}
              >
                {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: group.color }} aria-hidden="true" />
                <span className="truncate" title={group.label}>{group.label}</span>
              </button>
              <button
                type="button"
                onClick={() => props.onSetChecked(group.items.map((c) => c.id), !anyChecked)}
                aria-label={`${anyChecked ? 'Ocultar' : 'Mostrar'} ${group.label}`}
                title={anyChecked ? 'Ocultar conta' : 'Mostrar conta'}
                className={small}
              >
                {anyChecked ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
            </div>
            {isAccount && (
              <button
                type="button"
                data-testid={`only-account-${group.key}`}
                aria-pressed={only}
                onClick={() => props.onSelectAccount(only ? 'all' : group.key)}
                className={`ml-5 text-[10px] font-medium ${t.accent} hover:underline`}
              >
                {only ? 'Mostrar todas as contas' : 'Só esta conta'}
              </button>
            )}
            {open &&
              group.items.map((cal) => (
                <div key={cal.id} className={`group flex items-center gap-1.5 px-2 py-1 rounded-full text-xs ${t.hoverItem}`}>
                  <label className="flex items-center gap-2 flex-1 min-w-0 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cal.checked}
                      onChange={() => props.onSetChecked([cal.id], !cal.checked)}
                      className="sr-only peer"
                    />
                    <span
                      className="w-3.5 h-3.5 rounded-md flex items-center justify-center border shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-500"
                      style={{ backgroundColor: cal.checked ? cal.color : 'transparent', borderColor: cal.color }}
                    >
                      {cal.checked && <Check size={10} className="text-white stroke-[3]" />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{cal.name}</span>
                      {isLocalCalendarId(cal.id) && (
                        <span className={`block text-[10px] truncate ${t.textMuted}`}>somente neste dispositivo</span>
                      )}
                    </span>
                  </label>
                  {isLocalCalendarId(cal.id) && (
                    <button
                      type="button"
                      data-testid={`delete-calendar-${cal.id}`}
                      aria-label={`Remover agenda ${cal.name}`}
                      title={`Remover agenda ${cal.name}`}
                      onClick={() => props.onDeleteLocal(cal.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-full opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 hover:bg-red-500/20 hover:text-red-400 shrink-0"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
          </div>
        );
      })}
    </div>
  );
}
