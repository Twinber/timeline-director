const { app, BrowserWindow, ipcMain, protocol, net, Menu } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { WebSocketServer } = require('ws');

// 1. Hardware acceleration & Chromium flags
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-zero-copy');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// 2. Register privileged custom scheme for local media streaming
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media-file',
    privileges: {
      secure: true,
      standard: true,
      supportFetchAPI: true,
      bypassCSP: true,
      stream: true
    }
  }
]);

let mainWindow = null;
let wss = null;
let wsRetryTimer = null;
const wsClients = new Set();
const WS_PORT = 49152;
const WS_HOST = '127.0.0.1';

/**
 * Broadcast payload to all connected MCP WebSocket clients.
 * @param {object|string} payload
 */
function broadcastToMCPClients(payload) {
  const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
  for (const client of wsClients) {
    if (client.readyState === 1) { // 1 = WebSocket.OPEN
      try {
        client.send(data);
      } catch (err) {
        console.error('[WebSocket] Failed to send to client:', err.message);
      }
    }
  }
}

/**
 * Initialize embedded WebSocket server on port 49152.
 * Includes graceful EADDRINUSE handling with 3000ms retry backoff.
 */
function initWebSocketServer() {
  if (wss) {
    try {
      wss.close();
    } catch (_) {}
    wss = null;
  }

  try {
    wss = new WebSocketServer({ port: WS_PORT, host: WS_HOST });

    wss.on('listening', () => {
      console.log(`[WebSocket] Server listening on ws://${WS_HOST}:${WS_PORT}`);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('ws:status', {
          status: 'listening',
          host: WS_HOST,
          port: WS_PORT
        });
      }
    });

    wss.on('connection', (ws, req) => {
      wsClients.add(ws);
      const clientIp = req.socket.remoteAddress;
      console.log(`[WebSocket] MCP client connected from ${clientIp} (active: ${wsClients.size})`);

      // Send initial connection handshake
      const ack = {
        type: 'connection_ack',
        app: 'Timeline Director Suite',
        port: WS_PORT,
        connectedAt: new Date().toISOString()
      };
      ws.send(JSON.stringify(ack));

      ws.on('message', (rawMessage) => {
        let parsed;
        try {
          parsed = JSON.parse(rawMessage.toString());
        } catch (parseErr) {
          console.warn('[WebSocket] Received malformed JSON:', rawMessage.toString());
          ws.send(JSON.stringify({
            status: 'error',
            error: `Invalid JSON payload: ${parseErr.message}`
          }));
          return;
        }

        // Forward to renderer process via IPC
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('mcp-command', parsed);
        } else {
          ws.send(JSON.stringify({
            status: 'error',
            error: 'Renderer window not available',
            requestId: parsed.requestId || null
          }));
        }
      });

      ws.on('close', () => {
        wsClients.delete(ws);
        console.log(`[WebSocket] MCP client disconnected (active: ${wsClients.size})`);
      });

      ws.on('error', (err) => {
        console.warn('[WebSocket] Client socket error:', err.message);
        wsClients.delete(ws);
      });
    });

    wss.on('error', (err) => {
      console.error(`[WebSocket] Server error on port ${WS_PORT}:`, err.message);
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('ws:status', {
          status: 'error',
          code: err.code,
          message: err.message
        });
      }

      if (err.code === 'EADDRINUSE') {
        console.warn(`[WebSocket] Port ${WS_PORT} is in use. Retrying in 3000ms...`);
        if (wss) {
          try {
            wss.close();
          } catch (_) {}
          wss = null;
        }
        clearTimeout(wsRetryTimer);
        wsRetryTimer = setTimeout(initWebSocketServer, 3000);
      }
    });
  } catch (err) {
    console.error('[WebSocket] Initialization error:', err.message);
    clearTimeout(wsRetryTimer);
    wsRetryTimer = setTimeout(initWebSocketServer, 3000);
  }
}

/**
 * Create and configure main application window.
 */
function createMainWindow() {
  Menu.setApplicationMenu(null);

  mainWindow = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    title: 'Timeline Director Suite — La Mesa de Dirección de la Lira',
    backgroundColor: '#0a0b10',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webSecurity: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Intercept F11 (toggle fullscreen) and Escape (exit fullscreen)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown') {
      if (input.key === 'F11') {
        event.preventDefault();
        mainWindow.setFullScreen(!mainWindow.isFullScreen());
      } else if (input.key === 'Escape' && mainWindow.isFullScreen()) {
        event.preventDefault();
        mainWindow.setFullScreen(false);
      }
    }
  });

  mainWindow.on('enter-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('fullscreen:changed', true);
    }
  });

  mainWindow.on('leave-full-screen', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('fullscreen:changed', false);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// 3. Register media-file:// protocol handler
function registerMediaProtocol() {
  protocol.handle('media-file', async (request) => {
    try {
      const urlObj = new URL(request.url);
      let filePath = decodeURIComponent(urlObj.pathname);
      // Handle host if present (e.g., media-file://path/to/file)
      if (urlObj.host && urlObj.host !== 'localhost' && !filePath.startsWith('/' + urlObj.host)) {
        filePath = '/' + urlObj.host + filePath;
      }
      const fileUrl = pathToFileURL(filePath).toString();
      return await net.fetch(fileUrl);
    } catch (err) {
      console.error('[Protocol] Failed to load media-file URL:', request.url, err.message);
      return new Response(`Media file not found: ${err.message}`, { status: 404 });
    }
  });
}

// 4. Setup IPC communication
function setupIPC() {
  // Fullscreen IPC endpoints
  ipcMain.handle('fullscreen:toggle', () => {
    if (!mainWindow) return false;
    const nextState = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(nextState);
    return nextState;
  });

  ipcMain.handle('fullscreen:set', (_event, value) => {
    if (!mainWindow) return false;
    mainWindow.setFullScreen(Boolean(value));
    return mainWindow.isFullScreen();
  });

  ipcMain.handle('fullscreen:get', () => {
    return mainWindow ? mainWindow.isFullScreen() : false;
  });

  // System and verified default media paths
  ipcMain.handle('system:get-info', () => {
    return {
      platform: process.platform,
      arch: process.arch,
      versions: process.versions,
      defaultPaths: {
        audioMaster: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Nova_and_Vega_-_Awaken_the_Lyre_toma1.wav',
        videoPreview: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/video/preview/Awaken_The_Lyre_Master_Preview_Animatic_1080p.mp4',
        scoreAbc: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Take_1_partitura.abc',
        subtitlesAss: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/subtitles_awaken_the_lyre.ass',
        keyframesDir: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes',
        characterSheetsDir: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets'
      }
    };
  });

  // MCP outbound handlers from renderer
  ipcMain.on('mcp-response', (_event, response) => {
    broadcastToMCPClients(response);
  });

  ipcMain.on('mcp-state-update', (_event, state) => {
    broadcastToMCPClients({
      type: 'state-update',
      timestamp: Date.now(),
      data: state
    });
  });
}

// 5. App lifecycle
app.whenReady().then(() => {
  registerMediaProtocol();
  setupIPC();
  createMainWindow();
  initWebSocketServer();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('will-quit', () => {
  clearTimeout(wsRetryTimer);
  if (wss) {
    try {
      wss.close();
    } catch (_) {}
    wss = null;
  }
  wsClients.clear();
});
