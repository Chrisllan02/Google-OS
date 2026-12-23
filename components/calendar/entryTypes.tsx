import React from 'react';
import { Calendar as CalendarIcon, CheckSquare, Headphones, Plane } from 'lucide-react';
import type { CalendarEntryType } from '../../utils/calendarLogic';

export const ENTRY_TYPE_META: Record<
  CalendarEntryType,
  { label: string; badge: string; defaultColor: string; icon: React.ReactNode }
> = {
  event: { label: 'Evento', badge: 'Reunião / Evento', defaultColor: '#039BE5', icon: <CalendarIcon size={14} /> },
  focusTime: {
    label: 'Horário de foco',
    badge: 'Deep Work · Silenciar notificações',
    defaultColor: '#8E24AA',
    icon: <Headphones size={14} />,
  },
  outOfOffice: {
    label: 'Ausente do escritório',
    badge: 'Recusa automática de convites',
    defaultColor: '#F4511E',
    icon: <Plane size={14} />,
  },
  task: {
    label: 'Tarefa',
    badge: 'Sincronizada com Google Tarefas',
    defaultColor: '#1A73E8',
    icon: <CheckSquare size={14} />,
  },
};
