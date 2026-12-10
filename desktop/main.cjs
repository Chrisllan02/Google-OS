const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  WebContentsView,
  BrowserView,
  ipcMain,
  session,
  shell,
} = require('electron');

const ALLOWED_MEDIA_PERMISSIONS = new Set([
  'media',
  'mediaKeySystem',
  'audioCapture',
  'videoCapture',
  'display-capture',
  'notifications',
  'fullscreen',
  'clipboard-read',
  'clipboard-sanitized-write',
]);

let mainWindow = null;
let meetView = null;

function isAllowedOfficialMeetUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' && parsed.hostname === 'meet.google.com';
  } catch {
    return false;
  }
}

function isAllowedAuthPopupUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    return (
      parsed.hostname === 'accounts.google.com' ||
      parsed.hostname.endsWith('.firebaseapp.com')
    );
  } catch {
    return false;
  }
}

function isAllowedAppNavigationUrl(rawUrl, allowedOrigin) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'file:') return true;
    if (allowedOrigin && parsed.origin === allowedOrigin) return true;
    if (parsed.protocol === 'https:' && parsed.hostname === 'accounts.google.com') return true;
    return false;
  } catch {
    return false;
  }
}

function safeOpenExternal(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      shell.openExternal(parsed.toString()).catch(() => {});
    }
  } catch {
    // Reject malformed or dangerous schemes (file://, smb://, ms-msdt:, etc.)
  }
}

function sanitizeBounds(bounds) {
  if (!bounds || typeof bounds !== 'object') {
    return { x: 0, y: 56, width: 960, height: 640 };
  }
  const toInt = (val, fallback, min) => {
    const n = Number(val);
    return Number.isFinite(n) ? Math.max(min, Math.round(n)) : fallback;
  };
  return {
    x: toInt(bounds.x, 0, 0),
    y: toInt(bounds.y, 56, 0),
    width: toInt(bounds.width, 960, 320),
    height: toInt(bounds.height, 640, 240),
  };
}

function configurePermissions(targetSession, allowMeetOnly) {
  targetSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (!ALLOWED_MEDIA_PERMISSIONS.has(permission)) {
      return callback(false);
    }
    const url = webContents.getURL();
    if (allowMeetOnly) {
      return callback(isAllowedOfficialMeetUrl(url) || url.startsWith('https://accounts.google.com/'));
    }
    return callback(
      url.startsWith('http://localhost:') ||
        url.startsWith('file://') ||
        isAllowedOfficialMeetUrl(url)
    );
  });
}

function closeMeetView() {
  if (!meetView || !mainWindow || mainWindow.isDestroyed()) {
    meetView = null;
    return;
  }
  try {
    if (typeof mainWindow.contentView?.removeChildView === 'function' && meetView instanceof WebContentsView) {
      mainWindow.contentView.removeChildView(meetView);
    } else if (typeof mainWindow.removeBrowserView === 'function') {
      mainWindow.removeBrowserView(meetView);
    }
  } catch {
    // ignore detach errors during shutdown
  }
  try {
    meetView.webContents?.destroy();
  } catch {
    // ignore destroy race
  }
  meetView = null;
}

function openMeetView(rawUrl, rawBounds) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { ok: false, error: 'Janela principal indisponível.' };
  }
  if (!isAllowedOfficialMeetUrl(rawUrl)) {
    return { ok: false, error: 'Apenas links oficiais https://meet.google.com são permitidos.' };
  }

  closeMeetView();

  const meetSession = session.fromPartition('persist:google-meet');
  configurePermissions(meetSession, true);

  const webPreferences = {
    partition: 'persist:google-meet',
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  };

  if (typeof WebContentsView === 'function' && mainWindow.contentView) {
    meetView = new WebContentsView({ webPreferences });
    mainWindow.contentView.addChildView(meetView);
  } else {
    meetView = new BrowserView({ webPreferences });
    mainWindow.addBrowserView(meetView);
  }

  meetView.setBounds(sanitizeBounds(rawBounds));

  // Keep Google OAuth popups working inside the Meet session while sending arbitrary external links to the system browser
  meetView.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedAuthPopupUrl(url) || isAllowedOfficialMeetUrl(url)) {
      return { action: 'allow' };
    }
    safeOpenExternal(url);
    return { action: 'deny' };
  });

  meetView.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedOfficialMeetUrl(targetUrl) && !isAllowedAuthPopupUrl(targetUrl)) {
      event.preventDefault();
      safeOpenExternal(targetUrl);
    }
  });

  meetView.webContents.loadURL(rawUrl).catch(() => {});
  return { ok: true };
}

function createMainWindow() {
  const defaultSession = session.defaultSession;
  configurePermissions(defaultSession, false);

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 620,
    title: 'Google OS',
    backgroundColor: '#111317',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const devUrl = process.env.GOOGLE_OS_URL;
  const distIndex = path.resolve(__dirname, '..', 'dist', 'index.html');
  const initialUrl = devUrl || (fs.existsSync(distIndex) ? null : 'http://localhost:5173');
  const allowedAppOrigin = initialUrl ? new URL(initialUrl).origin : null;

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedOfficialMeetUrl(url)) {
      openMeetView(url, { x: 0, y: 56, width: mainWindow.getBounds().width, height: mainWindow.getBounds().height - 56 });
      return { action: 'deny' };
    }
    if (isAllowedAuthPopupUrl(url) || (allowedAppOrigin && url.startsWith(`${allowedAppOrigin}/api/auth/google/`))) {
      return { action: 'allow' };
    }
    safeOpenExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedAppNavigationUrl(targetUrl, allowedAppOrigin)) {
      event.preventDefault();
      safeOpenExternal(targetUrl);
    }
  });

  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else if (fs.existsSync(distIndex)) {
    mainWindow.loadFile(distIndex);
  } else {
    mainWindow.loadURL('http://localhost:5173');
  }

  mainWindow.on('closed', () => {
    closeMeetView();
    mainWindow = null;
  });
}

ipcMain.handle('meet:open', (_event, payload) => {
  return openMeetView(payload?.url, payload?.bounds);
});

ipcMain.on('meet:resize', (_event, bounds) => {
  if (meetView && mainWindow && !mainWindow.isDestroyed()) {
    meetView.setBounds(sanitizeBounds(bounds));
  }
});

ipcMain.handle('meet:close', () => {
  closeMeetView();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('meet:closed');
  }
  return { ok: true };
});

app.whenReady().then(() => {
  createMainWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
