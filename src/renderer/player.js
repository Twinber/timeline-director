/**
 * Timeline Director Suite — La Mesa de Dirección de la Lira
 * Frame-Accurate Dual Playback Engine & Transport Controller
 */

// ============================================================================
// 1. Frame-Accurate SMPTE Timecode Math (Delegated to TimecodeUtils)
// ============================================================================

const _TimecodeUtils = (typeof window !== 'undefined' && window.TimecodeUtils)
  ? window.TimecodeUtils
  : (typeof require !== 'undefined' ? require('./timecode_utils.js') : null);

const TakesManager = (typeof window !== 'undefined' && window.TakesManager)
  ? window.TakesManager
  : (typeof require !== 'undefined' ? (function () { try { return require('./takes_manager.js'); } catch (_) { return null; } })() : null);

const PreviewManager = (typeof window !== 'undefined' && window.PreviewManager)
  ? window.PreviewManager
  : (typeof require !== 'undefined' ? (function () { try { return require('./preview_manager.js'); } catch (_) { return null; } })() : null);

const secondsToSMPTE = _TimecodeUtils ? _TimecodeUtils.secondsToSMPTE : function (seconds, fps = 30.0) {
  if (typeof seconds !== 'number' || isNaN(seconds) || seconds < 0) seconds = 0;
  const safeFps = Number(fps) || 30.0;
  const totalFrames = Math.floor(seconds * safeFps + 0.0001);
  const fph = Math.round(safeFps * 3600);
  const fpm = Math.round(safeFps * 60);
  const framesPerSec = Math.round(safeFps);
  const hh = Math.floor(totalFrames / fph);
  const remH = totalFrames % fph;
  const mm = Math.floor(remH / fpm);
  const remM = remH % fpm;
  const ss = Math.floor(remM / framesPerSec);
  const ff = remM % framesPerSec;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
};

const formatSMPTE = _TimecodeUtils ? _TimecodeUtils.formatSMPTE : secondsToSMPTE;
const parseTimeToSeconds = _TimecodeUtils ? _TimecodeUtils.parseTimeToSeconds : function (timeInput, fps = 30.0) {
  if (typeof timeInput === 'number') return isNaN(timeInput) ? 0 : Math.max(0, timeInput);
  if (typeof timeInput !== 'string') return 0;
  const clean = timeInput.trim();
  if (!clean) return 0;
  const safeFps = Number(fps) || 30.0;
  if (clean.includes(':')) {
    const parts = clean.split(':').map((p) => parseFloat(p) || 0);
    if (parts.length === 4) return (((parts[0] * 3600) + (parts[1] * 60) + parts[2]) * safeFps + parts[3]) / safeFps;
    if (parts.length === 3) return (parts[0] * 3600) + (parts[1] * 60) + parts[2];
    if (parts.length === 2) return (parts[0] * 60) + parts[1];
  }
  const num = parseFloat(clean.replace(/[^\d.-]/g, ''));
  return isNaN(num) ? 0 : Math.max(0, num);
};

const smpteToSeconds = _TimecodeUtils ? _TimecodeUtils.smpteToSeconds : function (smpte, fps = 30.0) {
  return parseTimeToSeconds(smpte, fps);
};

const escapeHtml = _TimecodeUtils ? _TimecodeUtils.escapeHtml : function (str) {
  if (typeof str !== 'string') return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
};

// ============================================================================
// 2. Dynamic Project Loader (No Hardcoded Default Project)
// ============================================================================

const CANONICAL_PROJECT_DEFAULT_PATH = null;

function getCanonicalProjectFallback() {
  return null;
}

const CANONICAL_SHOTS = [];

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
    this.totalDuration = 0.0;
    this.totalFrames = 0;

    // Playback state
    this.mode = 'MODE_A'; // 'MODE_A' (MP4 Video) | 'MODE_B' (WAV Audio + Canvas)
    this.state = 'PAUSED'; // 'PAUSED' | 'FORWARD' | 'REVERSE'
    this.shuttleSpeed = 0;
    this.currentTime = 0.0;
    this.bpmSnapEnabled = true;
    this.bpm = 120.0;

    // Delegated Managers
    this.takesManager = typeof TakesManager !== 'undefined' ? new TakesManager(this) : null;
    this.previewManager = typeof PreviewManager !== 'undefined' ? new PreviewManager(this) : null;
    this.inspectorManager = typeof InspectorManager !== 'undefined' ? new InspectorManager(this) : null;

    // Project metadata & persistence
    this.hasProject = false;
    this.projectPath = null;
    this.projectName = '';
    this.isDirty = false;
    this.media = {};

    // Shot list, effects & active shot
    this.shots = [];
    this.effects = [];
    this.activeShotIndex = 0;
    this.imagesCache = new Map();

    // DOM Elements
    this.video = document.getElementById('video-preview');
    this.audio = document.getElementById('audio-master');
    this.canvas = document.getElementById('keyframe-canvas');
    this.montageVideoPlayer = document.getElementById('montage-video-player');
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
    this.welcomeEmptyState = document.getElementById('welcome-empty-state');
    this.btnWelcomeNew = document.getElementById('btn-welcome-new');
    this.btnWelcomeOpen = document.getElementById('btn-welcome-open');
    this.shotOverlayEl = document.getElementById('shot-overlay');
    this.audioDurationDisplay = document.getElementById('audio-duration-display');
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

    // Inspector Elements (delegated to InspectorManager)
    this.shotIdBadge = this.inspectorManager?.shotIdBadge || document.getElementById('shot-id-badge');
    this.shotTitleInput = this.inspectorManager?.shotTitleInput || document.getElementById('shot-title-input');
    this.actionShotIdBadge = this.inspectorManager?.actionShotIdBadge || document.getElementById('action-shot-id-badge');
    this.actionShotTitle = this.inspectorManager?.actionShotTitle || document.getElementById('action-shot-title');
    this.shotInDisplay = this.inspectorManager?.shotInDisplay || document.getElementById('shot-in-display');
    this.shotOutDisplay = this.inspectorManager?.shotOutDisplay || document.getElementById('shot-out-display');
    this.shotThumbImg = this.inspectorManager?.shotThumbImg || document.getElementById('shot-thumb-img');
    this.shotThumbPlaceholder = this.inspectorManager?.shotThumbPlaceholder || document.getElementById('shot-thumb-placeholder');
    this.shotThumbBox = this.inspectorManager?.shotThumbBox || document.getElementById('shot-thumbnail-box');
    this.btnEditStartImg = this.inspectorManager?.btnEditStartImg || document.getElementById('btn-edit-start-img');
    this.btnRemoveStartImg = this.inspectorManager?.btnRemoveStartImg || document.getElementById('btn-remove-start-img');

    this.shotEndThumbImg = this.inspectorManager?.shotEndThumbImg || document.getElementById('shot-end-thumb-img');
    this.shotEndThumbPlaceholder = this.inspectorManager?.shotEndThumbPlaceholder || document.getElementById('shot-end-thumb-placeholder');
    this.shotEndThumbBox = this.inspectorManager?.shotEndThumbBox || document.getElementById('shot-end-thumbnail-box');
    this.btnEditEndImg = this.inspectorManager?.btnEditEndImg || document.getElementById('btn-edit-end-img');
    this.btnRemoveEndImg = this.inspectorManager?.btnRemoveEndImg || document.getElementById('btn-remove-end-img');
    this.shotPromptStartInput = this.inspectorManager?.shotPromptStartInput || document.getElementById('shot-prompt-start-input');
    this.shotPromptEndInput = this.inspectorManager?.shotPromptEndInput || document.getElementById('shot-prompt-end-input');
    this.pendingKeyframeCandidate = null;
    this.shotPromptInput = this.inspectorManager?.shotPromptInput || document.getElementById('shot-prompt-input');
    this.checkHasSinging = this.inspectorManager?.checkHasSinging || document.getElementById('check-has-singing');
    this.marginPrerollVal = this.inspectorManager?.marginPrerollVal || document.getElementById('margin-preroll-val');
    this.marginPostrollVal = this.inspectorManager?.marginPostrollVal || document.getElementById('margin-postroll-val');
    this.marginPaddedRange = this.inspectorManager?.marginPaddedRange || document.getElementById('margin-padded-range');
    this.shotDirectorNotesInput = this.inspectorManager?.shotDirectorNotesInput || document.getElementById('shot-director-notes-input');
    this.shotNotesSavedBadge = this.inspectorManager?.shotNotesSavedBadge || document.getElementById('shot-notes-saved-badge');

    // Workspace Mode Elements (Plan / Rodaje / Montaje)
    this.workspaceMode = 'plan'; // 'plan' | 'composition' | 'montage'
    this.btnModePlan = document.getElementById('btn-switch-mode-plan') || document.getElementById('btn-mode-plan');
    this.btnModeComp = document.getElementById('btn-switch-mode-comp') || document.getElementById('btn-mode-composition');
    this.btnModeMontage = document.getElementById('btn-switch-mode-montage');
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

    // Voice Inspector Elements (delegated to InspectorManager)
    this.tabBtnVoice = this.inspectorManager?.tabBtnVoice || document.getElementById('tab-btn-voice');
    this.voxBadge = this.inspectorManager?.voxBadge || document.getElementById('vox-badge');
    this.voxTimeRange = this.inspectorManager?.voxTimeRange || document.getElementById('vox-time-range');
    this.voxSingerSelect = this.inspectorManager?.voxSingerSelect || document.getElementById('voice-singer-select');
    this.voxColorDot = this.inspectorManager?.voxColorDot || document.getElementById('vox-color-dot');
    this.voxTextInput = this.inspectorManager?.voxTextInput || document.getElementById('voice-text-input');
    this.voxInDisplay = this.inspectorManager?.voxInDisplay || document.getElementById('vox-in-display');
    this.voxOutDisplay = this.inspectorManager?.voxOutDisplay || document.getElementById('vox-out-display');
    this.btnVoxAdd = this.inspectorManager?.btnVoxAdd || document.getElementById('btn-vox-add');
    this.btnVoxSplit = this.inspectorManager?.btnVoxSplit || document.getElementById('btn-vox-split');
    this.btnVoxDelete = this.inspectorManager?.btnVoxDelete || document.getElementById('btn-vox-delete');
    this.btnAddVoice = this.inspectorManager?.btnAddVoice || document.getElementById('btn-add-voice');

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

      // 4. Timeline voice selection updates voice inspector and lyrics HUD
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
          // Merge to preserve rich properties (subtakes, prompts, video_clips, etc.)
          for (const ns of newShots) {
            const existing = this.shots.find(s => s.id === ns.id);
            if (existing) {
              for (const [key, val] of Object.entries(ns)) {
                if (val !== undefined) {
                  existing[key] = val;
                }
              }
            } else {
              this.shots.push(ns);
            }
          }
          const current = this.shots[this.activeShotIndex] || this.getShotAtTime(this.currentTime);
          if (current) {
            this.updateActiveShot(current);
          }
        }
        this.setDirty(true);
        this.broadcastState();
      });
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
        if (this.workspaceMode !== 'montage' && this.mode === 'MODE_A' && this.state !== 'REVERSE') {
          this.currentTime = this.video.currentTime;
          this.updateUI(this.currentTime);
        }
      });
      this.video.addEventListener('ended', () => {
        if (this.workspaceMode !== 'montage') this.handlePlaybackEnd();
      });
    }

    if (this.audio) {
      this.audio.addEventListener('timeupdate', () => {
        if (this.workspaceMode !== 'montage' && this.mode === 'MODE_B' && this.state !== 'REVERSE') {
          this.currentTime = this.audio.currentTime;
          this.updateUI(this.currentTime);
          this.renderCanvasFrame(this.currentTime);
        }
      });
      this.audio.addEventListener('ended', () => {
        if (this.workspaceMode !== 'montage') this.handlePlaybackEnd();
      });
    }

    if (this.montageVideoPlayer) {
      this.montageVideoPlayer.addEventListener('timeupdate', () => {
        if (this.workspaceMode === 'montage' && this.state !== 'REVERSE') {
          this.currentTime = this.montageVideoPlayer.currentTime;
          this.updateUI(this.currentTime);
        }
      });
      this.montageVideoPlayer.addEventListener('ended', () => {
        if (this.workspaceMode === 'montage') this.handlePlaybackEnd();
      });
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
    this.enterEmptyState();
  }

  enterEmptyState() {
    this.pause();
    this.hasProject = false;
    this.projectPath = null;
    this.projectName = '';
    this.fps = 30.0;
    this.frameDuration = 1.0 / this.fps;
    this.bpm = 120.0;
    this.totalDuration = 0.0;
    this.totalFrames = 0;
    this.currentTime = 0.0;
    this.media = {};
    this.shots = [];
    this.effects = [];
    this.activeShotIndex = 0;
    this.currentShot = null;
    this.undoStack = [];
    this.redoStack = [];
    this.lastSavedProjectSnapshot = null;
    this.setDirty(false);

    this.loadMediaSources();
    this.imagesCache.clear();
    this.buildTimelineTrackShots();
    this.buildTimelineRulerTicks();

    if (window.timelineEngine) {
      window.timelineEngine.totalDuration = 0.0;
      window.timelineEngine.fps = this.fps;
      window.timelineEngine.bpm = this.bpm;
      window.timelineEngine.shots = [];
      window.timelineEngine.effects = [];
      window.timelineEngine.subtitles = [];
      window.timelineEngine.scoreData = null;
      window.timelineEngine.scoreSections = [];
      window.timelineEngine.activeShotId = null;
      if (typeof window.timelineEngine.render === 'function') {
        window.timelineEngine.render();
      }
    }

    if (window.castManager) {
      if (typeof window.castManager.loadCast === 'function') {
        window.castManager.loadCast({});
      } else {
        window.castManager.cast = {};
      }
      if (typeof this.renderCastInspector === 'function') {
        this.renderCastInspector();
      }
    }

    if (window.subtitleEditor) {
      window.subtitleEditor.subtitles = [];
      if (typeof window.subtitleEditor.renderList === 'function') {
        window.subtitleEditor.renderList();
      }
    }

    if (this.welcomeEmptyState) {
      this.welcomeEmptyState.style.display = 'flex';
    }
    if (this.shotOverlayEl) {
      this.shotOverlayEl.style.display = 'none';
    }
    if (this.lyricsOverlay) {
      this.lyricsOverlay.style.display = 'none';
    }
    if (this.viewerWatermark) {
      this.viewerWatermark.style.display = 'none';
    }

    if (this.shotIdBadge) this.shotIdBadge.textContent = '--';
    if (this.actionShotIdBadge) this.actionShotIdBadge.textContent = '--';
    if (this.shotTitleInput) this.shotTitleInput.value = '';
    if (this.actionShotTitle) this.actionShotTitle.textContent = 'Sin plano activo';
    if (this.shotOverlayTitle) this.shotOverlayTitle.textContent = '';

    this.updateProjectHeaderUI();
    this.updateTimelineMetaUI();
    this.updateUI(0.0);
    if (this.takesManager && typeof this.takesManager.updateMontageButtonState === 'function') {
      this.takesManager.updateMontageButtonState();
    }
    this.broadcastState();
  }

  updateTimelineMetaUI() {
    if (this.audioDurationDisplay) {
      const dur = Number(this.totalDuration) || 0;
      this.audioDurationDisplay.textContent = `${secondsToSMPTE(dur, this.fps)} / ${dur.toFixed(2)}s`;
    }
    if (typeof document !== 'undefined') {
      const btnBpmSnap = document.getElementById('btn-bpm-snap');
      if (btnBpmSnap) {
        const bpm = this.bpm || 120;
        btnBpmSnap.innerHTML = `<span class="snap-dot ${this.bpmSnapEnabled ? 'active' : ''}"></span> SNAP: ${bpm} BPM · 4/4 (${this.bpmSnapEnabled ? 'Activo' : 'Inactivo'})`;
      }
      const rulerBottom = document.querySelector('#ruler-header .ruler-header-bottom');
      if (rulerBottom) {
        rulerBottom.innerHTML = `<span class="track-icon">🎼</span> ${this.bpm || 120} BPM`;
      }
    }
  }

  loadProject(projectData, filePath = null) {
    if (!projectData || typeof projectData !== 'object') {
      console.error('[Player] Invalid projectData provided to loadProject');
      return false;
    }

    this.hasProject = true;
    this.projectPath = filePath || null;
    this.projectName = projectData.name || projectData.project_name || 'Sin Título';
    this.fps = Number(projectData.fps) || 30.0;
    this.frameDuration = 1.0 / this.fps;
    this.bpm = Number(projectData.bpm) || 120.0;
    this.totalDuration = Number(projectData.duration) || (projectData.media && Number(projectData.media.duration_seconds)) || 60.0;
    this.totalFrames = Math.floor(this.totalDuration * this.fps + 0.0001);

    if (this.welcomeEmptyState) {
      this.welcomeEmptyState.style.display = 'none';
    }
    if (this.shotOverlayEl) {
      this.shotOverlayEl.style.display = '';
    }
    if (this.viewerWatermark) {
      this.viewerWatermark.style.display = '';
    }

    this.media = projectData.media ? JSON.parse(JSON.stringify(projectData.media)) : {};
    this.shots = Array.isArray(projectData.shots) ? JSON.parse(JSON.stringify(projectData.shots)) : [];
    this.effects = Array.isArray(projectData.effects) ? JSON.parse(JSON.stringify(projectData.effects)) : [];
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
      window.timelineEngine.effects = JSON.parse(JSON.stringify(this.effects || []));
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
    this.updateTimelineMetaUI();
    if (this.takesManager) {
      if (this.montageVideoPlayer) this.montageVideoPlayer.removeAttribute('data-loaded-path');
      if (typeof this.takesManager.updateMontageButtonState === 'function') {
        this.takesManager.updateMontageButtonState();
      }
      if (typeof this.takesManager.refreshMontageAvailability === 'function') {
        this.takesManager.refreshMontageAvailability().catch(() => {});
      }
    }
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
          : []),
      effects: (window.timelineEngine && Array.isArray(window.timelineEngine.effects))
        ? JSON.parse(JSON.stringify(window.timelineEngine.effects))
        : JSON.parse(JSON.stringify(this.effects || []))
    };
  }

  setDirty(isDirty) {
    this.isDirty = Boolean(isDirty);
    this.updateProjectHeaderUI();
    this.updateHistoryButtonsUI();
  }

  updateProjectHeaderUI() {
    if (typeof document === 'undefined') return;
    const label = this.hasProject ? (this.projectName || 'Sin Título') : 'Sin proyecto';
    if (this.projectNameDisplay) {
      this.projectNameDisplay.textContent = label;
    }
    if (this.projectDirtyIndicator) {
      this.projectDirtyIndicator.style.display = this.isDirty ? 'inline-block' : 'none';
    }
    const dirtyMark = this.isDirty ? ' •' : '';
    document.title = `LA MESA DE DIRECCIÓN — [${label}${dirtyMark}]`;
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
        : ((window.subtitleEditor && Array.isArray(window.subtitleEditor.subtitles)) ? JSON.parse(JSON.stringify(window.subtitleEditor.subtitles)) : []),
      effects: (window.timelineEngine && Array.isArray(window.timelineEngine.effects))
        ? JSON.parse(JSON.stringify(window.timelineEngine.effects))
        : JSON.parse(JSON.stringify(this.effects || []))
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

    // 1. Restore shots & effects
    this.shots = JSON.parse(JSON.stringify(snapshot.shots));
    if (Array.isArray(snapshot.effects)) {
      this.effects = JSON.parse(JSON.stringify(snapshot.effects));
    }

    // 2. Synchronize with timeline engine
    if (window.timelineEngine) {
      window.timelineEngine.shots = JSON.parse(JSON.stringify(this.shots));
      if (Array.isArray(snapshot.effects)) {
        window.timelineEngine.effects = JSON.parse(JSON.stringify(this.effects));
      }
      if ((window.timelineEngine.timelineMode === 'takes' || window.timelineEngine.timelineMode === 'montage') && typeof window.timelineEngine.renderTrackTakes === 'function') {
        window.timelineEngine.renderTrackTakes();
      } else if (typeof window.timelineEngine.renderTrackShots === 'function') {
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

    if (this.takesManager && typeof this.takesManager.updateMontageButtonState === 'function') {
      this.takesManager.updateMontageButtonState();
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
    if (!this.hasProject) {
      if (typeof this.showHistoryToast === 'function') {
        this.showHistoryToast('Crea o abre un proyecto antes de guardar');
      }
      return { success: false, error: 'No hay proyecto activo' };
    }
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
    if (this.btnWelcomeNew) {
      this.btnWelcomeNew.addEventListener('click', () => {
        this.newProject();
      });
    }
    if (this.btnWelcomeOpen) {
      this.btnWelcomeOpen.addEventListener('click', () => {
        this.openProject();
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
            const name = item.name || item.path.split(/[\\/]/).pop().replace('.json', '');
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
    if (this.montageVideoPlayer) {
      this.montageVideoPlayer.pause();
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

    if (this.workspaceMode === 'montage' && this.montageVideoPlayer) {
      this.video.pause();
      this.audio.pause();
      if (this.compVideoPlayer) this.compVideoPlayer.pause();
      if (this.takesManager && typeof this.takesManager.syncMontageView === 'function') {
        this.takesManager.syncMontageView(this.currentTime);
      }
      this.montageVideoPlayer.muted = false;
      this.montageVideoPlayer.playbackRate = speed;
      this.montageVideoPlayer.play().catch((err) => console.warn('Montage play error:', err));
    } else if (this.mode === 'MODE_A') {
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
    if (this.montageVideoPlayer) {
      this.montageVideoPlayer.pause();
      this.montageVideoPlayer.muted = true;
    }
    if (this.montageVideoPlayer) {
      this.montageVideoPlayer.pause();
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

    if (this.workspaceMode === 'montage' && this.montageVideoPlayer) {
      try {
        this.montageVideoPlayer.currentTime = clamped;
      } catch (_) {}
      if (this.takesManager && typeof this.takesManager.syncMontageView === 'function') {
        this.takesManager.syncMontageView(clamped);
      }
    } else if (this.mode === 'MODE_A') {
      if (this.video && this.video.getAttribute && this.video.getAttribute('src')) {
        try { this.video.currentTime = clamped; } catch (_) {}
      }
    } else {
      if (this.audio && this.audio.getAttribute && this.audio.getAttribute('src')) {
        try { this.audio.currentTime = clamped; } catch (_) {}
      }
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
    if (!this.canvas || !this.ctx) return;
    if (!this.hasProject) {
      this.ctx.fillStyle = '#0a0b10';
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      return;
    }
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
      const percent = this.totalDuration > 0
        ? Math.min(100, Math.max(0, (time / this.totalDuration) * 100))
        : 0;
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

    // Current bar computation based on project BPM and duration (4/4 time signature)
    const barDuration = (60.0 / (this.bpm || 120.0)) * 4.0;
    const totalBars = this.totalDuration > 0 ? Math.max(1, Math.ceil(this.totalDuration / barDuration)) : 0;
    const currentBar = totalBars > 0 ? Math.min(totalBars, Math.floor(time / barDuration) + 1) : 0;
    if (this.currentBarDisplay) {
      this.currentBarDisplay.textContent = totalBars > 0 ? `COMPÁS ${currentBar} / ${totalBars}` : 'COMPÁS — / —';
    }

    // Dynamic score section HUD update matching the Partitura track
    this.updateHUDScoreSection(time);

    // Active shot detection & update
    const shot = this.getShotAtTime(time);
    if (shot) {
      this.updateActiveShot(shot);
    }

    // Dynamic lyrics HUD update in viewer stage
    this.updateLyricsOverlay(time);

    // Sync composition / montage views in real-time
    this.syncCompositionView(time);
    if (this.workspaceMode === 'montage' && this.takesManager && typeof this.takesManager.syncMontageView === 'function') {
      this.takesManager.syncMontageView(time);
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
    if (this.inspectorManager) {
      return this.inspectorManager.updateActiveShot(shot);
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
    if (this.inspectorManager) {
      return this.inspectorManager.switchInspectorTab(tabId);
    }
  }

  updateVoiceInspector(seg, idx) {
    if (this.inspectorManager) {
      return this.inspectorManager.updateVoiceInspector(seg, idx);
    }
  }

  refreshVoiceInspector() {
    if (this.inspectorManager) {
      return this.inspectorManager.refreshVoiceInspector();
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
    // 1. Voice segment takes priority if on voice tab or explicitly selected voice
    const isVoiceTab = (typeof document !== 'undefined') &&
      (document.getElementById('tab-btn-voice')?.classList.contains('active') ||
       document.getElementById('tab-voice')?.classList.contains('active'));
    const isExplicitVoice = (window.timelineEngine && window.timelineEngine.lastSelectedTrack === 'voice') || isVoiceTab;

    if (isExplicitVoice && window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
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

    // 2. Selected shot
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
          for (let i = 0; i < this.shots.length; i++) {
            this.shots[i].id = i + 1;
          }
        }
      }
      this.setDirty(true);
      this.buildTimelineTrackShots();
      const newActive = this.getShotAtTime(this.currentTime) || this.shots[0];
      this.currentShot = newActive;
      this.updateInspectorForShot(newActive);
      this.showHistoryToast(`🗑️ Plano #${selectedShotId} eliminado y planos re-enumerados`);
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
      if ((this.workspaceMode === 'composition' || this.workspaceMode === 'montage') && typeof window.timelineEngine.renderTrackTakes === 'function') {
        window.timelineEngine.renderTrackTakes();
      } else if (typeof window.timelineEngine.renderTrackShots === 'function') {
        window.timelineEngine.renderTrackShots();
      }
      return;
    }

    if (!this.laneShotsContent || typeof document === 'undefined' || typeof document.createElement !== 'function') return;
    this.laneShotsContent.innerHTML = '';
    if (this.totalDuration <= 0) return;
    for (const shot of this.shots) {
      const block = document.createElement('div');
      block.className = 'shot-block';
      if (!block.dataset) block.dataset = {};
      block.dataset.shotId = String(shot.id);

      const leftPercent = (shot.start_time / this.totalDuration) * 100;
      const widthPercent = (shot.duration / this.totalDuration) * 100;
      block.style.left = `${leftPercent}%`;
      block.style.width = `${Math.max(1.2, widthPercent)}%`;

      const dur = typeof shot.duration === 'number' ? shot.duration : (typeof shot.end_time === 'number' && typeof shot.start_time === 'number' ? shot.end_time - shot.start_time : 0);
      block.innerHTML = `
        <div class="shot-block-info">
          <span class="shot-block-title">#${String(shot.id).padStart(2, '0')} ${shot.name || shot.title}</span>
          <span class="shot-block-time">${secondsToSMPTE(shot.start_time)} (${dur.toFixed(1)}s)</span>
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
    if (this.totalDuration <= 0) return;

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

        // Cycle Workspace Mode (Plan -> Rodaje -> Montaje when available) with KeyM
        if (e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault();
          const hasMontage = this.takesManager && this.takesManager.areAllShotsValidated() && this.takesManager.hasMontageVideo();
          let nextMode = 'plan';
          if (this.workspaceMode === 'plan') {
            nextMode = 'composition';
          } else if (this.workspaceMode === 'composition') {
            nextMode = hasMontage ? 'montage' : 'plan';
          } else {
            nextMode = 'plan';
          }
          this.setWorkspaceMode(nextMode);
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

  }

  // ==========================================================================
  // Inspector & Cast Delegation (InspectorManager)
  // ==========================================================================

  renderReferenceImages(shot) {
    if (this.inspectorManager) return this.inspectorManager.renderReferenceImages(shot);
  }

  openImagePreviewModal(imagePath, title) {
    if (this.inspectorManager) return this.inspectorManager.openImagePreviewModal(imagePath, title);
  }

  closeImagePreviewModal() {
    if (this.inspectorManager) return this.inspectorManager.closeImagePreviewModal();
  }

  showKeyframeReviewModal(data) {
    if (this.inspectorManager) return this.inspectorManager.showKeyframeReviewModal(data);
  }

  closeKeyframeReviewModal() {
    if (this.inspectorManager) return this.inspectorManager.closeKeyframeReviewModal();
  }

  acceptKeyframeCandidate() {
    if (this.inspectorManager) return this.inspectorManager.acceptKeyframeCandidate();
  }

  rejectKeyframeCandidate() {
    if (this.inspectorManager) return this.inspectorManager.rejectKeyframeCandidate();
  }

  showQueueToast(message, isSuccess = true) {
    if (this.inspectorManager) return this.inspectorManager.showQueueToast(message, isSuccess);
  }

  bindCastEvents() {
    if (this.inspectorManager) return this.inspectorManager.bindCastEvents();
  }

  updateModalAssetPreview(filePath, imgElement, placeholderElement) {
    if (this.inspectorManager) return this.inspectorManager.updateModalAssetPreview(filePath, imgElement, placeholderElement);
  }

  switchCharacterModalTab(tabName) {
    if (this.inspectorManager) return this.inspectorManager.switchCharacterModalTab(tabName);
  }

  renderCharacterLibraryGrid() {
    if (this.inspectorManager) return this.inspectorManager.renderCharacterLibraryGrid();
  }

  openCharacterModal(charName = null) {
    if (this.inspectorManager) return this.inspectorManager.openCharacterModal(charName);
  }

  closeCharacterModal() {
    if (this.inspectorManager) return this.inspectorManager.closeCharacterModal();
  }

  saveCharacterFromModal() {
    if (this.inspectorManager) return this.inspectorManager.saveCharacterFromModal();
  }

  renderCastInspector() {
    if (this.inspectorManager) return this.inspectorManager.renderCastInspector();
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
    if (this.newProjBpm) this.newProjBpm.value = '120';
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
    const bpm = (this.newProjBpm && Number(this.newProjBpm.value)) || 120.0;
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
  // Video Preview Versions & Monitor Dropdown (Delegated to PreviewManager)
  // ==========================================================================

  bindPreviewVersionEvents() {
    if (this.previewManager) {
      this.previewManager.init();
    }
  }

  bindMonitorDropdownEvents() {
    // Handled in previewManager.init()
  }

  openMonitorMenu() {
    if (this.previewManager) {
      return this.previewManager.openMonitorMenu();
    }
  }

  closeMonitorMenu() {
    if (this.previewManager) {
      return this.previewManager.closeMonitorMenu();
    }
  }

  updateMonitorDropdownDisplay() {
    if (this.previewManager) {
      return this.previewManager.updateMonitorDropdownDisplay();
    }
  }

  // ==========================================================================
  // Modo Composición / Rodaje (Delegated to TakesManager)
  // ==========================================================================

  bindCompositionEvents() {
    if (this.takesManager) {
      this.takesManager.init();
    }
  }

  setWorkspaceMode(mode) {
    if (this.takesManager) {
      return this.takesManager.setWorkspaceMode(mode);
    }
    this.workspaceMode = mode === 'composition' ? 'composition' : 'plan';
    this.broadcastState();
  }

  syncCompositionView(time) {
    if (this.takesManager) {
      return this.takesManager.syncCompositionView(time);
    }
  }

  renderCompositionView() {
    if (this.takesManager) {
      return this.takesManager.renderCompositionView();
    }
  }

  toggleValidateShot(targetShot = null) {
    if (this.takesManager) {
      return this.takesManager.toggleValidateShot(targetShot);
    }
  }

  updateValidateShotButtons(shot) {
    if (this.takesManager) {
      return this.takesManager.updateValidateShotButtons(shot);
    }
  }

  updateTakeSelector(shot) {
    if (this.takesManager) {
      return this.takesManager.updateTakeSelector(shot);
    }
  }

  syncTakePromptPopover(shot) {
    if (this.takesManager) {
      return this.takesManager.syncTakePromptPopover(shot);
    }
  }

  openPreviewVersionsModal(focusGenerator = false) {
    if (this.previewManager) {
      return this.previewManager.openPreviewVersionsModal(focusGenerator);
    }
  }

  closePreviewVersionsModal() {
    if (this.previewManager) {
      return this.previewManager.closePreviewVersionsModal();
    }
  }

  async refreshPreviewVersions() {
    if (this.previewManager) {
      return this.previewManager.refreshPreviewVersions();
    }
  }

  async switchPreviewVersion(newPath) {
    if (this.previewManager) {
      return this.previewManager.switchPreviewVersion(newPath);
    }
  }

  async startLocalPreviewGeneration() {
    if (this.previewManager) {
      return this.previewManager.startLocalPreviewGeneration();
    }
  }

  handlePreviewProgress(data) {
    if (this.previewManager) {
      return this.previewManager.handlePreviewProgress(data);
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
            const isEnd = Boolean(params.is_end_image || params.end_image_path !== undefined);
            const targetPath = params.end_image_path !== undefined ? params.end_image_path : params.image_path;
            if (isEnd) {
              s = this.setShotEndImage(Number(params.shot_id), targetPath);
              if (params.prompt_end !== undefined || params.prompt !== undefined) {
                s.prompt_end = params.prompt_end !== undefined ? params.prompt_end : params.prompt;
              }
              result.data = { shot_id: s.id, end_image_path: s.end_image_path, prompt_end: s.prompt_end };
            } else {
              s = this.setShotImage(Number(params.shot_id), targetPath);
              if (params.prompt_start !== undefined || params.prompt !== undefined) {
                s.prompt_start = params.prompt_start !== undefined ? params.prompt_start : params.prompt;
              }
              result.data = { shot_id: s.id, image_path: s.image_path, prompt_start: s.prompt_start };
            }
            if (params.prompt_start !== undefined) s.prompt_start = params.prompt_start;
            if (params.prompt_end !== undefined) s.prompt_end = params.prompt_end;

            // Immediately update inspector and broadcast
            const activeShot = this.getShotAtTime(this.currentTime);
            if ((activeShot && activeShot.id === s.id) || (this.currentShot && this.currentShot.id === s.id)) {
              if (typeof this.updateActiveShot === 'function') {
                this.updateActiveShot(s);
              }
            }
            this.setDirty(true);
            if (typeof this.broadcastState === 'function') {
              this.broadcastState();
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

      case 'director_update_subtake':
      case 'director_update_shot':
        if (params && params.shot_id !== undefined) {
          const sid = Number(params.shot_id);
          const s = this.shots.find(sh => sh.id === sid);
          if (s) {
            const subId = params.subtake_id !== undefined ? String(params.subtake_id) : (params.patch && params.patch.subtake_id !== undefined ? String(params.patch.subtake_id) : null);

            // Subtake-specific atomic update
            if (subId && Array.isArray(s.subtakes) && s.subtakes.length > 0) {
              const targetSub = s.subtakes.find(sub => String(sub.id).toLowerCase() === subId.toLowerCase());
              if (!targetSub) {
                result = { status: 'error', error: `Subtake ${subId} not found in Shot ${sid}`, requestId };
                break;
              }
              this.pushHistory(`Actualizar subtoma #${sid}${subId}`);
              const patch = params.patch || params.updates || { ...params };
              delete patch.shot_id;
              delete patch.subtake_id;
              delete patch.action;
              delete patch.requestId;

              if (patch.video_path) {
                targetSub.video_path = patch.video_path;
                if (!Array.isArray(targetSub.video_clips)) {
                  targetSub.video_clips = [];
                }
                if (!targetSub.video_clips.includes(patch.video_path)) {
                  targetSub.video_clips.push(patch.video_path);
                }
                delete patch.video_path;
              }

              for (const [key, val] of Object.entries(patch)) {
                if (val !== undefined) {
                  targetSub[key] = val;
                }
              }

              if (typeof window !== 'undefined' && window.timelineEngine && Array.isArray(window.timelineEngine.shots)) {
                const engShot = window.timelineEngine.shots.find(sh => sh.id === sid);
                if (engShot && Array.isArray(engShot.subtakes)) {
                  const engSub = engShot.subtakes.find(sub => String(sub.id).toLowerCase() === subId.toLowerCase());
                  if (engSub) {
                    Object.assign(engSub, targetSub);
                  }
                }
              }

              if (typeof this.buildTimelineTrackShots === 'function') {
                this.buildTimelineTrackShots();
              }
              if (this.takesManager && typeof this.takesManager.syncCompositionView === 'function') {
                this.takesManager.syncCompositionView(this.currentTime);
              }
              this.setDirty(true);
              if (typeof this.broadcastState === 'function') {
                this.broadcastState();
              }
              result.data = { shot_id: sid, subtake: targetSub };
              break;
            }

            // Normal shot update
            this.pushHistory(`Actualizar plano ${sid}`);
            const patch = params.patch || params.updates || { ...params };
            delete patch.shot_id;
            delete patch.subtake_id;
            delete patch.action;
            delete patch.requestId;

            // Defensive filtering: never allow subtake files inside shot.video_clips
            if (Array.isArray(patch.video_clips) && Array.isArray(s.subtakes) && s.subtakes.length > 0) {
              patch.video_clips = patch.video_clips.filter(p => {
                return !s.subtakes.some(sub => {
                  if (sub.video_path === p) return true;
                  if (Array.isArray(sub.video_clips) && sub.video_clips.includes(p)) return true;
                  const subIdStr = String(sub.id).toLowerCase();
                  const base = String(p).toLowerCase();
                  return base.includes(`_${subIdStr}_`) || base.includes(`_${sid}${subIdStr}_`) || base.includes(`shot_${String(sid).padStart(2, '0')}${subIdStr}`);
                });
              });
            }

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
            for (const [key, val] of Object.entries(patch)) {
              if (val !== undefined) {
                s[key] = val;
              }
            }
            if (typeof window !== 'undefined' && window.timelineEngine && Array.isArray(window.timelineEngine.shots)) {
              const engShot = window.timelineEngine.shots.find(sh => sh.id === sid);
              if (engShot) {
                for (const [key, val] of Object.entries(patch)) {
                  if (val !== undefined) {
                    engShot[key] = val;
                  }
                }
              }
            }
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
              if (typeof this.updateActiveShot === 'function') {
                this.updateActiveShot(s);
              } else if (typeof this.updateShotInspector === 'function') {
                this.updateShotInspector(s);
              }
            }
            if (this.takesManager && typeof this.takesManager.updateMontageButtonState === 'function') {
              this.takesManager.updateMontageButtonState();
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
        let targetPath = null;
        try {
          const os = require('os');
          const homedir = (os && typeof os.homedir === 'function') ? os.homedir() : (process.env.HOME || process.env.USERPROFILE || '');
          const safeSlug = pName.replace(/[/\\?%*:|"<> ]+/g, '_').replace(/^_+|_+$/g, '') || 'nuevo_proyecto';
          const projDir = homedir ? path.join(homedir, '.timeline-director', 'projects', safeSlug) : null;
          if (projDir) {
            targetPath = path.join(projDir, 'project.json');
            if (fs) {
              fs.mkdirSync(path.join(projDir, 'keyframes'), { recursive: true });
              fs.mkdirSync(path.join(projDir, 'video', 'omni_renders'), { recursive: true });
              fs.mkdirSync(path.join(projDir, 'video', 'preview'), { recursive: true });
              fs.mkdirSync(path.join(projDir, 'docs', 'character_sheets'), { recursive: true });
            }
          }
        } catch (_) {}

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
        this.loadProject(newProjData, targetPath);
        if (targetPath) {
          this.saveProject().then(() => {
            result.data = this.getFullState();
            if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
              window.electronAPI.sendMCPResponse(result);
            }
          });
        } else {
          this.setDirty(false);
          result.data = this.getFullState();
          if (window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
            window.electronAPI.sendMCPResponse(result);
          }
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

      case 'director_delete_shot':
        {
          const shotIdToDel = params ? (params.shot_id ?? params.shotId ?? params.id) : null;
          if (shotIdToDel !== null && shotIdToDel !== undefined) {
            const sidNum = Number(shotIdToDel);
            if (this.shots.length <= 1) {
              result = { status: 'error', error: 'No se puede eliminar el único plano del proyecto', requestId };
            } else {
              const sIdx = this.shots.findIndex(s => s.id === sidNum);
              if (sIdx === -1) {
                result = { status: 'error', error: `Plano #${sidNum} no encontrado`, requestId };
              } else {
                this.pushHistory(`Eliminar Plano #${sidNum}`);
                if (window.timelineEngine && typeof window.timelineEngine.rippleDelete === 'function') {
                  window.timelineEngine.rippleDelete(sidNum);
                  this.shots = JSON.parse(JSON.stringify(window.timelineEngine.shots));
                } else {
                  const removed = this.shots.splice(sIdx, 1)[0];
                  for (let i = sIdx; i < this.shots.length; i++) {
                    this.shots[i].start_time = Number((this.shots[i].start_time - removed.duration).toFixed(6));
                    this.shots[i].end_time = Number((this.shots[i].end_time - removed.duration).toFixed(6));
                  }
                  for (let i = 0; i < this.shots.length; i++) {
                    this.shots[i].id = i + 1;
                  }
                }
                this.setDirty(true);
                this.buildTimelineTrackShots();
                const newActive = this.getShotAtTime(this.currentTime) || this.shots[0];
                this.currentShot = newActive;
                this.updateInspectorForShot(newActive);
                this.broadcastState();
                result.data = { status: 'ok', deleted_id: sidNum, shots_count: this.shots.length };
              }
            }
          } else {
            result = { status: 'error', error: 'Missing shot_id parameter', requestId };
          }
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
    const barDuration = (60.0 / (this.bpm || 120.0)) * 4.0;
    const totalBars = this.totalDuration > 0 ? Math.max(1, Math.ceil(this.totalDuration / barDuration)) : 0;
    const currentBar = totalBars > 0 ? Math.min(totalBars, Math.floor(this.currentTime / barDuration) + 1) : 0;

    return {
      project_loaded: Boolean(this.hasProject),
      project_name: this.hasProject ? (this.projectName || "Sin Título") : null,
      projectName: this.hasProject ? (this.projectName || "Sin Título") : null,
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
      totalBars,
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
      window.timelineEngine.setShotImage(Number(shotId), imagePath, { prompt_start: s.prompt_start, prompt_end: s.prompt_end });
    } else if (typeof this.buildTimelineTrackShots === 'function') {
      this.buildTimelineTrackShots();
    }

    // 2. Real-time 1080p canvas projection update if playhead is currently within this shot
    if (this.currentTime >= s.start_time && this.currentTime < s.end_time) {
      this.renderCanvasFrame(this.currentTime);
    }

    // 3. Update inspector if currently active
    const activeShot = this.getShotAtTime(this.currentTime);
    if ((activeShot && activeShot.id === s.id) || (this.currentShot && this.currentShot.id === s.id)) {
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

    // 1. Update timeline block end thumbnail
    if (typeof window !== 'undefined' && window.timelineEngine && typeof window.timelineEngine.setShotEndImage === 'function') {
      window.timelineEngine.setShotEndImage(Number(shotId), endImagePath, { prompt_start: s.prompt_start, prompt_end: s.prompt_end });
    } else if (typeof this.buildTimelineTrackShots === 'function') {
      this.buildTimelineTrackShots();
    }

    // 2. Update inspector if currently active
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
      if (window.timelineEngine.timelineMode === 'takes' && typeof window.timelineEngine.renderTrackTakes === 'function') {
        window.timelineEngine.renderTrackTakes();
      } else if (typeof window.timelineEngine.renderTrackShots === 'function') {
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
      if (window.timelineEngine.timelineMode === 'takes' && typeof window.timelineEngine.renderTrackTakes === 'function') {
        window.timelineEngine.renderTrackTakes();
      } else if (typeof window.timelineEngine.renderTrackShots === 'function') {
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
    TimecodeUtils: _TimecodeUtils,
    TakesManager,
    PreviewManager,
    CANONICAL_SHOTS,
    DualPlayerEngine,
    DualPlaybackEngine: DualPlayerEngine
  };
}
