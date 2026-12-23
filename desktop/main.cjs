const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  WebContentsView,
  BrowserView,
  dialog,
  ipcMain,
  session,
  shell,
} = require('electron');
const { startStaticServer } = require('./staticServer.cjs');

// Fixed port: the origin keys localStorage and the Google OAuth authorized origins.
const LOCAL_PORT = Number(process.env.GOOGLE_OS_PORT) || 41783;
let localServer = null;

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
    if (allowedOrigin && parsed.origin === allowedOrigin) return true;
    if (parsed.protocol === 'https:' && parsed.hostname === 'accounts.google.com') return true;
    return false;
  } catch {
    return false;
  }
}

function isAllowedAppOrigin(rawUrl, allowedOrigin) {
  try {
    return Boolean(allowedOrigin) && new URL(rawUrl).origin === allowedOrigin;
  } catch {
    return false;
  }
}

function isAuthorizedRendererEvent(event) {
  if (!mainWindow || event?.sender !== mainWindow.webContents) return false;
  return isAllowedAppOrigin(event?.senderFrame?.url, mainWindow.__allowedAppOrigin);
}

function safeOpenExternal(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return;
  try {
    const parsed = new URL(rawUrl.trim());
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol === 'https:' || isLocalHttp) {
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

function configurePermissions(targetSession, allowMeetOnly, allowedOrigin) {
  targetSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (!ALLOWED_MEDIA_PERMISSIONS.has(permission)) {
      return callback(false);
    }
    const url = webContents.getURL();
    if (allowMeetOnly) {
      return callback(isAllowedOfficialMeetUrl(url) || url.startsWith('https://accounts.google.com/'));
    }
    const requester = details?.requestingUrl || url;
    return callback(isAllowedAppOrigin(requester, allowedOrigin) || isAllowedOfficialMeetUrl(requester));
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

function guardPopups(webContents, allowedOrigin) {
  webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedOfficialMeetUrl(url)) {
      openMeetView(url, { x: 0, y: 56, width: mainWindow.getBounds().width, height: mainWindow.getBounds().height - 56 });
      return { action: 'deny' };
    }
    // about:blank: login popups are opened empty and then redirected to Google.
    if (
      url === 'about:blank' ||
      isAllowedAuthPopupUrl(url) ||
      url.startsWith(`${allowedOrigin}/api/auth/google/`)
    ) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          webPreferences: { preload: undefined, contextIsolation: true, nodeIntegration: false, sandbox: true },
        },
      };
    }
    safeOpenExternal(url);
    return { action: 'deny' };
  });
  webContents.on('did-create-window', (child) => guardPopups(child.webContents, allowedOrigin));
}

async function resolveAppUrl() {
  if (process.env.GOOGLE_OS_URL) {
    try {
      const parsed = new URL(process.env.GOOGLE_OS_URL);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString();
    } catch {
      // fall through to the local build
    }
  }
  const distDir = path.resolve(__dirname, '..', 'dist');
  if (!fs.existsSync(path.join(distDir, 'index.html'))) return 'http://localhost:3000';
  if (!localServer) localServer = await startStaticServer(distDir, LOCAL_PORT);
  // localhost (not 127.0.0.1) is an authorized Firebase Auth domain by default.
  return `http://localhost:${LOCAL_PORT}`;
}

async function createMainWindow() {
  const appUrl = await resolveAppUrl();
  const allowedAppOrigin = new URL(appUrl).origin;
  configurePermissions(session.defaultSession, false, allowedAppOrigin);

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

  mainWindow.__allowedAppOrigin = allowedAppOrigin;
  guardPopups(mainWindow.webContents, allowedAppOrigin);

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    if (!isAllowedAppNavigationUrl(targetUrl, allowedAppOrigin)) {
      event.preventDefault();
      safeOpenExternal(targetUrl);
    }
  });

  mainWindow.loadURL(appUrl);

  mainWindow.on('closed', () => {
    closeMeetView();
    mainWindow = null;
  });
}

ipcMain.handle('meet:open', (event, payload) => {
  if (!isAuthorizedRendererEvent(event)) {
    return { ok: false, error: 'Origem não autorizada para abrir o Google Meet.' };
  }
  return openMeetView(payload?.url, payload?.bounds);
});

ipcMain.on('meet:resize', (event, bounds) => {
  if (!isAuthorizedRendererEvent(event)) {
    return;
  }
  if (meetView && !mainWindow.isDestroyed()) {
    meetView.setBounds(sanitizeBounds(bounds));
  }
});

ipcMain.handle('meet:close', (event) => {
  if (!isAuthorizedRendererEvent(event)) {
    return { ok: false };
  }
  closeMeetView();
  if (!mainWindow.isDestroyed()) {
    mainWindow.webContents.send('meet:closed');
  }
  return { ok: true };
});

function openMainWindow() {
  createMainWindow().catch((err) => {
    dialog.showErrorBox('Google OS', `Não foi possível iniciar na porta ${LOCAL_PORT}: ${err.message}`);
    app.quit();
  });
}

// A second instance could not bind the fixed port.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) {
      if (app.isReady()) openMainWindow();
      return;
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.whenReady().then(() => {
    openMainWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) openMainWindow();
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
