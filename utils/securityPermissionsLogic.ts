import type {
  AccessLevel,
  AuditLog,
  DriveItem,
  LogStatus,
  Permission,
  ResourceType,
  SharedPermission,
} from './GASBridge';
import { sanitizeCsvCell } from './sanitize';

export interface ActiveSession {
  id: string;
  deviceName: string;
  platform: string;
  location: string;
  ipAddress: string;
  lastActive: string;
  isCurrent: boolean;
}

export interface ConnectedOAuthApp {
  id: string;
  name: string;
  developer: string;
  scopes: string[];
  grantedAt: string;
  riskLevel: 'low' | 'medium';
}

export interface DrivePermissionEntry {
  fileId: string;
  fileName: string;
  fileType: string;
  email: string;
  name: string;
  role: 'owner' | 'editor' | 'viewer';
}

export interface SecurityChecklistItem {
  id: string;
  title: string;
  description: string;
  passed: boolean;
  actionLabel?: string;
}

export const DEFAULT_ACTIVE_SESSIONS: ActiveSession[] = [
  {
    id: 'sess_current',
    deviceName: 'Esta sessão (Navegador Web)',
    platform: 'Desktop · Chromium',
    location: 'São Paulo, SP · Brasil',
    ipAddress: '187.45.101.20',
    lastActive: 'Ativo agora',
    isCurrent: true,
  },
  {
    id: 'sess_mac',
    deviceName: 'MacBook Pro 14"',
    platform: 'macOS Sequoia · Safari',
    location: 'São Paulo, SP · Brasil',
    ipAddress: '187.45.101.24',
    lastActive: 'Há 2 horas',
    isCurrent: false,
  },
  {
    id: 'sess_pixel',
    deviceName: 'Pixel 9 Pro',
    platform: 'Android 15 · Workspace App',
    location: 'Campinas, SP · Brasil',
    ipAddress: '201.18.44.91',
    lastActive: 'Ontem às 21:14',
    isCurrent: false,
  },
];

export const DEFAULT_OAUTH_APPS: ConnectedOAuthApp[] = [
  {
    id: 'oauth_figma',
    name: 'Figma Enterprise',
    developer: 'Figma, Inc.',
    scopes: ['Google Drive (somente leitura)', 'Perfil básico'],
    grantedAt: '12/10/2026',
    riskLevel: 'low',
  },
  {
    id: 'oauth_slack',
    name: 'Slack Workspace Bot',
    developer: 'Salesforce / Slack',
    scopes: ['Google Agenda (leitura e escrita)', 'Notificações do Gmail'],
    grantedAt: '03/11/2026',
    riskLevel: 'medium',
  },
  {
    id: 'oauth_linear',
    name: 'Linear Sync',
    developer: 'Linear Orbit, Inc.',
    scopes: ['Google Tarefas (leitura e escrita)', 'Google Docs (comentários)'],
    grantedAt: '10/11/2026',
    riskLevel: 'low',
  },
];

export function isValidSixDigitCode(code: string): boolean {
  return /^\d{6}$/.test(code.trim());
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_PERIOD_SECONDS = 30;

function rotl32(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

function sha1Bytes(input: Uint8Array): Uint8Array {
  const bitLen = input.length * 8;
  const totalLen = Math.ceil((input.length + 9) / 64) * 64;
  const padded = new Uint8Array(totalLen);
  padded.set(input);
  padded[input.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(totalLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(totalLen - 4, bitLen >>> 0, false);

  let h0 = 0x67452301;
  let h1 = 0xefcdab89;
  let h2 = 0x98badcfe;
  let h3 = 0x10325476;
  let h4 = 0xc3d2e1f0;
  const w = new Uint32Array(80);

  for (let offset = 0; offset < totalLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = dv.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 80; i += 1) {
      w[i] = rotl32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;

    for (let i = 0; i < 80; i += 1) {
      let f: number;
      let k: number;
      if (i < 20) {
        f = (b & c) | (~b & d);
        k = 0x5a827999;
      } else if (i < 40) {
        f = b ^ c ^ d;
        k = 0x6ed9eba1;
      } else if (i < 60) {
        f = (b & c) | (b & d) | (c & d);
        k = 0x8f1bbcdc;
      } else {
        f = b ^ c ^ d;
        k = 0xca62c1d6;
      }
      const temp = (rotl32(a, 5) + f + e + k + w[i]) >>> 0;
      e = d;
      d = c;
      c = rotl32(b, 30);
      b = a;
      a = temp;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
  }

  const out = new Uint8Array(20);
  const outView = new DataView(out.buffer);
  outView.setUint32(0, h0, false);
  outView.setUint32(4, h1, false);
  outView.setUint32(8, h2, false);
  outView.setUint32(12, h3, false);
  outView.setUint32(16, h4, false);
  return out;
}

function hmacSha1(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const normalizedKey = new Uint8Array(blockSize);
  const keySrc = key.length > blockSize ? sha1Bytes(key) : key;
  normalizedKey.set(keySrc);

  const inner = new Uint8Array(blockSize + message.length);
  const outer = new Uint8Array(blockSize + 20);
  for (let i = 0; i < blockSize; i += 1) {
    inner[i] = normalizedKey[i] ^ 0x36;
    outer[i] = normalizedKey[i] ^ 0x5c;
  }
  inner.set(message, blockSize);
  outer.set(sha1Bytes(inner), blockSize);
  return sha1Bytes(outer);
}

export function decodeBase32(secret: string): Uint8Array {
  const clean = (secret || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  if (!clean) return new Uint8Array(0);
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Generates an RFC 6238 HMAC-SHA1 6-digit TOTP code for a Base32 secret at a given timestamp.
 */
export function generateTotpCode(
  secret: string,
  nowMs = Date.now(),
  periodSec = TOTP_PERIOD_SECONDS,
): string {
  const key = decodeBase32(secret);
  if (key.length === 0) return '';
  const counter = Math.floor(Math.max(0, nowMs) / 1000 / periodSec);
  const counterBuf = new Uint8Array(8);
  const dv = new DataView(counterBuf.buffer);
  dv.setUint32(0, Math.floor(counter / 0x100000000), false);
  dv.setUint32(4, counter >>> 0, false);

  const digest = hmacSha1(key, counterBuf);
  const offset = digest[19] & 0x0f;
  const binary =
    ((digest[offset] & 0x7f) << 24) |
    ((digest[offset + 1] & 0xff) << 16) |
    ((digest[offset + 2] & 0xff) << 8) |
    (digest[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function getTotpRemainingSeconds(
  nowMs = Date.now(),
  periodSec = TOTP_PERIOD_SECONDS,
): number {
  const elapsed = Math.floor(Math.max(0, nowMs) / 1000) % periodSec;
  return periodSec - elapsed;
}

export function buildOtpAuthUri(
  secret: string,
  accountLabel: string,
  issuer = 'Google OS',
): string {
  const cleanSecret = (secret || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  const safeAccount = (accountLabel || 'conta@workspace.os').trim();
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(safeAccount)}`;
  return `otpauth://totp/${label}?secret=${cleanSecret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${TOTP_PERIOD_SECONDS}`;
}

export function derivePreviewTotpCode(secret: string, nowMs = Date.now()): string {
  return generateTotpCode(secret, nowMs);
}

export function verifyTotpCode(
  secret: string,
  code: string,
  nowMs = Date.now(),
  skewWindows = 1,
): boolean {
  const clean = code.trim();
  if (!isValidSixDigitCode(clean)) return false;
  if (decodeBase32(secret).length === 0) return false;
  const stepMs = TOTP_PERIOD_SECONDS * 1000;
  for (let offset = -skewWindows; offset <= skewWindows; offset += 1) {
    const candidate = generateTotpCode(secret, nowMs + offset * stepMs);
    if (candidate && constantTimeEqual(clean, candidate)) {
      return true;
    }
  }
  return false;
}

export function generateBackupCodes(_seedText = '', count = 6, _rotation = 0): string[] {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || typeof cryptoObj.getRandomValues !== 'function') {
    throw new Error('Gerador criptográfico seguro indisponível neste ambiente.');
  }
  const codes = new Set<string>();
  const buf = new Uint32Array(2);
  while (codes.size < count) {
    cryptoObj.getRandomValues(buf);
    const partA = String(buf[0] % 10000).padStart(4, '0');
    const partB = String(buf[1] % 10000).padStart(4, '0');
    codes.add(`${partA}-${partB}`);
  }
  return Array.from(codes);
}

export function calculateSecurityScore(checklist: SecurityChecklistItem[]): {
  passed: number;
  total: number;
  percentage: number;
} {
  const total = checklist.length;
  const passed = checklist.filter((item) => item.passed).length;
  const percentage = total === 0 ? 100 : Math.round((passed / total) * 100);
  return { passed, total, percentage };
}

export function filterAuditLogs(
  logs: AuditLog[],
  query: string,
  status: 'ALL' | LogStatus
): AuditLog[] {
  const q = query.trim().toLowerCase();
  return logs.filter((log) => {
    if (status !== 'ALL' && log.status !== status) return false;
    if (!q) return true;
    const haystack = `${log.action} ${log.details} ${log.ipAddress} ${log.status}`.toLowerCase();
    return haystack.includes(q);
  });
}

export function auditLogsToCsv(logs: AuditLog[]): string {
  const esc = (val: string) => `"${sanitizeCsvCell(String(val ?? '')).replace(/"/g, '""')}"`;
  const header = ['id', 'timestamp', 'action', 'status', 'ipAddress', 'details'].join(',');
  const rows = logs.map((l) =>
    [l.id, l.timestamp, l.action, l.status, l.ipAddress, l.details].map(esc).join(',')
  );
  return [header, ...rows].join('\n');
}

export function evaluateSecurityChecklist(params: {
  mfaEnabled: boolean;
  activeSessionsCount: number;
  oauthAppsCount: number;
  blockedAttacksCount: number;
  workspaceScopesCount?: number;
}): SecurityChecklistItem[] {
  const scopesCount = Math.max(0, params.workspaceScopesCount ?? 0);
  const scopeLabel = scopesCount === 1 ? 'escopo autorizado' : 'escopos autorizados';
  const appLabel =
    params.oauthAppsCount === 1
      ? '1 aplicativo externo conectado'
      : `${params.oauthAppsCount} aplicativos externos conectados`;
  const oauthDescription =
    scopesCount > 0
      ? params.oauthAppsCount === 0
        ? `Sessão Google Workspace com ${scopesCount} ${scopeLabel} e nenhum aplicativo de terceiros.`
        : `Sessão Workspace (${scopesCount} escopos) e ${appLabel}.`
      : params.oauthAppsCount <= 3
        ? `${params.oauthAppsCount === 1 ? '1 aplicativo externo' : `${params.oauthAppsCount} aplicativos externos`} com escopo mínimo.`
        : `${params.oauthAppsCount} aplicativos externos conectados.`;

  return [
    {
      id: 'chk_mfa',
      title: 'Verificação em duas etapas (TOTP)',
      description: params.mfaEnabled
        ? 'Proteção multifator ativa para ações críticas desta central na sessão atual.'
        : 'Ative o 2FA para exigir código temporário nesta central durante a sessão.',
      passed: params.mfaEnabled,
      actionLabel: params.mfaEnabled ? undefined : 'Configurar 2FA',
    },
    {
      id: 'chk_sessions',
      title: 'Sessões e dispositivos monitorados',
      description:
        params.activeSessionsCount <= 2
          ? `${
              params.activeSessionsCount === 1
                ? '1 sessão ativa'
                : `${params.activeSessionsCount} sessões ativas`
            } sob controle.`
          : `${params.activeSessionsCount} dispositivos autenticados: revise sessões antigas.`,
      passed: params.activeSessionsCount <= 2,
      actionLabel: params.activeSessionsCount <= 2 ? undefined : 'Encerrar antigas',
    },
    {
      id: 'chk_oauth',
      title: 'Integrações OAuth e escopos autorizados',
      description: oauthDescription,
      passed: params.oauthAppsCount <= 3,
    },
    {
      id: 'chk_audit',
      title: 'Auditoria e bloqueio de anomalias',
      description:
        params.blockedAttacksCount > 0
          ? `${
              params.blockedAttacksCount === 1
                ? '1 tentativa bloqueada e registrada'
                : `${params.blockedAttacksCount} tentativas bloqueadas e registradas`
            } no log.`
          : 'Nenhuma tentativa suspeita não tratada no registro atual.',
      passed: true,
    },
  ];
}

export function revokeActiveSession(sessions: ActiveSession[], sessionId: string): ActiveSession[] {
  return sessions.filter((s) => s.id !== sessionId || s.isCurrent);
}

export function revokeOtherSessions(sessions: ActiveSession[]): ActiveSession[] {
  return sessions.filter((s) => s.isCurrent);
}

export function revokeOAuthGrant(apps: ConnectedOAuthApp[], appId: string): ConnectedOAuthApp[] {
  return apps.filter((a) => a.id !== appId);
}

export function extractDrivePermissionRows(files: DriveItem[]): DrivePermissionEntry[] {
  const rows: DrivePermissionEntry[] = [];
  for (const file of files) {
    if (file.trashed) continue;
    const perms: Permission[] = file.sharedWith || [];
    for (const p of perms) {
      if (p.role === 'owner') continue;
      rows.push({
        fileId: file.id,
        fileName: file.name,
        fileType: file.type,
        email: p.email,
        name: p.name,
        role: p.role,
      });
    }
  }
  return rows;
}

export function isExternalCollaborator(email: string, ownerEmail: string): boolean {
  const cleanEmail = email.trim().toLowerCase();
  const cleanOwner = ownerEmail.trim().toLowerCase();
  const emailDomain = cleanEmail.split('@')[1] || '';
  const ownerDomain = cleanOwner.split('@')[1] || '';
  if (!emailDomain || !ownerDomain) return false;
  return emailDomain !== ownerDomain;
}

export function getLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function validateShareRuleInput(
  email: string,
  ownerEmail: string,
  expiresAt?: string,
  todayIso?: string
): { valid: boolean; error?: string } {
  const clean = email.trim().toLowerCase();
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return { valid: false, error: 'Informe um e-mail de colaborador válido.' };
  }
  if (clean === ownerEmail.trim().toLowerCase()) {
    return { valid: false, error: 'Você não pode criar uma regra de compartilhamento para o próprio e-mail.' };
  }
  if (expiresAt) {
    const today = todayIso || getLocalIsoDate();
    if (expiresAt < today) {
      return { valid: false, error: 'A data de expiração não pode estar no passado.' };
    }
  }
  return { valid: true };
}

export function filterWorkspacePermissions(
  permissions: SharedPermission[],
  query: string,
  resourceFilter: 'ALL' | ResourceType,
  accessFilter: 'ALL' | AccessLevel = 'ALL'
): SharedPermission[] {
  const q = query.trim().toLowerCase();
  return permissions.filter((perm) => {
    if (resourceFilter !== 'ALL' && perm.resourceType !== resourceFilter && perm.resourceType !== 'all') {
      return false;
    }
    if (accessFilter !== 'ALL' && perm.accessLevel !== accessFilter) return false;
    if (!q) return true;
    const text = `${perm.collaboratorEmail} ${perm.ownerEmail} ${perm.resourceType} ${perm.accessLevel}`.toLowerCase();
    return text.includes(q);
  });
}

export function filterDrivePermissionRows(
  rows: DrivePermissionEntry[],
  query: string,
  accessFilter: 'ALL' | AccessLevel = 'ALL'
): DrivePermissionEntry[] {
  const q = query.trim().toLowerCase();
  return rows.filter((r) => {
    if (accessFilter === 'write' && r.role !== 'editor') return false;
    if (accessFilter === 'read' && r.role !== 'viewer') return false;
    if (!q) return true;
    return `${r.fileName} ${r.email} ${r.name} ${r.role}`.toLowerCase().includes(q);
  });
}

export function permissionsToCsv(
  driveRows: DrivePermissionEntry[],
  workspacePerms: SharedPermission[],
  receivedPerms: SharedPermission[] = []
): string {
  const esc = (val: string) => `"${sanitizeCsvCell(String(val ?? '')).replace(/"/g, '""')}"`;
  const header = ['origem', 'recurso', 'colaborador', 'nivel', 'expiracao'].join(',');
  const formatWorkspaceRow = (origin: string, p: SharedPermission, email: string) =>
    [
      origin,
      formatResourceTypeLabel(p.resourceType),
      email,
      p.accessLevel === 'write' ? 'Editor' : 'Leitor',
      p.expiresAt || '',
    ]
      .map(esc)
      .join(',');
  const rows = [
    ...driveRows.map((r) =>
      ['Drive', r.fileName, r.email, r.role === 'editor' ? 'Editor' : 'Leitor', ''].map(esc).join(',')
    ),
    ...workspacePerms.map((p) => formatWorkspaceRow('Workspace', p, p.collaboratorEmail)),
    ...receivedPerms.map((p) => formatWorkspaceRow('Recebido', p, p.ownerEmail)),
  ];
  return [header, ...rows].join('\n');
}

export function formatResourceTypeLabel(resourceType: ResourceType): string {
  switch (resourceType) {
    case 'all':
      return 'Workspace completo';
    case 'calendar':
      return 'Google Agenda';
    case 'tasks':
      return 'Google Tarefas';
    case 'drive':
      return 'Drive & Arquivos';
    case 'notes':
      return 'Google Keep';
    default:
      return resourceType;
  }
}

export function formatAccessLevelLabel(level: AccessLevel): string {
  return level === 'write' ? 'Editor (Leitura e escrita)' : 'Leitor (Somente leitura)';
}
