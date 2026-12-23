import React from 'react';
import type { ConnectedAccountRecord } from '../../utils/accountsStore';
import { accountVisual } from './calendarUi';

export default function AccountDots({ ids, accounts }: { ids: string[]; accounts: ConnectedAccountRecord[] }) {
  const visuals = ids.map((id) => accountVisual(id, accounts)).filter((v) => v !== null);
  const label = `Nas contas: ${visuals.map((v) => v.email).join(', ')}`;
  return (
    <span className="inline-flex items-center gap-0.5 shrink-0" title={label} aria-label={label} role="img">
      {visuals.map((v) => (
        <span key={v.accountId} className="w-2.5 h-2.5 rounded-full border border-white" style={{ backgroundColor: v.color }} />
      ))}
    </span>
  );
}
