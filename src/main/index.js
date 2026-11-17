const { app, BrowserWindow, ipcMain, protocol, net, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');
const { pathToFileURL } = require('url');
const { WebSocketServer } = require('ws');

// 1. Hardware acceleration & Chromium flags
if (app && app.commandLine) {
  app.commandLine.appendSwitch('enable-gpu-rasterization');
  app.commandLine.appendSwitch('enable-zero-copy');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
}

// 2. Register privileged custom scheme for local media streaming
if (protocol && protocol.registerSchemesAsPrivileged) {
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
}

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

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    console.log(`[Renderer L${level}] ${message} (${sourceId}:${line})`);
  });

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

function getMediaMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.mp4': return 'video/mp4';
    case '.webm': return 'video/webm';
    case '.wav': return 'audio/wav';
    case '.mp3': return 'audio/mpeg';
    case '.aac': return 'audio/aac';
    case '.ogg': return 'audio/ogg';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.webp': return 'image/webp';
    case '.svg': return 'image/svg+xml';
    default: return 'application/octet-stream';
  }
}

function parseRangeHeader(rangeHeader, fileSize) {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const parts = rangeHeader.replace(/bytes=/, '').split('-');
  const start = parseInt(parts[0], 10);
  const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;

  if (isNaN(start) || start < 0 || start >= fileSize || end >= fileSize || start > end) {
    return { error: 'Range Not Satisfiable', status: 416 };
  }

  const chunkSize = (end - start) + 1;
  return {
    status: 206,
    start,
    end,
    chunkSize,
    contentRange: `bytes ${start}-${end}/${fileSize}`
  };
}

// 3. Register media-file:// protocol handler with full Byte-Range (HTTP 206) support
function registerMediaProtocol() {
  protocol.handle('media-file', async (request) => {
    try {
      const urlObj = new URL(request.url);
      let filePath = decodeURIComponent(urlObj.pathname);
      // Handle host if present (e.g., media-file://path/to/file)
      if (urlObj.host && urlObj.host !== 'localhost' && !filePath.startsWith('/' + urlObj.host)) {
        filePath = '/' + urlObj.host + filePath;
      }

      if (!fs.existsSync(filePath)) {
        // Fallback check for legacy turnaround names
        const canonicalBase = '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets';
        if (/turnaround_vega/i.test(filePath)) {
          filePath = path.join(canonicalBase, 'Vega_Character_Sheet_13views.png');
        } else if (/turnaround_nova/i.test(filePath)) {
          filePath = path.join(canonicalBase, 'Nova_Character_Sheet_13views.png');
        } else if (/turnaround_twinber/i.test(filePath)) {
          filePath = path.join(canonicalBase, 'Twinber_Character_Sheet_13views.png');
        }
      }

      if (!fs.existsSync(filePath)) {
        return new Response(`Media file not found: ${filePath}`, { status: 404 });
      }

      const stat = await fs.promises.stat(filePath);
      const fileSize = stat.size;
      const mime = getMediaMimeType(filePath);
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const range = parseRangeHeader(rangeHeader, fileSize);
        if (range.status === 416) {
          return new Response('Requested range not satisfiable', {
            status: 416,
            headers: {
              'Content-Range': `bytes */${fileSize}`,
              'Accept-Ranges': 'bytes'
            }
          });
        }

        const nodeStream = fs.createReadStream(filePath, { start: range.start, end: range.end });
        const webStream = Readable.toWeb(nodeStream);

        return new Response(webStream, {
          status: 206,
          statusText: 'Partial Content',
          headers: {
            'Content-Range': range.contentRange,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(range.chunkSize),
            'Content-Type': mime
          }
        });
      } else {
        const nodeStream = fs.createReadStream(filePath);
        const webStream = Readable.toWeb(nodeStream);
        return new Response(webStream, {
          status: 200,
          headers: {
            'Content-Length': String(fileSize),
            'Content-Type': mime,
            'Accept-Ranges': 'bytes'
          }
        });
      }
    } catch (err) {
      console.error('[Protocol] Failed to load media-file URL:', request.url, err.message);
      return new Response(`Media file error: ${err.message}`, { status: 500 });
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

  // Project persistence & native dialogs
  const DEFAULT_PROJECTS_DIR = '/home/twinber/Nova/iaLabs/timeline_projects';
  const CANONICAL_PROJECT_PATH = path.join(DEFAULT_PROJECTS_DIR, '05-Awaken-The-Lyre', 'project.json');

  function getSettingsPath() {
    const userData = app && app.getPath ? app.getPath('userData') : path.join(process.env.HOME || '/home/twinber', '.config', 'timeline-director');
    return path.join(userData, 'settings.json');
  }

  function loadSettings() {
    try {
      const p = getSettingsPath();
      if (fs.existsSync(p)) {
        return JSON.parse(fs.readFileSync(p, 'utf8'));
      }
    } catch (err) {
      console.warn('[Settings] Failed to load settings:', err.message);
    }
    return { recentProjects: [], lastOpenProject: CANONICAL_PROJECT_PATH };
  }

  function saveSettings(settings) {
    try {
      const p = getSettingsPath();
      fs.mkdirSync(path.dirname(p), { recursive: true });
      const tmp = `${p}.tmp_${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
      fs.renameSync(tmp, p);
    } catch (err) {
      console.error('[Settings] Failed to save settings:', err.message);
    }
  }

  function addRecentProject(filePath) {
    if (!filePath) return;
    const settings = loadSettings();
    let recents = Array.isArray(settings.recentProjects) ? settings.recentProjects : [];
    recents = [filePath, ...recents.filter(p => p !== filePath)].slice(0, 10);
    settings.recentProjects = recents;
    settings.lastOpenProject = filePath;
    saveSettings(settings);
  }

  function atomicSaveProject(filePath, data) {
    if (!filePath) throw new Error('Ruta de archivo requerida para guardar el proyecto');
    const dir = path.dirname(filePath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp_${Date.now()}_${Math.floor(Math.random() * 10000)}`);
    const content = typeof data === 'string' ? data : JSON.stringify(data, null, 2);
    const fd = fs.openSync(tmpPath, 'w');
    try {
      fs.writeSync(fd, content, 0, 'utf8');
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmpPath, filePath);
    addRecentProject(filePath);
    return { success: true, path: filePath, timestamp: Date.now() };
  }

  function createProjectTemplate() {
    return {
      project_name: "Nuevo Proyecto",
      version: "1.0.0",
      currentTime: 0.0,
      smpte: "00:00:00:00",
      frame: 0,
      duration: 60.0,
      fps: 30.0,
      bpm: 120.0,
      mode: "MODE_B",
      playbackState: "paused",
      currentBar: 1,
      activeShotId: 1,
      shots: [
        {
          id: 1,
          name: "Plano 01",
          title: "Plano 01 — Escena Inicial",
          start_time: 0.0,
          end_time: 60.0,
          duration: 60.0,
          section: "ESCENA 1",
          singer: "instrumental",
          has_singing: false,
          image_path: "",
          prompt: "Plano general de apertura cinematográfica.",
          reference_images: [],
          spatial_anchor: "Encuadre equilibrado en tercios.",
          environment: "ESTADO_01",
          cast: []
        }
      ],
      cast: {},
      media: {
        audio_master: "",
        video_preview: "",
        score_abc: "",
        subtitles_ass: "",
        duration_seconds: 60.0,
        fps: 30.0,
        bpm: 120.0
      },
      atmosphere: [
        {
          id: "atm_1",
          start_time: 0.0,
          end_time: 60.0,
          state: "ESTADO_01",
          color_temp: "5500K",
          prompt: "Iluminación natural balanceada."
        }
      ],
      subtitles: []
    };
  }

  ipcMain.handle('project:getInitial', async () => {
    const settings = loadSettings();
    let targetPath = settings.lastOpenProject || CANONICAL_PROJECT_PATH;
    if (fs.existsSync(targetPath)) {
      try {
        const raw = fs.readFileSync(targetPath, 'utf8');
        return { path: targetPath, data: JSON.parse(raw) };
      } catch (err) {
        console.warn(`[Project] Error loading last project ${targetPath}:`, err.message);
      }
    }
    if (fs.existsSync(CANONICAL_PROJECT_PATH)) {
      try {
        const raw = fs.readFileSync(CANONICAL_PROJECT_PATH, 'utf8');
        return { path: CANONICAL_PROJECT_PATH, data: JSON.parse(raw) };
      } catch (_) {}
    }
    return { path: null, data: createProjectTemplate() };
  });

  ipcMain.handle('project:open', async (_event, filePath) => {
    let chosenPath = filePath;
    if (!chosenPath) {
      if (!mainWindow) return { canceled: true };
      const res = await dialog.showOpenDialog(mainWindow, {
        title: 'Abrir Proyecto de Timeline Director',
        defaultPath: DEFAULT_PROJECTS_DIR,
        properties: ['openFile'],
        filters: [
          { name: 'Timeline Projects (*.json, *.tlproj)', extensions: ['json', 'tlproj'] },
          { name: 'Todos los archivos', extensions: ['*'] }
        ]
      });
      if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
        return { canceled: true };
      }
      chosenPath = res.filePaths[0];
    }

    try {
      const raw = fs.readFileSync(chosenPath, 'utf8');
      const data = JSON.parse(raw);
      addRecentProject(chosenPath);
      return { canceled: false, path: chosenPath, data };
    } catch (err) {
      return { canceled: false, error: err.message };
    }
  });

  ipcMain.handle('project:save', async (_event, { filePath, data }) => {
    try {
      if (!filePath) {
        return { error: 'No se ha especificado ruta para guardar el proyecto.' };
      }
      return atomicSaveProject(filePath, data);
    } catch (err) {
      return { error: err.message };
    }
  });

  ipcMain.handle('project:saveAs', async (_event, { data, defaultName }) => {
    if (!mainWindow) return { canceled: true };
    const safeName = (defaultName || 'nuevo_proyecto').replace(/[/\\?%*:|"<>]/g, '_');
    const targetDir = path.join(DEFAULT_PROJECTS_DIR, safeName);
    const defaultTarget = path.join(targetDir, 'project.json');

    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Guardar Proyecto Como...',
      defaultPath: defaultTarget,
      filters: [
        { name: 'Timeline Project (*.json)', extensions: ['json', 'tlproj'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    });

    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }

    try {
      const saveRes = atomicSaveProject(res.filePath, data);
      return { canceled: false, path: res.filePath, ...saveRes };
    } catch (err) {
      return { canceled: false, error: err.message };
    }
  });

  ipcMain.handle('project:getRecent', async () => {
    const settings = loadSettings();
    const recents = Array.isArray(settings.recentProjects) ? settings.recentProjects : [];
    return recents.filter(p => fs.existsSync(p));
  });

  ipcMain.handle('project:new', async () => {
    return { data: createProjectTemplate() };
  });

  ipcMain.handle('dialog:openImage', async (_event, options = {}) => {
    if (!mainWindow) return { canceled: true };
    const defaultSheetsDir = '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets';
    const initialDir = (options && options.defaultPath) || (fs.existsSync(defaultSheetsDir) ? defaultSheetsDir : DEFAULT_PROJECTS_DIR);
    const dialogTitle = (options && options.title) || 'Seleccionar Imagen';
    const res = await dialog.showOpenDialog(mainWindow, {
      title: dialogTitle,
      defaultPath: initialDir,
      properties: ['openFile'],
      filters: [
        { name: 'Imágenes (*.png, *.jpg, *.jpeg, *.webp)', extensions: ['png', 'jpg', 'jpeg', 'webp'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { canceled: true };
    }
    return { canceled: false, filePath: res.filePaths[0] };
  });
}

// 5. App lifecycle
if (app && app.whenReady) {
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
}

// 6. Test exports for test runners
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    getMediaMimeType,
    parseRangeHeader
  };
}
