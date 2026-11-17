/**
 * Timeline Director Suite — La Mesa de Dirección de la Lira
 * Frame-Accurate Dual Playback Engine & Transport Controller
 */

// ============================================================================
// 1. Frame-Accurate SMPTE Timecode Math (30.0 fps)
// ============================================================================

/**
 * Convert seconds to SMPTE Timecode HH:MM:SS:FF at specified FPS.
 * Uses an epsilon guard to prevent precision truncation artifacts.
 * @param {number} seconds
 * @param {number} [fps=30.0]
 * @returns {string} Formatted SMPTE string "HH:MM:SS:FF"
 */
function secondsToSMPTE(seconds, fps = 30.0) {
  if (typeof seconds !== 'number' || isNaN(seconds) || seconds < 0) {
    seconds = 0;
  }
  const totalFrames = Math.floor(seconds * fps + 0.0001);
  const fph = Math.round(fps * 3600);
  const fpm = Math.round(fps * 60);
  const framesPerSec = Math.round(fps);

  const hh = Math.floor(totalFrames / fph);
  const remH = totalFrames % fph;
  const mm = Math.floor(remH / fpm);
  const remM = remH % fpm;
  const ss = Math.floor(remM / framesPerSec);
  const ff = remM % framesPerSec;

  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

/**
 * Convert SMPTE Timecode HH:MM:SS:FF string to seconds.
 * @param {string} smpte
 * @param {number} [fps=30.0]
 * @returns {number} Time in seconds
 */
function smpteToSeconds(smpte, fps = 30.0) {
  if (typeof smpte !== 'string') return 0;
  const parts = smpte.trim().split(':').map(Number);
  if (parts.length !== 4 || parts.some(isNaN)) return 0;
  const [hh, mm, ss, ff] = parts;
  return (((hh * 3600) + (mm * 60) + ss) * fps + ff) / fps;
}

/**
 * Calculates LatentSync phonetic pre-roll (+5 frames) and post-roll (+8 frames)
 * with strict clamping at 0.0s and total audio duration.
 * @param {object|number} shotOrStart Shot object or start_time float
 * @param {number} [endOrDuration] end_time float
 * @param {number} [totalDuration=270.52]
 * @param {number} [fps=30.0]
 * @returns {object}
 */
function calculateLatentSyncMargins(shotOrStart, endOrDuration, totalDuration = 270.52, fps = 30.0) {
  let startTime = 0.0;
  let endTime = 0.0;
  let hasSinging = true;
  let maxDur = totalDuration;
  let frameRate = fps;

  if (typeof shotOrStart === 'object' && shotOrStart !== null) {
    startTime = Number(shotOrStart.start_time) || 0.0;
    endTime = Number(shotOrStart.end_time) || 0.0;
    hasSinging = shotOrStart.has_singing !== false;
    if (typeof endOrDuration === 'number') maxDur = endOrDuration;
    if (typeof totalDuration === 'number' && totalDuration !== 270.52) frameRate = totalDuration;
  } else {
    startTime = Number(shotOrStart) || 0.0;
    endTime = Number(endOrDuration) || 0.0;
    maxDur = Number(totalDuration) || 270.52;
    frameRate = Number(fps) || 30.0;
  }

  if (maxDur <= 0.0) {
    return {
      pre_roll_sec: 0.0,
      post_roll_sec: 0.0,
      pre_roll_frames: 0,
      post_roll_frames: 0,
      padded_start_sec: 0.0,
      padded_end_sec: 0.0,
      padded_duration_sec: 0.0,
      duration: 0.0,
      nominal_frames: 0,
      padded_frames: 0,
      pre_roll_clamped: true,
      post_roll_clamped: true
    };
  }

  const nominalDuration = Math.max(0.0, endTime - startTime);
  const nominalFrames = Math.round(nominalDuration * frameRate);

  if (!hasSinging) {
    const cleanStart = Math.max(0.0, Math.min(maxDur, startTime));
    const cleanEnd = Math.max(cleanStart, Math.min(maxDur, endTime));
    const cleanDur = cleanEnd - cleanStart;
    return {
      pre_roll_sec: 0.0,
      post_roll_sec: 0.0,
      pre_roll_frames: 0,
      post_roll_frames: 0,
      padded_start_sec: Number(cleanStart.toFixed(6)),
      padded_end_sec: Number(cleanEnd.toFixed(6)),
      padded_duration_sec: Number(cleanDur.toFixed(6)),
      duration: Number(cleanDur.toFixed(6)),
      nominal_frames: nominalFrames,
      padded_frames: Math.round(cleanDur * frameRate),
      pre_roll_clamped: false,
      post_roll_clamped: false
    };
  }

  const preRollSec = 5.0 / frameRate;
  const postRollSec = 8.0 / frameRate;

  const rawStart = startTime - preRollSec;
  const rawEnd = endTime + postRollSec;

  const paddedStart = Math.max(0.0, Math.min(maxDur, rawStart));
  const paddedEnd = Math.max(paddedStart, Math.min(maxDur, rawEnd));
  const paddedDuration = paddedEnd - paddedStart;

  const preRollFrames = Math.round(Math.min(5, Math.max(0, Math.floor(startTime * frameRate))));
  const postRollFrames = Math.round(Math.min(8, Math.max(0, Math.floor((maxDur - endTime) * frameRate))));

  return {
    pre_roll_sec: Number(preRollSec.toFixed(6)),
    post_roll_sec: Number(postRollSec.toFixed(6)),
    pre_roll_frames: preRollFrames,
    post_roll_frames: postRollFrames,
    padded_start_sec: Number(paddedStart.toFixed(6)),
    padded_end_sec: Number(paddedEnd.toFixed(6)),
    padded_duration_sec: Number(paddedDuration.toFixed(6)),
    duration: Number(paddedDuration.toFixed(6)),
    nominal_frames: nominalFrames,
    padded_frames: Math.round(paddedDuration * frameRate),
    pre_roll_clamped: rawStart < 0.0 || rawStart > maxDur,
    post_roll_clamped: rawEnd > maxDur || rawEnd < paddedStart
  };
}

// ============================================================================
// 2. Canonical Initial Project Manifest & Dynamic Project Loader
// ============================================================================

const CANONICAL_PROJECT_DEFAULT_PATH = '/home/twinber/Nova/iaLabs/timeline_projects/05-Awaken-The-Lyre/project.json';

function getCanonicalProjectFallback() {
  if (typeof require === 'function') {
    try {
      const fs = require('fs');
      const path = require('path');
      const candidates = [
        CANONICAL_PROJECT_DEFAULT_PATH,
        path.resolve(process.cwd(), 'timeline_project.json'),
        path.resolve(__dirname, '../../../Nova/iaLabs/timeline_projects/05-Awaken-The-Lyre/project.json')
      ];
      for (const cand of candidates) {
        if (fs.existsSync(cand)) {
          return JSON.parse(fs.readFileSync(cand, 'utf8'));
        }
      }
    } catch (_) {}
  }
  return null;
}

const _canonicalFallback = getCanonicalProjectFallback();
const CANONICAL_SHOTS = (_canonicalFallback && Array.isArray(_canonicalFallback.shots))
  ? _canonicalFallback.shots
  : [];

const CANONICAL_SHEETS_DIR = '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets';

// Helper to convert paths to media-file:// URLs
function toMedia(filePath) {
  if (!filePath) return '';
  let resolved = String(filePath).trim();
  // Map legacy turnaround references to canonical 13-views sheets
  if (/turnaround_vega/i.test(resolved)) {
    resolved = `${CANONICAL_SHEETS_DIR}/Vega_Character_Sheet_13views.png`;
  } else if (/turnaround_nova/i.test(resolved)) {
    resolved = `${CANONICAL_SHEETS_DIR}/Nova_Character_Sheet_13views.png`;
  } else if (/turnaround_twinber/i.test(resolved)) {
    resolved = `${CANONICAL_SHEETS_DIR}/Twinber_Character_Sheet_13views.png`;
  } else if (!resolved.startsWith('/') && !resolved.startsWith('media-file://') && !resolved.startsWith('http://') && !resolved.startsWith('https://')) {
    resolved = `${CANONICAL_SHEETS_DIR}/${resolved}`;
  }
  if (window.electronAPI && typeof window.electronAPI.toMediaUrl === 'function') {
    return window.electronAPI.toMediaUrl(resolved);
  }
  return resolved;
}

// ============================================================================
// 3. Dual Player Engine Class
// ============================================================================

class DualPlayerEngine {
  constructor() {
    this.fps = 30.0;
    this.frameDuration = 1.0 / this.fps;
    this.totalDuration = 270.518667;
    this.totalFrames = Math.floor(this.totalDuration * this.fps + 0.0001);

    // Playback state
    this.mode = 'MODE_A'; // 'MODE_A' (MP4 Video) | 'MODE_B' (WAV Audio + Canvas)
    this.state = 'PAUSED'; // 'PAUSED' | 'FORWARD' | 'REVERSE'
    this.shuttleSpeed = 0;
    this.currentTime = 0.0;
    this.bpmSnapEnabled = true;
    this.bpm = 93.0;

    // Project metadata & persistence
    this.projectPath = null;
    this.projectName = (_canonicalFallback && (_canonicalFallback.project_name || _canonicalFallback.name)) || 'Awaken The Lyre';
    this.isDirty = false;
    this.media = (_canonicalFallback && _canonicalFallback.media) ? JSON.parse(JSON.stringify(_canonicalFallback.media)) : {};

    // Shot list & active shot
    this.shots = JSON.parse(JSON.stringify(CANONICAL_SHOTS));
    this.activeShotIndex = 0;
    this.imagesCache = new Map();

    // DOM Elements
    this.video = document.getElementById('video-preview');
    this.audio = document.getElementById('audio-master');
    this.canvas = document.getElementById('keyframe-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;

    // HUD Elements
    this.timecodeDisplay = document.getElementById('timecode-display');
    this.frameDisplay = document.getElementById('frame-display');
    this.shuttleBadge = document.getElementById('shuttle-badge');
    this.btnPlayPause = document.getElementById('btn-play-pause');
    this.btnModeToggle = document.getElementById('btn-mode-toggle');
    this.modeBadge = document.getElementById('mode-badge');
    this.viewerWatermark = document.getElementById('viewer-watermark');
    this.wsStatusBadge = document.getElementById('ws-status');

    // Project Header Elements
    this.projectNameDisplay = document.getElementById('project-name-display');
    this.projectDirtyIndicator = document.getElementById('project-dirty-indicator');
    this.projectSaveBadge = document.getElementById('project-save-badge');
    this.btnProjectMenu = document.getElementById('btn-project-menu');
    this.projectDropdownMenu = document.getElementById('project-dropdown-menu');
    this.recentProjectsList = document.getElementById('recent-projects-list');
    this.recentHeader = document.getElementById('recent-header');
    this.recentDivider = document.getElementById('recent-divider');
    this.btnProjectNew = document.getElementById('btn-project-new');
    this.btnProjectOpen = document.getElementById('btn-project-open');
    this.btnProjectSave = document.getElementById('btn-project-save');
    this.btnProjectSaveAs = document.getElementById('btn-project-save-as');

    // Stage HUD Overlay
    this.shotOverlayId = document.getElementById('overlay-shot-id');
    this.shotOverlayTitle = document.getElementById('overlay-shot-title');
    this.shotOverlaySection = document.getElementById('overlay-section');
    this.shotOverlaySinger = document.getElementById('overlay-singer');

    // Inspector Elements
    this.shotTitleInput = document.getElementById('shot-title-input');
    this.shotInDisplay = document.getElementById('shot-in-display');
    this.shotOutDisplay = document.getElementById('shot-out-display');
    this.shotThumbImg = document.getElementById('shot-thumb-img');
    this.shotThumbPlaceholder = document.getElementById('shot-thumb-placeholder');
    this.shotThumbBox = document.getElementById('shot-thumbnail-box');
    this.btnEditStartImg = document.getElementById('btn-edit-start-img');
    this.btnRemoveStartImg = document.getElementById('btn-remove-start-img');

    this.shotEndThumbImg = document.getElementById('shot-end-thumb-img');
    this.shotEndThumbPlaceholder = document.getElementById('shot-end-thumb-placeholder');
    this.shotEndThumbBox = document.getElementById('shot-end-thumbnail-box');
    this.btnEditEndImg = document.getElementById('btn-edit-end-img');
    this.btnRemoveEndImg = document.getElementById('btn-remove-end-img');
    this.shotPromptStartInput = document.getElementById('shot-prompt-start-input');
    this.shotPromptEndInput = document.getElementById('shot-prompt-end-input');
    this.btnRequestStartKf = document.getElementById('btn-request-start-kf');
    this.btnRefineStartKf = document.getElementById('btn-refine-start-kf');
    this.btnRequestEndKf = document.getElementById('btn-request-end-kf');
    this.btnRefineEndKf = document.getElementById('btn-refine-end-kf');
    this.pendingKeyframeCandidate = null;
    this.kfQueueToast = document.getElementById('kf-queue-toast');
    this.shotPromptInput = document.getElementById('shot-prompt-input');
    this.checkHasSinging = document.getElementById('check-has-singing');
    this.marginPrerollVal = document.getElementById('margin-preroll-val');
    this.marginPostrollVal = document.getElementById('margin-postroll-val');
    this.marginPaddedRange = document.getElementById('margin-padded-range');
    this.wanSpatialInput = document.getElementById('wan-spatial-input');
    this.selectEnvironment = document.getElementById('select-environment');

    // Atmosphere Inspector Elements
    this.atmStateInput = document.getElementById('atm-state-input');
    this.atmTitleInput = document.getElementById('atm-title-input');
    this.atmInDisplay = document.getElementById('atm-in-display');
    this.atmOutDisplay = document.getElementById('atm-out-display');
    this.atmColorTempSelect = document.getElementById('atm-colortemp-select');
    this.atmColorTempInput = document.getElementById('atm-colortemp-input');
    this.atmThemeSelect = document.getElementById('atm-theme-select');
    this.atmPromptInput = document.getElementById('atm-prompt-input');
    this.btnAddAtmosphere = document.getElementById('btn-add-atmosphere');
    this.btnDeleteAtmosphere = document.getElementById('btn-delete-atmosphere');

    // Timeline Elements
    this.rulerPlayhead = document.getElementById('ruler-playhead');
    this.timelineScrubber = document.getElementById('timeline-scrubber-line');
    this.laneShotsContent = document.getElementById('lane-shots-content');
    this.timeRuler = document.getElementById('time-ruler');
    this.currentBarDisplay = document.getElementById('current-bar-display');

    // Reverse playback animation
    this.reverseAnimId = null;
    this.lastAnimTime = 0;

    // State broadcast throttling
    this.lastBroadcastTime = 0;

    // Event hooks & listeners
    this.timeUpdateListeners = [];
    this.stateChangeListeners = [];

    this.init();
  }

  /**
   * Initialize media sources, preloads, UI listeners, and keyboard bindings.
   */
  async init() {
    this.bindMediaListeners();
    this.bindEvents();
    this.bindProjectEvents();
    this.bindCastEvents();
    this.setupMCPBridge();
    this.startTickLoop();
    this.setupTimelineEngine();

    await this.initProject();
  }

  onTimeUpdate(callback) {
    if (typeof callback === 'function') {
      this.timeUpdateListeners.push(callback);
    }
  }

  onStateChange(callback) {
    if (typeof callback === 'function') {
      this.stateChangeListeners.push(callback);
    }
  }

  setupTimelineEngine() {
    if (typeof window === 'undefined') return;

    if (window.CastManager && !window.castManager) {
      window.castManager = new window.CastManager();
    }
    if (window.SubtitleEditor && !window.subtitleEditor) {
      window.subtitleEditor = new window.SubtitleEditor();
    }

    if (window.TimelineEngine && !window.timelineEngine) {
      let scoreData = null;
      if (window.ScoreParser && typeof window.ScoreParser.calculateBpmGrid === 'function') {
        scoreData = window.ScoreParser.calculateBpmGrid(this.bpm, this.totalDuration, '4/4');
      }

      window.timelineEngine = new window.TimelineEngine({
        totalDuration: this.totalDuration,
        fps: this.fps,
        bpm: this.bpm,
        shots: this.shots,
        scoreData: scoreData
      });
      window.timelineEngine.init();
    }

    if (window.timelineEngine) {
      // 1. Player time updates move timeline playhead
      this.onTimeUpdate((time) => {
        window.timelineEngine.setPlayhead(time, 'external');
      });

      // 2. Timeline seek updates player
      window.timelineEngine.onSeek((time) => {
        this.seek(time);
      });

      // 3. Timeline shot selection updates player active shot
      window.timelineEngine.onShotSelect((shot) => {
        this.updateActiveShot(shot);
        this.switchInspectorTab('tab-shot');
      });

      // 4. Timeline atmosphere selection updates atmosphere inspector
      window.timelineEngine.onAtmosphereSelect((atm, source) => {
        this.updateAtmosphereInspector(atm);
        if (source === 'user_click') {
          this.switchInspectorTab('tab-atmosphere');
        }
      });

      // 5. Shot trims update player.shots, mark dirty, and broadcast state
      window.timelineEngine.onProjectChange((newShots) => {
        if (Array.isArray(newShots)) {
          this.shots = JSON.parse(JSON.stringify(newShots));
        }
        this.setDirty(true);
        this.broadcastState();
      });

      const initialAtm = window.timelineEngine.getActiveAtmosphere();
      if (initialAtm) {
        this.updateAtmosphereInspector(initialAtm);
      }
    }
  }

  loadMediaSources() {
    const videoSrc = (this.media && (this.media.video_preview || this.media.videoPreview)) || '';
    const audioSrc = (this.media && (this.media.audio_master || this.media.audioMaster)) || '';

    if (this.video) {
      if (videoSrc) {
        this.video.src = toMedia(videoSrc);
        this.video.load();
      } else {
        this.video.removeAttribute('src');
      }
    }

    if (this.audio) {
      if (audioSrc) {
        this.audio.src = toMedia(audioSrc);
        this.audio.load();
      } else {
        this.audio.removeAttribute('src');
      }
    }
  }

  bindMediaListeners() {
    if (this._mediaListenersBound) return;
    this._mediaListenersBound = true;

    if (this.video) {
      this.video.addEventListener('timeupdate', () => {
        if (this.mode === 'MODE_A' && this.state !== 'REVERSE') {
          this.currentTime = this.video.currentTime;
          this.updateUI(this.currentTime);
        }
      });
      this.video.addEventListener('ended', () => this.handlePlaybackEnd());
    }

    if (this.audio) {
      this.audio.addEventListener('timeupdate', () => {
        if (this.mode === 'MODE_B' && this.state !== 'REVERSE') {
          this.currentTime = this.audio.currentTime;
          this.updateUI(this.currentTime);
          this.renderCanvasFrame(this.currentTime);
        }
      });
      this.audio.addEventListener('ended', () => this.handlePlaybackEnd());
    }
  }

  // ==========================================================================
  // Project Lifecycle: Load, Save, New, Recents & Dirty Tracking
  // ==========================================================================

  async initProject() {
    if (window.electronAPI && typeof window.electronAPI.getInitialProject === 'function') {
      try {
        const initial = await window.electronAPI.getInitialProject();
        if (initial && initial.data) {
          this.loadProject(initial.data, initial.path);
          return;
        }
      } catch (err) {
        console.warn('[Player] getInitialProject failed:', err);
      }
    }
    const fallback = getCanonicalProjectFallback();
    if (fallback) {
      this.loadProject(fallback, CANONICAL_PROJECT_DEFAULT_PATH);
    } else {
      this.loadMediaSources();
      this.preloadKeyframeImages();
      this.buildTimelineTrackShots();
      this.buildTimelineRulerTicks();
      this.updateUI(0.0);
    }
  }

  loadProject(projectData, filePath = null) {
    if (!projectData || typeof projectData !== 'object') {
      console.error('[Player] Invalid projectData provided to loadProject');
      return false;
    }

    this.projectPath = filePath || null;
    this.projectName = projectData.name || projectData.project_name || 'Sin Título';
    this.fps = Number(projectData.fps) || 30.0;
    this.frameDuration = 1.0 / this.fps;
    this.bpm = Number(projectData.bpm) || 93.0;
    this.totalDuration = Number(projectData.duration) || (projectData.media && Number(projectData.media.duration_seconds)) || 270.518667;
    this.totalFrames = Math.floor(this.totalDuration * this.fps + 0.0001);

    this.media = projectData.media ? JSON.parse(JSON.stringify(projectData.media)) : {};
    this.shots = Array.isArray(projectData.shots) ? JSON.parse(JSON.stringify(projectData.shots)) : [];
    this.activeShotIndex = 0;

    // Load media sources from project
    this.loadMediaSources();
    this.preloadKeyframeImages();

    // Rebuild timeline track shots & ruler ticks
    this.buildTimelineTrackShots();
    this.buildTimelineRulerTicks();

    // Update timelineEngine if initialized
    if (window.timelineEngine) {
      window.timelineEngine.totalDuration = this.totalDuration;
      window.timelineEngine.fps = this.fps;
      window.timelineEngine.bpm = this.bpm;
      window.timelineEngine.shots = JSON.parse(JSON.stringify(this.shots));
      if (Array.isArray(projectData.atmosphere)) {
        window.timelineEngine.atmosphere = JSON.parse(JSON.stringify(projectData.atmosphere));
      }
      if (window.ScoreParser && typeof window.ScoreParser.calculateBpmGrid === 'function') {
        window.timelineEngine.scoreData = window.ScoreParser.calculateBpmGrid(this.bpm, this.totalDuration, '4/4');
      }
      if (typeof window.timelineEngine.render === 'function') {
        window.timelineEngine.render();
      }
      const initialAtm = window.timelineEngine.getActiveAtmosphere();
      if (initialAtm) {
        this.updateAtmosphereInspector(initialAtm);
      }
    }

    // Update CastManager if present
    if (window.castManager && projectData.cast && typeof projectData.cast === 'object') {
      if (typeof window.castManager.loadCast === 'function') {
        window.castManager.loadCast(projectData.cast);
      } else {
        window.castManager.cast = {};
        for (const [k, d] of Object.entries(projectData.cast)) {
          const cName = (d && d.name) || k;
          window.castManager.addCharacter(cName, { ...d, name: cName });
        }
      }
      this.renderCastInspector();
    }

    // Update SubtitleEditor if present
    if (window.subtitleEditor && Array.isArray(projectData.subtitles)) {
      window.subtitleEditor.subtitles = JSON.parse(JSON.stringify(projectData.subtitles));
      if (typeof window.subtitleEditor.renderList === 'function') {
        window.subtitleEditor.renderList();
      }
    }

    this.seek(Number(projectData.currentTime) || 0.0);
    this.setDirty(false);
    this.updateProjectHeaderUI();
    this.broadcastState();
    return true;
  }

  serializeProject() {
    return {
      project_name: this.projectName,
      version: "1.0.0",
      currentTime: this.currentTime,
      smpte: secondsToSMPTE(this.currentTime, this.fps),
      frame: Math.floor(this.currentTime * this.fps + 0.0001),
      duration: this.totalDuration,
      fps: this.fps,
      bpm: this.bpm,
      mode: this.mode,
      playbackState: this.state.toLowerCase(),
      currentBar: Math.floor(this.currentTime / ((60.0 / this.bpm) * 4.0)) + 1,
      activeShotId: (this.shots[this.activeShotIndex] ? this.shots[this.activeShotIndex].id : 1),
      shots: JSON.parse(JSON.stringify(this.shots)),
      atmosphere: (window.timelineEngine && Array.isArray(window.timelineEngine.atmosphere))
        ? JSON.parse(JSON.stringify(window.timelineEngine.atmosphere))
        : [],
      cast: (window.castManager && window.castManager.cast)
        ? JSON.parse(JSON.stringify(window.castManager.cast))
        : {},
      media: JSON.parse(JSON.stringify(this.media)),
      subtitles: (window.subtitleEditor && Array.isArray(window.subtitleEditor.subtitles))
        ? JSON.parse(JSON.stringify(window.subtitleEditor.subtitles))
        : []
    };
  }

  setDirty(isDirty) {
    this.isDirty = Boolean(isDirty);
    this.updateProjectHeaderUI();
  }

  updateProjectHeaderUI() {
    if (typeof document === 'undefined') return;
    if (this.projectNameDisplay) {
      this.projectNameDisplay.textContent = this.projectName || 'Sin Título';
    }
    if (this.projectDirtyIndicator) {
      this.projectDirtyIndicator.style.display = this.isDirty ? 'inline-block' : 'none';
    }
    const dirtyMark = this.isDirty ? ' •' : '';
    document.title = `LA MESA DE DIRECCIÓN — [${this.projectName || 'Sin Título'}${dirtyMark}]`;
  }

  showSaveBadge() {
    if (typeof document === 'undefined') return;
    if (!this.projectSaveBadge) return;
    this.projectSaveBadge.classList.remove('visible');
    void this.projectSaveBadge.offsetWidth;
    this.projectSaveBadge.classList.add('visible');
    setTimeout(() => {
      if (this.projectSaveBadge) {
        this.projectSaveBadge.classList.remove('visible');
      }
    }, 2000);
  }

  async saveProject() {
    if (!this.projectPath) {
      return this.saveProjectAs();
    }
    if (window.electronAPI && typeof window.electronAPI.saveProject === 'function') {
      const serialized = this.serializeProject();
      const res = await window.electronAPI.saveProject(this.projectPath, serialized);
      if (res && res.success) {
        this.setDirty(false);
        this.showSaveBadge();
        this.broadcastState();
        return res;
      } else if (res && res.error) {
        alert(`Error al guardar: ${res.error}`);
        return res;
      }
    }
    return { success: false, error: 'electronAPI.saveProject no disponible' };
  }

  async saveProjectAs() {
    if (window.electronAPI && typeof window.electronAPI.saveProjectAs === 'function') {
      const serialized = this.serializeProject();
      const res = await window.electronAPI.saveProjectAs(serialized, this.projectName);
      if (res && !res.canceled && res.path) {
        this.projectPath = res.path;
        this.setDirty(false);
        this.showSaveBadge();
        this.broadcastState();
        return res;
      }
      return res;
    }
    return { success: false, error: 'electronAPI.saveProjectAs no disponible' };
  }

  async openProject(filePath = null) {
    if (this.isDirty && typeof confirm === 'function') {
      const discard = confirm('Hay cambios sin guardar en el proyecto actual. ¿Deseas descartarlos y abrir otro proyecto?');
      if (!discard) return { canceled: true };
    }
    if (window.electronAPI && typeof window.electronAPI.openProject === 'function') {
      const res = await window.electronAPI.openProject(filePath);
      if (res && !res.canceled && res.data) {
        this.loadProject(res.data, res.path);
        return res;
      }
      return res;
    }
    return { success: false, error: 'electronAPI.openProject no disponible' };
  }

  async newProject() {
    if (this.isDirty && typeof confirm === 'function') {
      const discard = confirm('Hay cambios sin guardar. ¿Deseas descartarlos y crear un nuevo proyecto?');
      if (!discard) return { canceled: true };
    }
    if (window.electronAPI && typeof window.electronAPI.newProjectTemplate === 'function') {
      const res = await window.electronAPI.newProjectTemplate();
      if (res && res.data) {
        this.loadProject(res.data, null);
        return res;
      }
      return res;
    }
    return { success: false, error: 'electronAPI.newProjectTemplate no disponible' };
  }

  bindProjectEvents() {
    if (this.btnProjectMenu && this.projectDropdownMenu) {
      this.btnProjectMenu.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = this.projectDropdownMenu.style.display === 'block';
        if (isOpen) {
          this.closeProjectMenu();
        } else {
          this.openProjectMenu();
        }
      });

      if (typeof window !== 'undefined') {
        window.addEventListener('click', (e) => {
          if (this.projectDropdownMenu && !this.projectDropdownMenu.contains(e.target) && e.target !== this.btnProjectMenu) {
            this.closeProjectMenu();
          }
        });

        window.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            this.closeProjectMenu();
          }
        });
      }
    }

    if (this.btnProjectNew) {
      this.btnProjectNew.addEventListener('click', () => {
        this.closeProjectMenu();
        this.newProject();
      });
    }
    if (this.btnProjectOpen) {
      this.btnProjectOpen.addEventListener('click', () => {
        this.closeProjectMenu();
        this.openProject();
      });
    }
    if (this.btnProjectSave) {
      this.btnProjectSave.addEventListener('click', () => {
        this.closeProjectMenu();
        this.saveProject();
      });
    }
    if (this.btnProjectSaveAs) {
      this.btnProjectSaveAs.addEventListener('click', () => {
        this.closeProjectMenu();
        this.saveProjectAs();
      });
    }
  }

  async openProjectMenu() {
    if (!this.projectDropdownMenu) return;
    this.projectDropdownMenu.style.display = 'block';
    if (this.btnProjectMenu) {
      this.btnProjectMenu.classList.add('active');
    }
    await this.populateRecentProjects();
  }

  closeProjectMenu() {
    if (!this.projectDropdownMenu) return;
    this.projectDropdownMenu.style.display = 'none';
    if (this.btnProjectMenu) {
      this.btnProjectMenu.classList.remove('active');
    }
  }

  async populateRecentProjects() {
    if (!this.recentProjectsList) return;
    this.recentProjectsList.innerHTML = '';
    if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.getRecentProjects === 'function') {
      try {
        const recent = await window.electronAPI.getRecentProjects();
        if (Array.isArray(recent) && recent.length > 0) {
          if (this.recentHeader) this.recentHeader.style.display = 'block';
          if (this.recentDivider) this.recentDivider.style.display = 'block';
          for (const item of recent) {
            if (!item || !item.path) continue;
            const el = document.createElement('button');
            el.type = 'button';
            el.className = 'dropdown-item dropdown-item-recent';
            const name = item.name || item.path.split('/').pop().replace('.json', '');
            el.innerHTML = `
              <span class="item-icon">🕒</span>
              <span class="item-label" title="${item.path}">${name}</span>
            `;
            el.addEventListener('click', () => {
              this.closeProjectMenu();
              this.openProject(item.path);
            });
            this.recentProjectsList.appendChild(el);
          }
        } else {
          if (this.recentHeader) this.recentHeader.style.display = 'none';
          if (this.recentDivider) this.recentDivider.style.display = 'none';
        }
      } catch (e) {
        console.warn('Error loading recent projects:', e);
      }
    }
  }

  preloadKeyframeImages() {
    for (const shot of this.shots) {
      if (shot.image_path) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = toMedia(shot.image_path);
        this.imagesCache.set(shot.image_path, img);
      }
    }
  }

  // ==========================================================================
  // Transport State Machine (J-K-L, Space, Stepping)
  // ==========================================================================

  /**
   * Toggle Play / Pause (Space key).
   */
  togglePlayPause() {
    if (this.state === 'PAUSED') {
      this.playForward(1.0);
    } else {
      this.pause();
    }
  }

  /**
   * Pause and stop all transports (K key).
   */
  pause() {
    this.stopReverseLoop();
    this.state = 'PAUSED';
    this.shuttleSpeed = 0;

    this.video.pause();
    this.audio.pause();

    this.updateShuttleBadge();
    this.btnPlayPause.textContent = '▶';
    this.btnPlayPause.classList.remove('btn-active');
    this.broadcastState();
  }

  /**
   * Forward shuttle ladder: 1x -> 2x -> 4x -> 8x (L key).
   * Or decrements reverse speed if in reverse mode.
   */
  shuttleForward() {
    if (this.state === 'REVERSE') {
      if (this.shuttleSpeed === -4) this.playReverse(-2);
      else if (this.shuttleSpeed === -2) this.playReverse(-1);
      else this.pause();
      return;
    }

    if (this.state === 'PAUSED') {
      this.playForward(1.0);
    } else if (this.shuttleSpeed === 1.0) {
      this.playForward(2.0);
    } else if (this.shuttleSpeed === 2.0) {
      this.playForward(4.0);
    } else if (this.shuttleSpeed === 4.0) {
      this.playForward(8.0);
    } else {
      this.playForward(8.0);
    }
  }

  /**
   * Reverse shuttle ladder: -1x -> -2x -> -4x (J key).
   * Or decrements forward speed if in forward mode.
   */
  shuttleReverse() {
    if (this.state === 'FORWARD') {
      if (this.shuttleSpeed === 8.0) this.playForward(4.0);
      else if (this.shuttleSpeed === 4.0) this.playForward(2.0);
      else if (this.shuttleSpeed === 2.0) this.playForward(1.0);
      else this.pause();
      return;
    }

    if (this.state === 'PAUSED') {
      this.playReverse(-1.0);
    } else if (this.shuttleSpeed === -1.0) {
      this.playReverse(-2.0);
    } else if (this.shuttleSpeed === -2.0) {
      this.playReverse(-4.0);
    } else {
      this.playReverse(-4.0);
    }
  }

  /**
   * Play forward at given playbackRate.
   * @param {number} speed
   */
  playForward(speed = 1.0) {
    this.stopReverseLoop();
    this.state = 'FORWARD';
    this.shuttleSpeed = speed;

    if (this.mode === 'MODE_A') {
      this.video.muted = false;
      this.video.playbackRate = speed;
      this.video.play().catch((err) => console.warn('Video play error:', err));
    } else {
      this.audio.muted = false;
      this.audio.playbackRate = speed;
      this.audio.play().catch((err) => console.warn('Audio play error:', err));
    }

    this.updateShuttleBadge();
    this.btnPlayPause.textContent = '⏸';
    this.btnPlayPause.classList.add('btn-active');
    this.broadcastState();
  }

  /**
   * Reverse playback emulation via requestAnimationFrame.
   * HTML5 media elements reject negative playbackRate, so we step backwards cleanly.
   * @param {number} speed Negative multiplier (e.g. -1, -2, -4)
   */
  playReverse(speed = -1.0) {
    this.state = 'REVERSE';
    this.shuttleSpeed = speed;

    // Audio cannot play backward in HTML5; mute/pause to prevent noise
    this.video.pause();
    this.audio.pause();
    this.video.muted = true;
    this.audio.muted = true;

    this.updateShuttleBadge();
    this.btnPlayPause.textContent = '◀';
    this.btnPlayPause.classList.add('btn-active');

    this.startReverseLoop();
    this.broadcastState();
  }

  startReverseLoop() {
    this.stopReverseLoop();
    this.lastAnimTime = performance.now();

    const tick = (now) => {
      if (this.state !== 'REVERSE') return;
      const dt = (now - this.lastAnimTime) / 1000.0;
      this.lastAnimTime = now;

      const delta = Math.abs(this.shuttleSpeed) * dt;
      const targetTime = this.currentTime - delta;

      if (targetTime <= 0) {
        this.seek(0);
        this.pause();
        return;
      }

      this.seek(targetTime, false);
      this.reverseAnimId = requestAnimationFrame(tick);
    };

    this.reverseAnimId = requestAnimationFrame(tick);
  }

  stopReverseLoop() {
    if (this.reverseAnimId) {
      cancelAnimationFrame(this.reverseAnimId);
      this.reverseAnimId = null;
    }
  }

  /**
   * Single frame step (-1 or +1 frame).
   * @param {number} deltaFrames
   */
  stepFrame(deltaFrames) {
    this.pause();
    const target = this.currentTime + (deltaFrames * this.frameDuration);
    this.seek(target);
  }

  /**
   * Seek playhead to timestamp.
   * @param {number} targetSeconds
   * @param {boolean} [broadcast=true]
   */
  seek(targetSeconds, broadcast = true) {
    const clamped = Math.max(0, Math.min(this.totalDuration, targetSeconds));
    this.currentTime = clamped;

    if (this.mode === 'MODE_A') {
      this.video.currentTime = clamped;
    } else {
      this.audio.currentTime = clamped;
      this.renderCanvasFrame(clamped);
    }

    this.updateUI(clamped);
    if (broadcast) {
      this.broadcastState();
    }
  }

  handlePlaybackEnd() {
    this.pause();
    this.seek(this.totalDuration);
  }

  // ==========================================================================
  // Dual Playback Mode Toggle (Mode A vs Mode B)
  // ==========================================================================

  /**
   * Toggle between Mode A (MP4 Video) and Mode B (WAV Audio + Keyframe Canvas).
   * Preserves exact timecode and running transport state without drift.
   */
  toggleMode() {
    const nextMode = (this.mode === 'MODE_A') ? 'MODE_B' : 'MODE_A';
    this.setMode(nextMode);
  }

  setMode(targetMode) {
    if (this.mode === targetMode) return;

    const wasPlaying = (this.state !== 'PAUSED');
    const curSpeed = this.shuttleSpeed;
    const curTime = this.currentTime;

    this.pause();
    this.mode = targetMode;

    if (this.mode === 'MODE_A') {
      this.video.style.display = 'block';
      this.canvas.style.display = 'none';
      this.audio.pause();
      this.video.currentTime = curTime;

      this.modeBadge.className = 'mode-badge mode-a';
      this.modeBadge.textContent = 'MODO A (VÍDEO)';
      this.viewerWatermark.textContent = 'MODO A · ANIMATIC MASTER';
    } else {
      this.canvas.style.display = 'block';
      this.video.style.display = 'none';
      this.video.pause();
      this.audio.currentTime = curTime;
      this.renderCanvasFrame(curTime);

      this.modeBadge.className = 'mode-badge mode-b';
      this.modeBadge.textContent = 'MODO B (AUDIO + KEYFRAMES)';
      this.viewerWatermark.textContent = 'MODO B · DÍA CERO STORYBOARD';
    }

    if (wasPlaying) {
      if (curSpeed > 0) this.playForward(curSpeed);
      else if (curSpeed < 0) this.playReverse(curSpeed);
    } else {
      this.updateUI(curTime);
    }

    this.broadcastState();
  }

  // ==========================================================================
  // Mode B Canvas Projection & Gothic Card Fallback
  // ==========================================================================

  /**
   * Render 1080p frame onto keyframe canvas for Mode B.
   * If shot has valid image, renders image letterboxed.
   * If image is null (Day Zero blank shot) or loading, renders gothic card.
   * @param {number} time
   */
  renderCanvasFrame(time) {
    const shot = this.getShotAtTime(time);
    const w = this.canvas.width;  // 1920
    const h = this.canvas.height; // 1080

    if (shot && shot.image_path) {
      let cached = this.imagesCache.get(shot.image_path);
      if (!cached) {
        cached = new Image();
        cached.crossOrigin = 'anonymous';
        cached.src = toMedia(shot.image_path);
        this.imagesCache.set(shot.image_path, cached);
      }

      if (cached && cached.complete && cached.naturalWidth > 0) {
        // Draw letterboxed 16:9 image
        this.ctx.fillStyle = '#0a0b10';
        this.ctx.fillRect(0, 0, w, h);

        const imgRatio = cached.naturalWidth / cached.naturalHeight;
        const canvasRatio = w / h;
        let dw = w, dh = h, dx = 0, dy = 0;

        if (imgRatio > canvasRatio) {
          dh = w / imgRatio;
          dy = (h - dh) / 2;
        } else {
          dw = h * imgRatio;
          dx = (w - dw) / 2;
        }

        this.ctx.drawImage(cached, dx, dy, dw, dh);
        return;
      }
    }

    // Fallback: Procedural Animated Gothic Card for Day Zero Storyboard
    this.renderGothicFallbackCard(shot, time, w, h);
  }

  /**
   * Procedural gothic placeholder card for Day Zero storyboard shots.
   */
  renderGothicFallbackCard(shot, time, w, h) {
    const ctx = this.ctx;

    // Radial obsidian / cathedral vignette
    const grad = ctx.createRadialGradient(w / 2, h / 2, 80, w / 2, h / 2, w / 1.2);
    grad.addColorStop(0, '#141622');
    grad.addColorStop(0.7, '#0a0b10');
    grad.addColorStop(1, '#050508');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle crosshairs
    ctx.strokeStyle = 'rgba(138, 92, 246, 0.18)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(w / 2, 0); ctx.lineTo(w / 2, h);
    ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
    ctx.stroke();

    // Center Card Rect
    const cardW = 980;
    const cardH = 540;
    const cardX = (w - cardW) / 2;
    const cardY = (h - cardH) / 2;

    ctx.fillStyle = 'rgba(20, 22, 34, 0.88)';
    ctx.strokeStyle = '#8a5cf6';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 14);
    ctx.fill();
    ctx.stroke();

    // Corner decorative gothic rivets
    const rivets = [
      [cardX + 16, cardY + 16],
      [cardX + cardW - 16, cardY + 16],
      [cardX + 16, cardY + cardH - 16],
      [cardX + cardW - 16, cardY + cardH - 16]
    ];
    ctx.fillStyle = '#38bdf8';
    for (const [rx, ry] of rivets) {
      ctx.beginPath();
      ctx.arc(rx, ry, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shot Metadata Text
    const shotId = shot ? `SHOT ${String(shot.id).padStart(2, '0')}` : 'DÍA CERO';
    const shotSection = shot ? `[${shot.section}]` : '[SIN SECCIÓN]';
    const shotTitle = shot ? shot.title : 'PLANO EN BLANCO — CREACIÓN DÍA CERO';
    const shotPrompt = shot ? (shot.prompt || 'Sin prompt asignado') : 'Introduce prompt escueto y fotos de referencia para que Nova pinte este plano.';

    ctx.textAlign = 'center';

    // Badge Row
    ctx.font = 'bold 22px monospace';
    ctx.fillStyle = '#fc84c0';
    ctx.fillText(`${shotId} · ${shotSection}`, w / 2, cardY + 70);

    // Title
    ctx.font = 'bold 38px "Inter", sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(shotTitle, w / 2, cardY + 140);

    // Timecode
    ctx.font = '700 24px monospace';
    ctx.fillStyle = '#38bdf8';
    ctx.fillText(secondsToSMPTE(time), w / 2, cardY + 205);

    // Prompt Box
    ctx.fillStyle = 'rgba(10, 11, 16, 0.6)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(cardX + 60, cardY + 240, cardW - 120, 150, 8);
    ctx.fill();
    ctx.stroke();

    ctx.font = 'italic 18px "Inter", sans-serif';
    ctx.fillStyle = '#94a3b8';
    const cleanPrompt = shotPrompt.length > 110 ? shotPrompt.substring(0, 107) + '...' : shotPrompt;
    ctx.fillText(`“${cleanPrompt}”`, w / 2, cardY + 320);

    // Pulsing CTA Bar
    const pulseAlpha = 0.55 + 0.45 * Math.sin(performance.now() / 250);
    ctx.fillStyle = `rgba(138, 92, 246, ${pulseAlpha})`;
    ctx.font = 'bold 15px monospace';
    ctx.fillText('⚡ MODO B: AUDIO MÁSTER ACTIVO · PROYECCIÓN DINÁMICA DÍA CERO ⚡', w / 2, cardY + 460);
  }

  // ==========================================================================
  // UI & HUD State Synchronization
  // ==========================================================================

  getShotAtTime(seconds) {
    return this.shots.find(s => seconds >= s.start_time && seconds < s.end_time) || this.shots[this.shots.length - 1];
  }

  updateUI(time) {
    const smpte = secondsToSMPTE(time);
    const frameIndex = Math.floor(time * this.fps + 0.0001);

    // Header Timecode HUD
    this.timecodeDisplay.textContent = smpte;
    this.frameDisplay.textContent = `F: ${String(frameIndex).padStart(4, '0')} / ${this.totalFrames}`;

    // Timeline Scrubber & Ruler Playhead positions
    const percent = Math.min(100, Math.max(0, (time / this.totalDuration) * 100));
    const headerOffsetPx = 120;
    const rulerWidth = this.timeRuler.clientWidth - headerOffsetPx;
    const leftPx = headerOffsetPx + (percent / 100) * rulerWidth;

    if (this.rulerPlayhead) {
      this.rulerPlayhead.style.left = `${leftPx}px`;
    }
    if (this.timelineScrubber) {
      this.timelineScrubber.style.left = `${leftPx}px`;
    }

    // Current bar computation at 93 BPM (4/4 time signature -> 1 bar = 2.5806s)
    const barDuration = (60.0 / this.bpm) * 4.0;
    const currentBar = Math.min(105, Math.floor(time / barDuration) + 1);
    if (this.currentBarDisplay) {
      this.currentBarDisplay.textContent = `COMPÁS ${currentBar} / 105`;
    }

    // Active shot detection & update
    const shot = this.getShotAtTime(time);
    if (shot) {
      this.updateActiveShot(shot);
    }

    // Dynamic atmosphere sync under playhead
    if (window.timelineEngine && typeof window.timelineEngine.getAtmosphereAtTime === 'function') {
      const atm = window.timelineEngine.getAtmosphereAtTime(time);
      if (atm) {
        this.updateAtmosphereInspector(atm);
      }
    }

    // Notify registered onTimeUpdate listeners
    for (const fn of this.timeUpdateListeners) {
      try {
        fn(time, frameIndex);
      } catch (err) {
        console.error('Error in onTimeUpdate listener:', err);
      }
    }
  }

  updateActiveShot(shot) {
    if (!shot) return;
    this.currentShot = shot;

    // Stage HUD Banner
    this.shotOverlayId.textContent = `SHOT ${String(shot.id).padStart(2, '0')}`;
    this.shotOverlayTitle.textContent = shot.title;
    this.shotOverlaySection.textContent = `[${shot.section}]`;

    // Singer Badge Class
    this.shotOverlaySinger.className = `shot-overlay-singer singer-${shot.singer || 'instrumental'}`;
    this.shotOverlaySinger.textContent = (shot.singer || 'instrumental').toUpperCase();

    // Inspector Tab: Shot Details
    if (document.activeElement !== this.shotTitleInput) {
      this.shotTitleInput.value = shot.title;
    }
    if (document.activeElement !== this.shotPromptInput) {
      this.shotPromptInput.value = shot.prompt || '';
    }
    if (this.shotPromptStartInput && document.activeElement !== this.shotPromptStartInput) {
      this.shotPromptStartInput.value = shot.prompt_start || '';
    }
    if (this.shotPromptEndInput && document.activeElement !== this.shotPromptEndInput) {
      this.shotPromptEndInput.value = shot.prompt_end || '';
    }
    this.shotInDisplay.textContent = secondsToSMPTE(shot.start_time);
    this.shotOutDisplay.textContent = secondsToSMPTE(shot.end_time);

    // Keyframe Start Image
    if (this.shotThumbImg && this.shotThumbPlaceholder) {
      if (shot.image_path) {
        this.shotThumbImg.src = toMedia(shot.image_path);
        this.shotThumbImg.style.display = 'block';
        this.shotThumbPlaceholder.style.display = 'none';
        if (this.btnRemoveStartImg) this.btnRemoveStartImg.style.display = 'inline-block';
      } else {
        this.shotThumbImg.style.display = 'none';
        this.shotThumbPlaceholder.style.display = 'flex';
        if (this.btnRemoveStartImg) this.btnRemoveStartImg.style.display = 'none';
      }
    }

    // Keyframe End Image (FLF2V)
    if (this.shotEndThumbImg && this.shotEndThumbPlaceholder) {
      if (shot.end_image_path) {
        this.shotEndThumbImg.src = toMedia(shot.end_image_path);
        this.shotEndThumbImg.style.display = 'block';
        this.shotEndThumbPlaceholder.style.display = 'none';
        if (this.btnRemoveEndImg) this.btnRemoveEndImg.style.display = 'inline-block';
      } else {
        this.shotEndThumbImg.style.display = 'none';
        this.shotEndThumbPlaceholder.style.display = 'flex';
        if (this.btnRemoveEndImg) this.btnRemoveEndImg.style.display = 'none';
      }
    }

    // Refinement vs New Buttons Adaptive Visibility & Text (Clean, concise, icon-driven)
    const hasStartImg = Boolean(shot.image_path);
    if (this.btnRefineStartKf) {
      this.btnRefineStartKf.style.display = hasStartImg ? 'inline-flex' : 'none';
      this.btnRefineStartKf.innerHTML = '✨ Mejorar';
      this.btnRefineStartKf.title = 'Pedir mejora/corrección sobre la imagen actual (A/B)';
    }
    if (this.btnRequestStartKf) {
      this.btnRequestStartKf.innerHTML = hasStartImg ? '↻ Nueva' : '⚡ Generar';
      this.btnRequestStartKf.title = hasStartImg ? 'Generar nueva imagen desde cero (sin base)' : 'Pedir keyframe de inicio';
      if (hasStartImg) {
        this.btnRequestStartKf.classList.add('is-secondary');
      } else {
        this.btnRequestStartKf.classList.remove('is-secondary');
      }
    }

    const hasEndImg = Boolean(shot.end_image_path);
    if (this.btnRefineEndKf) {
      this.btnRefineEndKf.style.display = hasEndImg ? 'inline-flex' : 'none';
      this.btnRefineEndKf.innerHTML = '✨ Mejorar';
      this.btnRefineEndKf.title = 'Pedir mejora/corrección sobre la imagen actual (A/B)';
    }
    if (this.btnRequestEndKf) {
      this.btnRequestEndKf.innerHTML = hasEndImg ? '↻ Nueva' : '⚡ Generar';
      this.btnRequestEndKf.title = hasEndImg ? 'Generar nueva imagen desde cero (sin base)' : 'Pedir keyframe de fin';
      if (hasEndImg) {
        this.btnRequestEndKf.classList.add('is-secondary');
      } else {
        this.btnRequestEndKf.classList.remove('is-secondary');
      }
    }

    // Inspector Tab: RunPod / LatentSync Margins
    const margins = calculateLatentSyncMargins(shot, this.totalDuration, this.fps);
    this.checkHasSinging.checked = Boolean(shot.has_singing);
    if (!shot.has_singing) {
      this.marginPrerollVal.textContent = '0 frames (0.0 ms)';
      this.marginPostrollVal.textContent = '0 frames (0.0 ms)';
    } else {
      const preMs = (margins.pre_roll_sec * 1000).toFixed(1);
      const postMs = (margins.post_roll_sec * 1000).toFixed(1);
      this.marginPrerollVal.textContent = `+${margins.pre_roll_frames} frames (${preMs} ms)`;
      this.marginPostrollVal.textContent = `+${margins.post_roll_frames} frames (${postMs} ms)`;
    }
    this.marginPaddedRange.textContent = `${secondsToSMPTE(margins.padded_start_sec)} ➔ ${secondsToSMPTE(margins.padded_end_sec)}`;

    // Render Reference Images Gallery with Visual Previews & Removal
    this.renderReferenceImages(shot);

    if (document.activeElement !== this.wanSpatialInput) {
      this.wanSpatialInput.value = shot.spatial_anchor || '';
    }
    if (this.selectEnvironment && document.activeElement !== this.selectEnvironment && shot.environment) {
      this.selectEnvironment.value = shot.environment;
    }

    // Highlight active block on timeline
    if (this.laneShotsContent && typeof this.laneShotsContent.querySelectorAll === 'function') {
      const activeBlocks = this.laneShotsContent.querySelectorAll('.shot-block');
      activeBlocks.forEach((block) => {
        const bId = Number(block.dataset ? block.dataset.shotId : (block.getAttribute && block.getAttribute('data-shot-id')));
        if (bId === shot.id) {
          block.classList.add('active');
        } else {
          block.classList.remove('active');
        }
      });
    }
  }

  switchInspectorTab(tabId) {
    if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabPanes = document.querySelectorAll('.tab-pane');
    tabButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });
    tabPanes.forEach((pane) => {
      pane.classList.toggle('active', pane.id === tabId);
    });
  }

  updateAtmosphereInspector(atm) {
    if (!atm || typeof document === 'undefined') return;
    if (this.atmStateInput && document.activeElement !== this.atmStateInput) {
      this.atmStateInput.value = atm.state || '';
    }
    if (this.atmTitleInput && document.activeElement !== this.atmTitleInput) {
      this.atmTitleInput.value = atm.title || atm.state || '';
    }
    if (this.atmInDisplay) {
      this.atmInDisplay.textContent = secondsToSMPTE(atm.start_time, this.fps);
    }
    if (this.atmOutDisplay) {
      this.atmOutDisplay.textContent = secondsToSMPTE(atm.end_time, this.fps);
    }
    if (this.atmColorTempInput && document.activeElement !== this.atmColorTempInput) {
      this.atmColorTempInput.value = atm.color_temp || '';
    }
    if (this.atmColorTempSelect && this.atmColorTempSelect.options) {
      const match = Array.from(this.atmColorTempSelect.options).some(o => o.value === atm.color_temp);
      this.atmColorTempSelect.value = match ? atm.color_temp : 'custom';
    }
    if (this.atmThemeSelect && document.activeElement !== this.atmThemeSelect) {
      this.atmThemeSelect.value = atm.css_class || 'atm-noche';
    }
    if (this.atmPromptInput && document.activeElement !== this.atmPromptInput) {
      this.atmPromptInput.value = atm.prompt || '';
    }
  }

  updateShuttleBadge() {
    this.shuttleBadge.className = 'shuttle-badge';
    if (this.state === 'PAUSED') {
      this.shuttleBadge.textContent = 'PAUSED';
    } else if (this.state === 'FORWARD') {
      this.shuttleBadge.textContent = `${this.shuttleSpeed}x`;
      this.shuttleBadge.classList.add('playing');
    } else if (this.state === 'REVERSE') {
      this.shuttleBadge.textContent = `${this.shuttleSpeed}x REV`;
      this.shuttleBadge.classList.add('reverse');
    }
  }

  // ==========================================================================
  // Timeline Multitrack Construction
  // ==========================================================================

  buildTimelineTrackShots() {
    if (!this.laneShotsContent || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    this.laneShotsContent.innerHTML = '';
    for (const shot of this.shots) {
      const block = document.createElement('div');
      block.className = 'shot-block';
      if (!block.dataset) block.dataset = {};
      block.dataset.shotId = String(shot.id);

      const leftPercent = (shot.start_time / this.totalDuration) * 100;
      const widthPercent = (shot.duration / this.totalDuration) * 100;
      block.style.left = `${leftPercent}%`;
      block.style.width = `${Math.max(1.2, widthPercent)}%`;

      block.innerHTML = `
        <div class="shot-block-info">
          <span class="shot-block-title">#${String(shot.id).padStart(2, '0')} ${shot.name || shot.title}</span>
          <span class="shot-block-time">${secondsToSMPTE(shot.start_time)} (${shot.duration.toFixed(1)}s)</span>
        </div>
      `;

      block.addEventListener('click', (e) => {
        e.stopPropagation();
        this.seek(shot.start_time);
      });

      this.laneShotsContent.appendChild(block);
    }
  }

  buildTimelineRulerTicks() {
    const ticksContainer = document.getElementById('ruler-ticks');
    if (!ticksContainer || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    ticksContainer.innerHTML = '';

    // Major marks every 15 seconds
    const interval = 15.0;
    const numTicks = Math.floor(this.totalDuration / interval);

    for (let i = 0; i <= numTicks; i++) {
      const sec = i * interval;
      const percent = (sec / this.totalDuration) * 100;
      const tick = document.createElement('div');
      tick.className = 'ruler-tick major';
      tick.style.left = `${percent}%`;

      const label = document.createElement('span');
      label.className = 'ruler-tick-label';
      label.textContent = secondsToSMPTE(sec);
      tick.appendChild(label);

      ticksContainer.appendChild(tick);
    }
  }

  // ==========================================================================
  // Event Bindings & Listeners
  // ==========================================================================

  bindEvents() {
    // Header Transport Controls
    document.getElementById('btn-play-pause').addEventListener('click', () => this.togglePlayPause());
    document.getElementById('btn-stop').addEventListener('click', () => this.pause());
    document.getElementById('btn-shuttle-fwd').addEventListener('click', () => this.shuttleForward());
    document.getElementById('btn-shuttle-rev').addEventListener('click', () => this.shuttleReverse());
    document.getElementById('btn-step-prev').addEventListener('click', () => this.stepFrame(-1));
    document.getElementById('btn-step-next').addEventListener('click', () => this.stepFrame(1));

    // Mode Toggle
    this.btnModeToggle.addEventListener('click', () => this.toggleMode());

    // BPM Snap Button
    const btnBpmSnap = document.getElementById('btn-bpm-snap');
    btnBpmSnap.addEventListener('click', () => {
      this.bpmSnapEnabled = !this.bpmSnapEnabled;
      const dot = btnBpmSnap.querySelector('.snap-dot');
      if (dot) dot.classList.toggle('active', this.bpmSnapEnabled);
    });

    // Fullscreen Button
    const btnFullscreen = document.getElementById('btn-fullscreen');
    btnFullscreen.addEventListener('click', () => {
      if (window.electronAPI && typeof window.electronAPI.toggleFullscreen === 'function') {
        window.electronAPI.toggleFullscreen();
      }
    });

    // Inspector Tabs
    const tabButtons = document.querySelectorAll('.tab-btn');
    tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.switchInspectorTab(btn.dataset.tab);
        if (btn.dataset.tab === 'tab-atmosphere' && window.timelineEngine) {
          const atm = window.timelineEngine.getActiveAtmosphere();
          if (atm) {
            this.updateAtmosphereInspector(atm);
          }
        } else if (btn.dataset.tab === 'tab-cast') {
          this.renderCastInspector();
        }
      });
    });

    // Atmosphere Inspector Form Events
    if (this.atmStateInput) {
      this.atmStateInput.addEventListener('input', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ state: this.atmStateInput.value });
          this.setDirty(true);
        }
      });
    }
    if (this.atmTitleInput) {
      this.atmTitleInput.addEventListener('input', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ title: this.atmTitleInput.value });
          this.setDirty(true);
        }
      });
    }
    if (this.atmColorTempInput) {
      this.atmColorTempInput.addEventListener('input', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ color_temp: this.atmColorTempInput.value });
          this.setDirty(true);
        }
      });
    }
    if (this.atmColorTempSelect) {
      this.atmColorTempSelect.addEventListener('change', () => {
        if (this.atmColorTempSelect.value !== 'custom') {
          if (this.atmColorTempInput) this.atmColorTempInput.value = this.atmColorTempSelect.value;
          if (window.timelineEngine) {
            window.timelineEngine.updateActiveAtmosphere({ color_temp: this.atmColorTempSelect.value });
            this.setDirty(true);
          }
        }
      });
    }
    if (this.atmThemeSelect) {
      this.atmThemeSelect.addEventListener('change', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ css_class: this.atmThemeSelect.value });
          this.setDirty(true);
        }
      });
    }
    if (this.atmPromptInput) {
      this.atmPromptInput.addEventListener('input', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ prompt: this.atmPromptInput.value });
          this.setDirty(true);
        }
      });
    }
    if (this.btnAddAtmosphere) {
      this.btnAddAtmosphere.addEventListener('click', () => {
        if (window.timelineEngine) {
          const res = window.timelineEngine.splitAtmosphereAtTime(this.currentTime);
          if (res.success && res.newAtmosphere) {
            this.updateAtmosphereInspector(res.newAtmosphere);
            this.setDirty(true);
          }
        }
      });
    }
    if (this.btnDeleteAtmosphere) {
      this.btnDeleteAtmosphere.addEventListener('click', () => {
        if (window.timelineEngine) {
          const res = window.timelineEngine.deleteAtmosphere();
          if (res.success) {
            const active = window.timelineEngine.getActiveAtmosphere();
            if (active) this.updateAtmosphereInspector(active);
            this.setDirty(true);
          }
        }
      });
    }

    // Time Ruler Click Scrubbing
    this.timeRuler.addEventListener('click', (e) => {
      const rect = this.timeRuler.getBoundingClientRect();
      const headerOffsetPx = 120;
      const clickX = e.clientX - rect.left - headerOffsetPx;
      const availWidth = rect.width - headerOffsetPx;
      if (availWidth > 0 && clickX >= 0) {
        const ratio = Math.max(0, Math.min(1, clickX / availWidth));
        const targetTime = ratio * this.totalDuration;
        this.seek(targetTime);
        if (window.timelineEngine) {
          window.timelineEngine.setPlayhead(targetTime, 'user');
        }
      }
    });

    // Global Keyboard Shortcuts (Ctrl+S, Ctrl+O, J-K-L, Space, Arrows, B)
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', (e) => {
        // 1. Universal Project Shortcuts
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
          e.preventDefault();
          if (e.shiftKey) {
            this.saveProjectAs();
          } else {
            this.saveProject();
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyO') {
          e.preventDefault();
          this.openProject();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyN') {
          e.preventDefault();
          this.newProject();
          return;
        }

        // Ignore transport hotkeys when editing inputs or textareas
        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
          return;
        }

        switch (e.code) {
          case 'Space':
            e.preventDefault();
            this.togglePlayPause();
            break;
          case 'KeyK':
            e.preventDefault();
            this.pause();
            break;
          case 'KeyL':
            e.preventDefault();
            this.shuttleForward();
            break;
          case 'KeyJ':
            e.preventDefault();
            this.shuttleReverse();
            break;
          case 'ArrowLeft':
            e.preventDefault();
            this.stepFrame(-1);
            break;
          case 'ArrowRight':
            e.preventDefault();
            this.stepFrame(1);
            break;
          case 'KeyB':
            e.preventDefault();
            this.bpmSnapEnabled = !this.bpmSnapEnabled;
            const dot = btnBpmSnap.querySelector('.snap-dot');
            if (dot) dot.classList.toggle('active', this.bpmSnapEnabled);
            if (window.timelineEngine) window.timelineEngine.setBpmSnap(this.bpmSnapEnabled);
            break;
        }
      });
    }

    // Helper to get currently inspected/selected shot or playhead shot
    const getActiveTargetShot = () => this.currentShot || this.getShotAtTime(this.currentTime);

    // Two-Way Binding for Shot Title Input
    if (this.shotTitleInput) {
      this.shotTitleInput.addEventListener('input', () => {
        const activeShot = getActiveTargetShot();
        if (activeShot) {
          activeShot.title = this.shotTitleInput.value;
          activeShot.name = this.shotTitleInput.value;
          this.shotOverlayTitle.textContent = activeShot.title;
          if (window.timelineEngine) {
            const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
            if (s) {
              s.title = this.shotTitleInput.value;
              s.name = this.shotTitleInput.value;
              window.timelineEngine.renderTrackShots();
            }
          }
          this.setDirty(true);
        }
      });
    }

    // Two-Way Binding for Shot Prompt Input (Motion / Action Wan 2.1)
    if (this.shotPromptInput) {
      this.shotPromptInput.addEventListener('input', () => {
        const activeShot = getActiveTargetShot();
        if (activeShot) {
          activeShot.prompt = this.shotPromptInput.value;
          if (window.timelineEngine) {
            const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
            if (s) s.prompt = this.shotPromptInput.value;
          }
          this.setDirty(true);
        }
      });
    }

    // Two-Way Binding for Shot Prompt Start Input (T0 Visual)
    if (this.shotPromptStartInput) {
      this.shotPromptStartInput.addEventListener('input', () => {
        const activeShot = getActiveTargetShot();
        if (activeShot) {
          activeShot.prompt_start = this.shotPromptStartInput.value;
          if (window.timelineEngine) {
            const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
            if (s) s.prompt_start = this.shotPromptStartInput.value;
          }
          this.setDirty(true);
        }
      });
    }

    // Two-Way Binding for Shot Prompt End Input (FLF2V Visual)
    if (this.shotPromptEndInput) {
      this.shotPromptEndInput.addEventListener('input', () => {
        const activeShot = getActiveTargetShot();
        if (activeShot) {
          activeShot.prompt_end = this.shotPromptEndInput.value;
          if (window.timelineEngine) {
            const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
            if (s) s.prompt_end = this.shotPromptEndInput.value;
          }
          this.setDirty(true);
        }
      });
    }

    // Two-Way Binding for Has Singing Checkbox
    if (this.checkHasSinging) {
      this.checkHasSinging.addEventListener('change', () => {
        const activeShot = getActiveTargetShot();
        if (activeShot) {
          activeShot.has_singing = this.checkHasSinging.checked;
          if (window.timelineEngine) {
            const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
            if (s) s.has_singing = activeShot.has_singing;
          }
          this.updateActiveShot(activeShot);
          this.setDirty(true);
          this.broadcastState();
        }
      });
    }

    // Add Blank Shot Button (+ Nuevo Plano)
    const btnAddShot = document.getElementById('btn-add-shot');
    if (btnAddShot) {
      btnAddShot.addEventListener('click', () => {
        this.addBlankShot();
      });
    }

    // Dedicated Keyframe Generation Request Handler (Start vs End, with Refinement support)
    const handleKeyframeRequest = async (target, btnElement, isRefinement = false) => {
      const activeShot = getActiveTargetShot();
      if (!activeShot) return;

      const visualPrompt = target === 'start'
        ? ((this.shotPromptStartInput ? this.shotPromptStartInput.value.trim() : '') || activeShot.prompt_start || activeShot.prompt || '')
        : ((this.shotPromptEndInput ? this.shotPromptEndInput.value.trim() : '') || activeShot.prompt_end || activeShot.prompt || '');
      
      if (target === 'start') {
        activeShot.prompt_start = visualPrompt;
      } else {
        activeShot.prompt_end = visualPrompt;
      }

      const existingImage = target === 'start' ? activeShot.image_path : activeShot.end_image_path;
      const willRefine = Boolean(isRefinement && existingImage);
      const motionPrompt = (this.shotPromptInput ? this.shotPromptInput.value.trim() : '') || activeShot.prompt || '';
      const targetLabel = target === 'start' ? 'Inicio (T0)' : 'Fin (FLF2V)';

      const payload = {
        shot_id: activeShot.id,
        shot_title: activeShot.title,
        target,
        is_refinement: willRefine,
        base_image_path: willRefine ? existingImage : null,
        prompt: visualPrompt,
        motion_prompt: motionPrompt,
        reference_images: activeShot.reference_images || [],
        cast: activeShot.cast || [],
        aspect_ratio: '16:9'
      };

      try {
        if (window.electronAPI && typeof window.electronAPI.enqueueKeyframeRequest === 'function') {
          await window.electronAPI.enqueueKeyframeRequest(payload);
        } else if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
          window.electronAPI.sendMCPResponse({
            action: 'director_generate_keyframe',
            data: payload
          });
        }
        if (btnElement) {
          const originalText = btnElement.innerHTML;
          btnElement.classList.add('enqueued');
          btnElement.innerHTML = willRefine ? '✨ En cola...' : '⚡ En cola...';
          setTimeout(() => {
            btnElement.classList.remove('enqueued');
            btnElement.innerHTML = originalText;
          }, 3500);
        }
        const actionDesc = willRefine ? 'Mejora solicitada sobre imagen actual' : 'Solicitud encolada';
        this.showQueueToast(`✓ ${actionDesc} para Nova: Plano ${activeShot.id} [${targetLabel}]`, true);
      } catch (err) {
        console.error('[KeyframeQueue] Error encolando:', err);
        this.showQueueToast(`✖ Error encolando solicitud: ${err.message}`, false);
      }
    };

    if (this.btnRequestStartKf) {
      this.btnRequestStartKf.addEventListener('click', () => {
        handleKeyframeRequest('start', this.btnRequestStartKf, false);
      });
    }

    if (this.btnRefineStartKf) {
      this.btnRefineStartKf.addEventListener('click', () => {
        handleKeyframeRequest('start', this.btnRefineStartKf, true);
      });
    }

    if (this.btnRequestEndKf) {
      this.btnRequestEndKf.addEventListener('click', () => {
        handleKeyframeRequest('end', this.btnRequestEndKf, false);
      });
    }

    if (this.btnRefineEndKf) {
      this.btnRefineEndKf.addEventListener('click', () => {
        handleKeyframeRequest('end', this.btnRefineEndKf, true);
      });
    }

    // Legacy Fallback Request Keyframe to Nova Button (hidden in UI)
    const btnRequestKeyframe = document.getElementById('btn-request-keyframe');
    if (btnRequestKeyframe) {
      btnRequestKeyframe.addEventListener('click', () => {
        handleKeyframeRequest('start', btnRequestKeyframe);
      });
    }

    // Start Keyframe Actions (Poner, Cambiar, Quitar, Clic Preview)
    if (this.btnEditStartImg) {
      this.btnEditStartImg.addEventListener('click', async () => {
        const active = getActiveTargetShot();
        if (!active) return;
        if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog();
          if (res && !res.canceled && res.filePath) {
            this.setShotImage(active.id, res.filePath);
          }
        }
      });
    }

    if (this.btnRemoveStartImg) {
      this.btnRemoveStartImg.addEventListener('click', (e) => {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        const active = getActiveTargetShot();
        if (!active) return;
        this.setShotImage(active.id, null);
      });
    }

    if (this.shotThumbBox) {
      this.shotThumbBox.addEventListener('click', async (e) => {
        if (e.target && e.target.closest && e.target.closest('.btn-kf-action')) return;
        const active = getActiveTargetShot();
        if (!active) return;
        if (active.image_path) {
          this.openImagePreviewModal(active.image_path, `${active.title} — Imagen Inicio`);
        } else if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog();
          if (res && !res.canceled && res.filePath) {
            this.setShotImage(active.id, res.filePath);
          }
        }
      });
    }

    // End Keyframe Actions (Poner, Cambiar, Quitar, Clic Preview)
    if (this.btnEditEndImg) {
      this.btnEditEndImg.addEventListener('click', async () => {
        const active = getActiveTargetShot();
        if (!active) return;
        if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog();
          if (res && !res.canceled && res.filePath) {
            this.setShotEndImage(active.id, res.filePath);
          }
        }
      });
    }

    if (this.btnRemoveEndImg) {
      this.btnRemoveEndImg.addEventListener('click', (e) => {
        if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
        const active = getActiveTargetShot();
        if (!active) return;
        this.setShotEndImage(active.id, null);
      });
    }

    if (this.shotEndThumbBox) {
      this.shotEndThumbBox.addEventListener('click', async (e) => {
        if (e.target && e.target.closest && e.target.closest('.btn-kf-action')) return;
        const active = getActiveTargetShot();
        if (!active) return;
        if (active.end_image_path) {
          this.openImagePreviewModal(active.end_image_path, `${active.title} — Imagen Fin`);
        } else if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog();
          if (res && !res.canceled && res.filePath) {
            this.setShotEndImage(active.id, res.filePath);
          }
        }
      });
    }

    // Add Reference Image from File Dialog
    const btnAddRefFile = document.getElementById('btn-add-ref-file');
    const btnAddRef = document.getElementById('btn-add-ref');
    const handleAddImage = async () => {
      const activeShot = getActiveTargetShot();
      if (!activeShot) return;
      activeShot.reference_images = Array.isArray(activeShot.reference_images) ? activeShot.reference_images : [];

      if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
        const res = await window.electronAPI.openImageDialog();
        if (res && !res.canceled && res.filePath) {
          if (!activeShot.reference_images.includes(res.filePath)) {
            activeShot.reference_images.push(res.filePath);
            this.setDirty(true);
            this.renderReferenceImages(activeShot);
            this.broadcastState();
          }
        }
      }
    };
    if (btnAddRefFile) btnAddRefFile.addEventListener('click', handleAddImage);
    if (btnAddRef) btnAddRef.addEventListener('click', handleAddImage);

    // Modal Close Button & Backdrop Click
    const btnCloseModal = document.getElementById('btn-close-modal');
    if (btnCloseModal) {
      btnCloseModal.addEventListener('click', () => this.closeImagePreviewModal());
    }
    const modal = document.getElementById('image-preview-modal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeImagePreviewModal();
      });
    }

    // Keyframe Review Modal Event Handlers
    const btnCloseReview = document.getElementById('btn-close-review-modal');
    if (btnCloseReview) {
      btnCloseReview.addEventListener('click', () => this.closeKeyframeReviewModal());
    }
    const btnAcceptReview = document.getElementById('btn-accept-keyframe');
    if (btnAcceptReview) {
      btnAcceptReview.addEventListener('click', () => this.acceptKeyframeCandidate());
    }
    const btnRejectReview = document.getElementById('btn-reject-keyframe');
    if (btnRejectReview) {
      btnRejectReview.addEventListener('click', () => this.rejectKeyframeCandidate());
    }
    const reviewModal = document.getElementById('keyframe-review-modal');
    if (reviewModal) {
      reviewModal.addEventListener('click', (e) => {
        if (e.target === reviewModal) this.closeKeyframeReviewModal();
      });
    }
    const reviewOrigFrame = document.getElementById('review-orig-frame');
    if (reviewOrigFrame) {
      reviewOrigFrame.addEventListener('click', () => {
        if (this.pendingKeyframeCandidate) {
          const path = this.pendingKeyframeCandidate.original_image_path || (this.pendingKeyframeCandidate.target === 'start' ? this.currentShot?.image_path : this.currentShot?.end_image_path);
          if (path) this.openImagePreviewModal(path, 'Imagen Actual (Original)');
        }
      });
    }
    const reviewCandFrame = document.getElementById('review-cand-frame');
    if (reviewCandFrame) {
      reviewCandFrame.addEventListener('click', () => {
        if (this.pendingKeyframeCandidate && this.pendingKeyframeCandidate.candidate_image_path) {
          this.openImagePreviewModal(this.pendingKeyframeCandidate.candidate_image_path, 'Propuesta de Mejora (Nova)');
        }
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          this.closeImagePreviewModal();
          this.closeKeyframeReviewModal();
        }
      });
    }
  }

  renderReferenceImages(shot) {
    if (!shot || typeof document === 'undefined') return;
    shot.reference_images = Array.isArray(shot.reference_images) ? shot.reference_images : [];

    const badge = document.getElementById('reference-count-badge');
    if (badge) {
      badge.textContent = String(shot.reference_images.length);
    }

    const gallery = document.getElementById('reference-gallery');
    if (gallery && typeof gallery.appendChild === 'function') {
      gallery.innerHTML = '';
      if (shot.reference_images.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'ref-empty-state';
        empty.textContent = 'Sin imágenes de referencia asignadas a este plano';
        gallery.appendChild(empty);
      } else {
        for (const refPath of shot.reference_images) {
          if (!refPath) continue;
          const card = document.createElement('div');
          card.className = 'ref-card';
          if (!card.dataset) card.dataset = {};
          card.dataset.refPath = refPath;

          const rawName = String(refPath).split('/').pop().replace(/\.[^/.]+$/, '');
          const cleanName = rawName.replace(/_/g, ' ');

          // Thumbnail preview container
          const thumbWrap = document.createElement('div');
          thumbWrap.className = 'ref-thumb-wrapper';
          thumbWrap.title = 'Clic para ampliar vista previa';

          const img = document.createElement('img');
          img.className = 'ref-thumb-img';
          img.alt = cleanName;
          img.src = toMedia(refPath);
          img.onerror = () => {
            if (thumbWrap.classList && typeof thumbWrap.classList.add === 'function') {
              thumbWrap.classList.add('error');
            }
          };
          thumbWrap.appendChild(img);

          const zoomIcon = document.createElement('span');
          zoomIcon.className = 'ref-zoom-icon';
          zoomIcon.textContent = '🔍';
          thumbWrap.appendChild(zoomIcon);

          thumbWrap.addEventListener('click', () => {
            this.openImagePreviewModal(refPath, cleanName);
          });

          // Card footer / label
          const body = document.createElement('div');
          body.className = 'ref-card-body';
          const nameSpan = document.createElement('span');
          nameSpan.className = 'ref-card-name';
          nameSpan.textContent = cleanName;
          nameSpan.title = refPath;
          body.appendChild(nameSpan);

          // Delete button
          const btnDel = document.createElement('button');
          btnDel.type = 'button';
          btnDel.className = 'btn-remove-ref';
          btnDel.title = 'Eliminar referencia de este plano';
          btnDel.textContent = '×';
          btnDel.addEventListener('click', (e) => {
            if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
            const idx = shot.reference_images.indexOf(refPath);
            if (idx >= 0) {
              shot.reference_images.splice(idx, 1);
              this.setDirty(true);
              this.renderReferenceImages(shot);
              this.broadcastState();
            }
          });

          card.appendChild(thumbWrap);
          card.appendChild(body);
          card.appendChild(btnDel);
          gallery.appendChild(card);
        }
      }
    }

    // Cast quick-add buttons
    const castGroup = document.getElementById('cast-quick-add-group');
    if (castGroup && typeof castGroup.appendChild === 'function' && typeof window !== 'undefined' && window.castManager && typeof window.castManager.getCastReferenceList === 'function') {
      castGroup.innerHTML = '';
      const castRefs = window.castManager.getCastReferenceList();
      for (const ref of castRefs) {
        if (!ref.character_sheet) continue;
        const isAttached = shot.reference_images.some(p => {
          if (p === ref.character_sheet) return true;
          const pBase = String(p).split('/').pop().toLowerCase();
          const refBase = String(ref.character_sheet).split('/').pop().toLowerCase();
          if (pBase === refBase) return true;
          if (ref.name && ref.name.toLowerCase() === 'vega' && /turnaround_vega/i.test(pBase)) return true;
          if (ref.name && ref.name.toLowerCase() === 'nova' && /turnaround_nova/i.test(pBase)) return true;
          if (ref.name && ref.name.toLowerCase() === 'twinber' && /turnaround_twinber/i.test(pBase)) return true;
          return false;
        });
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `btn-cast-quick ${isAttached ? 'attached' : ''}`;
        btn.innerHTML = `${isAttached ? '✓' : '+'} ${ref.name}`;
        if (ref.color && !isAttached) {
          btn.style.borderColor = ref.color;
        }
        btn.title = isAttached
          ? `Quitar referencia de ${ref.name} de este plano`
          : `Añadir referencia de ${ref.name} a este plano`;

        btn.addEventListener('click', () => {
          const matchingIndices = [];
          shot.reference_images.forEach((p, i) => {
            if (p === ref.character_sheet) {
              matchingIndices.push(i);
            } else {
              const pBase = String(p).split('/').pop().toLowerCase();
              const refBase = String(ref.character_sheet).split('/').pop().toLowerCase();
              if (pBase === refBase) {
                matchingIndices.push(i);
              } else if (ref.name && ref.name.toLowerCase() === 'vega' && /turnaround_vega/i.test(pBase)) {
                matchingIndices.push(i);
              } else if (ref.name && ref.name.toLowerCase() === 'nova' && /turnaround_nova/i.test(pBase)) {
                matchingIndices.push(i);
              } else if (ref.name && ref.name.toLowerCase() === 'twinber' && /turnaround_twinber/i.test(pBase)) {
                matchingIndices.push(i);
              }
            }
          });
          if (matchingIndices.length > 0) {
            for (let i = matchingIndices.length - 1; i >= 0; i--) {
              shot.reference_images.splice(matchingIndices[i], 1);
            }
          } else {
            shot.reference_images.push(ref.character_sheet);
          }
          this.setDirty(true);
          this.renderReferenceImages(shot);
          this.broadcastState();
        });
        castGroup.appendChild(btn);
      }
    }
  }

  openImagePreviewModal(imagePath, title) {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('image-preview-modal');
    const modalImg = document.getElementById('modal-preview-img');
    const modalTitle = document.getElementById('modal-image-title');
    const modalPath = document.getElementById('modal-image-path');
    if (!modal || !modalImg) return;

    modalImg.src = toMedia(imagePath);
    if (modalTitle) modalTitle.textContent = title || 'Previsualización de Referencia';
    if (modalPath) modalPath.textContent = imagePath;
    modal.style.display = 'flex';
  }

  showQueueToast(message, isSuccess = true) {
    if (typeof document === 'undefined') return;
    const toast = this.kfQueueToast || document.getElementById('kf-queue-toast');
    if (!toast) return;

    toast.textContent = message;
    toast.className = `kf-queue-toast ${isSuccess ? 'success' : 'error'}`;
    toast.style.display = 'flex';
    if (this._kfToastTimer) clearTimeout(this._kfToastTimer);
    this._kfToastTimer = setTimeout(() => {
      toast.style.display = 'none';
    }, 4000);
  }

  closeImagePreviewModal() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('image-preview-modal');
    if (!modal) return;
    modal.style.display = 'none';
    const modalImg = document.getElementById('modal-preview-img');
    if (modalImg) modalImg.src = '';
  }

  // ==========================================================================
  // Keyframe Review & A/B Comparison Modal
  // ==========================================================================

  showKeyframeReviewModal(data) {
    if (typeof document === 'undefined' || !data) return;
    this.pendingKeyframeCandidate = data;
    const modal = document.getElementById('keyframe-review-modal');
    if (!modal) return;

    const shotId = Number(data.shot_id);
    const shot = (this.shots && this.shots.find(s => s.id === shotId)) || this.currentShot;
    const target = data.target || (data.is_end_image ? 'end' : 'start');
    const targetLabel = target === 'start' ? 'Inicio (T0)' : 'Fin (FLF2V)';

    const origPath = data.original_image_path || (target === 'start' ? shot?.image_path : shot?.end_image_path);
    const candPath = data.candidate_image_path || data.image_path;

    const titleElem = document.getElementById('review-modal-title');
    if (titleElem) {
      const shotTitle = (shot && shot.title) ? ` — ${shot.title}` : '';
      titleElem.textContent = `Plano ${shotId}${shotTitle} [${targetLabel}]`;
    }

    const origImg = document.getElementById('review-orig-img');
    const origPathElem = document.getElementById('review-orig-path');
    if (origImg) {
      if (origPath) {
        origImg.src = toMedia(origPath);
        origImg.style.display = 'block';
      } else {
        origImg.src = '';
        origImg.style.display = 'none';
      }
    }
    if (origPathElem) {
      origPathElem.textContent = origPath ? origPath.split('/').pop() : '(Sin imagen previa)';
      origPathElem.title = origPath || '';
    }

    const candImg = document.getElementById('review-cand-img');
    const candPathElem = document.getElementById('review-cand-path');
    if (candImg) {
      if (candPath) {
        candImg.src = toMedia(candPath);
        candImg.style.display = 'block';
      } else {
        candImg.src = '';
        candImg.style.display = 'none';
      }
    }
    if (candPathElem) {
      candPathElem.textContent = candPath ? candPath.split('/').pop() : '';
      candPathElem.title = candPath || '';
    }

    const promptElem = document.getElementById('review-prompt-text');
    if (promptElem) {
      promptElem.textContent = data.prompt || data.correction_prompt || '(Sin prompt especificado)';
    }

    modal.style.display = 'flex';
  }

  closeKeyframeReviewModal() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('keyframe-review-modal');
    if (modal) modal.style.display = 'none';
    this.pendingKeyframeCandidate = null;
  }

  acceptKeyframeCandidate() {
    if (!this.pendingKeyframeCandidate) return;
    const { shot_id, target, candidate_image_path } = this.pendingKeyframeCandidate;
    const sid = Number(shot_id);
    const isEnd = target === 'end';

    try {
      if (isEnd) {
        this.setShotEndImage(sid, candidate_image_path);
      } else {
        this.setShotImage(sid, candidate_image_path);
      }

      if (typeof this.saveProject === 'function') {
        this.saveProject();
      }

      this.showQueueToast(`✓ Propuesta aceptada y aplicada al Plano ${sid} [${isEnd ? 'Fin' : 'Inicio'}]`, true);
    } catch (err) {
      console.error('[KeyframeReview] Error accepting candidate:', err);
      this.showQueueToast(`✖ Error al aplicar propuesta: ${err.message}`, false);
    }

    this.closeKeyframeReviewModal();
  }

  rejectKeyframeCandidate() {
    if (!this.pendingKeyframeCandidate) return;
    const { shot_id, target } = this.pendingKeyframeCandidate;
    const sid = Number(shot_id);
    const isEnd = target === 'end';
    this.showQueueToast(`✖ Propuesta descartada. Se conserva la imagen actual del Plano ${sid} [${isEnd ? 'Fin' : 'Inicio'}]`, false);
    this.closeKeyframeReviewModal();
  }

  // ==========================================================================
  // Project Cast & Character Management (Tab Reparto)
  // ==========================================================================

  bindCastEvents() {
    if (typeof document === 'undefined') return;

    // Add Character Button
    const btnAddChar = document.getElementById('btn-add-character');
    if (btnAddChar) {
      btnAddChar.addEventListener('click', () => {
        this.openCharacterModal(null);
      });
    }

    // Modal Close buttons
    const btnClose = document.getElementById('btn-close-char-modal');
    if (btnClose) {
      btnClose.addEventListener('click', () => this.closeCharacterModal());
    }
    const btnCancel = document.getElementById('btn-cancel-char-modal');
    if (btnCancel) {
      btnCancel.addEventListener('click', () => this.closeCharacterModal());
    }

    // Modal backdrop click to close
    const modal = document.getElementById('character-modal');
    if (modal) {
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeCharacterModal();
      });
    }

    // Color Presets
    const colorPresets = document.querySelectorAll('.btn-color-preset');
    const colorInput = document.getElementById('char-color-input');
    colorPresets.forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = btn.getAttribute('data-color');
        if (c && colorInput) {
          colorInput.value = c;
        }
      });
    });

    // Browse Character Sheet
    const btnBrowseSheet = document.getElementById('btn-browse-sheet');
    const sheetInput = document.getElementById('char-sheet-input');
    const sheetPreviewImg = document.getElementById('char-sheet-preview-img');
    const sheetPlaceholder = document.getElementById('char-sheet-placeholder');
    if (btnBrowseSheet) {
      btnBrowseSheet.addEventListener('click', async () => {
        if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog({
            title: 'Seleccionar Hoja de Personaje (Character Sheet)'
          });
          if (!res.canceled && res.filePath) {
            sheetInput.value = res.filePath;
            this.updateModalAssetPreview(sheetInput.value, sheetPreviewImg, sheetPlaceholder);
          }
        }
      });
    }

    // Clear Sheet
    const btnClearSheet = document.getElementById('btn-clear-sheet');
    if (btnClearSheet) {
      btnClearSheet.addEventListener('click', () => {
        if (sheetInput) sheetInput.value = '';
        this.updateModalAssetPreview('', sheetPreviewImg, sheetPlaceholder);
      });
    }

    // Browse Avatar / Associated Image
    const btnBrowseAvatar = document.getElementById('btn-browse-avatar');
    const avatarInput = document.getElementById('char-avatar-input');
    const avatarPreviewImg = document.getElementById('char-avatar-preview-img');
    const avatarPlaceholder = document.getElementById('char-avatar-placeholder');
    if (btnBrowseAvatar) {
      btnBrowseAvatar.addEventListener('click', async () => {
        if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog({
            title: 'Seleccionar Avatar o Retrato del Personaje'
          });
          if (!res.canceled && res.filePath) {
            avatarInput.value = res.filePath;
            this.updateModalAssetPreview(avatarInput.value, avatarPreviewImg, avatarPlaceholder);
          }
        }
      });
    }

    // Clear Avatar
    const btnClearAvatar = document.getElementById('btn-clear-avatar');
    if (btnClearAvatar) {
      btnClearAvatar.addEventListener('click', () => {
        if (avatarInput) avatarInput.value = '';
        this.updateModalAssetPreview('', avatarPreviewImg, avatarPlaceholder);
      });
    }

    // Live input change previews
    if (sheetInput) {
      sheetInput.addEventListener('input', () => {
        this.updateModalAssetPreview(sheetInput.value.trim(), sheetPreviewImg, sheetPlaceholder);
      });
    }
    if (avatarInput) {
      avatarInput.addEventListener('input', () => {
        this.updateModalAssetPreview(avatarInput.value.trim(), avatarPreviewImg, avatarPlaceholder);
      });
    }

    // Click on preview thumb in modal opens Lightbox
    const sheetBox = document.getElementById('char-sheet-preview-box');
    if (sheetBox) {
      sheetBox.addEventListener('click', () => {
        if (sheetInput && sheetInput.value.trim()) {
          this.openImagePreviewModal(sheetInput.value.trim(), 'Hoja de Personaje');
        }
      });
    }
    const avatarBox = document.getElementById('char-avatar-preview-box');
    if (avatarBox) {
      avatarBox.addEventListener('click', () => {
        if (avatarInput && avatarInput.value.trim()) {
          this.openImagePreviewModal(avatarInput.value.trim(), 'Avatar de Personaje');
        }
      });
    }

    // Save Character
    const btnSave = document.getElementById('btn-save-char');
    if (btnSave) {
      btnSave.addEventListener('click', () => {
        this.saveCharacterFromModal();
      });
    }
  }

  updateModalAssetPreview(filePath, imgElement, placeholderElement) {
    if (!imgElement || !placeholderElement) return;
    if (filePath && filePath.trim()) {
      imgElement.src = toMedia(filePath.trim());
      imgElement.style.display = 'block';
      placeholderElement.style.display = 'none';
      imgElement.onerror = () => {
        imgElement.style.display = 'none';
        placeholderElement.style.display = 'flex';
        placeholderElement.textContent = 'No encontrada';
      };
    } else {
      imgElement.removeAttribute('src');
      imgElement.style.display = 'none';
      placeholderElement.style.display = 'flex';
      placeholderElement.textContent = (placeholderElement.id && placeholderElement.id.includes('sheet')) ? 'Sin Hoja' : 'Sin Avatar';
    }
  }

  openCharacterModal(charName = null) {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('character-modal');
    if (!modal) return;

    const titleElem = document.getElementById('character-modal-title');
    const origIdInput = document.getElementById('char-orig-id');
    const nameInput = document.getElementById('char-name-input');
    const tagInput = document.getElementById('char-tag-input');
    const roleInput = document.getElementById('char-role-input');
    const colorInput = document.getElementById('char-color-input');
    const sheetInput = document.getElementById('char-sheet-input');
    const avatarInput = document.getElementById('char-avatar-input');
    const descInput = document.getElementById('char-descriptor-input');
    const stemInput = document.getElementById('char-stem-input');

    const sheetImg = document.getElementById('char-sheet-preview-img');
    const sheetPh = document.getElementById('char-sheet-placeholder');
    const avatarImg = document.getElementById('char-avatar-preview-img');
    const avatarPh = document.getElementById('char-avatar-placeholder');

    const char = (charName && window.castManager) ? window.castManager.getCharacter(charName) : null;

    if (char) {
      if (titleElem) titleElem.textContent = `Editar Personaje: ${char.name}`;
      if (origIdInput) origIdInput.value = char.name;
      if (nameInput) nameInput.value = char.name || '';
      if (tagInput) tagInput.value = char.tag || '';
      if (roleInput) roleInput.value = char.role || '';
      if (colorInput) colorInput.value = char.color || '#00f0ff';
      if (sheetInput) sheetInput.value = char.character_sheet || '';
      if (avatarInput) avatarInput.value = char.avatar || char.native_sheet || '';
      if (descInput) descInput.value = char.wan_descriptor || '';
      if (stemInput) stemInput.value = char.voice_stem || '';
    } else {
      if (titleElem) titleElem.textContent = 'Añadir Nuevo Personaje';
      if (origIdInput) origIdInput.value = '';
      if (nameInput) nameInput.value = '';
      if (tagInput) tagInput.value = '';
      if (roleInput) roleInput.value = '';
      if (colorInput) colorInput.value = '#00f0ff';
      if (sheetInput) sheetInput.value = '';
      if (avatarInput) avatarInput.value = '';
      if (descInput) descInput.value = '';
      if (stemInput) stemInput.value = '';
    }

    this.updateModalAssetPreview(sheetInput ? sheetInput.value : '', sheetImg, sheetPh);
    this.updateModalAssetPreview(avatarInput ? avatarInput.value : '', avatarImg, avatarPh);

    modal.style.display = 'flex';
    if (nameInput) nameInput.focus();
  }

  closeCharacterModal() {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('character-modal');
    if (modal) modal.style.display = 'none';
  }

  saveCharacterFromModal() {
    if (typeof document === 'undefined' || !window.castManager) return;

    const origId = (document.getElementById('char-orig-id').value || '').trim();
    const name = (document.getElementById('char-name-input').value || '').trim();
    if (!name) {
      alert('Por favor, indica un nombre para el personaje.');
      return;
    }

    const tag = (document.getElementById('char-tag-input').value || '').trim();
    const role = (document.getElementById('char-role-input').value || '').trim();
    const color = document.getElementById('char-color-input').value;
    const character_sheet = (document.getElementById('char-sheet-input').value || '').trim();
    const avatar = (document.getElementById('char-avatar-input').value || '').trim();
    const wan_descriptor = (document.getElementById('char-descriptor-input').value || '').trim();
    const voice_stem = (document.getElementById('char-stem-input').value || '').trim();

    const charData = {
      name,
      tag: tag || (role ? role.split(/[\s·,]+/)[0].toUpperCase() : 'REPARTO'),
      role: role || 'Personaje',
      color,
      character_sheet,
      avatar,
      wan_descriptor,
      voice_stem
    };

    if (origId && window.castManager.hasCharacter(origId)) {
      window.castManager.updateCharacter(origId, charData);
    } else {
      window.castManager.addCharacter(name, charData);
    }

    this.closeCharacterModal();
    this.setDirty(true);
    this.renderCastInspector();
    if (this.currentShot) {
      this.renderReferenceImages(this.currentShot);
    }
    this.broadcastState();
  }

  renderCastInspector() {
    if (typeof document === 'undefined') return;
    const roster = document.getElementById('cast-roster');
    const badge = document.getElementById('cast-count-badge');
    if (!roster) return;

    if (!window.castManager && window.CastManager) {
      window.castManager = new window.CastManager();
    }
    if (!window.castManager) return;

    const castEntries = Object.entries(window.castManager.cast);
    if (badge) {
      badge.textContent = `${castEntries.length} Personaje${castEntries.length === 1 ? '' : 's'}`;
    }

    roster.innerHTML = '';

    for (const [key, rawChar] of castEntries) {
      const charName = rawChar.name || key;
      const charId = rawChar.id || key.toLowerCase();
      rawChar.name = charName;
      rawChar.id = charId;
      const char = rawChar;

      const card = document.createElement('div');
      card.className = 'cast-card';
      const color = char.color || '#00f0ff';
      card.style.borderLeft = `3px solid ${color}`;

      // 1. Header
      const header = document.createElement('div');
      header.className = 'cast-header';

      // Avatar thumb (circular)
      const avatarWrap = document.createElement('div');
      avatarWrap.className = 'cast-avatar-thumb';
      avatarWrap.style.borderColor = color;
      avatarWrap.title = (char.avatar || char.character_sheet) ? 'Clic para ampliar imagen en lightbox' : char.name;

      const avatarPath = char.avatar || char.character_sheet || '';
      if (avatarPath) {
        const img = document.createElement('img');
        img.className = 'cast-avatar-img';
        img.src = toMedia(avatarPath);
        img.alt = char.name;
        avatarWrap.appendChild(img);
        avatarWrap.addEventListener('click', () => {
          this.openImagePreviewModal(avatarPath, `Avatar: ${char.name}`);
        });
      } else {
        const fb = document.createElement('span');
        fb.className = 'cast-avatar-fallback';
        fb.textContent = (char.name || 'P')[0].toUpperCase();
        fb.style.color = color;
        avatarWrap.appendChild(fb);
      }

      // Name & Tag
      const info = document.createElement('div');
      info.className = 'cast-header-info';
      const nameRow = document.createElement('div');
      nameRow.className = 'cast-name-row';

      const nameElem = document.createElement('span');
      nameElem.className = 'cast-name';
      nameElem.textContent = char.name;
      nameRow.appendChild(nameElem);

      const tagElem = document.createElement('span');
      tagElem.className = 'cast-tag';
      tagElem.textContent = char.tag || 'REPARTO';
      tagElem.style.color = color;
      tagElem.style.background = `${color}22`; // semi-transparent
      nameRow.appendChild(tagElem);
      info.appendChild(nameRow);

      // Actions: Edit & Delete
      const actions = document.createElement('div');
      actions.className = 'cast-actions';

      const btnEdit = document.createElement('button');
      btnEdit.type = 'button';
      btnEdit.className = 'btn-cast-action';
      btnEdit.title = `Editar ${charName}`;
      btnEdit.innerHTML = '✏️ Editar';
      btnEdit.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openCharacterModal(charName);
      });

      const btnDel = document.createElement('button');
      btnDel.type = 'button';
      btnDel.className = 'btn-cast-action delete';
      btnDel.title = `Eliminar ${charName} del reparto`;
      btnDel.innerHTML = '🗑️';
      btnDel.addEventListener('click', (e) => {
        e.stopPropagation();
        if (confirm(`¿Eliminar a "${charName}" del reparto del proyecto?`)) {
          window.castManager.removeCharacter(charName, this.shots);
          this.setDirty(true);
          this.renderCastInspector();
          if (this.currentShot) {
            this.renderReferenceImages(this.currentShot);
          }
          this.broadcastState();
        }
      });

      actions.appendChild(btnEdit);
      actions.appendChild(btnDel);

      header.appendChild(avatarWrap);
      header.appendChild(info);
      header.appendChild(actions);
      card.appendChild(header);

      // 2. Role & Descriptor
      if (char.role) {
        const roleElem = document.createElement('div');
        roleElem.className = 'cast-role';
        roleElem.textContent = char.role;
        card.appendChild(roleElem);
      }

      if (char.wan_descriptor) {
        const descElem = document.createElement('div');
        descElem.className = 'cast-descriptor';
        descElem.textContent = char.wan_descriptor;
        card.appendChild(descElem);
      }

      // 3. Character Sheet Bar
      const sheetBar = document.createElement('div');
      sheetBar.className = 'cast-sheet-bar';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'cast-sheet-thumb-wrap';
      thumbWrap.title = char.character_sheet ? 'Clic para ampliar hoja en lightbox' : 'Sin hoja asignada';

      if (char.character_sheet) {
        const sheetImg = document.createElement('img');
        sheetImg.className = 'cast-sheet-thumb-img';
        sheetImg.src = toMedia(char.character_sheet);
        sheetImg.alt = `Sheet ${char.name}`;
        thumbWrap.appendChild(sheetImg);

        const zoomIcon = document.createElement('span');
        zoomIcon.className = 'ref-zoom-icon';
        zoomIcon.textContent = '🔍';
        thumbWrap.appendChild(zoomIcon);

        thumbWrap.addEventListener('click', () => {
          this.openImagePreviewModal(char.character_sheet, `Hoja de Personaje: ${char.name}`);
        });
      } else {
        const emptyText = document.createElement('div');
        emptyText.className = 'cast-sheet-thumb-empty';
        emptyText.textContent = 'Sin Hoja';
        thumbWrap.appendChild(emptyText);
      }

      const meta = document.createElement('div');
      meta.className = 'cast-sheet-meta';
      const label = document.createElement('span');
      label.className = 'cast-sheet-label';
      label.textContent = 'Hoja de Personaje:';
      meta.appendChild(label);

      const filename = document.createElement('span');
      filename.className = 'cast-sheet-filename';
      if (char.character_sheet) {
        const baseName = char.character_sheet.split(/[\\/]/).pop();
        filename.textContent = baseName;
        filename.title = char.character_sheet;
      } else {
        filename.textContent = '(Ninguna asignada)';
        filename.style.color = 'var(--text-muted)';
      }
      meta.appendChild(filename);

      // Direct file pick button on card
      const btnPick = document.createElement('button');
      btnPick.type = 'button';
      btnPick.className = 'btn-cast-sheet-pick';
      btnPick.textContent = char.character_sheet ? '📂 Cambiar Hoja' : '+ Asignar Hoja';
      btnPick.title = `Seleccionar archivo de hoja de personaje para ${char.name}`;
      btnPick.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog({
            title: `Seleccionar Hoja de Personaje para ${char.name}`
          });
          if (!res.canceled && res.filePath) {
            char.character_sheet = res.filePath;
            window.castManager.updateCharacter(char.name, { character_sheet: res.filePath });
            this.setDirty(true);
            this.renderCastInspector();
            if (this.currentShot) {
              this.renderReferenceImages(this.currentShot);
            }
            this.broadcastState();
          }
        }
      });

      sheetBar.appendChild(thumbWrap);
      sheetBar.appendChild(meta);
      sheetBar.appendChild(btnPick);
      card.appendChild(sheetBar);

      roster.appendChild(card);
    }
  }

  // ==========================================================================
  // MCP WebSocket Bridge & State Broadcast
  // ==========================================================================

  setupMCPBridge() {
    if (!window.electronAPI) return;

    // Listen for WebSocket Server Status
    if (typeof window.electronAPI.onWSStatus === 'function') {
      window.electronAPI.onWSStatus((status) => {
        if (status.status === 'listening') {
          this.wsStatusBadge.classList.remove('error');
          this.wsStatusBadge.title = `WebSocket Bridge MCP activo en ws://${status.host}:${status.port}`;
        } else if (status.status === 'error') {
          this.wsStatusBadge.classList.add('error');
          this.wsStatusBadge.title = `Error WebSocket MCP: ${status.message || status.code}`;
        }
      });
    }

    // Listen for Incoming MCP Commands
    if (typeof window.electronAPI.onMCPCommand === 'function') {
      window.electronAPI.onMCPCommand((msg) => {
        this.handleMCPCommand(msg);
      });
    }
  }

  handleMCPCommand(msg) {
    if (!msg || typeof msg !== 'object') return;
    const { action, params, requestId } = msg;

    let result = { status: 'ok', requestId };

    switch (action) {
      case 'director_get_state':
        result.data = this.getFullState();
        break;

      case 'director_seek':
        let targetSec = 0.0;
        if (params && typeof params.time === 'number') {
          targetSec = Number(params.time) || 0.0;
        } else if (params && typeof params.timestamp === 'number') {
          targetSec = Number(params.timestamp) || 0.0;
        } else if (params && typeof params.smpte === 'string') {
          targetSec = smpteToSeconds(params.smpte, this.fps);
        } else if (params && typeof params.shot_id === 'number') {
          const s = this.shots.find(sh => sh.id === params.shot_id);
          if (s) {
            targetSec = s.start_time;
          } else {
            result = { status: 'error', error: `Shot ID ${params.shot_id} not found`, requestId };
            break;
          }
        } else if (params && (params.time !== undefined || params.timestamp !== undefined)) {
          const parsed = parseFloat(params.time !== undefined ? params.time : params.timestamp);
          targetSec = isNaN(parsed) ? 0.0 : parsed;
        }
        this.seek(targetSec);
        result.data = { currentTime: this.currentTime, smpte: secondsToSMPTE(this.currentTime) };
        break;

      case 'director_set_mode':
        if (params && (params.mode === 'MODE_A' || params.mode === 'MODE_B')) {
          this.setMode(params.mode);
          result.data = { mode: this.mode };
        }
        break;

      case 'director_play':
        this.playForward(params && params.speed ? params.speed : 1.0);
        result.data = { state: this.state, speed: this.shuttleSpeed };
        break;

      case 'director_pause':
        this.pause();
        result.data = { state: this.state };
        break;

      case 'director_step_frame':
        this.stepFrame(params && params.delta ? params.delta : 1);
        result.data = { currentTime: this.currentTime, smpte: secondsToSMPTE(this.currentTime) };
        break;

      case 'director_propose_keyframe_candidate':
        if (params && (params.shot_id !== undefined) && (params.candidate_image_path || params.image_path)) {
          try {
            this.showKeyframeReviewModal({
              shot_id: Number(params.shot_id),
              target: params.target || (params.is_end_image ? 'end' : 'start'),
              candidate_image_path: params.candidate_image_path || params.image_path,
              original_image_path: params.original_image_path,
              prompt: params.prompt || params.correction_prompt || '',
              notes: params.notes || ''
            });
            result.data = { status: 'ok', modal: 'opened', shot_id: Number(params.shot_id) };
          } catch (err) {
            result = { status: 'error', error: err.message, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing shot_id or candidate_image_path', requestId };
        }
        break;

      case 'director_set_shot_image':
        if (params && (typeof params.shot_id === 'number' || typeof params.shot_id === 'string') && (params.image_path !== undefined || params.end_image_path !== undefined)) {
          if (params.review === true) {
            try {
              this.showKeyframeReviewModal({
                shot_id: Number(params.shot_id),
                target: (params.is_end_image || params.end_image_path !== undefined) ? 'end' : 'start',
                candidate_image_path: params.end_image_path !== undefined ? params.end_image_path : params.image_path,
                original_image_path: params.original_image_path,
                prompt: params.prompt || ''
              });
              result.data = { status: 'ok', modal: 'opened', shot_id: Number(params.shot_id) };
            } catch (err) {
              result = { status: 'error', error: err.message, requestId };
            }
            break;
          }
          try {
            let s;
            if (params.is_end_image || params.end_image_path !== undefined) {
              s = this.setShotEndImage(Number(params.shot_id), params.end_image_path !== undefined ? params.end_image_path : params.image_path);
              result.data = { shot_id: s.id, end_image_path: s.end_image_path };
            } else {
              s = this.setShotImage(Number(params.shot_id), params.image_path);
              result.data = { shot_id: s.id, image_path: s.image_path };
            }
          } catch (err) {
            result = { status: 'error', error: err.message, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing shot_id or image_path', requestId };
        }
        break;

      case 'director_add_shot':
        if (params && typeof params.start_time === 'number' && typeof params.end_time === 'number') {
          if (params.start_time >= params.end_time) {
            result = { status: 'error', error: 'start_time must be strictly less than end_time', requestId };
            break;
          }
          try {
            const newShot = this.addBlankShot({
              startTime: params.start_time,
              duration: params.end_time - params.start_time,
              title: params.title,
              prompt: params.prompt,
              section: params.section,
              singer: params.singer,
              has_singing: params.has_singing,
              image_path: params.image_path,
              spatial_anchor: params.spatial_anchor,
              environment: params.environment
            });
            result.data = { newShot };
          } catch (err) {
            result = { status: 'error', error: err.message, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing start_time or end_time', requestId };
        }
        break;

      case 'director_update_shot':
        if (params && params.shot_id !== undefined) {
          const rawId = String(params.shot_id);
          if (rawId.startsWith('atm_') && typeof window !== 'undefined' && window.timelineEngine) {
            const patch = params.patch || params.updates || {};
            const atm = window.timelineEngine.updateAtmosphere(rawId, patch);
            if (atm) {
              this.updateAtmosphereInspector(atm);
              result.data = { status: 'ok', atmosphere: atm };
            } else {
              result = { status: 'error', error: `Atmosphere ID ${params.shot_id} not found`, requestId };
            }
            break;
          }
          const sid = Number(params.shot_id);
          const s = this.shots.find(sh => sh.id === sid);
          if (s) {
            const patch = params.patch || params.updates || {};
            Object.assign(s, patch);
            if (patch.image_path !== undefined) {
              try { this.setShotImage(sid, patch.image_path); } catch (_) {}
            }
            if (patch.end_image_path !== undefined) {
              try { this.setShotEndImage(sid, patch.end_image_path); } catch (_) {}
            }
            if (typeof this.buildTimelineTrackShots === 'function') {
              this.buildTimelineTrackShots();
            }
            if (this.shots[this.activeShotIndex] && this.shots[this.activeShotIndex].id === sid) {
              if (typeof this.renderReferenceImages === 'function') {
                this.renderReferenceImages(s);
              }
              if (typeof this.updateShotInspector === 'function') {
                this.updateShotInspector(s);
              }
            }
            this.setDirty(true);
            if (typeof this.broadcastState === 'function') {
              this.broadcastState();
            }
            result.data = { shot: s };
          } else {
            result = { status: 'error', error: `Shot ID ${params.shot_id} not found`, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing shot_id', requestId };
        }
        break;

      case 'director_generate_keyframe':
        if (params && params.shot_id !== undefined) {
          const s = this.shots.find(sh => sh.id === Number(params.shot_id));
          if (s) {
            result.data = {
              status: 'ok',
              shot_id: s.id,
              prompt: params.prompt_override || s.prompt,
              reference_images: s.reference_images || []
            };
          } else {
            result = { status: 'error', error: `Shot ID ${params.shot_id} not found`, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing shot_id', requestId };
        }
        break;

      case 'director_load_score':
        if (params && params.score_path) {
          result.data = { status: 'ok', score_path: params.score_path };
        } else {
          result = { status: 'error', error: 'Missing score_path', requestId };
        }
        break;

      case 'director_set_note':
        if (params && params.shot_id !== undefined && params.note !== undefined) {
          const s = this.shots.find(sh => sh.id === Number(params.shot_id));
          if (s) {
            s.runpod_notes = s.runpod_notes || {};
            s.runpod_notes.director_note = params.note;
            result.data = { status: 'ok', shot_id: s.id, note: params.note };
          } else {
            result = { status: 'error', error: `Shot ID ${params.shot_id} not found`, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing shot_id or note', requestId };
        }
        break;

      case 'director_update_subtitle':
        if (params && params.subtitle_index !== undefined) {
          if (typeof window !== 'undefined' && window.subtitleEditor && typeof window.subtitleEditor.setSinger === 'function' && params.singer) {
            window.subtitleEditor.setSinger(params.subtitle_index, params.singer);
          }
          result.data = { status: 'ok', subtitle_index: params.subtitle_index, singer: params.singer, text: params.text };
        } else {
          result = { status: 'error', error: 'Missing subtitle_index', requestId };
        }
        break;

      case 'director_export_manifest':
        result.data = {
          status: 'ok',
          output_path: (params && params.output_path) || 'runpod_manifest.json',
          total_shots: this.shots.length
        };
        break;

      case 'director_get_atmosphere':
        if (typeof window !== 'undefined' && window.timelineEngine) {
          const t = (params && typeof params.time === 'number') ? params.time : this.currentTime;
          const active = window.timelineEngine.getAtmosphereAtTime(t);
          result.data = {
            currentTime: this.currentTime,
            queryTime: t,
            activeAtmosphere: active,
            atmosphere: window.timelineEngine.atmosphere || []
          };
        } else {
          result.data = { atmosphere: [], activeAtmosphere: null };
        }
        break;

      case 'director_update_atmosphere':
        if (params && params.atmosphere_id) {
          if (typeof window !== 'undefined' && window.timelineEngine) {
            const patch = params.patch || params.updates || params;
            if (patch.new_boundary !== undefined) {
              window.timelineEngine.trimAtmosphereRolling(params.atmosphere_id, patch.new_boundary);
            }
            const atm = window.timelineEngine.updateAtmosphere(params.atmosphere_id, patch);
            if (atm) {
              this.updateAtmosphereInspector(atm);
              result.data = { status: 'ok', atmosphere: atm, all_atmosphere: window.timelineEngine.atmosphere };
            } else {
              result = { status: 'error', error: `Atmosphere ID ${params.atmosphere_id} not found`, requestId };
            }
          }
        } else {
          result = { status: 'error', error: 'Missing atmosphere_id', requestId };
        }
        break;

      case 'director_split_atmosphere':
        if (typeof window !== 'undefined' && window.timelineEngine) {
          const splitTime = params && typeof params.time === 'number' ? params.time : this.currentTime;
          const splitRes = window.timelineEngine.splitAtmosphereAtTime(splitTime, params || {});
          if (splitRes && splitRes.success) {
            this.updateAtmosphereInspector(splitRes.newAtmosphere);
            result.data = { status: 'ok', newAtmosphere: splitRes.newAtmosphere, atmosphere: splitRes.atmosphere };
          } else {
            result = { status: 'error', error: (splitRes && splitRes.error) || 'Failed to split atmosphere', requestId };
          }
        }
        break;

      case 'director_delete_atmosphere':
        if (params && params.atmosphere_id) {
          if (typeof window !== 'undefined' && window.timelineEngine) {
            const delRes = window.timelineEngine.deleteAtmosphere(params.atmosphere_id);
            if (delRes && delRes.success) {
              const active = window.timelineEngine.getActiveAtmosphere();
              if (active) this.updateAtmosphereInspector(active);
              this.setDirty(true);
              result.data = { status: 'ok', atmosphere: delRes.atmosphere };
            } else {
              result = { status: 'error', error: (delRes && delRes.error) || 'Failed to delete atmosphere segment', requestId };
            }
          }
        } else {
          result = { status: 'error', error: 'Missing atmosphere_id', requestId };
        }
        break;

      case 'director_open_project':
        const openPath = params ? (params.path || params.project_path) : null;
        if (openPath) {
          this.openProject(openPath).then((res) => {
            if (res && res.error) {
              result = { status: 'error', error: res.error, requestId };
            } else {
              result.data = this.getFullState();
            }
            if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
              window.electronAPI.sendMCPResponse(result);
            }
          });
          return;
        } else {
          result = { status: 'error', error: 'Missing project path', requestId };
        }
        break;

      case 'director_save_project':
        if (params && params.path) {
          this.projectPath = params.path;
        }
        this.saveProject().then((res) => {
          if (res && res.error) {
            result = { status: 'error', error: res.error, requestId };
          } else {
            result.data = { status: 'ok', path: this.projectPath, state: this.getFullState() };
          }
          if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
            window.electronAPI.sendMCPResponse(result);
          }
        });
        return;

      case 'director_new_project':
        this.newProject().then((res) => {
          if (params && params.project_name) {
            this.projectName = params.project_name;
            this.updateProjectHeaderUI();
          }
          result.data = this.getFullState();
          if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
            window.electronAPI.sendMCPResponse(result);
          }
        });
        return;

      case 'director_get_cast':
        if (window.castManager && typeof window.castManager.getCast === 'function') {
          result.data = { cast: window.castManager.cast, list: window.castManager.getCast() };
        } else {
          result.data = { cast: {}, list: [] };
        }
        break;

      case 'director_add_character':
        if (window.castManager && params && params.name) {
          const added = window.castManager.addCharacter(params.name, params);
          this.setDirty(true);
          this.renderCastInspector();
          if (this.currentShot) this.renderReferenceImages(this.currentShot);
          this.broadcastState();
          result.data = { status: 'ok', character: added, cast: window.castManager.cast };
        } else {
          result = { status: 'error', error: 'Missing character name or castManager unavailable', requestId };
        }
        break;

      case 'director_update_character':
        if (window.castManager && params && params.name) {
          const updated = window.castManager.updateCharacter(params.name, params);
          if (updated) {
            this.setDirty(true);
            this.renderCastInspector();
            if (this.currentShot) this.renderReferenceImages(this.currentShot);
            this.broadcastState();
            result.data = { status: 'ok', character: updated, cast: window.castManager.cast };
          } else {
            result = { status: 'error', error: `Character "${params.name}" not found in cast`, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing character name', requestId };
        }
        break;

      case 'director_delete_character':
        if (window.castManager && params && params.name) {
          window.castManager.removeCharacter(params.name, this.shots);
          this.setDirty(true);
          this.renderCastInspector();
          if (this.currentShot) this.renderReferenceImages(this.currentShot);
          this.broadcastState();
          result.data = { status: 'ok', deleted: params.name, cast: window.castManager.cast };
        } else {
          result = { status: 'error', error: 'Missing character name', requestId };
        }
        break;

      case 'director_get_keyframe_queue':
        if (window.electronAPI && typeof window.electronAPI.getKeyframeQueue === 'function') {
          window.electronAPI.getKeyframeQueue().then((items) => {
            const filterStatus = (params && params.status) || 'pending';
            const filterShotId = params && params.shot_id !== undefined ? Number(params.shot_id) : null;
            let filtered = Array.isArray(items) ? items : [];
            if (filterStatus !== 'all') {
              filtered = filtered.filter(it => it.status === filterStatus);
            }
            if (filterShotId !== null) {
              filtered = filtered.filter(it => Number(it.shot_id) === filterShotId);
            }
            result.data = { status: 'ok', count: filtered.length, queue: filtered };
            if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
              window.electronAPI.sendMCPResponse(result);
            }
          }).catch(err => {
            result = { status: 'error', error: err.message, requestId };
            if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
              window.electronAPI.sendMCPResponse(result);
            }
          });
          return;
        } else {
          result.data = { status: 'ok', count: 0, queue: [] };
        }
        break;

      default:
        result = { status: 'error', error: `Unknown action: ${action}`, requestId };
        break;
    }

    if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
      window.electronAPI.sendMCPResponse(result);
    }
  }

  getFullState() {
    const activeShot = this.getShotAtTime(this.currentTime);
    const barDuration = (60.0 / this.bpm) * 4.0;
    const currentBar = Math.min(105, Math.floor(this.currentTime / barDuration) + 1);

    const activeAtmosphere = (typeof window !== 'undefined' && window.timelineEngine && typeof window.timelineEngine.getAtmosphereAtTime === 'function')
      ? window.timelineEngine.getAtmosphereAtTime(this.currentTime)
      : null;
    const atmosphere = (typeof window !== 'undefined' && window.timelineEngine && Array.isArray(window.timelineEngine.atmosphere))
      ? window.timelineEngine.atmosphere
      : [];

    return {
      project_name: this.projectName || "Sin Título",
      projectName: this.projectName || "Sin Título",
      project_path: this.projectPath || null,
      projectPath: this.projectPath || null,
      is_dirty: Boolean(this.isDirty),
      isDirty: Boolean(this.isDirty),
      version: "1.0.0",
      currentTime: this.currentTime,
      smpte: secondsToSMPTE(this.currentTime, this.fps),
      frame: Math.floor(this.currentTime * this.fps + 0.0001),
      duration: this.totalDuration,
      fps: this.fps,
      bpm: this.bpm,
      mode: this.mode,
      playbackState: this.state,
      shuttleSpeed: this.shuttleSpeed,
      currentBar,
      activeShotId: activeShot ? activeShot.id : null,
      activeShot: activeShot || null,
      activeAtmosphere: activeAtmosphere || null,
      atmosphere,
      shots: this.shots,
      cast: (typeof window !== 'undefined' && window.castManager && window.castManager.cast) ? window.castManager.cast : {},
      media: {
        audio_master: (this.media && (this.media.audio_master || this.media.audioMaster)) || '',
        video_preview: (this.media && (this.media.video_preview || this.media.videoPreview)) || '',
        score_abc: (this.media && (this.media.score_abc || this.media.scoreAbc)) || '',
        subtitles_ass: (this.media && (this.media.subtitles_ass || this.media.subtitlesAss)) || '',
        duration_seconds: this.totalDuration,
        fps: this.fps,
        bpm: this.bpm
      }
    };
  }

  broadcastState() {
    // Notify registered onStateChange listeners
    for (const fn of this.stateChangeListeners) {
      try {
        fn(this.state, this.mode, this.shuttleSpeed);
      } catch (err) {
        console.error('Error in onStateChange listener:', err);
      }
    }

    const now = Date.now();
    if (now - this.lastBroadcastTime < 100) return; // throttle 10Hz
    this.lastBroadcastTime = now;

    if (window.electronAPI && typeof window.electronAPI.sendMCPState === 'function') {
      window.electronAPI.sendMCPState(this.getFullState());
    }
  }

  /**
   * Sets shot image and immediately updates timeline block and canvas projector.
   * @param {number} shotId
   * @param {string|null} imagePath
   * @returns {object} Updated shot.
   */
  setShotImage(shotId, imagePath) {
    if (imagePath !== null && imagePath !== undefined && imagePath !== '') {
      const ext = String(imagePath).split('.').pop().toLowerCase();
      const allowed = ['png', 'jpg', 'jpeg', 'webp'];
      if (!allowed.includes(ext)) {
        throw new Error('Unsupported image format. Allowed: PNG, JPG, WEBP');
      }
    } else {
      imagePath = null;
    }

    const s = this.shots.find(sh => sh.id === Number(shotId));
    if (!s) throw new Error(`Shot ID ${shotId} not found`);

    s.image_path = imagePath;
    this.setDirty(true);

    if (imagePath && typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = toMedia(imagePath);
      this.imagesCache.set(imagePath, img);
    }

    // 1. Update timeline block thumbnail
    if (typeof window !== 'undefined' && window.timelineEngine && typeof window.timelineEngine.setShotImage === 'function') {
      window.timelineEngine.setShotImage(Number(shotId), imagePath);
    } else if (typeof this.buildTimelineTrackShots === 'function') {
      this.buildTimelineTrackShots();
    }

    // 2. Real-time 1080p canvas projection update if playhead is currently within this shot
    if (this.currentTime >= s.start_time && this.currentTime < s.end_time) {
      this.renderCanvasFrame(this.currentTime);
    }

    // 3. Update inspector if currently active
    const activeShot = this.getShotAtTime(this.currentTime);
    if (activeShot && activeShot.id === s.id) {
      this.updateActiveShot(s);
    }

    this.broadcastState();
    return s;
  }

  /**
   * Sets shot end image (FLF2V) and immediately updates inspector and project state.
   * @param {number} shotId
   * @param {string|null} endImagePath
   * @returns {object} Updated shot.
   */
  setShotEndImage(shotId, endImagePath) {
    if (endImagePath !== null && endImagePath !== undefined && endImagePath !== '') {
      const ext = String(endImagePath).split('.').pop().toLowerCase();
      const allowed = ['png', 'jpg', 'jpeg', 'webp'];
      if (!allowed.includes(ext)) {
        throw new Error('Unsupported image format. Allowed: PNG, JPG, WEBP');
      }
    } else {
      endImagePath = null;
    }

    const s = this.shots.find(sh => sh.id === Number(shotId));
    if (!s) throw new Error(`Shot ID ${shotId} not found`);

    s.end_image_path = endImagePath;
    this.setDirty(true);

    if (endImagePath && typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = toMedia(endImagePath);
      this.imagesCache.set(endImagePath, img);
    }

    // Update inspector if currently active
    const activeShot = this.getShotAtTime(this.currentTime);
    if (activeShot && activeShot.id === s.id) {
      this.updateActiveShot(s);
    }

    this.broadcastState();
    return s;
  }

  /**
   * Returns active keyframe path at current playhead time.
   * @returns {string|null}
   */
  getActiveKeyframe() {
    const shot = this.getShotAtTime(this.currentTime);
    return (shot && shot.image_path) ? shot.image_path : null;
  }

  /**
   * Creates interactive blank shot.
   * @param {object} [params={}]
   * @returns {object}
   */
  addBlankShot(params = {}) {
    let newShot = null;
    if (typeof window !== 'undefined' && window.timelineEngine && typeof window.timelineEngine.createBlankShot === 'function') {
      newShot = window.timelineEngine.createBlankShot(params);
      this.shots = JSON.parse(JSON.stringify(window.timelineEngine.shots));
    } else {
      const startTime = params.startTime !== undefined ? Number(params.startTime) : (params.start_time !== undefined ? Number(params.start_time) : this.currentTime);
      if (startTime >= this.totalDuration) {
        throw new Error('Cannot create shot outside project duration');
      }
      const requestedDur = params.duration !== undefined ? Number(params.duration) : (params.end_time !== undefined ? Number(params.end_time) - startTime : 5.0);
      const endTime = Math.min(this.totalDuration, startTime + requestedDur);
      const newId = this.shots.length ? Math.max(...this.shots.map(s => s.id)) + 1 : 1;
      newShot = {
        id: newId,
        name: params.title || `Plano ${newId}`,
        title: params.title || `Plano ${newId}`,
        start_time: Number(startTime.toFixed(6)),
        end_time: Number(endTime.toFixed(6)),
        duration: Number((endTime - startTime).toFixed(6)),
        section: params.section || 'SECTION',
        singer: params.singer || 'instrumental',
        has_singing: Boolean(params.has_singing),
        image_path: params.image_path || null,
        prompt: params.prompt || '',
        reference_images: Array.isArray(params.reference_images) ? [...params.reference_images] : [],
        cast: Array.isArray(params.cast) ? [...params.cast] : [],
        spatial_anchor: params.spatial_anchor || '',
        environment: params.environment || 'ESTADO_01_NOCHE_PENUMBRA'
      };
      this.shots.push(newShot);
      this.shots.sort((a, b) => a.start_time - b.start_time);
      this.buildTimelineTrackShots();
    }
    this.broadcastState();
    return newShot;
  }

  startTickLoop() {
    if (typeof requestAnimationFrame !== 'function') return;
    const loop = () => {
      // In Mode B forward play, ensure canvas updates
      if (this.mode === 'MODE_B' && this.state === 'FORWARD') {
        this.renderCanvasFrame(this.audio ? this.audio.currentTime : this.currentTime);
      }
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(loop);
      }
    };
    requestAnimationFrame(loop);
  }
}

// ============================================================================
// 4. Initialize on DOM Load
// ============================================================================

if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    window.timelinePlayer = new DualPlayerEngine();
  });
}

// Export functions for unit testing in Node environment if required
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    secondsToSMPTE,
    smpteToSeconds,
    calculateLatentSyncMargins,
    CANONICAL_SHOTS,
    DualPlayerEngine,
    DualPlaybackEngine: DualPlayerEngine
  };
}
