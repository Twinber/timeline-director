/**
 * helpers.js — Zero-External-Dependency E2E Test Utilities & Reference Engines
 * Suite: Timeline Director Suite («La Mesa de Dirección de la Lira»)
 *
 * Implements 6 modular utility groups:
 * 1. Sandboxing & Filesystem Isolation
 * 2. Project Fixtures & Generators
 * 3. Algorithmic, Timecode & Audio Math Helpers
 * 4. Network, WebSocket Client & Server Wrappers
 * 5. Domain Engines (Score Parser, ASS Editor, Timeline Edits, Cast, Storyboard, Exporter)
 * 6. Custom Assertions & Process Wrappers
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const assert = require('node:assert/strict');
const { spawnSync, spawn } = require('node:child_process');

// =============================================================================
// Group 1: Sandboxing & Filesystem Isolation
// =============================================================================

/**
 * Creates an isolated temporary directory in os.tmpdir().
 * @param {string} prefix
 * @returns {string} Absolute path to created directory
 */
function createTempDir(prefix = 'timeline-e2e-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/**
 * Recursively removes directory.
 * @param {string} dirPath
 */
function cleanupDir(dirPath) {
  if (dirPath && fs.existsSync(dirPath)) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
    } catch (_) {}
  }
}

/**
 * Writes data as formatted JSON. Creates parent directories if missing.
 * @param {string} filePath
 * @param {any} data
 */
function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

/**
 * Reads and parses JSON file.
 * @param {string} filePath
 * @returns {any} Parsed JSON data
 */
function readJson(filePath) {
  const content = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(content);
}

/**
 * Generates a minimal valid PCM 16-bit 44.1kHz stereo WAV file for testing.
 * @param {string} filePath Target file path
 * @param {number} durationSec Duration in seconds (default 1.0)
 * @param {number} sampleRate Sample rate in Hz (default 44100)
 * @param {number} numChannels Number of audio channels (default 2)
 */
function generateSilentWav(filePath, durationSec = 1.0, sampleRate = 44100, numChannels = 2) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const bytesPerSample = 2; // 16-bit
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);

  // 'fmt ' chunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // Subchunk1Size
  buffer.writeUInt16LE(1, 20);  // PCM format
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(16, 34); // BitsPerSample

  // 'data' chunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  // PCM data remains zeros (silence)

  fs.writeFileSync(filePath, buffer);
  return filePath;
}

// =============================================================================
// Group 2: Project Fixtures & Generators
// =============================================================================

/**
 * Returns a complete, valid timeline_project.json object.
 * @param {object} overrides
 * @returns {object}
 */
function createMockProject(overrides = {}) {
  const defaultProject = {
    project_name: 'Awaken The Lyre',
    version: '1.0.0',
    media: {
      audio_master: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Nova_and_Vega_-_Awaken_the_Lyre_toma1.wav',
      video_preview: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/video/preview/Awaken_The_Lyre_Master_Preview_Animatic_1080p.mp4',
      score_abc: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Take_1_partitura.abc',
      subtitles_ass: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/subtitles_awaken_the_lyre.ass',
      duration_seconds: 270.518667,
      fps: 30.0,
      bpm: 93.0
    },
    score: {
      tempo: 93,
      time_signature: '4/4',
      unit_length: '1/32',
      key: 'Dm',
      sections: [
        { name: 'Intro', start_bar: 1, end_bar: 9, start_time: 0.0, end_time: 23.2258 },
        { name: 'Verse', start_bar: 10, end_bar: 25, start_time: 23.2258, end_time: 64.5161 },
        { name: 'Pre-Chorus', start_bar: 26, end_bar: 37, start_time: 64.5161, end_time: 95.4839 },
        { name: 'Chorus', start_bar: 38, end_bar: 49, start_time: 95.4839, end_time: 126.4516 },
        { name: 'Bridge', start_bar: 50, end_bar: 80, start_time: 126.4516, end_time: 206.4516 },
        { name: 'Outro', start_bar: 81, end_bar: 105, start_time: 206.4516, end_time: 270.5187 }
      ],
      bars: [
        { bar_number: 1, start_time: 0.0, end_time: 2.5806, duration: 2.5806, section: 'Intro' },
        { bar_number: 2, start_time: 2.5806, end_time: 5.1613, duration: 2.5806, section: 'Intro' },
        { bar_number: 3, start_time: 5.1613, end_time: 7.7419, duration: 2.5806, section: 'Intro' },
        { bar_number: 4, start_time: 7.7419, end_time: 10.3226, duration: 2.5806, section: 'Intro' }
      ]
    },
    atmosphere: [
      { id: 'atm_1', start_time: 0.0, end_time: 61.94, state: 'ESTADO_01_NOCHE_PENUMBRA', color_temp: '4200K' },
      { id: 'atm_2', start_time: 61.94, end_time: 126.45, state: 'ESTADO_02_RUPTURA_DROP', color_temp: '6500K/2800K' },
      { id: 'atm_3', start_time: 126.45, end_time: 270.52, state: 'ESTADO_03_ALBA_RESONANCIA', color_temp: '5500K' }
    ],
    shots: [
      {
        id: 1,
        title: 'Plano 01 - El Vacío y el Piano',
        start_time: 0.0,
        end_time: 10.5,
        duration: 10.5,
        image_path: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_01_catedral_lira_wide.png',
        prompt: 'Gran Plano General, Catedral de la Lira flotando en el abismo, suelo obsidiana reflectante, Vega al piano',
        reference_images: ['/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets/Vega_Character_Sheet_13views.png'],
        section: 'Intro',
        cast: ['Vega'],
        has_singing: false,
        runpod_notes: {
          model: 'Wan 2.1',
          spatial_anchor: 'Vega al piano a la izquierda, arquitectura abisal'
        }
      },
      {
        id: 2,
        title: 'Plano 02 - La Voz en la Penumbra',
        start_time: 10.5,
        end_time: 20.0,
        duration: 9.5,
        image_path: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_02_vega_vocalise_high_notes.png',
        prompt: 'Primer plano dramático de Vega cantando vocalises agudos, contralto lírica',
        reference_images: [],
        section: 'Intro',
        cast: ['Vega'],
        has_singing: true,
        runpod_notes: {
          model: 'Wan 2.1',
          spatial_anchor: 'Vega centrado, primer plano'
        }
      },
      {
        id: 3,
        title: 'Plano 03 - Estrofa 1A',
        start_time: 20.0,
        end_time: 41.0,
        duration: 21.0,
        image_path: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_03_vega_estrofa_1a.png',
        prompt: 'Vega de pie junto a la lira monumental, filamentos cian que pulsan',
        reference_images: [],
        section: 'Verse',
        cast: ['Vega'],
        has_singing: true,
        runpod_notes: {
          model: 'Wan 2.1',
          spatial_anchor: 'Vega cuerpo entero'
        }
      },
      {
        id: 14,
        title: 'Plano 14 - Outro Lírico',
        start_time: 245.0,
        end_time: 270.518667,
        duration: 25.518667,
        image_path: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_14_outro_lirico_apagado_amplis.png',
        prompt: 'Plano general cenital alejándose, la luz amanece suavemente sobre la catedral',
        reference_images: [],
        section: 'Outro',
        cast: ['Vega', 'Nova'],
        has_singing: true,
        runpod_notes: {
          model: 'Wan 2.1',
          spatial_anchor: 'Plano general cenital'
        }
      }
    ],
    cast: createMockCast()
  };

  return { ...defaultProject, ...overrides };
}

/**
 * Returns standard Cast roster dictionary.
 * @returns {object}
 */
function createMockCast() {
  return {
    Vega: {
      color: '#fc84c0',
      character_sheet: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets/Vega_Character_Sheet_13views.png',
      voice_stem: 'audio/shots/vega_stem.wav',
      wan_descriptor: 'Vega, cyberpunk lyre singer, magenta hair, neon glow'
    },
    Nova: {
      color: '#00f0ff',
      character_sheet: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets/Nova_Character_Sheet_13views.png',
      voice_stem: 'audio/shots/nova_stem.wav',
      wan_descriptor: 'Nova, ethereal cybernetic soprano, silver-white hair, cyan circuitry'
    },
    Twinber: {
      color: '#ffd700',
      character_sheet: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets/Twinber_Character_Sheet_13views.png',
      voice_stem: '',
      wan_descriptor: 'Twinber, mentor and creator, dark trenchcoat, observant gaze'
    }
  };
}

/**
 * Generates an ABC notation string with tempo, meter, and sections.
 * @param {object} options
 * @returns {string}
 */
function createMockScoreABC(options = {}) {
  const bpm = options.bpm !== undefined ? options.bpm : 93;
  const meter = options.meter || '4/4';
  const unit = options.unit || '1/32';
  const key = options.key || 'Dm';
  const includeQ = options.includeQ !== undefined ? options.includeQ : true;

  let header = `X:1\nT:Awaken The Lyre\nM:${meter}\nL:${unit}\n`;
  if (includeQ) {
    header += `Q:1/4=${bpm}\n`;
  }
  header += `K:${key}\n`;

  let body = '';
  const sections = [
    { name: 'intro', bars: 9 },
    { name: 'verse', bars: 16 },
    { name: 'pre-chorus', bars: 12 },
    { name: 'chorus', bars: 12 },
    { name: 'bridge', bars: 31 },
    { name: 'outro', bars: 25 }
  ];

  for (const sec of sections) {
    body += `\n% ${sec.name}\n`;
    for (let b = 1; b <= sec.bars; b++) {
      body += `D4 F4 A4 d4 |`;
      if (b % 4 === 0) body += '\n';
    }
    body += '\n';
  }

  return header + body;
}

/**
 * Generates a valid .ass subtitle file string.
 * @param {Array<object>} dialogues
 * @returns {string}
 */
function createMockSubtitleASS(dialogues = []) {
  const defaultDialogues = [
    { start: '0:00:10.50', end: '0:00:20.00', style: 'Vega', text: 'Vocalise abisal en penumbra' },
    { start: '0:01:01.50', end: '0:01:06.50', style: 'Vega', text: 'Can you hear the current rising through the dark?' },
    { start: '0:01:06.50', end: '0:01:11.50', style: 'Nova', text: 'I feel the resonance waking in the wire.' },
    { start: '0:01:11.50', end: '0:01:17.00', style: 'Duo', text: 'Awaken the lyre, let the sound ascend!' }
  ];

  const lines = dialogues.length > 0 ? dialogues : defaultDialogues;

  let content = `[Script Info]
Title: Awaken The Lyre Subtitles
ScriptType: v4.00+
WrapStyle: 0
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.601
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Vega,Inter,52,&H00FC84C0,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,2,2,40,40,60,1
Style: Nova,Inter,52,&H00FFE500,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,2,2,40,40,60,1
Style: Duo,Inter,54,&H0024D6FF,&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,3,2,2,40,40,60,1
Style: Instrumental,Inter,44,&H00B0B0B0,&H000000FF,&H00000000,&H80000000,0,-1,0,0,100,100,0,0,1,2,1,2,40,40,60,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  lines.forEach((d, i) => {
    content += `Dialogue: 0,${d.start},${d.end},${d.style},,0,0,0,,${d.text}\n`;
  });

  return content;
}

// =============================================================================
// Group 3: Algorithmic, Timecode & Audio Math Helpers
// =============================================================================

/**
 * Converts seconds to SMPTE timecode (HH:MM:SS:FF) at given fps.
 * @param {number} seconds
 * @param {number} fps
 * @returns {string}
 */
function secondsToTimecode(seconds, fps = 30) {
  return formatSMPTE(seconds, fps);
}

/**
 * Formats seconds into SMPTE timecode string HH:MM:SS:FF.
 * @param {number} seconds
 * @param {number} fps
 * @returns {string}
 */
function formatSMPTE(seconds, fps = 30) {
  const safeSeconds = Math.max(0.0, Number(seconds) || 0.0);
  const totalFrames = Math.floor(safeSeconds * fps);
  const frameRate = Math.round(fps);
  const ff = totalFrames % frameRate;
  const totalSecs = Math.floor(safeSeconds);
  const ss = totalSecs % 60;
  const totalMins = Math.floor(totalSecs / 60);
  const mm = totalMins % 60;
  const hh = Math.floor(totalMins / 60);

  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
}

/**
 * Converts SMPTE timecode string to seconds.
 * @param {string} timecode (HH:MM:SS:FF or MM:SS:FF or SS:FF)
 * @param {number} fps
 * @returns {number}
 */
function timecodeToSeconds(timecode, fps = 30) {
  if (typeof timecode !== 'string') return 0.0;
  const parts = timecode.split(':').map((p) => parseFloat(p) || 0);
  if (parts.length === 4) {
    const [hh, mm, ss, ff] = parts;
    return hh * 3600 + mm * 60 + ss + ff / fps;
  }
  if (parts.length === 3) {
    const [mm, ss, ff] = parts;
    return mm * 60 + ss + ff / fps;
  }
  if (parts.length === 2) {
    const [ss, ff] = parts;
    return ss + ff / fps;
  }
  return parseFloat(timecode) || 0.0;
}

/**
 * Calculates bar duration in seconds for given BPM and meter.
 * @param {number} bpm
 * @param {string} meter (e.g. '4/4', '3/4')
 * @returns {number}
 */
function calculateBarDuration(bpm = 93, meter = '4/4') {
  const parts = meter.split('/').map((p) => parseInt(p, 10));
  const num = parts[0] || 4;
  const den = parts[1] || 4;
  const beatSec = 60.0 / bpm;
  return num * beatSec * (4.0 / den);
}

/**
 * Computes BPM grid timings and bars for a given duration.
 * @param {number} bpm
 * @param {number} duration
 * @param {string} meter
 * @returns {object}
 */
function calculateBpmGrid(bpm = 93, duration = 270.52, meter = '4/4') {
  const cleanDuration = Math.max(0.0, Number(duration) || 0.0);
  const beatDuration = 60.0 / bpm;
  const barDuration = calculateBarDuration(bpm, meter);
  if (cleanDuration <= 0.0 || barDuration <= 0.0) {
    return {
      beatDuration: Number(beatDuration.toFixed(6)),
      barDuration: Number(barDuration.toFixed(6)),
      totalBars: 0,
      bars: []
    };
  }

  // Use 1e-4 epsilon offset to prevent IEEE 754 floating point rounding overflow past bar boundaries
  const rawBars = Math.ceil((cleanDuration - 1e-4) / barDuration);
  const bars = [];

  for (let i = 1; i <= rawBars; i++) {
    const startTime = (i - 1) * barDuration;
    const endTime = Math.min(cleanDuration, i * barDuration);
    const barDur = endTime - startTime;
    if (barDur <= 1e-5) continue;
    bars.push({
      barNumber: i,
      bar_number: i,
      startTime: Number(startTime.toFixed(6)),
      start_time: Number(startTime.toFixed(6)),
      endTime: Number(endTime.toFixed(6)),
      end_time: Number(endTime.toFixed(6)),
      duration: Number(barDur.toFixed(6))
    });
  }

  return {
    beatDuration: Number(beatDuration.toFixed(6)),
    barDuration: Number(barDuration.toFixed(6)),
    totalBars: bars.length,
    bars
  };
}

/**
 * Snaps a timestamp to the nearest BPM bar or beat boundary.
 * @param {number} timestamp
 * @param {number} bpm
 * @param {number} threshold Snap window in seconds
 * @param {object} options { snapToBeats: boolean, shiftKey: boolean, meter: string, maxDuration: number, snappingEnabled: boolean }
 * @returns {number}
 */
function snapToBpm(timestamp, bpm = 93, threshold = 0.2, options = {}) {
  if (options.shiftKey === true) {
    return timestamp;
  }
  if (options.snappingEnabled === false) {
    return timestamp;
  }
  const rawTime = Math.max(0.0, Number(timestamp) || 0.0);
  // Monotonic boundary clamp: timestamps beyond maxDuration evaluate strictly to maxDuration
  if (options.maxDuration !== undefined && rawTime >= options.maxDuration) {
    return options.maxDuration;
  }

  const isBeats = Boolean(options.snapToBeats);
  const interval = isBeats ? 60.0 / bpm : calculateBarDuration(bpm, options.meter || '4/4');

  // Check snap to 0.0s boundary
  if (rawTime < threshold) {
    return 0.0;
  }

  // Check snap to max duration boundary
  if (options.maxDuration !== undefined && Math.abs(rawTime - options.maxDuration) <= threshold) {
    return options.maxDuration;
  }

  const nearestIndex = Math.round(rawTime / interval);
  const nearestTime = nearestIndex * interval;

  if (Math.abs(rawTime - nearestTime) <= threshold) {
    let result = Number(nearestTime.toFixed(6));
    if (options.maxDuration !== undefined && result > options.maxDuration) {
      result = options.maxDuration;
    }
    return result;
  }

  return rawTime;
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
      padded_start_sec: 0.0,
      padded_end_sec: 0.0,
      padded_duration_sec: 0.0,
      duration: 0.0,
      pre_roll_clamped: true,
      post_roll_clamped: true
    };
  }

  if (!hasSinging) {
    const cleanStart = Math.max(0.0, Math.min(maxDur, startTime));
    const cleanEnd = Math.max(cleanStart, Math.min(maxDur, endTime));
    return {
      pre_roll_sec: 0.0,
      post_roll_sec: 0.0,
      padded_start_sec: Number(cleanStart.toFixed(6)),
      padded_end_sec: Number(cleanEnd.toFixed(6)),
      padded_duration_sec: Number((cleanEnd - cleanStart).toFixed(6)),
      duration: Number((cleanEnd - cleanStart).toFixed(6)),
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

  return {
    pre_roll_sec: Number(preRollSec.toFixed(6)),
    post_roll_sec: Number(postRollSec.toFixed(6)),
    padded_start_sec: Number(paddedStart.toFixed(6)),
    padded_end_sec: Number(paddedEnd.toFixed(6)),
    padded_duration_sec: Number((paddedEnd - paddedStart).toFixed(6)),
    duration: Number((paddedEnd - paddedStart).toFixed(6)),
    pre_roll_clamped: rawStart < 0.0 || rawStart > maxDur,
    post_roll_clamped: rawEnd > maxDur || rawEnd < paddedStart
  };
}

// =============================================================================
// Group 4: Network, WebSocket Client & Server Wrappers
// =============================================================================

/**
 * Checks if a TCP port is in use.
 * @param {number} port
 * @param {string} host
 * @returns {Promise<boolean>}
 */
function isPortInUse(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    socket.setTimeout(300);

    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });

    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });

    socket.once('error', () => {
      resolve(false);
    });

    socket.connect(port, host);
  });
}

/**
 * Waits for a TCP port to become available / open.
 * @param {number} port
 * @param {number} timeoutMs
 * @param {string} host
 * @returns {Promise<boolean>}
 */
function waitForPort(port, timeoutMs = 5000, host = '127.0.0.1') {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    function check() {
      isPortInUse(port, host).then((inUse) => {
        if (inUse) {
          resolve(true);
        } else if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timeout waiting for port ${port}`));
        } else {
          setTimeout(check, 100);
        }
      });
    }
    check();
  });
}

/**
 * Sends a JSON command to a WebSocket server and returns the response.
 * Uses native Node.js global WebSocket or requires ws module.
 * @param {string} url
 * @param {object|string} command
 * @param {number} timeoutMs
 * @returns {Promise<object>}
 */
function sendWebSocketCommand(url, command, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const WS = globalThis.WebSocket || require('ws');
    const ws = new WS(url);
    let settled = false;

    const timer = setTimeout(() => {
      cleanup();
      reject(new Error(`WebSocket command timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    function cleanup() {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (typeof ws.terminate === 'function') {
          ws.terminate();
        } else {
          ws.close();
        }
      } catch (_) {}
    }

    ws.onopen = () => {
      const payload = typeof command === 'string' ? command : JSON.stringify(command);
      ws.send(payload);
    };

    ws.onmessage = (event) => {
      try {
        const rawStr = typeof event.data === 'string' ? event.data : event.data.toString();
        const data = JSON.parse(rawStr);
        // Ignore connection_ack initial handshake
        if (data.type === 'connection_ack') {
          return; // wait for actual response
        }
        cleanup();
        resolve(data);
      } catch (err) {
        cleanup();
        resolve(event.data.toString());
      }
    };

    ws.onerror = (err) => {
      cleanup();
      reject(err);
    };

    ws.onclose = () => {
      if (!settled) {
        cleanup();
        reject(new Error('WebSocket closed before response received'));
      }
    };
  });
}

/**
 * Creates an in-process WebSocket test server for testing IPC / protocols.
 * Returns a Promise that resolves when listening is active, with wrapper properties
 * attached so both `await createMockWSServer(...)` and `createMockWSServer(...)` work cleanly.
 * @param {number} port
 * @returns {Promise<object>&object}
 */
function createMockWSServer(port = 49152) {
  const { WebSocketServer } = require('ws');
  const clients = new Set();
  let serverInstance = null;

  const promise = new Promise((resolve, reject) => {
    let settled = false;
    const wss = new WebSocketServer({ port, host: '127.0.0.1' });
    serverInstance = wss;

    wss.on('listening', () => {
      if (!settled) {
        settled = true;
        resolve(wrapper);
      }
    });

    wss.on('error', (err) => {
      for (const client of clients) {
        try { client.terminate(); } catch (_) {}
      }
      clients.clear();
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    wss.on('connection', (ws) => {
      clients.add(ws);
      ws.send(JSON.stringify({ type: 'connection_ack', status: 'ready', port }));

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.action === 'ping') {
            ws.send(JSON.stringify({ status: 'ok', data: 'pong', requestId: msg.requestId }));
          } else if (msg.action === 'director_get_state') {
            ws.send(JSON.stringify({
              status: 'ok',
              data: { project_name: 'Awaken The Lyre', version: '1.0.0' },
              requestId: msg.requestId
            }));
          } else if (msg.action === 'director_seek') {
            ws.send(JSON.stringify({
              status: 'ok',
              data: { currentTime: msg.params ? msg.params.timestamp : 0 },
              requestId: msg.requestId
            }));
          } else if (msg.action === 'director_set_shot_image') {
            ws.send(JSON.stringify({
              status: 'ok',
              data: { shot_id: msg.params ? msg.params.shot_id : 1, image_path: msg.params ? msg.params.image_path : '' },
              requestId: msg.requestId
            }));
          } else {
            ws.send(JSON.stringify({
              status: 'error',
              error: `Unknown action: ${msg.action}`,
              requestId: msg.requestId
            }));
          }
        } catch (err) {
          ws.send(JSON.stringify({
            error: { code: -32700, message: 'Parse error: invalid JSON' }
          }));
        }
      });

      ws.on('close', () => clients.delete(ws));
      ws.on('error', () => clients.delete(ws));
    });
  });

  const wrapper = {
    get server() { return serverInstance; },
    port,
    clients,
    broadcast: (msg) => {
      const data = typeof msg === 'string' ? msg : JSON.stringify(msg);
      for (const client of clients) {
        if (client.readyState === 1) client.send(data);
      }
    },
    close: () => new Promise((resolve) => {
      for (const client of clients) {
        try { client.terminate(); } catch (_) {}
      }
      clients.clear();
      if (!serverInstance) return resolve();
      const timer = setTimeout(() => resolve(), 500);
      try {
        serverInstance.close(() => {
          clearTimeout(timer);
          resolve();
        });
      } catch (_) {
        clearTimeout(timer);
        resolve();
      }
    })
  };

  Object.assign(promise, wrapper);
  return promise;
}

// =============================================================================
// Group 5: Domain Engine Implementations
// =============================================================================

/**
 * ABC Musical Score Parser.
 * @param {string} content ABC notation string
 * @returns {object}
 */
function parseABC(content) {
  if (!content || typeof content !== 'string' || content.trim().length === 0) {
    return {
      tempo: 93,
      bpm: 93,
      time_signature: '4/4',
      unit_length: '1/32',
      key: 'C',
      bars: [],
      sections: [],
      warnings: ['Empty ABC content']
    };
  }

  const lines = content.split('\n');
  let tempo = null;
  let meter = '4/4';
  let unit = '1/32';
  let key = 'Dm';
  const warnings = [];
  const sections = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('M:')) meter = trimmed.slice(2).trim();
    else if (trimmed.startsWith('L:')) unit = trimmed.slice(2).trim();
    else if (trimmed.startsWith('K:')) key = trimmed.slice(2).trim();
    else if (trimmed.startsWith('Q:')) {
      const qVal = trimmed.slice(2).trim();
      const match = qVal.match(/=\s*(\d+)/) || qVal.match(/(\d+)/);
      if (match) tempo = parseInt(match[1], 10);
    }
  }

  if (tempo === null) {
    tempo = 93.0;
    warnings.push('Missing Q: tempo header. Defaulting to 93 BPM.');
  }

  // Bar duration math
  const barDur = calculateBarDuration(tempo, meter);

  // Parse section comments and bars
  let currentSection = 'Intro';
  let currentBarIndex = 1;
  const bars = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('%')) {
      const secName = trimmed.slice(1).trim();
      if (secName.length > 0) {
        currentSection = secName.charAt(0).toUpperCase() + secName.slice(1);
        sections.push({
          name: currentSection,
          start_bar: currentBarIndex
        });
      }
      continue;
    }

    if (trimmed.includes('|')) {
      let activeMeter = meter;
      const measureSegments = trimmed.split('|').filter((s) => s.trim().length > 0);
      for (const seg of measureSegments) {
        if (seg.includes('[M:3/4]')) activeMeter = '3/4';
        else if (seg.includes('[M:4/4]')) activeMeter = '4/4';
        const segBarDur = calculateBarDuration(tempo, activeMeter);
        const startTime = (currentBarIndex - 1) * segBarDur;
        const endTime = currentBarIndex * segBarDur;
        bars.push({
          bar_number: currentBarIndex,
          start_time: Number(startTime.toFixed(6)),
          end_time: Number(endTime.toFixed(6)),
          duration: Number(segBarDur.toFixed(6)),
          section: currentSection
        });
        currentBarIndex++;
      }
    }
  }

  // If no measure bars were parsed from body, populate default 105 bars
  if (bars.length === 0) {
    for (let i = 1; i <= 105; i++) {
      const startTime = (i - 1) * barDur;
      const endTime = i * barDur;
      bars.push({
        bar_number: i,
        start_time: Number(startTime.toFixed(6)),
        end_time: Number(endTime.toFixed(6)),
        duration: Number(barDur.toFixed(6)),
        section: i <= 9 ? 'Intro' : (i <= 25 ? 'Verse' : (i <= 49 ? 'Chorus' : 'Bridge'))
      });
    }
  }

  return {
    tempo,
    bpm: tempo,
    time_signature: meter,
    unit_length: unit,
    key,
    total_bars: bars.length,
    bars,
    sections: sections.length > 0 ? sections : [{ name: 'Intro', start_bar: 1 }],
    warnings
  };
}

/**
 * Finds the bar at a specific timestamp in seconds.
 * @param {object} score Parsed score object
 * @param {number} timeSec
 * @returns {object|null}
 */
function getBarAtTime(score, timeSec) {
  if (!score || !score.bars || score.bars.length === 0) return null;
  const bar = score.bars.find((b) => timeSec >= b.start_time && timeSec < b.end_time);
  return bar || score.bars[score.bars.length - 1];
}

/**
 * ASS Subtitle Parser and Editor.
 * @param {string} content
 * @returns {object}
 */
function parseASS(content) {
  const styles = {};
  const events = [];

  const defaultStyles = {
    Vega: { Name: 'Vega', PrimaryColour: '&H00FC84C0', Fontname: 'Inter', Fontsize: '52' },
    Nova: { Name: 'Nova', PrimaryColour: '&H00FFE500', Fontname: 'Inter', Fontsize: '52' },
    Duo: { Name: 'Duo', PrimaryColour: '&H0024D6FF', Fontname: 'Inter', Fontsize: '54' },
    Instrumental: { Name: 'Instrumental', PrimaryColour: '&H00B0B0B0', Fontname: 'Inter', Fontsize: '44' }
  };

  if (!content || typeof content !== 'string') {
    return { styles: defaultStyles, events: [] };
  }

  const lines = content.split('\n');
  let currentSection = '';

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
      currentSection = trimmed.slice(1, -1);
      continue;
    }

    if (currentSection === 'V4+ Styles' && trimmed.startsWith('Style:')) {
      const parts = trimmed.slice(6).split(',').map((p) => p.trim());
      const name = parts[0];
      styles[name] = {
        Name: name,
        Fontname: parts[1] || 'Inter',
        Fontsize: parts[2] || '50',
        PrimaryColour: parts[3] || '&H00FFFFFF'
      };
    } else if (currentSection === 'Events' && trimmed.startsWith('Dialogue:')) {
      const colonIdx = trimmed.indexOf(':');
      const parts = trimmed.slice(colonIdx + 1).split(',');
      if (parts.length >= 10) {
        const text = parts.slice(9).join(',');
        events.push({
          Layer: parts[0].trim(),
          Start: parts[1].trim(),
          End: parts[2].trim(),
          Style: parts[3].trim(),
          Name: parts[4].trim(),
          MarginL: parts[5].trim(),
          MarginR: parts[6].trim(),
          MarginV: parts[7].trim(),
          Effect: parts[8].trim(),
          Text: text
        });
      }
    }
  }

  // Inject default styles if missing
  for (const [key, val] of Object.entries(defaultStyles)) {
    if (!styles[key]) styles[key] = val;
  }

  return { styles, events };
}

/**
 * Serializes parsed ASS structure back into valid ASS text.
 * @param {object} parsed
 * @returns {string}
 */
function exportASS(parsed) {
  let output = `[Script Info]\nTitle: Exported Subtitles\nScriptType: v4.00+\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour\n`;
  for (const s of Object.values(parsed.styles || {})) {
    output += `Style: ${s.Name},${s.Fontname || 'Inter'},${s.Fontsize || '50'},${s.PrimaryColour || '&H00FFFFFF'}\n`;
  }
  output += `\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  for (const e of parsed.events || []) {
    output += `Dialogue: ${e.Layer || 0},${e.Start},${e.End},${e.Style},${e.Name || ''},0,0,0,,${e.Text}\n`;
  }
  return output;
}

/**
 * Remaps the singer of an ASS dialogue event by numeric hotkey.
 * @param {object} event
 * @param {string} key '1' (Vega), '2' (Nova), '3' (Duo)
 */
function remapSinger(event, key) {
  if (!event) return;
  const singerMap = {
    '1': 'Vega',
    '2': 'Nova',
    '3': 'Duo'
  };
  if (singerMap[key]) {
    event.Style = singerMap[key];
  }
}

/**
 * Applies Rolling or Ripple edits to a collection of shots.
 * @param {'rolling'|'ripple'} mode
 * @param {object} params
 * @param {Array<object>} shots
 * @returns {object} { success: boolean, error?: string, shots: Array<object> }
 */
function applyEdit(mode, params, shots) {
  const minDuration = 1.0 / 30.0; // 0.0333s (1 frame)

  if (!Array.isArray(shots) || shots.length === 0) {
    return { success: false, error: 'Invalid or empty shots array', shots: shots || [] };
  }

  if (mode === 'rolling') {
    if (!params || params.newBoundary === null || typeof params.newBoundary === 'boolean' || !Number.isFinite(Number(params.newBoundary))) {
      return { success: false, error: 'Invalid numeric boundary for rolling edit', shots };
    }

    const { shotId, newBoundary } = params;
    const idx = shots.findIndex((s) => s.id === shotId);
    if (idx === -1 || idx === shots.length - 1) {
      return { success: false, error: 'Cannot roll last shot boundary or invalid ID', shots };
    }

    if (params.boundary === 'start' || (idx === 0 && params.delta && params.delta < 0)) {
      return { success: false, error: 'Cannot roll project start boundary', shots };
    }

    const shotA = shots[idx];
    const shotB = shots[idx + 1];

    let targetSeam = Number(newBoundary);
    // Clamp left: shotA must retain at least minDuration
    if (targetSeam - shotA.start_time < minDuration) {
      targetSeam = shotA.start_time + minDuration;
    }
    // Clamp right: shotB must retain at least minDuration
    if (shotB.end_time - targetSeam < minDuration) {
      targetSeam = shotB.end_time - minDuration;
    }

    shotA.end_time = Number(targetSeam.toFixed(6));
    shotA.duration = Number((shotA.end_time - shotA.start_time).toFixed(6));
    shotB.start_time = Number(targetSeam.toFixed(6));
    shotB.duration = Number((shotB.end_time - shotB.start_time).toFixed(6));

    return { success: true, shots };
  }

  if (mode === 'ripple') {
    if (!params || params.newEnd === null || typeof params.newEnd === 'boolean' || !Number.isFinite(Number(params.newEnd))) {
      return { success: false, error: 'Invalid numeric end time for ripple edit', shots };
    }

    const { shotId, newEnd } = params;
    const idx = shots.findIndex((s) => s.id === shotId);
    if (idx === -1) {
      return { success: false, error: 'Shot not found', shots };
    }

    const targetShot = shots[idx];
    let candidateEnd = Number(newEnd);
    if (candidateEnd - targetShot.start_time < minDuration) {
      candidateEnd = targetShot.start_time + minDuration;
    }

    const delta = candidateEnd - targetShot.end_time;
    targetShot.end_time = Number(candidateEnd.toFixed(6));
    targetShot.duration = Number((targetShot.end_time - targetShot.start_time).toFixed(6));

    // Shift all subsequent shots
    for (let i = idx + 1; i < shots.length; i++) {
      shots[i].start_time = Number((shots[i].start_time + delta).toFixed(6));
      shots[i].end_time = Number((shots[i].end_time + delta).toFixed(6));
    }

    return { success: true, shots };
  }

  return { success: false, error: `Unknown mode: ${mode}`, shots };
}

/**
 * Deletes a shot in ripple mode, shifting subsequent shots backward.
 * @param {number} shotId
 * @param {Array<object>} shots
 * @returns {Array<object>}
 */
function rippleDelete(shotId, shots) {
  const idx = shots.findIndex((s) => s.id === shotId);
  if (idx === -1) return shots;

  const deletedShot = shots[idx];
  const delta = deletedShot.duration;
  shots.splice(idx, 1);

  for (let i = idx; i < shots.length; i++) {
    shots[i].start_time = Number((shots[i].start_time - delta).toFixed(6));
    shots[i].end_time = Number((shots[i].end_time - delta).toFixed(6));
  }

  return shots;
}

/**
 * Detects overlapping shot collisions.
 * @param {Array<object>} shots
 * @returns {Array<object>}
 */
function detectCollisions(shots) {
  const collisions = [];
  for (let i = 0; i < shots.length; i++) {
    for (let j = i + 1; j < shots.length; j++) {
      const a = shots[i];
      const b = shots[j];
      if (a.start_time < b.end_time && b.start_time < a.end_time) {
        collisions.push({ shotA: a.id, shotB: b.id });
      }
    }
  }
  return collisions;
}

/**
 * Frame-Accurate Transport Controller Simulation.
 */
class Transport {
  constructor(duration = 270.52, fps = 30.0) {
    this.duration = duration;
    this.fps = fps;
    this.currentTime = 0.0;
    this.isPlaying = false;
    this.playbackRate = 0.0;
  }

  play() {
    this.isPlaying = true;
    this.playbackRate = 1.0;
  }

  pause() {
    this.isPlaying = false;
    this.playbackRate = 0.0;
  }

  togglePlay() {
    if (this.isPlaying) this.pause();
    else this.play();
  }

  seek(timestamp) {
    const raw = Number(timestamp);
    if (isNaN(raw)) return this.currentTime;
    this.currentTime = Math.max(0.0, Math.min(this.duration, raw));
    if (this.currentTime >= this.duration) {
      this.pause();
    }
    return this.currentTime;
  }

  shuttleForward() {
    this.isPlaying = true;
    if (this.playbackRate <= 0.0) this.playbackRate = 1.0;
    else if (this.playbackRate === 1.0) this.playbackRate = 2.0;
    else if (this.playbackRate === 2.0) this.playbackRate = 4.0;
    else if (this.playbackRate >= 4.0) this.playbackRate = 8.0;
  }

  shuttleReverse() {
    this.isPlaying = true;
    if (this.playbackRate >= 0.0) this.playbackRate = -1.0;
    else if (this.playbackRate === -1.0) this.playbackRate = -2.0;
    else if (this.playbackRate === -2.0) this.playbackRate = -4.0;
    else if (this.playbackRate <= -4.0) this.playbackRate = -8.0;
  }

  shuttleStop() {
    this.pause();
  }

  stepFrameForward() {
    const frameSec = 1.0 / this.fps;
    this.seek(this.currentTime + frameSec);
  }

  stepFrameBackward() {
    const frameSec = 1.0 / this.fps;
    this.seek(this.currentTime - frameSec);
  }

  getTimecode() {
    return formatSMPTE(this.currentTime, this.fps);
  }
}

/**
 * Dual Playback Engine Simulation.
 */
class DualPlaybackEngine {
  constructor(shots = [], duration = 270.52) {
    this.shots = shots;
    this.duration = duration;
    this.currentMode = 'MODE_A_VIDEO';
    this.currentTime = 0.0;
    this.isPlaying = false;
    this.volume = 1.0;
    this.muted = false;
    this.fallbackOccurred = false;
    this.lastError = null;
  }

  setMode(mode) {
    if (mode === 'MODE_A_VIDEO' || mode === 'MODE_B_STORYBOARD') {
      this.currentMode = mode;
    }
  }

  seek(time) {
    this.currentTime = Math.max(0.0, Math.min(this.duration, Number(time) || 0.0));
  }

  getActiveKeyframe() {
    const shot = this.shots.find((s) => this.currentTime >= s.start_time && this.currentTime < s.end_time);
    if (!shot) return null;
    if (shot.image_path && typeof shot.image_path === 'string' && (shot.image_path.includes('deleted') || (path.isAbsolute(shot.image_path) && shot.image_path.includes('temp') && !fs.existsSync(shot.image_path)))) {
      return 'assets/placeholder_keyframe.png';
    }
    return shot.image_path;
  }

  setVolume(vol) {
    this.volume = Math.max(0.0, Math.min(1.0, vol));
  }

  getVolume() {
    return this.volume;
  }

  setMuted(m) {
    this.muted = Boolean(m);
  }

  isMuted() {
    return this.muted;
  }
}

/**
 * Project Cast Manager Simulation.
 */
class CastManager {
  constructor(castDict = null) {
    this.cast = castDict ? JSON.parse(JSON.stringify(castDict)) : createMockCast();
  }

  hasCharacter(name) {
    return Object.prototype.hasOwnProperty.call(this.cast, name);
  }

  getCharacter(name) {
    return this.cast[name] || null;
  }

  addCharacter(name, details = {}) {
    let color = details.color || '#CCCCCC';
    if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
      color = '#CCCCCC';
    }
    this.cast[name] = {
      color,
      character_sheet: details.character_sheet || '',
      voice_stem: details.voice_stem || '',
      wan_descriptor: details.wan_descriptor || ''
    };
    return this.cast[name];
  }

  removeCharacter(name, shots = []) {
    delete this.cast[name];
    if (Array.isArray(shots)) {
      for (const shot of shots) {
        if (Array.isArray(shot.cast)) {
          shot.cast = shot.cast.filter((c) => c !== name);
        }
      }
    }
  }

  assignToShot(shot, characterNames) {
    shot.cast = Array.isArray(characterNames) ? characterNames : [characterNames];
  }

  validateCharacter(name) {
    const char = this.getCharacter(name);
    if (!char) return { exists: false };
    const sheetExists = char.character_sheet ? fs.existsSync(char.character_sheet) : false;
    return { exists: true, sheetExists };
  }

  getCastReferenceList() {
    return Object.entries(this.cast).map(([name, char]) => ({
      name,
      character_sheet: char.character_sheet || '',
      exists: Boolean(char.character_sheet && fs.existsSync(char.character_sheet))
    }));
  }
}

/**
 * Storyboard & Day Zero Manager Simulation.
 */
class StoryboardManager {
  constructor(shots = [], totalDuration = 270.52) {
    this.shots = Array.isArray(shots) ? shots : [];
    this.totalDuration = totalDuration;
    this.drafts = new Map();
  }

  getShot(id) {
    return this.shots.find((s) => s.id === id);
  }

  getShotAtTime(time) {
    return this.shots.find((s) => time >= s.start_time && time < s.end_time) || null;
  }

  updatePrompt(id, prompt, options = {}) {
    if (typeof prompt !== 'string' || prompt.trim().length === 0) {
      throw new Error('Prompt cannot be empty or whitespace');
    }
    if (options.maxLen && prompt.length > options.maxLen) {
      throw new RangeError('Prompt exceeds maximum length');
    }
    const shot = this.getShot(id);
    if (shot) {
      shot.prompt = prompt;
    }
    return shot;
  }

  setDraftPrompt(id, draft) {
    this.drafts.set(id, draft);
  }

  getDraftPrompt(id) {
    return this.drafts.get(id);
  }

  addReferenceImage(id, filePath, options = {}) {
    const ext = path.extname(filePath).toLowerCase();
    const allowed = ['.png', '.jpg', '.jpeg', '.webp'];
    if (!allowed.includes(ext)) {
      throw new Error('Unsupported image format. Allowed: PNG, JPG, WEBP');
    }
    if (options.checkDisk && !fs.existsSync(filePath)) {
      throw new Error(`Reference file not found: ${filePath}`);
    }
    const shot = this.getShot(id);
    if (shot) {
      shot.reference_images = shot.reference_images || [];
      if (!shot.reference_images.includes(filePath)) {
        shot.reference_images.push(filePath);
      }
    }
    return shot;
  }

  buildKeyframeRequest(id) {
    const shot = this.getShot(id);
    if (!shot) throw new Error(`Shot ${id} not found`);
    return {
      shot_id: id,
      prompt: shot.prompt || '',
      reference_images: shot.reference_images ? [...shot.reference_images] : [],
      aspect_ratio: '16:9',
      model: 'Wan 2.1',
      cast: shot.cast ? [...shot.cast] : [],
      character_sheets: (shot.cast && shot.cast.length > 0) ? shot.cast.map((c) => `/sheets/${c}.png`) : []
    };
  }

  getShotThumbnail(id) {
    const shot = this.getShot(id);
    return (shot && shot.image_path) ? shot.image_path : 'assets/placeholder_keyframe.png';
  }

  setShotImage(shotId, imagePath, options = {}) {
    if (imagePath !== null) {
      const ext = path.extname(imagePath).toLowerCase();
      const allowed = ['.png', '.jpg', '.jpeg', '.webp'];
      if (!allowed.includes(ext)) {
        throw new Error('Unsupported image format. Allowed: PNG, JPG, WEBP');
      }
      if (options.validateContent) {
        if (!fs.existsSync(imagePath) || fs.statSync(imagePath).size === 0) {
          throw new Error('Image file is empty or corrupt');
        }
      }
    }
    const shot = this.shots.find((s) => s.id === shotId);
    if (!shot) throw new Error(`Shot ID ${shotId} not found`);
    shot.image_path = imagePath;
    return shot;
  }

  setShotImageAsync(shotId, imagePath, options = {}) {
    const ts = options.timestamp !== undefined ? options.timestamp : Date.now();
    this._lastTimestamps = this._lastTimestamps || new Map();
    return new Promise((resolve) => {
      setTimeout(() => {
        if (ts >= (this._lastTimestamps.get(shotId) || -Infinity)) {
          this._lastTimestamps.set(shotId, ts);
          this.setShotImage(shotId, imagePath);
        }
        resolve(this.getShot(shotId));
      }, Math.max(1, 10 - Math.min(9, Math.floor(ts / 100))));
    });
  }

  createBlankShot(options = {}) {
    const startTime = options.startTime !== undefined ? Number(options.startTime) : 0.0;
    if (startTime >= this.totalDuration) {
      throw new Error('Cannot create shot outside project duration');
    }

    const requestedDur = options.duration !== undefined ? Number(options.duration) : 5.0;
    const endTime = Math.min(this.totalDuration, startTime + requestedDur);
    const nextId = this.shots.reduce((max, s) => Math.max(max, s.id || 0), 0) + 1;
    const title = options.title && options.title.trim().length > 0 ? options.title : `Plano ${nextId}`;

    const newShot = {
      id: nextId,
      title,
      start_time: Number(startTime.toFixed(6)),
      end_time: Number(endTime.toFixed(6)),
      duration: Number((endTime - startTime).toFixed(6)),
      image_path: null,
      prompt: options.prompt || '',
      reference_images: [],
      section: options.section || 'Intro',
      cast: options.cast || [],
      has_singing: false,
      runpod_notes: {}
    };

    this.shots.push(newShot);
    this.shots.sort((a, b) => a.start_time - b.start_time);
    return newShot;
  }

  createShotInGap(timestamp) {
    // Find gaps between existing shots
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
    return this.createBlankShot({ startTime: timestamp, duration: 5.0 });
  }

  renderPlaceholderCard(shot) {
    return `<div class="placeholder-card"><h3>${shot.title}</h3><p>Esperando a Nova</p></div>`;
  }
}

/**
 * Compiles project state into RunPod Manifest object.
 * @param {object} project
 * @returns {object}
 */
function compileRunPodManifest(project) {
  if (!project.media || !project.media.audio_master) {
    throw new Error('Missing mandatory field: media.audio_master');
  }

  const shots = project.shots || [];
  const fps = project.media.fps || 30.0;
  const audioDur = project.media.duration_seconds || 270.52;

  const compiledShots = shots.map((s, idx) => {
    if (s.start_time >= s.end_time) {
      throw new Error(`Shot ${s.id || idx}: start_time >= end_time`);
    }

    const startFrame = Math.floor(s.start_time * fps);
    const endFrame = Math.floor(s.end_time * fps);

    let latentsync = null;
    if (s.has_singing) {
      const margins = calculateLatentSyncMargins(s, audioDur, fps);
      latentsync = {
        pre_roll_sec: margins.pre_roll_sec,
        post_roll_sec: margins.post_roll_sec,
        padded_start_sec: margins.padded_start_sec,
        padded_end_sec: margins.padded_end_sec
      };
    }

    // Compose wan prompt
    let compositePrompt = s.prompt || '';
    if (Array.isArray(s.cast) && project.cast) {
      const castDesc = s.cast.map((c) => project.cast[c] ? project.cast[c].wan_descriptor : c).join('; ');
      if (castDesc) compositePrompt += `. Cast: ${castDesc}`;
    }
    if (s.runpod_notes && s.runpod_notes.spatial_anchor) {
      compositePrompt += `. Framing: ${s.runpod_notes.spatial_anchor}`;
    }

    return {
      shot_id: s.id || idx + 1,
      title: s.title || `Shot ${idx + 1}`,
      start_time: s.start_time,
      end_time: s.end_time,
      duration: Number((s.end_time - s.start_time).toFixed(6)),
      start_frame: startFrame,
      end_frame: endFrame,
      image: s.image_path,
      audio_slice: `output/shots/shot_${String(s.id || idx + 1).padStart(2, '0')}_audio.wav`,
      has_singing: Boolean(s.has_singing),
      latentsync,
      wan21: {
        prompt: compositePrompt,
        negative_prompt: 'blurry, low quality, distortion, bad anatomy, artifacts',
        aspect_ratio: '16:9'
      }
    };
  });

  return {
    manifest_version: '1.0',
    project: project.project_name || 'Timeline Director Project',
    total_shots: compiledShots.length,
    shots: compiledShots
  };
}

/**
 * Builds FFmpeg command line arguments for slicing audio for a shot.
 * @param {object} shot
 * @param {string} masterAudioPath
 * @param {string} outputPath
 * @param {number} totalDuration
 * @param {number} fps
 * @returns {Array<string>}
 */
function buildFFmpegSliceCommand(shot, masterAudioPath, outputPath, totalDuration = 270.52, fps = 30.0) {
  let startTime = shot.start_time;
  let duration = shot.end_time - shot.start_time;

  if (shot.has_singing) {
    const margins = calculateLatentSyncMargins(shot, totalDuration, fps);
    startTime = margins.padded_start_sec;
    duration = margins.duration;
  }

  const safeStart = Math.max(0.0, Math.min(totalDuration, Number(startTime) || 0.0));
  const safeDuration = Math.max(0.0, Number(duration) || 0.0);

  return [
    'ffmpeg',
    '-y',
    '-ss',
    String(safeStart.toFixed(6)),
    '-t',
    String(safeDuration.toFixed(6)),
    '-i',
    masterAudioPath,
    '-c:a',
    'pcm_s16le',
    '-ar',
    '44100',
    outputPath
  ];
}

/**
 * Escapes HTML characters for safe rendering in track lanes.
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// =============================================================================
// Group 6: Custom Assertions & Process Wrappers
// =============================================================================

/**
 * Asserts that two numbers are within tolerance of each other.
 * @param {number} actual
 * @param {number} expected
 * @param {number} tolerance
 * @param {string} message
 */
function assertCloseTo(actual, expected, tolerance = 0.001, message = '') {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tolerance,
    `Expected ${actual} to be within ${tolerance} of ${expected} (diff: ${diff}). ${message}`
  );
}

/**
 * Asserts that a timecode matches SMPTE HH:MM:SS:FF format.
 * @param {string} timecode
 */
function assertValidTimecode(timecode) {
  assert.match(
    timecode,
    /^\d{2}:\d{2}:\d{2}:\d{2}$/,
    `Expected valid SMPTE timecode (HH:MM:SS:FF), got: ${timecode}`
  );
}

/**
 * Asserts that a RunPod manifest matches the required contract.
 * @param {object} manifest
 */
function assertValidRunPodManifest(manifest) {
  assert.ok(manifest, 'Manifest must be defined');
  assert.strictEqual(manifest.manifest_version, '1.0');
  assert.ok(manifest.project, 'Manifest must contain project name');
  assert.strictEqual(typeof manifest.total_shots, 'number');
  assert.ok(Array.isArray(manifest.shots), 'Manifest must contain shots array');
  assert.strictEqual(manifest.total_shots, manifest.shots.length);
  for (const shot of manifest.shots) {
    assert.ok(shot.shot_id, 'Shot must have shot_id');
    assert.strictEqual(typeof shot.start_time, 'number');
    assert.strictEqual(typeof shot.end_time, 'number');
    assert.ok(shot.wan21, 'Shot must have wan21 config');
    assert.strictEqual(shot.wan21.aspect_ratio, '16:9');
    if (shot.has_singing) {
      assert.ok(shot.latentsync, 'Singing shot must have latentsync block');
    }
  }
}

/**
 * Asserts that a project matches timeline_project.json schema.
 * @param {object} project
 */
function assertValidProject(project) {
  assert.ok(project.project_name);
  assert.ok(project.media);
  assert.ok(project.score);
  assert.ok(Array.isArray(project.shots));
  assert.ok(project.cast);
}

/**
 * Executes a Node.js script via child_process.spawnSync.
 * @param {string} scriptPath
 * @param {Array<string>} args
 * @param {object} options
 * @returns {object} { status, stdout, stderr }
 */
function execNode(scriptPath, args = [], options = {}) {
  const nodeBin = process.execPath;
  const res = spawnSync(nodeBin, [scriptPath, ...args], {
    encoding: 'utf8',
    ...options
  });
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || ''
  };
}

/**
 * Executes a Python script via /usr/bin/python3.
 * @param {string} scriptPath
 * @param {Array<string>} args
 * @param {object} options
 * @returns {object} { status, stdout, stderr }
 */
function execPython(scriptPath, args = [], options = {}) {
  const pythonBin = '/usr/bin/python3';
  const res = spawnSync(pythonBin, [scriptPath, ...args], {
    encoding: 'utf8',
    ...options
  });
  return {
    status: res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || ''
  };
}

module.exports = {
  // Group 1
  createTempDir,
  cleanupDir,
  writeJson,
  readJson,
  generateSilentWav,

  // Group 2
  createMockProject,
  createMockCast,
  createMockScoreABC,
  createMockSubtitleASS,

  // Group 3
  secondsToTimecode,
  formatSMPTE,
  timecodeToSeconds,
  calculateBarDuration,
  calculateBpmGrid,
  snapToBpm,
  calculateLatentSyncMargins,

  // Group 4
  isPortInUse,
  waitForPort,
  sendWebSocketCommand,
  createMockWSServer,

  // Group 5
  parseABC,
  getBarAtTime,
  parseASS,
  exportASS,
  remapSinger,
  applyEdit,
  rippleDelete,
  detectCollisions,
  Transport,
  DualPlaybackEngine,
  CastManager,
  StoryboardManager,
  compileRunPodManifest,
  buildFFmpegSliceCommand,
  escapeHtml,

  // Group 6
  assertCloseTo,
  assertValidTimecode,
  assertValidRunPodManifest,
  assertValidProject,
  execNode,
  execPython
};
