import React, { Suspense, lazy } from 'react';
import GoogleLoader from './GoogleLoader';
import type { ConnectedAccountRecord } from '../utils/accountsStore';
import type {
  AuroraSettings,
  CalendarEvent,
  ChatSpace,
  CloudUserProfile,
  DashboardData,
  EmailItem,
  NoteItem,
  TaskItem,
} from '../utils/GASBridge';

import type { InitialTarget, OpenApp } from './hub/openTarget';

const UnifiedHubApp = lazy(() => import('./apps/UnifiedHubApp'));
const ChatApp = lazy(() => import('./apps/ChatApp'));
const MailApp = lazy(() => import('./apps/MailApp'));
const DriveApp = lazy(() => import('./apps/DriveApp'));
const DocsApp = lazy(() => import('./apps/DocsApp'));
const SheetsApp = lazy(() => import('./apps/SheetsApp'));
const SlidesApp = lazy(() => import('./apps/SlidesApp'));
const MeetApp = lazy(() => import('./apps/MeetApp'));
const KeepApp = lazy(() => import('./apps/KeepApp'));
const TasksApp = lazy(() => import('./apps/TasksApp'));
const SearchApp = lazy(() => import('./apps/SearchApp'));
const SettingsApp = lazy(() => import('./apps/SettingsApp'));
const CalendarApp = lazy(() => import('./apps/CalendarApp'));
const SecurityApp = lazy(() => import('./apps/SecurityApp'));
const PermissionsApp = lazy(() => import('./apps/PermissionsApp'));
const FormsApp = lazy(() => import('./apps/FormsApp'));

interface AppViewerProps {
  type: string;
  initialTarget?: InitialTarget;
  onClose: () => void;
  data: DashboardData;
  searchQuery?: string;
  onOpenApp?: OpenApp;
  onUpdateTasks?: (tasks: TaskItem[]) => void;
  onUpdateNotes?: (notes: NoteItem[]) => void;
  onUpdateEvents?: (events: CalendarEvent[]) => void;
  onUpdateEmails?: (emails: EmailItem[]) => void;
  onUpdateChatSpaces?: (spaces: ChatSpace[]) => void;
  onRefreshDashboard?: () => Promise<void> | void;
  showToast?: (msg: string) => void;
  toggleTheme?: () => void;
  isDarkMode?: boolean;
  onUpdateTheme?: (settings: Partial<AuroraSettings>) => void;
  onUpdateNickname?: (nickname: string) => void;
  showAurora?: boolean;
  onToggleAurora?: () => void;
  cloudUser?: CloudUserProfile | null;
  hasWorkspaceToken?: boolean;
  authBusy?: boolean;
  onSignInGoogle?: () => void;
  onSignOutGoogle?: (options?: { alwaysAsk?: boolean }) => void;
  onRemoteSignOut?: () => void;
  onSyncGoogleWorkspace?: () => void;
  connectedAccounts?: ConnectedAccountRecord[];
  onAddGoogleAccount?: (loginHint?: string) => void | Promise<void>;
  onRemoveGoogleAccount?: (accountId: string) => void | Promise<void>;
  selectedOrgId?: 'all' | string;
  onSelectOrg?: (orgId: 'all' | string) => void;
}

export default function AppViewer({
  type,
  initialTarget,
  onClose,
  data,
  searchQuery,
  onOpenApp,
  onUpdateTasks,
  onUpdateNotes,
  onUpdateEvents,
  onUpdateEmails,
  onUpdateChatSpaces,
  onRefreshDashboard,
  showToast,
  toggleTheme,
  isDarkMode,
  onUpdateTheme,
  onUpdateNickname,
  showAurora,
  onToggleAurora,
  cloudUser,
  hasWorkspaceToken,
  authBusy,
  onSignInGoogle,
  onSignOutGoogle,
  onRemoteSignOut,
  onSyncGoogleWorkspace,
  connectedAccounts,
  onAddGoogleAccount,
  onRemoveGoogleAccount,
  selectedOrgId,
  onSelectOrg,
}: AppViewerProps) {
  const glassContainer = isDarkMode
    ? 'glass-app-shell text-white'
    : 'glass-app-shell text-[#202124]';

  const renderApp = () => {
    switch (type) {
      case 'unified':
        return (
          <UnifiedHubApp
            onClose={onClose}
            data={data}
            onOpenApp={onOpenApp}
            onAddGoogleAccount={onAddGoogleAccount}
            onUpdateEmails={onUpdateEmails}
            onUpdateEvents={onUpdateEvents}
            onUpdateChatSpaces={onUpdateChatSpaces}
            onRefreshDashboard={onRefreshDashboard}
            showToast={showToast}
            isDarkMode={isDarkMode}
            selectedOrgId={selectedOrgId}
            onSelectOrg={onSelectOrg}
          />
        );
      case 'chat':
        return (
          <ChatApp
            initialTarget={initialTarget}
            onClose={onClose}
            data={data}
            onUpdateChatSpaces={onUpdateChatSpaces}
            onRefreshDashboard={onRefreshDashboard}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'mail':
        return (
          <MailApp
            onClose={onClose}
            data={data}
            searchQuery={searchQuery}
            onUpdateTasks={onUpdateTasks}
            onUpdateNotes={onUpdateNotes}
            onUpdateEmails={onUpdateEmails}
            showToast={showToast}
            isDarkMode={isDarkMode}
            cloudUser={cloudUser}
            hasWorkspaceToken={hasWorkspaceToken}
            onSignInGoogle={onSignInGoogle}
          />
        );
      case 'drive':
        return (
          <DriveApp
            onClose={onClose}
            data={data}
            onOpenApp={onOpenApp}
            onUpdateTasks={onUpdateTasks}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'calendar':
        return (
          <CalendarApp
            initialTarget={initialTarget}
            onClose={onClose}
            data={data}
            onOpenApp={onOpenApp}
            onUpdateEvents={onUpdateEvents}
            onUpdateTasks={onUpdateTasks}
            onRefreshDashboard={onRefreshDashboard}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'doc':
        return (
          <DocsApp
            onClose={onClose}
            data={data}
            onOpenApp={onOpenApp}
            onUpdateTasks={onUpdateTasks}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'sheet':
        return (
          <SheetsApp
            onClose={onClose}
            data={data}
            onOpenApp={onOpenApp}
            onUpdateTasks={onUpdateTasks}
            onUpdateEvents={onUpdateEvents}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'slide':
        return (
          <SlidesApp
            onClose={onClose}
            data={data}
            onOpenApp={onOpenApp}
            onUpdateTasks={onUpdateTasks}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'meet':
        return (
          <MeetApp
            onClose={onClose}
            data={data}
            onOpenApp={onOpenApp}
            onUpdateEvents={onUpdateEvents}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'keep':
        return (
          <KeepApp
            onClose={onClose}
            data={data}
            onUpdate={onUpdateNotes}
            onUpdateTasks={onUpdateTasks}
            onUpdateEvents={onUpdateEvents}
            onOpenApp={onOpenApp}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'tasks':
        return (
          <TasksApp
            onClose={onClose}
            data={data}
            onUpdate={onUpdateTasks}
            onOpenApp={onOpenApp}
            showToast={showToast}
            isDarkMode={isDarkMode}
          />
        );
      case 'search':
        return (
          <SearchApp
            onClose={onClose}
            data={data}
            searchQuery={searchQuery}
            onOpenApp={onOpenApp}
            isDarkMode={isDarkMode}
          />
        );
      case 'settings':
        return (
          <SettingsApp
            onClose={onClose}
            data={data}
            toggleTheme={toggleTheme}
            isDarkMode={isDarkMode}
            showToast={showToast}
            onUpdateTheme={onUpdateTheme}
            onUpdateNickname={onUpdateNickname}
            onOpenApp={onOpenApp}
            showAurora={showAurora}
            onToggleAurora={onToggleAurora}
            cloudUser={cloudUser}
            hasWorkspaceToken={hasWorkspaceToken}
            authBusy={authBusy}
            onSignInGoogle={onSignInGoogle}
            onSignOutGoogle={onSignOutGoogle}
            onSyncGoogleWorkspace={onSyncGoogleWorkspace}
            connectedAccounts={connectedAccounts}
            onAddGoogleAccount={onAddGoogleAccount}
            onRemoveGoogleAccount={onRemoveGoogleAccount}
          />
        );
      case 'security':
        return (
          <SecurityApp
            onClose={onClose}
            data={data}
            isDarkMode={isDarkMode}
            showToast={showToast}
            onOpenApp={onOpenApp}
            onRemoteSignOut={onRemoteSignOut}
          />
        );
      case 'permissions':
        return (
          <PermissionsApp
            onClose={onClose}
            data={data}
            isDarkMode={isDarkMode}
            showToast={showToast}
            onOpenApp={onOpenApp}
          />
        );
      case 'forms':
        return (
          <FormsApp
            onClose={onClose}
            showToast={showToast}
            isDarkMode={isDarkMode}
            hasWorkspaceToken={hasWorkspaceToken}
            onSignInGoogle={onSignInGoogle}
          />
        );
      default:
        return null;
    }
  };

  const APP_LOADER_LABELS: Record<string, string> = {
    mail: 'Gmail',
    calendar: 'Google Agenda',
    chat: 'Google Chat',
    drive: 'Google Drive',
    meet: 'Google Meet',
    keep: 'Google Keep',
    tasks: 'Google Tarefas',
    doc: 'Google Docs',
    sheet: 'Google Planilhas',
    slide: 'Google Apresentações',
    forms: 'Google Forms',
    search: 'Busca',
    settings: 'Configurações',
    security: 'Segurança',
    permissions: 'Permissões',
    unified: 'Central Multi-Contas',
  };

  return (
    <div
      className={`fixed top-2 left-2 right-2 bottom-24 sm:top-3.5 sm:right-3.5 sm:left-3.5 sm:bottom-[104px] z-50 flex flex-col ${glassContainer} rounded-[22px] sm:rounded-[26px] apple-window-enter font-sans overflow-hidden`}
    >
      <Suspense fallback={<GoogleLoader darkMode={isDarkMode} targetLabel={APP_LOADER_LABELS[type] || 'Google Workspace'} />}>
        {renderApp()}
      </Suspense>
    </div>
  );
}