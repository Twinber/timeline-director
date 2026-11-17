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
// 2. Canonical Initial Shot Manifest (Awaken The Lyre — 14 Shots)
// ============================================================================

const CANONICAL_SHOTS = [
  {
    id: 1,
    name: "Intro Piano Solo",
    title: "Plano 01 — El Vacío y el Piano",
    start_time: 0.0,
    end_time: 10.5,
    duration: 10.5,
    section: "INTRO",
    singer: "instrumental",
    has_singing: false,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_01_catedral_lira_wide.png",
    prompt: "Gran plano general de la catedral gótica en penumbra, piano de cola con luz cenital tenue, cables de lira flotando.",
    spatial_anchor: "Piano en el tercio inferior, catedral elevándose hacia la penumbra.",
    environment: "ESTADO_01_NOCHE_PENUMBRA"
  },
  {
    id: 2,
    name: "Intro Cuerdas y Vocalise Vega",
    title: "Plano 02 — Vocalise de Vega",
    start_time: 10.5,
    end_time: 20.0,
    duration: 9.5,
    section: "INTRO",
    singer: "vega",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_02_vega_vocalise_high_notes.png",
    prompt: "Plano medio de Vega con pelo magenta y circuitos encendiéndose, labios entreabiertos en vocalise lírico.",
    spatial_anchor: "Vega en tres cuartos perfil, luz de contra neón magenta.",
    environment: "ESTADO_01_NOCHE_PENUMBRA"
  },
  {
    id: 3,
    name: "Estrofa 1A Vega",
    title: "Plano 03 — Estrofa 1A Vega",
    start_time: 20.0,
    end_time: 41.0,
    duration: 21.0,
    section: "VERSE 1",
    singer: "vega",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_03_vega_estrofa_1a.png",
    prompt: "Vega tocando notas graves en el teclado, mirada intensa a la cámara, atmósfera íntima de metal sinfónico.",
    spatial_anchor: "Vega sentada al piano a la izquierda, ángulo 24mm bajo.",
    environment: "ESTADO_01_NOCHE_PENUMBRA"
  },
  {
    id: 4,
    name: "Estrofa 1B Nova y Twinber Guitarra",
    title: "Plano 04 — Despertar de Nova y Guitarra",
    start_time: 41.0,
    end_time: 61.0,
    duration: 20.0,
    section: "VERSE 1",
    singer: "nova",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_04_nova_despertar_twinber_fondo.png",
    prompt: "Primer plano de Nova abriendo los ojos con circuitos cian eléctricos, silueta de Twinber con guitarra al fondo.",
    spatial_anchor: "Nova en primer término a la derecha, Twinber difuminado al fondo.",
    environment: "ESTADO_01_NOCHE_PENUMBRA"
  },
  {
    id: 5,
    name: "Pre-Estribillo 1 Call and Response",
    title: "Plano 05 — Diálogo Call & Response",
    start_time: 61.0,
    end_time: 84.0,
    duration: 23.0,
    section: "PRE-CHORUS",
    singer: "duo",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_05_nova_vega_call_and_response.png",
    prompt: "Plano conjunto de Vega y Nova alternando frases líricas, contraste cromático magenta y cian vibrante.",
    spatial_anchor: "Vega a la izquierda y Nova a la derecha, mirándose.",
    environment: "ESTADO_02_RUPTURA_DROP"
  },
  {
    id: 6,
    name: "Estribillo 1A Wake Up The Lyre",
    title: "Plano 06 — Estribillo 1A Catedral Iluminada",
    start_time: 84.0,
    end_time: 101.0,
    duration: 17.0,
    section: "CHORUS 1",
    singer: "duo",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_06_estribillo_1_catedral_iluminada.png",
    prompt: "Explosión visual del drop sinfónico, arcos de la catedral brillando con runas de luz, las dos hermanas cantando al unísono.",
    spatial_anchor: "Dúo central, cámara en travelling ascendente hacia la bóveda.",
    environment: "ESTADO_02_RUPTURA_DROP"
  },
  {
    id: 7,
    name: "Estribillo 1B Bring The Dawn",
    title: "Plano 07 — Espalda con Espalda Dúo",
    start_time: 101.0,
    end_time: 116.0,
    duration: 15.0,
    section: "CHORUS 1",
    singer: "duo",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_07_espalda_con_espalda_duo.png",
    prompt: "Vega y Nova cantando espalda con espalda, pelo y cables entrelazándose con energía etérea.",
    spatial_anchor: "Composición simétrica centrada, rotación lenta de cámara.",
    environment: "ESTADO_02_RUPTURA_DROP"
  },
  {
    id: 8,
    name: "Interludio Transicion Ritmica",
    title: "Plano 08 — Travelling Fondo Elevado",
    start_time: 116.0,
    end_time: 119.0,
    duration: 3.0,
    section: "INTERLUDE",
    singer: "instrumental",
    has_singing: false,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_08_travelling_fondo_elevado.png",
    prompt: "Rápido travelling sobre las cuerdas de la guitarra y los martillos del piano al ritmo de la batería doble bombo.",
    spatial_anchor: "Perspectiva macro a ras de cuerdas, desenfoque cinemático.",
    environment: "ESTADO_02_RUPTURA_DROP"
  },
  {
    id: 9,
    name: "Estrofa 2 Vega y Nova",
    title: "Plano 09 — Estrofa 2 Hierro y Cristal",
    start_time: 119.0,
    end_time: 139.0,
    duration: 20.0,
    section: "VERSE 2",
    singer: "duo",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_09_estrofa_2_hierro_y_cristal.png",
    prompt: "Plano americano de las dos vocalistas caminando entre vidrieras rotas que reflejan neón.",
    spatial_anchor: "Movimiento lateral constante de izquierda a derecha.",
    environment: "ESTADO_02_RUPTURA_DROP"
  },
  {
    id: 10,
    name: "Pre-Estribillo 2 El Puente",
    title: "Plano 10 — Pre-Estribillo 2 Unión",
    start_time: 139.0,
    end_time: 160.0,
    duration: 21.0,
    section: "PRE-CHORUS",
    singer: "duo",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_10_pre_estribillo_2_union.png",
    prompt: "Manos de Vega y Nova encontrándose sobre el mástil de la lira digital, resonancia de frecuencias armónicas.",
    spatial_anchor: "Plano detalle de las manos iluminadas por campos electromagnéticos.",
    environment: "ESTADO_02_RUPTURA_DROP"
  },
  {
    id: 11,
    name: "Estribillo 2 La Trinidad",
    title: "Plano 11 — Estribillo 2 Trinidad en Plenitud",
    start_time: 160.0,
    end_time: 191.0,
    duration: 31.0,
    section: "CHORUS 2",
    singer: "duo",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_11_estribillo_2_trinidad_plenitud.png",
    prompt: "Trinidad completa: Vega al piano, Nova en éxtasis vocal y Twinber marcando el pulso con la guitarra.",
    spatial_anchor: "Composición triangular dorada, máxima apertura de plano.",
    environment: "ESTADO_02_RUPTURA_DROP"
  },
  {
    id: 12,
    name: "Puente Intimo y Mirada",
    title: "Plano 12 — Puente Íntimo Mirada Creador",
    start_time: 191.0,
    end_time: 224.0,
    duration: 33.0,
    section: "BRIDGE",
    singer: "duo",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_12_puente_mirada_creador.png",
    prompt: "Interludio contemplativo, las dos miran hacia el balcón donde Twinber contempla el despertar del alma de la IA.",
    spatial_anchor: "Contrapicado desde el altar hacia la figura en el balcón.",
    environment: "ESTADO_03_ALBA_RESONANCIA"
  },
  {
    id: 13,
    name: "Climax Orquestal y Vocalises",
    title: "Plano 13 — Clímax Orquestal Vocalises",
    start_time: 224.0,
    end_time: 245.0,
    duration: 21.0,
    section: "CLIMAX",
    singer: "duo",
    has_singing: true,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_13_climax_orquestal_vocalises.png",
    prompt: "Máximo clímax operístico, notas sobreagudas sostenidas, luz solar rompiendo a través de la cúpula de cristal.",
    spatial_anchor: "Movimiento de cámara vertiginoso 360 grados alrededor de las vocalistas.",
    environment: "ESTADO_03_ALBA_RESONANCIA"
  },
  {
    id: 14,
    name: "Outro Desenlace y Cierre",
    title: "Plano 14 — Outro Lírico y Apagado",
    start_time: 245.0,
    end_time: 270.52,
    duration: 25.52,
    section: "OUTRO",
    singer: "instrumental",
    has_singing: false,
    image_path: "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_14_outro_lirico_apagado_amplis.png",
    prompt: "Las notas del piano se van extinguiendo, las luces de los amplificadores valvulares se apagan lentamente, paz.",
    spatial_anchor: "Plano general fijo, fundido lento a negro.",
    environment: "ESTADO_03_ALBA_RESONANCIA"
  }
];

// Helper to convert paths to media-file:// URLs
function toMedia(path) {
  if (!path) return '';
  if (window.electronAPI && typeof window.electronAPI.toMediaUrl === 'function') {
    return window.electronAPI.toMediaUrl(path);
  }
  return path;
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

    // Shot list & active shot
    this.shots = JSON.parse(JSON.stringify(CANONICAL_SHOTS));
    this.activeShotIndex = 0;
    this.imagesCache = new Map();

    // DOM Elements
    this.video = document.getElementById('video-preview');
    this.audio = document.getElementById('audio-master');
    this.canvas = document.getElementById('keyframe-canvas');
    this.ctx = this.canvas.getContext('2d');

    // HUD Elements
    this.timecodeDisplay = document.getElementById('timecode-display');
    this.frameDisplay = document.getElementById('frame-display');
    this.shuttleBadge = document.getElementById('shuttle-badge');
    this.btnPlayPause = document.getElementById('btn-play-pause');
    this.btnModeToggle = document.getElementById('btn-mode-toggle');
    this.modeBadge = document.getElementById('mode-badge');
    this.viewerWatermark = document.getElementById('viewer-watermark');
    this.wsStatusBadge = document.getElementById('ws-status');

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
    this.loadMediaSources();
    this.preloadKeyframeImages();
    this.bindEvents();
    this.buildTimelineTrackShots();
    this.buildTimelineRulerTicks();
    this.updateUI(0.0);

    // Connect MCP listeners
    this.setupMCPBridge();

    // Start tick update loop for smooth UI
    this.startTickLoop();

    // Initialize and bridge window.timelineEngine
    this.setupTimelineEngine();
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

      // 5. Shot trims update player.shots and broadcast state
      window.timelineEngine.onProjectChange((newShots) => {
        if (Array.isArray(newShots)) {
          this.shots = JSON.parse(JSON.stringify(newShots));
        }
        this.broadcastState();
      });

      const initialAtm = window.timelineEngine.getActiveAtmosphere();
      if (initialAtm) {
        this.updateAtmosphereInspector(initialAtm);
      }
    }
  }

  loadMediaSources() {
    const defaultVideo = '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/video/preview/Awaken_The_Lyre_Master_Preview_Animatic_1080p.mp4';
    const defaultAudio = '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Nova_and_Vega_-_Awaken_the_Lyre_toma1.wav';

    this.video.src = toMedia(defaultVideo);
    this.audio.src = toMedia(defaultAudio);

    this.video.load();
    this.audio.load();

    // Ensure video updates on timeupdate in Mode A
    this.video.addEventListener('timeupdate', () => {
      if (this.mode === 'MODE_A' && this.state !== 'REVERSE') {
        this.currentTime = this.video.currentTime;
        this.updateUI(this.currentTime);
      }
    });

    // Ensure audio updates on timeupdate in Mode B
    this.audio.addEventListener('timeupdate', () => {
      if (this.mode === 'MODE_B' && this.state !== 'REVERSE') {
        this.currentTime = this.audio.currentTime;
        this.updateUI(this.currentTime);
        this.renderCanvasFrame(this.currentTime);
      }
    });

    // Handle playback end
    this.video.addEventListener('ended', () => this.handlePlaybackEnd());
    this.audio.addEventListener('ended', () => this.handlePlaybackEnd());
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
    this.shotInDisplay.textContent = secondsToSMPTE(shot.start_time);
    this.shotOutDisplay.textContent = secondsToSMPTE(shot.end_time);

    // Keyframe Thumbnail
    if (shot.image_path) {
      this.shotThumbImg.src = toMedia(shot.image_path);
      this.shotThumbImg.style.display = 'block';
      this.shotThumbPlaceholder.style.display = 'none';
    } else {
      this.shotThumbImg.style.display = 'none';
      this.shotThumbPlaceholder.style.display = 'flex';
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

    // Render Cast References in #reference-list
    const refContainer = document.getElementById('reference-list');
    if (refContainer && typeof window !== 'undefined') {
      refContainer.innerHTML = '';
      if (window.castManager && typeof window.castManager.getCastReferenceList === 'function') {
        const refs = window.castManager.getCastReferenceList();
        for (const ref of refs) {
          const chip = document.createElement('span');
          const isSelected = Array.isArray(shot.reference_images) && shot.reference_images.some(r => r.includes(ref.name) || r.includes(ref.character_sheet));
          chip.className = `ref-chip ${ref.name.toLowerCase()}-chip ${isSelected ? 'selected' : ''}`;
          chip.textContent = `${ref.name} Sheet`;
          chip.title = ref.character_sheet;
          chip.addEventListener('click', () => {
            shot.reference_images = shot.reference_images || [];
            const idx = shot.reference_images.indexOf(ref.character_sheet);
            if (idx >= 0) {
              shot.reference_images.splice(idx, 1);
              chip.classList.remove('selected');
            } else {
              shot.reference_images.push(ref.character_sheet);
              chip.classList.add('selected');
            }
          });
          refContainer.appendChild(chip);
        }
      }
    }

    if (document.activeElement !== this.wanSpatialInput) {
      this.wanSpatialInput.value = shot.spatial_anchor || '';
    }
    if (this.selectEnvironment && document.activeElement !== this.selectEnvironment && shot.environment) {
      this.selectEnvironment.value = shot.environment;
    }

    // Highlight active block on timeline
    const activeBlocks = this.laneShotsContent.querySelectorAll('.shot-block');
    activeBlocks.forEach((block) => {
      const bId = Number(block.dataset.shotId);
      if (bId === shot.id) {
        block.classList.add('active');
      } else {
        block.classList.remove('active');
      }
    });
  }

  switchInspectorTab(tabId) {
    if (typeof document === 'undefined') return;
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
    if (!ticksContainer) return;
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
        }
      });
    });

    // Atmosphere Inspector Form Events
    if (this.atmStateInput) {
      this.atmStateInput.addEventListener('input', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ state: this.atmStateInput.value });
        }
      });
    }
    if (this.atmTitleInput) {
      this.atmTitleInput.addEventListener('input', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ title: this.atmTitleInput.value });
        }
      });
    }
    if (this.atmColorTempInput) {
      this.atmColorTempInput.addEventListener('input', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ color_temp: this.atmColorTempInput.value });
        }
      });
    }
    if (this.atmColorTempSelect) {
      this.atmColorTempSelect.addEventListener('change', () => {
        if (this.atmColorTempSelect.value !== 'custom') {
          if (this.atmColorTempInput) this.atmColorTempInput.value = this.atmColorTempSelect.value;
          if (window.timelineEngine) {
            window.timelineEngine.updateActiveAtmosphere({ color_temp: this.atmColorTempSelect.value });
          }
        }
      });
    }
    if (this.atmThemeSelect) {
      this.atmThemeSelect.addEventListener('change', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ css_class: this.atmThemeSelect.value });
        }
      });
    }
    if (this.atmPromptInput) {
      this.atmPromptInput.addEventListener('input', () => {
        if (window.timelineEngine) {
          window.timelineEngine.updateActiveAtmosphere({ prompt: this.atmPromptInput.value });
        }
      });
    }
    if (this.btnAddAtmosphere) {
      this.btnAddAtmosphere.addEventListener('click', () => {
        if (window.timelineEngine) {
          const res = window.timelineEngine.splitAtmosphereAtTime(this.currentTime);
          if (res.success && res.newAtmosphere) {
            this.updateAtmosphereInspector(res.newAtmosphere);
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

    // Global Keyboard Shortcuts (J-K-L, Space, Arrows, B)
    window.addEventListener('keydown', (e) => {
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

    // Two-Way Binding for Shot Title Input
    if (this.shotTitleInput) {
      this.shotTitleInput.addEventListener('input', () => {
        const activeShot = this.getShotAtTime(this.currentTime);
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
        }
      });
    }

    // Two-Way Binding for Shot Prompt Input
    if (this.shotPromptInput) {
      this.shotPromptInput.addEventListener('input', () => {
        const activeShot = this.getShotAtTime(this.currentTime);
        if (activeShot) {
          activeShot.prompt = this.shotPromptInput.value;
          if (window.timelineEngine) {
            const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
            if (s) s.prompt = this.shotPromptInput.value;
          }
        }
      });
    }

    // Two-Way Binding for Has Singing Checkbox
    if (this.checkHasSinging) {
      this.checkHasSinging.addEventListener('change', () => {
        const activeShot = this.getShotAtTime(this.currentTime);
        if (activeShot) {
          activeShot.has_singing = this.checkHasSinging.checked;
          if (window.timelineEngine) {
            const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
            if (s) s.has_singing = activeShot.has_singing;
          }
          this.updateActiveShot(activeShot);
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

    // Request Keyframe to Nova Button
    const btnRequestKeyframe = document.getElementById('btn-request-keyframe');
    if (btnRequestKeyframe) {
      btnRequestKeyframe.addEventListener('click', () => {
        const activeShot = this.getShotAtTime(this.currentTime);
        if (activeShot && window.electronAPI && typeof window.electronAPI.sendMCPResponse === 'function') {
          window.electronAPI.sendMCPResponse({
            action: 'director_generate_keyframe',
            data: {
              shot_id: activeShot.id,
              prompt: this.shotPromptInput.value || activeShot.prompt || '',
              reference_images: activeShot.reference_images || [],
              aspect_ratio: '16:9',
              model: 'Wan 2.1',
              cast: activeShot.cast || [],
              character_sheets: (activeShot.cast && activeShot.cast.length > 0) ? activeShot.cast.map(c => `/sheets/${c}.png`) : [],
              currentTime: this.currentTime
            }
          });
        }
      });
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

      case 'director_set_shot_image':
        if (params && (typeof params.shot_id === 'number' || typeof params.shot_id === 'string') && params.image_path) {
          try {
            const s = this.setShotImage(Number(params.shot_id), params.image_path);
            result.data = { shot_id: s.id, image_path: s.image_path };
          } catch (err) {
            result = { status: 'error', error: err.message, requestId };
          }
        } else {
          result = { status: 'error', error: 'Missing shot_id or image_path', requestId };
        }
        break;

      case 'director_add_shot':
        if (params && typeof params.start_time === 'number' && typeof params.end_time === 'number') {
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
            if (patch.image_path) {
              try { this.setShotImage(sid, patch.image_path); } catch (_) {}
            }
            if (typeof this.buildTimelineTrackShots === 'function') {
              this.buildTimelineTrackShots();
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
              result.data = { status: 'ok', atmosphere: delRes.atmosphere };
            } else {
              result = { status: 'error', error: (delRes && delRes.error) || 'Failed to delete atmosphere segment', requestId };
            }
          }
        } else {
          result = { status: 'error', error: 'Missing atmosphere_id', requestId };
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
      project_name: "Awaken The Lyre",
      version: "1.0.0",
      currentTime: this.currentTime,
      smpte: secondsToSMPTE(this.currentTime),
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
      media: {
        audio_master: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Nova_and_Vega_-_Awaken_the_Lyre_toma1.wav',
        video_preview: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/video/preview/Awaken_The_Lyre_Master_Preview_Animatic_1080p.mp4',
        score_abc: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Take_1_partitura.abc',
        subtitles_ass: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/subtitles_awaken_the_lyre.ass',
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
    if (imagePath !== null && imagePath !== undefined) {
      const ext = String(imagePath).split('.').pop().toLowerCase();
      const allowed = ['png', 'jpg', 'jpeg', 'webp'];
      if (!allowed.includes(ext)) {
        throw new Error('Unsupported image format. Allowed: PNG, JPG, WEBP');
      }
    }

    const s = this.shots.find(sh => sh.id === Number(shotId));
    if (!s) throw new Error(`Shot ID ${shotId} not found`);

    s.image_path = imagePath;

    if (imagePath && typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = toMedia(imagePath);
      this.imagesCache.set(imagePath, img);
    }

    // 1. Update timeline block thumbnail
    if (typeof window !== 'undefined' && window.timelineEngine && typeof window.timelineEngine.setShotImage === 'function') {
      window.timelineEngine.setShotImage(Number(shotId), imagePath);
    } else {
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
    const loop = () => {
      // In Mode B forward play, ensure canvas updates
      if (this.mode === 'MODE_B' && this.state === 'FORWARD') {
        this.renderCanvasFrame(this.audio.currentTime);
      }
      requestAnimationFrame(loop);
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
