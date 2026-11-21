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
 * Escape HTML to prevent XSS in dynamic DOM string templates.
 */
function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Convert SMPTE Timecode HH:MM:SS:FF or flexible time string to seconds.
 * Supports:
 * - "HH:MM:SS:FF" (4 parts)
 * - "MM:SS:FF" or "HH:MM:SS" (3 parts)
 * - "MM:SS" (2 parts)
 * - Plain seconds string or number (e.g. "65.5", "65s", 65)
 * @param {string|number} timeInput
 * @param {number} [fps=30.0]
 * @returns {number} Time in seconds
 */
function parseTimeToSeconds(timeInput, fps = 30.0) {
  if (typeof timeInput === 'number') {
    return isNaN(timeInput) ? 0 : Math.max(0, timeInput);
  }
  if (typeof timeInput !== 'string') return 0;
  const clean = timeInput.trim();
  if (!clean) return 0;

  if (clean.includes(':')) {
    const parts = clean.split(':').map(p => parseFloat(p) || 0);
    if (parts.length === 4) {
      const [hh, mm, ss, ff] = parts;
      return (((hh * 3600) + (mm * 60) + ss) * fps + ff) / fps;
    }
    if (parts.length === 3) {
      const [p1, p2, p3] = parts;
      if (p1 >= 1 && p1 <= 60 && p2 < 60 && p3 < fps) {
        return (((p1 * 60) + p2) * fps + p3) / fps;
      }
      return (p1 * 3600) + (p2 * 60) + p3;
    }
    if (parts.length === 2) {
      const [mm, ss] = parts;
      return (mm * 60) + ss;
    }
  }

  const num = parseFloat(clean.replace(/[^\d.-]/g, ''));
  return isNaN(num) ? 0 : Math.max(0, num);
}

/**
 * Convert SMPTE Timecode HH:MM:SS:FF string to seconds.
 * @param {string} smpte
 * @param {number} [fps=30.0]
 * @returns {number} Time in seconds
 */
function smpteToSeconds(smpte, fps = 30.0) {
  return parseTimeToSeconds(smpte, fps);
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

// Helper to convert paths to media-file:// URLs
function toMedia(filePath) {
  if (!filePath) return '';
  const resolved = String(filePath).trim();
  if (window.electronAPI && typeof window.electronAPI.toMediaUrl === 'function') {
    return window.electronAPI.toMediaUrl(resolved);
  }
  return resolved;
}
if (typeof window !== 'undefined') {
  window.toMedia = toMedia;
}

function extractCleanShotTitle(raw, shotId) {
  if (raw === null || raw === undefined) return '';
  let str = String(raw).trim();
  str = str.replace(/^Plano\s+\d+\s*[-—:]\s*/i, '');
  str = str.replace(/^Shot\s+\d+\s*[-—:]\s*/i, '');
  str = str.replace(/^#\d+\s*[-—:]?\s*/, '');
  return str.trim();
}
if (typeof window !== 'undefined') {
  window.extractCleanShotTitle = extractCleanShotTitle;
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
    this.btnProjectRevert = document.getElementById('btn-project-revert');
    this.btnProjectMediaSettings = document.getElementById('btn-project-media-settings');
    this.btnProjectPreviewVersions = document.getElementById('btn-project-preview-versions');
    this.btnProjectGeneratePreview = document.getElementById('btn-project-generate-preview');

    // Video Preview Version Manager & Quick Switcher
    this.previewVersionControl = document.getElementById('preview-version-control');
    this.selectPreviewVersion = document.getElementById('select-preview-version');
    this.btnOpenPreviewManager = document.getElementById('btn-open-preview-manager');

    // Unified Monitor Dropdown Elements
    this.btnMonitorMenu = document.getElementById('btn-monitor-menu');
    this.monitorDropdownMenu = document.getElementById('monitor-dropdown-menu');
    this.monitorIcon = document.getElementById('monitor-icon');
    this.monitorCurrentDisplay = document.getElementById('monitor-current-display');
    this.monitorPreviewVersionsList = document.getElementById('monitor-preview-versions-list');
    this.btnMonitorSelectModeB = document.getElementById('btn-monitor-select-mode-b');
    this.monitorModeBRadio = document.getElementById('monitor-mode-b-radio');
    this.btnMonitorOpenPreviewMgr = document.getElementById('btn-monitor-open-preview-mgr');
    this.btnMonitorGeneratePreview = document.getElementById('btn-monitor-generate-preview');

    this.modalPreviewVersions = document.getElementById('modal-preview-versions');
    this.btnClosePreviewModal = document.getElementById('btn-close-preview-modal');
    this.btnCancelPreviewModal = document.getElementById('btn-cancel-preview-modal');
    this.previewActiveName = document.getElementById('preview-active-name');
    this.previewActiveDetails = document.getElementById('preview-active-details');
    this.previewVersionsCount = document.getElementById('preview-versions-count');
    this.btnRefreshPreviewList = document.getElementById('btn-refresh-preview-list');
    this.previewVersionsList = document.getElementById('preview-versions-list');

    this.previewGenLabel = document.getElementById('preview-gen-label');
    this.previewGenRes = document.getElementById('preview-gen-res');
    this.previewGenFps = document.getElementById('preview-gen-fps');
    this.previewGenBurnSubs = document.getElementById('preview-gen-burn-subs');
    this.previewGenProgressBox = document.getElementById('preview-gen-progress-box');
    this.previewProgressStatus = document.getElementById('preview-progress-status');
    this.previewProgressPercent = document.getElementById('preview-progress-percent');
    this.previewProgressBar = document.getElementById('preview-progress-bar');
    this.previewProgressInfo = document.getElementById('preview-progress-info');
    this.btnStartGeneratePreview = document.getElementById('btn-start-generate-preview');

    this._previewVersionsData = [];
    this._isGeneratingPreview = false;

    // History & Undo / Redo Elements
    this.btnUndo = document.getElementById('btn-undo');
    this.btnRedo = document.getElementById('btn-redo');
    this.btnDiscardChanges = document.getElementById('btn-discard-changes');
    this.undoStack = [];
    this.redoStack = [];
    this.maxHistory = 50;
    this._isHistoryRestoring = false;
    this.lastSavedProjectSnapshot = null;
    this._historyToastTimer = null;

    // Stage HUD Overlay
    this.shotOverlayId = document.getElementById('overlay-shot-id');
    this.shotOverlayTitle = document.getElementById('overlay-shot-title');
    this.shotOverlaySection = document.getElementById('overlay-section');
    this.shotOverlaySinger = document.getElementById('overlay-singer');
    if (this.shotOverlaySinger && typeof this.shotOverlaySinger.remove === 'function') {
      this.shotOverlaySinger.remove();
    }

    // Inspector Elements
    this.shotIdBadge = document.getElementById('shot-id-badge');
    this.shotTitleInput = document.getElementById('shot-title-input');
    this.actionShotIdBadge = document.getElementById('action-shot-id-badge');
    this.actionShotTitle = document.getElementById('action-shot-title');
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
    this.shotDirectorNotesInput = document.getElementById('shot-director-notes-input');
    this.shotNotesSavedBadge = document.getElementById('shot-notes-saved-badge');

    // Workspace Mode Elements (Modo Plan vs Modo Composición Side-by-Side)
    this.workspaceMode = 'plan'; // 'plan' | 'composition'
    this.btnModePlan = document.getElementById('btn-switch-mode-plan') || document.getElementById('btn-mode-plan');
    this.btnModeComp = document.getElementById('btn-switch-mode-comp') || document.getElementById('btn-mode-composition');
    this.mainWorkspace = document.getElementById('main-workspace');
    this.sideInspector = document.getElementById('side-inspector');

    // Composition Viewer Stage Elements (Right 16:9 Monitor)
    this.compViewerStage = document.getElementById('comp-viewer-stage');
    this.compVideoPlayer = document.getElementById('comp-video-player');
    if (this.compVideoPlayer) {
      this.compVideoPlayer.muted = true;
    }
    this.compNoRenderBox = document.getElementById('comp-no-render-box');
    this.compStageShotId = document.getElementById('comp-stage-shot-id');
    this.compStageShotTitle = document.getElementById('comp-stage-shot-title');
    this.selectCompShotTake = document.getElementById('select-comp-shot-take');
    this.compTakeSelectorGroup = document.getElementById('comp-take-selector-group');
    this.btnCompAddTake = document.getElementById('btn-comp-add-take');
    this.lastTakeShotId = null;
    this.btnCompValidateShot = document.getElementById('btn-comp-validate-shot');
    this.compValidateLabel = document.getElementById('comp-validate-label');
    this.btnCompPromptPopover = document.getElementById('btn-comp-prompt-popover') || document.getElementById('btn-comp-note-popover');
    this.btnCompNotePopover = this.btnCompPromptPopover;
    this.compPromptIndicatorDot = document.getElementById('comp-prompt-indicator-dot') || document.getElementById('comp-note-indicator-dot');
    this.compNoteIndicatorDot = this.compPromptIndicatorDot;
    this.compPromptPopover = document.getElementById('comp-take-prompt-popover') || document.getElementById('comp-director-note-popover');
    this.compNotePopover = this.compPromptPopover;
    this.popoverPromptBadge = document.getElementById('popover-prompt-badge') || document.getElementById('popover-shot-badge');
    this.popoverShotBadge = this.popoverPromptBadge;
    this.btnClosePromptPopover = document.getElementById('btn-close-prompt-popover') || document.getElementById('btn-close-comp-popover');
    this.btnCloseCompPopover = this.btnClosePromptPopover;
    this.popoverPromptClipName = document.getElementById('popover-prompt-clip-name');
    this.popoverPromptTextarea = document.getElementById('popover-prompt-textarea') || document.getElementById('popover-notes-textarea');
    this.popoverNotesTextarea = this.popoverPromptTextarea;
    this.btnCopyPopoverPrompt = document.getElementById('btn-copy-popover-prompt');
    this.btnSavePopoverPrompt = document.getElementById('btn-save-popover-prompt') || document.getElementById('btn-save-popover-note');
    this.btnSavePopoverNote = this.btnSavePopoverPrompt;
    this.popoverPromptSavedStatus = document.getElementById('popover-prompt-saved-status') || document.getElementById('popover-saved-status');
    this.popoverSavedStatus = this.popoverPromptSavedStatus;

    // Voice Inspector Elements
    this.tabBtnVoice = document.getElementById('tab-btn-voice');
    this.voxBadge = document.getElementById('vox-badge');
    this.voxTimeRange = document.getElementById('vox-time-range');
    this.voxSingerSelect = document.getElementById('voice-singer-select');
    this.voxColorDot = document.getElementById('vox-color-dot');
    this.voxTextInput = document.getElementById('voice-text-input');
    this.voxInDisplay = document.getElementById('vox-in-display');
    this.voxOutDisplay = document.getElementById('vox-out-display');
    this.btnVoxAdd = document.getElementById('btn-vox-add');
    this.btnVoxSplit = document.getElementById('btn-vox-split');
    this.btnVoxDelete = document.getElementById('btn-vox-delete');
    this.btnAddVoice = document.getElementById('btn-add-voice');

    // Lyrics HUD Elements
    this.lyricsOverlay = document.getElementById('lyrics-overlay');
    this.lyricsContainer = document.getElementById('lyrics-container');

    // Timeline Elements
    this.rulerPlayhead = document.getElementById('ruler-playhead');
    this.rulerPlayheadBadge = document.getElementById('ruler-playhead-badge');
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
    this.bindMediaWizardEvents();
    this.bindPreviewVersionEvents();
    this.bindMonitorDropdownEvents();
    this.bindCastEvents();
    this.bindCompositionEvents();
    this.setupMCPBridge();
    this.startTickLoop();
    this.setupTimelineEngine();

    await this.initProject();
    await this.refreshPreviewVersions().catch(() => {});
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
    if (window.castManager && window.electronAPI && typeof window.electronAPI.getCastLibrary === 'function') {
      window.electronAPI.getCastLibrary().then(lib => {
        if (lib && window.castManager) {
          window.castManager.loadLibrary(lib);
        }
      }).catch(err => console.warn('Could not load cast library:', err));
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
        if (this.workspaceMode === 'composition') {
          this.syncCompositionView(this.currentTime);
        } else {
          const activeTabBtn = document.querySelector('.inspector-tabs .tab-btn.active');
          const currentTab = activeTabBtn ? activeTabBtn.dataset.tab : null;
          if (currentTab !== 'tab-action') {
            this.switchInspectorTab('tab-shot');
          }
        }
      });

      // 4. Timeline atmosphere selection updates atmosphere inspector
      window.timelineEngine.onAtmosphereSelect((atm, source) => {
        this.updateAtmosphereInspector(atm);
        if (source === 'user_click') {
          this.switchInspectorTab('tab-atmosphere');
        }
      });

      // 5. Timeline voice selection updates voice inspector and lyrics HUD
      if (typeof window.timelineEngine.onVoiceSelect === 'function') {
        window.timelineEngine.onVoiceSelect((seg, idx, source) => {
          this.updateVoiceInspector(seg, idx);
          if (source === 'user_click') {
            this.switchInspectorTab('tab-voice');
          }
          this.updateLyricsOverlay(this.currentTime);
        });
      }

      if (typeof window.timelineEngine.onVoiceChange === 'function') {
        window.timelineEngine.onVoiceChange((subs) => {
          this.setDirty(true);
          this.updateLyricsOverlay(this.currentTime);
          this.broadcastState();
        });
      }

      // 6. Before edits, record snapshot for Undo
      if (typeof window.timelineEngine.onBeforeEdit === 'function') {
        window.timelineEngine.onBeforeEdit((action) => {
          this.pushHistory(action || 'Editar línea de tiempo');
        });
      }

      // 7. Shot trims update player.shots, mark dirty, and broadcast state
      window.timelineEngine.onProjectChange((newShots) => {
        if (Array.isArray(newShots)) {
          this.shots = JSON.parse(JSON.stringify(newShots));
          const current = this.shots[this.activeShotIndex];
          if (current) {
            this.updateActiveShot(current);
          }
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
      if (Array.isArray(projectData.subtitles)) {
        window.timelineEngine.subtitles = JSON.parse(JSON.stringify(projectData.subtitles));
      }
      if (window.ScoreParser && typeof window.ScoreParser.calculateBpmGrid === 'function') {
        window.timelineEngine.scoreData = window.ScoreParser.calculateBpmGrid(this.bpm, this.totalDuration, '4/4');
      }

      // Auto-load and parse ABC musical score if present in media
      const scoreAbcPath = (this.media && (this.media.score_abc || this.media.scoreAbc)) || '';
      if (scoreAbcPath && window.electronAPI && typeof window.electronAPI.readFileText === 'function') {
        window.electronAPI.readFileText(scoreAbcPath).then((txtRes) => {
          if (txtRes && txtRes.content && window.ScoreParser && typeof window.ScoreParser.parseABC === 'function') {
            const parsed = window.ScoreParser.parseABC(txtRes.content, { maxDuration: this.totalDuration });
            if (parsed && Array.isArray(parsed.sections) && parsed.sections.length > 0 && window.timelineEngine) {
              window.timelineEngine.scoreData = parsed;
              if (typeof window.timelineEngine.render === 'function') {
                window.timelineEngine.render();
              }
            }
          }
        }).catch((err) => {
          console.warn('[Player] Could not auto-load score_abc:', err);
        });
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
      if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
        window.timelineEngine.renderTrackSubtitles();
      }
    }

    // Update SubtitleEditor if present
    if (window.subtitleEditor && Array.isArray(projectData.subtitles)) {
      window.subtitleEditor.subtitles = JSON.parse(JSON.stringify(projectData.subtitles));
      if (typeof window.subtitleEditor.renderList === 'function') {
        window.subtitleEditor.renderList();
      }
    }

    this.seek(Number(projectData.currentTime) || 0.0);
    this.undoStack = [];
    this.redoStack = [];
    this.lastSavedProjectSnapshot = this.captureStateSnapshot('Guardado');
    this.setDirty(false);
    this.updateProjectHeaderUI();
    if (typeof this.refreshPreviewVersions === 'function') {
      this.refreshPreviewVersions().catch(() => {});
    }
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
      cast: (window.castManager && window.castManager.cast)
        ? JSON.parse(JSON.stringify(window.castManager.cast))
        : {},
      media: JSON.parse(JSON.stringify(this.media)),
      subtitles: (window.timelineEngine && Array.isArray(window.timelineEngine.subtitles))
        ? JSON.parse(JSON.stringify(window.timelineEngine.subtitles))
        : ((window.subtitleEditor && Array.isArray(window.subtitleEditor.subtitles))
          ? JSON.parse(JSON.stringify(window.subtitleEditor.subtitles))
          : [])
    };
  }

  setDirty(isDirty) {
    this.isDirty = Boolean(isDirty);
    this.updateProjectHeaderUI();
    this.updateHistoryButtonsUI();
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

  // ==========================================================================
  // Undo / Redo & Discard Changes Engine
  // ==========================================================================

  captureStateSnapshot(actionLabel = 'Cambio') {
    return {
      actionLabel,
      timestamp: Date.now(),
      currentTime: this.currentTime,
      activeShotIndex: this.activeShotIndex,
      shots: JSON.parse(JSON.stringify(this.shots)),
      cast: (window.castManager && window.castManager.cast) ? JSON.parse(JSON.stringify(window.castManager.cast)) : {},
      subtitles: (window.timelineEngine && Array.isArray(window.timelineEngine.subtitles))
        ? JSON.parse(JSON.stringify(window.timelineEngine.subtitles))
        : ((window.subtitleEditor && Array.isArray(window.subtitleEditor.subtitles)) ? JSON.parse(JSON.stringify(window.subtitleEditor.subtitles)) : [])
    };
  }

  pushHistory(actionLabel = 'Cambio') {
    if (this._isHistoryRestoring) return;
    const snapshot = this.captureStateSnapshot(actionLabel);
    this.undoStack.push(snapshot);
    if (this.undoStack.length > this.maxHistory) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.updateHistoryButtonsUI();
  }

  undo() {
    if (this.undoStack.length === 0) {
      this.showHistoryToast('Nada que deshacer');
      return false;
    }
    const currentSnapshot = this.captureStateSnapshot('Estado actual');
    this.redoStack.push(currentSnapshot);

    const prevSnapshot = this.undoStack.pop();
    this.applyStateSnapshot(prevSnapshot);
    this.showHistoryToast(`↩ Deshecho: ${prevSnapshot.actionLabel || 'Acción'}`);
    return true;
  }

  redo() {
    if (this.redoStack.length === 0) {
      this.showHistoryToast('Nada que rehacer');
      return false;
    }
    const currentSnapshot = this.captureStateSnapshot('Estado previo a Rehacer');
    this.undoStack.push(currentSnapshot);

    const nextSnapshot = this.redoStack.pop();
    this.applyStateSnapshot(nextSnapshot);
    this.showHistoryToast(`↪ Rehecho: ${nextSnapshot.actionLabel || 'Acción'}`);
    return true;
  }

  applyStateSnapshot(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.shots)) return;
    this._isHistoryRestoring = true;

    // 1. Restore shots
    this.shots = JSON.parse(JSON.stringify(snapshot.shots));

    // 2. Synchronize with timeline engine
    if (window.timelineEngine) {
      window.timelineEngine.shots = JSON.parse(JSON.stringify(this.shots));
      if (typeof window.timelineEngine.renderTrackShots === 'function') {
        window.timelineEngine.renderTrackShots();
      }
      if (typeof window.timelineEngine.render === 'function') {
        window.timelineEngine.render();
      }
    }

    // 3. Restore cast
    if (window.castManager && snapshot.cast && typeof snapshot.cast === 'object') {
      window.castManager.cast = JSON.parse(JSON.stringify(snapshot.cast));
      if (typeof this.renderCastInspector === 'function') {
        this.renderCastInspector();
      }
    }

    // 4. Restore subtitles
    if (window.timelineEngine && Array.isArray(snapshot.subtitles)) {
      window.timelineEngine.subtitles = JSON.parse(JSON.stringify(snapshot.subtitles));
      if (typeof window.timelineEngine.renderTrackSubtitles === 'function') {
        window.timelineEngine.renderTrackSubtitles();
      }
    }
    if (window.subtitleEditor && Array.isArray(snapshot.subtitles)) {
      window.subtitleEditor.subtitles = JSON.parse(JSON.stringify(snapshot.subtitles));
      if (typeof window.subtitleEditor.renderList === 'function') {
        window.subtitleEditor.renderList();
      }
    }

    // 5. Preload images & rebuild timeline thumbs
    this.preloadKeyframeImages();
    this.buildTimelineTrackShots();

    // 6. Select active shot or re-render frame
    const targetIdx = (typeof snapshot.activeShotIndex === 'number' && this.shots[snapshot.activeShotIndex])
      ? snapshot.activeShotIndex
      : Math.min(this.activeShotIndex, Math.max(0, this.shots.length - 1));
    this.selectShot(targetIdx);

    // 7. Check if we returned to last saved state
    if (this.lastSavedProjectSnapshot && JSON.stringify(this.shots) === JSON.stringify(this.lastSavedProjectSnapshot.shots)) {
      this.setDirty(false);
    } else {
      this.setDirty(true);
    }

    this.broadcastState();
    this.updateHistoryButtonsUI();
    this._isHistoryRestoring = false;
  }

  async discardChanges(skipConfirm = false) {
    if (!this.isDirty) {
      this.showHistoryToast('No hay cambios pendientes de descartar');
      return false;
    }
    if (!skipConfirm) {
      const confirmed = confirm('¿Descartar todos los cambios no guardados y restaurar la última versión guardada en disco?');
      if (!confirmed) return false;
    }

    if (this.projectPath && window.electronAPI && typeof window.electronAPI.openProject === 'function') {
      const res = await window.electronAPI.openProject(this.projectPath);
      if (res && res.success && res.data) {
        this.undoStack = [];
        this.redoStack = [];
        this.loadProjectData(res.data, this.projectPath);
        this.setDirty(false);
        this.showHistoryToast('↺ Cambios descartados. Versión de disco restaurada');
        return true;
      }
    }

    if (this.lastSavedProjectSnapshot) {
      this.undoStack = [];
      this.redoStack = [];
      this.applyStateSnapshot(this.lastSavedProjectSnapshot);
      this.setDirty(false);
      this.showHistoryToast('↺ Cambios descartados');
      return true;
    }
    return false;
  }

  updateHistoryButtonsUI() {
    if (this.btnUndo) {
      this.btnUndo.disabled = this.undoStack.length === 0;
      this.btnUndo.title = this.undoStack.length > 0
        ? `Deshacer: ${this.undoStack[this.undoStack.length - 1].actionLabel || 'Cambio'} (Ctrl+Z)`
        : 'Deshacer (Ctrl+Z)';
    }
    if (this.btnRedo) {
      this.btnRedo.disabled = this.redoStack.length === 0;
      this.btnRedo.title = this.redoStack.length > 0
        ? `Rehacer: ${this.redoStack[this.redoStack.length - 1].actionLabel || 'Cambio'} (Ctrl+Y / Ctrl+Shift+Z)`
        : 'Rehacer (Ctrl+Y / Ctrl+Shift+Z)';
    }
    if (this.btnDiscardChanges) {
      this.btnDiscardChanges.style.display = this.isDirty ? 'inline-flex' : 'none';
    }
    if (this.btnProjectRevert) {
      this.btnProjectRevert.style.display = this.isDirty ? 'flex' : 'none';
    }
  }

  showHistoryToast(message) {
    if (typeof document === 'undefined') return;
    let toast = document.getElementById('history-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'history-toast';
      toast.className = 'history-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(this._historyToastTimer);
    this._historyToastTimer = setTimeout(() => {
      if (toast) toast.classList.remove('visible');
    }, 2200);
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
        this.lastSavedProjectSnapshot = this.captureStateSnapshot('Guardado');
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
        this.lastSavedProjectSnapshot = this.captureStateSnapshot('Guardado');
        this.setDirty(false);
        this.showSaveBadge();
        this.broadcastState();
        return res;
      }
      return res;
    }
    return { success: false, error: 'electronAPI.saveProjectAs no disponible' };
  }

  async openProject(filePath = null, force = false) {
    if (!force && this.isDirty && typeof confirm === 'function') {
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
    this.openNewProjectModal();
    return { status: 'modal_opened' };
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
    if (this.btnProjectMediaSettings) {
      this.btnProjectMediaSettings.addEventListener('click', () => {
        this.closeProjectMenu();
        this.openMediaSettingsModal();
      });
    }
  }

  async openProjectMenu() {
    this.closeMonitorMenu();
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
    if (this.compVideoPlayer) {
      this.compVideoPlayer.pause();
    }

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

    if (this.workspaceMode === 'composition') {
      this.syncCompositionView(this.currentTime);
      if (this.compVideoPlayer && this.compVideoPlayer.style.display !== 'none') {
        this.compVideoPlayer.playbackRate = speed;
        this.compVideoPlayer.play().catch(() => {});
      }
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

    if (this.compVideoPlayer) {
      this.compVideoPlayer.pause();
    }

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
   * Jump playhead directly to the beginning of the previous shot.
   */
  jumpToPreviousShot() {
    this.pause();
    const shotList = (typeof window !== 'undefined' && window.timelineEngine && window.timelineEngine.shots && window.timelineEngine.shots.length > 0)
      ? window.timelineEngine.shots
      : this.shots;

    if (!shotList || shotList.length === 0) {
      this.seek(0.0);
      if (window.timelineEngine) window.timelineEngine.setPlayhead(0.0, 'user');
      return;
    }

    const sorted = [...shotList].sort((a, b) => a.start_time - b.start_time);
    const curTime = this.currentTime;
    
    // Find current shot index
    let curIdx = sorted.findIndex(s => curTime >= s.start_time && curTime < s.end_time);
    if (curIdx === -1) {
      if (curTime >= sorted[sorted.length - 1].end_time) {
        curIdx = sorted.length;
      } else {
        curIdx = 0;
      }
    }

    const targetIdx = Math.max(0, curIdx - 1);
    const targetShot = sorted[targetIdx];
    const targetTime = targetShot ? targetShot.start_time : 0.0;
    
    this.seek(targetTime);
    this.selectShot(targetIdx);
    if (window.timelineEngine) {
      window.timelineEngine.setPlayhead(targetTime, 'user');
      window.timelineEngine.selectShot(targetShot ? targetShot.id : null);
    }
  }

  /**
   * Jump playhead directly to the beginning of the next shot.
   */
  jumpToNextShot() {
    this.pause();
    const shotList = (typeof window !== 'undefined' && window.timelineEngine && window.timelineEngine.shots && window.timelineEngine.shots.length > 0)
      ? window.timelineEngine.shots
      : this.shots;

    if (!shotList || shotList.length === 0) {
      this.seek(this.totalDuration);
      if (window.timelineEngine) window.timelineEngine.setPlayhead(this.totalDuration, 'user');
      return;
    }

    const sorted = [...shotList].sort((a, b) => a.start_time - b.start_time);
    const curTime = this.currentTime;
    
    // Find current shot index
    let curIdx = sorted.findIndex(s => curTime >= s.start_time && curTime < s.end_time);
    if (curIdx === -1) {
      if (curTime < sorted[0].start_time) {
        curIdx = -1;
      } else {
        curIdx = sorted.length - 1;
      }
    }

    const targetIdx = curIdx + 1;
    if (targetIdx < sorted.length) {
      const targetShot = sorted[targetIdx];
      const targetTime = targetShot.start_time;
      this.seek(targetTime);
      this.selectShot(targetIdx);
      if (window.timelineEngine) {
        window.timelineEngine.setPlayhead(targetTime, 'user');
        window.timelineEngine.selectShot(targetShot.id);
      }
    } else {
      const lastShot = sorted[sorted.length - 1];
      const targetTime = lastShot ? lastShot.end_time : this.totalDuration;
      this.seek(targetTime);
      if (window.timelineEngine) {
        window.timelineEngine.setPlayhead(targetTime, 'user');
      }
    }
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

    if (typeof this.updateMonitorDropdownDisplay === 'function') {
      this.updateMonitorDropdownDisplay();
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
    if (window.timelineEngine && typeof window.timelineEngine.setPlayhead === 'function') {
      window.timelineEngine.setPlayhead(time, 'external');
    } else {
      const percent = Math.min(100, Math.max(0, (time / this.totalDuration) * 100));
      if (this.rulerPlayhead) {
        this.rulerPlayhead.style.left = `${percent}%`;
      }
      if (this.timelineScrubber) {
        this.timelineScrubber.style.left = `${percent}%`;
      }
    }
    if (this.rulerPlayheadBadge) {
      const t = Math.max(0, Number(time) || 0);
      const totalSec = Math.floor(t);
      const tenths = Math.floor((t - totalSec) * 10);
      const mm = Math.floor(totalSec / 60);
      const ss = totalSec % 60;
      const mmStr = String(mm).padStart(2, '0');
      const ssStr = String(ss).padStart(2, '0');
      this.rulerPlayheadBadge.textContent = (totalSec >= 60)
        ? `${mmStr}:${ssStr}.${tenths} (${t.toFixed(1)}s)`
        : `${mmStr}:${ssStr}.${tenths}`;
    }

    // Current bar computation at 93 BPM (4/4 time signature -> 1 bar = 2.5806s)
    const barDuration = (60.0 / this.bpm) * 4.0;
    const currentBar = Math.min(105, Math.floor(time / barDuration) + 1);
    if (this.currentBarDisplay) {
      this.currentBarDisplay.textContent = `COMPÁS ${currentBar} / 105`;
    }

    // Dynamic score section HUD update matching the Partitura track
    this.updateHUDScoreSection(time);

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

    // Dynamic lyrics HUD update in viewer stage
    this.updateLyricsOverlay(time);

    // Sync composition side-by-side view in real-time
    this.syncCompositionView(time);

    // Notify registered onTimeUpdate listeners
    for (const fn of this.timeUpdateListeners) {
      try {
        fn(time, frameIndex);
      } catch (err) {
        console.error('Error in onTimeUpdate listener:', err);
      }
    }
  }

  getScoreSectionAtTime(time) {
    const t = typeof time === 'number' ? time : this.currentTime;
    if (window.timelineEngine && typeof window.timelineEngine.getScoreSectionIndexAtTime === 'function') {
      const idx = window.timelineEngine.getScoreSectionIndexAtTime(t);
      if (idx !== -1 && window.timelineEngine.scoreSections && window.timelineEngine.scoreSections[idx]) {
        return window.timelineEngine.scoreSections[idx];
      }
    }
    return null;
  }

  updateHUDScoreSection(time) {
    if (!this.shotOverlaySection) return;
    const sec = this.getScoreSectionAtTime(time !== undefined ? time : this.currentTime);
    if (sec && sec.name) {
      this.shotOverlaySection.textContent = `[${sec.name.toUpperCase()}]`;
      if (sec.color) {
        this.shotOverlaySection.style.color = sec.color;
        this.shotOverlaySection.style.borderColor = sec.color;
        this.shotOverlaySection.style.backgroundColor = `${sec.color}22`;
      }
      this.shotOverlaySection.style.display = 'inline-block';
    } else if (this.currentShot && this.currentShot.section) {
      this.shotOverlaySection.textContent = `[${this.currentShot.section.toUpperCase()}]`;
      this.shotOverlaySection.style.display = 'inline-block';
    } else {
      this.shotOverlaySection.style.display = 'none';
    }
  }

  updateActiveShot(shot) {
    if (!shot) return;
    this.currentShot = shot;

    // Automatic number badge in Inspector
    if (this.shotIdBadge) {
      this.shotIdBadge.textContent = `#${String(shot.id).padStart(2, '0')}`;
    }
    if (this.actionShotIdBadge) {
      this.actionShotIdBadge.textContent = `#${String(shot.id).padStart(2, '0')}`;
    }

    const cleanTitle = extractCleanShotTitle(shot.title || shot.name, shot.id);

    if (this.actionShotTitle) {
      this.actionShotTitle.textContent = cleanTitle || 'Sin Título';
    }

    // Stage HUD Banner: real shot numbering `#XX` and dynamic score section
    if (this.shotOverlayId) {
      this.shotOverlayId.textContent = `#${String(shot.id).padStart(2, '0')}`;
    }
    if (this.shotOverlayTitle) {
      this.shotOverlayTitle.textContent = cleanTitle || 'Sin Título';
    }
    this.updateHUDScoreSection(this.currentTime);

    // Remove legacy singer badge reference if present
    if (this.shotOverlaySinger && typeof this.shotOverlaySinger.remove === 'function') {
      this.shotOverlaySinger.remove();
      this.shotOverlaySinger = null;
    }

    // Inspector Tab: Shot Details
    if (document.activeElement !== this.shotTitleInput) {
      this.shotTitleInput.value = cleanTitle;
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
    if (this.shotDirectorNotesInput && document.activeElement !== this.shotDirectorNotesInput) {
      this.shotDirectorNotesInput.value = shot.director_notes || '';
    }
    if (this.shotInDisplay) {
      const smpteIn = secondsToSMPTE(shot.start_time, this.fps);
      if (this.shotInDisplay.tagName === 'INPUT') {
        if (document.activeElement !== this.shotInDisplay) {
          this.shotInDisplay.value = smpteIn;
        }
      } else {
        this.shotInDisplay.textContent = smpteIn;
      }
    }
    if (this.shotOutDisplay) {
      const smpteOut = secondsToSMPTE(shot.end_time, this.fps);
      if (this.shotOutDisplay.tagName === 'INPUT') {
        if (document.activeElement !== this.shotOutDisplay) {
          this.shotOutDisplay.value = smpteOut;
        }
      } else {
        this.shotOutDisplay.textContent = smpteOut;
      }
    }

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

    // Render Reference Images Gallery with Visual Previews & Removal
    this.renderReferenceImages(shot);
    this.updateValidateShotButtons(shot);
    this.updateTakeSelector(shot);

    const isShotLocked = Boolean(shot.director_status === 'approved' || shot.is_locked);
    if (this.btnRefineStartKf) this.btnRefineStartKf.disabled = isShotLocked;
    if (this.btnRequestStartKf) this.btnRequestStartKf.disabled = isShotLocked;
    if (this.btnRefineEndKf) this.btnRefineEndKf.disabled = isShotLocked;
    if (this.btnRequestEndKf) this.btnRequestEndKf.disabled = isShotLocked;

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

    // Sync composition side-by-side view if in composition mode
    if (this.workspaceMode === 'composition') {
      this.syncCompositionView(this.currentTime);
    }
  }

  selectShot(index) {
    if (this.shots && this.shots[index]) {
      this.activeShotIndex = index;
      this.updateActiveShot(this.shots[index]);
    }
    this.renderCanvasFrame(this.currentTime);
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

  updateVoiceInspector(seg, idx) {
    if (typeof document === 'undefined') return;
    if (!seg || idx === undefined || idx < 0) {
      if (this.voxBadge) {
        this.voxBadge.textContent = 'INSTRUMENTAL';
        this.voxBadge.style.backgroundColor = '#1e293b';
        this.voxBadge.style.color = '#94a3b8';
      }
      if (this.voxTimeRange) this.voxTimeRange.textContent = '--:--:--:-- - --:--:--:--';
      if (this.voxInDisplay && document.activeElement !== this.voxInDisplay) this.voxInDisplay.value = '--:--:--:--';
      if (this.voxOutDisplay && document.activeElement !== this.voxOutDisplay) this.voxOutDisplay.value = '--:--:--:--';
      if (this.voxTextInput && document.activeElement !== this.voxTextInput) {
        this.voxTextInput.value = '';
      }
      if (this.voxColorDot) {
        this.voxColorDot.style.backgroundColor = '#475569';
        this.voxColorDot.style.boxShadow = 'none';
      }
      if (this.btnVoxSplit) this.btnVoxSplit.disabled = true;
      if (this.btnVoxDelete) this.btnVoxDelete.disabled = true;
      return;
    }

    if (this.btnVoxSplit) this.btnVoxSplit.disabled = false;
    if (this.btnVoxDelete) this.btnVoxDelete.disabled = false;

    const singerName = seg.singer || seg.style || 'Voz';
    let charColor = '#64748b';
    if (window.castManager && typeof window.castManager.getCharacter === 'function') {
      const char = window.castManager.getCharacter(singerName);
      if (char && char.color) charColor = char.color;
    }
    if (!charColor || charColor === '#64748b') {
      const sLower = singerName.toLowerCase();
      if (sLower.includes('vega')) charColor = '#f43f5e';
      else if (sLower.includes('nova')) charColor = '#38bdf8';
      else if (sLower.includes('twinber')) charColor = '#a855f7';
      else if (sLower.includes('duo') || sLower.includes('dúo')) charColor = '#eab308';
      else charColor = '#818cf8';
    }

    if (this.voxBadge) {
      this.voxBadge.textContent = singerName.toUpperCase();
      this.voxBadge.style.backgroundColor = charColor;
      this.voxBadge.style.color = '#0b0c14';
    }

    const st = typeof seg.start_time === 'number' ? seg.start_time : 0;
    const et = typeof seg.end_time === 'number' ? seg.end_time : st + 5;
    const duration = Math.max(0, et - st).toFixed(2);

    if (this.voxTimeRange) {
      this.voxTimeRange.textContent = `${secondsToSMPTE(st, this.fps)} - ${secondsToSMPTE(et, this.fps)} (${duration}s)`;
    }
    if (this.voxInDisplay && document.activeElement !== this.voxInDisplay) {
      this.voxInDisplay.value = secondsToSMPTE(st, this.fps);
    }
    if (this.voxOutDisplay && document.activeElement !== this.voxOutDisplay) {
      this.voxOutDisplay.value = secondsToSMPTE(et, this.fps);
    }

    if (this.voxColorDot) {
      this.voxColorDot.style.backgroundColor = charColor;
      this.voxColorDot.style.boxShadow = `0 0 10px ${charColor}`;
    }

    // Populate Singer Select dynamically with only characters that have voice track active (is_singer: true)
    if (this.voxSingerSelect) {
      let activeSingers = [];
      if (window.castManager) {
        const castList = (typeof window.castManager.getCast === 'function')
          ? window.castManager.getCast()
          : (Array.isArray(window.castManager.cast) ? window.castManager.cast : Object.values(window.castManager.cast || {}));
        activeSingers = castList
          .filter(c => c && c.is_singer === true && c.name)
          .map(c => c.name);
      }

      // Fallback if cast empty or not configured yet
      if (activeSingers.length === 0 && window.timelineEngine && typeof window.timelineEngine.getVoiceLanes === 'function') {
        activeSingers = window.timelineEngine.getVoiceLanes().filter(s => {
          const lower = (s || '').toLowerCase();
          return lower && !lower.includes('instrumental') && !lower.includes('dúo') && !lower.includes('duo');
        });
      }

      const optionsList = [];
      for (const name of activeSingers) {
        if (!optionsList.includes(name)) {
          optionsList.push(name);
        }
      }

      // Add Dúo only if there are 2 or more singers in the project
      if (activeSingers.length >= 2) {
        optionsList.push('Dúo');
      }

      // If the segment already had a singer set (and it's not instrumental or an explicitly excluded non-singer)
      if (singerName && !optionsList.includes(singerName)) {
        const lower = singerName.toLowerCase();
        if (!lower.includes('instrumental')) {
          let isExcluded = false;
          if (window.castManager && typeof window.castManager.getCharacter === 'function') {
            const char = window.castManager.getCharacter(singerName);
            if (char && char.is_singer === false) {
              isExcluded = true;
            }
          }
          if (!isExcluded) {
            optionsList.push(singerName);
          }
        }
      }

      this.voxSingerSelect.innerHTML = optionsList.map(name => {
        return `<option value="${escapeHtml(name)}">${escapeHtml(name)}</option>`;
      }).join('');

      if (optionsList.includes(singerName)) {
        this.voxSingerSelect.value = singerName;
      } else if (optionsList.length > 0) {
        this.voxSingerSelect.value = optionsList[0];
      }
    }

    if (this.voxTextInput && document.activeElement !== this.voxTextInput) {
      this.voxTextInput.value = seg.text || '';
    }
  }

  refreshVoiceInspector() {
    if (window.timelineEngine && Array.isArray(window.timelineEngine.subtitles)) {
      const idx = window.timelineEngine.selectedVoiceIndex;
      if (idx >= 0 && window.timelineEngine.subtitles[idx]) {
        this.updateVoiceInspector(window.timelineEngine.subtitles[idx], idx);
      } else {
        const currentSubIdx = window.timelineEngine.subtitles.findIndex(s => {
          const st = typeof s.start_time === 'number' ? s.start_time : 0;
          const et = typeof s.end_time === 'number' ? s.end_time : st + 5;
          return this.currentTime >= st && this.currentTime <= et;
        });
        if (currentSubIdx >= 0) {
          window.timelineEngine.selectVoice(currentSubIdx);
        } else {
          this.updateVoiceInspector(null, -1);
        }
      }
    }
  }

  updateLyricsOverlay(time) {
    if (!this.lyricsOverlay || !this.lyricsContainer) return;
    const t = typeof time === 'number' ? time : this.currentTime;
    const subs = (window.timelineEngine && Array.isArray(window.timelineEngine.subtitles))
      ? window.timelineEngine.subtitles
      : (this.subtitles || []);

    if (!Array.isArray(subs) || subs.length === 0) {
      this.lyricsOverlay.style.display = 'none';
      return;
    }

    // Find all vocal segments playing right now
    let activeSubs = subs.filter(s => {
      const singer = (s.singer || s.style || '').toLowerCase();
      if (singer.includes('instrumental') || (s.text && s.text.toLowerCase().startsWith('[intro'))) return false;
      const st = typeof s.start_time === 'number' ? s.start_time : 0;
      const et = typeof s.end_time === 'number' ? s.end_time : st + 5;
      return t >= st && t <= et;
    });

    // If none are active right now, check if user specifically selected a voice segment while paused
    if (activeSubs.length === 0 && this.state === 'PAUSED' && window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
      const selectedSeg = subs[window.timelineEngine.selectedVoiceIndex];
      if (selectedSeg) {
        activeSubs = [selectedSeg];
      }
    }

    if (activeSubs.length === 0) {
      this.lyricsOverlay.style.display = 'none';
      this.lyricsContainer.innerHTML = '';
      return;
    }

    this.lyricsOverlay.style.display = 'flex';
    this.lyricsContainer.innerHTML = activeSubs.map(s => {
      const singerName = s.singer || s.style || 'Voz';
      let charColor = '#38bdf8';
      if (window.castManager && typeof window.castManager.getCharacter === 'function') {
        const char = window.castManager.getCharacter(singerName);
        if (char && char.color) charColor = char.color;
      }
      if (!charColor || charColor === '#38bdf8') {
        const sLower = singerName.toLowerCase();
        if (sLower.includes('vega')) charColor = '#f43f5e';
        else if (sLower.includes('nova')) charColor = '#38bdf8';
        else if (sLower.includes('twinber')) charColor = '#a855f7';
        else if (sLower.includes('duo') || sLower.includes('dúo')) charColor = '#eab308';
        else charColor = '#818cf8';
      }

      return `
        <div class="lyrics-line">
          <span class="lyrics-badge" style="color:${charColor}; border-color:${charColor}">[${escapeHtml(singerName)}]</span>
          <span class="lyrics-text-content">${escapeHtml(s.text || '')}</span>
        </div>
      `;
    }).join('');
  }

  addVoiceSegment(params = {}) {
    this.pushHistory('Añadir tramo de voz');
    let newSeg = null;
    if (typeof window !== 'undefined' && window.timelineEngine && typeof window.timelineEngine.addVoiceSegment === 'function') {
      newSeg = window.timelineEngine.addVoiceSegment(params);
      this.setDirty(true);
      this.switchInspectorTab('tab-voice');
      this.updateLyricsOverlay(this.currentTime);
      if (this.voxTextInput) {
        this.voxTextInput.focus();
        this.voxTextInput.select();
      }
      this.showHistoryToast(newSeg ? `🎤 Frase de ${newSeg.singer} añadida` : '🎤 Frase de voz añadida');
      this.broadcastState();
    }
    return newSeg;
  }

  splitVoiceAtCurrentTime() {
    if (window.timelineEngine && typeof window.timelineEngine.splitVoiceSegment === 'function') {
      this.pushHistory('Dividir Tramo Vocal (Cuchilla)');
      const res = window.timelineEngine.splitVoiceSegment(this.currentTime);
      if (res) {
        this.setDirty(true);
        this.switchInspectorTab('tab-voice');
        this.updateLyricsOverlay(this.currentTime);
        this.showHistoryToast('✂️ Tramo vocal dividido en playhead');
        return true;
      } else {
        this.showHistoryToast('No hay tramo vocal que dividir en este punto');
        return false;
      }
    }
    return false;
  }

  toggleBpmSnap(enable = null) {
    this.bpmSnapEnabled = (enable !== null) ? Boolean(enable) : !this.bpmSnapEnabled;
    const btnBpmSnap = document.getElementById('btn-bpm-snap');
    if (btnBpmSnap) {
      btnBpmSnap.classList.toggle('active', this.bpmSnapEnabled);
      const dot = btnBpmSnap.querySelector('.snap-dot');
      if (dot) dot.classList.toggle('active', this.bpmSnapEnabled);
      const bpm = this.bpm || 93;
      btnBpmSnap.innerHTML = `<span class="snap-dot ${this.bpmSnapEnabled ? 'active' : ''}"></span> SNAP: ${bpm} BPM · 4/4 (${this.bpmSnapEnabled ? 'Activo' : 'Inactivo'})`;
    }
    if (window.timelineEngine && typeof window.timelineEngine.setBpmSnap === 'function') {
      window.timelineEngine.setBpmSnap(this.bpmSnapEnabled);
    }
  }

  handleDeleteSelected() {
    // 1. Voice segment takes priority if selected
    if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
      const idx = window.timelineEngine.selectedVoiceIndex;
      this.pushHistory(`Eliminar tramo vocal #${idx}`);
      const deleted = window.timelineEngine.deleteVoiceSegment(idx);
      if (deleted) {
        this.setDirty(true);
        this.updateVoiceInspector(null, -1);
        this.updateLyricsOverlay(this.currentTime);
        this.showHistoryToast('🗑️ Tramo vocal eliminado');
        this.broadcastState();
        return true;
      }
    }

    // 2. Atmosphere segment if selected
    if (window.timelineEngine && window.timelineEngine.selectedAtmosphereId && Array.isArray(window.timelineEngine.atmosphere) && window.timelineEngine.atmosphere.length > 1) {
      const atmId = window.timelineEngine.selectedAtmosphereId;
      this.pushHistory(`Eliminar atmósfera ${atmId}`);
      window.timelineEngine.deleteAtmosphere(atmId);
      this.setDirty(true);
      this.showHistoryToast('🗑️ Bloque de atmósfera eliminado');
      this.broadcastState();
      return true;
    }

    // 3. Selected shot
    const selectedShotId = (window.timelineEngine && window.timelineEngine.selectedShotId) || (this.currentShot ? this.currentShot.id : null);
    if (selectedShotId) {
      if (this.shots.length <= 1) {
        this.showHistoryToast('⚠️ No se puede eliminar el único plano del proyecto');
        return false;
      }
      this.pushHistory(`Eliminar Plano #${selectedShotId}`);
      if (window.timelineEngine && typeof window.timelineEngine.rippleDelete === 'function') {
        window.timelineEngine.rippleDelete(selectedShotId);
        this.shots = JSON.parse(JSON.stringify(window.timelineEngine.shots));
      } else {
        const sIdx = this.shots.findIndex(s => s.id === selectedShotId);
        if (sIdx !== -1) {
          const removed = this.shots.splice(sIdx, 1)[0];
          for (let i = sIdx; i < this.shots.length; i++) {
            this.shots[i].start_time = Number((this.shots[i].start_time - removed.duration).toFixed(6));
            this.shots[i].end_time = Number((this.shots[i].end_time - removed.duration).toFixed(6));
          }
        }
      }
      this.setDirty(true);
      this.buildTimelineTrackShots();
      const newActive = this.getShotAtTime(this.currentTime) || this.shots[0];
      this.currentShot = newActive;
      this.updateInspectorForShot(newActive);
      this.showHistoryToast(`🗑️ Plano #${selectedShotId} eliminado`);
      this.broadcastState();
      return true;
    }

    return false;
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
    if (typeof window !== 'undefined' && window.timelineEngine) {
      window.timelineEngine.shots = JSON.parse(JSON.stringify(this.shots));
      window.timelineEngine.totalDuration = this.totalDuration;
      window.timelineEngine.fps = this.fps;
      window.timelineEngine.bpm = this.bpm;
      const activeShot = this.shots[this.activeShotIndex];
      if (activeShot) {
        window.timelineEngine.activeShotId = activeShot.id;
      }
      if (this.workspaceMode === 'composition' && typeof window.timelineEngine.renderTrackTakes === 'function') {
        window.timelineEngine.renderTrackTakes();
      } else if (typeof window.timelineEngine.renderTrackShots === 'function') {
        window.timelineEngine.renderTrackShots();
      }
      return;
    }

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
    document.getElementById('btn-step-prev').addEventListener('click', () => this.jumpToPreviousShot());
    document.getElementById('btn-step-next').addEventListener('click', () => this.jumpToNextShot());

    // History Controls (Undo, Redo, Discard Changes)
    if (this.btnUndo) this.btnUndo.addEventListener('click', () => this.undo());
    if (this.btnRedo) this.btnRedo.addEventListener('click', () => this.redo());
    if (this.btnDiscardChanges) this.btnDiscardChanges.addEventListener('click', () => this.discardChanges());
    if (this.btnProjectRevert) this.btnProjectRevert.addEventListener('click', () => this.discardChanges());

    // Mode Toggle
    this.btnModeToggle.addEventListener('click', () => this.toggleMode());

    // BPM Snap Button
    const btnBpmSnap = document.getElementById('btn-bpm-snap');
    if (btnBpmSnap) {
      btnBpmSnap.addEventListener('click', () => {
        this.toggleBpmSnap();
      });
    }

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
        } else if (btn.dataset.tab === 'tab-voice') {
          this.refreshVoiceInspector();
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

    // Voice Inspector Form Events
    if (this.voxSingerSelect) {
      this.voxSingerSelect.addEventListener('change', () => {
        if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
          const newSinger = this.voxSingerSelect.value;
          this.pushHistory('Cambiar Cantante');
          window.timelineEngine.updateVoiceSinger(window.timelineEngine.selectedVoiceIndex, newSinger);
          this.setDirty(true);
          this.updateLyricsOverlay(this.currentTime);
        }
      });
    }
    if (this.voxInDisplay) {
      this.voxInDisplay.addEventListener('change', () => {
        if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
          const idx = window.timelineEngine.selectedVoiceIndex;
          const sub = window.timelineEngine.subtitles[idx];
          if (!sub) return;
          const val = this.voxInDisplay.value.trim();
          let sec = parseFloat(val);
          if (isNaN(sec) || val.includes(':')) {
            sec = smpteToSeconds(val, this.fps);
          }
          if (!isNaN(sec)) {
            sec = Math.max(0, Math.min((typeof sub.end_time === 'number' ? sub.end_time : sub.start_time + 1) - 0.1, sec));
            this.pushHistory('Modificar Punto In de Voz');
            sub.start_time = Number(sec.toFixed(2));
            window.timelineEngine.renderTrackSubtitles();
            window.timelineEngine._emitVoiceChange();
            this.updateVoiceInspector(sub, idx);
          }
        }
      });
    }
    if (this.voxOutDisplay) {
      this.voxOutDisplay.addEventListener('change', () => {
        if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
          const idx = window.timelineEngine.selectedVoiceIndex;
          const sub = window.timelineEngine.subtitles[idx];
          if (!sub) return;
          const val = this.voxOutDisplay.value.trim();
          let sec = parseFloat(val);
          if (isNaN(sec) || val.includes(':')) {
            sec = smpteToSeconds(val, this.fps);
          }
          if (!isNaN(sec)) {
            sec = Math.max((typeof sub.start_time === 'number' ? sub.start_time : 0.0) + 0.1, Math.min(this.totalDuration, sec));
            this.pushHistory('Modificar Punto Out de Voz');
            sub.end_time = Number(sec.toFixed(2));
            window.timelineEngine.renderTrackSubtitles();
            window.timelineEngine._emitVoiceChange();
            this.updateVoiceInspector(sub, idx);
          }
        }
      });
    }
    if (this.voxTextInput) {
      this.voxTextInput.addEventListener('input', () => {
        if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
          const newText = this.voxTextInput.value;
          window.timelineEngine.updateVoiceText(window.timelineEngine.selectedVoiceIndex, newText);
          this.setDirty(true);
          this.updateLyricsOverlay(this.currentTime);
        }
      });
    }
    if (this.btnVoxAdd) {
      this.btnVoxAdd.addEventListener('click', () => {
        this.addVoiceSegment();
      });
    }
    if (this.btnAddVoice) {
      this.btnAddVoice.addEventListener('click', () => {
        this.addVoiceSegment();
      });
    }
    if (this.btnVoxSplit) {
      this.btnVoxSplit.addEventListener('click', () => {
        this.splitVoiceAtCurrentTime();
      });
    }
    if (this.btnVoxDelete) {
      this.btnVoxDelete.addEventListener('click', () => {
        if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
          this.pushHistory('Eliminar Tramo Vocal');
          const deleted = window.timelineEngine.deleteVoiceSegment(window.timelineEngine.selectedVoiceIndex);
          if (deleted) {
            this.setDirty(true);
            this.updateVoiceInspector(null, -1);
            this.updateLyricsOverlay(this.currentTime);
          }
        }
      });
    }

    // Time Ruler Click Scrubbing (Fallback only when timelineEngine is not active)
    this.timeRuler.addEventListener('click', (e) => {
      if (window.timelineEngine) return;
      const rect = this.timeRuler.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const availWidth = rect.width;
      if (availWidth > 0 && clickX >= 0) {
        const ratio = Math.max(0, Math.min(1, clickX / availWidth));
        const targetTime = ratio * this.totalDuration;
        this.seek(targetTime);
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
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
          e.preventDefault();
          if (e.shiftKey) {
            this.redo();
          } else {
            this.undo();
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
          e.preventDefault();
          this.redo();
          return;
        }

        // Ignore transport hotkeys when editing inputs or textareas
        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
          return;
        }

        // Toggle Workspace Mode (Modo Plan vs Modo Composición) with KeyM
        if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          this.setWorkspaceMode(this.workspaceMode === 'plan' ? 'composition' : 'plan');
          return;
        }

        if (e.shiftKey && e.code === 'KeyN' && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          this.addBlankShot();
          return;
        }

        if (e.key === '?' || (e.shiftKey && e.code === 'Slash') || e.key === 'F1' || ((e.ctrlKey || e.metaKey) && e.code === 'Slash')) {
          e.preventDefault();
          this.openShortcutsModal();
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
            if (e.shiftKey) {
              const target = Math.max(0.0, this.currentTime - 1.0);
              this.seek(target);
              if (window.timelineEngine) window.timelineEngine.setPlayhead(target, 'user');
            } else {
              this.stepFrame(-1);
            }
            break;
          case 'ArrowRight':
            e.preventDefault();
            if (e.shiftKey) {
              const target = Math.min(this.totalDuration, this.currentTime + 1.0);
              this.seek(target);
              if (window.timelineEngine) window.timelineEngine.setPlayhead(target, 'user');
            } else {
              this.stepFrame(1);
            }
            break;
          case 'ArrowUp':
            e.preventDefault();
            this.jumpToPreviousShot();
            break;
          case 'ArrowDown':
            e.preventDefault();
            this.jumpToNextShot();
            break;
          case 'Home':
            e.preventDefault();
            this.seek(0.0);
            if (window.timelineEngine) window.timelineEngine.setPlayhead(0.0, 'user');
            break;
          case 'End':
            e.preventDefault();
            this.seek(this.totalDuration);
            if (window.timelineEngine) window.timelineEngine.setPlayhead(this.totalDuration, 'user');
            break;
          case 'Delete':
          case 'Backspace':
            e.preventDefault();
            this.handleDeleteSelected();
            break;
          case 'KeyB':
            e.preventDefault();
            this.toggleBpmSnap();
            break;
          case 'KeyC':
            e.preventDefault();
            this.splitVoiceAtCurrentTime();
            break;
          case 'KeyV':
            e.preventDefault();
            this.addVoiceSegment();
            break;
          case 'F11':
            e.preventDefault();
            if (window.electronAPI && typeof window.electronAPI.toggleFullscreen === 'function') {
              window.electronAPI.toggleFullscreen();
            }
            break;
          case 'Escape':
            e.preventDefault();
            this.closeImagePreviewModal();
            this.closeKeyframeReviewModal();
            this.closeCharacterModal();
            this.closeNewProjectModal();
            this.closeMediaSettingsModal();
            this.closePreviewVersionsModal();
            this.closeShortcutsModal();
            this.closeMonitorMenu();
            this.closeProjectMenu();
            break;
        }
      });
    }

    // Helper to record history snapshot on text changes
    const attachHistoryInputBinding = (inputElem, label) => {
      if (!inputElem) return;
      let valOnFocus = '';
      inputElem.addEventListener('focus', () => {
        valOnFocus = inputElem.value;
      });
      inputElem.addEventListener('change', () => {
        if (inputElem.value !== valOnFocus) {
          this.pushHistory(`Editar ${label}`);
          valOnFocus = inputElem.value;
        }
      });
    };
    attachHistoryInputBinding(this.shotTitleInput, 'título');
    attachHistoryInputBinding(this.shotPromptInput, 'prompt de plano');
    attachHistoryInputBinding(this.shotPromptStartInput, 'prompt de inicio');
    attachHistoryInputBinding(this.shotPromptEndInput, 'prompt de fin');
    attachHistoryInputBinding(this.wanSpatialInput, 'anclaje espacial');

    // Helper to get currently inspected/selected shot or playhead shot
    const getActiveTargetShot = () => this.currentShot || this.getShotAtTime(this.currentTime);

    // Two-Way Binding for Shot Title Input
    if (this.shotTitleInput) {
      this.shotTitleInput.addEventListener('input', () => {
        const activeShot = getActiveTargetShot();
        if (activeShot) {
          const val = this.shotTitleInput.value.trim();
          activeShot.title = val;
          activeShot.name = val;
          this.shotOverlayTitle.textContent = val || 'Sin Título';
          if (this.actionShotTitle) {
            this.actionShotTitle.textContent = val || 'Sin Título';
          }
          if (window.timelineEngine) {
            const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
            if (s) {
              s.title = val;
              s.name = val;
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

    // Two-Way Binding for Shot Director Notes Input (Inspector Tab Plano)
    if (this.shotDirectorNotesInput) {
      this.shotDirectorNotesInput.addEventListener('input', () => {
        const activeShot = getActiveTargetShot();
        if (activeShot) {
          activeShot.director_notes = this.shotDirectorNotesInput.value;
          this.setDirty(true);
          if (this.popoverNotesTextarea && document.activeElement !== this.popoverNotesTextarea) {
            this.popoverNotesTextarea.value = activeShot.director_notes;
          }
          if (this.compNoteIndicatorDot) {
            const hasNote = activeShot.director_notes && activeShot.director_notes.trim().length > 0;
            this.compNoteIndicatorDot.style.display = hasNote ? 'inline' : 'none';
          }
        }
      });
      this.shotDirectorNotesInput.addEventListener('change', async () => {
        const activeShot = getActiveTargetShot();
        if (activeShot) {
          this.pushHistory(`Editar nota del director en plano #${activeShot.id}`);
          activeShot.director_notes = this.shotDirectorNotesInput.value;
          this.setDirty(true);
          if (typeof this.saveProject === 'function') {
            await this.saveProject();
          }
          if (this.shotNotesSavedBadge) {
            this.shotNotesSavedBadge.style.display = 'inline';
            setTimeout(() => {
              if (this.shotNotesSavedBadge) this.shotNotesSavedBadge.style.display = 'none';
            }, 1500);
          }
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

    // Two-Way Interactive Editable In & Out Points for Inspector
    if (this.shotInDisplay && this.shotInDisplay.tagName === 'INPUT') {
      let inValOnFocus = '';
      let inHistoryPushed = false;

      this.shotInDisplay.addEventListener('focus', () => {
        inValOnFocus = this.shotInDisplay.value;
        inHistoryPushed = false;
        this.shotInDisplay.select();
      });

      const commitIn = () => {
        const activeShot = getActiveTargetShot();
        if (!activeShot) return;
        const parsed = parseTimeToSeconds(this.shotInDisplay.value, this.fps);
        if (Math.abs(parsed - activeShot.start_time) > 0.0001) {
          if (!inHistoryPushed) {
            this.pushHistory(`Ajustar Punto IN Plano #${activeShot.id}`);
            inHistoryPushed = true;
          }
          this.applyShotInPoint(activeShot.id, parsed, false);
        }
        this.shotInDisplay.value = secondsToSMPTE(activeShot.start_time, this.fps);
      };

      this.shotInDisplay.addEventListener('change', commitIn);
      this.shotInDisplay.addEventListener('blur', () => {
        commitIn();
        inHistoryPushed = false;
      });

      this.shotInDisplay.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitIn();
          this.shotInDisplay.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          const activeShot = getActiveTargetShot();
          if (activeShot) {
            this.shotInDisplay.value = inValOnFocus || secondsToSMPTE(activeShot.start_time, this.fps);
          }
          this.shotInDisplay.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const activeShot = getActiveTargetShot();
          if (!activeShot) return;
          const step = e.shiftKey ? 1.0 : (1.0 / this.fps);
          const delta = e.key === 'ArrowUp' ? step : -step;
          const currentSecs = parseTimeToSeconds(this.shotInDisplay.value, this.fps);
          if (!inHistoryPushed) {
            this.pushHistory(`Ajustar Punto IN Plano #${activeShot.id}`);
            inHistoryPushed = true;
          }
          this.applyShotInPoint(activeShot.id, currentSecs + delta, false);
          this.shotInDisplay.value = secondsToSMPTE(activeShot.start_time, this.fps);
          this.shotInDisplay.select();
        }
      });

      this.shotInDisplay.addEventListener('wheel', (e) => {
        if (document.activeElement === this.shotInDisplay) {
          e.preventDefault();
          const activeShot = getActiveTargetShot();
          if (!activeShot) return;
          const step = e.shiftKey ? 1.0 : (1.0 / this.fps);
          const delta = e.deltaY < 0 ? step : -step;
          const currentSecs = parseTimeToSeconds(this.shotInDisplay.value, this.fps);
          if (!inHistoryPushed) {
            this.pushHistory(`Ajustar Punto IN Plano #${activeShot.id}`);
            inHistoryPushed = true;
          }
          this.applyShotInPoint(activeShot.id, currentSecs + delta, false);
          this.shotInDisplay.value = secondsToSMPTE(activeShot.start_time, this.fps);
        }
      }, { passive: false });
    }

    if (this.shotOutDisplay && this.shotOutDisplay.tagName === 'INPUT') {
      let outValOnFocus = '';
      let outHistoryPushed = false;

      this.shotOutDisplay.addEventListener('focus', () => {
        outValOnFocus = this.shotOutDisplay.value;
        outHistoryPushed = false;
        this.shotOutDisplay.select();
      });

      const commitOut = () => {
        const activeShot = getActiveTargetShot();
        if (!activeShot) return;
        const parsed = parseTimeToSeconds(this.shotOutDisplay.value, this.fps);
        if (Math.abs(parsed - activeShot.end_time) > 0.0001) {
          if (!outHistoryPushed) {
            this.pushHistory(`Ajustar Punto OUT Plano #${activeShot.id}`);
            outHistoryPushed = true;
          }
          this.applyShotOutPoint(activeShot.id, parsed, false);
        }
        this.shotOutDisplay.value = secondsToSMPTE(activeShot.end_time, this.fps);
      };

      this.shotOutDisplay.addEventListener('change', commitOut);
      this.shotOutDisplay.addEventListener('blur', () => {
        commitOut();
        outHistoryPushed = false;
      });

      this.shotOutDisplay.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitOut();
          this.shotOutDisplay.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          const activeShot = getActiveTargetShot();
          if (activeShot) {
            this.shotOutDisplay.value = outValOnFocus || secondsToSMPTE(activeShot.end_time, this.fps);
          }
          this.shotOutDisplay.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.preventDefault();
          const activeShot = getActiveTargetShot();
          if (!activeShot) return;
          const step = e.shiftKey ? 1.0 : (1.0 / this.fps);
          const delta = e.key === 'ArrowUp' ? step : -step;
          const currentSecs = parseTimeToSeconds(this.shotOutDisplay.value, this.fps);
          if (!outHistoryPushed) {
            this.pushHistory(`Ajustar Punto OUT Plano #${activeShot.id}`);
            outHistoryPushed = true;
          }
          this.applyShotOutPoint(activeShot.id, currentSecs + delta, false);
          this.shotOutDisplay.value = secondsToSMPTE(activeShot.end_time, this.fps);
          this.shotOutDisplay.select();
        }
      });

      this.shotOutDisplay.addEventListener('wheel', (e) => {
        if (document.activeElement === this.shotOutDisplay) {
          e.preventDefault();
          const activeShot = getActiveTargetShot();
          if (!activeShot) return;
          const step = e.shiftKey ? 1.0 : (1.0 / this.fps);
          const delta = e.deltaY < 0 ? step : -step;
          const currentSecs = parseTimeToSeconds(this.shotOutDisplay.value, this.fps);
          if (!outHistoryPushed) {
            this.pushHistory(`Ajustar Punto OUT Plano #${activeShot.id}`);
            outHistoryPushed = true;
          }
          this.applyShotOutPoint(activeShot.id, currentSecs + delta, false);
          this.shotOutDisplay.value = secondsToSMPTE(activeShot.end_time, this.fps);
        }
      }, { passive: false });
    }

    // Add Blank Shot Buttons (+ Nuevo Plano)
    const btnAddShot = document.getElementById('btn-add-shot');
    if (btnAddShot) {
      btnAddShot.addEventListener('click', () => {
        this.addBlankShot();
      });
    }
    const btnAddShotMini = document.getElementById('btn-add-shot-mini');
    if (btnAddShotMini) {
      btnAddShotMini.addEventListener('click', (e) => {
        e.stopPropagation();
        this.addBlankShot();
      });
    }

    // Dedicated Keyframe Generation Request Handler (Start vs End, with Refinement support)
    const handleKeyframeRequest = async (target, btnElement, isRefinement = false) => {
      const activeShot = getActiveTargetShot();
      if (!activeShot) return;

      if (activeShot.director_status === 'approved' || activeShot.is_locked) {
        this.showQueueToast(`🔒 Plano ${activeShot.id} fijado y validado. Desbloquéalo primero para generar cambios.`, false);
        return;
      }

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
          this.closeCharacterModal();
          this.closeNewProjectModal();
          this.closeMediaSettingsModal();
          this.closePreviewVersionsModal();
          this.closeShortcutsModal();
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

    // Modal Navigation Tabs
    const tabBtnLib = document.getElementById('tab-btn-char-library');
    if (tabBtnLib) {
      tabBtnLib.addEventListener('click', () => this.switchCharacterModalTab('library'));
    }
    const tabBtnCustom = document.getElementById('tab-btn-char-custom');
    if (tabBtnCustom) {
      tabBtnCustom.addEventListener('click', () => this.switchCharacterModalTab('custom'));
    }
    const btnSwitchCustom = document.getElementById('btn-switch-to-custom-char');
    if (btnSwitchCustom) {
      btnSwitchCustom.addEventListener('click', () => this.switchCharacterModalTab('custom'));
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

  switchCharacterModalTab(tabName) {
    if (typeof document === 'undefined') return;
    this.currentActiveCharModalTab = tabName;

    const btnLib = document.getElementById('tab-btn-char-library');
    const btnCustom = document.getElementById('tab-btn-char-custom');
    const paneLib = document.getElementById('char-pane-library');
    const paneCustom = document.getElementById('char-pane-custom');
    const btnSwitchCustom = document.getElementById('btn-switch-to-custom-char');
    const btnSave = document.getElementById('btn-save-char');

    if (tabName === 'library') {
      if (btnLib) btnLib.classList.add('active');
      if (btnCustom) btnCustom.classList.remove('active');
      if (paneLib) paneLib.classList.add('active');
      if (paneCustom) paneCustom.classList.remove('active');
      if (btnSwitchCustom) btnSwitchCustom.style.display = 'inline-block';
      if (btnSave) btnSave.style.display = 'none';
      this.renderCharacterLibraryGrid();
    } else {
      if (btnLib) btnLib.classList.remove('active');
      if (btnCustom) btnCustom.classList.add('active');
      if (paneLib) paneLib.classList.remove('active');
      if (paneCustom) paneCustom.classList.add('active');
      if (btnSwitchCustom) btnSwitchCustom.style.display = 'none';
      if (btnSave) btnSave.style.display = 'inline-block';
      const nameInput = document.getElementById('char-name-input');
      if (nameInput) nameInput.focus();
    }
  }

  renderCharacterLibraryGrid() {
    if (typeof document === 'undefined') return;
    const grid = document.getElementById('char-library-grid');
    if (!grid) return;

    grid.innerHTML = '';

    const library = (window.castManager && typeof window.castManager.getLibrary === 'function')
      ? window.castManager.getLibrary()
      : {};

    const libChars = Object.values(library || {});

    if (libChars.length === 0) {
      grid.innerHTML = `
        <div class="char-library-empty">
          <div style="font-size: 28px; margin-bottom: 8px;">🎭</div>
          <div style="font-weight: 600; color: var(--text-primary); margin-bottom: 4px;">Galería compartida vacía</div>
          <div style="font-size: 12px; color: var(--text-muted); max-width: 320px; line-height: 1.4;">
            No hay personajes guardados aún. Cambia a la pestaña <strong>"✨ Definir Personaje"</strong> para crear el primero y guardarlo en la biblioteca global.
          </div>
        </div>
      `;
      return;
    }

    for (const char of libChars) {
      const card = document.createElement('div');
      card.className = 'char-lib-card';
      const color = char.color || '#00f0ff';
      card.style.borderLeft = `3px solid ${color}`;

      // Header row with avatar and basic info
      const cardHeader = document.createElement('div');
      cardHeader.className = 'char-lib-header';

      // Avatar thumb
      const avatarWrap = document.createElement('div');
      avatarWrap.className = 'char-lib-avatar-thumb';
      avatarWrap.style.borderColor = color;

      const avatarPath = char.avatar || char.character_sheet || '';
      if (avatarPath) {
        const img = document.createElement('img');
        img.className = 'char-lib-avatar-img';
        img.src = toMedia(avatarPath);
        img.alt = char.name;
        avatarWrap.appendChild(img);
        avatarWrap.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openImagePreviewModal(avatarPath, `Avatar: ${char.name}`);
        });
      } else {
        const fb = document.createElement('span');
        fb.className = 'char-avatar-fallback';
        fb.textContent = (char.name || 'P')[0].toUpperCase();
        fb.style.color = color;
        avatarWrap.appendChild(fb);
      }
      cardHeader.appendChild(avatarWrap);

      // Info
      const infoWrap = document.createElement('div');
      infoWrap.className = 'char-lib-info';

      const nameRow = document.createElement('div');
      nameRow.className = 'char-lib-name-row';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'char-lib-name';
      nameSpan.textContent = char.name;
      nameRow.appendChild(nameSpan);

      const tagSpan = document.createElement('span');
      tagSpan.className = 'cast-tag';
      tagSpan.textContent = char.tag || 'REPARTO';
      tagSpan.style.color = color;
      tagSpan.style.background = `${color}22`;
      nameRow.appendChild(tagSpan);
      infoWrap.appendChild(nameRow);

      const roleSpan = document.createElement('div');
      roleSpan.className = 'char-lib-role';
      roleSpan.textContent = char.role || 'Personaje del proyecto';
      infoWrap.appendChild(roleSpan);

      cardHeader.appendChild(infoWrap);
      card.appendChild(cardHeader);

      // Footer action
      const cardFooter = document.createElement('div');
      cardFooter.className = 'char-lib-footer';

      const inProject = window.castManager && window.castManager.hasCharacter(char.name);

      if (inProject) {
        const badge = document.createElement('span');
        badge.className = 'char-already-added-badge';
        badge.innerHTML = '✓ En el proyecto';
        cardFooter.appendChild(badge);
      } else {
        const btnImport = document.createElement('button');
        btnImport.type = 'button';
        btnImport.className = 'btn-primary btn-char-import';
        btnImport.innerHTML = '+ Añadir al Proyecto';
        btnImport.addEventListener('click', (e) => {
          e.stopPropagation();
          if (window.castManager && typeof window.castManager.importFromLibrary === 'function') {
            window.castManager.importFromLibrary(char.name);
            this.setDirty(true);
            this.renderCastInspector();
            if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
              window.timelineEngine.renderTrackSubtitles();
            }
            this.refreshVoiceInspector();
            if (this.currentShot) {
              this.renderReferenceImages(this.currentShot);
            }
            this.broadcastState();
            this.renderCharacterLibraryGrid();
          }
        });
        cardFooter.appendChild(btnImport);
      }

      card.appendChild(cardFooter);
      grid.appendChild(card);
    }
  }

  openCharacterModal(charName = null) {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById('character-modal');
    if (!modal) return;

    const nav = document.getElementById('char-modal-nav');
    const titleElem = document.getElementById('character-modal-title');
    const origIdInput = document.getElementById('char-orig-id');
    const nameInput = document.getElementById('char-name-input');
    const tagInput = document.getElementById('char-tag-input');
    const roleInput = document.getElementById('char-role-input');
    const colorInput = document.getElementById('char-color-input');
    const sheetInput = document.getElementById('char-sheet-input');
    const avatarInput = document.getElementById('char-avatar-input');
    const singerInput = document.getElementById('char-singer-input');
    const saveToLibInput = document.getElementById('char-save-to-library-input');

    const sheetImg = document.getElementById('char-sheet-preview-img');
    const sheetPh = document.getElementById('char-sheet-placeholder');
    const avatarImg = document.getElementById('char-avatar-preview-img');
    const avatarPh = document.getElementById('char-avatar-placeholder');

    const char = (charName && window.castManager) ? window.castManager.getCharacter(charName) : null;

    if (char) {
      if (nav) nav.style.display = 'none';
      if (titleElem) titleElem.textContent = `Editar Personaje: ${char.name}`;
      if (origIdInput) origIdInput.value = char.name;
      if (nameInput) nameInput.value = char.name || '';
      if (tagInput) tagInput.value = char.tag || '';
      if (roleInput) roleInput.value = char.role || '';
      if (colorInput) colorInput.value = char.color || '#00f0ff';
      if (sheetInput) sheetInput.value = char.character_sheet || '';
      if (avatarInput) avatarInput.value = char.avatar || char.native_sheet || '';
      if (singerInput) singerInput.checked = Boolean(char.is_singer);
      if (saveToLibInput) saveToLibInput.checked = true;
      this.switchCharacterModalTab('custom');
    } else {
      if (nav) nav.style.display = 'flex';
      if (titleElem) titleElem.textContent = 'Gestión de Personajes (Reparto)';
      if (origIdInput) origIdInput.value = '';
      if (nameInput) nameInput.value = '';
      if (tagInput) tagInput.value = '';
      if (roleInput) roleInput.value = '';
      if (colorInput) colorInput.value = '#00f0ff';
      if (sheetInput) sheetInput.value = '';
      if (avatarInput) avatarInput.value = '';
      if (singerInput) singerInput.checked = true; // Default new character to singer
      if (saveToLibInput) saveToLibInput.checked = true;

      // Always reload latest shared library from disk if available
      if (window.electronAPI && typeof window.electronAPI.getCastLibrary === 'function' && window.castManager) {
        window.electronAPI.getCastLibrary().then(lib => {
          if (lib && window.castManager) {
            window.castManager.loadLibrary(lib);
            this.renderCharacterLibraryGrid();
          }
        }).catch(() => {});
      }

      this.switchCharacterModalTab('library');
    }

    this.updateModalAssetPreview(sheetInput ? sheetInput.value : '', sheetImg, sheetPh);
    this.updateModalAssetPreview(avatarInput ? avatarInput.value : '', avatarImg, avatarPh);

    modal.style.display = 'flex';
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
    const is_singer = document.getElementById('char-singer-input') ? document.getElementById('char-singer-input').checked : false;

    const charData = {
      name,
      tag: tag || (role ? role.split(/[\s·,]+/)[0].toUpperCase() : 'REPARTO'),
      role: role || 'Personaje',
      color,
      is_singer,
      character_sheet,
      avatar
    };

    if (origId && window.castManager.hasCharacter(origId)) {
      window.castManager.updateCharacter(origId, charData);
    } else {
      window.castManager.addCharacter(name, charData);
    }

    // Save to global shared library if checkbox is checked
    const saveToLib = document.getElementById('char-save-to-library-input');
    if (saveToLib && saveToLib.checked) {
      if (typeof window.castManager.saveToLibrary === 'function') {
        window.castManager.saveToLibrary(charData);
      }
      if (window.electronAPI && typeof window.electronAPI.saveToCastLibrary === 'function') {
        window.electronAPI.saveToCastLibrary(charData).catch(err => console.warn('Could not persist to cast library:', err));
      }
    }

    this.closeCharacterModal();
    this.setDirty(true);
    this.renderCastInspector();
    if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
      window.timelineEngine.renderTrackSubtitles();
    }
    this.refreshVoiceInspector();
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
          if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
            window.timelineEngine.renderTrackSubtitles();
          }
          this.refreshVoiceInspector();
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

      // 1.5 Voice Track Toggle Checkbox (Pista de voz)
      const singerRow = document.createElement('div');
      singerRow.className = 'cast-singer-row';

      const singerLabel = document.createElement('label');
      singerLabel.className = 'cast-singer-label';
      singerLabel.title = `Marcar si ${char.name} tiene pista de voz en este proyecto para generar su carril`;

      const chkSinger = document.createElement('input');
      chkSinger.type = 'checkbox';
      chkSinger.className = 'cast-singer-checkbox';
      chkSinger.checked = Boolean(char.is_singer);

      chkSinger.addEventListener('change', (e) => {
        e.stopPropagation();
        const isSinger = chkSinger.checked;
        char.is_singer = isSinger;
        window.castManager.updateCharacter(char.name, { is_singer: isSinger });
        this.setDirty(true);
        if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
          window.timelineEngine.renderTrackSubtitles();
        }
        this.refreshVoiceInspector();
        this.showHistoryToast(isSinger ? `🎤 ${char.name} añadido a pista de voces` : `🎤 ${char.name} quitado de pista de voces`);
        this.broadcastState();
      });

      const singerText = document.createElement('span');
      singerText.className = 'cast-singer-text';
      singerText.innerHTML = `🎤 <strong>Pista de voz</strong>`;

      singerLabel.appendChild(chkSinger);
      singerLabel.appendChild(singerText);
      singerRow.appendChild(singerLabel);
      card.appendChild(singerRow);

      // 2. Role
      if (char.role) {
        const roleElem = document.createElement('div');
        roleElem.className = 'cast-role';
        roleElem.textContent = char.role;
        card.appendChild(roleElem);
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

      // 4. Retrato / Avatar Bar
      const avatarBar = document.createElement('div');
      avatarBar.className = 'cast-sheet-bar cast-avatar-bar';

      const avatarThumbWrap = document.createElement('div');
      avatarThumbWrap.className = 'cast-sheet-thumb-wrap cast-avatar-thumb-wrap';
      avatarThumbWrap.title = char.avatar ? 'Clic para ampliar avatar en lightbox' : 'Sin avatar asignado';

      if (char.avatar) {
        const avImg = document.createElement('img');
        avImg.className = 'cast-sheet-thumb-img';
        avImg.src = toMedia(char.avatar);
        avImg.alt = `Avatar ${char.name}`;
        avatarThumbWrap.appendChild(avImg);

        const zoomIcon = document.createElement('span');
        zoomIcon.className = 'ref-zoom-icon';
        zoomIcon.textContent = '🔍';
        avatarThumbWrap.appendChild(zoomIcon);

        avatarThumbWrap.addEventListener('click', () => {
          this.openImagePreviewModal(char.avatar, `Avatar: ${char.name}`);
        });
      } else {
        const emptyAv = document.createElement('div');
        emptyAv.className = 'cast-sheet-thumb-empty';
        emptyAv.textContent = 'Sin Avatar';
        avatarThumbWrap.appendChild(emptyAv);
      }

      const avMeta = document.createElement('div');
      avMeta.className = 'cast-sheet-meta';
      const avLabel = document.createElement('span');
      avLabel.className = 'cast-sheet-label';
      avLabel.textContent = 'Retrato / Avatar:';
      avMeta.appendChild(avLabel);

      const avFilename = document.createElement('span');
      avFilename.className = 'cast-sheet-filename';
      if (char.avatar) {
        const baseName = char.avatar.split(/[\\/]/).pop();
        avFilename.textContent = baseName;
        avFilename.title = char.avatar;
      } else {
        avFilename.textContent = '(Ninguno asignado)';
        avFilename.style.color = 'var(--text-muted)';
      }
      avMeta.appendChild(avFilename);

      const btnPickAvatar = document.createElement('button');
      btnPickAvatar.type = 'button';
      btnPickAvatar.className = 'btn-cast-sheet-pick btn-cast-avatar-pick';
      btnPickAvatar.textContent = char.avatar ? '🖼️ Cambiar Avatar' : '+ Asignar Avatar';
      btnPickAvatar.title = `Seleccionar archivo de avatar / retrato para ${char.name}`;
      btnPickAvatar.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog({
            title: `Seleccionar Avatar / Retrato para ${char.name}`
          });
          if (!res.canceled && res.filePath) {
            char.avatar = res.filePath;
            window.castManager.updateCharacter(char.name, { avatar: res.filePath });
            this.setDirty(true);
            this.renderCastInspector();
            if (this.currentShot) {
              this.renderReferenceImages(this.currentShot);
            }
            this.broadcastState();
          }
        }
      });

      avatarBar.appendChild(avatarThumbWrap);
      avatarBar.appendChild(avMeta);
      avatarBar.appendChild(btnPickAvatar);
      card.appendChild(avatarBar);

      roster.appendChild(card);
    }
  }

  // ==========================================================================
  // Project Media Wizard & Settings Manager
  // ==========================================================================

  bindMediaWizardEvents() {
    // 1. New Project Modal Elements
    this.modalNewProject = document.getElementById('modal-new-project');
    this.btnCloseNewProjModal = document.getElementById('btn-close-new-proj-modal');
    this.btnCancelNewProj = document.getElementById('btn-cancel-new-proj');
    this.btnConfirmNewProj = document.getElementById('btn-confirm-new-proj');
    this.newProjName = document.getElementById('new-proj-name');
    this.newProjAudio = document.getElementById('new-proj-audio');
    this.btnBrowseNewAudio = document.getElementById('btn-browse-new-audio');
    this.newAudioStatus = document.getElementById('new-audio-status');
    this.newProjScore = document.getElementById('new-proj-score');
    this.btnBrowseNewScore = document.getElementById('btn-browse-new-score');
    this.newScoreStatus = document.getElementById('new-score-status');
    this.newProjVideo = document.getElementById('new-proj-video');
    this.btnBrowseNewVideo = document.getElementById('btn-browse-new-video');
    this.newVideoStatus = document.getElementById('new-video-status');
    this.newProjBpm = document.getElementById('new-proj-bpm');
    this.newProjFps = document.getElementById('new-proj-fps');
    this.newProjDuration = document.getElementById('new-proj-duration');
    this.newProjAutoShots = document.getElementById('new-proj-auto-shots');

    // 2. Project Media Settings Modal Elements
    this.modalProjectMedia = document.getElementById('modal-project-media');
    this.btnProjectMediaSettings = document.getElementById('btn-project-media-settings');
    this.btnCloseMediaModal = document.getElementById('btn-close-media-modal');
    this.btnCancelMediaModal = document.getElementById('btn-cancel-media-modal');
    this.btnApplyMediaModal = document.getElementById('btn-apply-media-modal');
    this.curMediaAudio = document.getElementById('cur-media-audio');
    this.btnBrowseCurAudio = document.getElementById('btn-browse-cur-audio');
    this.curAudioStatus = document.getElementById('cur-audio-status');
    this.curMediaScore = document.getElementById('cur-media-score');
    this.btnBrowseCurScore = document.getElementById('btn-browse-cur-score');
    this.curScoreStatus = document.getElementById('cur-score-status');
    this.curMediaVideo = document.getElementById('cur-media-video');
    this.btnBrowseCurVideo = document.getElementById('btn-browse-cur-video');
    this.curMediaBpm = document.getElementById('cur-media-bpm');
    this.curMediaFps = document.getElementById('cur-media-fps');
    this.curMediaDuration = document.getElementById('cur-media-duration');

    // --- New Project Modal Event Listeners ---
    if (this.btnCloseNewProjModal) {
      this.btnCloseNewProjModal.addEventListener('click', () => this.closeNewProjectModal());
    }
    if (this.btnCancelNewProj) {
      this.btnCancelNewProj.addEventListener('click', () => this.closeNewProjectModal());
    }
    if (this.modalNewProject) {
      this.modalNewProject.addEventListener('click', (e) => {
        if (e.target === this.modalNewProject) this.closeNewProjectModal();
      });
    }

    if (this.btnBrowseNewAudio) {
      this.btnBrowseNewAudio.addEventListener('click', () => {
        this.pickAudioFile(this.newProjAudio, this.newAudioStatus, this.newProjDuration);
      });
    }
    if (this.newProjAudio) {
      this.newProjAudio.addEventListener('change', () => {
        const val = this.newProjAudio.value.trim();
        if (val) this.inspectAudioFile(val, this.newAudioStatus, this.newProjDuration);
      });
    }

    if (this.btnBrowseNewScore) {
      this.btnBrowseNewScore.addEventListener('click', () => {
        this.pickScoreFile(this.newProjScore, this.newScoreStatus, this.newProjBpm, () => Number(this.newProjDuration ? this.newProjDuration.value : 270.52) || 270.52);
      });
    }
    if (this.newProjScore) {
      this.newProjScore.addEventListener('change', () => {
        const val = this.newProjScore.value.trim();
        if (val) this.inspectScoreFile(val, this.newScoreStatus, this.newProjBpm, () => Number(this.newProjDuration ? this.newProjDuration.value : 270.52) || 270.52);
      });
    }

    if (this.btnBrowseNewVideo) {
      this.btnBrowseNewVideo.addEventListener('click', () => {
        this.pickVideoFile(this.newProjVideo, this.newVideoStatus);
      });
    }

    if (this.btnConfirmNewProj) {
      this.btnConfirmNewProj.addEventListener('click', () => {
        this.confirmCreateNewProject();
      });
    }

    // --- Project Media Settings Modal Event Listeners ---
    if (this.btnProjectMediaSettings) {
      this.btnProjectMediaSettings.addEventListener('click', () => {
        this.closeProjectMenu();
        this.openMediaSettingsModal();
      });
    }
    if (this.btnCloseMediaModal) {
      this.btnCloseMediaModal.addEventListener('click', () => this.closeMediaSettingsModal());
    }
    if (this.btnCancelMediaModal) {
      this.btnCancelMediaModal.addEventListener('click', () => this.closeMediaSettingsModal());
    }
    if (this.modalProjectMedia) {
      this.modalProjectMedia.addEventListener('click', (e) => {
        if (e.target === this.modalProjectMedia) this.closeMediaSettingsModal();
      });
    }

    // --- Shortcuts Reference Modal Event Listeners ---
    this.modalShortcuts = document.getElementById('modal-shortcuts');
    this.btnProjectShortcuts = document.getElementById('btn-project-shortcuts');
    this.btnShortcutsHeader = document.getElementById('btn-shortcuts-header');
    this.btnCloseShortcutsModal = document.getElementById('btn-close-shortcuts-modal');
    this.btnCancelShortcutsModal = document.getElementById('btn-cancel-shortcuts-modal');

    if (this.btnProjectShortcuts) {
      this.btnProjectShortcuts.addEventListener('click', () => {
        this.closeProjectMenu();
        this.openShortcutsModal();
      });
    }
    if (this.btnShortcutsHeader) {
      this.btnShortcutsHeader.addEventListener('click', () => {
        this.openShortcutsModal();
      });
    }
    if (this.btnCloseShortcutsModal) {
      this.btnCloseShortcutsModal.addEventListener('click', () => this.closeShortcutsModal());
    }
    if (this.btnCancelShortcutsModal) {
      this.btnCancelShortcutsModal.addEventListener('click', () => this.closeShortcutsModal());
    }
    if (this.modalShortcuts) {
      this.modalShortcuts.addEventListener('click', (e) => {
        if (e.target === this.modalShortcuts) this.closeShortcutsModal();
      });
    }

    if (this.btnBrowseCurAudio) {
      this.btnBrowseCurAudio.addEventListener('click', () => {
        this.pickAudioFile(this.curMediaAudio, this.curAudioStatus, this.curMediaDuration);
      });
    }
    if (this.btnBrowseCurScore) {
      this.btnBrowseCurScore.addEventListener('click', () => {
        this.pickScoreFile(this.curMediaScore, this.curScoreStatus, this.curMediaBpm, () => Number(this.curMediaDuration ? this.curMediaDuration.value : this.totalDuration) || this.totalDuration);
      });
    }
    if (this.btnBrowseCurVideo) {
      this.btnBrowseCurVideo.addEventListener('click', () => {
        this.pickVideoFile(this.curMediaVideo, null);
      });
    }

    if (this.btnApplyMediaModal) {
      this.btnApplyMediaModal.addEventListener('click', () => {
        this.applyProjectMediaSettings();
      });
    }
  }

  openNewProjectModal() {
    if (!this.modalNewProject) return;
    this._pendingParsedScore = null;
    if (this.newProjName) this.newProjName.value = 'Nuevo Proyecto Musical';
    if (this.newProjAudio) this.newProjAudio.value = '';
    if (this.newAudioStatus) {
      this.newAudioStatus.className = 'media-hint-badge hint-idle';
      this.newAudioStatus.textContent = 'Selecciona un audio para calibrar la duración total automáticamente.';
    }
    if (this.newProjScore) this.newProjScore.value = '';
    if (this.newScoreStatus) {
      this.newScoreStatus.className = 'media-hint-badge hint-idle';
      this.newScoreStatus.textContent = 'Detecta tempo (BPM), compases y secciones musicales directamente del ABC.';
    }
    if (this.newProjVideo) this.newProjVideo.value = '';
    if (this.newVideoStatus) {
      this.newVideoStatus.className = 'media-hint-badge hint-idle';
      this.newVideoStatus.textContent = 'Opcional: Si dispones de un animatic borrador para sincronía visual.';
    }
    if (this.newProjBpm) this.newProjBpm.value = '93';
    if (this.newProjFps) this.newProjFps.value = '30';
    if (this.newProjDuration) this.newProjDuration.value = '60.0';
    if (this.newProjAutoShots) this.newProjAutoShots.checked = true;

    this.modalNewProject.style.display = 'flex';
    if (this.newProjName) this.newProjName.focus();
  }

  closeNewProjectModal() {
    if (this.modalNewProject) this.modalNewProject.style.display = 'none';
  }

  openMediaSettingsModal() {
    if (!this.modalProjectMedia) return;
    this._pendingMediaParsedScore = null;
    const curAudio = (this.media && (this.media.audio_master || this.media.audioMaster)) || '';
    const curScore = (this.media && (this.media.score_abc || this.media.scoreAbc)) || '';
    const curVideo = (this.media && (this.media.video_preview || this.media.videoPreview)) || '';

    if (this.curMediaAudio) this.curMediaAudio.value = curAudio;
    if (this.curAudioStatus) {
      if (curAudio) {
        this.curAudioStatus.className = 'media-hint-badge badge-detected badge-cian';
        this.curAudioStatus.textContent = `✓ Audio vinculado (${this.totalDuration.toFixed(2)}s)`;
      } else {
        this.curAudioStatus.className = 'media-hint-badge hint-idle';
        this.curAudioStatus.textContent = 'Sin audio maestro vinculado.';
      }
    }

    if (this.curMediaScore) this.curMediaScore.value = curScore;
    if (this.curScoreStatus) {
      if (curScore) {
        this.curScoreStatus.className = 'media-hint-badge badge-detected badge-purple';
        this.curScoreStatus.textContent = `✓ Partitura ABC vinculada (${this.bpm} BPM)`;
      } else {
        this.curScoreStatus.className = 'media-hint-badge hint-idle';
        this.curScoreStatus.textContent = 'Sin partitura ABC vinculada.';
      }
    }

    if (this.curMediaVideo) this.curMediaVideo.value = curVideo;
    if (this.curMediaBpm) this.curMediaBpm.value = this.bpm;
    if (this.curMediaFps) this.curMediaFps.value = this.fps;
    if (this.curMediaDuration) this.curMediaDuration.value = this.totalDuration.toFixed(2);

    this.modalProjectMedia.style.display = 'flex';
  }

  closeMediaSettingsModal() {
    if (this.modalProjectMedia) this.modalProjectMedia.style.display = 'none';
  }

  openShortcutsModal() {
    if (this.modalShortcuts) {
      this.modalShortcuts.style.display = 'flex';
    }
  }

  closeShortcutsModal() {
    if (this.modalShortcuts) {
      this.modalShortcuts.style.display = 'none';
    }
  }

  async pickAudioFile(targetInput, statusEl, durationInput) {
    if (!window.electronAPI || typeof window.electronAPI.openAudioDialog !== 'function') return;
    const res = await window.electronAPI.openAudioDialog();
    if (res && !res.canceled && res.filePath) {
      if (targetInput) targetInput.value = res.filePath;
      await this.inspectAudioFile(res.filePath, statusEl, durationInput);
    }
  }

  async inspectAudioFile(filePath, statusEl, durationInput) {
    if (!filePath || !window.electronAPI) return;
    try {
      const mediaUrl = window.electronAPI.toMediaUrl(filePath);
      const testAudio = new Audio();
      testAudio.preload = 'metadata';
      testAudio.src = mediaUrl;

      const onLoaded = () => {
        cleanup();
        const dur = testAudio.duration;
        if (dur && isFinite(dur) && dur > 0) {
          if (durationInput) durationInput.value = dur.toFixed(2);
          if (statusEl) {
            const m = Math.floor(dur / 60);
            const s = Math.floor(dur % 60);
            const ms = Math.floor((dur % 1) * 100);
            statusEl.className = 'media-hint-badge badge-detected badge-cian';
            statusEl.textContent = `✓ Audio detectado: ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')} (${dur.toFixed(2)}s)`;
          }
        }
      };

      const onError = () => {
        cleanup();
        if (statusEl) {
          statusEl.className = 'media-hint-badge badge-warn';
          statusEl.textContent = '⚠️ Audio seleccionado. No se pudo precargar la duración automáticamente.';
        }
      };

      const cleanup = () => {
        testAudio.removeEventListener('loadedmetadata', onLoaded);
        testAudio.removeEventListener('error', onError);
      };

      testAudio.addEventListener('loadedmetadata', onLoaded);
      testAudio.addEventListener('error', onError);
      testAudio.load();
    } catch (err) {
      console.warn('[Player] Error probing audio file:', err);
    }
  }

  async pickScoreFile(targetInput, statusEl, bpmInput, getDurationFn) {
    if (!window.electronAPI || typeof window.electronAPI.openScoreDialog !== 'function') return;
    const res = await window.electronAPI.openScoreDialog();
    if (res && !res.canceled && res.filePath) {
      if (targetInput) targetInput.value = res.filePath;
      await this.inspectScoreFile(res.filePath, statusEl, bpmInput, getDurationFn);
    }
  }

  async inspectScoreFile(filePath, statusEl, bpmInput, getDurationFn) {
    if (!filePath || !window.electronAPI || typeof window.electronAPI.readFileText !== 'function') return;
    try {
      const fileRes = await window.electronAPI.readFileText(filePath);
      if (fileRes && fileRes.content && window.ScoreParser && typeof window.ScoreParser.parseABC === 'function') {
        const dur = (getDurationFn && typeof getDurationFn === 'function') ? getDurationFn() : 270.52;
        const parsed = window.ScoreParser.parseABC(fileRes.content, { maxDuration: dur });
        this._pendingParsedScore = parsed;
        if (parsed.bpm && bpmInput) {
          bpmInput.value = parsed.bpm;
        }
        if (statusEl) {
          const secCount = (parsed.sections && parsed.sections.length) || 0;
          const barCount = parsed.total_bars || (parsed.bars && parsed.bars.length) || 0;
          statusEl.className = 'media-hint-badge badge-detected badge-purple';
          statusEl.textContent = `✓ Partitura: ${parsed.bpm} BPM · ${parsed.time_signature || '4/4'} · ${secCount} Secciones (${barCount} compases)`;
        }
      }
    } catch (err) {
      console.warn('[Player] Error reading score file:', err);
      if (statusEl) {
        statusEl.className = 'media-hint-badge badge-warn';
        statusEl.textContent = '⚠️ Error al leer el archivo de partitura.';
      }
    }
  }

  async pickVideoFile(targetInput, statusEl) {
    if (!window.electronAPI || typeof window.electronAPI.openVideoDialog !== 'function') return;
    const res = await window.electronAPI.openVideoDialog();
    if (res && !res.canceled && res.filePath) {
      if (targetInput) targetInput.value = res.filePath;
      if (statusEl) {
        statusEl.className = 'media-hint-badge badge-detected badge-cian';
        statusEl.textContent = '✓ Animatic MP4 vinculado.';
      }
    }
  }

  async confirmCreateNewProject() {
    const name = (this.newProjName && this.newProjName.value.trim()) || 'Nuevo Proyecto Musical';
    const audio = (this.newProjAudio && this.newProjAudio.value.trim()) || '';
    const score = (this.newProjScore && this.newProjScore.value.trim()) || '';
    const video = (this.newProjVideo && this.newProjVideo.value.trim()) || '';
    const bpm = (this.newProjBpm && Number(this.newProjBpm.value)) || 93.0;
    const fps = (this.newProjFps && Number(this.newProjFps.value)) || 30.0;
    const duration = (this.newProjDuration && Number(this.newProjDuration.value)) || 60.0;
    const autoShots = (this.newProjAutoShots && this.newProjAutoShots.checked);

    let initialShots = [];
    if (autoShots && this._pendingParsedScore && Array.isArray(this._pendingParsedScore.sections) && this._pendingParsedScore.sections.length > 0) {
      initialShots = this._pendingParsedScore.sections.map((sec, idx) => {
        const sTime = Number((sec.start_time ?? (idx * (duration / this._pendingParsedScore.sections.length))).toFixed(3));
        const eTime = Number((sec.end_time ?? ((idx + 1) * (duration / this._pendingParsedScore.sections.length))).toFixed(3));
        const sName = sec.name || `Plano ${idx + 1}`;
        return {
          id: idx + 1,
          name: sName,
          title: `Plano ${String(idx + 1).padStart(2, '0')} — ${sName}`,
          start_time: sTime,
          end_time: eTime,
          duration: Number((eTime - sTime).toFixed(3)),
          section: (sec.name || 'SECCION').toUpperCase(),
          singer: 'duo',
          has_singing: false,
          image_path: '',
          prompt: `Escena musical para ${sName}.`,
          reference_images: [],
          cast: []
        };
      });
    } else {
      initialShots = [
        {
          id: 1,
          name: 'Plano Inicial',
          title: 'Plano 01 — Escena de Apertura',
          start_time: 0.0,
          end_time: duration,
          duration: duration,
          section: 'INTRO',
          singer: 'duo',
          has_singing: false,
          image_path: '',
          prompt: 'Plano cinematográfico de apertura.',
          reference_images: [],
          cast: []
        }
      ];
    }

    const newProjectData = {
      project_name: name,
      version: '1.0.0',
      currentTime: 0.0,
      smpte: '00:00:00:00',
      frame: 0,
      duration: duration,
      fps: fps,
      bpm: bpm,
      mode: 'MODE_A',
      playbackState: 'paused',
      currentBar: 1,
      activeShotId: 1,
      shots: initialShots,
      cast: {},
      media: {
        audio_master: audio,
        video_preview: video,
        score_abc: score,
        subtitles_ass: '',
        duration_seconds: duration,
        fps: fps,
        bpm: bpm
      },
      atmosphere: [
        {
          id: 'atm_1',
          start_time: 0.0,
          end_time: duration,
          state: 'ESTADO_01',
          color_temp: '5500K',
          prompt: 'Iluminación cinematográfica balanceada.'
        }
      ],
      subtitles: []
    };

    this.closeNewProjectModal();
    this.loadProject(newProjectData, null);

    if (this._pendingParsedScore && window.timelineEngine) {
      window.timelineEngine.scoreData = this._pendingParsedScore;
      if (typeof window.timelineEngine.render === 'function') {
        window.timelineEngine.render();
      }
    }

    this.setDirty(true);
    await this.saveProjectAs();
  }

  async applyProjectMediaSettings() {
    this.pushHistory('Actualizar medios del proyecto');
    this.media = this.media || {};

    const newAudio = (this.curMediaAudio && this.curMediaAudio.value.trim()) || '';
    const newScore = (this.curMediaScore && this.curMediaScore.value.trim()) || '';
    const newVideo = (this.curMediaVideo && this.curMediaVideo.value.trim()) || '';
    const newBpm = (this.curMediaBpm && Number(this.curMediaBpm.value)) || this.bpm;
    const newFps = (this.curMediaFps && Number(this.curMediaFps.value)) || this.fps;
    const newDuration = (this.curMediaDuration && Number(this.curMediaDuration.value)) || this.totalDuration;

    this.media.audio_master = newAudio;
    this.media.score_abc = newScore;
    this.media.video_preview = newVideo;
    this.media.duration_seconds = newDuration;
    this.media.bpm = newBpm;
    this.media.fps = newFps;

    this.bpm = newBpm;
    this.fps = newFps;
    this.frameDuration = 1.0 / this.fps;
    this.totalDuration = newDuration;
    this.totalFrames = Math.floor(this.totalDuration * this.fps + 0.0001);

    this.loadMediaSources();

    // If score path is set, asynchronously parse and update score track
    if (newScore && window.electronAPI && typeof window.electronAPI.readFileText === 'function') {
      try {
        const txtRes = await window.electronAPI.readFileText(newScore);
        if (txtRes && txtRes.content && window.ScoreParser && typeof window.ScoreParser.parseABC === 'function') {
          const parsed = window.ScoreParser.parseABC(txtRes.content, { maxDuration: this.totalDuration });
          if (parsed && window.timelineEngine) {
            window.timelineEngine.scoreData = parsed;
          }
        }
      } catch (err) {
        console.warn('[Player] Could not parse updated score:', err);
      }
    }

    if (window.timelineEngine) {
      window.timelineEngine.totalDuration = this.totalDuration;
      window.timelineEngine.fps = this.fps;
      window.timelineEngine.bpm = this.bpm;
      if (typeof window.timelineEngine.render === 'function') {
        window.timelineEngine.render();
      }
    }

    this.buildTimelineTrackShots();
    this.buildTimelineRulerTicks();
    this.updateUI(this.currentTime);

    this.closeMediaSettingsModal();
    this.setDirty(true);
    this.broadcastState();
  }

  // ==========================================================================
  // Video Preview Versions & Local Animatic Generator (FFmpeg without RunPod)
  // ==========================================================================

  bindPreviewVersionEvents() {
    // 1. Modal open/close triggers
    if (this.btnOpenPreviewManager) {
      this.btnOpenPreviewManager.addEventListener('click', () => this.openPreviewVersionsModal());
    }
    if (this.btnProjectPreviewVersions) {
      this.btnProjectPreviewVersions.addEventListener('click', () => {
        if (this.projectDropdownMenu) this.projectDropdownMenu.style.display = 'none';
        this.openPreviewVersionsModal();
      });
    }
    if (this.btnProjectGeneratePreview) {
      this.btnProjectGeneratePreview.addEventListener('click', () => {
        if (this.projectDropdownMenu) this.projectDropdownMenu.style.display = 'none';
        this.openPreviewVersionsModal(true);
      });
    }

    if (this.btnClosePreviewModal) {
      this.btnClosePreviewModal.addEventListener('click', () => this.closePreviewVersionsModal());
    }
    if (this.btnCancelPreviewModal) {
      this.btnCancelPreviewModal.addEventListener('click', () => this.closePreviewVersionsModal());
    }
    if (this.modalPreviewVersions) {
      this.modalPreviewVersions.addEventListener('click', (e) => {
        if (e.target === this.modalPreviewVersions) this.closePreviewVersionsModal();
      });
    }

    // 2. Quick Switcher in Header
    if (this.selectPreviewVersion) {
      this.selectPreviewVersion.addEventListener('change', () => {
        const targetPath = this.selectPreviewVersion.value;
        if (targetPath) {
          this.switchPreviewVersion(targetPath);
        }
      });
    }

    // 3. Refresh Versions Button in Modal
    if (this.btnRefreshPreviewList) {
      this.btnRefreshPreviewList.addEventListener('click', () => this.refreshPreviewVersions());
    }

    // 4. Start Local Generation Button
    if (this.btnStartGeneratePreview) {
      this.btnStartGeneratePreview.addEventListener('click', () => this.startLocalPreviewGeneration());
    }

    // 5. FFmpeg Progress Listener from Main Process
    if (window.electronAPI && typeof window.electronAPI.onPreviewProgress === 'function') {
      window.electronAPI.onPreviewProgress((data) => {
        this.handlePreviewProgress(data);
      });
    }
  }

  // ==========================================================================
  // Unified Monitor Source Selector (Option 1: Topbar NLE Pro)
  // ==========================================================================

  bindMonitorDropdownEvents() {
    if (this.btnMonitorMenu && this.monitorDropdownMenu) {
      this.btnMonitorMenu.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = this.monitorDropdownMenu.style.display === 'block';
        if (isOpen) {
          this.closeMonitorMenu();
        } else {
          this.openMonitorMenu();
        }
      });

      if (typeof window !== 'undefined') {
        window.addEventListener('click', (e) => {
          if (this.monitorDropdownMenu && !this.monitorDropdownMenu.contains(e.target) && e.target !== this.btnMonitorMenu) {
            this.closeMonitorMenu();
          }
        });

        window.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') {
            this.closeMonitorMenu();
          }
        });
      }
    }

    if (this.btnMonitorSelectModeB) {
      this.btnMonitorSelectModeB.addEventListener('click', () => {
        this.closeMonitorMenu();
        this.setMode('MODE_B');
      });
    }

    if (this.btnMonitorOpenPreviewMgr) {
      this.btnMonitorOpenPreviewMgr.addEventListener('click', () => {
        this.closeMonitorMenu();
        this.openPreviewVersionsModal();
      });
    }

    if (this.btnMonitorGeneratePreview) {
      this.btnMonitorGeneratePreview.addEventListener('click', () => {
        this.closeMonitorMenu();
        this.openPreviewVersionsModal(true);
      });
    }
  }

  openMonitorMenu() {
    this.closeProjectMenu();
    if (!this.monitorDropdownMenu) return;
    this.monitorDropdownMenu.style.display = 'block';
    if (this.btnMonitorMenu) {
      this.btnMonitorMenu.classList.add('active');
    }
  }

  closeMonitorMenu() {
    if (!this.monitorDropdownMenu) return;
    this.monitorDropdownMenu.style.display = 'none';
    if (this.btnMonitorMenu) {
      this.btnMonitorMenu.classList.remove('active');
    }
  }

  updateMonitorDropdownDisplay() {
    if (!this.monitorCurrentDisplay || !this.monitorIcon) return;

    if (this.mode === 'MODE_B') {
      this.monitorIcon.textContent = '🖼️';
      this.monitorCurrentDisplay.textContent = 'Storyboard Dinámico';
      if (this.monitorModeBRadio) this.monitorModeBRadio.textContent = '●';
      if (this.btnMonitorSelectModeB) this.btnMonitorSelectModeB.classList.add('selected');
      if (this.monitorPreviewVersionsList) {
        const radios = this.monitorPreviewVersionsList.querySelectorAll('.item-radio');
        radios.forEach(r => r.textContent = '○');
        const items = this.monitorPreviewVersionsList.querySelectorAll('.monitor-version-item');
        items.forEach(it => it.classList.remove('selected'));
      }
    } else {
      this.monitorIcon.textContent = '📺';
      if (this.monitorModeBRadio) this.monitorModeBRadio.textContent = '○';
      if (this.btnMonitorSelectModeB) this.btnMonitorSelectModeB.classList.remove('selected');

      const versions = this._previewVersionsData || [];
      const curPath = (this.media && (this.media.video_preview || this.media.videoPreview)) || '';
      const activeVer = versions.find(v => v.isActive) || versions.find(v => v.path === curPath);

      let displayName = 'Master Original';
      if (activeVer) {
        displayName = activeVer.label || activeVer.name;
        if (displayName.toLowerCase().includes('master')) {
          displayName = 'Master Original';
        }
      } else if (curPath) {
        const basename = curPath.split('/').pop().replace(/\.mp4$/i, '');
        displayName = basename.toLowerCase().includes('master') ? 'Master Original' : basename;
      }

      if (displayName.length > 20) {
        displayName = displayName.substring(0, 18) + '…';
      }
      this.monitorCurrentDisplay.textContent = displayName;

      if (this.monitorPreviewVersionsList) {
        const items = this.monitorPreviewVersionsList.querySelectorAll('.monitor-version-item');
        items.forEach((it, idx) => {
          const ver = versions[idx];
          const isAct = ver && (ver.isActive || ver.path === curPath);
          const radio = it.querySelector('.item-radio');
          if (radio) radio.textContent = isAct ? '●' : '○';
          it.classList.toggle('selected', !!isAct);
        });
      }
    }
  }

  // ==========================================================================
  // Modo Composición: Side-by-Side Split View, Auto-Stop & Discreet Floating Notes
  // ==========================================================================

  setWorkspaceMode(mode) {
    this.workspaceMode = mode === 'composition' ? 'composition' : 'plan';
    const isRodaje = this.workspaceMode === 'composition';

    if (this.btnModePlan) {
      this.btnModePlan.classList.toggle('active', !isRodaje);
    }
    if (this.btnModeComp) {
      this.btnModeComp.classList.toggle('active', isRodaje);
    }
    if (this.mainWorkspace) {
      this.mainWorkspace.classList.toggle('mode-composition-active', isRodaje);
    }
    if (this.compViewerStage) {
      this.compViewerStage.style.display = isRodaje ? 'flex' : 'none';
    }
    if (this.sideInspector) {
      this.sideInspector.style.display = isRodaje ? 'none' : 'flex';
    }

    const watermark = document.getElementById('viewer-watermark');
    if (watermark) {
      watermark.textContent = isRodaje
        ? 'PLANIFICACIÓN · KEYFRAME T0'
        : (this.mode === 'MODE_B' ? 'MODO B · STORYBOARD DINÁMICO' : 'MODO A · ANIMATIC MASTER');
    }

    // Actualizar encabezado de la pista del Timeline (🎬 Tomas vs 🎞️ Planos)
    const trackIcon = document.getElementById('track-shots-icon');
    const trackName = document.getElementById('track-shots-name');
    if (trackIcon) trackIcon.textContent = isRodaje ? '🎬' : '🎞️';
    if (trackName) trackName.textContent = isRodaje ? 'Tomas' : 'Planos';

    // Conmutar el modo de la pista del timeline entre 'takes' y 'shots'
    if (window.timelineEngine && typeof window.timelineEngine.setTimelineMode === 'function') {
      window.timelineEngine.setTimelineMode(isRodaje ? 'takes' : 'shots');
    }

    if (isRodaje) {
      // In composition mode, display keyframe canvas on the left monitor
      if (this.keyframeCanvas) {
        this.keyframeCanvas.style.display = 'block';
      }
      if (this.videoPreview && this.mode === 'MODE_B') {
        this.videoPreview.style.display = 'none';
      }
      this.ensureProjectRendersLinked();
      this.syncCompositionView(this.currentTime);
    } else {
      if (this.compVideoPlayer) {
        this.compVideoPlayer.pause();
      }
      if (this.compNotePopover) {
        this.compNotePopover.style.display = 'none';
      }
      // Restore standard monitor display
      if (this.mode === 'MODE_A' && this.videoPreview) {
        this.videoPreview.style.display = 'block';
        if (this.keyframeCanvas) this.keyframeCanvas.style.display = 'none';
      }
    }
    this.broadcastState();
  }

  ensureProjectRendersLinked() {
    // Only link demo renders if loading canonical "Awaken The Lyre" project and not yet assigned
    if (this.projectName !== 'Awaken The Lyre') return;
  }

  bindCompositionEvents() {
    if (this.btnModePlan) {
      this.btnModePlan.addEventListener('click', () => {
        this.setWorkspaceMode('plan');
      });
    }
    if (this.btnModeComp) {
      this.btnModeComp.addEventListener('click', () => {
        this.setWorkspaceMode('composition');
      });
    }

    // Validate / Lock Shot Buttons (Composition and Plan Mode)
    if (this.btnCompValidateShot) {
      this.btnCompValidateShot.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleValidateShot();
      });
    }

    // Try / Take Selector (Rushes comparison)
    if (this.selectCompShotTake) {
      this.selectCompShotTake.addEventListener('click', (e) => {
        e.stopPropagation();
      });
      this.selectCompShotTake.addEventListener('change', async (e) => {
        const chosenPath = e.target.value;
        const shot = this.currentShot || this.getShotAtTime(this.currentTime);
        if (!shot || !chosenPath) return;
        if (shot.video_path === chosenPath) return;

        this.pushHistory(`Cambiar toma activa en plano #${shot.id}`);
        shot.video_path = chosenPath;
        this.setDirty(true);

        if (this.compVideoPlayer) {
          this.compVideoPlayer.setAttribute('data-loaded-path', chosenPath);
          this.compVideoPlayer.src = toMedia(chosenPath);
          const localTime = Math.max(0, this.currentTime - shot.start_time);
          this.compVideoPlayer.currentTime = localTime;
          if (this.state === 'FORWARD') {
            this.compVideoPlayer.play().catch(() => {});
          } else {
            this.compVideoPlayer.pause();
          }
        }

        this.syncTakePromptPopover(shot);

        if (typeof this.saveProject === 'function') {
          await this.saveProject();
        }
      });
    }

    // Import new Try button (Agnostic file picker)
    if (this.btnCompAddTake) {
      this.btnCompAddTake.addEventListener('click', async (e) => {
        e.stopPropagation();
        const shot = this.currentShot || this.getShotAtTime(this.currentTime);
        if (!shot) return;
        if (!window.electronAPI || !window.electronAPI.openVideoDialog) return;

        const res = await window.electronAPI.openVideoDialog({
          title: `Importar nuevo vídeo / Try para Plano #${shot.id} (${shot.title || shot.name || ''})`
        });
        if (res && !res.canceled && res.filePath) {
          if (!Array.isArray(shot.video_clips)) {
            shot.video_clips = shot.video_path ? [shot.video_path] : [];
          }
          if (!shot.video_clips.includes(res.filePath)) {
            shot.video_clips.push(res.filePath);
          }
          shot.video_path = res.filePath;
          this.lastTakeShotId = null; // force re-render options
          this.updateTakeSelector(shot);
          this.syncCompositionView(this.currentTime);
          this.setDirty(true);
          if (typeof this.saveProject === 'function') {
            await this.saveProject();
          }
        }
      });
    }




    // Take Prompt Popover toggle
    if (this.btnCompPromptPopover) {
      this.btnCompPromptPopover.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.compPromptPopover) return;
        const isHidden = this.compPromptPopover.style.display === 'none' || !this.compPromptPopover.style.display;
        if (isHidden) {
          this.compPromptPopover.style.display = 'flex';
          const shot = this.currentShot || this.getShotAtTime(this.currentTime);
          this.syncTakePromptPopover(shot);
          if (this.popoverPromptTextarea) {
            this.popoverPromptTextarea.focus();
          }
        } else {
          this.compPromptPopover.style.display = 'none';
        }
      });
    }

    if (this.btnClosePromptPopover) {
      this.btnClosePromptPopover.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.compPromptPopover) {
          this.compPromptPopover.style.display = 'none';
        }
      });
    }

    // Copy Prompt Button
    if (this.btnCopyPopoverPrompt) {
      this.btnCopyPopoverPrompt.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!this.popoverPromptTextarea) return;
        const text = this.popoverPromptTextarea.value || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).catch(() => {});
        }
        this.showPopoverSavedBadge('✓ Copiado');
      });
    }

    // Save Popover Prompt
    if (this.btnSavePopoverPrompt) {
      this.btnSavePopoverPrompt.addEventListener('click', async (e) => {
        e.stopPropagation();
        const shot = this.currentShot || this.getShotAtTime(this.currentTime);
        if (!shot) return;
        const currentClip = shot.video_path || (shot.video_clips && shot.video_clips[0]) || '';
        if (!shot.take_prompts) shot.take_prompts = {};
        const val = this.popoverPromptTextarea ? this.popoverPromptTextarea.value : '';
        if (currentClip) {
          shot.take_prompts[currentClip] = val;
        }
        shot.prompt = val;
        this.pushHistory(`Guardar prompt de toma en plano #${shot.id}`);
        this.setDirty(true);
        this.showPopoverSavedBadge('✓ Guardado');
        if (this.compPromptIndicatorDot) {
          this.compPromptIndicatorDot.style.display = (val && val.trim().length > 0) ? 'inline' : 'none';
        }
        if (typeof this.saveProject === 'function') {
          await this.saveProject();
        }
      });
    }

    if (this.popoverPromptTextarea) {
      this.popoverPromptTextarea.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          if (this.btnSavePopoverPrompt) this.btnSavePopoverPrompt.click();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          if (this.compPromptPopover) this.compPromptPopover.style.display = 'none';
        }
      });
      this.popoverPromptTextarea.addEventListener('input', () => {
        const shot = this.currentShot || this.getShotAtTime(this.currentTime);
        if (!shot) return;
        const currentClip = shot.video_path || (shot.video_clips && shot.video_clips[0]) || '';
        if (!shot.take_prompts) shot.take_prompts = {};
        const val = this.popoverPromptTextarea.value;
        if (currentClip) {
          shot.take_prompts[currentClip] = val;
        }
        shot.prompt = val;
        this.setDirty(true);
        if (this.compPromptIndicatorDot) {
          this.compPromptIndicatorDot.style.display = (val && val.trim().length > 0) ? 'inline' : 'none';
        }
      });
    }

  }

  showPopoverSavedBadge(text = '✓ Guardado') {
    const el = this.popoverPromptSavedStatus || this.popoverSavedStatus;
    if (el) {
      el.textContent = text;
      el.style.display = 'inline';
      clearTimeout(this._popoverBadgeTimeout);
      this._popoverBadgeTimeout = setTimeout(() => {
        if (el) el.style.display = 'none';
      }, 2000);
    }
  }

  syncTakePromptPopover(shot) {
    if (!shot) shot = this.currentShot || this.getShotAtTime(this.currentTime);
    if (!shot) return;

    let p = '';
    const t = this.currentTime;

    // Check if shot has subtakes and find active subtake at currentTime
    if (Array.isArray(shot.subtakes) && shot.subtakes.length > 0) {
      const activeSub = shot.subtakes.find(s => t >= s.start_time && t < s.end_time) || shot.subtakes[0];
      if (activeSub) {
        const subLabel = activeSub.name || `Subtoma ${activeSub.id}`;
        p = activeSub.prompt || '';
        if (this.popoverPromptBadge) {
          this.popoverPromptBadge.textContent = `#${String(shot.id).padStart(2, '0')}${activeSub.id ? activeSub.id.toUpperCase() : ''} · ${subLabel}`;
        }
        if (this.popoverPromptClipName) {
          const fn = (activeSub.video_path || '').split('/').pop() || subLabel;
          this.popoverPromptClipName.textContent = `${subLabel}: ${fn}`;
        }
      }
    }

    if (!p) {
      const currentClip = shot.video_path || (shot.video_clips && shot.video_clips.length > 0 ? shot.video_clips[shot.video_clips.length - 1] : '');
      const filename = currentClip ? currentClip.split('/').pop() : 'Sin toma';

      const clips = Array.isArray(shot.video_clips) ? shot.video_clips : (shot.video_path ? [shot.video_path] : []);
      let takeIdx = clips.indexOf(currentClip);
      if (takeIdx < 0 && clips.length > 0) takeIdx = clips.length - 1;
      const takeNum = takeIdx >= 0 ? (takeIdx + 1) : 1;

      if (this.popoverPromptBadge) {
        this.popoverPromptBadge.textContent = `#${String(shot.id).padStart(2, '0')} · Toma ${takeNum}`;
      }
      if (this.popoverPromptClipName) {
        this.popoverPromptClipName.textContent = `Toma ${takeNum}: ${filename}`;
      }

      if (shot.take_prompts && currentClip && shot.take_prompts[currentClip]) {
        p = shot.take_prompts[currentClip];
      } else if (shot.take_prompts && shot.take_prompts[`v${takeNum}`]) {
        p = shot.take_prompts[`v${takeNum}`];
      } else if (shot.prompt) {
        p = shot.prompt;
      }
    }

    if (this.popoverPromptTextarea) {
      this.popoverPromptTextarea.value = p || '';
    }

    if (this.compPromptIndicatorDot) {
      const hasPrompt = p && p.trim().length > 0;
      this.compPromptIndicatorDot.style.display = hasPrompt ? 'inline' : 'none';
    }
  }

  syncCompositionView(time) {
    if (this.workspaceMode !== 'composition') return;
    const t = typeof time === 'number' ? time : this.currentTime;
    const shot = this.getShotAtTime(t);

    if (this.compStageShotId && shot) {
      let shotIdText = `#${String(shot.id).padStart(2, '0')}`;
      if (Array.isArray(shot.subtakes) && shot.subtakes.length > 0) {
        const activeSub = shot.subtakes.find(s => t >= s.start_time && t < s.end_time) || shot.subtakes[0];
        if (activeSub && activeSub.id) {
          shotIdText = `#${String(shot.id).padStart(2, '0')}${activeSub.id.toUpperCase()}`;
        }
      }
      this.compStageShotId.textContent = shotIdText;
    }
    if (this.compStageShotTitle && shot) {
      const cleanTitle = extractCleanShotTitle(shot.title || shot.name, shot.id);
      this.compStageShotTitle.textContent = cleanTitle || 'Sin Título';
    }

    if (this.compNoteIndicatorDot) {
      const hasNote = shot && shot.director_notes && shot.director_notes.trim().length > 0;
      this.compNoteIndicatorDot.style.display = hasNote ? 'inline' : 'none';
    }

    if (this.popoverShotBadge && shot) {
      this.popoverShotBadge.textContent = `#${String(shot.id).padStart(2, '0')}`;
    }

    this.updateValidateShotButtons(shot);
    this.updateTakeSelector(shot);

    // Auto-update take prompt popover if open and not currently focused by user
    if (this.compPromptPopover && this.compPromptPopover.style.display !== 'none') {
      if (this.popoverPromptTextarea && document.activeElement !== this.popoverPromptTextarea && shot) {
        this.syncTakePromptPopover(shot);
      }
    } else {
      this.syncTakePromptPopover(shot);
    }

    if (this.shotDirectorNotesInput && document.activeElement !== this.shotDirectorNotesInput && shot) {
      this.shotDirectorNotesInput.value = shot.director_notes || '';
    }

    // Video playback & sync logic
    const hasVideo = shot && shot.video_path;
    if (hasVideo) {
      if (this.compNoRenderBox) {
        this.compNoRenderBox.style.display = 'none';
      }
      if (this.compVideoPlayer) {
        this.compVideoPlayer.style.display = 'block';
        const expectedSrc = toMedia(shot.video_path);
        if (this.compVideoPlayer.getAttribute('data-loaded-path') !== shot.video_path) {
          this.compVideoPlayer.setAttribute('data-loaded-path', shot.video_path);
          this.compVideoPlayer.src = expectedSrc;
        }
        this.compVideoPlayer.muted = true;

        const localTime = Math.max(0, t - shot.start_time);
        if (Math.abs(this.compVideoPlayer.currentTime - localTime) > 0.15) {
          this.compVideoPlayer.currentTime = localTime;
        }

        if (this.state === 'FORWARD') {
          if (this.compVideoPlayer.paused) {
            this.compVideoPlayer.play().catch(() => {});
          }
        } else {
          if (!this.compVideoPlayer.paused) {
            this.compVideoPlayer.pause();
          }
        }
      }
    } else {
      // Shot has no render yet
      if (this.compNoRenderBox) {
        this.compNoRenderBox.style.display = 'flex';
      }
      if (this.compVideoPlayer) {
        this.compVideoPlayer.style.display = 'none';
        if (!this.compVideoPlayer.paused) {
          this.compVideoPlayer.pause();
        }
      }

      // CRITICAL DIRECTIVE: If playing and entering a shot without render or beyond rendered shots, auto-stop!
      if (this.state === 'FORWARD') {
        this.pause();
      }
    }
  }

  // Backward compatibility alias
  renderCompositionView() {
    this.syncCompositionView(this.currentTime);
  }

  /**
   * Toggles validation / locked status for a shot.
   * When approved: marks shot as approved, locks it from accidental regeneration,
   * clears pending director notes, and auto-saves project immediately to disk.
   * @param {object} [targetShot=null]
   */
  async toggleValidateShot(targetShot = null) {
    const shot = targetShot || this.currentShot || this.getShotAtTime(this.currentTime);
    if (!shot) return;

    const isCurrentlyApproved = shot.director_status === 'approved' || shot.is_locked === true;

    if (!isCurrentlyApproved) {
      // Validate, lock shot and clear pending feedback notes
      this.pushHistory(`Validar toma y fijar plano #${shot.id}`);
      shot.director_status = 'approved';
      shot.is_locked = true;
      // User directive: "y que validar la toma, borre las notas que hubiera pendientes"
      shot.director_notes = '';

      if (this.popoverNotesTextarea) this.popoverNotesTextarea.value = '';
      if (this.shotDirectorNotesInput) this.shotDirectorNotesInput.value = '';
      if (this.compNoteIndicatorDot) this.compNoteIndicatorDot.style.display = 'none';
      if (this.compNotePopover) this.compNotePopover.style.display = 'none';

      this.updateValidateShotButtons(shot);
    this.updateTakeSelector(shot);

      if (window.timelineEngine) {
        const s = window.timelineEngine.shots.find(sh => sh.id === shot.id);
        if (s) {
          s.director_status = 'approved';
          s.is_locked = true;
          s.director_notes = '';
        }
        window.timelineEngine.renderTrackShots();
      }

      this.setDirty(true);
      if (typeof this.saveProject === 'function') {
        await this.saveProject();
      }
      this.showSaveBadge();
    } else {
      // Reopen / unlock for review
      this.pushHistory(`Desbloquear plano #${shot.id}`);
      shot.director_status = 'review';
      shot.is_locked = false;

      this.updateValidateShotButtons(shot);
    this.updateTakeSelector(shot);

      if (window.timelineEngine) {
        const s = window.timelineEngine.shots.find(sh => sh.id === shot.id);
        if (s) {
          s.director_status = 'review';
          s.is_locked = false;
        }
        window.timelineEngine.renderTrackShots();
      }

      this.setDirty(true);
      if (typeof this.saveProject === 'function') {
        await this.saveProject();
      }
      this.showSaveBadge();
    }
  }

  updateValidateShotButtons(shot) {
    if (!shot) return;
    const isApproved = shot.director_status === 'approved' || shot.is_locked === true;

    if (this.btnCompValidateShot) {
      if (isApproved) {
        this.btnCompValidateShot.classList.add('validated');
        this.btnCompValidateShot.title = 'Toma fijada y aprobada (Clic para desbloquear y reabrir)';
        if (this.compValidateLabel) this.compValidateLabel.textContent = 'Fijada';
      } else {
        this.btnCompValidateShot.classList.remove('validated');
        this.btnCompValidateShot.title = 'Validar toma: fija el plano como aprobado y limpia notas pendientes';
        if (this.compValidateLabel) this.compValidateLabel.textContent = 'Validar';
      }
    }
  }

  updateTakeSelector(shot) {
    if (!this.selectCompShotTake) return;

    const currentShotId = shot ? shot.id : null;
    const currentVideoPath = shot ? shot.video_path : null;

    // Collect all available clips
    const clips = [];
    if (shot && Array.isArray(shot.video_clips)) {
      shot.video_clips.forEach((p) => {
        if (p && !clips.includes(p)) clips.push(p);
      });
    }
    if (shot && shot.video_path && !clips.includes(shot.video_path)) {
      clips.push(shot.video_path);
    }

    const currentOptionsCount = this.selectCompShotTake.options ? this.selectCompShotTake.options.length : 0;
    const needsRebuild = (this.lastTakeShotId !== currentShotId || currentOptionsCount !== clips.length || currentOptionsCount === 0);

    if (needsRebuild) {
      this.lastTakeShotId = currentShotId;
      this.selectCompShotTake.innerHTML = '';

      if (!shot) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Sin plano';
        this.selectCompShotTake.appendChild(opt);
        this.selectCompShotTake.disabled = true;
        return;
      }

      if (clips.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = 'Sin renders';
        this.selectCompShotTake.appendChild(opt);
        this.selectCompShotTake.disabled = true;
        return;
      }

      this.selectCompShotTake.disabled = false;
      const totalTakes = clips.length;

      clips.forEach((clipPath, idx) => {
        const opt = document.createElement('option');
        opt.value = clipPath;
        const takeNum = idx + 1;
        let label = `Try ${takeNum}/${totalTakes}`;
        if (clipPath.includes('v1_initial_takes') || (idx === 0 && totalTakes > 1)) {
          label += ' (V1 Inicial)';
        } else if (idx === totalTakes - 1 && totalTakes > 1) {
          label += ` (V${takeNum} Actual)`;
        } else if (totalTakes > 1) {
          label += ` (V${takeNum})`;
        }
        opt.textContent = label;
        if (clipPath === shot.video_path) {
          opt.selected = true;
        }
        this.selectCompShotTake.appendChild(opt);
      });
    }

    if (currentVideoPath && this.selectCompShotTake.value !== currentVideoPath) {
      this.selectCompShotTake.value = currentVideoPath;
    }
  }

  openPreviewVersionsModal(focusGenerator = false) {
    if (!this.modalPreviewVersions) return;
    this.refreshPreviewVersions();
    this.modalPreviewVersions.style.display = 'flex';
    if (focusGenerator && this.previewGenLabel) {
      setTimeout(() => this.previewGenLabel.focus(), 50);
    }
  }

  closePreviewVersionsModal() {
    if (this.modalPreviewVersions) {
      this.modalPreviewVersions.style.display = 'none';
    }
  }

  async refreshPreviewVersions() {
    if (!window.electronAPI || typeof window.electronAPI.listPreviewVersions !== 'function') return;

    try {
      const curPath = (this.media && (this.media.video_preview || this.media.videoPreview)) || '';
      const res = await window.electronAPI.listPreviewVersions({
        currentPreviewPath: curPath,
        projectPath: this.projectPath
      });

      if (!res || !res.success) {
        if (this.selectPreviewVersion) {
          this.selectPreviewVersion.innerHTML = '<option value="">Sin versiones detectadas</option>';
        }
        if (this.previewVersionsList) {
          this.previewVersionsList.innerHTML = '<div class="version-meta-text" style="padding:12px;text-align:center;">No se encontró carpeta de preview</div>';
        }
        return;
      }

      const versions = Array.isArray(res.versions) ? res.versions : [];
      this._previewVersionsData = versions;

      if (this.previewVersionsCount) {
        this.previewVersionsCount.textContent = String(versions.length);
      }

      // Populate Quick-Switcher Dropdown
      if (this.selectPreviewVersion) {
        this.selectPreviewVersion.innerHTML = '';
        if (versions.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'Sin versiones disponibles';
          this.selectPreviewVersion.appendChild(opt);
        } else {
          for (const ver of versions) {
            const opt = document.createElement('option');
            opt.value = ver.path;
            opt.textContent = `${ver.label || ver.name} (${ver.sizeFormatted})`;
            if (ver.isActive) {
              opt.selected = true;
            }
            this.selectPreviewVersion.appendChild(opt);
          }
        }
      }

      // Update Active Box Header in Modal
      const activeVer = versions.find(v => v.isActive);
      if (this.previewActiveName) {
        this.previewActiveName.textContent = activeVer ? activeVer.name : (curPath ? curPath.split('/').pop() : 'Ninguno asignado');
      }
      if (this.previewActiveDetails) {
        if (activeVer) {
          this.previewActiveDetails.textContent = `${activeVer.sizeFormatted} · ${activeVer.mtime ? new Date(activeVer.mtime).toLocaleString() : ''} · ${activeVer.path}`;
        } else if (curPath) {
          this.previewActiveDetails.textContent = `Archivo actual: ${curPath}`;
        } else {
          this.previewActiveDetails.textContent = 'Selecciona una versión de la lista o genera una nueva con FFmpeg en local.';
        }
      }

      // Render Versions List Cards
      if (this.previewVersionsList) {
        this.previewVersionsList.innerHTML = '';
        if (versions.length === 0) {
          this.previewVersionsList.innerHTML = '<div class="version-meta-text" style="padding:16px;text-align:center;color:var(--text-muted);">No hay vídeos de preview en el directorio. ¡Genera el primero!</div>';
        } else {
          for (const ver of versions) {
            const card = document.createElement('div');
            card.className = `preview-version-card ${ver.isActive ? 'is-active' : ''}`;

            const mainCol = document.createElement('div');
            mainCol.className = 'version-card-main';

            const topRow = document.createElement('div');
            topRow.className = 'version-card-top';

            const tag = document.createElement('span');
            tag.className = 'version-tag-pill';
            const vMatch = ver.name.match(/v(\d+)/i);
            tag.textContent = ver.name.toLowerCase().includes('master') ? 'MASTER' : (vMatch ? `v${vMatch[1]}` : 'REV');

            const nameSpan = document.createElement('span');
            nameSpan.className = 'version-name-label';
            nameSpan.title = ver.path;
            nameSpan.textContent = ver.name;

            topRow.appendChild(tag);
            topRow.appendChild(nameSpan);

            const meta = document.createElement('div');
            meta.className = 'version-meta-text';
            const dateStr = ver.mtime ? new Date(ver.mtime).toLocaleString() : '';
            meta.textContent = `${ver.sizeFormatted} · Modificado: ${dateStr}`;

            mainCol.appendChild(topRow);
            mainCol.appendChild(meta);

            const actionsCol = document.createElement('div');
            actionsCol.className = 'version-actions';

            if (ver.isActive) {
              const activeBadge = document.createElement('span');
              activeBadge.className = 'badge-version-active';
              activeBadge.textContent = 'ACTIVA';
              actionsCol.appendChild(activeBadge);
            } else {
              const btnActivate = document.createElement('button');
              btnActivate.type = 'button';
              btnActivate.className = 'btn-activate-version';
              btnActivate.textContent = 'Activar';
              btnActivate.title = `Conmutar reproducción a ${ver.name}`;
              btnActivate.addEventListener('click', () => {
                this.switchPreviewVersion(ver.path);
              });
              actionsCol.appendChild(btnActivate);
            }

            card.appendChild(mainCol);
            card.appendChild(actionsCol);
            this.previewVersionsList.appendChild(card);
          }
        }
      }

      // Populate Unified Monitor Dropdown
      if (this.monitorPreviewVersionsList) {
        this.monitorPreviewVersionsList.innerHTML = '';
        if (versions.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'dropdown-empty-text';
          empty.style.padding = '8px 12px';
          empty.style.color = 'var(--text-muted)';
          empty.style.fontSize = '11px';
          empty.textContent = 'Sin versiones disponibles';
          this.monitorPreviewVersionsList.appendChild(empty);
        } else {
          for (const ver of versions) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `dropdown-item monitor-version-item ${ver.isActive && this.mode === 'MODE_A' ? 'selected' : ''}`;
            
            const icon = document.createElement('span');
            icon.className = 'item-icon';
            icon.textContent = '🎞️';

            const label = document.createElement('span');
            label.className = 'item-label';
            label.textContent = ver.label || ver.name;
            label.title = `${ver.label || ver.name} (${ver.sizeFormatted})`;
            btn.title = `${ver.label || ver.name} (${ver.sizeFormatted})`;

            const size = document.createElement('span');
            size.className = 'item-shortcut';
            size.textContent = ver.sizeFormatted;

            const radio = document.createElement('span');
            radio.className = 'item-radio';
            radio.textContent = (ver.isActive && this.mode === 'MODE_A') ? '●' : '○';

            btn.appendChild(icon);
            btn.appendChild(label);
            btn.appendChild(size);
            btn.appendChild(radio);

            btn.addEventListener('click', () => {
              this.closeMonitorMenu();
              this.switchPreviewVersion(ver.path);
              if (this.mode !== 'MODE_A') {
                this.setMode('MODE_A');
              }
            });

            this.monitorPreviewVersionsList.appendChild(btn);
          }
        }
      }

      // Update Monitor HUD Display
      this.updateMonitorDropdownDisplay();
    } catch (err) {
      console.warn('[Player] Error refreshing preview versions:', err);
    }
  }

  async switchPreviewVersion(newPath) {
    if (!newPath || !this.media) return;
    const curPath = this.media.video_preview || this.media.videoPreview || '';
    if (curPath === newPath) return;

    const savedTime = this.currentTime;
    const wasPlaying = this.isPlaying;
    if (wasPlaying) this.pause();

    this.pushHistory(`Cambiar versión preview a ${newPath.split('/').pop()}`);
    this.media.video_preview = newPath;

    if (this.video) {
      this.video.src = toMedia(newPath);
      this.video.load();
      this.video.currentTime = savedTime;
      if (wasPlaying) {
        this.video.play().catch(() => {});
      }
    }

    this.setDirty(true);
    this.broadcastState();
    this.showHistoryToast(`Cargada versión: ${newPath.split('/').pop()}`);
    await this.refreshPreviewVersions();
  }

  async startLocalPreviewGeneration() {
    if (this._isGeneratingPreview) return;
    if (!window.electronAPI || typeof window.electronAPI.generateLocalPreview !== 'function') {
      alert('La API de generación local no está disponible en este entorno.');
      return;
    }

    this._isGeneratingPreview = true;
    if (this.btnStartGeneratePreview) {
      this.btnStartGeneratePreview.disabled = true;
      this.btnStartGeneratePreview.textContent = '⏳ Renderizando con FFmpeg...';
    }

    if (this.previewGenProgressBox) {
      this.previewGenProgressBox.style.display = 'block';
    }
    if (this.previewProgressStatus) {
      this.previewProgressStatus.textContent = 'Iniciando pipeline de montaje FFmpeg...';
    }
    if (this.previewProgressBar) {
      this.previewProgressBar.style.width = '0%';
    }
    if (this.previewProgressPercent) {
      this.previewProgressPercent.textContent = '0%';
    }
    if (this.previewProgressInfo) {
      this.previewProgressInfo.textContent = 'Analizando keyframes y duraciones de planos...';
    }

    try {
      const resChoice = (this.previewGenRes && this.previewGenRes.value) || '1920x1080';
      const [w, h] = resChoice.split('x').map(Number);
      const fps = (this.previewGenFps && Number(this.previewGenFps.value)) || this.fps || 30;
      const burnSubs = this.previewGenBurnSubs ? this.previewGenBurnSubs.checked : true;
      const label = (this.previewGenLabel && this.previewGenLabel.value.trim()) || undefined;

      const params = {
        projectPath: this.projectPath,
        projectData: this.serializeProject(),
        currentPreviewPath: this.media && (this.media.video_preview || this.media.videoPreview),
        versionLabel: label,
        resolution: { w, h },
        fps,
        burnSubtitles: burnSubs
      };

      const result = await window.electronAPI.generateLocalPreview(params);

      if (result && result.success) {
        if (this.previewProgressStatus) {
          this.previewProgressStatus.textContent = '¡Renderizado completado con éxito!';
        }
        if (this.previewProgressBar) {
          this.previewProgressBar.style.width = '100%';
        }
        if (this.previewProgressPercent) {
          this.previewProgressPercent.textContent = '100%';
        }
        if (this.previewProgressInfo) {
          this.previewProgressInfo.textContent = `${result.fileName} (${result.sizeFormatted})`;
        }

        this.showHistoryToast(`Nueva versión ${result.fileName} lista (${result.sizeFormatted})`);

        // Automatically refresh and switch to newly generated preview version
        await this.refreshPreviewVersions();
        await this.switchPreviewVersion(result.filePath);

        if (this.previewGenLabel) {
          this.previewGenLabel.value = '';
        }

        setTimeout(() => {
          if (this.previewGenProgressBox) {
            this.previewGenProgressBox.style.display = 'none';
          }
        }, 2500);
      } else {
        const errMsg = (result && result.error) || 'Error desconocido durante la codificación';
        if (this.previewProgressStatus) {
          this.previewProgressStatus.textContent = 'Error en la generación';
        }
        if (this.previewProgressInfo) {
          this.previewProgressInfo.textContent = errMsg;
        }
        this.showHistoryToast(`Error al generar preview: ${errMsg}`);
      }
    } catch (err) {
      console.error('[Player] generateLocalPreview error:', err);
      if (this.previewProgressStatus) {
        this.previewProgressStatus.textContent = 'Fallo en la llamada';
      }
      if (this.previewProgressInfo) {
        this.previewProgressInfo.textContent = err.message;
      }
      this.showHistoryToast(`Fallo: ${err.message}`);
    } finally {
      this._isGeneratingPreview = false;
      if (this.btnStartGeneratePreview) {
        this.btnStartGeneratePreview.disabled = false;
        this.btnStartGeneratePreview.innerHTML = '<span class="btn-icon">⚡</span> Iniciar Renderizado Local';
      }
    }
  }

  handlePreviewProgress(data) {
    if (!this._isGeneratingPreview || !data) return;

    if (data.frame && this.totalFrames) {
      const pct = Math.min(99, Math.max(1, Math.round((data.frame / this.totalFrames) * 100)));
      if (this.previewProgressBar) {
        this.previewProgressBar.style.width = `${pct}%`;
      }
      if (this.previewProgressPercent) {
        this.previewProgressPercent.textContent = `${pct}%`;
      }
      if (this.previewProgressStatus) {
        this.previewProgressStatus.textContent = `Codificando con FFmpeg (${pct}%)...`;
      }
      if (this.previewProgressInfo) {
        this.previewProgressInfo.textContent = `Fotograma: ${data.frame} / ${this.totalFrames} | Tiempo: ${data.time || '00:00:00'}`;
      }
    } else if (data.time) {
      if (this.previewProgressInfo) {
        this.previewProgressInfo.textContent = `Tiempo codificado: ${data.time}`;
      }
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
              image_path: params.image_path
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
            this.pushHistory(`Actualizar plano ${sid}`);
            const patch = params.patch || params.updates || { ...params };
            delete patch.shot_id;
            delete patch.action;
            delete patch.requestId;
            if (patch.in_point !== undefined || patch.start_time !== undefined) {
              const inVal = patch.in_point !== undefined ? patch.in_point : patch.start_time;
              this.applyShotInPoint(sid, inVal, false);
              delete patch.in_point;
              delete patch.start_time;
            }
            if (patch.out_point !== undefined || patch.end_time !== undefined) {
              const outVal = patch.out_point !== undefined ? patch.out_point : patch.end_time;
              this.applyShotOutPoint(sid, outVal, false);
              delete patch.out_point;
              delete patch.end_time;
            }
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
          const scorePath = params.score_path;
          this.media = this.media || {};
          this.media.score_abc = scorePath;
          if (window.electronAPI && typeof window.electronAPI.readFileText === 'function') {
            window.electronAPI.readFileText(scorePath).then((txtRes) => {
              if (txtRes && txtRes.content && window.ScoreParser && typeof window.ScoreParser.parseABC === 'function') {
                const parsed = window.ScoreParser.parseABC(txtRes.content, { maxDuration: this.totalDuration });
                if (parsed) {
                  if (parsed.bpm) this.bpm = parsed.bpm;
                  if (window.timelineEngine) {
                    window.timelineEngine.scoreData = parsed;
                    if (typeof window.timelineEngine.render === 'function') {
                      window.timelineEngine.render();
                    }
                  }
                  this.setDirty(true);
                  this.broadcastState();
                }
              }
            }).catch(() => {});
          }
          result.data = { status: 'ok', score_path: scorePath };
        } else {
          result = { status: 'error', error: 'Missing score_path', requestId };
        }
        break;

      case 'director_set_media':
        if (params && typeof params === 'object') {
          this.pushHistory('Actualizar medios del proyecto');
          this.media = this.media || {};
          if (params.audio_master !== undefined) this.media.audio_master = params.audio_master;
          if (params.score_abc !== undefined) this.media.score_abc = params.score_abc;
          if (params.video_preview !== undefined) this.media.video_preview = params.video_preview;
          if (params.duration !== undefined) {
            this.totalDuration = Number(params.duration);
            this.media.duration_seconds = this.totalDuration;
          }
          if (params.bpm !== undefined) {
            this.bpm = Number(params.bpm);
            this.media.bpm = this.bpm;
          }
          if (params.fps !== undefined) {
            this.fps = Number(params.fps);
            this.media.fps = this.fps;
          }
          this.loadMediaSources();
          if (window.timelineEngine) {
            window.timelineEngine.totalDuration = this.totalDuration;
            window.timelineEngine.fps = this.fps;
            window.timelineEngine.bpm = this.bpm;
            if (typeof window.timelineEngine.render === 'function') {
              window.timelineEngine.render();
            }
          }
          this.buildTimelineTrackShots();
          this.buildTimelineRulerTicks();
          this.setDirty(true);
          this.broadcastState();
          result.data = { status: 'ok', media: this.media, state: this.getFullState() };
        } else {
          result = { status: 'error', error: 'Missing media parameters', requestId };
        }
        break;

      case 'director_set_note':
        if (params && params.shot_id !== undefined && params.note !== undefined) {
          const s = this.shots.find(sh => sh.id === Number(params.shot_id));
          if (s) {
            this.pushHistory(`Nota en plano ${s.id}`);
            s.director_notes = params.note;
            this.setDirty(true);
            if (this.currentShot && this.currentShot.id === s.id) {
              if (this.compDirectorNotes && document.activeElement !== this.compDirectorNotes) {
                this.compDirectorNotes.value = s.director_notes;
              }
              this.showNotesSavedBadge('✓ Nota recibida');
            }
            result.data = { status: 'ok', shot_id: s.id, note: params.note };
          } else {
            result = { status: 'error', error: `Shot ID ${params.shot_id} not found`, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing shot_id or note', requestId };
        }
        break;

      case 'director_set_workspace_mode':
        if (params && params.mode) {
          this.setWorkspaceMode(params.mode);
          result.data = { status: 'ok', mode: this.workspaceMode };
        } else {
          result = { status: 'error', error: 'Missing mode parameter', requestId };
        }
        break;

      case 'director_get_workspace_mode':
        result.data = { status: 'ok', mode: this.workspaceMode };
        break;

      case 'director_update_subtitle':
        if (params && params.subtitle_index !== undefined) {
          const sIdx = Number(params.subtitle_index);
          if (typeof window !== 'undefined' && window.timelineEngine) {
            if (params.singer) window.timelineEngine.updateVoiceSinger(sIdx, params.singer);
            if (params.text) window.timelineEngine.updateVoiceText(sIdx, params.text);
            this.setDirty(true);
            this.updateLyricsOverlay(this.currentTime);
          }
          if (typeof window !== 'undefined' && window.subtitleEditor && typeof window.subtitleEditor.setSinger === 'function' && params.singer) {
            window.subtitleEditor.setSinger(sIdx, params.singer);
          }
          result.data = { status: 'ok', subtitle_index: sIdx, singer: params.singer, text: params.text };
        } else {
          result = { status: 'error', error: 'Missing subtitle_index', requestId };
        }
        break;

      case 'director_select_voice':
        if (window.timelineEngine && params && params.index !== undefined) {
          const idx = Number(params.index);
          window.timelineEngine.selectVoice(idx, true);
          const sub = (window.timelineEngine.subtitles && window.timelineEngine.subtitles[idx]);
          if (sub && typeof sub.start_time === 'number') {
            this.seek(sub.start_time);
          }
          this.switchInspectorTab('tab-voice');
          this.updateLyricsOverlay(this.currentTime);
          result.data = { status: 'ok', selectedIndex: idx, time: (sub && sub.start_time) };
        } else {
          result = { status: 'error', error: 'Missing index', requestId };
        }
        break;

      case 'director_add_voice':
        if (window.timelineEngine && typeof window.timelineEngine.addVoiceSegment === 'function') {
          const added = this.addVoiceSegment(params || {});
          result.data = { status: 'ok', segment: added, subtitles: window.timelineEngine.subtitles };
        } else {
          result = { status: 'error', error: 'timelineEngine.addVoiceSegment unavailable', requestId };
        }
        break;

      case 'director_split_voice':
        if (window.timelineEngine && typeof window.timelineEngine.splitVoiceSegment === 'function') {
          const splitTime = (params && typeof params.time === 'number') ? params.time : this.currentTime;
          const ok = window.timelineEngine.splitVoiceSegment(splitTime);
          if (ok) {
            this.setDirty(true);
            this.updateLyricsOverlay(this.currentTime);
            result.data = { status: 'ok', splitTime, subtitles: window.timelineEngine.subtitles };
          } else {
            result = { status: 'error', error: 'No voice segment at specified time', requestId };
          }
        } else {
          result = { status: 'error', error: 'splitVoiceSegment not available', requestId };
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
        const openPath = params ? (params.path || params.project_path || params.projectPath) : null;
        if (openPath) {
          this.openProject(openPath, true).then((res) => {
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
        if (params && (params.project_path || params.path)) {
          this.projectPath = params.project_path || params.path;
        }
        this.saveProject().then((res) => {
          if (res && res.error) {
            result = { status: 'error', error: res.error, requestId };
          } else {
            result.data = {
              status: 'ok',
              path: this.projectPath,
              project_name: this.projectName || 'Sin Título',
              state: this.getFullState()
            };
          }
          if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
            window.electronAPI.sendMCPResponse(result);
          }
        });
        return;

      case 'director_new_project':
        const pName = (params && params.project_name) || 'Nuevo Proyecto';
        const dur = (params && params.duration !== undefined) ? Number(params.duration) : 60.0;
        const bpm = (params && params.bpm !== undefined) ? Number(params.bpm) : 120.0;
        const fps = (params && params.fps !== undefined) ? Number(params.fps) : 30.0;
        const newProjData = {
          project_name: pName,
          version: "1.0.0",
          currentTime: 0.0,
          smpte: "00:00:00:00",
          frame: 0,
          duration: dur,
          fps: fps,
          bpm: bpm,
          mode: "MODE_A",
          playbackState: "paused",
          currentBar: 1,
          activeShotId: 1,
          shots: (params && Array.isArray(params.shots) && params.shots.length > 0) ? params.shots : [
            {
              id: 1,
              name: "Plano Inicial",
              title: "Plano 01 — Escena de Apertura",
              start_time: 0.0,
              end_time: dur,
              duration: dur,
              section: "INTRO",
              singer: "duo",
              has_singing: false,
              image_path: "",
              prompt: "Plano cinematográfico de apertura.",
              reference_images: [],
              cast: []
            }
          ],
          cast: (params && params.cast) || {},
          media: {
            audio_master: (params && params.audio_master) || "",
            video_preview: (params && params.video_preview) || "",
            score_abc: (params && params.score_abc) || "",
            subtitles_ass: "",
            duration_seconds: dur,
            fps: fps,
            bpm: bpm
          },
          subtitles: []
        };
        this.loadProject(newProjData, null);
        this.setDirty(false);
        result.data = this.getFullState();
        if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
          window.electronAPI.sendMCPResponse(result);
        }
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
          this.pushHistory(`Añadir personaje ${params.name}`);
          const added = window.castManager.addCharacter(params.name, params);
          this.setDirty(true);
          this.renderCastInspector();
          if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
            window.timelineEngine.renderTrackSubtitles();
          }
          this.refreshVoiceInspector();
          if (this.currentShot) this.renderReferenceImages(this.currentShot);
          this.broadcastState();
          result.data = { status: 'ok', character: added, cast: window.castManager.cast };
        } else {
          result = { status: 'error', error: 'Missing character name or castManager unavailable', requestId };
        }
        break;

      case 'director_update_character':
        if (window.castManager && params && params.name) {
          this.pushHistory(`Actualizar personaje ${params.name}`);
          const updated = window.castManager.updateCharacter(params.name, params);
          if (updated) {
            this.setDirty(true);
            this.renderCastInspector();
            if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
              window.timelineEngine.renderTrackSubtitles();
            }
            this.refreshVoiceInspector();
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
          this.pushHistory(`Eliminar personaje ${params.name}`);
          window.castManager.removeCharacter(params.name, this.shots);
          this.setDirty(true);
          this.renderCastInspector();
          if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
            window.timelineEngine.renderTrackSubtitles();
          }
          this.refreshVoiceInspector();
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

      case 'director_undo':
        {
          const undone = this.undo();
          result.data = { status: 'ok', undone, undoCount: this.undoStack.length, redoCount: this.redoStack.length };
        }
        break;

      case 'director_redo':
        {
          const redone = this.redo();
          result.data = { status: 'ok', redone, undoCount: this.undoStack.length, redoCount: this.redoStack.length };
        }
        break;

      case 'director_discard_changes':
        this.discardChanges(true).then((discarded) => {
          result.data = { status: 'ok', discarded, isDirty: this.isDirty, state: this.getFullState() };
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

      case 'director_open_media_settings':
        this.openMediaSettingsModal();
        result.data = { status: 'ok', modal: 'media_settings' };
        break;

      case 'director_open_new_project_modal':
        this.openNewProjectModal();
        result.data = { status: 'ok', modal: 'new_project' };
        break;

      case 'director_open_preview_versions_modal':
        this.openPreviewVersionsModal(params && params.focus_generator);
        result.data = { status: 'ok', modal: 'preview_versions' };
        break;

      case 'director_close_image_preview_modal':
        this.closeImagePreviewModal();
        result.data = { status: 'ok' };
        break;

      case 'director_switch_inspector_tab':
        if (params && params.tab) {
          const tabBtn = document.querySelector(`.tab-btn[data-tab="${params.tab}"]`) ||
                         document.querySelector(`.tab-btn[data-tab="tab-${params.tab}"]`);
          if (tabBtn) {
            tabBtn.click();
            result.data = { status: 'ok', tab: tabBtn.getAttribute('data-tab') };
          } else {
            result = { status: 'error', error: `Tab ${params.tab} not found`, requestId };
          }
        }
        break;

      case 'director_toggle_monitor_menu':
        if (params && params.open === false) {
          this.closeMonitorMenu();
        } else if (params && params.open === true) {
          this.openMonitorMenu();
        } else {
          if (this.monitorDropdownMenu && this.monitorDropdownMenu.style.display === 'block') {
            this.closeMonitorMenu();
          } else {
            this.openMonitorMenu();
          }
        }
        result.data = { status: 'ok', isOpen: this.monitorDropdownMenu && this.monitorDropdownMenu.style.display === 'block' };
        break;

      case 'director_list_preview_versions':
        if (window.electronAPI && typeof window.electronAPI.listPreviewVersions === 'function') {
          const curPath = (this.media && (this.media.video_preview || this.media.videoPreview)) || '';
          window.electronAPI.listPreviewVersions({
            currentPreviewPath: curPath,
            projectPath: this.projectPath
          }).then(res => {
            result.data = { status: 'ok', ...res };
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
          result = { status: 'error', error: 'listPreviewVersions API not available', requestId };
        }
        break;

      case 'director_set_preview_version':
        if (params && (params.version_path || params.file_path || params.path || params.file_name)) {
          let targetPath = params.version_path || params.file_path || params.path;
          if (!targetPath && params.file_name && Array.isArray(this._previewVersionsData)) {
            const found = this._previewVersionsData.find(v => v.name === params.file_name);
            if (found) targetPath = found.path;
          }
          if (targetPath) {
            this.switchPreviewVersion(targetPath).then(() => {
              result.data = { status: 'ok', activePreview: targetPath, state: this.getFullState() };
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
            result = { status: 'error', error: `Version "${params.file_name}" not found in available previews`, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing version_path or file_name', requestId };
        }
        break;

      case 'director_generate_preview':
        if (window.electronAPI && typeof window.electronAPI.generateLocalPreview === 'function') {
          const genParams = {
            projectPath: this.projectPath,
            projectData: this.serializeProject(),
            currentPreviewPath: this.media && (this.media.video_preview || this.media.videoPreview),
            versionLabel: (params && params.version_label) || (params && params.label) || undefined,
            resolution: (params && params.resolution) || { w: 1920, h: 1080 },
            fps: (params && Number(params.fps)) || this.fps || 30,
            burnSubtitles: (params && params.burn_subtitles !== undefined) ? params.burn_subtitles : true
          };
          window.electronAPI.generateLocalPreview(genParams).then(async (genRes) => {
            if (genRes && genRes.success) {
              await this.refreshPreviewVersions();
              await this.switchPreviewVersion(genRes.filePath);
              result.data = { status: 'ok', ...genRes };
            } else {
              result = { status: 'error', error: (genRes && genRes.error) || 'Failed to generate preview', details: genRes };
            }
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
          result = { status: 'error', error: 'generateLocalPreview API not available', requestId };
        }
        break;

      case 'director_open_shortcuts':
        this.openShortcutsModal();
        result.data = { status: 'ok' };
        break;

      case 'director_close_modals':
        this.closeNewProjectModal();
        this.closeMediaSettingsModal();
        this.closePreviewVersionsModal();
        this.closeCharacterModal();
        this.closeImagePreviewModal();
        this.closeKeyframeReviewModal();
        this.closeShortcutsModal();
        this.closeMonitorMenu();
        this.closeProjectMenu();
        result.data = { status: 'ok' };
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
      shots: this.shots,
      cast: (typeof window !== 'undefined' && window.castManager && window.castManager.cast) ? window.castManager.cast : {},
      subtitles: (typeof window !== 'undefined' && window.timelineEngine && Array.isArray(window.timelineEngine.subtitles))
        ? window.timelineEngine.subtitles
        : ((window.subtitleEditor && Array.isArray(window.subtitleEditor.subtitles)) ? window.subtitleEditor.subtitles : []),
      selectedVoiceIndex: (typeof window !== 'undefined' && window.timelineEngine) ? window.timelineEngine.selectedVoiceIndex : -1,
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

    this.pushHistory(`Cambiar imagen inicio Plano ${shotId}`);
    s.image_path = imagePath;
    this.setDirty(true);

    if (imagePath && typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = toMedia(imagePath) + '?t=' + Date.now();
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

    this.pushHistory(`Cambiar imagen fin Plano ${shotId}`);
    s.end_image_path = endImagePath;
    this.setDirty(true);

    if (endImagePath && typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = toMedia(endImagePath) + '?t=' + Date.now();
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
    this.pushHistory('Añadir nuevo plano');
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
        cast: Array.isArray(params.cast) ? [...params.cast] : []
      };
      this.shots.push(newShot);
      this.shots.sort((a, b) => a.start_time - b.start_time);
      this.buildTimelineTrackShots();
    }
    this.broadcastState();
    return newShot;
  }

  /**
   * Adjusts the In-Point (start_time) of a shot with rolling adjacent trim.
   * If idx > 0, rolls the shared boundary between shots[idx-1] and shots[idx],
   * synchronously modifying shots[idx-1].end_time to keep the timeline contiguous.
   * If idx === 0, adjusts shots[0].start_time clamped between 0 and end_time - 1 frame.
   * @param {number} shotId ID of the shot to edit
   * @param {number|string} newIn Time in seconds or SMPTE string
   * @param {boolean} [recordHistory=true] Whether to push an undo state
   * @returns {boolean} Whether the adjustment was applied
   */
  applyShotInPoint(shotId, newIn, recordHistory = true) {
    const shotList = (typeof window !== 'undefined' && window.timelineEngine && window.timelineEngine.shots) || this.shots;
    if (!Array.isArray(shotList) || shotList.length === 0) return false;
    const idx = shotList.findIndex(s => s.id === shotId);
    if (idx === -1) return false;

    const fps = this.fps || 30.0;
    const minDur = 1.0 / fps;
    const shot = shotList[idx];
    const candidateSeconds = typeof newIn === 'number' ? newIn : parseTimeToSeconds(newIn, fps);

    if (recordHistory && typeof this.pushHistory === 'function') {
      this.pushHistory(`Ajustar Punto IN Plano #${shot.id || shotId}`);
    }

    if (idx > 0) {
      const prevShot = shotList[idx - 1];
      const minSeam = prevShot.start_time + minDur;
      const maxSeam = shot.end_time - minDur;
      const targetSeam = Number(Math.max(minSeam, Math.min(maxSeam, candidateSeconds)).toFixed(6));

      prevShot.end_time = targetSeam;
      prevShot.duration = Number((prevShot.end_time - prevShot.start_time).toFixed(6));
      shot.start_time = targetSeam;
      shot.duration = Number((shot.end_time - shot.start_time).toFixed(6));
    } else {
      const minSeam = 0.0;
      const maxSeam = shot.end_time - minDur;
      const targetSeam = Number(Math.max(minSeam, Math.min(maxSeam, candidateSeconds)).toFixed(6));

      shot.start_time = targetSeam;
      shot.duration = Number((shot.end_time - shot.start_time).toFixed(6));
    }

    if (typeof window !== 'undefined' && window.timelineEngine) {
      window.timelineEngine.shots = shotList;
      if (typeof window.timelineEngine.renderTrackShots === 'function') {
        window.timelineEngine.renderTrackShots();
      }
      if (typeof window.timelineEngine.notifyProjectChange === 'function') {
        window.timelineEngine.notifyProjectChange();
      }
    } else {
      this.shots = shotList;
      if (typeof this.setDirty === 'function') this.setDirty(true);
      if (typeof this.broadcastState === 'function') this.broadcastState();
    }

    if (typeof this.updateActiveShot === 'function') {
      this.updateActiveShot(shot);
    }
    return true;
  }

  /**
   * Adjusts the Out-Point (end_time) of a shot with rolling adjacent trim.
   * If idx < shots.length - 1, rolls the shared boundary between shots[idx] and shots[idx+1],
   * synchronously modifying shots[idx+1].start_time to keep the timeline contiguous.
   * If idx === shots.length - 1, adjusts shots[idx].end_time clamped between start_time + 1 frame and total duration.
   * @param {number} shotId ID of the shot to edit
   * @param {number|string} newOut Time in seconds or SMPTE string
   * @param {boolean} [recordHistory=true] Whether to push an undo state
   * @returns {boolean} Whether the adjustment was applied
   */
  applyShotOutPoint(shotId, newOut, recordHistory = true) {
    const shotList = (typeof window !== 'undefined' && window.timelineEngine && window.timelineEngine.shots) || this.shots;
    if (!Array.isArray(shotList) || shotList.length === 0) return false;
    const idx = shotList.findIndex(s => s.id === shotId);
    if (idx === -1) return false;

    const fps = this.fps || 30.0;
    const minDur = 1.0 / fps;
    const shot = shotList[idx];
    const totalDur = (typeof window !== 'undefined' && window.timelineEngine && window.timelineEngine.totalDuration) || this.totalDuration || 270.52;
    const candidateSeconds = typeof newOut === 'number' ? newOut : parseTimeToSeconds(newOut, fps);

    if (recordHistory && typeof this.pushHistory === 'function') {
      this.pushHistory(`Ajustar Punto OUT Plano #${shot.id || shotId}`);
    }

    if (idx < shotList.length - 1) {
      const nextShot = shotList[idx + 1];
      const minSeam = shot.start_time + minDur;
      const maxSeam = nextShot.end_time - minDur;
      const targetSeam = Number(Math.max(minSeam, Math.min(maxSeam, candidateSeconds)).toFixed(6));

      shot.end_time = targetSeam;
      shot.duration = Number((shot.end_time - shot.start_time).toFixed(6));
      nextShot.start_time = targetSeam;
      nextShot.duration = Number((nextShot.end_time - nextShot.start_time).toFixed(6));
    } else {
      const minSeam = shot.start_time + minDur;
      const maxSeam = totalDur;
      const targetSeam = Number(Math.max(minSeam, Math.min(maxSeam, candidateSeconds)).toFixed(6));

      shot.end_time = targetSeam;
      shot.duration = Number((shot.end_time - shot.start_time).toFixed(6));
    }

    if (typeof window !== 'undefined' && window.timelineEngine) {
      window.timelineEngine.shots = shotList;
      if (typeof window.timelineEngine.renderTrackShots === 'function') {
        window.timelineEngine.renderTrackShots();
      }
      if (typeof window.timelineEngine.notifyProjectChange === 'function') {
        window.timelineEngine.notifyProjectChange();
      }
    } else {
      this.shots = shotList;
      if (typeof this.setDirty === 'function') this.setDirty(true);
      if (typeof this.broadcastState === 'function') this.broadcastState();
    }

    if (typeof this.updateActiveShot === 'function') {
      this.updateActiveShot(shot);
    }
    return true;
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
