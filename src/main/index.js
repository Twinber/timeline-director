const { app, BrowserWindow, ipcMain, protocol, net, Menu, dialog, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, spawnSync, execSync, exec } = require('child_process');
const { Readable } = require('stream');
const { pathToFileURL } = require('url');
const { WebSocketServer } = require('ws');
const { buildMontage, resolveMontageSegments, formatFfconcatPath } = require('./montage_builder');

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
    },
    {
      scheme: 'media',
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

  const appIconPath = path.join(__dirname, '../../assets/icons/icon.png');
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    title: 'Timeline Director Suite — La Mesa de Dirección de la Lira',
    backgroundColor: '#0a0b10',
    icon: fs.existsSync(appIconPath) ? appIconPath : undefined,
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

// 3. Register media-file:// and media:// protocol handlers with full Byte-Range (HTTP 206) support
function resolveMediaUrlToFilePath(rawUrl, platform = process.platform) {
  const urlObj = new URL(rawUrl);
  let filePath = decodeURIComponent(urlObj.pathname);

  if (platform === 'win32') {
    if (!urlObj.host && /^\/[A-Za-z]:[\\/]/.test(filePath)) {
      filePath = filePath.slice(1);
    } else if (urlObj.host && /^[A-Za-z]$/.test(urlObj.host)) {
      filePath = `${urlObj.host.toUpperCase()}:${filePath}`;
    } else if (urlObj.host && urlObj.host !== 'localhost') {
      filePath = `//${urlObj.host}${filePath}`;
    }
    return path.win32.normalize(filePath);
  }

  if (urlObj.host && urlObj.host !== 'localhost' && !filePath.startsWith('/' + urlObj.host)) {
    filePath = '/' + urlObj.host + filePath;
  }
  return filePath;
}

function registerMediaProtocol() {
  const handleMediaRequest = async (request) => {
    try {
      const filePath = resolveMediaUrlToFilePath(request.url);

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
      console.error('[Protocol] Failed to load media URL:', request.url, err.message);
      return new Response(`Media file error: ${err.message}`, { status: 500 });
    }
  };

  protocol.handle('media-file', handleMediaRequest);
  protocol.handle('media', handleMediaRequest);
}

// Default filesystem paths helper (injectable for isolated testing)
function getWorkPaths(homeDir = os.homedir()) {
  const workDir = path.join(homeDir, '.timeline-director');
  return {
    workDir,
    configFile: path.join(workDir, 'config.json'),
    defaultProjectsDir: path.join(workDir, 'projects'),
    castLibraryPath: path.join(workDir, 'cast_library.json')
  };
}

function loadConfig(paths = getWorkPaths()) {
  try {
    if (fs.existsSync(paths.configFile)) {
      return JSON.parse(fs.readFileSync(paths.configFile, 'utf8'));
    }
  } catch (err) {
    console.warn('[Config] Failed to load config:', err.message);
  }
  return {
    version: '1.0.0',
    projects_dir: paths.defaultProjectsDir,
    last_opened_project: null,
    recent_projects: [],
    cast_library_path: paths.castLibraryPath
  };
}

function loadSettings(paths = getWorkPaths()) {
  const cfg = loadConfig(paths);
  return {
    recentProjects: cfg.recent_projects || cfg.recentProjects || [],
    lastOpenProject: cfg.last_opened_project || cfg.lastOpenProject || null
  };
}

function resolveInitialProject(paths = getWorkPaths()) {
  const settings = loadSettings(paths);
  const targetPath = settings.lastOpenProject;
  if (targetPath && typeof targetPath === 'string' && fs.existsSync(targetPath)) {
    try {
      const raw = fs.readFileSync(targetPath, 'utf8');
      const data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        return { path: targetPath, data };
      }
    } catch (err) {
      console.warn(`[Project] Error loading last project ${targetPath}:`, err.message);
    }
  }
  return { path: null, data: null };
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

  // Work directory, configuration and project persistence
  const WORK_PATHS = getWorkPaths();
  const WORK_DIR = WORK_PATHS.workDir;
  const CONFIG_FILE = WORK_PATHS.configFile;
  const DEFAULT_PROJECTS_DIR = WORK_PATHS.defaultProjectsDir;
  const CAST_LIBRARY_PATH = WORK_PATHS.castLibraryPath;

  function saveConfig(config) {
    try {
      fs.mkdirSync(WORK_DIR, { recursive: true });
      const tmp = `${CONFIG_FILE}.tmp_${Date.now()}`;
      fs.writeFileSync(tmp, JSON.stringify(config, null, 2), 'utf8');
      fs.renameSync(tmp, CONFIG_FILE);
    } catch (err) {
      console.error('[Config] Failed to save config:', err.message);
    }
  }

  function saveSettings(settings) {
    const cfg = loadConfig(WORK_PATHS);
    if (settings.recentProjects !== undefined) cfg.recent_projects = settings.recentProjects;
    if (settings.lastOpenProject !== undefined) cfg.last_opened_project = settings.lastOpenProject;
    saveConfig(cfg);
  }

  function addRecentProject(filePath) {
    if (!filePath) return;
    const cfg = loadConfig(WORK_PATHS);
    let recents = Array.isArray(cfg.recent_projects) ? cfg.recent_projects : [];
    recents = [filePath, ...recents.filter(p => p !== filePath)].slice(0, 10);
    cfg.recent_projects = recents;
    cfg.recentProjects = recents;
    cfg.last_opened_project = filePath;
    cfg.lastOpenProject = filePath;
    saveConfig(cfg);
  }

  // System and verified default media paths
  ipcMain.handle('system:get-info', () => {
    const config = loadConfig();
    const lastProj = config.last_opened_project || config.lastOpenProject;
    return {
      platform: process.platform,
      arch: process.arch,
      versions: process.versions,
      workDir: WORK_DIR,
      projectsDir: config.projects_dir || DEFAULT_PROJECTS_DIR,
      configFile: CONFIG_FILE,
      lastOpenedProject: lastProj || null,
      castLibraryPath: config.cast_library_path || CAST_LIBRARY_PATH,
      defaultPaths: {
        workDir: WORK_DIR,
        projectsDir: config.projects_dir || DEFAULT_PROJECTS_DIR,
        castLibraryPath: config.cast_library_path || CAST_LIBRARY_PATH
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
          cast: []
        }
      ],
      cast: {},
      media: {
        audio_master: "",
        video_preview: "",
        montage_video: "",
        score_abc: "",
        subtitles_ass: "",
        duration_seconds: 60.0,
        fps: 30.0,
        bpm: 120.0
      },
      subtitles: [],
      effects: []
    };
  }

  ipcMain.handle('project:getInitial', async () => {
    return resolveInitialProject(WORK_PATHS);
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

  // Shared Cast Assets Library
  function loadCastLibrary() {
    try {
      if (fs.existsSync(CAST_LIBRARY_PATH)) {
        return JSON.parse(fs.readFileSync(CAST_LIBRARY_PATH, 'utf8'));
      }
    } catch (err) {
      console.warn('[CastLibrary] Error reading user cast library:', err.message);
    }
    return {};
  }

  function saveCastLibrary(library) {
    try {
      const dir = path.dirname(CAST_LIBRARY_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(CAST_LIBRARY_PATH, JSON.stringify(library, null, 2), 'utf8');
      return true;
    } catch (err) {
      console.error('[CastLibrary] Error saving cast library:', err.message);
      return false;
    }
  }

  ipcMain.handle('cast:getLibrary', async () => {
    return loadCastLibrary();
  });

  ipcMain.handle('cast:saveToLibrary', async (_event, charData) => {
    if (!charData || !charData.name) return false;
    const lib = loadCastLibrary();
    lib[charData.name] = { ...charData };
    saveCastLibrary(lib);
    return true;
  });

  ipcMain.handle('cast:removeFromLibrary', async (_event, charName) => {
    if (!charName) return false;
    const lib = loadCastLibrary();
    if (lib[charName]) {
      delete lib[charName];
      saveCastLibrary(lib);
      return true;
    }
    return false;
  });

  ipcMain.handle('dialog:openImage', async (_event, options = {}) => {
    if (!mainWindow) return { canceled: true };
    const initialDir = (options && options.defaultPath) || DEFAULT_PROJECTS_DIR;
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

  ipcMain.handle('dialog:openAudio', async (_event, options = {}) => {
    if (!mainWindow) return { canceled: true };
    const config = loadConfig();
    const initialDir = (options && options.defaultPath) || config.projects_dir || DEFAULT_PROJECTS_DIR;
    const dialogTitle = (options && options.title) || 'Seleccionar Pista de Audio Maestro';
    const res = await dialog.showOpenDialog(mainWindow, {
      title: dialogTitle,
      defaultPath: initialDir,
      properties: ['openFile'],
      filters: [
        { name: 'Audio (*.wav, *.mp3, *.flac, *.ogg, *.m4a, *.aac)', extensions: ['wav', 'mp3', 'flac', 'ogg', 'm4a', 'aac'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { canceled: true };
    }
    return { canceled: false, filePath: res.filePaths[0] };
  });

  ipcMain.handle('dialog:openScore', async (_event, options = {}) => {
    if (!mainWindow) return { canceled: true };
    const config = loadConfig();
    const initialDir = (options && options.defaultPath) || config.projects_dir || DEFAULT_PROJECTS_DIR;
    const dialogTitle = (options && options.title) || 'Seleccionar Partitura Musical ABC';
    const res = await dialog.showOpenDialog(mainWindow, {
      title: dialogTitle,
      defaultPath: initialDir,
      properties: ['openFile'],
      filters: [
        { name: 'Partitura ABC (*.abc, *.txt)', extensions: ['abc', 'txt'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { canceled: true };
    }
    return { canceled: false, filePath: res.filePaths[0] };
  });

  ipcMain.handle('dialog:openVideo', async (_event, options = {}) => {
    if (!mainWindow) return { canceled: true };
    const config = loadConfig();
    const initialDir = (options && options.defaultPath) || config.projects_dir || DEFAULT_PROJECTS_DIR;
    const dialogTitle = (options && options.title) || 'Seleccionar Vídeo Animatic / Previsualización';
    const res = await dialog.showOpenDialog(mainWindow, {
      title: dialogTitle,
      defaultPath: initialDir,
      properties: ['openFile'],
      filters: [
        { name: 'Vídeo (*.mp4, *.mov, *.webm, *.mkv)', extensions: ['mp4', 'mov', 'webm', 'mkv'] },
        { name: 'Todos los archivos', extensions: ['*'] }
      ]
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { canceled: true };
    }
    return { canceled: false, filePath: res.filePaths[0] };
  });

  ipcMain.handle('fs:readFileText', async (_event, filePath) => {
    if (!filePath || typeof filePath !== 'string') {
      return { error: 'Ruta no válida' };
    }
    try {
      if (!fs.existsSync(filePath)) {
        return { error: 'El archivo no existe' };
      }
      const content = fs.readFileSync(filePath, 'utf8');
      return { success: true, content };
    } catch (err) {
      return { error: err.message };
    }
  });

  // ==========================================================================
  // Video Preview Versions & Local Animatic Generator (FFmpeg Local Preview)
  // ==========================================================================

  ipcMain.handle('preview:listVersions', async (_event, options = {}) => {
    try {
      let previewDir = null;
      const currentPath = options.currentPreviewPath;
      const projectPath = options.projectPath;

      if (currentPath && typeof currentPath === 'string') {
        const dir = path.dirname(currentPath);
        if (fs.existsSync(dir)) {
          previewDir = dir;
        }
      }

      if (!previewDir && projectPath && typeof projectPath === 'string') {
        const cand1 = path.join(path.dirname(projectPath), 'video', 'preview');
        const cand2 = path.join(path.dirname(projectPath), 'preview');
        const cand3 = path.join(path.dirname(projectPath), 'previews');
        if (fs.existsSync(cand1)) previewDir = cand1;
        else if (fs.existsSync(cand2)) previewDir = cand2;
        else if (fs.existsSync(cand3)) previewDir = cand3;
      }

      if (!previewDir || !fs.existsSync(previewDir)) {
        return { success: false, versions: [], directory: previewDir || '' };
      }

      const files = fs.readdirSync(previewDir);
      const videoExts = ['.mp4', '.mov', '.mkv', '.webm'];
      const versions = [];

      for (const f of files) {
        const ext = path.extname(f).toLowerCase();
        if (!videoExts.includes(ext)) continue;
        const fullPath = path.join(previewDir, f);
        try {
          const stat = fs.statSync(fullPath);
          const sizeMB = (stat.size / (1024 * 1024)).toFixed(1);
          const isActive = Boolean(currentPath && path.resolve(currentPath) === path.resolve(fullPath));
          
          let label = f;
          if (f.toLowerCase().includes('master')) {
            label = `Master Original (${f})`;
          } else {
            const verMatch = f.match(/v(\d+)/i);
            if (verMatch) {
              label = `Versión ${verMatch[1]} (${f})`;
            }
          }

          versions.push({
            name: f,
            label: label,
            path: fullPath,
            sizeBytes: stat.size,
            sizeFormatted: `${sizeMB} MB`,
            mtime: stat.mtime.toISOString(),
            isActive: isActive
          });
        } catch (_) {}
      }

      // Sort: active first, then newest first
      versions.sort((a, b) => new Date(b.mtime) - new Date(a.mtime));

      return {
        success: true,
        directory: previewDir,
        currentPath: currentPath || '',
        versions
      };
    } catch (err) {
      console.error('[Preview] listVersions error:', err);
      return { success: false, error: err.message, versions: [] };
    }
  });

  ipcMain.handle('preview:generateLocal', async (_event, params = {}) => {
    if (!mainWindow) return { success: false, error: 'Ventana no disponible' };

    try {
      const projectData = params.projectData;
      if (!projectData || !Array.isArray(projectData.shots) || projectData.shots.length === 0) {
        return { success: false, error: 'No hay planos en el proyecto para generar el preview' };
      }

      // 1. Determine output directory
      let outDir = null;
      if (projectData.media && projectData.media.video_preview && typeof projectData.media.video_preview === 'string') {
        const dir = path.dirname(projectData.media.video_preview);
        if (fs.existsSync(dir)) outDir = dir;
      }
      if (!outDir && params.projectPath && typeof params.projectPath === 'string') {
        outDir = path.join(path.dirname(params.projectPath), 'video', 'preview');
      }
      if (!outDir) {
        outDir = path.join(DEFAULT_PROJECTS_DIR, 'preview');
      }
      fs.mkdirSync(outDir, { recursive: true });

      // 2. Determine unique version filename to GUARANTEE NO OVERWRITE
      const existingFiles = fs.readdirSync(outDir);
      let highestVer = 1;
      for (const f of existingFiles) {
        const m = f.match(/v(\d+)/i);
        if (m) {
          const num = parseInt(m[1], 10);
          if (num >= highestVer) highestVer = num;
        }
      }
      const nextVer = highestVer + 1;
      const now = new Date();
      const ts = now.toISOString().replace(/[-:]/g, '').replace('T', '_').split('.')[0];
      
      let baseName = (params.customName && params.customName.trim())
        ? params.customName.trim().replace(/[^a-zA-Z0-9_-]/g, '_')
        : `preview_v${String(nextVer).padStart(2, '0')}_${ts}`;
      
      if (!baseName.endsWith('.mp4')) {
        baseName += '.mp4';
      }

      let outFilePath = path.join(outDir, baseName);
      if (fs.existsSync(outFilePath)) {
        outFilePath = path.join(outDir, `preview_v${String(nextVer).padStart(2, '0')}_${ts}_${Date.now().toString(36)}.mp4`);
      }

      // 3. Prepare shots & fallback frames
      const shots = [...projectData.shots].sort((a, b) => (a.start_time || 0) - (b.start_time || 0));
      const concatLines = ['ffconcat version 1.0'];
      const tempFiles = [];

      for (let i = 0; i < shots.length; i++) {
        const sh = shots[i];
        const dur = Math.max(0.04, Number((sh.end_time - sh.start_time).toFixed(4)));
        let imgPath = sh.image_path;

        if (!imgPath || !fs.existsSync(imgPath)) {
          const placeholderPath = path.join(os.tmpdir(), `shot_ph_${sh.id}_${Date.now()}.png`);
          tempFiles.push(placeholderPath);
          const titleEsc = (sh.title || sh.name || `Plano ${sh.id}`).replace(/['"\\]/g, ' ');
          try {
            const drawRes = spawnSync(
              'ffmpeg',
              [
                '-y',
                '-f', 'lavfi',
                '-i', 'color=c=0x141622:s=1920x1080:d=1',
                '-vf', `drawtext=text='Plano ${sh.id} — ${titleEsc}':fontcolor=0x38bdf8:fontsize=48:x=(w-text_w)/2:y=(h-text_h)/2`,
                '-frames:v', '1',
                placeholderPath
              ],
              { stdio: 'ignore' }
            );
            if (drawRes.status !== 0 || !fs.existsSync(placeholderPath)) {
              spawnSync(
                'ffmpeg',
                ['-y', '-f', 'lavfi', '-i', 'color=c=0x141622:s=1920x1080:d=1', '-frames:v', '1', placeholderPath],
                { stdio: 'ignore' }
              );
            }
            imgPath = placeholderPath;
          } catch (_) {
            imgPath = sh.image_path;
          }
        }

        if (imgPath && fs.existsSync(imgPath)) {
          concatLines.push(`file '${formatFfconcatPath(imgPath)}'`);
          concatLines.push(`duration ${dur}`);
        }
      }

      // In ffconcat, the last file needs to be repeated once without duration so the last duration is respected
      if (shots.length > 0 && concatLines.length > 2) {
        const lastLine = concatLines[concatLines.length - 2];
        concatLines.push(lastLine);
      }

      const concatFilePath = path.join(os.tmpdir(), `animatic_concat_${Date.now()}.txt`);
      fs.writeFileSync(concatFilePath, concatLines.join('\n'), 'utf8');
      tempFiles.push(concatFilePath);

      // 4. Audio source
      const audioMaster = projectData.media && (projectData.media.audio_master || projectData.media.audioMaster);
      const hasAudio = audioMaster && fs.existsSync(audioMaster);

      // 5. Build FFmpeg command
      const ffmpegArgs = [
        '-y',
        '-f', 'concat',
        '-safe', '0',
        '-i', concatFilePath
      ];

      if (hasAudio) {
        ffmpegArgs.push('-i', audioMaster);
      } else {
        ffmpegArgs.push('-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000');
      }

      const resolution = params.resolution === '720p' ? { w: 1280, h: 720 } : { w: 1920, h: 1080 };
      let vf = `scale=${resolution.w}:${resolution.h}:force_original_aspect_ratio=decrease,pad=${resolution.w}:${resolution.h}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`;

      const subFile = projectData.media && (projectData.media.subtitles_ass || projectData.media.subtitlesAss);
      if (params.burnSubtitles !== false && subFile && fs.existsSync(subFile)) {
        const escapedSub = subFile.replace(/\\/g, '/').replace(/:/g, '\\:');
        vf += `,ass='${escapedSub}'`;
      }

      const fps = Number(params.fps) || Number(projectData.fps) || 30;

      ffmpegArgs.push(
        '-vf', vf,
        '-c:v', 'libx264',
        '-preset', 'veryfast',
        '-crf', '20',
        '-pix_fmt', 'yuv420p',
        '-r', String(fps),
        '-c:a', 'aac',
        '-b:a', '192k',
        '-shortest',
        outFilePath
      );

      console.log('[Preview] Running FFmpeg:', 'ffmpeg', ffmpegArgs.join(' '));

      // 6. Execute FFmpeg with progress tracking
      return new Promise((resolve) => {
        const proc = spawn('ffmpeg', ffmpegArgs);
        let stderrData = '';

        proc.stderr.on('data', (chunk) => {
          const str = chunk.toString();
          stderrData += str;
          const timeMatch = str.match(/time=(\d+:\d+:\d+\.\d+)/);
          const frameMatch = str.match(/frame=\s*(\d+)/);
          if (timeMatch || frameMatch) {
            mainWindow.webContents.send('preview:progress', {
              time: timeMatch ? timeMatch[1] : null,
              frame: frameMatch ? parseInt(frameMatch[1], 10) : null
            });
          }
        });

        proc.on('close', (code) => {
          for (const tmp of tempFiles) {
            try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
          }

          if (code === 0 && fs.existsSync(outFilePath)) {
            const stat = fs.statSync(outFilePath);
            const sizeMB = (stat.size / (1024 * 1024)).toFixed(1);
            console.log(`[Preview] Generated preview successfully: ${outFilePath} (${sizeMB} MB)`);
            resolve({
              success: true,
              filePath: outFilePath,
              fileName: path.basename(outFilePath),
              sizeBytes: stat.size,
              sizeFormatted: `${sizeMB} MB`,
              directory: outDir,
              versionNum: nextVer
            });
          } else {
            console.error('[Preview] FFmpeg failed with code:', code, stderrData.slice(-500));
            resolve({
              success: false,
              error: `FFmpeg failed with exit code ${code}`,
              details: stderrData.slice(-1000)
            });
          }
        });

        proc.on('error', (err) => {
          for (const tmp of tempFiles) {
            try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
          }
          resolve({ success: false, error: err.message });
        });
      });
    } catch (err) {
      console.error('[Preview] generateLocal error:', err);
      return { success: false, error: err.message };
    }
  });

  // ==========================================================================
  // Final Montage Deterministic Builder (Modo Montaje)
  // ==========================================================================

  ipcMain.handle('montage:generate', async (_event, params = {}) => {
    try {
      return await buildMontage({
        projectData: params.projectData,
        projectPath: params.projectPath,
        onProgress: (progress) => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('montage:progress', progress);
          }
        }
      });
    } catch (err) {
      console.error('[Montage] generate error:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('montage:checkExists', async (_event, filePath) => {
    return Boolean(filePath && typeof filePath === 'string' && fs.existsSync(filePath));
  });

  ipcMain.handle('shell:showItemInFolder', async (_event, filePath) => {
    if (filePath && typeof filePath === 'string' && fs.existsSync(filePath)) {
      shell.showItemInFolder(path.normalize(filePath));
      return true;
    }
    return false;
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
    parseRangeHeader,
    resolveMontageSegments,
    resolveMediaUrlToFilePath,
    getWorkPaths,
    loadConfig,
    loadSettings,
    resolveInitialProject
  };
}
