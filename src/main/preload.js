const { contextBridge, ipcRenderer } = require('electron');

/**
 * Expose secure electronAPI bridge to the renderer process.
 */
contextBridge.exposeInMainWorld('electronAPI', {
  /**
   * Subscribe to incoming MCP commands forwarded from the WebSocket server.
   * @param {function(object): void} callback
   * @returns {function(): void} Unsubscribe function
   */
  onMCPCommand: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('mcp-command', handler);
    return () => {
      ipcRenderer.removeListener('mcp-command', handler);
    };
  },

  /**
   * Broadcast current timeline/playback state to connected MCP clients.
   * @param {object} state
   */
  sendMCPState: (state) => {
    ipcRenderer.send('mcp-state-update', state);
  },

  /**
   * Return execution result of an MCP command back to the caller.
   * @param {object} response
   */
  sendMCPResponse: (response) => {
    ipcRenderer.send('mcp-response', response);
  },

  /**
   * Listen for WebSocket server status updates (e.g. listening, error, port).
   * @param {function(object): void} callback
   * @returns {function(): void} Unsubscribe function
   */
  onWSStatus: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, status) => callback(status);
    ipcRenderer.on('ws:status', handler);
    return () => {
      ipcRenderer.removeListener('ws:status', handler);
    };
  },

  /**
   * Fullscreen controls
   */
  toggleFullscreen: () => ipcRenderer.invoke('fullscreen:toggle'),
  setFullscreen: (value) => ipcRenderer.invoke('fullscreen:set', Boolean(value)),
  getFullscreen: () => ipcRenderer.invoke('fullscreen:get'),

  /**
   * Listen for window fullscreen transitions.
   * @param {function(boolean): void} callback
   * @returns {function(): void} Unsubscribe function
   */
  onFullscreenChange: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, isFullscreen) => callback(isFullscreen);
    ipcRenderer.on('fullscreen:changed', handler);
    return () => {
      ipcRenderer.removeListener('fullscreen:changed', handler);
    };
  },

  /**
   * Retrieve platform, system versions, and verified project media paths.
   * @returns {Promise<object>}
   */
  getSystemInfo: () => ipcRenderer.invoke('system:get-info'),

  /**
   * Project Save & Load Engine APIs
   */
  getInitialProject: () => ipcRenderer.invoke('project:getInitial'),
  openProject: (filePath) => ipcRenderer.invoke('project:open', filePath),
  saveProject: (filePath, data) => ipcRenderer.invoke('project:save', { filePath, data }),
  saveProjectAs: (data, defaultName) => ipcRenderer.invoke('project:saveAs', { data, defaultName }),
  getRecentProjects: () => ipcRenderer.invoke('project:getRecent'),
  newProjectTemplate: () => ipcRenderer.invoke('project:new'),
  openImageDialog: () => ipcRenderer.invoke('dialog:openImage'),
  openAudioDialog: (options) => ipcRenderer.invoke('dialog:openAudio', options),
  openScoreDialog: (options) => ipcRenderer.invoke('dialog:openScore', options),
  openVideoDialog: (options) => ipcRenderer.invoke('dialog:openVideo', options),
  readFileText: (filePath) => ipcRenderer.invoke('fs:readFileText', filePath),

  /**
   * Shared Cast Assets Library APIs
   */
  getCastLibrary: () => ipcRenderer.invoke('cast:getLibrary'),
  saveToCastLibrary: (charData) => ipcRenderer.invoke('cast:saveToLibrary', charData),
  removeFromCastLibrary: (charName) => ipcRenderer.invoke('cast:removeFromLibrary', charName),

  /**
   * Video Preview Versions & Local Generator APIs (FFmpeg Local Animatic)
   */
  listPreviewVersions: (options) => ipcRenderer.invoke('preview:listVersions', options),
  generateLocalPreview: (params) => ipcRenderer.invoke('preview:generateLocal', params),
  onPreviewProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('preview:progress', handler);
    return () => {
      ipcRenderer.removeListener('preview:progress', handler);
    };
  },

  /**
   * Final Montage Deterministic Builder & File System Helpers
   */
  generateMontage: (params) => ipcRenderer.invoke('montage:generate', params),
  onMontageProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('montage:progress', handler);
    return () => {
      ipcRenderer.removeListener('montage:progress', handler);
    };
  },
  checkFileExists: (filePath) => ipcRenderer.invoke('montage:checkExists', filePath),
  showItemInFolder: (filePath) => ipcRenderer.invoke('shell:showItemInFolder', filePath),

  /**
   * Convert an absolute local file path to a streaming media-file:// URL.
   * @param {string} absolutePath
   * @returns {string}
   */
  toMediaUrl: (absolutePath) => {
    if (!absolutePath || typeof absolutePath !== 'string') return '';
    const trimmed = absolutePath.trim();
    if (!trimmed) return '';
    if (/^(media-file:\/\/|media:\/\/|https?:\/\/|file:\/\/|blob:|data:)/i.test(trimmed)) {
      return trimmed;
    }
    const normalized = trimmed.replace(/\\/g, '/');
    if (normalized.startsWith('//')) {
      return `media-file://${encodeURI(normalized.slice(2))}`;
    }
    const pathWithSlash = normalized.startsWith('/') ? normalized : '/' + normalized;
    return `media-file://${encodeURI(pathWithSlash)}`;
  }
});
