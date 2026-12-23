import React from 'react';
import Dialog from './Dialog';
import type { ThemeTokens } from './calendarUi';

export type EventScope = 'this' | 'all';

export default function ScopeDialog({
  action,
  onPick,
  t,
}: {
  action: string;
  onPick: (scope: EventScope | null) => void;
  t: ThemeTokens;
}) {
  return (
    <Dialog
      label={`${action} evento recorrente`}
      testId="calendar-scope-dialog"
      onClose={() => onPick(null)}
      overlayClassName="!z-[60]"
      className={`w-full max-w-xs rounded-3xl border ${t.cardSurface} p-5 shadow-2xl space-y-3`}
    >
      <h3 className="text-sm font-semibold">{action} evento recorrente</h3>
      <div className="grid gap-2">
        {(['this', 'all'] as const).map((scope) => (
          <button
            key={scope}
            type="button"
            data-testid={`scope-${scope}`}
            autoFocus={scope === 'this'}
            onClick={() => onPick(scope)}
            className={`px-3 py-2 rounded-xl border ${t.borderSubtle} ${t.hoverItem} text-xs font-medium`}
          >
            {scope === 'this' ? 'Só este' : 'Todos'}
          </button>
        ))}
        <button type="button" onClick={() => onPick(null)} className={`px-3 py-2 rounded-xl text-xs ${t.textMuted}`}>
          Cancelar
        </button>
      </div>
    </Dialog>
  );
}
