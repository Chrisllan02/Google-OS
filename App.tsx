import React, { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import {
  Search, Plus, X, ArrowRight, Home, Calendar, LogOut, Info, Bell, Trash2,
  ExternalLink, Globe, MapPin, Sun, Moon, AlertCircle,
  GripVertical, ChevronLeft, ChevronRight, Maximize2, Star,
  SlidersHorizontal, RotateCcw, Check, RefreshCw, Command
} from 'lucide-react';
import WeatherWidget from './components/WeatherWidget';
import AppViewer from './components/AppViewer';
const Aurora = lazy(() => import('./components/Aurora'));
import GoogleLoader from './components/GoogleLoader';
import PostItBoard from './components/PostItBoard';
import { GoogleIcons, GeminiLogo } from './components/GoogleIcons';
import {
  bridge,
  type AppOpenPayload,
  type AuroraSettings,
  type CalendarEvent,
  type ChatSpace,
  type CloudUserProfile,
  type DashboardData,
  type EmailItem,
  type EventGuest,
  type GroundingSource,
  type NoteItem,
  type TaskItem,
  type TaskList,
} from './utils/GASBridge';
import {
  formatShortAccountTag,
  normalizeAccountId,
  pickAccountColor,
  type ConnectedAccountRecord,
} from './utils/accountsStore';
import {
  filterAccountsByOrganization,
  filterChatSpacesByOrganization,
  filterEmailsByOrganization,
  filterEventsByOrganization,
  filterLauncherAppsByOrganization,
  groupAccountsByOrganization,
} from './utils/multiAccountLogic';
import { deduplicateUnifiedCalendarEvents, getCalendarEventKey } from './utils/calendarLogic';
import { deduplicateAndGroupEmailsByThread, emailBelongsToFolder } from './utils/mailLogic';
import { isTaskDueToday, isTaskOverdue } from './utils/tasksLogic';
import {
  DOCK_STORAGE_KEY,
  loadDockAppIds,
  reorderDockApps,
  resetDockAppIds,
  saveDockAppIds,
  toggleDockApp,
} from './utils/dockConfig';
import { askGemini, GeminiUnavailableError } from "./utils/gemini";
import {
  auth,
  ensureFreshWorkspaceTokens,
  fetchGoogleProfilePhoto,
  getAccountSessionPersistence,
  hasWorkspaceAccessToken,
  isWorkspaceTokenExpired,
  signInWithGoogle,
  formatGoogleAuthError,
  signOutGoogle,
  subscribeAuth,
  subscribeTokenExpiry,
  waitForPendingAccountRemovals,
} from './utils/firebase';
import { isServerOAuthAvailable } from './utils/serverOAuth';
import {
  extractFirebaseUserPhotoUrl,
  isPhotoUrl,
  makeInitialsAvatar,
  resolvePreferredAvatar,
} from './utils/avatars';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import LoginScreen from './components/LoginScreen';
import OrganizationSelectorDropdown from './components/OrganizationSelectorDropdown';
import { hasActiveByokGoogleClientId } from './utils/byokConfig';
import { clearOfflineCache } from './utils/offlineCache';
import { OfflineIndicator, PWAInstallButton } from './components/PWAStatusBar';
import { WorkspaceConfirmDialog } from './components/WorkspaceConfirmDialog';
import { confirmWorkspaceAction } from './utils/workspaceConfirm';
import AccountSwitcherBar from './components/AccountSwitcherBar';
import CommandPalette from './components/hub/CommandPalette';
import NotificationCenter from './components/hub/NotificationCenter';
import QuickCreate, { type QuickCreateMode } from './components/hub/QuickCreate';
import { useBackgroundSync } from './components/hub/useBackgroundSync';
import { useNotifications } from './components/hub/useNotifications';
import { openTarget, type InitialTarget } from './components/hub/openTarget';
import { clearHubStorage, parseMutedChatIds, publishAccountBadges, readChatPrefsRaw, setHubFilter, useHubFilter } from './components/hub/hubStore';
import { buildActivityFeed, countBadges, eventAccountId, resolveAccountFilter, type NotificationEntry, type SyncChannel } from './utils/activityFeed';
import { isPaletteShortcut } from './utils/commandPalette';

type HomeModuleId = 'agenda' | 'tasks' | 'inbox' | 'postits';
type ModuleSpan = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 12;
interface HomeModuleConfig {
  id: HomeModuleId;
  span: ModuleSpan;
  height: number;
  dockRight?: boolean;
}

const DEFAULT_HOME_MODULES: HomeModuleConfig[] = [
  { id: 'tasks', span: 6, height: 390 },
  { id: 'inbox', span: 6, height: 390 },
  { id: 'postits', span: 12, height: 340 },
  { id: 'agenda', span: 4, height: 760, dockRight: true },
];
const HOME_MODULES_STORAGE_KEY = 'workspace_home_modules_v3';

const postItColorsDark: {[key:string]: { card: string, tape: string, accent: string }} = {
    default:  { card: 'bg-[#3A3214] border-[#EAB308]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#FDE047]/55', accent: 'text-[#FDE047]' },
    yellow:   { card: 'bg-[#423813] border-[#FACC15]/60 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#FDE047]/60', accent: 'text-[#FDE047]' },
    green:    { card: 'bg-[#1B3B26] border-[#4ADE80]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#86EFAC]/55', accent: 'text-[#86EFAC]' },
    teal:     { card: 'bg-[#15393D] border-[#2DD4BF]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#5EEAD4]/55', accent: 'text-[#5EEAD4]' },
    blue:     { card: 'bg-[#19334D] border-[#60A5FA]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#93C5FD]/55', accent: 'text-[#93C5FD]' },
    darkblue: { card: 'bg-[#1D2849] border-[#818CF8]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#A5B4FC]/55', accent: 'text-[#A5B4FC]' },
    purple:   { card: 'bg-[#331F47] border-[#C084FC]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#D8B4FE]/55', accent: 'text-[#D8B4FE]' },
    pink:     { card: 'bg-[#451E35] border-[#F472B6]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#F9A8D4]/55', accent: 'text-[#F9A8D4]' },
    red:      { card: 'bg-[#452120] border-[#F87171]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#FCA5A5]/55', accent: 'text-[#FCA5A5]' },
    orange:   { card: 'bg-[#442D18] border-[#FB923C]/55 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#FDBA74]/55', accent: 'text-[#FDBA74]' },
    brown:    { card: 'bg-[#38291D] border-[#D6B38C]/50 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]', tape: 'bg-[#E7D0B8]/50', accent: 'text-[#E7D0B8]' },
    gray:     { card: 'bg-[#2C2F36] border-white/30 shadow-[0_14px_30px_-6px_rgba(0,0,0,0.75)]',     tape: 'bg-white/45',      accent: 'text-white/90' }
};

const postItColorsLight: {[key:string]: { card: string, tape: string, accent: string }} = {
    default:  { card: 'bg-[#FFF59D] border-[#FBC02D]/70 shadow-[0_12px_26px_-6px_rgba(140,100,0,0.28)]',  tape: 'bg-[#FBC02D]/65', accent: 'text-[#7A5900]' },
    yellow:   { card: 'bg-[#FFEE58] border-[#F9A825]/70 shadow-[0_12px_26px_-6px_rgba(140,100,0,0.30)]',  tape: 'bg-[#F9A825]/65', accent: 'text-[#6D4C00]' },
    green:    { card: 'bg-[#C5E1A5] border-[#7CB342]/65 shadow-[0_12px_26px_-6px_rgba(50,110,20,0.24)]',  tape: 'bg-[#7CB342]/60', accent: 'text-[#25580E]' },
    teal:     { card: 'bg-[#80CBC4] border-[#26A69A]/65 shadow-[0_12px_26px_-6px_rgba(15,100,90,0.24)]',  tape: 'bg-[#00897B]/55', accent: 'text-[#004D40]' },
    blue:     { card: 'bg-[#90CAF9] border-[#42A5F5]/65 shadow-[0_12px_26px_-6px_rgba(20,90,170,0.24)]',  tape: 'bg-[#1E88E5]/55', accent: 'text-[#0D47A1]' },
    darkblue: { card: 'bg-[#9FA8DA] border-[#5C6BC0]/65 shadow-[0_12px_26px_-6px_rgba(35,50,140,0.24)]',  tape: 'bg-[#3949AB]/55', accent: 'text-[#1A237E]' },
    purple:   { card: 'bg-[#CE93D8] border-[#AB47BC]/65 shadow-[0_12px_26px_-6px_rgba(100,30,120,0.24)]', tape: 'bg-[#8E24AA]/55', accent: 'text-[#4A148C]' },
    pink:     { card: 'bg-[#F48FB1] border-[#EC407A]/65 shadow-[0_12px_26px_-6px_rgba(160,30,80,0.24)]',  tape: 'bg-[#D81B60]/55', accent: 'text-[#880E4F]' },
    red:      { card: 'bg-[#EF9A9A] border-[#EF5350]/65 shadow-[0_12px_26px_-6px_rgba(160,30,30,0.24)]',  tape: 'bg-[#E53935]/55', accent: 'text-[#B71C1C]' },
    orange:   { card: 'bg-[#FFCC80] border-[#FFA726]/70 shadow-[0_12px_26px_-6px_rgba(170,85,10,0.26)]',  tape: 'bg-[#FB8C00]/60', accent: 'text-[#BF360C]' },
    brown:    { card: 'bg-[#BCAAA4] border-[#8D6E63]/65 shadow-[0_12px_26px_-6px_rgba(80,50,35,0.24)]',   tape: 'bg-[#6D4C41]/55', accent: 'text-[#3E2723]' },
    gray:     { card: 'bg-[#E5E7EB] border-black/25 shadow-[0_12px_26px_-6px_rgba(15,23,42,0.20)]',       tape: 'bg-black/35',     accent: 'text-[#1F2937]' }
};

// Lightweight SVG noise data URI avoids synchronous canvas pixel loops on module evaluation
const NOISE_DATA_URI =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.65'/%3E%3C/svg%3E";

export default function App() {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<DashboardData | null>(null);
  const [aiMode, setAiMode] = useState(false); 
  const [isTyping, setIsTyping] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isInputFocused, setIsInputFocused] = useState(false); 
  const [chatHistory, setChatHistory] = useState<Array<{role: 'user' | 'assistant', text: string, sources?: GroundingSource[]}>>([]);
  const [activeApp, setActiveApp] = useState<{type: string, data?: AppOpenPayload, target?: InitialTarget, nonce?: number} | null>(null);
  const [showPalette, setShowPalette] = useState(false);
  const [quickCreate, setQuickCreate] = useState<{ mode: QuickCreateMode; accountId?: string; email?: string } | null>(null);
  const openSeqRef = useRef(0);
  const [cloudUser, setCloudUser] = useState<CloudUserProfile | null>(null);
  const cloudUserRef = useRef<CloudUserProfile | null>(null);
  cloudUserRef.current = cloudUser;
  const [authResolved, setAuthResolved] = useState(false);
  const [guestBypass, setGuestBypass] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.sessionStorage.getItem('google_os_guest_session_v1') === 'true';
    } catch {
      return false;
    }
  });
  const [loginError, setLoginError] = useState('');
  const [profileAvatarFailed, setProfileAvatarFailed] = useState(false);
  const [hasWorkspaceToken, setHasWorkspaceToken] = useState<boolean>(() => hasWorkspaceAccessToken());
  const [workspaceTokenExpired, setWorkspaceTokenExpired] = useState<boolean>(false);
  const [persistencePromptDismissed, setPersistencePromptDismissed] = useState<boolean>(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [connectedAccounts, setConnectedAccounts] = useState<ConnectedAccountRecord[]>(() =>
    bridge.getConnectedAccounts({ provider: 'google' }),
  );
  const hubFilter = useHubFilter();
  const selectedOrgId = hubFilter.orgId;
  const [widgetTransitionTick, setWidgetTransitionTick] = useState(0);

  const organizations = useMemo(
    () => groupAccountsByOrganization(connectedAccounts),
    [connectedAccounts],
  );

  useEffect(() => {
    if (selectedOrgId === 'all' || organizations.length === 0) return;
    if (!organizations.some((org) => org.id === selectedOrgId)) {
      setHubFilter({ orgId: 'all' });
    }
  }, [organizations, selectedOrgId]);

  useEffect(() => {
    if (loading) return;
    const ids = connectedAccounts.map((a) => normalizeAccountId(a.id || a.email));
    const accountId = resolveAccountFilter(hubFilter.accountId, ids);
    if (accountId !== hubFilter.accountId) setHubFilter({ accountId });
  }, [loading, hubFilter.accountId, connectedAccounts]);

  const hubScope = useMemo<ReadonlySet<string> | null>(() => {
    if (hubFilter.accountId !== 'all') return new Set([hubFilter.accountId]);
    if (selectedOrgId === 'all') return null;
    return new Set(
      filterAccountsByOrganization(connectedAccounts, selectedOrgId).map((a) => normalizeAccountId(a.id || a.email)),
    );
  }, [hubFilter.accountId, selectedOrgId, connectedAccounts]);

  const handleSelectOrganization = (nextOrgId: 'all' | string) => {
    setHubFilter({ orgId: nextOrgId, accountId: 'all' });
    setWidgetTransitionTick((prev) => prev + 1);
  };

  const [activeTab, setActiveTab] = useState('');
  const [menuSearchActive, setMenuSearchActive] = useState(false);
  const [homePulse, setHomePulse] = useState(false);
  const homePulseTimeoutRef = useRef<number | null>(null);

  // Modular Home Layout Engine state (with width span + height in px)
  const [homeModules, setHomeModules] = useState<HomeModuleConfig[]>(() => {
    try {
      const saved = localStorage.getItem(HOME_MODULES_STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (
          Array.isArray(parsed) &&
          parsed.length === 4 &&
          parsed.every((m): m is HomeModuleConfig => typeof m === 'object' && m !== null && typeof (m as HomeModuleConfig).height === 'number')
        ) {
          return parsed;
        }
      }
    } catch {
      // Fallback to default layout
    }
    return DEFAULT_HOME_MODULES;
  });
  const [draggedModuleId, setDraggedModuleId] = useState<HomeModuleId | null>(null);
  const [dragOverModuleId, setDragOverModuleId] = useState<HomeModuleId | null>(null);
  const [resizingState, setResizingState] = useState<{
    id: HomeModuleId;
    mode: 'height' | 'width' | 'both';
    startX: number;
    startY: number;
    startHeight: number;
    startSpan: ModuleSpan;
    invertX?: boolean;
  } | null>(null);
  const homeGridRef = useRef<HTMLDivElement>(null);

  // Interactive Timeline & Extended Calendar states & Web Audio synthesis
  const [selectedAgendaDate, setSelectedAgendaDate] = useState<Date>(() => new Date());
  const [calendarViewMonth, setCalendarViewMonth] = useState<Date>(() => new Date());
  const [showMonthGrid, setShowMonthGrid] = useState<boolean>(true);
  const [newQuickEventTitle, setNewQuickEventTitle] = useState<string>('');
  const quickEventInputRef = useRef<HTMLInputElement>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [selectedAgendaHour, setSelectedAgendaHour] = useState<number | null>(null);
  const [agendaSoundEnabled, setAgendaSoundEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('workspace_agenda_sound');
    return saved !== null ? saved === 'true' : true;
  });
  const audioCtxRef = useRef<AudioContext | null>(null);

  const playAgendaSound = (kind: 'tick' | 'select' | 'action', forcePlay = false) => {
    if (!agendaSoundEnabled && !forcePlay) return;
    if (typeof window === 'undefined') return;
    try {
      const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContextClass();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      const now = ctx.currentTime;

      if (kind === 'tick') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.exponentialRampToValueAtTime(440, now + 0.045);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.05);
      } else if (kind === 'select') {
        const freqs = [587.33, 880]; // D5 + A5 warm interval
        freqs.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = idx === 0 ? 'sine' : 'triangle';
          osc.frequency.setValueAtTime(f, now + idx * 0.025);
          gain.gain.setValueAtTime(0.001, now + idx * 0.025);
          gain.gain.linearRampToValueAtTime(idx === 0 ? 0.07 : 0.045, now + idx * 0.025 + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0008, now + idx * 0.025 + 0.22);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.025);
          osc.stop(now + idx * 0.025 + 0.24);
        });
      } else if (kind === 'action') {
        const notes = [523.25, 659.25, 1046.5]; // C5 -> E5 -> C6 chime
        notes.forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          const startAt = now + idx * 0.055;
          osc.frequency.setValueAtTime(f, startAt);
          gain.gain.setValueAtTime(0.001, startAt);
          gain.gain.linearRampToValueAtTime(0.075, startAt + 0.015);
          gain.gain.exponentialRampToValueAtTime(0.0008, startAt + 0.32);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(startAt);
          osc.stop(startAt + 0.34);
        });
      }
    } catch {
      // Ignore audio autoplay errors if blocked by browser policy
    }
  };

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('workspace_theme');
    return saved === 'dark';
  });
  const [isThemeTransitioning, setIsThemeTransitioning] = useState(false);
  const themeTransitionTimeoutRef = useRef<number | null>(null);
  const [auroraSettings, setAuroraSettings] = useState({ colorStops: ["#4285F4", "#34A853", "#EA4335"], speed: 0.5 });
  const [showAurora, setShowAurora] = useState<boolean>(() => {
    const saved = localStorage.getItem('workspace_show_aurora');
    return saved !== null ? saved === 'true' : true;
  });
  const [nickname, setNickname] = useState<string>(() => {
    const saved = localStorage.getItem('workspace_nickname');
    return saved && saved !== 'Dev' ? saved : '';
  });
  const [toasts, setToasts] = useState<{id: number, message: string}[]>([]);
  
  const [showNotifications, setShowNotifications] = useState(false);
  const [notifications, setNotifications] = useState<{id: number, title: string, text: string, time: string, read: boolean}[]>([]);

  const [showAppLauncher, setShowAppLauncher] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [dockAppIds, setDockAppIds] = useState<string[]>(() => loadDockAppIds());
  const [showDockCustomizer, setShowDockCustomizer] = useState(false);
  const [draggedDockId, setDraggedDockId] = useState<string | null>(null);
  const launcherRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const notificationRef = useRef<HTMLDivElement>(null);
  const dockCustomizerRef = useRef<HTMLDivElement>(null);

  const notifiedEventsRef = useRef<Set<string>>(new Set());

  const chatContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    bridge.getInitialData()
      .then((res) => {
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        console.error("Failed to load dashboard data", err);
        setLoading(false);
      });

    const unsubscribe = subscribeAuth(async (firebaseUser, accessToken) => {
      try {
        if (firebaseUser) {
          const switchedFrom = cloudUserRef.current?.uid;
          if (switchedFrom && !switchedFrom.startsWith('byok:') && switchedFrom !== firebaseUser.uid) {
            bridge.clearWorkspaceSessionData();
            clearHubStorage();
            setConnectedAccounts([]);
            setData(await bridge.getInitialData());
          }
          const displayName = firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Usuário';
          const storedAccounts = bridge.getConnectedAccounts({ provider: 'google' });
          const matchedStored = firebaseUser.email
            ? storedAccounts.find((a) => normalizeAccountId(a.email) === normalizeAccountId(firebaseUser.email || ''))
            : undefined;
          let photoUrl = extractFirebaseUserPhotoUrl(firebaseUser);
          if (!photoUrl && accessToken) {
            photoUrl = (await fetchGoogleProfilePhoto(accessToken)) ?? undefined;
          }
          const profile: CloudUserProfile = {
            uid: firebaseUser.uid,
            name: displayName,
            email: firebaseUser.email || '',
            avatar: resolvePreferredAvatar([photoUrl, matchedStored?.avatar], displayName),
          };
          setCloudUser(profile);
          setLoginError('');
          setProfileAvatarFailed(false);
          setHasWorkspaceToken(Boolean(accessToken));
          if (accessToken) setWorkspaceTokenExpired(false);
          const hydrated = await bridge.hydrateFromCloud(profile);
          setData(hydrated);
        } else {
          const previousUser = cloudUserRef.current;
          const byokActive = hasActiveByokGoogleClientId();
          if (byokActive && previousUser?.uid?.startsWith('byok:')) {
            return;
          }
          if (byokActive && !previousUser && accessToken) {
            const accounts = bridge.getConnectedAccounts({ provider: 'google' });
            const defaultId = bridge.getDefaultAccountId();
            const account =
              accounts.find((a) => a.id === defaultId) ?? accounts.find((a) => a.status === 'connected');
            if (account) {
              const profile: CloudUserProfile = {
                uid: `byok:${account.id}`,
                name: account.name,
                email: account.email,
                avatar: resolvePreferredAvatar([account.avatar], account.name),
              };
              setCloudUser(profile);
              setHasWorkspaceToken(true);
              setData(await bridge.hydrateFromCloud(profile));
              return;
            }
          }
          setCloudUser(null);
          setProfileAvatarFailed(false);
          setHasWorkspaceToken(false);
          setWorkspaceTokenExpired(false);
          bridge.setCloudUser(null);
          if (previousUser && !previousUser.uid.startsWith('byok:')) {
            bridge.clearWorkspaceSessionData();
            clearHubStorage();
            setConnectedAccounts([]);
            setData(await bridge.getInitialData());
          }
        }
      } finally {
        setAuthResolved(true);
      }
    });
    const unsubscribeExpiry = subscribeTokenExpiry((expired) => {
      setWorkspaceTokenExpired(expired);
      if (expired) {
        setHasWorkspaceToken(hasWorkspaceAccessToken());
      }
    });
    const unsubscribeAccounts = bridge.subscribeConnectedAccounts((googleAccounts) => {
      setConnectedAccounts(googleAccounts);
      const hasAny = hasWorkspaceAccessToken();
      setHasWorkspaceToken(hasAny);
      if (hasAny) {
        setWorkspaceTokenExpired(false);
        // If a child app connected a Google account while in guest mode, exit guest bypass cleanly.
        const activeAccount = googleAccounts.find((a) => a.status === 'connected');
        if (activeAccount && !cloudUserRef.current) {
          const displayName = activeAccount.name || activeAccount.email.split('@')[0] || 'Usuário';
          setCloudUser({
            uid: activeAccount.externalId || `byok:${activeAccount.id}`,
            name: displayName,
            email: activeAccount.email,
            avatar: resolvePreferredAvatar([activeAccount.avatar], displayName),
          });
          setGuestBypass(false);
          try {
            window.sessionStorage.removeItem('google_os_guest_session_v1');
          } catch {
            // ignore storage errors
          }
        }
      }
    }, { provider: 'google' });
    return () => {
      unsubscribe();
      unsubscribeExpiry();
      unsubscribeAccounts();
    };
  }, []);

  useEffect(() => {
    if (!hasWorkspaceToken) return;
    let cancelled = false;
    const timer = setInterval(() => {
      if (!isWorkspaceTokenExpired()) return;
      void ensureFreshWorkspaceTokens().then((stillValid) => {
        if (cancelled) return;
        if (stillValid) {
          setHasWorkspaceToken(true);
          setWorkspaceTokenExpired(false);
        } else {
          setHasWorkspaceToken(false);
          setWorkspaceTokenExpired(true);
        }
      });
    }, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [hasWorkspaceToken]);

  const handleContinueWithoutAccount = () => {
    setGuestBypass(true);
    setLoginError('');
    try {
      window.sessionStorage.setItem('google_os_guest_session_v1', 'true');
    } catch {
      // ignore storage errors
    }
  };

  const handleReturnToLogin = () => {
    setGuestBypass(false);
    setShowProfileMenu(false);
    setActiveApp(null);
    try {
      window.sessionStorage.removeItem('google_os_guest_session_v1');
    } catch {
      // ignore storage errors
    }
  };

  const handleGoogleSignIn = async () => {
    // If a primary Firebase user is already signed in (and not in BYOK mode), add/reconnect an account
    // instead of overwriting cloudUser with a secondary account's identity.
    if (auth.currentUser && !hasActiveByokGoogleClientId()) {
      await handleAddGoogleAccount();
      return;
    }
    setAuthBusy(true);
    setLoginError('');
    try {
      const { user, accessToken, account, warning } = await signInWithGoogle();
      const displayName = user.displayName || user.email?.split('@')[0] || 'Usuário';
      let photoUrl = extractFirebaseUserPhotoUrl(user);
      if (!photoUrl && account && isPhotoUrl(account.avatar)) {
        photoUrl = account.avatar;
      }
      if (!photoUrl && accessToken) {
        photoUrl = (await fetchGoogleProfilePhoto(accessToken)) ?? undefined;
      }
      const profile: CloudUserProfile = {
        uid: user.uid,
        name: displayName,
        email: user.email || '',
        avatar: resolvePreferredAvatar([photoUrl, account?.avatar], displayName),
      };
      setCloudUser(profile);
      setGuestBypass(false);
      setPersistencePromptDismissed(false);
      try {
        window.sessionStorage.removeItem('google_os_guest_session_v1');
      } catch {
        // ignore storage errors
      }
      setProfileAvatarFailed(false);
      setHasWorkspaceToken(Boolean(accessToken));
      if (accessToken) setWorkspaceTokenExpired(false);
      const hydrated = await bridge.hydrateFromCloud(profile);
      setData(hydrated);
      addToast(
        warning
          ? warning
          : accessToken
            ? `Conta Google conectada (${user.email}). Dados sincronizados direto no seu navegador.`
            : `Conectado como ${user.displayName || user.email}.`,
      );
      setShowProfileMenu(false);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const message = err instanceof Error ? err.message : '';
      let resolvedError = 'Não foi possível conectar sua conta Google agora. Tente novamente.';
      if (code === 'auth/popup-blocked') {
        resolvedError = 'O navegador bloqueou a janela de login do Google. Libere pop-ups para este endereço e tente novamente.';
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        resolvedError = 'Login do Google cancelado antes da conclusão.';
      } else if (code.startsWith('auth/')) {
        resolvedError = formatGoogleAuthError(err);
      } else if (message) {
        resolvedError = message;
      }
      setLoginError(resolvedError);
      addToast(resolvedError);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSyncGoogleWorkspace = async () => {
    if (!cloudUser) return;
    setAuthBusy(true);
    try {
      const hydrated = await bridge.hydrateFromCloud(cloudUser);
      setData(hydrated);
      addToast('Dados sincronizados diretamente com sua conta Google.');
    } catch {
      addToast('Não foi possível sincronizar agora. Verifique sua conexão.');
    } finally {
      setAuthBusy(false);
    }
  };

  const confirmLocalDataLoss = async (options: {
    title: string;
    intro: string;
    confirmLabel: string;
    onlyIfAtRisk?: boolean;
  }): Promise<boolean> => {
    const pending = bridge.countPendingSends();
    if (options.onlyIfAtRisk && pending === 0) {
      const local = await bridge.getInitialData();
      const hasLocalWork =
        Boolean(local.notes?.length) || local.emails.some((e) => e.folder === 'drafts' && e.localPendingSync);
      if (!hasLocalWork) return true;
    }
    const warning =
      pending === 0
        ? ''
        : pending === 1
          ? ' 1 e-mail agendado ou na caixa de saída não será enviado.'
          : ` ${pending} e-mails agendados ou na caixa de saída não serão enviados.`;
    return confirmWorkspaceAction({
      title: options.title,
      description: `${options.intro} Serão apagados deste dispositivo as notas, os rascunhos não sincronizados, os e-mails agendados e a caixa de saída.${warning}`,
      confirmLabel: options.confirmLabel,
      danger: true,
    });
  };

  const handleGoogleSignOut = async (options?: { alwaysAsk?: boolean }) => {
    const confirmed = await confirmLocalDataLoss({
      title: 'Sair de todas as contas?',
      intro: 'A sessão será encerrada.',
      confirmLabel: 'Sair',
      onlyIfAtRisk: !options?.alwaysAsk,
    });
    if (confirmed) await signOutNow();
  };

  const signOutNow = async () => {
    setAuthBusy(true);
    try {
      await signOutGoogle();
      try {
        window.sessionStorage.removeItem('google_os_guest_session_v1');
      } catch {
        // ignore storage errors
      }
      bridge.clearWorkspaceSessionData();
      clearHubStorage();
      await clearOfflineCache().catch(() => {});
      // A full reload stops in-flight syncs from writing the previous user's data back.
      window.location.reload();
    } catch {
      addToast('Não foi possível encerrar a sessão agora.');
    } finally {
      setAuthBusy(false);
    }
  };

  // Alerta de eventos que começam em até 15 minutos (herdado do Workspace Hub)
  useEffect(() => {
    if (!data?.events?.length) return;
    const checkUpcomingEvents = () => {
        const now = Date.now();
        data.events.forEach((ev: CalendarEvent) => {
            if (notifiedEventsRef.current.has(ev.id)) return;
            const start = new Date(ev.start).getTime();
            const diffMins = Math.floor((start - now) / 60000);
            if (diffMins >= 0 && diffMins <= 15) {
                notifiedEventsRef.current.add(ev.id);
                addToast(`O evento "${ev.title}" começa em ${diffMins <= 0 ? 'instantes' : `${diffMins} min`}.`);
            }
        });
    };
    checkUpcomingEvents();
    const intervalId = setInterval(checkUpcomingEvents, 60000);
    return () => clearInterval(intervalId);
  }, [data?.events]);

  const toastSeqRef = useRef(0);
  const toastTimersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    return () => {
      if (themeTransitionTimeoutRef.current) {
        window.clearTimeout(themeTransitionTimeoutRef.current);
      }
      if (homePulseTimeoutRef.current) {
        window.clearTimeout(homePulseTimeoutRef.current);
      }
      toastTimersRef.current.forEach((timerId) => window.clearTimeout(timerId));
      toastTimersRef.current.clear();
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        void audioCtxRef.current.close();
      }
    };
  }, []);

  const addToast = (message: string) => {
      toastSeqRef.current += 1;
      const id = Date.now() * 1000 + toastSeqRef.current;
      setToasts(prev => [...prev, { id, message }]);
      const timerId = window.setTimeout(() => {
          toastTimersRef.current.delete(timerId);
          setToasts(prev => prev.filter(t => t.id !== id));
      }, 4000);
      toastTimersRef.current.add(timerId);
      setNotifications(prev => [{ id, title: 'Sistema', text: message, time: 'Agora', read: false }, ...prev].slice(0, 50));
  };

  const syncSkip = new Set<SyncChannel>(
    activeApp && (activeApp.type === 'mail' || activeApp.type === 'chat' || activeApp.type === 'tasks')
      ? [activeApp.type]
      : [],
  );
  const syncReady = useBackgroundSync({
    enabled: Boolean(cloudUser) && hasWorkspaceToken,
    skip: syncSkip,
    onData: (patch) => setData((prev) => (prev ? { ...prev, ...patch } : prev)),
  });

  const chatPrefsRaw = readChatPrefsRaw();
  const mutedChatIds = useMemo(() => parseMutedChatIds(chatPrefsRaw), [chatPrefsRaw]);
  const activityFeed = useMemo(
    () =>
      buildActivityFeed(
        { emails: data?.emails, chatSpaces: data?.chatSpaces, events: data?.events, tasks: data?.tasks, mutedChatIds },
        connectedAccounts,
      ),
    [data?.emails, data?.chatSpaces, data?.events, data?.tasks, mutedChatIds, connectedAccounts],
  );
  const badges = useMemo(() => countBadges(activityFeed), [activityFeed]);

  useEffect(() => {
    publishAccountBadges(badges.byAccount);
    document.title = badges.total > 0 ? `(${badges.total}) Google OS` : 'Google OS';
  }, [badges]);

  const openFromHub = (type: string, payload?: AppOpenPayload, target?: InitialTarget) => {
    openSeqRef.current += 1;
    openApp(type, payload, target, openSeqRef.current);
  };

  const openNotification = (entry: NotificationEntry) => {
    setShowNotifications(false);
    void openTarget({ kind: entry.kind, id: entry.refId, accountId: entry.accountId }, openFromHub);
  };

  const notificationsApi = useNotifications(
    activityFeed,
    cloudUser ? connectedAccounts.map((a) => normalizeAccountId(a.id || a.email)) : [],
    syncReady,
    openNotification,
  );

  const canUsePalette = Boolean(cloudUser) || guestBypass;
  const activeAppType = activeApp?.type;
  useEffect(() => {
    if (!canUsePalette) return;
    const onKeyDown = (e: KeyboardEvent) => {
      // Docs and rich text fields use Ctrl+K to insert links.
      if (!isPaletteShortcut(e) || activeAppType === 'doc' || (e.target as HTMLElement | null)?.isContentEditable) return;
      e.preventDefault();
      setShowPalette(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canUsePalette, activeAppType]);

  const startCreate = (mode: QuickCreateMode, accountId?: string, email?: string) => {
    if ((mode === 'mail' || mode === 'chat') && connectedAccounts.length === 0) {
      addToast('Conecte uma conta Google.');
      return;
    }
    setQuickCreate({
      mode,
      accountId: accountId || (hubFilter.accountId !== 'all' ? hubFilter.accountId : undefined),
      email,
    });
  };

  const updateTasks = (newTasks: TaskItem[]) => {
      setData(prev => prev ? { ...prev, tasks: newTasks } : null);
  };

  const updateTaskLists = (newLists: TaskList[]) => {
      setData(prev => prev ? { ...prev, taskLists: newLists } : null);
  };

  const updateEmails = (newEmails: EmailItem[]) => {
      setData(prev => prev ? { ...prev, emails: newEmails } : null);
  };

  const updateChatSpaces = (newSpaces: ChatSpace[]) => {
      setData(prev => prev ? { ...prev, chatSpaces: newSpaces } : null);
  };

  const refreshDashboardData = async () => {
      const fresh = await bridge.getInitialData();
      setData(fresh);
      setConnectedAccounts(bridge.getConnectedAccounts({ provider: 'google' }));
  };

  const handleAddGoogleAccount = async (loginHint?: string) => {
      setAuthBusy(true);
      try {
          const res = await bridge.addGoogleAccount(loginHint);
          setGuestBypass(false);
          try {
              window.sessionStorage.removeItem('google_os_guest_session_v1');
          } catch {
              // ignore storage errors
          }
          let fresh: DashboardData;
          if (!cloudUser && res.account?.email) {
              const displayName = res.account.name || res.account.email.split('@')[0] || 'Usuário';
              const profile: CloudUserProfile = {
                  uid: res.account.externalId || `byok:${res.account.id}`,
                  name: displayName,
                  email: res.account.email,
                  avatar: resolvePreferredAvatar([res.account.avatar], displayName),
              };
              setCloudUser(profile);
              setProfileAvatarFailed(false);
              fresh = await bridge.hydrateFromCloud(profile);
          } else {
              fresh = await bridge.getInitialData();
          }
          setData(fresh);
          setConnectedAccounts(bridge.getConnectedAccounts({ provider: 'google' }));
          const tokenNow = hasWorkspaceAccessToken();
          setHasWorkspaceToken(tokenNow);
          if (tokenNow) setWorkspaceTokenExpired(false);
          const email = res.account?.email;
          if (res.warning) {
              addToast(res.warning);
          } else if (loginHint && email && normalizeAccountId(email) !== normalizeAccountId(loginHint)) {
              addToast(`Você entrou com ${email}. A conta ${loginHint} continua desconectada.`);
          } else {
              addToast(
                  email
                      ? `Conta ${email} adicionada e sincronizada.`
                      : 'Conta Google adicionada com sucesso.',
              );
          }
      } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          const code = (err as { code?: string })?.code;
          if (code !== 'auth/popup-closed-by-user' && msg && !msg.toLowerCase().includes('popup-closed')) {
              addToast(code?.startsWith('auth/') ? formatGoogleAuthError(err) : msg);
          }
      } finally {
          setAuthBusy(false);
      }
  };

  const handleRemoveGoogleAccount = async (accountId: string) => {
      try {
          const isLast = bridge
              .getConnectedAccounts({ provider: 'google' })
              .every((a) => a.id === normalizeAccountId(accountId));
          if (isLast) {
              const confirmed = await confirmLocalDataLoss({
                  title: 'Remover a última conta?',
                  intro: 'Esta é a única conta conectada, então removê-la encerra a sessão.',
                  confirmLabel: 'Remover e sair',
              });
              if (!confirmed) return;
          }
          await bridge.disconnectAccount(accountId);
          if (isLast) {
              await waitForPendingAccountRemovals();
              await signOutNow();
              return;
          }
          await refreshDashboardData();
          addToast('Conta Google removida da visão unificada.');
      } catch {
          addToast('Não foi possível remover a conta agora.');
      }
  };

  const reloadEvents = async () => {
      const events = await bridge.getAllEvents();
      setData(prev => prev ? { ...prev, events } : null);
  };

  const updateNotes = (newNotes: NoteItem[]) => {
      setData(prev => prev ? { ...prev, notes: newNotes } : null);
      bridge.saveAllNotes(newNotes);
  };

  const updateEvents = (newEvents: CalendarEvent[]) => {
      setData(prev => prev ? { ...prev, events: newEvents } : null);
      bridge.saveAllEvents(newEvents);
  };

  const closeActiveApp = () => {
      setActiveApp(null);
      setActiveTab('');
      bridge.getInitialData()
          .then((fresh) => setData(fresh))
          .catch(() => {});
  };

  const handleAddPostItNote = async (title: string, content: string, color: string) => {
      if ((!title.trim() && !content.trim()) || !data) return;
      const newNote = {
          id: Date.now(),
          title: title.trim() || 'Lembrete Rápido',
          content: content.trim(),
          color,
          pinned: true,
          date: new Date().toISOString()
      };
      updateNotes([newNote, ...(data.notes || [])]);
      await bridge.addNote(newNote);
      addToast('Post-it colado no mural.');
  };

  const ALLOWED_SPANS: ModuleSpan[] = [3, 4, 5, 6, 7, 8, 9, 12];

  const snapToAllowedSpan = (rawCols: number, minCol = 3, maxCol = 12): ModuleSpan => {
      const clamped = Math.max(minCol, Math.min(maxCol, rawCols));
      return ALLOWED_SPANS.reduce((prev, curr) =>
          Math.abs(curr - clamped) < Math.abs(prev - clamped) ? curr : prev
      );
  };

  useEffect(() => {
      if (!resizingState) return;
      let rafId = 0;
      let latestX = resizingState.startX;
      let latestY = resizingState.startY;

      const applyResize = () => {
          rafId = 0;
          const dx = (latestX - resizingState.startX) * (resizingState.invertX ? -1 : 1);
          const dy = latestY - resizingState.startY;
          const containerWidth = homeGridRef.current?.clientWidth || 1100;

          setHomeModules((prev) => {
              const agendaMod = prev.find((m) => m.id === 'agenda');
              const isAgendaDocked = Boolean(agendaMod?.dockRight);
              const leftAreaRatio = isAgendaDocked && resizingState.id !== 'agenda'
                  ? (12 - (agendaMod?.span || 4)) / 12
                  : 1;
              const effectiveGridWidth = containerWidth * leftAreaRatio;
              const colWidthPx = Math.max(50, effectiveGridWidth / 12);

              let computedSpanForTarget: ModuleSpan | null = null;
              let changed = false;

              const updated = prev.map((m) => {
                  if (m.id !== resizingState.id) return m;
                  let nextHeight = m.height;
                  let nextSpan = m.span;

                  if (resizingState.mode === 'height' || resizingState.mode === 'both') {
                      const minH = m.id === 'agenda' ? 360 : 250;
                      const maxH = m.id === 'agenda' ? 920 : 820;
                      nextHeight = Math.round(Math.max(minH, Math.min(maxH, resizingState.startHeight + dy)));
                  }

                  if (resizingState.mode === 'width' || resizingState.mode === 'both') {
                      const deltaCols = dx / colWidthPx;
                      if (m.id === 'agenda' && m.dockRight) {
                          nextSpan = snapToAllowedSpan(resizingState.startSpan + deltaCols, 3, 8);
                      } else {
                          nextSpan = snapToAllowedSpan(resizingState.startSpan + deltaCols, 3, 12);
                      }
                      computedSpanForTarget = nextSpan;
                  }

                  if (nextHeight !== m.height || nextSpan !== m.span) {
                      changed = true;
                      return { ...m, height: nextHeight, span: nextSpan };
                  }
                  return m;
              });

              if (!changed) return prev;

              if (
                  computedSpanForTarget !== null &&
                  (resizingState.id === 'tasks' || resizingState.id === 'inbox')
              ) {
                  const siblingId: HomeModuleId = resizingState.id === 'tasks' ? 'inbox' : 'tasks';
                  const targetSpan: ModuleSpan = computedSpanForTarget;
                  return updated.map((m) => {
                      if (m.id !== siblingId) return m;
                      const nextSiblingSpan: ModuleSpan =
                          targetSpan === 12 ? 12 : (Math.max(3, Math.min(9, 12 - targetSpan)) as ModuleSpan);
                      return m.span === nextSiblingSpan ? m : { ...m, span: nextSiblingSpan };
                  });
              }

              return updated;
          });
      };

      const handlePointerMove = (e: PointerEvent) => {
          latestX = e.clientX;
          latestY = e.clientY;
          if (!rafId) rafId = requestAnimationFrame(applyResize);
      };

      const handlePointerUp = () => {
          if (rafId) {
              cancelAnimationFrame(rafId);
              rafId = 0;
          }
          setHomeModules((curr) => {
              localStorage.setItem(HOME_MODULES_STORAGE_KEY, JSON.stringify(curr));
              return curr;
          });
          setResizingState(null);
      };

      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      window.addEventListener('pointerup', handlePointerUp);
      return () => {
          if (rafId) cancelAnimationFrame(rafId);
          window.removeEventListener('pointermove', handlePointerMove);
          window.removeEventListener('pointerup', handlePointerUp);
      };
  }, [resizingState]);

  const handleStartResize = (
      e: React.PointerEvent,
      mod: HomeModuleConfig,
      mode: 'height' | 'width' | 'both',
      invertX = false
  ) => {
      e.preventDefault();
      e.stopPropagation();
      playAgendaSound('tick');
      setResizingState({
          id: mod.id,
          mode,
          startX: e.clientX,
          startY: e.clientY,
          startHeight: mod.height,
          startSpan: mod.span,
          invertX
      });
  };

  const handleCycleModuleSpan = (moduleId: HomeModuleId) => {
      playAgendaSound('tick');
      setHomeModules((prev) => {
          const next = prev.map((m) => {
              if (m.id !== moduleId) return m;
              if (m.id === 'agenda' && m.dockRight) {
                  const nextAgendaSpan: ModuleSpan = m.span === 3 ? 4 : m.span === 4 ? 5 : m.span === 5 ? 6 : 3;
                  return { ...m, span: nextAgendaSpan };
              }
              const nextSpan: ModuleSpan = m.span === 4 ? 6 : m.span === 6 ? 8 : m.span === 8 ? 12 : 4;
              return { ...m, span: nextSpan };
          });
          localStorage.setItem(HOME_MODULES_STORAGE_KEY, JSON.stringify(next));
          return next;
      });
  };

  const handleToggleAgendaDockRight = () => {
      playAgendaSound('select');
      setHomeModules((prev) => {
          const next = prev.map((m) => {
              if (m.id !== 'agenda') return m;
              const nextDock = !m.dockRight;
              return {
                  ...m,
                  dockRight: nextDock,
                  span: (nextDock ? 4 : 6) as ModuleSpan,
                  height: nextDock ? 760 : 440
              };
          });
          localStorage.setItem(HOME_MODULES_STORAGE_KEY, JSON.stringify(next));
          return next;
      });
  };

  const handleQuickAddAgendaEvent = async () => {
      const title = newQuickEventTitle.trim();
      if (!title || !data) return;
      playAgendaSound('action');
      const start = new Date(selectedAgendaDate);
      const targetHour = selectedAgendaHour !== null ? selectedAgendaHour : 15;
      start.setHours(targetHour, 0, 0, 0);
      const end = new Date(start.getTime() + 45 * 60000);
      try {
          const res = await bridge.createCalendarEvent({
              title,
              start: start.toISOString(),
              end: end.toISOString(),
              color: '#3B82F6',
              accountId: hubFilter.accountId !== 'all'
                  ? hubFilter.accountId
                  : selectedOrgId === 'all'
                      ? undefined
                      : filterAccountsByOrganization(connectedAccounts, selectedOrgId)[0]?.id,
          });
          if (!res.success) return;
          await reloadEvents();
          setSelectedEventId(res.id || null);
          setNewQuickEventTitle('');
          addToast(`Compromisso agendado às ${String(targetHour).padStart(2, '0')}:00.`);
      } catch (err) {
          addToast(err instanceof Error ? err.message : 'Não foi possível criar o evento.');
      }
  };

  const handleResetHomeModules = () => {
      playAgendaSound('action');
      setHomeModules(DEFAULT_HOME_MODULES);
      localStorage.setItem(HOME_MODULES_STORAGE_KEY, JSON.stringify(DEFAULT_HOME_MODULES));
      addToast('Layout modular da Home restaurado.');
  };

  const handleModuleDrop = (sourceId: HomeModuleId, targetId: HomeModuleId) => {
      if (!sourceId || !targetId || sourceId === targetId) {
          setDraggedModuleId(null);
          setDragOverModuleId(null);
          return;
      }
      playAgendaSound('select');
      setHomeModules((prev) => {
          const next = prev.map((m) => ({ ...m }));
          const fromIdx = next.findIndex((m) => m.id === sourceId);
          const toIdx = next.findIndex((m) => m.id === targetId);
          if (fromIdx === -1 || toIdx === -1) return prev;

          const fromMod = next[fromIdx];
          const toMod = next[toIdx];

          // If one of the modules is docked on the right, swap their dockRight, span, and height so they cleanly trade places
          if (Boolean(fromMod.dockRight) !== Boolean(toMod.dockRight)) {
              const tempDock = fromMod.dockRight;
              const tempSpan = fromMod.span;
              const tempHeight = fromMod.height;
              fromMod.dockRight = toMod.dockRight;
              fromMod.span = toMod.span;
              fromMod.height = toMod.height;
              toMod.dockRight = tempDock;
              toMod.span = tempSpan;
              toMod.height = tempHeight;
          }

          next[fromIdx] = toMod;
          next[toIdx] = fromMod;
          localStorage.setItem(HOME_MODULES_STORAGE_KEY, JSON.stringify(next));
          return next;
      });
      setDraggedModuleId(null);
      setDragOverModuleId(null);
  };

  // Pointer-based Module Drag & Swap listener (RAF-coalesced to prevent layout thrashing)
  useEffect(() => {
      if (!draggedModuleId) return;
      let rafId = 0;
      let lastClientX = 0;
      let lastClientY = 0;

      const hitTestHover = () => {
          rafId = 0;
          const el = document.elementFromPoint(lastClientX, lastClientY);
          const moduleWrapper = el?.closest('[data-home-module-id]') as HTMLElement | null;
          const hoveredId = (moduleWrapper?.getAttribute('data-home-module-id') as HomeModuleId | null) || null;
          const nextHover = hoveredId && hoveredId !== draggedModuleId ? hoveredId : null;
          setDragOverModuleId((prev) => (prev === nextHover ? prev : nextHover));
      };

      const handlePointerMove = (e: PointerEvent) => {
          lastClientX = e.clientX;
          lastClientY = e.clientY;
          if (!rafId) rafId = requestAnimationFrame(hitTestHover);
      };

      const handlePointerUp = (e: PointerEvent) => {
          if (rafId) {
              cancelAnimationFrame(rafId);
              rafId = 0;
          }
          const el = document.elementFromPoint(e.clientX, e.clientY);
          const moduleWrapper = el?.closest('[data-home-module-id]') as HTMLElement | null;
          const targetId = (moduleWrapper?.getAttribute('data-home-module-id') as HomeModuleId | null) || null;
          if (targetId && targetId !== draggedModuleId) {
              handleModuleDrop(draggedModuleId, targetId);
          } else {
              setDraggedModuleId(null);
              setDragOverModuleId(null);
          }
      };

      window.addEventListener('pointermove', handlePointerMove, { passive: true });
      window.addEventListener('pointerup', handlePointerUp);
      return () => {
          if (rafId) cancelAnimationFrame(rafId);
          window.removeEventListener('pointermove', handlePointerMove);
          window.removeEventListener('pointerup', handlePointerUp);
      };
  }, [draggedModuleId]);

  const handleDeletePostIt = async (noteId: number | string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (!data?.notes) return;
      updateNotes(data.notes.filter((n: NoteItem) => n.id !== noteId));
      await bridge.deleteNote(noteId);
  };

  const handleTogglePinPostIt = (noteId: number | string, e: React.MouseEvent) => {
      e.stopPropagation();
      if (!data?.notes) return;
      const updated = data.notes.map((n: NoteItem) =>
          n.id === noteId ? { ...n, pinned: !n.pinned } : n
      );
      updateNotes(updated);
  };

  const handleUpdatePostItNote = async (
      noteId: number | string,
      updates: { title?: string; content?: string; color?: string; checklist?: NoteItem['checklist'] },
  ) => {
      if (!data?.notes) return;
      let updatedItem: NoteItem | null = null;
      const updated = data.notes.map((n: NoteItem) => {
          if (n.id === noteId) {
              updatedItem = { ...n, ...updates };
              return updatedItem;
          }
          return n;
      });
      updateNotes(updated);
      if (updatedItem) {
          await bridge.updateNote(updatedItem);
      }
  };

  useEffect(() => {
      const handleClickOutside = (event: MouseEvent) => {
          if (launcherRef.current && !launcherRef.current.contains(event.target as Node)) {
              setShowAppLauncher(false);
          }
          if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
              setShowProfileMenu(false);
          }
          if (notificationRef.current && !notificationRef.current.contains(event.target as Node)) {
              setShowNotifications(false);
          }
          if (dockCustomizerRef.current && !dockCustomizerRef.current.contains(event.target as Node)) {
              setShowDockCustomizer(false);
          }
      };
      const handleDockEscape = (event: KeyboardEvent) => {
          if (event.key === 'Escape') {
              setShowDockCustomizer(false);
          }
      };
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleDockEscape);
      return () => {
          document.removeEventListener('mousedown', handleClickOutside);
          document.removeEventListener('keydown', handleDockEscape);
      };
  }, []);

  useEffect(() => {
    if (aiMode && inputRef.current) {
      setTimeout(() => inputRef.current?.focus(), 500);
      setIsInputFocused(true);
    }
  }, [aiMode]);
  
  useEffect(() => {
    if (menuSearchActive && menuInputRef.current) {
        setTimeout(() => menuInputRef.current?.focus(), 100);
    }
  }, [menuSearchActive]);

  useEffect(() => {
    if (chatContainerRef.current) {
      chatContainerRef.current.scrollTo({ top: chatContainerRef.current.scrollHeight, behavior: 'smooth' });
    }
  }, [chatHistory, isTyping]);

  const handleCommandIntent = (text: string): boolean => {
      const lower = text.toLowerCase();
      if (lower.includes('abrir drive') || lower.includes('ir para o drive')) { openApp('drive'); setChatHistory(prev => [...prev, { role: 'assistant', text: 'Abrindo o Google Drive...' }]); return true; }
      if (lower.includes('criar documento') || lower.includes('novo doc')) { openApp('doc'); setChatHistory(prev => [...prev, { role: 'assistant', text: 'Criando um novo Documento Google...' }]); return true; }
      if (lower.includes('criar planilha') || lower.includes('nova planilha')) { openApp('sheet'); setChatHistory(prev => [...prev, { role: 'assistant', text: 'Criando uma nova Planilha...' }]); return true; }
      if (lower.includes('criar slide') || lower.includes('nova apresentação')) { openApp('slide'); setChatHistory(prev => [...prev, { role: 'assistant', text: 'Criando nova Apresentação...' }]); return true; }
      if (lower.includes('ver email') || lower.includes('abrir gmail')) { openApp('mail'); setChatHistory(prev => [...prev, { role: 'assistant', text: 'Abrindo sua Caixa de Entrada...' }]); return true; }
      if (lower.includes('minha agenda') || lower.includes('calendário')) { openApp('calendar'); setChatHistory(prev => [...prev, { role: 'assistant', text: 'Abrindo Google Agenda...' }]); return true; }
      if (lower.includes('nova tarefa') || lower.includes('criar tarefa')) { openApp('tasks'); setChatHistory(prev => [...prev, { role: 'assistant', text: 'Abrindo Tarefas...' }]); return true; }
      return false;
  };

  const handleSendMessage = async () => {
    if (!searchQuery.trim()) return;
    const text = searchQuery;
    
    setChatHistory(prev => [...prev, { role: 'user', text }]);
    setSearchQuery('');
    if (menuSearchActive) setMenuSearchActive(false);
    setAiMode(true);

    if (handleCommandIntent(text)) {
        return;
    }

    setIsTyping(true);
    try {
        const history = chatHistory.filter(m => m.text).slice(-20).map(({ role, text }) => ({ role, text }));
        setChatHistory(prev => [...prev, { role: 'assistant', text: '' }]);
        const { text: responseText, sources } = await askGemini({ task: 'chat', prompt: text, history });
        setChatHistory(prev => {
            const newHistory = [...prev];
            const lastMsgIndex = newHistory.length - 1;
            if (lastMsgIndex >= 0 && newHistory[lastMsgIndex].role === 'assistant') {
                newHistory[lastMsgIndex] = { ...newHistory[lastMsgIndex], text: responseText, sources: sources };
            }
            return newHistory;
        });
    } catch (error) {
        const text = error instanceof GeminiUnavailableError
            ? "Configure sua IA local (Ollama/LM Studio) ou sua chave Gemini em Configurações → IA e Offline."
            : "Desculpe, não consegui processar sua solicitação no momento.";
        setChatHistory(prev => [...prev.filter(m => m.text), { role: 'assistant', text }]);
    } finally {
        setIsTyping(false);
    }
  };

  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return 'Bom dia';
    if (hour >= 12 && hour < 18) return 'Boa tarde';
    return 'Boa noite';
  };

  const openApp = (type: string, fileData?: AppOpenPayload, target?: InitialTarget, nonce?: number) => {
    setAiMode(false);
    setActiveApp({ type, data: fileData, target, nonce });
    setActiveTab(type);
    setShowAppLauncher(false);
  };

  const toggleSearch = () => {
    setActiveTab('search');
    setMenuSearchActive(true);
  };

  const handleToggleTheme = () => {
    if (themeTransitionTimeoutRef.current) {
      window.clearTimeout(themeTransitionTimeoutRef.current);
    }
    setIsThemeTransitioning(true);
    setDarkMode(prev => {
      const next = !prev;
      localStorage.setItem('workspace_theme', next ? 'dark' : 'light');
      return next;
    });
    themeTransitionTimeoutRef.current = window.setTimeout(() => {
      setIsThemeTransitioning(false);
    }, 520);
  };

  useEffect(() => {
    if (!cloudUser && !hasWorkspaceToken) return;
    const flush = async () => {
      try {
        const sent = await bridge.flushScheduledEmails();
        const emails = await bridge.getEmails();
        setData((prev) => (prev ? { ...prev, emails } : prev));
        if (sent > 0) {
          addToast(sent === 1 ? '1 e-mail agendado foi enviado.' : `${sent} e-mails agendados foram enviados.`);
        }
      } catch {
        // Failures are recorded on each scheduled item.
      }
    };
    void flush();
    const timer = window.setInterval(() => void flush(), 60_000);
    return () => window.clearInterval(timer);
  }, [cloudUser, hasWorkspaceToken]);

  if (loading || !data) {
    return <GoogleLoader darkMode={darkMode} />;
  }

  const updateDockAppIds = (nextIds: string[]) => {
      const saved = saveDockAppIds(nextIds);
      setDockAppIds(saved);
      bridge.persistCloudPreference(DOCK_STORAGE_KEY, saved);
  };

  const dockCatalogApps = [
    { id: 'calendar', label: "Agenda", icon: <GoogleIcons.Calendar className="w-6 h-6 glass-icon-svg" />, color: '#1A73E8' },
    { id: 'mail', label: "Gmail", icon: <GoogleIcons.Gmail className="w-6 h-6 glass-icon-svg" />, color: '#EA4335' },
    { id: 'chat', label: "Chat", icon: <GoogleIcons.Chat className="w-6 h-6 glass-icon-svg" />, color: '#00AC47' },
    { id: 'drive', label: "Drive", icon: <GoogleIcons.Drive className="w-6 h-6 glass-icon-svg" />, color: '#0F9D58' },
    { id: 'meet', label: "Meet", icon: <GoogleIcons.Meet className="w-6 h-6 glass-icon-svg" />, color: '#00832D' },
    { id: 'keep', label: "Keep", icon: <GoogleIcons.Keep className="w-6 h-6 glass-icon-svg" />, color: '#FBBC04' },
    { id: 'tasks', label: "Tarefas", icon: <GoogleIcons.Tasks className="w-6 h-6 glass-icon-svg" />, color: '#1A73E8' },
    { id: 'doc', label: "Docs", icon: <GoogleIcons.Docs className="w-6 h-6 glass-icon-svg" />, color: '#4285F4' },
    { id: 'sheet', label: "Sheets", icon: <GoogleIcons.Sheets className="w-6 h-6 glass-icon-svg" />, color: '#0F9D58' },
    { id: 'slide', label: "Slides", icon: <GoogleIcons.Slides className="w-6 h-6 glass-icon-svg" />, color: '#FBBC04' },
    { id: 'forms', label: "Forms", icon: <GoogleIcons.Forms className="w-6 h-6 glass-icon-svg" />, color: '#7248B9' },
    { id: 'unified', label: "Central", icon: <GoogleIcons.UnifiedHub className="w-6 h-6 glass-icon-svg" />, color: '#1A73E8' },
    { id: 'search', label: "Pesquisar", icon: <span className="w-7 h-7 rounded-full flex items-center justify-center bg-[#4285F4]/12 text-[#1A73E8] dark:text-[#8AB4F8]"><Search className="w-4 h-4" strokeWidth={2.2} /></span>, color: '#4285F4' },
    { id: 'security', label: "Segurança", icon: <GoogleIcons.Security className="w-6 h-6 glass-icon-svg" />, color: '#34A853' },
    { id: 'permissions', label: "Permissões", icon: <GoogleIcons.Contacts className="w-6 h-6 glass-icon-svg" />, color: '#1A73E8' },
    { id: 'settings', label: "Configurações", icon: <GoogleIcons.Settings className="w-6 h-6 glass-icon-svg" />, color: '#5F6368' },
  ];

  const dockCatalogMap = new Map(dockCatalogApps.map((item) => [item.id, item]));
  const pinnedDockApps = dockAppIds
    .map((id) => dockCatalogMap.get(id))
    .filter((item): item is (typeof dockCatalogApps)[number] => Boolean(item));

  const launcherApps = [
      { id: 'unified', label: 'Central', icon: <GoogleIcons.UnifiedHub className="w-8 h-8 glass-icon-svg"/> },
      { id: 'mail', label: 'Gmail', icon: <GoogleIcons.Gmail className="w-8 h-8 glass-icon-svg"/> },
      { id: 'calendar', label: 'Agenda', icon: <GoogleIcons.Calendar className="w-8 h-8 glass-icon-svg"/> },
      { id: 'chat', label: 'Chat', icon: <GoogleIcons.Chat className="w-8 h-8 glass-icon-svg"/> },
      { id: 'drive', label: 'Drive', icon: <GoogleIcons.Drive className="w-8 h-8 glass-icon-svg"/> },
      { id: 'meet', label: 'Meet', icon: <GoogleIcons.Meet className="w-8 h-8 glass-icon-svg"/> },
      { id: 'doc', label: 'Docs', icon: <GoogleIcons.Docs className="w-8 h-8 glass-icon-svg"/> },
      { id: 'sheet', label: 'Sheets', icon: <GoogleIcons.Sheets className="w-8 h-8 glass-icon-svg"/> },
      { id: 'slide', label: 'Slides', icon: <GoogleIcons.Slides className="w-8 h-8 glass-icon-svg"/> },
      { id: 'forms', label: 'Forms', icon: <GoogleIcons.Forms className="w-8 h-8 glass-icon-svg"/> },
      { id: 'tasks', label: 'Tarefas', icon: <GoogleIcons.Tasks className="w-8 h-8 glass-icon-svg"/> },
      { id: 'keep', label: 'Keep', icon: <GoogleIcons.Keep className="w-8 h-8 glass-icon-svg"/> },
      { id: 'search', label: 'Busca', icon: <GoogleIcons.Search className="w-8 h-8 glass-icon-svg"/> },
      { id: 'security', label: 'Segurança', icon: <GoogleIcons.Security className="w-8 h-8 glass-icon-svg"/> },
      { id: 'permissions', label: 'Permissões', icon: <GoogleIcons.Contacts className="w-8 h-8 glass-icon-svg"/> },
      { id: 'settings', label: 'Configurações', icon: <GoogleIcons.Settings className="w-8 h-8 glass-icon-svg"/> },
  ];

  const inSelectedAccount = (item: { accountId?: string; accountEmail?: string }) =>
    hubFilter.accountId === 'all' || normalizeAccountId(item.accountId || item.accountEmail) === hubFilter.accountId;

  const eventMeta = (ev: CalendarEvent) => {
    const calendar = (data.calendars || []).find((c) => c.id === ev.calendarId)?.name;
    const guestCount = ev.guests?.length || 0;
    return [
      ev.accountEmail,
      calendar !== ev.accountEmail ? calendar : '',
      ev.location,
      guestCount > 0 ? `${guestCount} ${guestCount === 1 ? 'convidado' : 'convidados'}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
  };

  const dockBadge = (appId: string) => {
    const count = badges.apps[appId] || 0;
    return count > 0 ? (
      <span
        data-testid={`dock-badge-${appId}`}
        className="absolute top-0 right-0 min-w-[16px] h-4 px-1 rounded-full bg-[#d93025] text-white text-[10px] font-semibold leading-4 text-center pointer-events-none"
      >
        {count > 99 ? '99+' : count}
        <span className="sr-only"> pendentes</span>
      </span>
    ) : null;
  };

  const filteredQuickCreateApps = filterLauncherAppsByOrganization(
      pinnedDockApps,
      selectedOrgId,
      organizations,
  );
  const transientActiveDockApp =
      activeTab && !filteredQuickCreateApps.some((a) => a.id === activeTab)
          ? dockCatalogMap.get(activeTab) ?? null
          : null;
  const filteredLauncherApps = filterLauncherAppsByOrganization(
      launcherApps,
      selectedOrgId,
      organizations,
  );

  const matchedProfileAccount = connectedAccounts.find(
      (acc) =>
          (cloudUser?.email &&
              normalizeAccountId(acc.email) === normalizeAccountId(cloudUser.email)) ||
          (data.user.email &&
              normalizeAccountId(acc.email) === normalizeAccountId(data.user.email)),
  );
  const preferredProfileAvatar = resolvePreferredAvatar(
      [cloudUser?.avatar, matchedProfileAccount?.avatar, data.user.avatar],
      data.user.name,
  );
  const activeProfileAvatarSrc = profileAvatarFailed
      ? makeInitialsAvatar(data.user.name)
      : preferredProfileAvatar;

  const isAppOpen = !!activeApp;
  const glassCard = "glass-surface rounded-3xl transition-all duration-300 flex flex-col justify-between";
  const glassInner = "glass-item transition-all duration-200";
  const textColor = darkMode ? "text-[#E3E3E3]" : "text-[#202124]";
  const subTextColor = darkMode ? "text-white/70" : "text-[#5f6368]";
  const cardHeaderBorder = darkMode ? "border-white/[0.08]" : "border-black/[0.06]";
  const cardIconBadge = "glass-item";

  return (
    <div className={`min-h-screen md:h-screen font-sans overflow-x-hidden md:overflow-hidden relative transition-colors duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${isThemeTransitioning ? 'theme-transitioning' : ''} ${darkMode ? 'dark-theme bg-[#050505] text-[#E3E3E3] selection:bg-[#4E79F3]/30' : 'light-theme bg-[#F0F2F5] text-[#202124] selection:bg-[#4E79F3]/20'}`}>
      {showAurora && (
        <div className={`fixed top-0 left-0 right-0 h-[600px] z-0 pointer-events-none mask-aurora-bottom transition-opacity duration-1000 ${aiMode ? 'opacity-35' : 'opacity-100'}`}>
          <Suspense fallback={null}>
            <Aurora colorStops={auroraSettings.colorStops} speed={auroraSettings.speed} amplitude={1.2} blend={0.55} darkMode={darkMode} paused={isAppOpen} />
          </Suspense>
        </div>
      )}
      <div
        className={`fixed inset-0 z-[1] pointer-events-none ${darkMode ? 'opacity-[0.032]' : 'opacity-[0.025]'}`}
        style={{
          backgroundImage: NOISE_DATA_URI ? `url(${NOISE_DATA_URI})` : undefined,
          backgroundRepeat: 'repeat',
          backgroundSize: '128px 128px'
        }}
      />

      <div className="fixed bottom-32 left-1/2 -translate-x-1/2 z-[100] flex flex-col items-center gap-2 pointer-events-none">
          {toasts.map(toast => (
              <div key={toast.id} className={`glass-popover ${textColor} px-6 py-3 rounded-2xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 duration-300 pointer-events-auto`}>
                  <Info size={18} className="text-blue-500"/>
                  <span className="text-sm font-medium">{toast.message}</span>
              </div>
          ))}
      </div>

      <WorkspaceConfirmDialog isDarkMode={darkMode} />
      {canUsePalette && showPalette && (
        <CommandPalette
          data={data}
          accounts={connectedAccounts}
          apps={launcherApps}
          scope={hubScope}
          openApp={openFromHub}
          onClose={() => setShowPalette(false)}
          onCreate={startCreate}
          onAddAccount={() => void handleAddGoogleAccount()}
          onToggleTheme={handleToggleTheme}
        />
      )}
      {canUsePalette && quickCreate && (
        <QuickCreate
          mode={quickCreate.mode}
          accountId={quickCreate.accountId}
          initialEmail={quickCreate.email}
          accounts={connectedAccounts}
          calendars={data.calendars || []}
          showToast={addToast}
          onClose={() => setQuickCreate(null)}
          onDone={(message, chatId, accountId) => {
            setQuickCreate(null);
            addToast(message);
            void refreshDashboardData();
            if (chatId) void openTarget({ kind: 'chat', id: chatId, accountId }, openFromHub);
          }}
        />
      )}
      <OfflineIndicator />

      {!cloudUser && !guestBypass ? (
        !authResolved ? (
          <div className="relative z-10 min-h-screen w-full flex items-center justify-center p-6">
            <GoogleLoader darkMode={darkMode} targetLabel="Google OS" />
          </div>
        ) : (
          <LoginScreen
            darkMode={darkMode}
            onToggleTheme={handleToggleTheme}
            authBusy={authBusy}
            authError={loginError}
            onClearError={() => setLoginError('')}
            onSignInGoogle={handleGoogleSignIn}
            onContinueWithoutAccount={handleContinueWithoutAccount}
          />
        )
      ) : (
      <>
      {activeApp && (
          <AppViewer
              key={activeApp.nonce ?? 'app'}
              initialTarget={activeApp.target}
              type={activeApp.type}
              onClose={closeActiveApp}
              data={
                activeApp.data
                  ? ({
                      ...data,
                      ...activeApp.data,
                      labels: data.labels,
                    } as DashboardData)
                  : data
              }
              searchQuery={searchQuery}
              onOpenApp={openApp}
              onUpdateTasks={updateTasks}
              onUpdateNotes={updateNotes}
              onUpdateEvents={updateEvents}
              onUpdateEmails={updateEmails}
              onUpdateChatSpaces={updateChatSpaces}
              onRefreshDashboard={refreshDashboardData}
              showToast={addToast}
              toggleTheme={handleToggleTheme}
              isDarkMode={darkMode}
              showAurora={showAurora}
              onToggleAurora={() => {
                  const next = !showAurora;
                  setShowAurora(next);
                  localStorage.setItem('workspace_show_aurora', String(next));
              }}
              onUpdateTheme={(settings: Partial<AuroraSettings>) => setAuroraSettings((prev) => ({ ...prev, ...settings }))}
              onUpdateNickname={(nick: string) => {
                  setNickname(nick);
                  localStorage.setItem('workspace_nickname', nick);
              }}
              cloudUser={cloudUser}
              hasWorkspaceToken={hasWorkspaceToken}
              authBusy={authBusy}
              onSignInGoogle={handleGoogleSignIn}
              onSignOutGoogle={handleGoogleSignOut}
              onRemoteSignOut={signOutNow}
              onSyncGoogleWorkspace={handleSyncGoogleWorkspace}
              connectedAccounts={connectedAccounts}
              onAddGoogleAccount={handleAddGoogleAccount}
              onRemoveGoogleAccount={handleRemoveGoogleAccount}
              selectedOrgId={selectedOrgId}
              onSelectOrg={handleSelectOrganization}
          />
      )}

      {cloudUser && workspaceTokenExpired && (
        <div
          role="status"
          data-testid="workspace-token-expired-banner"
          className={`fixed top-16 right-3 sm:right-6 z-[70] max-w-[calc(100vw-24px)] flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl border shadow-xl backdrop-blur-xl text-xs ${
            darkMode
              ? 'bg-[#202124]/95 border-amber-400/35 text-white'
              : 'bg-white/95 border-amber-500/40 text-[#202124]'
          }`}
        >
          <AlertCircle size={16} className="text-amber-500 shrink-0" />
          <span className="font-medium">Sessão Google expirada. Reconecte para sincronizar.</span>
          <button
            type="button"
            disabled={authBusy}
            onClick={() => handleAddGoogleAccount(cloudUser.email)}
            className="px-3 py-1.5 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold whitespace-nowrap transition-colors disabled:opacity-60"
          >
            {authBusy ? 'Conectando...' : 'Reconectar'}
          </button>
          <button
            type="button"
            aria-label="Dispensar aviso de sessão expirada"
            onClick={() => setWorkspaceTokenExpired(false)}
            className={`p-1 rounded-full ${darkMode ? 'hover:bg-white/10 text-white/60' : 'hover:bg-black/5 text-black/50'}`}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {cloudUser &&
        !workspaceTokenExpired &&
        hasWorkspaceToken &&
        !persistencePromptDismissed &&
        !cloudUser.uid.startsWith('byok:') &&
        isServerOAuthAvailable() &&
        getAccountSessionPersistence(cloudUser.email) === 'temporary' && (
          <div
            role="status"
            data-testid="primary-account-persistence-banner"
            className={`fixed top-16 right-3 sm:right-6 z-[70] max-w-[calc(100vw-24px)] flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl border shadow-xl backdrop-blur-xl text-xs ${
              darkMode
                ? 'bg-[#202124]/95 border-[#8ab4f8]/35 text-white'
                : 'bg-white/95 border-[#1A73E8]/30 text-[#202124]'
            }`}
          >
            <RefreshCw size={15} className="text-[#1A73E8] dark:text-[#8ab4f8] shrink-0" />
            <span className="font-medium">Ative a renovação automática para manter {cloudUser.email} conectada sem expirar.</span>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleAddGoogleAccount(cloudUser.email)}
              className="px-3 py-1.5 rounded-full bg-[#1A73E8] hover:bg-[#1557B0] text-white font-semibold whitespace-nowrap transition-colors disabled:opacity-60 cursor-pointer"
            >
              {authBusy ? 'Ativando...' : 'Ativar renovação'}
            </button>
            <button
              type="button"
              aria-label="Dispensar sugestão de renovação automática"
              onClick={() => setPersistencePromptDismissed(true)}
              className={`p-1 rounded-full cursor-pointer ${darkMode ? 'hover:bg-white/10 text-white/60' : 'hover:bg-black/5 text-black/50'}`}
            >
              <X size={14} />
            </button>
          </div>
        )}

      <div
        aria-hidden={aiMode || undefined}
        inert={aiMode || undefined}
        className={`fixed bottom-3.5 sm:bottom-6 left-0 right-0 z-[60] flex justify-center items-center gap-2 sm:gap-2.5 px-2 sm:px-4 pointer-events-none transition-all duration-500 ${aiMode ? 'opacity-0 translate-y-20' : 'opacity-100 translate-y-0'}`}
      >
          <button 
              type="button"
              onClick={() => {
                  if (homePulseTimeoutRef.current) {
                      window.clearTimeout(homePulseTimeoutRef.current);
                  }
                  setHomePulse(false);
                  requestAnimationFrame(() => {
                      setHomePulse(true);
                      homePulseTimeoutRef.current = window.setTimeout(() => {
                          setHomePulse(false);
                      }, 760);
                  });
                  if (activeApp) {
                      closeActiveApp();
                  } else {
                      setActiveTab('');
                  }
                  setAiMode(false); 
                  setMenuSearchActive(false); 
              }}
              className={`glass-btn group shrink-0 ${homePulse ? 'active' : ''} ${aiMode ? 'pointer-events-none' : 'pointer-events-auto'}`}
              title="Home"
              aria-label="Home"
          >
              <div className="glass-body"></div>
              <Home size={21} strokeWidth={1.9} className="home-icon" />
          </button>

          <div 
              className={`relative flex items-center glass-surface px-2 sm:px-2.5 rounded-full gap-1 sm:gap-1.5 max-w-[calc(100vw-84px)] overflow-x-auto no-scrollbar mask-fade-right sm:[mask-image:none] sm:[-webkit-mask-image:none] ${aiMode ? 'pointer-events-none' : 'pointer-events-auto'} transition-all duration-300 ${isAppOpen ? 'opacity-95' : 'opacity-100'}`}
              style={{ height: '56px' }}
          >
              {menuSearchActive ? (
                  <div className="flex items-center px-3 sm:px-4 py-2 w-[min(500px,calc(100vw-100px))] animate-in fade-in zoom-in duration-300">
                      <GeminiLogo className="ml-1 mr-2 sm:ml-2 sm:mr-3 w-6 h-6 shrink-0" />
                      <input 
                          ref={menuInputRef}
                          type="text" 
                          placeholder="Pesquise no Workspace ou fale com a IA" 
                          className={`flex-1 min-w-0 bg-transparent outline-none ${darkMode ? 'text-white placeholder:text-white/40' : 'text-[#1D1D1F] placeholder:text-[#6E6E73]'} h-full text-sm sm:text-base font-normal`}
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              handleSendMessage();
                            } else if (e.key === 'Escape') {
                              setMenuSearchActive(false);
                            }
                          }}
                          autoFocus
                      />
                      <button
                          type="button"
                          aria-label="Buscar no Workspace"
                          title="Buscar no Workspace"
                          onClick={() => {
                            setMenuSearchActive(false);
                            openApp('search');
                          }}
                          className={`p-2 rounded-full ml-1 shrink-0 transition-all ${darkMode ? 'hover:bg-white/10 text-[#0A84FF]' : 'hover:bg-black/[0.06] text-[#0071E3]'} active:scale-90`}
                      >
                          <Search size={17} />
                      </button>
                      <button
                          type="button"
                          aria-label="Fechar busca"
                          onClick={() => { setMenuSearchActive(false); setSearchQuery(''); }}
                          className={`p-2 rounded-full ml-1 shrink-0 transition-all ${darkMode ? 'hover:bg-white/10 text-white/70' : 'hover:bg-black/[0.06] text-black/60'} active:scale-90`}
                      >
                          <X size={18} />
                      </button>
                  </div>
              ) : (
                  <>
                      {filteredQuickCreateApps.map((app) => {
                          const isActive = activeTab === app.id;

                          return (
                            <button 
                                key={app.id} 
                                type="button"
                                data-testid={`dock-app-${app.id}`}
                                aria-label={badges.apps[app.id] ? `${app.label}, ${badges.apps[app.id]} pendentes` : app.label}
                                onClick={() => app.id === 'search' ? toggleSearch() : openApp(app.id)}
                                className={`group relative flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full shrink-0 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-90 ${
                                    isActive 
                                        ? (darkMode ? 'bg-white/[0.16]' : 'bg-[#0071E3]/[0.11]')
                                        : (darkMode ? 'hover:bg-white/[0.09]' : 'hover:bg-black/[0.05]')
                                }`}
                                title={app.label}
                            >
                                <div className={`w-6 h-6 flex items-center justify-center shrink-0 origin-center transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                                    isActive ? 'scale-108' : 'scale-100 group-hover:scale-112 group-hover:-translate-y-0.5'
                                }`}>
                                    {React.cloneElement(app.icon as React.ReactElement<{ className?: string }>, {
                                        className: `w-6 h-6 shrink-0 block glass-icon-svg ${isActive ? 'active' : ''}`,
                                    })}
                                </div>
                                {isActive && (
                                    <div className={`w-1 h-1 rounded-full absolute bottom-1 left-1/2 -translate-x-1/2 ${darkMode ? 'bg-white' : 'bg-[#0071E3]'}`}></div>
                                )}
                                {dockBadge(app.id)}
                                <span className={`hidden sm:block absolute -top-9 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 group-hover:-translate-y-0.5 pointer-events-none px-2.5 py-1 rounded-xl text-[11px] font-medium tracking-[-0.01em] transition-all duration-200 backdrop-blur-xl border shadow-lg whitespace-nowrap z-50 ${darkMode ? 'bg-[#1D1D1F]/90 text-white border-white/15' : 'bg-[#1D1D1F]/90 text-white border-black/10'}`}>
                                    {app.label}
                                </span>
                            </button>
                          );
                      })}
                      {transientActiveDockApp && (
                          <>
                            <div className={`w-[1px] h-5 mx-0.5 shrink-0 ${darkMode ? 'bg-white/15' : 'bg-black/12'}`} aria-hidden="true" />
                            <button
                                key={`transient-${transientActiveDockApp.id}`}
                                type="button"
                                data-testid={`dock-app-${transientActiveDockApp.id}`}
                                aria-label={transientActiveDockApp.label}
                                onClick={() => transientActiveDockApp.id === 'search' ? toggleSearch() : openApp(transientActiveDockApp.id)}
                                className={`group relative flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-full shrink-0 transition-all duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] active:scale-90 ${
                                    darkMode ? 'bg-white/[0.16]' : 'bg-[#0071E3]/[0.11]'
                                }`}
                                title={`${transientActiveDockApp.label} (aberto agora)`}
                            >
                                <div className="w-6 h-6 flex items-center justify-center shrink-0 origin-center scale-108">
                                    {React.cloneElement(transientActiveDockApp.icon as React.ReactElement<{ className?: string }>, {
                                        className: 'w-6 h-6 shrink-0 block glass-icon-svg active',
                                    })}
                                </div>
                                <div className={`w-1 h-1 rounded-full absolute bottom-1 left-1/2 -translate-x-1/2 ${darkMode ? 'bg-white' : 'bg-[#0071E3]'}`}></div>
                                <span className={`hidden sm:block absolute -top-9 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 group-hover:-translate-y-0.5 pointer-events-none px-2.5 py-1 rounded-xl text-[11px] font-medium tracking-[-0.01em] transition-all duration-200 backdrop-blur-xl border shadow-lg whitespace-nowrap z-50 ${darkMode ? 'bg-[#1D1D1F]/90 text-white border-white/15' : 'bg-[#1D1D1F]/90 text-white border-black/10'}`}>
                                    {transientActiveDockApp.label}
                                </span>
                            </button>
                          </>
                      )}
                      <div className={`w-[1px] h-5 mx-0.5 shrink-0 ${darkMode ? 'bg-white/15' : 'bg-black/12'}`} aria-hidden="true" />
                      <button
                          type="button"
                          data-testid="dock-palette-btn"
                          aria-label="Buscar em todas as contas (Ctrl+K)"
                          title="Buscar em todas as contas (Ctrl+K)"
                          onClick={() => setShowPalette(true)}
                          className={`flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full shrink-0 cursor-pointer ${darkMode ? 'text-white/65 hover:text-white hover:bg-white/[0.09]' : 'text-black/55 hover:text-black hover:bg-black/[0.05]'}`}
                      >
                          <Command size={16} />
                      </button>
                      <button
                          type="button"
                          data-testid="dock-customize-btn"
                          aria-label="Personalizar dock"
                          aria-expanded={showDockCustomizer}
                          title="Personalizar atalhos da dock"
                          onClick={() => setShowDockCustomizer((prev) => !prev)}
                          className={`group relative flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-full shrink-0 transition-all duration-200 active:scale-90 cursor-pointer ${
                              showDockCustomizer
                                  ? darkMode
                                      ? 'bg-white/20 text-white'
                                      : 'bg-[#0071E3]/15 text-[#0071E3]'
                                  : darkMode
                                      ? 'text-white/65 hover:text-white hover:bg-white/[0.09]'
                                      : 'text-black/55 hover:text-black hover:bg-black/[0.05]'
                          }`}
                      >
                          <SlidersHorizontal size={16} />
                      </button>
                  </>
              )}
          </div>
          {showDockCustomizer && !menuSearchActive && (
              <div
                  ref={dockCustomizerRef}
                  data-testid="dock-customizer-popover"
                  role="dialog"
                  aria-label="Personalizar atalhos da dock"
                  className={`fixed bottom-22 sm:bottom-24 left-1/2 -translate-x-1/2 w-[min(390px,calc(100vw-24px))] rounded-2xl border p-4 shadow-2xl z-[80] glass-popover pointer-events-auto ${textColor}`}
              >
                  <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-current/10">
                      <div>
                          <h3 className="text-xs font-semibold">Personalizar Dock</h3>
                          <p className={`text-[11px] ${subTextColor}`}>
                              Escolha e ordene os apps fixos no menu inferior ({dockAppIds.length} ativos)
                          </p>
                      </div>
                      <button
                          type="button"
                          onClick={() => {
                              updateDockAppIds(resetDockAppIds());
                              addToast('Dock restaurada para os 7 apps principais.');
                          }}
                          data-testid="dock-reset-btn"
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                              darkMode ? 'bg-white/10 hover:bg-white/15 text-white' : 'bg-black/5 hover:bg-black/10 text-gray-800'
                          }`}
                      >
                          <RotateCcw size={12} /> Restaurar padrão
                      </button>
                  </div>

                  <div className="mt-2.5 max-h-[280px] overflow-y-auto custom-scrollbar space-y-1 pr-1">
                      {[...pinnedDockApps, ...dockCatalogApps.filter((a) => !dockAppIds.includes(a.id))].map((app) => {
                          const pinnedIdx = dockAppIds.indexOf(app.id);
                          const isPinned = pinnedIdx !== -1;
                          return (
                              <div
                                  key={app.id}
                                  draggable={isPinned}
                                  onDragStart={() => {
                                      if (isPinned) setDraggedDockId(app.id);
                                  }}
                                  onDragOver={(e) => {
                                      if (isPinned && draggedDockId && draggedDockId !== app.id) {
                                          e.preventDefault();
                                      }
                                  }}
                                  onDrop={() => {
                                      if (!isPinned || !draggedDockId || draggedDockId === app.id) return;
                                      const fromIdx = dockAppIds.indexOf(draggedDockId);
                                      const toIdx = dockAppIds.indexOf(app.id);
                                      if (fromIdx !== -1 && toIdx !== -1) {
                                          updateDockAppIds(reorderDockApps(dockAppIds, fromIdx, toIdx));
                                      }
                                      setDraggedDockId(null);
                                  }}
                                  onDragEnd={() => setDraggedDockId(null)}
                                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-xs transition-colors ${
                                      isPinned
                                          ? darkMode
                                              ? 'bg-white/[0.06] border-white/12'
                                              : 'bg-blue-50/60 border-blue-200/80'
                                          : darkMode
                                              ? 'bg-transparent border-transparent hover:bg-white/[0.04]'
                                              : 'bg-transparent border-transparent hover:bg-black/[0.03]'
                                  }`}
                              >
                                  <button
                                      type="button"
                                      data-testid={`dock-toggle-${app.id}`}
                                      onClick={() => {
                                          if (isPinned && dockAppIds.length <= 1) {
                                              addToast('Mantenha pelo menos 1 aplicativo na dock.');
                                              return;
                                          }
                                          updateDockAppIds(toggleDockApp(dockAppIds, app.id));
                                      }}
                                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                                  >
                                      <span
                                          className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 transition-colors ${
                                              isPinned
                                                  ? 'bg-[#1A73E8] border-[#1A73E8] text-white'
                                                  : darkMode
                                                      ? 'border-white/25'
                                                      : 'border-gray-300'
                                          }`}
                                      >
                                          {isPinned && <Check size={11} strokeWidth={3} />}
                                      </span>
                                      <span className="w-5 h-5 flex items-center justify-center shrink-0">
                                          {React.cloneElement(app.icon as React.ReactElement<{ className?: string }>, {
                                              className: 'w-5 h-5 shrink-0 block',
                                          })}
                                      </span>
                                      <span className="font-medium truncate">{app.label}</span>
                                  </button>

                                  {isPinned && (
                                      <div className="flex items-center gap-0.5 shrink-0">
                                          <button
                                              type="button"
                                              aria-label={`Mover ${app.label} para esquerda`}
                                              disabled={pinnedIdx === 0}
                                              onClick={() => updateDockAppIds(reorderDockApps(dockAppIds, pinnedIdx, pinnedIdx - 1))}
                                              className={`p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer`}
                                          >
                                              <ChevronLeft size={13} />
                                          </button>
                                          <button
                                              type="button"
                                              aria-label={`Mover ${app.label} para direita`}
                                              disabled={pinnedIdx === dockAppIds.length - 1}
                                              onClick={() => updateDockAppIds(reorderDockApps(dockAppIds, pinnedIdx, pinnedIdx + 1))}
                                              className={`p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer`}
                                          >
                                              <ChevronRight size={13} />
                                          </button>
                                      </div>
                                  )}
                              </div>
                          );
                      })}
                  </div>
              </div>
          )}
      </div>

      <div
        aria-hidden={isAppOpen}
        inert={isAppOpen || undefined}
        className={`max-w-7xl mx-auto p-3 sm:p-4 md:px-8 md:pt-5 md:pb-24 flex flex-col min-h-screen md:h-screen relative z-10 pb-28 ${isAppOpen ? 'pointer-events-none invisible' : ''}`}
      >
        <header className={`relative z-40 mb-3 sm:mb-4 min-h-14 sm:min-h-16 shrink-0 flex flex-wrap sm:flex-nowrap items-center px-1 sm:px-2 justify-between gap-2 transition-all duration-700 ${aiMode ? 'opacity-0 -translate-y-10 pointer-events-none' : 'opacity-100 translate-y-0'}`}>
            <div className="flex flex-col justify-center animate-in fade-in duration-300 relative z-20 min-w-0 basis-full sm:basis-auto">
                <h1
                  className={`text-2xl sm:text-3xl md:text-[34px] font-semibold tracking-[-0.03em] leading-tight truncate ${
                    darkMode
                      ? 'text-white drop-shadow-[0_2px_12px_rgba(15,23,42,0.38)]'
                      : 'text-[#1F1F1F]'
                  }`}
                >
                   {getGreeting()}{(nickname || cloudUser?.name) ? <>, <span className="font-semibold">{nickname || cloudUser!.name.split(' ')[0]}</span></> : null}
                </h1>
                {connectedAccounts.length > 1 && (
                  <div className="mt-1">
                    <AccountSwitcherBar
                      compact
                      accounts={connectedAccounts}
                      selectedAccountId={hubFilter.accountId}
                      onSelectAccount={(accountId) => setHubFilter({ orgId: 'all', accountId })}
                      onAddAccount={() => handleAddGoogleAccount()}
                      onReconnectAccount={(account) => handleAddGoogleAccount(account.email)}
                      isDarkMode={darkMode}
                      busy={authBusy}
                    />
                  </div>
                )}
            </div>
            <div className="flex items-center gap-1.5 sm:gap-3 animate-in fade-in duration-300 relative z-10 shrink-0 ml-auto">
                <PWAInstallButton compact isDarkMode={darkMode} />
                <WeatherWidget darkMode={darkMode} textColor={textColor} fallbackTemp={data.weather.temp} />

                <button
                    type="button"
                    data-testid="header-palette-btn"
                    onClick={() => setShowPalette(true)}
                    className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center glass-control ${darkMode ? 'text-white/80 hover:text-white' : 'text-gray-700 hover:text-black'}`}
                    title="Buscar em todas as contas (Ctrl+K)"
                    aria-label="Buscar em todas as contas"
                >
                    <Search size={18} />
                </button>

                <button
                    type="button"
                    onClick={handleToggleTheme}
                    className={`relative w-10 h-10 shrink-0 rounded-full flex items-center justify-center glass-control overflow-hidden transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 ${
                        darkMode ? 'text-white/80 hover:text-white' : 'text-gray-700 hover:text-black'
                    }`}
                    title={darkMode ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
                    aria-label={darkMode ? 'Mudar para modo claro' : 'Mudar para modo escuro'}
                >
                    <Sun
                        size={18}
                        className={`absolute transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            darkMode ? 'rotate-0 scale-100 opacity-100' : 'rotate-90 scale-0 opacity-0'
                        }`}
                    />
                    <Moon
                        size={18}
                        className={`absolute transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                            darkMode ? '-rotate-90 scale-0 opacity-0' : 'rotate-0 scale-100 opacity-100'
                        }`}
                    />
                </button>
                
                <div className="relative shrink-0" ref={notificationRef}>
                     <button 
                         type="button"
                         onClick={() => setShowNotifications(!showNotifications)} 
                         className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center glass-control transition-all relative ${
                             darkMode ? 'text-white/80 hover:text-white' : 'text-gray-700 hover:text-black'
                         }`}
                         title="Notificações"
                         aria-label="Notificações"
                     >
                         <Bell size={18} />
                         {(notifications.some(n => !n.read) || notificationsApi.items.some(n => !n.read)) && <span className={`absolute top-2 right-2 w-2 h-2 bg-[#EA4335] rounded-full ring-2 ${darkMode ? 'ring-[#050505]' : 'ring-white'}`}></span>}
                     </button>
                     {showNotifications && (
                         <NotificationCenter
                             api={notificationsApi}
                             system={notifications}
                             accounts={connectedAccounts}
                             onOpen={openNotification}
                             onDismissSystem={(id) => setNotifications(prev => prev.filter(item => item.id !== id))}
                             onClearSystem={() => setNotifications([])}
                             onMarkAllRead={() => {
                                 notificationsApi.patchItems((list) => list.map((n) => ({ ...n, read: true })));
                                 setNotifications(prev => prev.map(n => ({ ...n, read: true })));
                             }}
                         />
                     )}
                </div>

                <div className="relative shrink-0" ref={launcherRef}>
                    <button 
                        type="button"
                        onClick={() => setShowAppLauncher(!showAppLauncher)} 
                        className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center glass-control transition-all ${
                            darkMode ? 'text-white/80 hover:text-white' : 'text-gray-700 hover:text-black'
                        }`}
                        title="Google Apps"
                        aria-label="Google Apps"
                    >
                        <GoogleIcons.AppsGrid className="w-5 h-5" />
                    </button>
                    {showAppLauncher && (
                        <div
                            data-testid="google-app-launcher-popover"
                            className="absolute top-14 right-0 w-[356px] max-w-[calc(100vw-24px)] glass-popover rounded-3xl p-4 z-50 animate-dropdown-reveal-right flex flex-col gap-3"
                        >
                            <div className={`flex flex-col gap-2 pb-3 border-b ${cardHeaderBorder}`}>
                                <div className="flex items-center justify-between gap-2">
                                    <span className={`text-xs font-semibold ${subTextColor}`}>
                                        Google-OS Apps
                                    </span>
                                    <span className={`text-xs tabular-nums ${subTextColor}`}>
                                        {filteredLauncherApps.length} apps
                                    </span>
                                </div>
                                <OrganizationSelectorDropdown
                                    organizations={organizations}
                                    selectedOrgId={selectedOrgId}
                                    onSelectOrg={handleSelectOrganization}
                                    onAddAccount={() => {
                                        setShowAppLauncher(false);
                                        handleAddGoogleAccount();
                                    }}
                                    isDarkMode={darkMode}
                                    compact
                                    alignRight
                                    fullWidth
                                    context="launcher"
                                    busy={authBusy}
                                />
                            </div>
                            <div
                                key={selectedOrgId}
                                data-testid="google-app-launcher-grid"
                                className="grid grid-cols-3 gap-2 max-h-[340px] overflow-y-auto custom-scrollbar animate-widget-switch"
                            >
                                {filteredLauncherApps.map((app) => (
                                    <button
                                        key={app.id}
                                        type="button"
                                        data-testid={`launcher-app-${app.id}`}
                                        onClick={() => openApp(app.id)}
                                        className={`flex flex-col items-center justify-center p-3 rounded-2xl ${darkMode ? 'hover:bg-white/[0.08]' : 'hover:bg-white/60'} transition-all gap-2 group cursor-pointer`}
                                    >
                                        <div className="w-8 h-8 flex items-center justify-center group-hover:scale-115 group-hover:-translate-y-1 transition-all duration-200">
                                            {React.cloneElement(app.icon as React.ReactElement<{ className?: string }>, { className: 'w-8 h-8 glass-icon-svg' })}
                                        </div>
                                        <span className={`text-xs font-medium ${darkMode ? 'text-white/70 group-hover:text-white' : 'text-black/70 group-hover:text-black'} transition-colors`}>{app.label}</span>
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                <div className="relative shrink-0" ref={profileRef}>
                    <button
                        type="button"
                        onClick={() => setShowProfileMenu(!showProfileMenu)}
                        aria-label="Menu do perfil"
                        title={data.user.name}
                        className={`w-10 h-10 shrink-0 rounded-full overflow-hidden border ${darkMode ? 'border-white/20 hover:ring-white/20' : 'border-white/80 hover:ring-black/10'} hover:ring-2 cursor-pointer transition-all shadow-sm p-0`}
                    >
                        <img
                            src={activeProfileAvatarSrc}
                            alt={data.user.name}
                            referrerPolicy="no-referrer"
                            onError={() => {
                                if (!profileAvatarFailed && isPhotoUrl(preferredProfileAvatar)) {
                                    setProfileAvatarFailed(true);
                                }
                            }}
                            className="w-full h-full object-cover"
                        />
                    </button>
                    {showProfileMenu && (
                        <div className="absolute top-12 right-0 w-80 max-w-[calc(100vw-24px)] glass-popover rounded-3xl p-2 z-50 animate-in fade-in slide-in-from-top-2 duration-200 overflow-hidden">
                            <div className={`p-4 border-b ${cardHeaderBorder} flex flex-col items-center text-center`}>
                                <img
                                    src={activeProfileAvatarSrc}
                                    alt={data.user.name}
                                    referrerPolicy="no-referrer"
                                    onError={() => {
                                        if (!profileAvatarFailed && isPhotoUrl(preferredProfileAvatar)) {
                                            setProfileAvatarFailed(true);
                                        }
                                    }}
                                    className={`w-16 h-16 rounded-full mb-3 border-2 ${darkMode ? 'border-white/15' : 'border-white/80'} shadow-lg object-cover`}
                                />
                                <h3 className={`font-medium text-base ${textColor}`}>{data.user.name}</h3>
                                <p className={`${subTextColor} text-sm mb-3`}>{data.user.email}</p>
                                {cloudUser ? (
                                    <div className="flex flex-col items-center gap-2 w-full">
                                        {!hasWorkspaceToken && (
                                            <GoogleSignInButton
                                                onClick={() => { setShowProfileMenu(false); handleAddGoogleAccount(cloudUser.email); }}
                                                disabled={authBusy}
                                                label={authBusy ? 'Conectando...' : 'Reconectar Google Workspace'}
                                                className="w-full"
                                            />
                                        )}
                                        <button
                                            type="button"
                                            disabled={authBusy}
                                            onClick={() => void handleGoogleSignOut()}
                                            className="min-h-[34px] px-4 py-1.5 rounded-full glass-item text-sm font-medium text-red-500 hover:opacity-90 transition-all disabled:opacity-50"
                                        >
                                            {authBusy ? 'Saindo...' : 'Sair de todas as contas'}
                                        </button>
                                    </div>
                                ) : (
                                    <div className="flex flex-col items-center gap-2 w-full">
                                        <GoogleSignInButton
                                            onClick={handleGoogleSignIn}
                                            disabled={authBusy}
                                            label={authBusy ? 'Conectando...' : 'Entrar com o Google'}
                                            className="w-full"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleReturnToLogin}
                                            className={`min-h-[30px] px-3 rounded-full text-xs font-medium ${subTextColor} hover:underline`}
                                        >
                                            Abrir tela de login
                                        </button>
                                    </div>
                                )}
                            </div>
                            {/* Connected Google accounts list inside Profile Menu */}
                            <div className={`p-2.5 border-b ${cardHeaderBorder} space-y-1.5`}>
                                <div className="flex items-center justify-between px-1.5">
                                    <span className={`text-xs font-semibold ${subTextColor}`}>
                                        Contas unificadas ({connectedAccounts.length})
                                    </span>
                                    <button
                                        type="button"
                                        disabled={authBusy}
                                        onClick={() => { setShowProfileMenu(false); handleAddGoogleAccount(); }}
                                        data-testid="profile-add-google-account"
                                        className="text-xs font-medium text-[#1A73E8] dark:text-[#8AB4F8] hover:underline min-h-[28px] cursor-pointer disabled:opacity-50"
                                    >
                                        + Adicionar conta
                                    </button>
                                </div>
                                {connectedAccounts.length > 0 ? (
                                    <div className="max-h-40 overflow-y-auto space-y-1">
                                        {connectedAccounts.map((acc) => {
                                            const isConnected = acc.status === 'connected';
                                            return (
                                            <div key={acc.id} className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-xl ${darkMode ? 'bg-white/[0.04]' : 'bg-black/[0.03]'}`}>
                                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                                    {isPhotoUrl(acc.avatar) ? (
                                                        <img
                                                            src={acc.avatar}
                                                            alt={acc.name || acc.email}
                                                            referrerPolicy="no-referrer"
                                                            onError={(e) => {
                                                                e.currentTarget.onerror = null;
                                                                e.currentTarget.src = makeInitialsAvatar(acc.name || acc.email || 'G', acc.color || '#1A73E8');
                                                            }}
                                                            className="w-6 h-6 rounded-full object-cover shrink-0 ring-1 ring-black/10 dark:ring-white/15"
                                                        />
                                                    ) : (
                                                        <span
                                                            className="w-6 h-6 rounded-full shrink-0 flex items-center justify-center text-[10px] font-semibold text-white"
                                                            style={{ backgroundColor: acc.color || '#1A73E8' }}
                                                            aria-hidden="true"
                                                        >
                                                            {(acc.name || acc.email || 'G').charAt(0).toUpperCase()}
                                                        </span>
                                                    )}
                                                    <div className="min-w-0 flex-1">
                                                        <div className={`text-xs font-medium truncate flex items-center gap-1.5 ${textColor}`}>
                                                            <span className="truncate">{acc.name || acc.email}</span>
                                                            <span
                                                                title={isConnected ? 'Conectada' : 'Reconectar'}
                                                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${isConnected ? 'bg-emerald-500' : 'bg-amber-500'}`}
                                                            />
                                                        </div>
                                                        <div className={`text-[10px] truncate ${subTextColor}`}>{acc.email}</div>
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-1 shrink-0">
                                                    {!isConnected && (
                                                        <button
                                                            type="button"
                                                            disabled={authBusy}
                                                            onClick={() => { setShowProfileMenu(false); handleAddGoogleAccount(acc.email); }}
                                                            aria-label={`Reconectar ${acc.email}`}
                                                            title={`Reconectar ${acc.email}`}
                                                            className="min-h-[28px] px-2 py-1 rounded-lg text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:bg-amber-500/10 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                                        >
                                                            <RefreshCw size={11} />
                                                            <span>Reconectar</span>
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        onClick={() => handleRemoveGoogleAccount(acc.id)}
                                                        aria-label={`Remover ${acc.email}`}
                                                        className={`min-w-[28px] min-h-[28px] p-1.5 rounded-lg inline-flex items-center justify-center shrink-0 cursor-pointer ${darkMode ? 'text-white/50 hover:text-red-400 hover:bg-red-500/10' : 'text-black/45 hover:text-red-600 hover:bg-red-500/10'}`}
                                                    >
                                                        <Trash2 size={13} />
                                                    </button>
                                                </div>
                                            </div>
                                        )})}
                                    </div>
                                ) : (
                                    <p className={`text-xs px-1.5 ${subTextColor}`}>
                                        Conecte várias contas Google para unificar Gmail, Agenda e Chat.
                                    </p>
                                )}
                            </div>
                            <div className="flex flex-col gap-1 p-1">
                                <button type="button" onClick={() => { setShowProfileMenu(false); openApp('unified'); }} className={`flex items-center gap-4 px-4 py-3 rounded-xl ${darkMode ? 'hover:bg-white/8 text-white/90' : 'hover:bg-white/60 text-black/85'} text-sm font-medium transition-colors text-left`}>
                                    <div className="w-8 flex justify-center"><GoogleIcons.UnifiedHub className="w-5 h-5"/></div>
                                    Central Multi-Contas
                                </button>
                                <button type="button" onClick={() => { setShowProfileMenu(false); openApp('permissions'); }} className={`flex items-center gap-4 px-4 py-3 rounded-xl ${darkMode ? 'hover:bg-white/8 text-white/80' : 'hover:bg-white/60 text-black/80'} text-sm transition-colors text-left`}>
                                    <div className="w-8 flex justify-center"><GoogleIcons.Contacts className="w-5 h-5"/></div>
                                    Contas e permissões
                                </button>
                                <button type="button" onClick={() => { setShowProfileMenu(false); openApp('settings'); }} className={`flex items-center gap-4 px-4 py-3 rounded-xl ${darkMode ? 'hover:bg-white/8 text-white/80' : 'hover:bg-white/60 text-black/80'} text-sm transition-colors text-left`}>
                                    <div className="w-8 flex justify-center"><GoogleIcons.Settings className="w-5 h-5"/></div>
                                    Configurações
                                </button>
                                <button type="button" onClick={() => { setShowProfileMenu(false); openApp('security'); }} className={`flex items-center gap-4 px-4 py-3 rounded-xl ${darkMode ? 'hover:bg-white/8 text-white/80 border-t border-white/5' : 'hover:bg-white/60 text-black/80 border-t border-black/5'} text-sm transition-colors text-left`}>
                                    <div className="w-8 flex justify-center"><LogOut size={20}/></div>
                                    Segurança e sessões
                                </button>
                                <div className={`flex justify-center gap-4 py-2 text-[10px] ${darkMode ? 'text-white/50' : 'text-black/50'}`}>
                                    <button type="button" onClick={() => { setShowProfileMenu(false); openApp('security'); }} className="min-h-[28px] px-1 hover:opacity-80 cursor-pointer">Privacidade</button>
                                    <span className={`w-1 h-1 ${darkMode ? 'bg-white/20' : 'bg-black/20'} rounded-full self-center`}></span>
                                    <button type="button" onClick={() => { setShowProfileMenu(false); openApp('settings'); }} className="min-h-[28px] px-1 hover:opacity-80 cursor-pointer">Termos</button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </header>

        <div className="flex-1 md:min-h-0 relative w-full md:h-full md:overflow-y-auto overflow-x-hidden md:pr-1 custom-scrollbar flex flex-col">
            {(() => {
                const nowMs = Date.now();
                const orgAccountRefs = new Set(
                    filterAccountsByOrganization(connectedAccounts, selectedOrgId).flatMap((acc) => [
                        normalizeAccountId(acc.id),
                        normalizeAccountId(acc.email),
                    ]),
                );
                const allTasks = (data.tasks || []).filter(inSelectedAccount).filter(
                    (t: TaskItem) =>
                        selectedOrgId === 'all' || orgAccountRefs.has(normalizeAccountId(t.accountId || t.accountEmail || '')),
                );

                const scopedHomeEvents = filterEventsByOrganization(
                    deduplicateUnifiedCalendarEvents((data.events || []).filter((ev) => !hubScope || hubScope.has(eventAccountId(ev)))),
                    selectedOrgId,
                );
                const sortedEvents = [...scopedHomeEvents]
                    .sort((a: CalendarEvent, b: CalendarEvent) => new Date(a.start).getTime() - new Date(b.start).getTime());

                const todayDate = new Date();
                const eventsForSelectedDay = sortedEvents.filter(
                    (ev: CalendarEvent) => new Date(ev.start).toDateString() === selectedAgendaDate.toDateString()
                );
                const upcomingOnlyEvents = sortedEvents.filter(
                    (ev: CalendarEvent) => new Date(ev.end).getTime() >= nowMs && ev.entryType !== 'outOfOffice',
                );
                const timelineEvents = eventsForSelectedDay.length > 0 ? eventsForSelectedDay : upcomingOnlyEvents.slice(0, 4);
                const fallbackActiveEvent =
                    timelineEvents.find((ev: CalendarEvent) => new Date(ev.end).getTime() >= nowMs) || timelineEvents[0] || null;
                const activeEventId = timelineEvents.some(
                    (ev: CalendarEvent) => getCalendarEventKey(ev) === selectedEventId || ev.id === selectedEventId
                )
                    ? selectedEventId
                    : (fallbackActiveEvent ? getCalendarEventKey(fallbackActiveEvent) : null);

                const activeEventObj = timelineEvents.find(
                    (ev: CalendarEvent) => getCalendarEventKey(ev) === activeEventId || ev.id === activeEventId
                );
                const activeEventHour = activeEventObj ? new Date(activeEventObj.start).getHours() : todayDate.getHours();
                const highlightedHour = selectedAgendaHour !== null ? selectedAgendaHour : activeEventHour;

                // Build fitted 7-hour window around highlightedHour to avoid horizontal DOM overflow
                const startWindowHour = ((highlightedHour - 3) % 24 + 24) % 24;
                const hoursVisibleSlots = Array.from({ length: 7 }, (_, idx) => {
                    const hour = (startWindowHour + idx) % 24;
                    const label24 = `${String(hour).padStart(2, '0')}h`;
                    const matchingEvent = timelineEvents.find((ev: CalendarEvent) => new Date(ev.start).getHours() === hour);
                    return {
                        hour,
                        label24,
                        isSelected: hour === highlightedHour,
                        hasEvents: Boolean(matchingEvent),
                        matchingEventId: matchingEvent ? getCalendarEventKey(matchingEvent) : null
                    };
                });

                const isSelectedToday = selectedAgendaDate.toDateString() === todayDate.toDateString();
                const isShowingUpcomingFallback = isSelectedToday && eventsForSelectedDay.length === 0 && upcomingOnlyEvents.length > 0;
                const agendaHeading = isShowingUpcomingFallback
                    ? 'Próximos'
                    : isSelectedToday
                    ? 'Hoje'
                    : new Intl.DateTimeFormat('pt-BR', { weekday: 'long' }).format(selectedAgendaDate).replace(/^\w/, c => c.toUpperCase());
                const agendaDateSubtitle = isShowingUpcomingFallback
                    ? 'Sem eventos hoje'
                    : new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' }).format(selectedAgendaDate);

                const allEmails = filterEmailsByOrganization(
                    deduplicateAndGroupEmailsByThread((data.emails || []).filter(inSelectedAccount)),
                    selectedOrgId,
                ).filter(
                    (e: EmailItem) => emailBelongsToFolder(e, 'inbox') && !e.isMuted,
                );
                const unreadInboxCount = allEmails.filter((e: EmailItem) => !e.read).length;
                const starredInboxCount = allEmails.filter((e: EmailItem) => e.isStarred).length;

                const pendingTasks = allTasks.filter((t: TaskItem) => !t.completed);
                const pendingTasksCount = pendingTasks.length;
                const completedTasksCount = allTasks.length - pendingTasksCount;
                const completionPct = allTasks.length > 0 ? Math.round((completedTasksCount / allTasks.length) * 100) : 0;
                const overdueTasksCount = allTasks.filter((t: TaskItem) => isTaskOverdue(t.date, t.completed)).length;
                const dueTodayTasksCount = pendingTasks.filter((t: TaskItem) => isTaskDueToday(t.date)).length;

                const allChatSpaces: ChatSpace[] = filterChatSpacesByOrganization((data.chatSpaces || []).filter((sp) => inSelectedAccount(sp) && !mutedChatIds.has(sp.id)), selectedOrgId);
                const unreadChatsCount = allChatSpaces.reduce((acc, s) => acc + Math.max(0, s.unreadCount || 0), 0);
                const latestChatSpace =
                    allChatSpaces.find((s) => (s.unreadCount || 0) > 0) || allChatSpaces[0] || null;

                const todayEvents = sortedEvents.filter(
                    (ev: CalendarEvent) => new Date(ev.start).toDateString() === todayDate.toDateString(),
                );
                const todayEventsCount = todayEvents.length;
                const upcomingFallbackEvent = upcomingOnlyEvents[0] || null;
                const nextUpcomingEvent =
                    todayEvents.find((ev: CalendarEvent) => new Date(ev.end).getTime() >= nowMs) ||
                    todayEvents[0] ||
                    upcomingFallbackEvent;

                const accountIdToEmail = new Map<string, string>();
                const mailAccountCounts = new Map<string, { email: string; color: string; unread: number }>();
                for (const acc of connectedAccounts) {
                    const emailKey = normalizeAccountId(acc.email || acc.id);
                    const idKey = normalizeAccountId(acc.id || acc.email);
                    if (idKey) accountIdToEmail.set(idKey, emailKey);
                    if (!emailKey) continue;
                    mailAccountCounts.set(emailKey, {
                        email: acc.email,
                        color: acc.color || pickAccountColor(acc.email, connectedAccounts),
                        unread: 0,
                    });
                }
                for (const em of allEmails) {
                    const rawKey = normalizeAccountId(em.accountEmail || em.accountId || '');
                    const emailKey = accountIdToEmail.get(rawKey) || rawKey;
                    if (!emailKey) continue;
                    const prev = mailAccountCounts.get(emailKey) || {
                        email: em.accountEmail || emailKey,
                        color: pickAccountColor(em.accountEmail || emailKey, connectedAccounts),
                        unread: 0,
                    };
                    if (!em.read) prev.unread += 1;
                    mailAccountCounts.set(emailKey, prev);
                }
                const kpiMailAccounts = Array.from(mailAccountCounts.values()).slice(0, 3);

                const sortedNotes = [...(data.notes || [])]
                    .filter((n: NoteItem) => !n.trashed && !n.archived)
                    .sort((a: NoteItem, b: NoteItem) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
                const postItPalette = darkMode ? postItColorsDark : postItColorsLight;

                const SPAN_CLASS_MAP: Record<ModuleSpan, string> = {
                    3: 'md:col-span-3',
                    4: 'md:col-span-4',
                    5: 'md:col-span-5',
                    6: 'md:col-span-6',
                    7: 'md:col-span-7',
                    8: 'md:col-span-8',
                    9: 'md:col-span-9',
                    12: 'md:col-span-12'
                };

                const getSpanClass = (span: ModuleSpan) => SPAN_CLASS_MAP[span] || 'md:col-span-6';

                const getSpanLabel = (mod: HomeModuleConfig) => {
                    if (mod.id === 'agenda' && mod.dockRight) {
                        return `${Math.round((mod.span / 12) * 100)}%`;
                    }
                    if (mod.span === 12) return '100%';
                    if (mod.span === 6) return '50%';
                    if (mod.span === 4) return '33%';
                    if (mod.span === 8) return '66%';
                    return `${mod.span}/12`;
                };

                // Build Mini-Month Calendar grid days for extended right-side Agenda
                const year = calendarViewMonth.getFullYear();
                const month = calendarViewMonth.getMonth();
                const firstDayOfMonth = new Date(year, month, 1);
                const startDayOffset = (firstDayOfMonth.getDay() + 6) % 7; // Monday = 0
                const monthTitle = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
                    .format(calendarViewMonth)
                    .replace(/^\w/, (c) => c.toUpperCase());

                const miniMonthCells = Array.from({ length: 42 }, (_, idx) => {
                    const dayOffset = idx - startDayOffset + 1;
                    const cellDate = new Date(year, month, dayOffset);
                    const isCurrentMonth = cellDate.getMonth() === month;
                    const isSelected = cellDate.toDateString() === selectedAgendaDate.toDateString();
                    const isTodayCell = cellDate.toDateString() === todayDate.toDateString();
                    const hasEvent = sortedEvents.some(
                        (ev: CalendarEvent) => new Date(ev.start).toDateString() === cellDate.toDateString()
                    );
                    return {
                        date: cellDate,
                        dayNum: cellDate.getDate(),
                        isCurrentMonth,
                        isSelected,
                        isToday: isTodayCell,
                        hasEvent
                    };
                });
                // Trim trailing row if completely next month
                const visibleMonthCells = miniMonthCells.slice(35).every((c) => !c.isCurrentMonth)
                    ? miniMonthCells.slice(0, 35)
                    : miniMonthCells;

                const renderModuleDragControls = (mod: HomeModuleConfig) => (
                    <div className="flex items-center gap-1 mr-1">
                        <div
                            onPointerDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                playAgendaSound('tick');
                                setDraggedModuleId(mod.id);
                            }}
                            style={{ touchAction: 'none' }}
                            className={`p-1.5 rounded-lg cursor-grab active:cursor-grabbing transition-all select-none ${
                                draggedModuleId === mod.id
                                    ? 'bg-[#3B82F6] text-white scale-110 shadow-md'
                                    : `${subTextColor} ${darkMode ? 'hover:text-white' : 'hover:text-[#202124]'} hover:bg-black/10 dark:hover:bg-white/10`
                            }`}
                            title="Arraste para trocar este card de posição na Home"
                        >
                            <GripVertical size={14} />
                        </div>
                    </div>
                );

                const renderResizeHandles = (mod: HomeModuleConfig) => {
                    if (mod.id === 'postits') return null;
                    const isResizingThis = resizingState?.id === mod.id;
                    const isRightDockedAgenda = mod.id === 'agenda' && Boolean(mod.dockRight);

                    return (
                        <>
                            {/* Live dimension pill while user is dragging to resize */}
                            {isResizingThis && (
                                <div className="absolute top-3 right-3 z-40 px-2.5 py-1 rounded-full bg-[#3B82F6] text-white text-[10px] font-bold tracking-wide shadow-lg pointer-events-none flex items-center gap-1.5 animate-in fade-in duration-150">
                                    <Maximize2 size={10} />
                                    <span>{getSpanLabel(mod)} · {mod.height}px</span>
                                </div>
                            )}

                            {/* Bottom Edge Handle (Vertical Height Resize) */}
                            <div
                                onPointerDown={(e) => handleStartResize(e, mod, 'height')}
                                className="absolute bottom-0 left-6 right-6 h-3 cursor-ns-resize z-30 flex items-center justify-center group/resize-y"
                                title="Arraste para redimensionar a altura"
                            >
                                <div className={`w-10 h-1 rounded-full transition-all duration-200 ${
                                    isResizingThis
                                        ? 'bg-[#3B82F6] w-16 shadow-[0_0_8px_#3B82F6]'
                                        : 'bg-transparent group-hover/resize-y:bg-[#3B82F6]/70'
                                }`} />
                            </div>

                            {/* Side Edge Handle (Horizontal Width Resize: Left edge if docked right, Right edge otherwise) */}
                            {isRightDockedAgenda ? (
                                <div
                                    onPointerDown={(e) => handleStartResize(e, mod, 'width', true)}
                                    className="hidden md:flex absolute top-8 bottom-8 left-0 w-3 cursor-ew-resize z-30 items-center justify-center group/resize-x"
                                    title="Arraste para redimensionar a largura do Calendário"
                                >
                                    <div className={`h-12 w-1 rounded-full transition-all duration-200 ${
                                        isResizingThis
                                            ? 'bg-[#3B82F6] h-20 shadow-[0_0_8px_#3B82F6]'
                                            : 'bg-transparent group-hover/resize-x:bg-[#3B82F6]/70'
                                    }`} />
                                </div>
                            ) : (
                                <div
                                    onPointerDown={(e) => handleStartResize(e, mod, 'width', false)}
                                    className="hidden md:flex absolute top-8 bottom-8 right-0 w-3 cursor-ew-resize z-30 items-center justify-center group/resize-x"
                                    title="Arraste para redimensionar a largura do card"
                                >
                                    <div className={`h-12 w-1 rounded-full transition-all duration-200 ${
                                        isResizingThis
                                            ? 'bg-[#3B82F6] h-20 shadow-[0_0_8px_#3B82F6]'
                                            : 'bg-transparent group-hover/resize-x:bg-[#3B82F6]/70'
                                    }`} />
                                </div>
                            )}

                            {/* Corner Handle (Simultaneous 2D Width + Height Resize) */}
                            <div
                                onPointerDown={(e) => handleStartResize(e, mod, 'both', isRightDockedAgenda)}
                                className={`hidden md:flex absolute bottom-1.5 ${
                                    isRightDockedAgenda ? 'left-1.5 cursor-nesw-resize' : 'right-1.5 cursor-nwse-resize'
                                } w-5 h-5 z-30 items-center justify-center rounded-md opacity-40 hover:opacity-100 transition-opacity`}
                                title="Arraste para redimensionar largura e altura livremente"
                            >
                                <svg
                                    viewBox="0 0 12 12"
                                    className={`w-3 h-3 ${isResizingThis ? 'text-[#3B82F6]' : subTextColor} ${isRightDockedAgenda ? '-scale-x-100' : ''}`}
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.6"
                                    strokeLinecap="round"
                                >
                                    <line x1="10" y1="4" x2="4" y2="10" />
                                    <line x1="10" y1="8" x2="8" y2="10" />
                                </svg>
                            </div>
                        </>
                    );
                };

                const renderModuleById = (mod: HomeModuleConfig, forceFullColWidth = false) => {
                    const spanClass = forceFullColWidth ? 'col-span-12 md:col-span-12' : `col-span-12 ${getSpanClass(mod.span)}`;
                    const isDragged = draggedModuleId === mod.id;
                    const isDragOver = dragOverModuleId === mod.id && draggedModuleId !== mod.id;
                    const isResizingThis = resizingState?.id === mod.id;
                    const isCompactHeight = mod.height < 320;
                    const isCompactAgendaHeight = mod.height < 560;
                    const overflowClass = mod.id === 'postits' ? 'overflow-visible' : 'overflow-hidden [container-type:inline-size]';
                    const dragWrapperClasses = `${spanClass} w-full min-w-0 ${overflowClass} relative transition-all ${
                        isResizingThis ? 'duration-75 ring-2 ring-[#3B82F6]/80 select-none z-20' : 'duration-300'
                    } ${
                        isDragged ? 'opacity-50 scale-[0.98]' : ''
                    } ${isDragOver ? 'ring-2 ring-[#3B82F6] ring-offset-2 ring-offset-transparent scale-[1.01] rounded-3xl' : ''}`;

                    const commonDragProps = {
                        'data-home-module-id': mod.id,
                    };

                    if (mod.id === 'agenda') {
                        const isDefaultDockedHeight = Boolean(mod.dockRight) && mod.height === 760;
                        return (
                            <div
                                key={mod.id}
                                {...commonDragProps}
                                style={isDefaultDockedHeight ? undefined : ({ ['--mod-h' as string]: `${mod.height}px` } as React.CSSProperties)}
                                className={`${glassCard} ${dragWrapperClasses} ${isCompactAgendaHeight ? 'p-3.5 sm:p-4' : 'p-4 sm:p-5'} ${isDefaultDockedHeight ? 'min-h-[460px] md:h-full md:flex-1 md:min-h-[540px]' : 'h-auto md:h-[var(--mod-h)] md:max-h-[calc(100vh-105px)]'} flex flex-col`}
                            >
                                {renderResizeHandles(mod)}

                                {/* Top Header: Adaptive Date Subtitle + Bold "Hoje" + Month Toggle */}
                                <div className="flex flex-wrap items-start justify-between gap-2 shrink-0">
                                    <div className="flex items-start gap-1.5 min-w-0">
                                        {renderModuleDragControls(mod)}
                                        <div className="min-w-0">
                                            <span className={`text-[11px] font-medium tracking-wide block truncate ${subTextColor}`}>
                                                {agendaDateSubtitle}
                                            </span>
                                            <h3 className={`${isCompactAgendaHeight ? 'text-xl' : 'text-xl @[300px]:text-2xl'} font-extrabold tracking-tight leading-tight mt-0.5 truncate ${textColor}`}>
                                                {agendaHeading}
                                            </h3>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                playAgendaSound('tick');
                                                setShowMonthGrid((prev) => !prev);
                                            }}
                                            className={`px-2.5 h-8 rounded-full text-[11px] font-medium transition-all glass-item flex items-center gap-1 ${
                                                showMonthGrid ? 'text-[#3B82F6]' : subTextColor
                                            }`}
                                            title={showMonthGrid ? 'Recolher calendário mensal' : 'Expandir calendário mensal'}
                                        >
                                            <Calendar size={13} />
                                            <span>Mês</span>
                                        </button>
                                        <button
                                            type="button"
                                            data-testid="home-open-calendar-btn"
                                            onClick={() => openApp('calendar')}
                                            className={`w-8 h-8 rounded-full transition-all glass-item flex items-center justify-center ${subTextColor} ${darkMode ? 'hover:text-white' : 'hover:text-[#202124]'}`}
                                            title="Abrir Google Agenda em tela cheia"
                                            aria-label="Abrir Google Agenda em tela cheia"
                                        >
                                            <Maximize2 size={13} />
                                        </button>
                                    </div>
                                </div>

                                {/* Adaptive Body: Stacked when narrow, Side-by-Side 2-Col when widened (@[520px]) */}
                                <div className="flex-1 min-h-0 flex flex-col @[520px]:grid @[520px]:grid-cols-12 @[520px]:gap-4 mt-2 overflow-hidden">
                                    {/* Left/Top Column: Mini-Month Calendar Grid + 7-Day Week Strip */}
                                    <div className={`flex flex-col shrink-0 ${showMonthGrid ? '@[520px]:col-span-5' : '@[520px]:col-span-12'}`}>
                                        {showMonthGrid && (
                                            <div className={`pt-2 pb-1.5 px-2.5 rounded-2xl border ${
                                                darkMode ? 'bg-black/25 border-white/10' : 'bg-white/55 border-black/10'
                                            } shrink-0 transition-all duration-300`}>
                                                <div className="flex items-center justify-between mb-1.5 px-1 gap-1">
                                                    <span className={`text-xs font-bold tracking-tight truncate ${textColor}`}>
                                                        {monthTitle}
                                                    </span>
                                                    <div className="flex items-center gap-0.5 shrink-0">
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                playAgendaSound('tick');
                                                                setCalendarViewMonth(new Date(year, month - 1, 1));
                                                            }}
                                                            className={`w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 ${subTextColor} ${darkMode ? 'hover:text-white' : 'hover:text-[#202124]'}`}
                                                            title="Mês anterior"
                                                            aria-label="Mês anterior"
                                                        >
                                                            <ChevronLeft size={13} />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                playAgendaSound('tick');
                                                                const now = new Date();
                                                                setCalendarViewMonth(now);
                                                                setSelectedAgendaDate(now);
                                                            }}
                                                            className={`min-h-[28px] px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                                                                isSelectedToday ? 'text-[#3B82F6] bg-[#3B82F6]/10' : `${subTextColor} ${darkMode ? 'hover:text-white' : 'hover:text-[#202124]'}`
                                                            }`}
                                                        >
                                                            Hoje
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                playAgendaSound('tick');
                                                                setCalendarViewMonth(new Date(year, month + 1, 1));
                                                            }}
                                                            className={`w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 ${subTextColor} ${darkMode ? 'hover:text-white' : 'hover:text-[#202124]'}`}
                                                            title="Próximo mês"
                                                            aria-label="Próximo mês"
                                                        >
                                                            <ChevronRight size={13} />
                                                        </button>
                                                    </div>
                                                </div>

                                                <div className="grid grid-cols-7 gap-0.5 text-center mb-0.5">
                                                    {['S', 'T', 'Q', 'Q', 'S', 'S', 'D'].map((d, i) => (
                                                        <span key={i} className={`text-[9px] font-bold uppercase ${subTextColor}`}>
                                                            {d}
                                                        </span>
                                                    ))}
                                                </div>

                                                <div className="grid grid-cols-7 gap-0.5">
                                                    {visibleMonthCells.map((cell) => (
                                                        <button
                                                            key={cell.date.toISOString()}
                                                            type="button"
                                                            onClick={() => {
                                                                playAgendaSound('tick');
                                                                setSelectedAgendaDate(cell.date);
                                                                if (!cell.isCurrentMonth) {
                                                                    setCalendarViewMonth(new Date(cell.date.getFullYear(), cell.date.getMonth(), 1));
                                                                }
                                                            }}
                                                            className={`min-h-[28px] h-7 text-[11px] rounded-lg flex flex-col items-center justify-center relative font-semibold transition-all ${
                                                                cell.isSelected
                                                                    ? 'bg-[#3B82F6] text-white shadow-sm font-bold'
                                                                    : cell.isToday
                                                                        ? 'border border-[#3B82F6]/60 text-[#3B82F6] font-bold'
                                                                        : cell.isCurrentMonth
                                                                            ? `${textColor} hover:bg-black/5 dark:hover:bg-white/10`
                                                                            : `${subTextColor} opacity-35 hover:opacity-70`
                                                            }`}
                                                        >
                                                            <span className="leading-none">{cell.dayNum}</span>
                                                            {cell.hasEvent && (
                                                                <span className={`w-1 h-1 rounded-full mt-0.5 ${
                                                                    cell.isSelected ? 'bg-white' : 'bg-[#3B82F6]'
                                                                }`} />
                                                            )}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* Interactive Fitted Hours Strip (zero horizontal overflow) */}
                                        <div className={`flex items-center justify-between gap-1 py-1.5 my-1.5 border-b ${cardHeaderBorder} shrink-0 overflow-hidden`}>
                                            <button
                                                type="button"
                                                aria-label="Horas anteriores"
                                                onClick={() => {
                                                    playAgendaSound('tick');
                                                    setSelectedAgendaHour(((highlightedHour - 4) % 24 + 24) % 24);
                                                }}
                                                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                                    darkMode ? 'hover:bg-white/10 text-white/65' : 'hover:bg-black/5 text-gray-500'
                                                }`}
                                            >
                                                <ChevronLeft size={13} />
                                            </button>
                                            <div className="flex items-center justify-between gap-0.5 flex-1 min-w-0">
                                                {hoursVisibleSlots.map((hs) => (
                                                    <button
                                                        key={hs.hour}
                                                        type="button"
                                                        onClick={() => {
                                                            playAgendaSound('tick');
                                                            setSelectedAgendaHour(hs.hour);
                                                            if (hs.matchingEventId) {
                                                                setSelectedEventId(hs.matchingEventId);
                                                            }
                                                        }}
                                                        className={`group min-h-[28px] flex-1 min-w-0 flex flex-col items-center justify-center px-1 py-1 rounded-xl transition-all duration-200 ${
                                                            hs.isSelected
                                                                ? (darkMode ? 'bg-blue-500/15' : 'bg-blue-500/10')
                                                                : (darkMode ? 'hover:bg-white/[0.05]' : 'hover:bg-black/[0.04]')
                                                        }`}
                                                    >
                                                        <span className={`text-[11px] font-bold tracking-tight tabular-nums transition-colors ${
                                                            hs.isSelected ? 'text-[#3B82F6]' : hs.hasEvents ? textColor : subTextColor
                                                        }`}>
                                                            {hs.label24}
                                                        </span>
                                                        <span className={`w-1 h-1 rounded-full mt-1 transition-all duration-300 ${
                                                            hs.isSelected
                                                                ? 'bg-[#3B82F6] scale-125 shadow-[0_0_6px_#3B82F6]'
                                                                : hs.hasEvents
                                                                    ? 'bg-[#3B82F6]/70'
                                                                    : 'bg-transparent'
                                                        }`} />
                                                    </button>
                                                ))}
                                            </div>
                                            <button
                                                type="button"
                                                aria-label="Próximas horas"
                                                onClick={() => {
                                                    playAgendaSound('tick');
                                                    setSelectedAgendaHour((highlightedHour + 4) % 24);
                                                }}
                                                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 transition-colors ${
                                                    darkMode ? 'hover:bg-white/10 text-white/65' : 'hover:bg-black/5 text-gray-500'
                                                }`}
                                            >
                                                <ChevronRight size={13} />
                                            </button>
                                        </div>
                                    </div>

                                    {/* Right/Bottom Column: Animated Vertical Timeline */}
                                    <div className={`flex-1 overflow-y-auto custom-scrollbar pr-1 space-y-2 pt-0.5 min-h-0 max-h-[320px] md:max-h-none ${showMonthGrid ? '@[520px]:col-span-7' : '@[520px]:col-span-12'}`}>
                                        {timelineEvents.length === 0 ? (
                                            <div className="h-full min-h-[152px] flex flex-col items-center justify-center text-center px-5 py-7">
                                                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center mb-3 ${darkMode ? 'bg-white/[0.06]' : 'bg-black/[0.04]'}`}>
                                                    <GoogleIcons.Calendar className="w-5 h-5 opacity-85" />
                                                </div>
                                                <p className={`text-[13px] font-semibold tracking-[-0.01em] ${textColor}`}>Nenhum compromisso agendado</p>
                                                <p className={`text-xs mt-1 max-w-[260px] leading-relaxed ${subTextColor}`}>
                                                    {cloudUser
                                                        ? 'Adicione um evento abaixo ou sincronize no seu perfil.'
                                                        : 'Entre com sua conta Google para carregar sua Agenda ou agende abaixo.'}
                                                </p>
                                                {!cloudUser && (
                                                    <button
                                                        type="button"
                                                        onClick={handleGoogleSignIn}
                                                        disabled={authBusy}
                                                        className={`mt-3.5 min-h-[34px] px-4 py-1.5 rounded-full text-xs font-semibold text-white transition-all active:scale-[0.98] disabled:opacity-60 shadow-sm ${
                                                            darkMode ? 'bg-[#0A84FF] hover:bg-[#2392FF]' : 'bg-[#0071E3] hover:bg-[#0077ED]'
                                                        }`}
                                                    >
                                                        Entrar com o Google
                                                    </button>
                                                )}
                                            </div>
                                        ) : timelineEvents.map((ev: CalendarEvent, idx: number) => {
                                            const eventKey = getCalendarEventKey(ev);
                                            const isSelected = ev.id === activeEventId || eventKey === activeEventId;
                                            const isLast = idx === timelineEvents.length - 1;
                                            const startTimeStr = new Date(ev.start).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false });
                                            const guests = Array.isArray(ev.guests) ? ev.guests : [];

                                            return (
                                                <div
                                                    key={eventKey}
                                                    onClick={() => {
                                                        if (!isSelected) {
                                                            playAgendaSound('select');
                                                            setSelectedEventId(eventKey);
                                                        } else {
                                                            playAgendaSound('tick');
                                                            openApp('calendar', { event: ev });
                                                        }
                                                    }}
                                                    className="flex items-stretch gap-2.5 @[320px]:gap-3 cursor-pointer group select-none min-w-0"
                                                >
                                                    <div className="flex flex-col items-center w-4 @[320px]:w-5 shrink-0 pt-2.5">
                                                        {isSelected ? (
                                                            <div className="relative flex items-center justify-center w-4 h-4 @[320px]:w-5 @[320px]:h-5 rounded-full border-2 border-[#3B82F6] bg-transparent shadow-[0_0_12px_rgba(59,130,246,0.45)] transition-all duration-300">
                                                                <span className="w-2 h-2 @[320px]:w-2.5 @[320px]:h-2.5 rounded-full bg-[#3B82F6] animate-pulse" />
                                                            </div>
                                                        ) : (
                                                            <div className="w-2.5 h-2.5 @[320px]:w-3 @[320px]:h-3 rounded-full border-2 border-[#3B82F6]/70 group-hover:border-[#3B82F6] group-hover:scale-110 transition-all duration-200" />
                                                        )}
                                                        {!isLast && (
                                                            <div className="w-[2px] flex-1 bg-gradient-to-b from-[#3B82F6]/70 to-[#3B82F6]/20 my-1.5 rounded-full" />
                                                        )}
                                                    </div>

                                                    {isSelected ? (
                                                        <div className="flex-1 min-w-0 rounded-[20px] p-3 @[340px]:p-3.5 bg-gradient-to-br from-[#3B82F6] via-[#2563EB] to-[#1D4ED8] text-white shadow-[0_14px_28px_-6px_rgba(37,99,235,0.55)] border border-white/25 transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]">
                                                            <div className="flex items-baseline justify-between gap-2 min-w-0">
                                                                <h4 className="font-bold text-xs @[320px]:text-sm text-white truncate">
                                                                    {ev.title}
                                                                </h4>
                                                                <span className="text-[10px] @[320px]:text-[11px] font-medium text-white/85 shrink-0">
                                                                    {startTimeStr}
                                                                </span>
                                                            </div>
                                                            {ev.description && (
                                                                <p className="text-[11px] text-white/85 leading-relaxed mt-1 line-clamp-2">{ev.description}</p>
                                                            )}
                                                            <p className="text-[11px] text-white/85 leading-relaxed mt-1 line-clamp-2 break-words">{eventMeta(ev)}</p>
                                                            <div className="flex items-center justify-between mt-2.5 gap-2">
                                                                <div className="flex items-center -space-x-2 overflow-hidden">
                                                                    {guests.slice(0, 4).map((g: EventGuest, gIdx: number) => {
                                                                        const guestLabel = g.name || g.email || 'Participante';
                                                                        const guestPalette = ['#0F9D58', '#F59E0B', '#EC4899', '#8B5CF6'];
                                                                        const guestAvatar = resolvePreferredAvatar([g.avatar], guestLabel, guestPalette[gIdx % guestPalette.length]);
                                                                        return (
                                                                            <img
                                                                                key={g.email || `${guestLabel}-${gIdx}`}
                                                                                src={guestAvatar}
                                                                                alt={guestLabel}
                                                                                title={g.name || g.email}
                                                                                referrerPolicy="no-referrer"
                                                                                onError={(e) => {
                                                                                    e.currentTarget.onerror = null;
                                                                                    e.currentTarget.src = makeInitialsAvatar(guestLabel, guestPalette[gIdx % guestPalette.length]);
                                                                                }}
                                                                                className="w-6 h-6 @[320px]:w-7 @[320px]:h-7 rounded-full object-cover ring-2 ring-white/60 shadow-sm transition-transform duration-200 hover:scale-115 hover:z-10"
                                                                            />
                                                                        );
                                                                    })}
                                                                    {guests.length > 4 && (
                                                                        <span className="w-6 h-6 @[320px]:w-7 @[320px]:h-7 rounded-full bg-white/20 backdrop-blur-md ring-2 ring-[#2563EB] text-[10px] font-bold flex items-center justify-center text-white">
                                                                            +{guests.length - 4}
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                <button
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        playAgendaSound('action');
                                                                        if (ev.meetLink) {
                                                                            openApp('meet', { event: ev });
                                                                        } else {
                                                                            openApp('calendar', { event: ev });
                                                                        }
                                                                    }}
                                                                    title={ev.meetLink ? 'Entrar na chamada Google Meet' : 'Ver detalhes do compromisso'}
                                                                    className="w-7 h-7 @[320px]:w-8 @[320px]:h-8 rounded-xl bg-white text-[#2563EB] shadow-md hover:scale-105 active:scale-95 transition-all flex items-center justify-center group/btn shrink-0"
                                                                >
                                                                    <svg
                                                                        viewBox="0 0 24 24"
                                                                        className="w-4 h-4 text-[#2563EB] transition-transform duration-500 group-hover/btn:rotate-90"
                                                                        fill="none"
                                                                        stroke="currentColor"
                                                                        strokeWidth="2.2"
                                                                        strokeLinecap="round"
                                                                    >
                                                                        <line x1="12" y1="3" x2="12" y2="6" />
                                                                        <line x1="12" y1="18" x2="12" y2="21" />
                                                                        <line x1="3" y1="12" x2="6" y2="12" />
                                                                        <line x1="18" y1="12" x2="21" y2="12" />
                                                                        <line x1="5.6" y1="5.6" x2="7.8" y2="7.8" />
                                                                        <line x1="16.2" y1="16.2" x2="18.4" y2="18.4" />
                                                                        <line x1="18.4" y1="5.6" x2="16.2" y2="7.8" />
                                                                        <line x1="7.8" y1="16.2" x2="5.6" y2="18.4" />
                                                                    </svg>
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="flex-1 min-w-0 rounded-2xl px-3 py-2 glass-item transition-all duration-200 group-hover:translate-x-0.5 flex flex-col justify-center">
                                                            <div className="flex items-baseline justify-between gap-2 min-w-0">
                                                                <h4 className={`font-bold text-xs ${textColor} truncate`}>
                                                                    {ev.title}
                                                                </h4>
                                                                <span className={`text-[10px] @[320px]:text-[11px] font-medium ${subTextColor} shrink-0`}>
                                                                    {startTimeStr}
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center justify-between gap-2 mt-0.5 min-w-0">
                                                                <p className={`text-[11px] ${subTextColor} truncate`}>
                                                                    {eventMeta(ev)}
                                                                </p>
                                                                {guests.length > 0 && (
                                                                    <div className="flex items-center -space-x-1.5 shrink-0 opacity-80 group-hover:opacity-100 transition-opacity">
                                                                        {guests.slice(0, 3).map((g: EventGuest, gIdx: number) => {
                                                                            const guestLabel = g.name || g.email || 'Participante';
                                                                            const guestAvatar = resolvePreferredAvatar([g.avatar], guestLabel);
                                                                            return (
                                                                                <img
                                                                                    key={g.email || `${guestLabel}-${gIdx}`}
                                                                                    src={guestAvatar}
                                                                                    alt={guestLabel}
                                                                                    referrerPolicy="no-referrer"
                                                                                    onError={(e) => {
                                                                                        e.currentTarget.onerror = null;
                                                                                        e.currentTarget.src = makeInitialsAvatar(guestLabel);
                                                                                    }}
                                                                                    className="w-4 h-4 rounded-full object-cover ring-1 ring-black/10 dark:ring-white/20"
                                                                                />
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Quick Event Creation Bar at bottom of Extended Calendar */}
                                <div className="mt-2 pt-2 border-t border-black/5 dark:border-white/5 flex items-center gap-1.5 shrink-0">
                                    <div className="flex-1 min-w-0 flex items-center glass-item rounded-xl px-1.5 h-9">
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (newQuickEventTitle.trim()) {
                                                    handleQuickAddAgendaEvent();
                                                } else {
                                                    quickEventInputRef.current?.focus();
                                                    addToast('Digite o nome do compromisso e pressione Enter.');
                                                }
                                            }}
                                            className={`w-7 h-7 flex items-center justify-center rounded-lg ${subTextColor} shrink-0 hover:bg-black/5 dark:hover:bg-white/10`}
                                            title="Adicionar compromisso"
                                            aria-label="Adicionar compromisso"
                                        >
                                            <Plus size={14} />
                                        </button>
                                        <input
                                            ref={quickEventInputRef}
                                            type="text"
                                            value={newQuickEventTitle}
                                            onChange={(e) => setNewQuickEventTitle(e.target.value)}
                                            onKeyDown={(e) => e.key === 'Enter' && handleQuickAddAgendaEvent()}
                                            placeholder="Agendar compromisso..."
                                            className={`flex-1 min-w-0 bg-transparent border-none outline-none text-xs px-1.5 ${textColor} ${darkMode ? 'placeholder:text-white/50' : 'placeholder:text-[#5f6368]'}`}
                                        />
                                    </div>
                                </div>
                            </div>
                        );
                    }

                    if (mod.id === 'inbox' || mod.id === 'tasks') {
                        return null;
                    }

                    return (
                        <div key={mod.id} {...commonDragProps} className={`${dragWrapperClasses} h-full flex-1 flex flex-col`}>
                            <PostItBoard
                                notes={sortedNotes}
                                darkMode={darkMode}
                                textColor={textColor}
                                subTextColor={subTextColor}
                                postItPalette={postItPalette}
                                onAddNote={handleAddPostItNote}
                                onUpdateNote={handleUpdatePostItNote}
                                onDeleteNote={handleDeletePostIt}
                                onTogglePin={handleTogglePinPostIt}
                                playSound={playAgendaSound}
                                moduleDragHandle={renderModuleDragControls(mod)}
                            />
                        </div>
                    );
                };

                const renderHomeKpiGrid = () => {
                    const ringRadius = 15;
                    const ringCircumference = 2 * Math.PI * ringRadius;
                    const ringDashOffset = ringCircumference * (1 - completionPct / 100);
                    const nextMeetingTime = nextUpcomingEvent
                        ? new Date(nextUpcomingEvent.start).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false })
                        : '';
                    const nextMeetingColor = nextUpcomingEvent
                        ? connectedAccounts.find(
                              (a) => a.id === normalizeAccountId(nextUpcomingEvent.accountId || nextUpcomingEvent.accountEmail || ''),
                          )?.color || pickAccountColor(nextUpcomingEvent.accountEmail || nextUpcomingEvent.title, connectedAccounts)
                        : '#1A73E8';

                    return (
                        <div
                            data-testid="home-kpi-grid"
                            className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 lg:gap-4 w-full"
                        >
                            {/* KPI 1: E-mails */}
                            <button
                                type="button"
                                data-testid="home-kpi-mail"
                                onClick={() => openApp('mail', data)}
                                className={`${glassCard} p-4 sm:p-5 text-left flex flex-col justify-between gap-3 cursor-pointer hover:scale-[1.01] transition-transform`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${cardIconBadge}`}>
                                            <GoogleIcons.Gmail className="w-4 h-4" />
                                        </div>
                                        <span className={`text-sm font-semibold ${textColor}`}>E-mails</span>
                                    </div>
                                    <span
                                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                            unreadInboxCount === 0
                                                ? darkMode
                                                    ? 'bg-emerald-500/20 text-emerald-300'
                                                    : 'bg-emerald-100 text-emerald-700'
                                                : darkMode
                                                ? 'bg-blue-500/20 text-blue-300'
                                                : 'bg-[#E8F0FE] text-[#174EA6]'
                                        }`}
                                    >
                                        {unreadInboxCount === 0 ? 'Em dia' : `${unreadInboxCount} ${unreadInboxCount === 1 ? 'novo' : 'novos'}`}
                                    </span>
                                </div>

                                <div>
                                    <div className="flex items-baseline gap-2">
                                        <span className={`text-3xl font-bold tracking-tight tabular-nums ${textColor}`}>
                                            {unreadInboxCount}
                                        </span>
                                        <span className={`text-xs font-medium ${subTextColor}`}>
                                            {unreadInboxCount === 1 ? 'não lido' : 'não lidos'}
                                        </span>
                                    </div>
                                    <p className={`text-xs mt-1 ${subTextColor}`}>
                                        {allEmails.length} na entrada · {starredInboxCount} com estrela
                                    </p>
                                </div>

                                {kpiMailAccounts.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {kpiMailAccounts.map((acc) => (
                                            <span
                                                key={acc.email}
                                                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                                    darkMode ? 'bg-white/[0.05] border-white/10 text-white/80' : 'bg-black/[0.03] border-black/10 text-gray-700'
                                                }`}
                                            >
                                                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                                                <span className="truncate max-w-[95px]">{formatShortAccountTag(acc.email)}</span>
                                                {acc.unread > 0 && <span className="font-semibold tabular-nums">{acc.unread}</span>}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </button>

                            {/* KPI 2: Atividades */}
                            <button
                                type="button"
                                data-testid="home-kpi-tasks"
                                onClick={() => openApp('tasks')}
                                className={`${glassCard} p-4 sm:p-5 text-left flex flex-col justify-between gap-3 cursor-pointer hover:scale-[1.01] transition-transform`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${cardIconBadge}`}>
                                            <GoogleIcons.Tasks className="w-4 h-4" />
                                        </div>
                                        <span className={`text-sm font-semibold ${textColor}`}>Atividades</span>
                                    </div>
                                    <div className="relative w-10 h-10 flex items-center justify-center shrink-0">
                                        <svg className="w-10 h-10 -rotate-90" viewBox="0 0 40 40">
                                            <circle
                                                cx="20"
                                                cy="20"
                                                r={ringRadius}
                                                fill="none"
                                                strokeWidth="3"
                                                className={darkMode ? 'stroke-white/10' : 'stroke-black/10'}
                                            />
                                            <circle
                                                cx="20"
                                                cy="20"
                                                r={ringRadius}
                                                fill="none"
                                                strokeWidth="3"
                                                strokeLinecap="round"
                                                strokeDasharray={ringCircumference}
                                                strokeDashoffset={ringDashOffset}
                                                className="stroke-[#1A73E8] transition-all duration-500"
                                            />
                                        </svg>
                                        <span className={`absolute text-[9px] font-bold tabular-nums leading-none ${textColor}`}>{completionPct}%</span>
                                    </div>
                                </div>

                                <div>
                                    <div className="flex items-baseline gap-2">
                                        <span className={`text-3xl font-bold tracking-tight tabular-nums ${textColor}`}>
                                            {pendingTasksCount}
                                        </span>
                                        <span className={`text-xs font-medium ${subTextColor}`}>
                                            {pendingTasksCount === 1 ? 'pendente' : 'pendentes'}
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                                                overdueTasksCount > 0
                                                    ? darkMode
                                                        ? 'bg-rose-500/20 text-rose-300'
                                                        : 'bg-rose-100 text-rose-700'
                                                    : darkMode
                                                    ? 'bg-white/10 text-white/65'
                                                    : 'bg-black/[0.05] text-gray-600'
                                            }`}
                                        >
                                            {overdueTasksCount} {overdueTasksCount === 1 ? 'atrasada' : 'atrasadas'}
                                        </span>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                                                darkMode ? 'bg-blue-500/20 text-blue-300' : 'bg-[#E8F0FE] text-[#174EA6]'
                                            }`}
                                        >
                                            {dueTodayTasksCount} hoje
                                        </span>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                                                darkMode ? 'bg-emerald-500/20 text-emerald-300' : 'bg-emerald-100 text-emerald-700'
                                            }`}
                                        >
                                            {completedTasksCount} {completedTasksCount === 1 ? 'feita' : 'feitas'}
                                        </span>
                                    </div>
                                </div>
                            </button>

                            {/* KPI 3: Google Chat */}
                            <button
                                type="button"
                                data-testid="home-kpi-chat"
                                onClick={() => openApp('chat')}
                                className={`${glassCard} p-4 sm:p-5 text-left flex flex-col justify-between gap-3 cursor-pointer hover:scale-[1.01] transition-transform`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${cardIconBadge}`}>
                                            <GoogleIcons.Chat className="w-4 h-4" />
                                        </div>
                                        <span className={`text-sm font-semibold ${textColor}`}>Google Chat</span>
                                    </div>
                                    <span
                                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                                            unreadChatsCount === 0
                                                ? darkMode
                                                    ? 'bg-emerald-500/20 text-emerald-300'
                                                    : 'bg-emerald-100 text-emerald-700'
                                                : darkMode
                                                ? 'bg-emerald-500/25 text-emerald-200'
                                                : 'bg-[#E6F4EA] text-[#0D652D]'
                                        }`}
                                    >
                                        {unreadChatsCount === 0
                                            ? 'Em dia'
                                            : unreadChatsCount === 1
                                            ? '1 não lida'
                                            : `${unreadChatsCount} não lidas`}
                                    </span>
                                </div>

                                <div>
                                    <div className="flex items-baseline gap-2">
                                        <span className={`text-3xl font-bold tracking-tight tabular-nums ${textColor}`}>
                                            {unreadChatsCount}
                                        </span>
                                        <span className={`text-xs font-medium ${subTextColor}`}>
                                            {unreadChatsCount === 1 ? 'mensagem nova' : 'mensagens novas'}
                                        </span>
                                    </div>
                                    <p className={`text-xs mt-1 truncate ${subTextColor}`}>
                                        {latestChatSpace
                                            ? `${allChatSpaces.length} conversas · ${latestChatSpace.displayName}`
                                            : `${allChatSpaces.length} conversas ativas`}
                                    </p>
                                </div>

                                {allChatSpaces.length > 0 && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {Array.from(
                                            new Map(
                                                allChatSpaces
                                                    .filter((s) => s.accountEmail)
                                                    .map((s) => [
                                                        s.accountEmail.toLowerCase(),
                                                        {
                                                            email: s.accountEmail,
                                                            color: s.accountColor || pickAccountColor(s.accountEmail, connectedAccounts),
                                                        },
                                                    ]),
                                            ).values(),
                                        )
                                            .slice(0, 3)
                                            .map((acc) => (
                                                <span
                                                    key={acc.email}
                                                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                                                        darkMode ? 'bg-white/[0.05] border-white/10 text-white/80' : 'bg-black/[0.03] border-black/10 text-gray-700'
                                                    }`}
                                                >
                                                    <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                                                    <span className="truncate max-w-[95px]">{formatShortAccountTag(acc.email)}</span>
                                                </span>
                                            ))}
                                    </div>
                                )}
                            </button>

                            {/* KPI 4: Seu dia */}
                            <button
                                type="button"
                                data-testid="home-kpi-day"
                                onClick={() => openApp(nextUpcomingEvent?.meetLink ? 'meet' : 'calendar')}
                                className={`${glassCard} p-4 sm:p-5 text-left flex flex-col justify-between gap-3 cursor-pointer hover:scale-[1.01] transition-transform`}
                            >
                                <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${cardIconBadge}`}>
                                            {nextUpcomingEvent?.meetLink ? (
                                                <GoogleIcons.Meet className="w-4 h-4" />
                                            ) : (
                                                <GoogleIcons.Calendar className="w-4 h-4" />
                                            )}
                                        </div>
                                        <span className={`text-sm font-semibold ${textColor}`}>Seu dia</span>
                                    </div>
                                    <span
                                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                                            darkMode ? 'bg-white/10 text-white/85' : 'bg-black/[0.05] text-gray-700'
                                        }`}
                                    >
                                        {todayEventsCount > 0 ? `${todayEventsCount} hoje` : 'Próximo'}
                                    </span>
                                </div>

                                <div>
                                    <div className="flex items-baseline gap-2">
                                        <span className={`text-3xl font-bold tracking-tight tabular-nums ${textColor}`}>
                                            {todayEventsCount}
                                        </span>
                                        <span className={`text-xs font-medium ${subTextColor}`}>
                                            {todayEventsCount === 1 ? 'compromisso hoje' : 'compromissos hoje'}
                                        </span>
                                    </div>
                                    {nextUpcomingEvent ? (
                                        <div className="flex items-center gap-1.5 mt-1.5 min-w-0">
                                            <span
                                                className="w-2 h-2 rounded-full shrink-0"
                                                style={{ backgroundColor: nextMeetingColor }}
                                            />
                                            <span className={`text-xs font-semibold tabular-nums shrink-0 ${textColor}`}>
                                                {todayEventsCount === 0
                                                    ? `${new Date(nextUpcomingEvent.start).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${nextMeetingTime}`
                                                    : nextMeetingTime}
                                            </span>
                                            <span className={`text-xs truncate ${subTextColor}`}>{nextUpcomingEvent.title}</span>
                                            {nextUpcomingEvent.meetLink && (
                                                <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-[#1A73E8]/15 text-[#1A73E8] shrink-0">
                                                    Meet
                                                </span>
                                            )}
                                        </div>
                                    ) : (
                                        <p className={`text-xs mt-1 ${subTextColor}`}>Agenda livre nos próximos dias</p>
                                    )}
                                </div>
                            </button>
                        </div>
                    );
                };

                const dockedRightModule = homeModules.find((m) => m.dockRight);
                const isAnyDockedRight = Boolean(dockedRightModule);
                const rightColSpan: ModuleSpan = isAnyDockedRight ? (dockedRightModule?.span || 4) : 4;
                const leftColSpan = (12 - rightColSpan) as ModuleSpan;
                const leftModules = homeModules.filter((m) => !m.dockRight);
                const postItModule = leftModules.find((m) => m.id === 'postits');

                return (
                    <div ref={homeGridRef} className="w-full flex-1 md:min-h-0 flex flex-col pb-2 gap-3">
                        {isAnyDockedRight && dockedRightModule ? (
                            <div
                                data-testid="home-active-widgets"
                                className={`w-full flex-1 md:min-h-0 flex flex-col md:grid md:grid-cols-12 gap-4 lg:gap-5 md:items-stretch transition-all duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] ${widgetTransitionTick > 0 ? (widgetTransitionTick % 2 === 1 ? 'animate-widget-switch-a' : 'animate-widget-switch-b') : ''} ${aiMode ? 'opacity-30 scale-[0.98] blur-sm pointer-events-none' : 'opacity-100 scale-100 blur-0'}`}
                            >
                                {/* Left / Center Workspace Area (Day KPIs Bento + Floating Post-its filling 100% of left space) */}
                                <div className={`col-span-12 ${getSpanClass(leftColSpan)} w-full md:min-h-0 flex flex-col gap-4 lg:gap-5`}>
                                    {renderHomeKpiGrid()}
                                    {postItModule && (
                                        <div className="w-full md:flex-1 min-h-[260px] flex flex-col">
                                            {renderModuleById(postItModule, true)}
                                        </div>
                                    )}
                                </div>

                                {/* Right Extended Column: Docked Module filling 100% height */}
                                <div className={`col-span-12 ${getSpanClass(rightColSpan)} w-full md:min-h-0 flex flex-col`}>
                                    {renderModuleById(dockedRightModule, true)}
                                </div>
                            </div>
                        ) : (
                            <div
                                data-testid="home-active-widgets"
                                className={`w-full flex-1 md:min-h-0 flex flex-col md:grid md:grid-cols-12 gap-4 lg:gap-5 auto-rows-min transition-all duration-700 ease-[cubic-bezier(0.23,1,0.32,1)] ${widgetTransitionTick > 0 ? (widgetTransitionTick % 2 === 1 ? 'animate-widget-switch-a' : 'animate-widget-switch-b') : ''} ${aiMode ? 'opacity-30 scale-[0.98] blur-sm pointer-events-none' : 'opacity-100 scale-100 blur-0'}`}
                            >
                                <div className="col-span-12">{renderHomeKpiGrid()}</div>
                                {homeModules.map((mod) => renderModuleById(mod, false))}
                            </div>
                        )}
                    </div>
                );
            })()}
        </div>

        {/* --- CHAT OVERLAY --- */}
        <div className={`absolute inset-0 w-full flex flex-col z-20 pointer-events-none ${aiMode ? 'pointer-events-auto' : ''}`}>
            <div className={`flex justify-end p-2 transition-opacity duration-500 ${aiMode ? 'opacity-100' : 'opacity-0'}`}>
                <button type="button" onClick={() => setAiMode(false)} className={`px-4 py-2 glass-control ${textColor} rounded-full transition flex items-center gap-2`}>
                    <span className="text-xs font-medium">Fechar Chat</span>
                    <X size={16} />
                </button>
            </div>
            <div ref={chatContainerRef} className={`flex-1 overflow-y-auto px-4 md:px-20 py-4 scroll-smooth transition-all duration-700 ${aiMode ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-10'}`}>
                {chatHistory.map((msg, i) => (
                    <div key={i} className={`flex w-full ${msg.role === 'user' ? 'justify-end' : 'justify-start'} mb-6`}>
                        {msg.role === 'assistant' && (
                            <div className="w-8 h-8 mr-3 rounded-full glass-control flex items-center justify-center shrink-0">
                                <GeminiLogo className="w-5 h-5" />
                            </div>
                        )}
                        <div className={`max-w-[80%] p-4 rounded-2xl text-[15px] leading-relaxed ${msg.role === 'user' ? (darkMode ? 'bg-[#4E79F3]/25 text-white rounded-tr-sm border border-white/15 backdrop-blur-xl' : 'bg-[#4E79F3] text-white rounded-tr-sm shadow-md') : `glass-surface ${textColor}`} rounded-tl-sm`}>
                            <div className="whitespace-pre-wrap">{msg.text}</div>
                            {msg.role === 'assistant' && Array.isArray(msg.sources) && msg.sources.length > 0 && (() => {
                                const safeSources = msg.sources
                                    .map((source) => {
                                        const rawUri = source.web?.uri || source.maps?.uri || '';
                                        const isMaps = Boolean(source.maps && !source.web?.uri);
                                        const label = source.web?.title || source.maps?.title || '';
                                        let safeHref = '';
                                        if (rawUri) {
                                            try {
                                                const parsed = new URL(rawUri);
                                                if (parsed.protocol === 'https:') {
                                                    safeHref = parsed.href;
                                                }
                                            } catch {
                                                safeHref = '';
                                            }
                                        }
                                        return { safeHref, label, isMaps };
                                    })
                                    .filter((s) => Boolean(s.safeHref || (s.isMaps && s.label)));
                                if (safeSources.length === 0) return null;
                                return (
                                    <div className={`mt-3 pt-2.5 border-t ${cardHeaderBorder} flex flex-wrap gap-1.5`}>
                                        {safeSources.map((src, sIdx) =>
                                            src.safeHref ? (
                                                <a
                                                    key={sIdx}
                                                    href={src.safeHref}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors ${
                                                        darkMode
                                                            ? 'bg-white/5 border-white/10 text-blue-300 hover:bg-white/10'
                                                            : 'bg-black/[0.04] border-black/10 text-blue-700 hover:bg-black/[0.08]'
                                                    }`}
                                                >
                                                    {src.isMaps ? <MapPin size={11} className="shrink-0 text-red-400" /> : <Globe size={11} className="shrink-0" />}
                                                    <span className="truncate max-w-[200px]">{src.label || src.safeHref}</span>
                                                    <ExternalLink size={10} className="shrink-0 opacity-70" />
                                                </a>
                                            ) : (
                                                <span
                                                    key={sIdx}
                                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border ${
                                                        darkMode
                                                            ? 'bg-white/5 border-white/10 text-white/80'
                                                            : 'bg-black/[0.04] border-black/10 text-black/80'
                                                    }`}
                                                >
                                                    <MapPin size={11} className="shrink-0 text-red-500" />
                                                    <span className="truncate max-w-[200px]">{src.label}</span>
                                                </span>
                                            ),
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                ))}
                {isTyping && <div className={`${subTextColor} pl-14 text-xs animate-pulse`}>Gemini está digitando...</div>}
                <div className="h-24"></div> 
            </div>
        </div>

        {/* BARRA DE ENTRADA CHAT */}
        <div className={`absolute left-0 right-0 mx-auto w-full max-w-3xl px-3 sm:px-0 z-30 transition-all duration-[800ms] ease-[cubic-bezier(0.23,1,0.32,1)] ${aiMode ? 'bottom-8 opacity-100 translate-y-0 pointer-events-auto' : 'bottom-[-100px] opacity-0 translate-y-10 pointer-events-none'}`}>
            <div className={`relative w-full rounded-full group transition-all duration-500 shadow-[0_0_50px_rgba(78,121,243,0.25)]`}>
                <div className={`absolute -inset-[2px] rounded-[32px] overflow-hidden pointer-events-none transition-opacity duration-500 ${aiMode && isInputFocused ? 'opacity-100' : 'opacity-0'}`}>
                    <div className="absolute top-1/2 left-1/2 w-[200%] h-[200%] -translate-x-1/2 -translate-y-1/2 animate-[spin_3s_linear_infinite]" style={{ background: 'conic-gradient(from 0deg, transparent 0 340deg, #4285F4 345deg, #EA4335 350deg, #FBBC05 355deg, #34A853 360deg)' }}></div>
                </div>
                <div className="relative flex items-center w-full transition-all duration-300 glass-surface rounded-full h-16 px-2">
                    <button type="button" aria-label="Nova conversa" title="Limpar conversa" onClick={() => setChatHistory([])} className={`p-3 rounded-full transition-colors glass-item ${textColor} ml-1 shrink-0`}><Plus size={24} /></button>
                    <input ref={inputRef} type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} placeholder="Digite uma mensagem ou comando (ex: criar documento)..." className={`flex-1 min-w-0 bg-transparent border-none outline-none ${darkMode ? 'text-[#E3E3E3] placeholder:text-white/40' : 'text-[#202124] placeholder:text-black/40'} px-3 h-12 text-base`} onFocus={() => setIsInputFocused(true)} onBlur={() => setIsInputFocused(false)} onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()} />
                    <div className="flex items-center gap-1 pr-1 shrink-0">
                        {searchQuery && <button type="button" aria-label="Enviar mensagem" onClick={(e) => { e.stopPropagation(); handleSendMessage(); }} className="p-2.5 bg-[#4E79F3] text-white hover:bg-blue-600 rounded-full transition shadow-lg mr-1"><ArrowRight size={20} /></button>}
                    </div>
                </div>
            </div>
        </div>

      </div>
      </>
      )}
    </div>
  );
}