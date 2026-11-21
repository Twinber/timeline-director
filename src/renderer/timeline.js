/**
 * Timeline Director Suite — Interactive Multitrack Timeline Engine
 * Universal Module (Node.js & Browser)
 *
 * Implements 5 synchronized tracks:
 *   Track 1: Musical Score & Bars (1..105 at 93 BPM)
 *   Track 2: Atmosphere & Etalonaje (Noche, Ruptura, Alba)
 *   Track 3: Shots & Storyboard (Trim handles, Seam handles, Day Zero procedural cards)
 *   Track 4: Subtitles & Vocals (Singer color-coded: Vega, Nova, Duo, Instrumental)
 *   Track 5: Direction Pins (RunPod & LatentSync markers)
 *
 * Edit Modes: Selection [V], Rolling Edit [N], Ripple Edit [R]
 * Snapping: Magnetic BPM snapping to bars/beats with [B] toggle and Shift-key bypass.
 */

(function (root, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') {
    const ScoreParser = typeof require === 'function' ? require('./score_parser.js') : (root.ScoreParser || {});
    module.exports = factory(ScoreParser);
  } else {
    root.TimelineEngine = factory(root.ScoreParser || {});
  }
})(typeof self !== 'undefined' ? self : this, function (ScoreParser) {
  'use strict';

  function formatSMPTE(seconds, fps = 30.0) {
    const totalFrames = Math.floor(Math.max(0, Number(seconds) || 0) * fps + 0.0001);
    const ff = totalFrames % 30;
    const totalSeconds = Math.floor(totalFrames / 30);
    const ss = totalSeconds % 60;
    const totalMinutes = Math.floor(totalSeconds / 60);
    const mm = totalMinutes % 60;
    const hh = Math.floor(totalMinutes / 60);
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}:${String(ff).padStart(2, '0')}`;
  }

  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hexToRgba(hex, alpha = 0.25) {
    if (!hex || typeof hex !== 'string') return `rgba(0, 240, 255, ${alpha})`;
    const clean = hex.replace('#', '').trim();
    if (clean.length === 3) {
      const r = parseInt(clean[0] + clean[0], 16) || 0;
      const g = parseInt(clean[1] + clean[1], 16) || 0;
      const b = parseInt(clean[2] + clean[2], 16) || 0;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    if (clean.length >= 6) {
      const r = parseInt(clean.substring(0, 2), 16) || 0;
      const g = parseInt(clean.substring(2, 4), 16) || 0;
      const b = parseInt(clean.substring(4, 6), 16) || 0;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return `rgba(0, 240, 255, ${alpha})`;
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

    // Enforce two-sided clamping: paddedStart must not exceed maxDur, and paddedEnd must not precede paddedStart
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

  const DEFAULT_ATMOSPHERE = [
    {
      id: 'atm_1',
      start_time: 0.0,
      end_time: 61.94,
      state: 'ESTADO_01_NOCHE_PENUMBRA',
      title: 'Noche Penumbra (4200K)',
      color_temp: '4200K',
      css_class: 'atm-noche',
      prompt: 'Gothic cathedral gloom, cool 4200K ambient, dim overhead key light on grand piano, faint purple and cyan bioluminescence, obsidian floor reflections'
    },
    {
      id: 'atm_2',
      start_time: 61.94,
      end_time: 185.81,
      state: 'ESTADO_02_RUPTURA_DROP',
      title: 'Ruptura Drop-D (6500K / 2800K)',
      color_temp: '6500K / 2800K',
      css_class: 'atm-ruptura',
      prompt: 'Symphonic metal concert breakdown, violent cold 6500K strobe flashes, warm 2800K tube amp glow, golden pyrotechnics, celestial rose window in violet and gold'
    },
    {
      id: 'atm_3',
      start_time: 185.81,
      end_time: 270.52,
      state: 'ESTADO_03_ALBA_RESONANCIA',
      title: 'Alba Resonancia (Luz Dorada)',
      color_temp: '5500K',
      css_class: 'atm-alba',
      prompt: 'Dawn resonance, majestic golden morning rays breaking through high stained glass, volumetric haze, ethereal sunrise over obsidian mirror floor'
    }
  ];

  const DEFAULT_SCORE_SECTIONS = [
    { name: 'Intro', start_bar: 1, end_bar: 9, start_time: 0.0, end_time: 23.226, color: '#4338ca' },
    { name: 'Verse', start_bar: 10, end_bar: 25, start_time: 23.226, end_time: 64.516, color: '#7e22ce' },
    { name: 'Pre-Chorus', start_bar: 26, end_bar: 34, start_time: 64.516, end_time: 87.742, color: '#a21caf' },
    { name: 'Chorus', start_bar: 35, end_bar: 44, start_time: 87.742, end_time: 113.548, color: '#06b6d4' },
    { name: 'Interlude', start_bar: 45, end_bar: 48, start_time: 113.548, end_time: 123.871, color: '#0284c7' },
    { name: 'Verse', start_bar: 49, end_bar: 56, start_time: 123.871, end_time: 144.516, color: '#7e22ce' },
    { name: 'Pre-Chorus', start_bar: 57, end_bar: 65, start_time: 144.516, end_time: 167.742, color: '#a21caf' },
    { name: 'Chorus', start_bar: 66, end_bar: 75, start_time: 167.742, end_time: 193.548, color: '#06b6d4' },
    { name: 'Bridge', start_bar: 76, end_bar: 89, start_time: 193.548, end_time: 229.677, color: '#d97706' },
    { name: 'Interlude', start_bar: 90, end_bar: 101, start_time: 229.677, end_time: 260.645, color: '#0284c7' },
    { name: 'Outro', start_bar: 102, end_bar: 105, start_time: 260.645, end_time: 270.52, color: '#059669' }
  ];

  class TimelineEngine {
    constructor(options = {}) {
      this.totalDuration = options.totalDuration !== undefined ? options.totalDuration : 270.518667;
      this.fps = options.fps || 30.0;
      this.bpm = options.bpm || 93.0;
      this.minDuration = 1.0 / this.fps; // 0.033333s (1 frame)

      this.zoomLevel = options.zoomLevel !== undefined ? options.zoomLevel : 1.0;
      this.pixelsPerSecond = this.calculatePixelsPerSecond(this.zoomLevel);
      this.editMode = options.editMode || 'select'; // 'select' | 'rolling' | 'ripple'
      this.timelineMode = options.timelineMode || 'shots'; // 'shots' (Modo Plan) | 'takes' (Modo Rodaje)
      this.bpmSnapEnabled = options.bpmSnapEnabled !== undefined ? options.bpmSnapEnabled : true;
      this.currentTime = 0.0;
      this.activeShotId = 1;
      this.activeAtmosphereId = 'atm_1';
      this.activeScoreSectionIndex = -1;
      this.scoreSections = (options.scoreData && options.scoreData.sections)
        ? JSON.parse(JSON.stringify(options.scoreData.sections))
        : JSON.parse(JSON.stringify(DEFAULT_SCORE_SECTIONS));

      // Project datasets
      this.shots = options.shots ? JSON.parse(JSON.stringify(options.shots)) : [];
      this.scoreData = options.scoreData || null;
      this.atmosphere = options.atmosphere ? JSON.parse(JSON.stringify(options.atmosphere)) : JSON.parse(JSON.stringify(DEFAULT_ATMOSPHERE));
      this.subtitles = options.subtitles ? JSON.parse(JSON.stringify(options.subtitles)) : [];
      this.pins = options.pins ? JSON.parse(JSON.stringify(options.pins)) : [];

      // Callbacks
      this.onSeekCallbacks = [];
      this.onShotSelectCallbacks = [];
      this.onAtmosphereSelectCallbacks = [];
      this.onVoiceSelectCallbacks = [];
      this.onVoiceChangeCallbacks = [];
      this.onProjectChangeCallbacks = [];
      this.onBeforeEditCallbacks = [];
      this.onEditModeChangeCallbacks = [];
      this.onSnapToggleCallbacks = [];

      this.selectedVoiceIndex = -1;
      this.activeVoiceIndex = -1;
      this.preferredVoiceSinger = null;
      this.timelineMode = options.timelineMode || 'shots'; // 'shots' (Modo Plan) | 'takes' (Modo Rodaje)

      // DOM Elements Cache
      this.container = options.container || (typeof document !== 'undefined' ? document.getElementById('bottom-timeline') : null);
      this.scrollViewport = typeof document !== 'undefined' ? document.getElementById('timeline-scroll-viewport') : null;
      this.scrollContent = typeof document !== 'undefined' ? document.getElementById('timeline-scroll-content') : null;
      this.rulerContainer = typeof document !== 'undefined' ? document.getElementById('time-ruler') : null;
      this.rulerTicks = typeof document !== 'undefined' ? document.getElementById('ruler-ticks') : null;
      this.rulerPlayhead = typeof document !== 'undefined' ? document.getElementById('ruler-playhead') : null;
      this.rulerPlayheadBadge = typeof document !== 'undefined' ? document.getElementById('ruler-playhead-badge') : null;
      this.trackLanes = typeof document !== 'undefined' ? document.getElementById('track-lanes') : null;
      this.laneScore = typeof document !== 'undefined' ? document.getElementById('lane-score-content') : null;
      this.laneAtmosphere = typeof document !== 'undefined' ? document.getElementById('lane-atmosphere-content') : null;
      this.laneShots = typeof document !== 'undefined' ? document.getElementById('lane-shots-content') : null;
      this.laneSubtitles = typeof document !== 'undefined' ? document.getElementById('lane-subtitles-content') : null;
      this.lanePins = typeof document !== 'undefined' ? document.getElementById('lane-pins-content') : null;
      this.scrubberLine = typeof document !== 'undefined' ? document.getElementById('timeline-scrubber-line') : null;
      this.snapIndicator = typeof document !== 'undefined' ? document.getElementById('timeline-snap-indicator') : null;
      this.currentBarDisplay = typeof document !== 'undefined' ? document.getElementById('current-bar-display') : null;
      this.zoomSlider = typeof document !== 'undefined' ? document.getElementById('timeline-zoom-slider') : null;
      this.btnZoomIn = typeof document !== 'undefined' ? document.getElementById('btn-zoom-in') : null;
      this.btnZoomOut = typeof document !== 'undefined' ? document.getElementById('btn-zoom-out') : null;
      this.btnZoomFit = typeof document !== 'undefined' ? document.getElementById('btn-zoom-fit') : null;
      this.zoomBadge = typeof document !== 'undefined' ? document.getElementById('zoom-level-badge') : null;
      this.snapBadge = typeof document !== 'undefined' ? document.querySelector('.snap-badge') : null;

      // Tool buttons
      this.btnSelect = typeof document !== 'undefined' ? document.getElementById('tool-select') : null;
      this.btnRolling = typeof document !== 'undefined' ? document.getElementById('tool-rolling') : null;
      this.btnRipple = typeof document !== 'undefined' ? document.getElementById('tool-ripple') : null;
      this.btnBpmSnap = typeof document !== 'undefined' ? document.getElementById('btn-bpm-snap') : null;
      this.btnAddShot = typeof document !== 'undefined' ? document.getElementById('btn-add-shot') : null;

      // Drafts map for unsaved prompt edits
      this.drafts = new Map();

      // Interaction dragging state
      this.isDragging = false;
      this.dragType = null; // 'scrub' | 'trim-left' | 'trim-right' | 'seam'
      this.activeDragShotId = null;
      this.dragStartX = 0;
      this.dragStartTime = 0;
    }

    getTimeFromEvent(e) {
      const contentEl = this.scrollContent || this.trackLanes || this.rulerContainer;
      if (!contentEl || typeof contentEl.getBoundingClientRect !== 'function') return 0.0;
      const rect = contentEl.getBoundingClientRect();
      const clientX = (e && typeof e.clientX === 'number')
        ? e.clientX
        : (e && e.touches && e.touches[0] && typeof e.touches[0].clientX === 'number' ? e.touches[0].clientX : 0);
      const offsetX = clientX - rect.left;
      const totalWidth = rect.width;
      if (totalWidth <= 0) return 0.0;
      const ratio = Math.max(0.0, Math.min(1.0, offsetX / totalWidth));
      return Number((ratio * this.totalDuration).toFixed(3));
    }

    calculatePixelsPerSecond(zoom) {
      const z = Math.max(1, Math.min(10, Number(zoom) || 3));
      // Pre-calibrated zoom curve matching architectural spec:
      // Level 1: 4.0 px/s, Level 3: 16.0 px/s, Level 6: 40.0 px/s, Level 10: 120.0 px/s
      if (z <= 1) return 4.0;
      if (z === 3) return 16.0;
      if (z === 6) return 40.0;
      if (z >= 10) return 120.0;

      if (z < 3) {
        return 4.0 + (z - 1) * ((16.0 - 4.0) / (3.0 - 1.0));
      } else if (z < 6) {
        return 16.0 + (z - 3) * ((40.0 - 16.0) / (6.0 - 3.0));
      } else {
        return 40.0 + (z - 6) * ((120.0 - 40.0) / (10.0 - 6.0));
      }
    }

    init(projectData = {}, scoreData = null) {
      if (projectData.shots && projectData.shots.length > 0) {
        this.shots = JSON.parse(JSON.stringify(projectData.shots));
      }
      if (projectData.atmosphere && projectData.atmosphere.length > 0) {
        this.atmosphere = JSON.parse(JSON.stringify(projectData.atmosphere));
      }
      if (projectData.subtitles && projectData.subtitles.length > 0) {
        this.subtitles = JSON.parse(JSON.stringify(projectData.subtitles));
      }
      if (projectData.media && projectData.media.duration_seconds) {
        this.totalDuration = projectData.media.duration_seconds;
      }
      if (scoreData) {
        this.scoreData = scoreData;
      } else if (projectData.score) {
        this.scoreData = projectData.score;
      }

      this.bindDOMEvents();
      this.setZoom(this.zoomLevel);
      this.render();
      return this;
    }

    bindDOMEvents() {
      if (typeof window === 'undefined' || typeof document === 'undefined') return;

      // Tool button clicks
      if (this.btnSelect) {
        this.btnSelect.addEventListener('click', () => this.setEditMode('select'));
      }
      if (this.btnRolling) {
        this.btnRolling.addEventListener('click', () => this.setEditMode('rolling'));
      }
      if (this.btnRipple) {
        this.btnRipple.addEventListener('click', () => this.setEditMode('ripple'));
      }
      if (this.btnAddShot) {
        this.btnAddShot.addEventListener('click', () => this.createBlankShot());
      }

      // Snapping toggle UI clicks
      if (this.snapBadge) {
        this.snapBadge.addEventListener('click', () => this.toggleBpmSnap());
      }
      if (this.btnBpmSnap) {
        this.btnBpmSnap.addEventListener('click', () => this.toggleBpmSnap());
      }

      // Zoom slider & buttons
      if (this.zoomSlider) {
        this.zoomSlider.addEventListener('input', (e) => {
          this.setZoom(parseFloat(e.target.value));
        });
      }
      if (this.btnZoomIn) {
        this.btnZoomIn.addEventListener('click', () => {
          this.setZoom(this.zoomLevel + 0.5);
        });
      }
      if (this.btnZoomOut) {
        this.btnZoomOut.addEventListener('click', () => {
          this.setZoom(this.zoomLevel - 0.5);
        });
      }
      if (this.btnZoomFit) {
        this.btnZoomFit.addEventListener('click', () => {
          this.setZoom(1.0);
        });
      }

      // Mouse wheel zoom on timeline viewport with Ctrl key
      if (this.scrollViewport) {
        this.scrollViewport.addEventListener('wheel', (e) => {
          if (e.ctrlKey) {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.25 : -0.25;
            this.setZoom(this.zoomLevel + delta);
          }
        }, { passive: false });
      }

      // Ruler and Lane click/scrub seek
      if (this.rulerContainer) {
        this.rulerContainer.addEventListener('mousedown', (e) => {
          this.handleRulerScrubStart(e);
        });
      }

      if (this.rulerPlayhead) {
        this.rulerPlayhead.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.handleRulerScrubStart(e);
        });
      }
      if (this.rulerPlayheadBadge) {
        this.rulerPlayheadBadge.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.handleRulerScrubStart(e);
        });
      }
      if (this.scrubberLine) {
        this.scrubberLine.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.handleRulerScrubStart(e);
        });
      }

      if (this.trackLanes) {
        this.trackLanes.addEventListener('mousedown', (e) => {
          const t = e.target;
          // Si el click es en un handle de recorte de borde (trim o seam), dejamos que lo procese el handler del handle
          if (t && t.classList && (
            t.classList.contains('trim-handle') ||
            t.classList.contains('seam-handle') ||
            t.classList.contains('vox-handle') ||
            t.classList.contains('vox-trim-handle')
          )) {
            return;
          }
          // Para cualquier otro punto de las pistas (incluidos bloques de planos, tomas o espacio vacío):
          this.handleRulerScrubStart(e);
        });
      }

      // Window keyboard hotkeys
      window.addEventListener('keydown', (e) => {
        const activeTag = document.activeElement ? document.activeElement.tagName : '';
        if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT') {
          return;
        }

        if (e.shiftKey && (e.code === 'KeyN' || e.key === 'N')) {
          e.preventDefault();
          this.createBlankShot();
          return;
        }

        // Subtitle quick keys (1: Vega, 2: Nova, 3: Duo)
        if (window.subtitleEditor && ['Digit1', 'Digit2', 'Digit3', '1', '2', '3'].includes(e.code || e.key)) {
          if (window.subtitleEditor.handleKeyDown(e)) {
            e.preventDefault();
            return;
          }
        }

        switch (e.code) {
          case 'KeyV':
            this.setEditMode('select');
            break;
          case 'KeyN':
            this.setEditMode('rolling');
            break;
          case 'KeyR':
            this.setEditMode('ripple');
            break;
          case 'KeyB':
            this.toggleBpmSnap();
            break;
        }
      });

      // Window mouse move and mouse up for drag operations
      window.addEventListener('mousemove', (e) => {
        if (!this.isDragging) return;
        this.handleDragMove(e);
      });

      window.addEventListener('mouseup', (e) => {
        if (!this.isDragging) return;
        this.handleDragEnd(e);
      });
    }

    setShots(shots) {
      if (Array.isArray(shots)) {
        this.shots = JSON.parse(JSON.stringify(shots));
        this.renderTrackShots();
      }
    }

    setScoreData(scoreData) {
      this.scoreData = scoreData;
      this.renderTrackScore();
    }

    setAtmosphere(atmosphere) {
      if (Array.isArray(atmosphere)) {
        this.atmosphere = JSON.parse(JSON.stringify(atmosphere));
        if (this.laneAtmosphere) this.renderTrackAtmosphere();
      }
    }

    setSubtitles(subtitles) {
      if (Array.isArray(subtitles)) {
        this.subtitles = JSON.parse(JSON.stringify(subtitles));
        this.renderTrackSubtitles();
      }
    }

    setZoom(zoomLevel) {
      const oldZoom = this.zoomLevel !== undefined ? this.zoomLevel : 1.0;
      this.zoomLevel = Math.max(1.0, Math.min(10.0, Number(zoomLevel) || 1.0));
      this.pixelsPerSecond = this.calculatePixelsPerSecond(this.zoomLevel);

      if (this.zoomSlider) {
        this.zoomSlider.value = this.zoomLevel;
      }
      if (this.zoomBadge) {
        this.zoomBadge.textContent = `${this.zoomLevel.toFixed(1)}x`;
      }

      if (this.scrollContent) {
        this.scrollContent.style.width = `${(this.zoomLevel * 100).toFixed(1)}%`;
      }

      // Center playhead in viewport if zoom changed
      if (this.scrollViewport && this.scrollContent && Math.abs(this.zoomLevel - oldZoom) > 0.01) {
        const contentW = this.scrollContent.scrollWidth;
        const viewportW = this.scrollViewport.clientWidth;
        const playheadPx = (this.currentTime / this.totalDuration) * contentW;
        this.scrollViewport.scrollLeft = Math.max(0, playheadPx - (viewportW / 2));
      }

      this.renderRuler();
    }

    setEditMode(mode) {
      if (!['select', 'rolling', 'ripple'].includes(mode)) return;
      this.editMode = mode;

      if (this.btnSelect) this.btnSelect.classList.toggle('active', mode === 'select');
      if (this.btnRolling) this.btnRolling.classList.toggle('active', mode === 'rolling');
      if (this.btnRipple) this.btnRipple.classList.toggle('active', mode === 'ripple');

      // Update shot blocks visual styling according to edit mode
      if (this.laneShots) {
        const blocks = this.laneShots.querySelectorAll('.shot-block');
        blocks.forEach((block) => {
          block.classList.toggle('rolling-mode', mode === 'rolling');
          block.classList.toggle('ripple-mode', mode === 'ripple');
        });
      }

      for (const cb of this.onEditModeChangeCallbacks) {
        cb(mode);
      }
    }

    setBpmSnap(enabled) {
      this.bpmSnapEnabled = Boolean(enabled);
      if (this.snapBadge) {
        this.snapBadge.classList.toggle('active', this.bpmSnapEnabled);
        this.snapBadge.textContent = this.bpmSnapEnabled
          ? `SNAP: ${this.bpm} BPM · 4/4 (Activo)`
          : 'SNAP: Inactivo';
      }
      if (this.btnBpmSnap) {
        this.btnBpmSnap.classList.toggle('active', this.bpmSnapEnabled);
      }
      for (const cb of this.onSnapToggleCallbacks) {
        cb(this.bpmSnapEnabled);
      }
    }

    toggleBpmSnap() {
      this.setBpmSnap(!this.bpmSnapEnabled);
    }

    snapTime(rawTime, options = {}) {
      if (options.shiftKey === true) {
        this.hideSnapIndicator();
        return rawTime;
      }
      if (!this.bpmSnapEnabled && !options.forceSnap) {
        this.hideSnapIndicator();
        return rawTime;
      }

      const snapFn = (ScoreParser && ScoreParser.snapToBPMGrid) ? ScoreParser.snapToBPMGrid : null;
      let snapped = rawTime;

      if (snapFn) {
        snapped = snapFn(this.scoreData || { bpm: this.bpm }, rawTime, {
          threshold: options.threshold !== undefined ? options.threshold : 0.15,
          shiftKey: options.shiftKey || false,
          snapToBeats: options.snapToBeats !== undefined ? options.snapToBeats : true,
          maxDuration: this.totalDuration
        });
      }

      const isSnapped = Math.abs(snapped - rawTime) > 0.0001;
      if (isSnapped) {
        const isBar = Math.abs(snapped % (this.calculateBarDuration(this.bpm, '4/4'))) < 0.001 || snapped === 0.0 || snapped === this.totalDuration;
        this.showSnapIndicator(snapped, isBar ? 'snap-bar' : 'snap-beat');
      } else {
        this.hideSnapIndicator();
      }

      return snapped;
    }

    calculateBarDuration(bpm = 93, meter = '4/4') {
      if (ScoreParser && ScoreParser.calculateBarDuration) {
        return ScoreParser.calculateBarDuration(bpm, meter);
      }
      return (60.0 / bpm) * 4.0;
    }

    showSnapIndicator(timeSeconds, typeClass = 'snap-bar') {
      if (!this.snapIndicator) return;
      if (!this.isDragging) {
        this.hideSnapIndicator();
        return;
      }
      const percent = Math.min(100, Math.max(0, (timeSeconds / this.totalDuration) * 100));

      this.snapIndicator.style.left = `${percent}%`;
      this.snapIndicator.className = `timeline-snap-indicator ${typeClass}`;
      this.snapIndicator.style.display = 'block';
    }

    hideSnapIndicator() {
      if (this.snapIndicator) {
        this.snapIndicator.style.display = 'none';
      }
    }

    setPlayhead(timeSeconds, source = 'external') {
      if (source === 'external' && this.isDragging && this.dragType === 'scrub') {
        return;
      }
      if (!this.isDragging) {
        this.hideSnapIndicator();
      }
      const t = Math.max(0.0, Math.min(this.totalDuration, Number(timeSeconds) || 0.0));
      this.currentTime = t;

      const percent = Math.min(100, Math.max(0, (t / this.totalDuration) * 100));

      if (this.rulerPlayhead) {
        this.rulerPlayhead.style.left = `${percent}%`;
      }
      if (this.rulerPlayheadBadge) {
        this.rulerPlayheadBadge.textContent = this.formatPlayheadBadge(t);
      }
      if (this.scrubberLine) {
        this.scrubberLine.style.left = `${percent}%`;
      }

      // Auto-scroll viewport if playhead moves out of visible bounds during playback
      if (source === 'external' && this.scrollViewport && this.scrollContent && this.zoomLevel > 1.0) {
        const contentW = this.scrollContent.scrollWidth;
        const viewportW = this.scrollViewport.clientWidth;
        const playheadPx = (percent / 100) * contentW;
        const currentScroll = this.scrollViewport.scrollLeft;
        if (playheadPx > currentScroll + viewportW - 40 || playheadPx < currentScroll) {
          this.scrollViewport.scrollLeft = Math.max(0, playheadPx - 60);
        }
      }

      // Update current bar counter
      const barDuration = this.calculateBarDuration(this.bpm, '4/4');
      const currentBar = Math.min(105, Math.floor(t / barDuration) + 1);
      if (this.currentBarDisplay) {
        this.currentBarDisplay.textContent = `COMPÁS ${currentBar} / 105`;
      }

      // Dynamic atmosphere tracking under playhead
      const atmAtTime = this.getAtmosphereAtTime(t);
      if (atmAtTime && atmAtTime.id !== this.activeAtmosphereId) {
        this.activeAtmosphereId = atmAtTime.id;
        this.updateActiveAtmosphereHighlight();
        for (const cb of this.onAtmosphereSelectCallbacks) {
          cb(atmAtTime, source);
        }
      }

      // Dynamic score section tracking under playhead
      const secIdx = this.getScoreSectionIndexAtTime(t);
      if (secIdx !== -1 && secIdx !== this.activeScoreSectionIndex) {
        this.activeScoreSectionIndex = secIdx;
        this.updateActiveScoreHighlight();
      }

      // Dynamic shot tracking under playhead
      const shotAtTime = this.getShotAtTime(t);
      if (shotAtTime && shotAtTime.id !== this.activeShotId) {
        this.activeShotId = shotAtTime.id;
        if (this.laneShots) {
          const blocks = this.laneShots.querySelectorAll('.shot-block');
          blocks.forEach((b) => {
            b.classList.toggle('active', b.dataset.shotId === String(shotAtTime.id));
          });
        }
      }

      // Dynamic voice / vocal segment tracking under playhead
      const voiceIdxAtTime = this.getVoiceIndexAtTime(t, this.preferredVoiceSinger);
      if (voiceIdxAtTime !== this.activeVoiceIndex) {
        this.activeVoiceIndex = voiceIdxAtTime;
        this.selectedVoiceIndex = voiceIdxAtTime;
        this.updateActiveVoiceHighlight();
        const seg = (voiceIdxAtTime >= 0 && voiceIdxAtTime < this.subtitles.length)
          ? this.subtitles[voiceIdxAtTime]
          : null;
        for (const cb of this.onVoiceSelectCallbacks) {
          cb(seg, voiceIdxAtTime, source);
        }
      }
    }

    formatPlayheadBadge(timeSeconds) {
      const t = Math.max(0, Number(timeSeconds) || 0);
      const totalSec = Math.floor(t);
      const tenths = Math.floor((t - totalSec) * 10);
      const mm = Math.floor(totalSec / 60);
      const ss = totalSec % 60;
      const mmStr = String(mm).padStart(2, '0');
      const ssStr = String(ss).padStart(2, '0');
      if (totalSec >= 60) {
        return `${mmStr}:${ssStr}.${tenths} (${t.toFixed(1)}s)`;
      }
      return `${mmStr}:${ssStr}.${tenths}`;
    }

    render() {
      this.renderRuler();
      this.renderTrackScore();
      if (this.laneAtmosphere) this.renderTrackAtmosphere();
      if (this.timelineMode === 'takes') {
        this.renderTrackTakes();
      } else {
        this.renderTrackShots();
      }
      this.renderTrackSubtitles();
      if (this.lanePins) this.renderTrackPins();
      this.setPlayhead(this.currentTime);
    }

    renderRuler() {
      if (!this.rulerTicks) return;
      this.rulerTicks.innerHTML = '';

      let minorInterval = 5.0;
      let majorInterval = 10.0;
      if (this.zoomLevel >= 8.0) {
        minorInterval = 0.5;
        majorInterval = 1.0;
      } else if (this.zoomLevel >= 4.0) {
        minorInterval = 1.0;
        majorInterval = 2.0;
      } else if (this.zoomLevel >= 2.0) {
        minorInterval = 2.5;
        majorInterval = 5.0;
      }

      const numTicks = Math.floor(this.totalDuration / minorInterval);
      for (let i = 0; i <= numTicks; i++) {
        const sec = Number((i * minorInterval).toFixed(2));
        if (sec > this.totalDuration) break;
        const percent = (sec / this.totalDuration) * 100;
        const isMajor = Math.abs(sec % majorInterval) < 0.001 || Math.abs((sec % majorInterval) - majorInterval) < 0.001;

        const tick = document.createElement('div');
        tick.className = isMajor ? 'ruler-tick major' : 'ruler-tick minor';
        tick.style.left = `${percent}%`;

        if (isMajor) {
          const label = document.createElement('span');
          label.className = 'ruler-tick-label';
          const m = Math.floor(sec / 60);
          const s = Math.floor(sec % 60);
          const tenths = Math.floor((sec - Math.floor(sec)) * 10);
          if (minorInterval < 1.0 && tenths > 0) {
            label.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${tenths}`;
          } else {
            label.textContent = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
          }
          tick.appendChild(label);
        }

        this.rulerTicks.appendChild(tick);
      }
    }

    renderTrackScore() {
      if (!this.laneScore) return;
      this.laneScore.innerHTML = '';

      // 1. Render sections banners
      const sections = (this.scoreData && this.scoreData.sections && this.scoreData.sections.length > 0)
        ? this.scoreData.sections
        : [
            { name: 'Intro', start_bar: 1, end_bar: 9, start_time: 0.0, end_time: 23.226, color: '#4338ca' },
            { name: 'Verse', start_bar: 10, end_bar: 25, start_time: 23.226, end_time: 64.516, color: '#7e22ce' },
            { name: 'Pre-Chorus', start_bar: 26, end_bar: 34, start_time: 64.516, end_time: 87.742, color: '#a21caf' },
            { name: 'Chorus', start_bar: 35, end_bar: 44, start_time: 87.742, end_time: 113.548, color: '#06b6d4' },
            { name: 'Interlude', start_bar: 45, end_bar: 48, start_time: 113.548, end_time: 123.871, color: '#0284c7' },
            { name: 'Verse', start_bar: 49, end_bar: 56, start_time: 123.871, end_time: 144.516, color: '#7e22ce' },
            { name: 'Pre-Chorus', start_bar: 57, end_bar: 65, start_time: 144.516, end_time: 167.742, color: '#a21caf' },
            { name: 'Chorus', start_bar: 66, end_bar: 75, start_time: 167.742, end_time: 193.548, color: '#06b6d4' },
            { name: 'Bridge', start_bar: 76, end_bar: 89, start_time: 193.548, end_time: 229.677, color: '#d97706' },
            { name: 'Interlude', start_bar: 90, end_bar: 101, start_time: 229.677, end_time: 260.645, color: '#0284c7' },
            { name: 'Outro', start_bar: 102, end_bar: 105, start_time: 260.645, end_time: 270.52, color: '#059669' }
          ];

      this.scoreSections = sections;

      for (let i = 0; i < sections.length; i++) {
        const sec = sections[i];
        const sTime = sec.start_time ?? sec.startTime ?? 0.0;
        const eTime = sec.end_time ?? sec.endTime ?? this.totalDuration;
        const leftPercent = (sTime / this.totalDuration) * 100;
        const widthPercent = ((eTime - sTime) / this.totalDuration) * 100;

        const block = document.createElement('div');
        block.className = 'score-section-block';
        if (i === this.activeScoreSectionIndex) {
          block.classList.add('active');
        }
        if (!block.dataset) block.dataset = {};
        block.dataset.sectionIndex = String(i);
        block.dataset.startTime = String(sTime);
        block.dataset.endTime = String(eTime);
        block.style.left = `${leftPercent}%`;
        block.style.width = `${Math.max(1.0, widthPercent)}%`;
        if (sec.color) {
          block.style.borderColor = sec.color;
          block.style.color = sec.color;
          block.style.backgroundColor = `${sec.color}2e`;
        }
        block.textContent = `[${sec.name.toUpperCase()}] c${sec.start_bar || 1}..c${sec.end_bar || 105}`;
        block.title = `${sec.name}: Compases ${sec.start_bar}..${sec.end_bar} (${sTime.toFixed(1)}s - ${eTime.toFixed(1)}s)`;

        // Pointer click to seek to section
        block.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this._justScrubbed) return;
          this.activeScoreSectionIndex = i;
          this.updateActiveScoreHighlight();
          const clickTime = this.getTimeFromEvent(e);
          this.seekTo(clickTime);
        });

        this.laneScore.appendChild(block);
      }

      // 2. Render bar tick marks
      const barDur = this.calculateBarDuration(this.bpm, '4/4');
      const totalBars = 105;
      for (let i = 1; i <= totalBars; i++) {
        const barTime = (i - 1) * barDur;
        if (barTime >= this.totalDuration) break;
        const percent = (barTime / this.totalDuration) * 100;
        const tick = document.createElement('div');
        const isMajor = i === 1 || i % 5 === 0;
        tick.className = `bar-tick ${isMajor ? 'major-bar' : ''}`;
        tick.style.left = `${percent}%`;

        if (isMajor && this.zoomLevel >= 2) {
          const lbl = document.createElement('span');
          lbl.className = 'bar-tick-label';
          lbl.textContent = `c${i}`;
          tick.appendChild(lbl);
        }
        this.laneScore.appendChild(tick);
      }
    }

    renderTrackAtmosphere() {
      if (!this.laneAtmosphere) return;
      this.laneAtmosphere.innerHTML = '';

      for (let i = 0; i < this.atmosphere.length; i++) {
        const atm = this.atmosphere[i];
        const leftPercent = (atm.start_time / this.totalDuration) * 100;
        const widthPercent = ((atm.end_time - atm.start_time) / this.totalDuration) * 100;

        const block = document.createElement('div');
        block.className = `atmosphere-block ${atm.css_class || 'atm-noche'}`;
        if (atm.id === this.activeAtmosphereId) {
          block.classList.add('selected');
        }
        block.dataset.atmId = atm.id;
        block.style.left = `${leftPercent}%`;
        block.style.width = `${Math.max(1.0, widthPercent)}%`;

        // Left trim handle
        const handleLeft = document.createElement('div');
        handleLeft.className = 'trim-handle trim-left';
        handleLeft.title = 'Recortar inicio de atmósfera';
        handleLeft.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.startDrag(e, 'trim-atm-left', atm.id);
        });
        block.appendChild(handleLeft);

        // Right trim handle
        const handleRight = document.createElement('div');
        handleRight.className = 'trim-handle trim-right';
        handleRight.title = 'Recortar fin de atmósfera';
        handleRight.addEventListener('mousedown', (e) => {
          e.stopPropagation();
          this.startDrag(e, 'trim-atm-right', atm.id);
        });
        block.appendChild(handleRight);

        // Rolling seam handle (between atm i and atm i+1)
        if (i < this.atmosphere.length - 1) {
          const seam = document.createElement('div');
          seam.className = 'seam-handle';
          seam.title = 'Rolling Edit frontera de atmósfera';
          seam.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            this.startDrag(e, 'seam-atm', atm.id);
          });
          block.appendChild(seam);
        }

        const label = document.createElement('span');
        label.className = 'atm-block-label';
        label.textContent = `${atm.title || atm.state} (${atm.color_temp || ''})`;
        block.appendChild(label);

        block.title = `${atm.title || atm.state} [${atm.color_temp || ''}] ${atm.start_time.toFixed(1)}s - ${atm.end_time.toFixed(1)}s`;

        // Click to select & seek
        block.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this._justScrubbed) return;
          this.selectAtmosphere(atm.id, 'user_click');
          const clickTime = this.getTimeFromEvent(e);
          this.seekTo(clickTime);
        });

        this.laneAtmosphere.appendChild(block);
      }
    }

    renderTrackShots() {
      if (!this.laneShots) return;
      this.laneShots.innerHTML = '';

      for (let i = 0; i < this.shots.length; i++) {
        const shot = this.shots[i];
        const block = document.createElement('div');
        block.className = 'shot-block';
        const isApproved = shot.director_status === 'approved' || shot.is_locked;
        if (isApproved) block.classList.add('shot-validated');
        if (shot.id === this.activeShotId) block.classList.add('active');
        if (this.editMode === 'rolling') block.classList.add('rolling-mode');
        if (this.editMode === 'ripple') block.classList.add('ripple-mode');
        block.dataset.shotId = String(shot.id);

        const leftPercent = (shot.start_time / this.totalDuration) * 100;
        const dur = (typeof shot.duration === 'number' && !isNaN(shot.duration))
          ? shot.duration
          : Math.max(0, (shot.end_time || 0) - (shot.start_time || 0));
        const widthPercent = (dur / this.totalDuration) * 100;
        block.style.left = `${leftPercent}%`;
        block.style.width = `${Math.max(1.2, widthPercent)}%`;

        // Project Start Trim Handle (Only on first shot)
        if (i === 0) {
          const handleLeft = document.createElement('div');
          handleLeft.className = 'trim-handle trim-left';
          handleLeft.title = 'Inicio del videoclip (00:00:00:00)';
          handleLeft.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            this.startDrag(e, 'trim-left', shot.id);
          });
          handleLeft.addEventListener('click', (e) => e.stopPropagation());
          block.appendChild(handleLeft);
        }

        // Project End Trim Handle (Only on last shot)
        if (i === this.shots.length - 1) {
          const handleRight = document.createElement('div');
          handleRight.className = 'trim-handle trim-right';
          handleRight.title = 'Final del videoclip';
          handleRight.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            this.startDrag(e, 'trim-right', shot.id);
          });
          handleRight.addEventListener('click', (e) => e.stopPropagation());
          block.appendChild(handleRight);
        }

        // Unified Seam Handle between shot i and shot i+1 (Mover corte: alarga uno y acorta el otro)
        if (i < this.shots.length - 1) {
          const nextShot = this.shots[i + 1];
          const seam = document.createElement('div');
          seam.className = 'seam-handle';
          seam.title = `Mover corte entre Plano ${shot.id} y Plano ${nextShot.id} (alarga uno y acorta el otro)`;
          seam.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            this.startDrag(e, 'seam', shot.id);
          });
          seam.addEventListener('click', (e) => e.stopPropagation());
          block.appendChild(seam);
        }

        // Thumbnail or Day Zero placeholder card
        if (shot.image_path) {
          const img = document.createElement('img');
          img.className = 'shot-block-thumb';
          const toMed = (typeof window !== 'undefined' && typeof window.toMedia === 'function') ? window.toMedia : (p) => p;
          img.src = toMed(shot.image_path) + '?t=' + Date.now();
          img.alt = `Plano ${shot.id}`;
          block.appendChild(img);
        } else {
          const ph = document.createElement('div');
          ph.className = 'shot-block-placeholder';
          ph.textContent = '🎨';
          ph.title = 'Día Cero: Keyframe pendiente de generación';
          block.appendChild(ph);
        }

        // Metadata block
        const rawTitle = (shot.title && shot.title.trim().length > 0) ? shot.title : (shot.name || `Plano ${shot.id}`);
        const cleanTitle = (typeof window !== 'undefined' && typeof window.extractCleanShotTitle === 'function')
          ? window.extractCleanShotTitle(rawTitle, shot.id)
          : rawTitle.replace(/^Plano\s+\d+\s*[-—:]\s*/i, '').replace(/^#\d+\s*[-—:]?\s*/, '').trim();

        const info = document.createElement('div');
        info.className = 'shot-block-info';
        info.innerHTML = `
          <span class="shot-block-title">${isApproved ? '<span class="shot-validated-badge" title="Toma validada y fijada">✓</span>' : ''}#${String(shot.id).padStart(2, '0')} ${escapeHtml(cleanTitle || `Plano ${shot.id}`)}</span>
          <span class="shot-block-time">${formatSMPTE(shot.start_time, this.fps)} (${dur.toFixed(1)}s)</span>
        `;
        block.appendChild(info);

        // Click to select & seek
        block.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this._justScrubbed) return;
          this.selectShot(shot.id);
          const clickTime = this.getTimeFromEvent(e);
          this.seekTo(clickTime);
        });

        this.laneShots.appendChild(block);
      }
    }

    setTimelineMode(mode) {
      this.timelineMode = mode === 'takes' ? 'takes' : 'shots';
      if (this.laneShots) {
        if (this.timelineMode === 'takes') {
          this.renderTrackTakes();
        } else {
          this.renderTrackShots();
        }
      }
    }

    renderTrackTakes() {
      if (!this.laneShots) return;
      this.laneShots.innerHTML = '';

      const toMed = (typeof window !== 'undefined' && typeof window.toMedia === 'function') ? window.toMedia : (p) => p;

      for (let i = 0; i < this.shots.length; i++) {
        const shot = this.shots[i];
        const isApproved = shot.director_status === 'approved' || shot.is_locked;

        if (Array.isArray(shot.subtakes) && shot.subtakes.length > 0) {
          // Render each subtake as an independent block on the track
          for (let sIdx = 0; sIdx < shot.subtakes.length; sIdx++) {
            const sub = shot.subtakes[sIdx];
            const block = document.createElement('div');
            block.className = 'shot-block take-block subtake-block';
            if (isApproved) block.classList.add('shot-validated');
            if (shot.id === this.activeShotId) block.classList.add('active');
            block.dataset.shotId = String(shot.id);
            block.dataset.subtakeId = String(sub.id || sIdx);

            const sTime = typeof sub.start_time === 'number' ? sub.start_time : shot.start_time;
            const dur = typeof sub.duration === 'number' ? sub.duration : (sub.end_time ? sub.end_time - sTime : shot.duration / shot.subtakes.length);

            const leftPercent = (sTime / this.totalDuration) * 100;
            const widthPercent = (dur / this.totalDuration) * 100;
            block.style.left = `${leftPercent}%`;
            block.style.width = `${Math.max(1.0, widthPercent)}%`;

            // Thumbnail
            const thumbPath = sub.thumb_path || shot.image_path;
            if (thumbPath) {
              const img = document.createElement('img');
              img.className = 'shot-block-thumb';
              img.src = toMed(thumbPath);
              img.alt = sub.name || `Subtoma ${sub.id}`;
              block.appendChild(img);
            }

            const info = document.createElement('div');
            info.className = 'shot-block-info';
            const subLabel = sub.name || sub.label || `Subtoma ${sub.id || sIdx + 1}`;
            let subIdStr = sub.id ? String(sub.id).toUpperCase() : '';
            if (subIdStr.startsWith(String(shot.id))) {
              subIdStr = subIdStr.slice(String(shot.id).length);
            }
            info.innerHTML = `
              <span class="shot-block-title">${isApproved ? '<span class="shot-validated-badge">✓</span>' : ''}🎬 #${String(shot.id).padStart(2, '0')}${subIdStr} ${escapeHtml(subLabel)}</span>
              <span class="shot-block-time">${formatSMPTE(sTime, this.fps)} (${dur.toFixed(1)}s)</span>
            `;
            block.appendChild(info);

            block.addEventListener('click', (e) => {
              e.stopPropagation();
              if (this._justScrubbed) return;
              this.selectShot(shot.id);
              const clickTime = this.getTimeFromEvent(e);
              this.seekTo(clickTime);
            });

            this.laneShots.appendChild(block);
          }
        } else {
          // Standard single-take shot or unrendered
          const block = document.createElement('div');
          block.className = 'shot-block take-block';
          const isRendered = !!shot.video_path;
          if (!isRendered) block.classList.add('take-unrendered');
          if (isApproved) block.classList.add('shot-validated');
          if (shot.id === this.activeShotId) block.classList.add('active');
          block.dataset.shotId = String(shot.id);

          const leftPercent = (shot.start_time / this.totalDuration) * 100;
          const dur = (typeof shot.duration === 'number' && !isNaN(shot.duration))
            ? shot.duration
            : Math.max(0, (shot.end_time || 0) - (shot.start_time || 0));
          const widthPercent = (dur / this.totalDuration) * 100;
          block.style.left = `${leftPercent}%`;
          block.style.width = `${Math.max(1.0, widthPercent)}%`;

          if (isRendered && shot.image_path) {
            const img = document.createElement('img');
            img.className = 'shot-block-thumb';
            img.src = toMed(shot.image_path);
            img.alt = `Toma ${shot.id}`;
            block.appendChild(img);
          } else if (!isRendered) {
            const ph = document.createElement('div');
            ph.className = 'take-placeholder-stripes';
            ph.textContent = '░ Sin rodar ░';
            block.appendChild(ph);
          }

          const rawTitle = (shot.title && shot.title.trim().length > 0) ? shot.title : (shot.name || `Plano ${shot.id}`);
          const cleanTitle = (typeof window !== 'undefined' && typeof window.extractCleanShotTitle === 'function')
            ? window.extractCleanShotTitle(rawTitle, shot.id)
            : rawTitle.replace(/^Plano\s+\d+\s*[-—:]\s*/i, '').replace(/^#\d+\s*[-—:]?\s*/, '').trim();

          const info = document.createElement('div');
          info.className = 'shot-block-info';
          info.innerHTML = `
            <span class="shot-block-title">${isApproved ? '<span class="shot-validated-badge">✓</span>' : ''}${isRendered ? '🎬' : '⚪'} #${String(shot.id).padStart(2, '0')} ${escapeHtml(cleanTitle)}</span>
            <span class="shot-block-time">${formatSMPTE(shot.start_time, this.fps)} (${dur.toFixed(1)}s)</span>
          `;
          block.appendChild(info);

          block.addEventListener('click', (e) => {
            e.stopPropagation();
            if (this._justScrubbed) return;
            this.selectShot(shot.id);
            const clickTime = this.getTimeFromEvent(e);
            this.seekTo(clickTime);
          });

          this.laneShots.appendChild(block);
        }
      }
    }

    getVoiceLanes() {
      const lanes = [];

      // 1. Prioritize Cast members explicitly marked as is_singer: true
      if (typeof window !== 'undefined' && window.castManager) {
        const castChars = (typeof window.castManager.getCast === 'function')
          ? window.castManager.getCast()
          : (Array.isArray(window.castManager.cast) ? window.castManager.cast : Object.values(window.castManager.cast || {}));
        for (const char of castChars) {
          if (char && char.is_singer === true && char.name && !lanes.includes(char.name)) {
            lanes.push(char.name);
          }
        }
      }

      // 2. If no cast members marked as singers (e.g. before configuring or in standalone tests),
      // look for characters that sing in subtitles (excluding Instrumental and Duo)
      if (lanes.length === 0) {
        const subs = Array.isArray(this.subtitles) ? this.subtitles : [];
        for (const s of subs) {
          const name = s.singer || s.style || '';
          const nameLower = name.toLowerCase();
          if (name && !nameLower.includes('instrumental') && !nameLower.includes('dúo') && !nameLower.includes('duo')) {
            if (!lanes.includes(name)) {
              lanes.push(name);
            }
          }
        }
      }

      // 3. Fallback if still empty: cast characters (excluding any non-singers)
      if (lanes.length === 0 && typeof window !== 'undefined' && window.castManager) {
        const castChars = (typeof window.castManager.getCast === 'function')
          ? window.castManager.getCast()
          : (Array.isArray(window.castManager.cast) ? window.castManager.cast : Object.values(window.castManager.cast || {}));
        for (const char of castChars) {
          if (char && char.name && char.is_singer !== false && !lanes.includes(char.name)) {
            lanes.push(char.name);
          }
        }
      }

      // 4. Default safe fallback
      if (lanes.length === 0) {
        lanes.push('Voz');
      }

      return lanes;
    }

    getSingerColor(singerName) {
      if (typeof window !== 'undefined' && window.castManager && typeof window.castManager.getCharacter === 'function') {
        const char = window.castManager.getCharacter(singerName);
        if (char && char.color) {
          return char.color;
        }
      }
      const sLower = String(singerName || '').toLowerCase();
      if (sLower.includes('vega')) return '#f43f5e';
      if (sLower.includes('nova')) return '#38bdf8';
      if (sLower.includes('twinber')) return '#a855f7';
      if (sLower.includes('duo') || sLower.includes('dúo')) return '#eab308';
      if (sLower.includes('instrumental')) return '#94a3b8';
      return '#818cf8';
    }

    renderTrackSubtitles() {
      if (!this.laneSubtitles) return;
      this.laneSubtitles.innerHTML = '';

      if (!Array.isArray(this.subtitles)) {
        this.subtitles = [];
      }

      // 1. Identify distinct vocal lanes (GANTT multi-track)
      const lanes = this.getVoiceLanes();
      const numLanes = Math.max(1, lanes.length);
      const totalTrackHeight = 88; // matches CSS height
      const laneHeight = totalTrackHeight / numLanes;
      const barHeight = Math.min(22, Math.max(16, laneHeight - 6));
      const barMarginTop = (laneHeight - barHeight) / 2;

      // 2. Render subtle horizontal lane guide lines in track-content
      for (let l = 0; l < numLanes; l++) {
        const laneGuide = document.createElement('div');
        laneGuide.className = 'vox-lane-guide';
        laneGuide.style.top = `${l * laneHeight}px`;
        laneGuide.style.height = `${laneHeight}px`;
        laneGuide.dataset.laneIndex = String(l);
        laneGuide.dataset.singer = lanes[l];
        laneGuide.title = `Doble clic para añadir frase vocal de ${lanes[l]} aquí`;

        // Double click on empty lane space adds voice segment for this singer at that exact second
        laneGuide.addEventListener('dblclick', (e) => {
          e.stopPropagation();
          const clickTime = this.getTimeFromEvent(e);
          if (typeof window !== 'undefined' && window.player && typeof window.player.addVoiceSegment === 'function') {
            window.player.addVoiceSegment({
              start_time: clickTime,
              singer: lanes[l],
              duration: 3.0
            });
          } else {
            this.addVoiceSegment({
              start_time: clickTime,
              singer: lanes[l],
              duration: 3.0
            });
          }
        });

        this.laneSubtitles.appendChild(laneGuide);
      }

      // 3. Render track header singer indicators if header element exists
      const headerEl = (typeof document !== 'undefined')
        ? (document.getElementById('track-header-subtitles') || (this.laneSubtitles.parentElement ? this.laneSubtitles.parentElement.querySelector('.track-header') : null))
        : null;
      if (headerEl) {
        headerEl.innerHTML = `
          <div class="vox-header-multitrack">
            ${lanes.map((singer) => {
              const color = this.getSingerColor(singer);
              return `
                <div class="vox-header-lane" style="height:${laneHeight}px; color:${color};" title="Añadir frase para ${escapeHtml(singer)} en el cabezal" data-singer="${escapeHtml(singer)}">
                  <span class="vox-lane-dot" style="background:${color};"></span>
                  <span class="vox-lane-name">${escapeHtml(singer)}</span>
                  <button type="button" class="vox-lane-add-mini-btn" title="Añadir frase de ${escapeHtml(singer)} en el cabezal">+</button>
                </div>
              `;
            }).join('')}
          </div>
        `;

        const addBtns = headerEl.querySelectorAll('.vox-lane-add-mini-btn');
        addBtns.forEach((btn) => {
          btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const parentLane = btn.closest('.vox-header-lane');
            const targetSinger = parentLane ? parentLane.dataset.singer : '';
            if (typeof window !== 'undefined' && window.player && typeof window.player.addVoiceSegment === 'function') {
              window.player.addVoiceSegment({ singer: targetSinger });
            } else {
              this.addVoiceSegment({ singer: targetSinger });
            }
          });
        });
      }

      // 4. Render Voice Segment Blocks
      this.subtitles.forEach((sub, idx) => {
        const singerName = sub.singer || sub.style || 'Voz';
        const sLower = String(singerName).toLowerCase();
        const textVal = String(sub.text || '').trim();

        // Completely omit Instrumental from the Voces track
        if (sLower.includes('instrumental') || textVal.toLowerCase().startsWith('[intro')) {
          return;
        }

        const startTime = typeof sub.start_time === 'number' ? sub.start_time : (typeof sub.start === 'number' ? sub.start : 0.0);
        const endTime = typeof sub.end_time === 'number' ? sub.end_time : (typeof sub.end === 'number' ? sub.end : startTime + 5.0);
        const leftPercent = (startTime / this.totalDuration) * 100;
        const widthPercent = ((endTime - startTime) / this.totalDuration) * 100;

        const isDuet = sLower.includes('dúo') || sLower.includes('duo');

        // Duet renders across all active singer lanes so both singers show active simultaneously
        const targetLaneIndices = isDuet
          ? lanes.map((_, i) => i)
          : [Math.max(0, lanes.indexOf(singerName))];

        targetLaneIndices.forEach((laneIndex) => {
          const charColor = isDuet ? '#eab308' : this.getSingerColor(singerName);
          const topPx = (laneIndex * laneHeight) + barMarginTop;

          const block = document.createElement('div');
          block.className = `subtitle-block vox-gantt-block${this.selectedVoiceIndex === idx ? ' selected' : ''}${isDuet ? ' is-duet' : ''}`;
          block.dataset.voiceIndex = String(idx);
          block.dataset.laneIndex = String(laneIndex);
          block.style.left = `${leftPercent}%`;
          block.style.width = `${Math.max(0.6, widthPercent)}%`;
          block.style.top = `${topPx}px`;
          block.style.height = `${barHeight}px`;
          block.style.borderColor = charColor;
          block.style.backgroundColor = hexToRgba(charColor, 0.28);
          block.style.boxShadow = `inset 0 0 8px ${hexToRgba(charColor, 0.25)}`;

          // Left trim handle (In point)
          const handleLeft = document.createElement('div');
          handleLeft.className = 'vox-handle vox-handle-left';
          handleLeft.title = `Ajustar inicio de frase (In) [${formatSMPTE(startTime, this.fps)}]`;
          handleLeft.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            this.selectVoice(idx);
            this.startDrag(e, 'trim-vox-left', idx);
          });
          handleLeft.addEventListener('click', (e) => e.stopPropagation());
          block.appendChild(handleLeft);

          // Center content: lyric text
          const content = document.createElement('div');
          content.className = 'vox-content';
          content.innerHTML = `<span class="vox-text">${escapeHtml(sub.text || '')}</span>`;
          block.appendChild(content);

          // Right trim handle (Out point)
          const handleRight = document.createElement('div');
          handleRight.className = 'vox-handle vox-handle-right';
          handleRight.title = `Ajustar fin de frase (Out) [${formatSMPTE(endTime, this.fps)}]`;
          handleRight.addEventListener('mousedown', (e) => {
            e.stopPropagation();
            this.selectVoice(idx);
            this.startDrag(e, 'trim-vox-right', idx);
          });
          handleRight.addEventListener('click', (e) => e.stopPropagation());
          block.appendChild(handleRight);

          block.title = `[${singerName}] ${formatSMPTE(startTime, this.fps)} - ${formatSMPTE(endTime, this.fps)}: "${sub.text || ''}"`;

          // Mouse down on block body allows moving the whole phrase horizontally
          block.addEventListener('mousedown', (e) => {
            if (e.target && e.target.classList && e.target.classList.contains && e.target.classList.contains('vox-handle')) return;
            e.stopPropagation();

            const clickTime = this.getTimeFromEvent(e);
            const offsetTime = clickTime - startTime;

            this.selectVoice(idx);
            this.startDrag(e, 'move-vox', idx, { offsetTime });
          });

          // Click to select & seek playhead to clicked time
          block.addEventListener('click', (e) => {
            e.stopPropagation();
            if (this.lastDragWasMoved || this._justScrubbed) {
              this.lastDragWasMoved = false;
              return;
            }
            this.selectVoice(idx, false, 'user_click');
            const clickTime = this.getTimeFromEvent(e);
            this.seekTo(clickTime);
          });

          block.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            this.selectVoice(idx, true, 'user_click');
          });

          this.laneSubtitles.appendChild(block);
        });
      });
    }

    selectVoice(index, seekToStart = false, source = 'user_click') {
      this.selectedVoiceIndex = index;
      this.activeVoiceIndex = index;
      const seg = (index >= 0 && index < this.subtitles.length) ? this.subtitles[index] : null;
      if (seg && seg.singer) {
        this.preferredVoiceSinger = seg.singer;
      }
      this.updateActiveVoiceHighlight();

      if (seekToStart && seg && typeof seg.start_time === 'number') {
        this.seekTo(seg.start_time);
      }
      for (const cb of this.onVoiceSelectCallbacks) {
        cb(seg, index, source);
      }
    }

    updateActiveVoiceHighlight() {
      if (!this.laneSubtitles) return;
      const blocks = this.laneSubtitles.querySelectorAll('.subtitle-block');
      blocks.forEach((b) => {
        const bIdx = Number(b.dataset.voiceIndex);
        const isActive = (bIdx === this.activeVoiceIndex);
        b.classList.toggle('selected', isActive);
        b.classList.toggle('active', isActive);
      });
    }

    getVoiceIndexAtTime(time, preferredSinger = null) {
      if (!Array.isArray(this.subtitles) || this.subtitles.length === 0) return -1;
      const t = Number(time) || 0.0;
      const candidates = [];
      for (let i = 0; i < this.subtitles.length; i++) {
        const s = this.subtitles[i];
        const st = typeof s.start_time === 'number' ? s.start_time : 0.0;
        const et = typeof s.end_time === 'number' ? s.end_time : st + 5.0;
        if (t >= (st - 0.0001) && (t < et || (i === this.subtitles.length - 1 && t <= et))) {
          candidates.push(i);
        }
      }
      if (candidates.length === 0) return -1;
      if (candidates.length === 1) return candidates[0];

      if (preferredSinger) {
        const prefLower = String(preferredSinger).toLowerCase();
        const found = candidates.find(idx => {
          const sName = (this.subtitles[idx].singer || '').toLowerCase();
          return sName === prefLower;
        });
        if (found !== undefined) return found;
      }
      return candidates[0];
    }

    getVoiceAtTime(time, preferredSinger = null) {
      const idx = this.getVoiceIndexAtTime(time, preferredSinger);
      if (idx >= 0 && idx < this.subtitles.length) {
        return { index: idx, segment: this.subtitles[idx] };
      }
      return { index: -1, segment: null };
    }

    updateVoiceSinger(index, singer) {
      if (index >= 0 && index < this.subtitles.length) {
        this.subtitles[index].singer = singer;
        this.renderTrackSubtitles();
        this._emitVoiceChange();
        this.selectVoice(index);
      }
    }

    updateVoiceText(index, text) {
      if (index >= 0 && index < this.subtitles.length) {
        this.subtitles[index].text = text;
        this.renderTrackSubtitles();
        this._emitVoiceChange();
      }
    }

    splitVoiceSegment(time) {
      const splitTime = (typeof time === 'number' && !isNaN(time)) ? time : this.currentTime;
      const idx = this.subtitles.findIndex(s => {
        const st = typeof s.start_time === 'number' ? s.start_time : 0;
        const et = typeof s.end_time === 'number' ? s.end_time : st + 5;
        return splitTime >= (st + 0.15) && splitTime <= (et - 0.15);
      });
      if (idx === -1) return false;

      const original = this.subtitles[idx];
      const originalEndTime = typeof original.end_time === 'number' ? original.end_time : 0;

      const secondHalf = {
        ...JSON.parse(JSON.stringify(original)),
        start_time: Math.round(splitTime * 100) / 100,
        end_time: originalEndTime
      };

      original.end_time = Math.round(splitTime * 100) / 100;
      this.subtitles.splice(idx + 1, 0, secondHalf);

      this.renderTrackSubtitles();
      this._emitVoiceChange();
      this.selectVoice(idx + 1);
      return true;
    }

    addVoiceSegment(params = {}) {
      if (!Array.isArray(this.subtitles)) {
        this.subtitles = [];
      }

      const rawStart = (params.start_time !== undefined)
        ? Number(params.start_time)
        : ((params.startTime !== undefined) ? Number(params.startTime) : this.currentTime);
      const startTime = Math.max(0.0, Math.min(Math.max(0.0, this.totalDuration - 0.5), Number(rawStart) || 0.0));

      const rawDur = (params.duration !== undefined)
        ? Number(params.duration)
        : ((params.end_time !== undefined) ? Number(params.end_time) - startTime : 3.0);
      const duration = Math.max(0.5, Number(rawDur) || 3.0);
      const endTime = Math.min(this.totalDuration, startTime + duration);

      let singer = params.singer || '';
      if (!singer) {
        const lanes = this.getVoiceLanes();
        singer = lanes.length > 0 ? lanes[0] : 'Voz';
      }

      const text = (params.text !== undefined && params.text !== null)
        ? String(params.text)
        : 'Nuevo tramo de voz o locución...';

      const newSegment = {
        start_time: Number(startTime.toFixed(2)),
        end_time: Number(endTime.toFixed(2)),
        singer: singer,
        text: text
      };

      let insertIdx = this.subtitles.findIndex(s => {
        const sStart = typeof s.start_time === 'number' ? s.start_time : 0.0;
        return sStart > newSegment.start_time;
      });

      if (insertIdx === -1) {
        this.subtitles.push(newSegment);
        insertIdx = this.subtitles.length - 1;
      } else {
        this.subtitles.splice(insertIdx, 0, newSegment);
      }

      this.renderTrackSubtitles();
      this._emitVoiceChange();
      this.selectVoice(insertIdx, true);
      return newSegment;
    }

    deleteVoiceSegment(index) {
      if (index >= 0 && index < this.subtitles.length) {
        this.subtitles.splice(index, 1);
        this.selectedVoiceIndex = -1;
        this.activeVoiceIndex = -1;
        this.preferredVoiceSinger = null;
        this.renderTrackSubtitles();
        this._emitVoiceChange();
        for (const cb of this.onVoiceSelectCallbacks) {
          cb(null, -1);
        }
        return true;
      }
      return false;
    }

    _emitVoiceChange() {
      for (const cb of this.onVoiceChangeCallbacks) {
        cb(this.subtitles);
      }
      for (const cb of this.onProjectChangeCallbacks) {
        cb(this.shots);
      }
    }

    renderTrackPins() {
      if (!this.lanePins) return;
      this.lanePins.innerHTML = '';

      // Pins derived from shots with RunPod notes or directions
      for (const shot of this.shots) {
        if (shot.runpod_notes && Object.keys(shot.runpod_notes).length > 0) {
          const pin = document.createElement('div');
          pin.className = 'pin-marker';
          const leftPercent = (shot.start_time / this.totalDuration) * 100;
          pin.style.left = `${leftPercent}%`;
          const noteText = shot.runpod_notes.spatial_anchor || shot.runpod_notes.model || 'RunPod Note';
          pin.title = `Shot #${shot.id} Pin: ${noteText}`;
          pin.addEventListener('click', (e) => {
            e.stopPropagation();
            if (this._justScrubbed) return;
            this.selectShot(shot.id);
            this.seekTo(shot.start_time);
          });
          this.lanePins.appendChild(pin);
        }
      }
    }

    selectShot(shotId) {
      this.activeShotId = shotId;
      if (this.laneShots) {
        const blocks = this.laneShots.querySelectorAll('.shot-block');
        blocks.forEach((b) => {
          b.classList.toggle('active', b.dataset.shotId === String(shotId));
        });
      }
      const shot = this.shots.find((s) => s.id === shotId);
      if (shot) {
        for (const cb of this.onShotSelectCallbacks) {
          cb(shot);
        }
      }
    }

    seekTo(timeSeconds) {
      this.setPlayhead(timeSeconds, 'user');
      for (const cb of this.onSeekCallbacks) {
        cb(this.currentTime);
      }
    }

    seek(timeSeconds) {
      this.seekTo(timeSeconds);
    }

    handleRulerScrubStart(e) {
      this.isDragging = true;
      this.dragType = 'scrub';
      this.dragStartX = (e && typeof e.clientX === 'number') ? e.clientX : 0;
      this.dragMoved = false;
      this.hideSnapIndicator();
      this.updateScrubFromEvent(e);
    }

    updateScrubFromEvent(e) {
      const rawTime = this.getTimeFromEvent(e);
      this.hideSnapIndicator();
      this.seekTo(rawTime);
    }

    startDrag(e, type, shotId, extra = {}) {
      this.isDragging = true;
      this.dragType = type;
      this.activeDragShotId = shotId;
      this.activeDragVoiceIdx = (typeof shotId === 'number' && type.includes('vox')) ? shotId : null;
      this.dragStartX = e.clientX;
      this.dragStartTime = this.currentTime;
      this.dragMoved = false;
      this.dragExtra = extra;
    }

    handleDragMove(e) {
      if (this.dragType === 'scrub') {
        if (!this.dragMoved && Math.abs(e.clientX - this.dragStartX) > 2) {
          this.dragMoved = true;
        }
        this.updateScrubFromEvent(e);
        return;
      }

      const candidateTime = this.getTimeFromEvent(e);

      if (!this.dragMoved) {
        if (Math.abs(e.clientX - this.dragStartX) < 2) return;
        this.dragMoved = true;
        for (const cb of this.onBeforeEditCallbacks) {
          cb(this.dragType, this.activeDragShotId);
        }
      }

      if (this.dragType === 'trim-left') {
        const idx = this.shots.findIndex(s => s.id === this.activeDragShotId);
        if (idx > 0 && Math.abs(this.shots[idx - 1].end_time - this.shots[idx].start_time) < 0.05) {
          this.trimRolling(this.shots[idx - 1].id, candidateTime, { shiftKey: e.shiftKey });
        } else {
          this.trimStandard(this.activeDragShotId, 'left', candidateTime, { shiftKey: e.shiftKey });
        }
      } else if (this.dragType === 'trim-right') {
        const idx = this.shots.findIndex(s => s.id === this.activeDragShotId);
        if (idx < this.shots.length - 1 && Math.abs(this.shots[idx + 1].start_time - this.shots[idx].end_time) < 0.05) {
          this.trimRolling(this.activeDragShotId, candidateTime, { shiftKey: e.shiftKey });
        } else if (this.editMode === 'ripple') {
          this.trimRipple(this.activeDragShotId, candidateTime, { shiftKey: e.shiftKey });
        } else {
          this.trimStandard(this.activeDragShotId, 'right', candidateTime, { shiftKey: e.shiftKey });
        }
      } else if (this.dragType === 'seam') {
        this.trimRolling(this.activeDragShotId, candidateTime, { shiftKey: e.shiftKey });
      } else if (this.dragType === 'trim-atm-left') {
        this.trimAtmosphereStandard(this.activeDragShotId, 'left', candidateTime, { shiftKey: e.shiftKey });
      } else if (this.dragType === 'trim-atm-right') {
        this.trimAtmosphereStandard(this.activeDragShotId, 'right', candidateTime, { shiftKey: e.shiftKey });
      } else if (this.dragType === 'seam-atm') {
        this.trimAtmosphereRolling(this.activeDragShotId, candidateTime, { shiftKey: e.shiftKey });
      } else if (this.dragType === 'trim-vox-left') {
        const vIdx = this.activeDragVoiceIdx !== null ? this.activeDragVoiceIdx : this.activeDragShotId;
        this.trimVoice(vIdx, 'left', candidateTime, { shiftKey: e.shiftKey });
      } else if (this.dragType === 'trim-vox-right') {
        const vIdx = this.activeDragVoiceIdx !== null ? this.activeDragVoiceIdx : this.activeDragShotId;
        this.trimVoice(vIdx, 'right', candidateTime, { shiftKey: e.shiftKey });
      } else if (this.dragType === 'move-vox') {
        const vIdx = this.activeDragVoiceIdx !== null ? this.activeDragVoiceIdx : this.activeDragShotId;
        this.moveVoice(vIdx, candidateTime, { shiftKey: e.shiftKey });
      }
    }

    handleDragEnd(e) {
      const type = this.dragType;
      const wasMoved = this.dragMoved;
      this.lastDragWasMoved = wasMoved;
      this.isDragging = false;
      this.dragType = null;
      this.activeDragShotId = null;
      this.activeDragVoiceIdx = null;
      this.dragMoved = false;
      this.dragExtra = null;
      this.hideSnapIndicator();

      if (wasMoved || type === 'scrub') {
        this._justScrubbed = true;
        clearTimeout(this._scrubTimeout);
        this._scrubTimeout = setTimeout(() => {
          this._justScrubbed = false;
        }, 150);
      }

      if (wasMoved && type && type !== 'scrub') {
        if (type.includes('vox')) {
          this._emitVoiceChange();
        }
        this.notifyProjectChange();
      }
    }

    trimVoice(voiceIndex, handle, candidateTime, options = {}) {
      const idx = Number(voiceIndex);
      if (isNaN(idx) || idx < 0 || idx >= this.subtitles.length) return false;
      const sub = this.subtitles[idx];

      // Vocal boundaries are free by default so the director can trim by ear
      const snapped = (options.forceSnap)
        ? this.snapTime(candidateTime, options)
        : candidateTime;

      if (handle === 'left') {
        const upperLimit = (typeof sub.end_time === 'number' ? sub.end_time : (sub.start_time + 1)) - 0.1;
        const clampedStart = Math.max(0.0, Math.min(upperLimit, snapped));
        sub.start_time = Number(clampedStart.toFixed(2));
      } else if (handle === 'right') {
        const lowerLimit = (typeof sub.start_time === 'number' ? sub.start_time : 0.0) + 0.1;
        const clampedEnd = Math.max(lowerLimit, Math.min(this.totalDuration, snapped));
        sub.end_time = Number(clampedEnd.toFixed(2));
      }

      this.renderTrackSubtitles();
      this._emitVoiceChange();
      this.selectVoice(idx);
      return true;
    }

    moveVoice(voiceIndex, candidateTime, options = {}) {
      const idx = Number(voiceIndex);
      if (isNaN(idx) || idx < 0 || idx >= this.subtitles.length) return false;
      const sub = this.subtitles[idx];

      const dur = (typeof sub.end_time === 'number' ? sub.end_time : sub.start_time + 1) - (typeof sub.start_time === 'number' ? sub.start_time : 0);
      const offset = (this.dragExtra && typeof this.dragExtra.offsetTime === 'number') ? this.dragExtra.offsetTime : 0;
      const rawStart = candidateTime - offset;
      const snapped = (options.forceSnap)
        ? this.snapTime(rawStart, options)
        : rawStart;

      const clampedStart = Math.max(0.0, Math.min(this.totalDuration - dur, snapped));
      sub.start_time = Number(clampedStart.toFixed(2));
      sub.end_time = Number((clampedStart + dur).toFixed(2));

      this.renderTrackSubtitles();
      this._emitVoiceChange();
      this.selectVoice(idx);
      return true;
    }

    // =========================================================================
    // Core Trimming & Editing Mathematical Algorithms
    // =========================================================================

    /**
     * Standard Trim: Adjusts the left (start) or right (end) boundary of a shot.
     * Clamped to adjacent shots and minimum duration (1 frame).
     */
    trimStandard(shotId, handle, candidateTime, options = {}) {
      const idx = this.shots.findIndex((s) => s.id === shotId);
      if (idx === -1) return { success: false, error: 'Shot not found', shots: this.shots };

      const shot = this.shots[idx];
      const snappedTime = this.snapTime(candidateTime, options);

      if (handle === 'left') {
        const lowerBound = idx === 0 ? 0.0 : this.shots[idx - 1].end_time;
        const upperBound = shot.end_time - this.minDuration;
        const clampedStart = Math.min(upperBound, Math.max(lowerBound, snappedTime));
        shot.start_time = Number(clampedStart.toFixed(6));
        shot.duration = Number((shot.end_time - shot.start_time).toFixed(6));
      } else if (handle === 'right') {
        const lowerBound = shot.start_time + this.minDuration;
        const upperBound = idx === this.shots.length - 1 ? this.totalDuration : this.shots[idx + 1].start_time;
        const clampedEnd = Math.min(upperBound, Math.max(lowerBound, snappedTime));
        shot.end_time = Number(clampedEnd.toFixed(6));
        shot.duration = Number((shot.end_time - shot.start_time).toFixed(6));
      }

      this.renderTrackShots();
      return { success: true, shots: this.shots };
    }

    /**
     * Rolling Edit: Dragging the shared seam between shot N and shot N+1 shifts both synchronously,
     * preserving total duration (duration_N + duration_{N+1} = constant).
     */
    trimRolling(shotId, newBoundary, options = {}) {
      const idx = this.shots.findIndex((s) => s.id === shotId);
      if (idx === -1 || idx === this.shots.length - 1) {
        return { success: false, error: 'Cannot roll last shot boundary or invalid ID', shots: this.shots };
      }

      if (options.boundary === 'start' || (idx === 0 && options.delta && options.delta < 0)) {
        return { success: false, error: 'Cannot roll project start boundary', shots: this.shots };
      }

      const shotA = this.shots[idx];
      const shotB = this.shots[idx + 1];
      const totalPairDuration = (shotA.end_time - shotA.start_time) + (shotB.end_time - shotB.start_time);

      let targetSeam = Number(this.snapTime(newBoundary, options));

      // Clamp left: shotA must retain at least minDuration (1 frame)
      if (targetSeam - shotA.start_time < this.minDuration) {
        targetSeam = shotA.start_time + this.minDuration;
      }
      // Clamp right: shotB must retain at least minDuration (1 frame)
      if (shotB.end_time - targetSeam < this.minDuration) {
        targetSeam = shotB.end_time - this.minDuration;
      }

      shotA.end_time = Number(targetSeam.toFixed(6));
      shotA.duration = Number((shotA.end_time - shotA.start_time).toFixed(6));
      shotB.start_time = Number(targetSeam.toFixed(6));
      shotB.duration = Number((shotB.end_time - shotB.start_time).toFixed(6));

      this.renderTrackShots();
      return { success: true, shots: this.shots };
    }

    /**
     * Ripple Edit: Adjusting shot end cascades all downstream shots (k > N) by delta.
     */
    trimRipple(shotId, newEnd, options = {}) {
      const idx = this.shots.findIndex((s) => s.id === shotId);
      if (idx === -1) {
        return { success: false, error: 'Shot not found', shots: this.shots };
      }

      const targetShot = this.shots[idx];
      let candidateEnd = Number(this.snapTime(newEnd, options));

      if (candidateEnd - targetShot.start_time < this.minDuration) {
        candidateEnd = targetShot.start_time + this.minDuration;
      }

      const delta = candidateEnd - targetShot.end_time;
      targetShot.end_time = Number(candidateEnd.toFixed(6));
      targetShot.duration = Number((targetShot.end_time - targetShot.start_time).toFixed(6));

      // Cascade shift across all subsequent downstream shots
      for (let i = idx + 1; i < this.shots.length; i++) {
        this.shots[i].start_time = Number((this.shots[i].start_time + delta).toFixed(6));
        this.shots[i].end_time = Number((this.shots[i].end_time + delta).toFixed(6));
      }

      this.renderTrackShots();
      return { success: true, shots: this.shots };
    }

    /**
     * Ripple Delete: Removes a shot and shifts subsequent shots backward by its duration.
     */
    rippleDelete(shotId) {
      const idx = this.shots.findIndex((s) => s.id === shotId);
      if (idx === -1) return this.shots;

      const deletedShot = this.shots[idx];
      const delta = deletedShot.duration;
      this.shots.splice(idx, 1);

      for (let i = idx; i < this.shots.length; i++) {
        this.shots[i].start_time = Number((this.shots[i].start_time - delta).toFixed(6));
        this.shots[i].end_time = Number((this.shots[i].end_time - delta).toFixed(6));
      }

      this.renderTrackShots();
      this.notifyProjectChange();
      return this.shots;
    }

    /**
     * Detects overlapping shot collisions.
     */
    detectCollisions(shots) {
      const list = shots || this.shots;
      const collisions = [];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i];
          const b = list[j];
          if (a.start_time < b.end_time && b.start_time < a.end_time) {
            collisions.push({ shotA: a.id, shotB: b.id });
          }
        }
      }
      return collisions;
    }

    // =========================================================================
    // Atmosphere & Lighting Track Management & Editing
    // =========================================================================

    getScoreSectionIndexAtTime(seconds) {
      const sections = this.scoreSections || (this.scoreData && this.scoreData.sections);
      if (!Array.isArray(sections)) return -1;
      const t = Math.max(0.0, Math.min(this.totalDuration, Number(seconds) || 0.0));
      for (let i = 0; i < sections.length; i++) {
        const sec = sections[i];
        const s = sec.start_time ?? sec.startTime ?? 0.0;
        const e = sec.end_time ?? sec.endTime ?? this.totalDuration;
        if (t >= s && t < e) return i;
      }
      return -1;
    }

    updateActiveScoreHighlight() {
      if (!this.laneScore || typeof this.laneScore.querySelectorAll !== 'function') return;
      const blocks = this.laneScore.querySelectorAll('.score-section-block');
      blocks.forEach((block) => {
        const idx = Number(block.dataset ? block.dataset.sectionIndex : (block.getAttribute && block.getAttribute('data-section-index')));
        const isCurrent = (idx === this.activeScoreSectionIndex);
        block.classList.toggle('active', isCurrent);
        block.classList.toggle('selected', isCurrent);
      });
    }

    getAtmosphereAtTime(seconds) {
      const t = Math.max(0.0, Math.min(this.totalDuration, Number(seconds) || 0.0));
      return this.atmosphere.find(a => t >= a.start_time && t < a.end_time) ||
             this.atmosphere[this.atmosphere.length - 1] || null;
    }

    updateActiveAtmosphereHighlight() {
      if (!this.laneAtmosphere) return;
      const blocks = this.laneAtmosphere.querySelectorAll('.atmosphere-block');
      blocks.forEach((block) => {
        const isCurrent = (block.dataset.atmId === this.activeAtmosphereId);
        block.classList.toggle('selected', isCurrent);
      });
    }

    onAtmosphereSelect(callback) {
      if (typeof callback === 'function') {
        this.onAtmosphereSelectCallbacks.push(callback);
      }
    }

    selectAtmosphere(atmId, source = 'user') {
      this.activeAtmosphereId = String(atmId);
      this.updateActiveAtmosphereHighlight();
      const atm = this.getActiveAtmosphere();
      if (atm) {
        for (const cb of this.onAtmosphereSelectCallbacks) {
          cb(atm, source);
        }
      }
      return atm;
    }

    getActiveAtmosphere() {
      return this.atmosphere.find((a) => a.id === this.activeAtmosphereId) || this.atmosphere[0] || null;
    }

    updateAtmosphere(atmId, fields = {}) {
      const atm = this.atmosphere.find((a) => a.id === atmId);
      if (!atm) return null;
      if (fields.new_boundary !== undefined && typeof fields.new_boundary === 'number') {
        this.trimAtmosphereRolling(atmId, fields.new_boundary);
      }
      if (fields.state !== undefined) atm.state = String(fields.state);
      if (fields.title !== undefined) atm.title = String(fields.title);
      if (fields.color_temp !== undefined) atm.color_temp = String(fields.color_temp);
      if (fields.css_class !== undefined) atm.css_class = String(fields.css_class);
      if (fields.prompt !== undefined) atm.prompt = String(fields.prompt);
      if (this.laneAtmosphere) this.renderTrackAtmosphere();
      this.notifyProjectChange();
      return atm;
    }

    updateActiveAtmosphere(fields = {}) {
      return this.updateAtmosphere(this.activeAtmosphereId, fields);
    }

    trimAtmosphereRolling(atmId, newBoundary, options = {}) {
      const idx = this.atmosphere.findIndex((a) => a.id === atmId);
      if (idx === -1 || idx === this.atmosphere.length - 1) {
        return { success: false, error: 'Cannot roll last atmosphere boundary', atmosphere: this.atmosphere };
      }

      const atmA = this.atmosphere[idx];
      const atmB = this.atmosphere[idx + 1];

      let targetSeam = Number(this.snapTime(newBoundary, options));

      // Clamp left
      if (targetSeam - atmA.start_time < this.minDuration) {
        targetSeam = atmA.start_time + this.minDuration;
      }
      // Clamp right
      if (atmB.end_time - targetSeam < this.minDuration) {
        targetSeam = atmB.end_time - this.minDuration;
      }

      atmA.end_time = Number(targetSeam.toFixed(6));
      atmB.start_time = Number(targetSeam.toFixed(6));

      if (this.laneAtmosphere) this.renderTrackAtmosphere();
      const active = this.getActiveAtmosphere();
      if (active) {
        for (const cb of this.onAtmosphereSelectCallbacks) {
          cb(active);
        }
      }
      this.notifyProjectChange();
      return { success: true, atmosphere: this.atmosphere };
    }

    trimAtmosphereStandard(atmId, handle, candidateTime, options = {}) {
      const idx = this.atmosphere.findIndex((a) => a.id === atmId);
      if (idx === -1) return { success: false, error: 'Atmosphere not found', atmosphere: this.atmosphere };

      const atm = this.atmosphere[idx];
      const snappedTime = this.snapTime(candidateTime, options);

      if (handle === 'left') {
        const lowerBound = idx === 0 ? 0.0 : this.atmosphere[idx - 1].end_time;
        const upperBound = atm.end_time - this.minDuration;
        const clampedStart = Math.min(upperBound, Math.max(lowerBound, snappedTime));
        atm.start_time = Number(clampedStart.toFixed(6));
        if (idx > 0) {
          this.atmosphere[idx - 1].end_time = atm.start_time;
        }
      } else if (handle === 'right') {
        const lowerBound = atm.start_time + this.minDuration;
        const upperBound = idx === this.atmosphere.length - 1 ? this.totalDuration : this.atmosphere[idx + 1].start_time;
        const clampedEnd = Math.min(upperBound, Math.max(lowerBound, snappedTime));
        atm.end_time = Number(clampedEnd.toFixed(6));
        if (idx < this.atmosphere.length - 1) {
          this.atmosphere[idx + 1].start_time = atm.end_time;
        }
      }

      if (this.laneAtmosphere) this.renderTrackAtmosphere();
      const active = this.getActiveAtmosphere();
      if (active) {
        for (const cb of this.onAtmosphereSelectCallbacks) {
          cb(active);
        }
      }
      this.notifyProjectChange();
      return { success: true, atmosphere: this.atmosphere };
    }

    splitAtmosphereAtTime(splitTime, fields = {}) {
      const t = splitTime !== undefined && splitTime !== null ? Number(splitTime) : this.currentTime;
      let idx = this.atmosphere.findIndex((a) => t > a.start_time + this.minDuration && t < a.end_time - this.minDuration);
      if (idx === -1) {
        const active = this.getActiveAtmosphere();
        if (!active) return { success: false, error: 'No atmosphere to split' };
        idx = this.atmosphere.findIndex((a) => a.id === active.id);
        if (idx === -1) return { success: false, error: 'Active atmosphere not found' };
      }

      const target = this.atmosphere[idx];
      let splitPoint = t;
      if (splitPoint <= target.start_time + this.minDuration || splitPoint >= target.end_time - this.minDuration) {
        splitPoint = (target.start_time + target.end_time) / 2;
      }

      const snappedSplit = this.snapTime(splitPoint);
      const newEnd = Number(snappedSplit.toFixed(6));
      const oldEnd = target.end_time;

      target.end_time = newEnd;

      const newId = fields.id || `atm_${Date.now()}`;
      const newAtm = {
        id: newId,
        start_time: newEnd,
        end_time: oldEnd,
        state: fields.state || `${target.state}_VAR`,
        title: fields.title || `${target.title || target.state} (Variación)`,
        color_temp: fields.color_temp || target.color_temp || '5000K',
        css_class: fields.css_class || target.css_class || 'atm-noche',
        prompt: fields.prompt !== undefined ? String(fields.prompt) : (target.prompt || '')
      };

      this.atmosphere.splice(idx + 1, 0, newAtm);
      this.selectAtmosphere(newId);
      if (this.laneAtmosphere) this.renderTrackAtmosphere();
      this.notifyProjectChange();
      return { success: true, newAtmosphere: newAtm, atmosphere: this.atmosphere };
    }

    deleteAtmosphere(atmId = null) {
      const idToDelete = atmId || this.activeAtmosphereId;
      if (this.atmosphere.length <= 1) {
        return { success: false, error: 'Cannot delete the only atmosphere track segment' };
      }

      const idx = this.atmosphere.findIndex((a) => a.id === idToDelete);
      if (idx === -1) return { success: false, error: 'Atmosphere not found' };

      const target = this.atmosphere[idx];
      if (idx > 0) {
        this.atmosphere[idx - 1].end_time = target.end_time;
        this.activeAtmosphereId = this.atmosphere[idx - 1].id;
      } else {
        this.atmosphere[1].start_time = target.start_time;
        this.activeAtmosphereId = this.atmosphere[1].id;
      }

      this.atmosphere.splice(idx, 1);
      if (this.laneAtmosphere) this.renderTrackAtmosphere();
      const active = this.getActiveAtmosphere();
      if (active) {
        for (const cb of this.onAtmosphereSelectCallbacks) {
          cb(active);
        }
      }
      this.notifyProjectChange();
      return { success: true, atmosphere: this.atmosphere };
    }

    notifyProjectChange() {
      for (const cb of this.onProjectChangeCallbacks) {
        cb(this.shots);
      }
    }

    // Callbacks registrations
    onSeek(fn) {
      this.onSeekCallbacks.push(fn);
    }

    onShotSelect(fn) {
      this.onShotSelectCallbacks.push(fn);
    }

    onProjectChange(fn) {
      this.onProjectChangeCallbacks.push(fn);
    }

    onBeforeEdit(fn) {
      this.onBeforeEditCallbacks.push(fn);
    }

    onEditModeChange(fn) {
      this.onEditModeChangeCallbacks.push(fn);
    }

    onSnapToggle(fn) {
      this.onSnapToggleCallbacks.push(fn);
    }

    onVoiceSelect(fn) {
      this.onVoiceSelectCallbacks.push(fn);
    }

    onVoiceChange(fn) {
      this.onVoiceChangeCallbacks.push(fn);
    }

    /**
     * Retrieves a shot by numeric ID.
     */
    getShot(id) {
      return this.shots.find((s) => s.id === id);
    }

    /**
     * Retrieves the shot active at a specific timestamp in seconds.
     */
    getShotAtTime(time) {
      return this.shots.find((s) => time >= s.start_time && time < s.end_time) || null;
    }

    /**
     * Creates an interactive blank shot on the timeline.
     * @param {object} [options={}]
     * @returns {object} The created blank shot.
     */
    createBlankShot(options = {}) {
      const startTime = options.startTime !== undefined ? Number(options.startTime) : (options.start_time !== undefined ? Number(options.start_time) : this.currentTime);
      if (startTime >= this.totalDuration) {
        throw new Error('Cannot create shot outside project duration');
      }

      const requestedDur = options.duration !== undefined ? Number(options.duration) : (options.end_time !== undefined ? Number(options.end_time) - startTime : 5.0);
      const endTime = Math.min(this.totalDuration, startTime + requestedDur);
      const nextId = this.shots.reduce((max, s) => Math.max(max, s.id || 0), 0) + 1;
      const title = (options.title && options.title.trim().length > 0) ? options.title.trim() : `Plano ${nextId}`;

      const newShot = {
        id: nextId,
        name: title,
        title,
        start_time: Number(startTime.toFixed(6)),
        end_time: Number(endTime.toFixed(6)),
        duration: Number((endTime - startTime).toFixed(6)),
        image_path: options.image_path || null,
        prompt: options.prompt || '',
        reference_images: Array.isArray(options.reference_images) ? [...options.reference_images] : [],
        section: options.section || 'Intro',
        singer: options.singer || 'instrumental',
        cast: Array.isArray(options.cast) ? [...options.cast] : [],
        has_singing: Boolean(options.has_singing),
        runpod_notes: options.runpod_notes ? { ...options.runpod_notes } : {}
      };

      this.shots.push(newShot);
      this.shots.sort((a, b) => a.start_time - b.start_time);
      this.renderTrackShots();
      this.selectShot(newShot.id);
      this.notifyProjectChange();
      return newShot;
    }

    /**
     * Alias for createBlankShot.
     */
    addBlankShot(options = {}) {
      return this.createBlankShot(options);
    }

    /**
     * Creates a blank shot occupying the gap between contiguous shots.
     * @param {number} timestamp
     * @returns {object}
     */
    createShotInGap(timestamp) {
      const sorted = [...this.shots].sort((a, b) => a.start_time - b.start_time);
      for (let i = 0; i < sorted.length - 1; i++) {
        const cur = sorted[i];
        const next = sorted[i + 1];
        if (timestamp >= cur.end_time && timestamp <= next.start_time) {
          return this.createBlankShot({
            startTime: cur.end_time,
            duration: next.start_time - cur.end_time
          });
        }
      }
      return this.createBlankShot({
        startTime: Math.min(timestamp, Math.max(0, this.totalDuration - 0.1)),
        duration: 5.0
      });
    }

    /**
     * Renders procedural gothic card HTML for a blank shot placeholder.
     * @param {object} shot
     * @returns {string} HTML string.
     */
    renderPlaceholderCard(shot) {
      const title = escapeHtml((shot && (shot.title || shot.name)) || 'Plano 1');
      const prompt = escapeHtml((shot && shot.prompt) || 'Esperando a Nova para generación de keyframe...');
      return `<div class="gothic-blank-card"><div class="card-rivets">● ● ● ●</div><div class="card-inner"><div class="card-title">${title}</div><div class="card-prompt">«${prompt}»</div><div class="card-badge">Esperando a Nova</div></div></div>`;
    }

    /**
     * Assigns a keyframe image path to a shot, updating the timeline thumbnail immediately.
     * @param {number} shotId
     * @param {string|null} imagePath
     * @param {object} [options={}]
     * @returns {object}
     */
    setShotImage(shotId, imagePath, options = {}) {
      if (imagePath !== null && imagePath !== undefined) {
        const ext = String(imagePath).split('.').pop().toLowerCase();
        const allowed = ['png', 'jpg', 'jpeg', 'webp'];
        if (!allowed.includes(ext)) {
          throw new Error('Unsupported image format. Allowed: PNG, JPG, WEBP');
        }
      }
      const shot = this.shots.find((s) => s.id === shotId);
      if (!shot) throw new Error(`Shot ID ${shotId} not found`);
      shot.image_path = imagePath;
      this.renderTrackShots();
      this.notifyProjectChange();
      return shot;
    }

    /**
     * Returns thumbnail path or placeholder for a shot.
     * @param {number} shotId
     * @returns {string}
     */
    getShotThumbnail(shotId) {
      const shot = this.shots.find((s) => s.id === shotId);
      return (shot && shot.image_path) ? shot.image_path : 'assets/placeholder_keyframe.png';
    }

    /**
     * Updates concise prompt for a shot with validation.
     * @param {number} shotId
     * @param {string} prompt
     * @param {object} [options={}]
     * @returns {object}
     */
    updatePrompt(shotId, prompt, options = {}) {
      if (typeof prompt !== 'string' || prompt.trim().length === 0) {
        throw new Error('Prompt cannot be empty or whitespace');
      }
      if (options && options.maxLen && prompt.length > options.maxLen) {
        throw new RangeError('Prompt exceeds maximum length');
      }
      const shot = this.shots.find((s) => s.id === shotId);
      if (shot) {
        shot.prompt = prompt;
        this.notifyProjectChange();
      }
      return shot;
    }

    setDraftPrompt(shotId, draft) {
      this.drafts.set(shotId, draft);
    }

    getDraftPrompt(shotId) {
      return this.drafts.get(shotId);
    }

    /**
     * Adds reference image to a shot with deduplication and format check.
     * @param {number} shotId
     * @param {string} filePath
     * @param {object} [options={}]
     * @returns {object}
     */
    addReferenceImage(shotId, filePath, options = {}) {
      const ext = String(filePath).split('.').pop().toLowerCase();
      const allowed = ['png', 'jpg', 'jpeg', 'webp'];
      if (!allowed.includes(ext)) {
        throw new Error('Unsupported image format. Allowed: PNG, JPG, WEBP');
      }
      const shot = this.shots.find((s) => s.id === shotId);
      if (shot) {
        shot.reference_images = shot.reference_images || [];
        if (!shot.reference_images.includes(filePath)) {
          shot.reference_images.push(filePath);
          this.notifyProjectChange();
        }
      }
      return shot;
    }

    /**
     * Builds structured payload for Nova keyframe generation.
     * @param {number} shotId
     * @returns {object}
     */
    buildKeyframeRequest(shotId) {
      const shot = this.shots.find((s) => s.id === shotId);
      if (!shot) throw new Error(`Shot ${shotId} not found`);
      return {
        shot_id: shotId,
        prompt: shot.prompt || '',
        reference_images: shot.reference_images ? [...shot.reference_images] : [],
        aspect_ratio: '16:9',
        model: 'Wan 2.1',
        cast: shot.cast ? [...shot.cast] : [],
        character_sheets: (shot.cast && shot.cast.length > 0) ? shot.cast.map((c) => `/sheets/${c}.png`) : []
      };
    }

    /**
     * Calculates LatentSync pre/post-roll margins for a shot.
     */
    calculateLatentSyncMargins(shot) {
      return calculateLatentSyncMargins(shot, this.totalDuration, this.fps);
    }
  }

  TimelineEngine.calculateLatentSyncMargins = calculateLatentSyncMargins;
  TimelineEngine.formatSMPTE = formatSMPTE;

  return TimelineEngine;
});
