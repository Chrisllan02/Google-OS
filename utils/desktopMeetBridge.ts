import { buildOfficialMeetUrl } from './meetLogic';

export interface EmbeddedMeetBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface GoogleOsDesktopBridge {
  isElectron: boolean;
  openMeetEmbedded: (url: string, bounds: EmbeddedMeetBounds) => Promise<{ ok: boolean; error?: string }>;
  updateMeetBounds: (bounds: EmbeddedMeetBounds) => void;
  closeMeetEmbedded: () => Promise<{ ok: boolean }>;
  onMeetClosed?: (callback: () => void) => () => void;
}

declare global {
  interface Window {
    googleOsDesktop?: GoogleOsDesktopBridge;
  }
}

export function isDesktopShellAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.googleOsDesktop?.isElectron);
}

export async function openOfficialMeetInDesktop(
  codeOrUrl: string,
  bounds: EmbeddedMeetBounds
): Promise<{ ok: boolean; url?: string; error?: string }> {
  const safeUrl = buildOfficialMeetUrl(codeOrUrl);
  if (!safeUrl) {
    return { ok: false, error: 'Link do Google Meet inválido.' };
  }
  if (!isDesktopShellAvailable() || !window.googleOsDesktop) {
    return { ok: false, url: safeUrl, error: 'Aplicativo desktop não detectado.' };
  }
  const result = await window.googleOsDesktop.openMeetEmbedded(safeUrl, bounds);
  return { ...result, url: safeUrl };
}

export function updateOfficialMeetBounds(bounds: EmbeddedMeetBounds): void {
  if (!isDesktopShellAvailable() || !window.googleOsDesktop) return;
  window.googleOsDesktop.updateMeetBounds(bounds);
}

export async function closeOfficialMeetInDesktop(): Promise<void> {
  if (!isDesktopShellAvailable() || !window.googleOsDesktop) return;
  await window.googleOsDesktop.closeMeetEmbedded();
}
