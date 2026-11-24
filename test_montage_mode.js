/**
 * Test Suite: Modo Montaje (Final Assembled Video & Effects Channel)
 *
 * Guarantees:
 * 1. Compact mode labels in index.html ("PLAN", "RODAJE", no "MODO PLAN"/"MODO RODAJE") + Montaje DOM hooks.
 * 2. Montage button state machine in TakesManager:
 *    hidden when unapproved -> "GENERAR MONTAJE" when all approved -> "MONTAJE" when montage exists ->
 *    reverts & hides on unlock.
 * 3. TimelineEngine track switching: 'montage' keeps takes on top track, hides Voces, shows empty Efectos.
 * 4. resolveMontageSegments() on Awaken The Lyre canonical project.json (read-only): 19 segments, 270.519s.
 * 5. Deterministic buildMontage() integration test with synthetic lavfi FFmpeg clips in /tmp.
 */

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// --- Global Browser Mocks for Node Execution ---
global.window = global;
global.window.addEventListener = () => {};
global.window.removeEventListener = () => {};
global.toMedia = (p) => p;

class MockClassList {
  constructor() { this.classes = new Set(); }
  add(...cs) { cs.forEach((c) => this.classes.add(c)); }
  remove(...cs) { cs.forEach((c) => this.classes.delete(c)); }
  toggle(c, force) {
    if (force !== undefined) {
      force ? this.classes.add(c) : this.classes.delete(c);
    } else {
      this.classes.has(c) ? this.classes.delete(c) : this.classes.add(c);
    }
  }
  contains(c) { return this.classes.has(c); }
}

class MockElement {
  constructor(tag, id = '') {
    this.tagName = String(tag).toUpperCase();
    this.id = id;
    this.style = {};
    this.classList = new MockClassList();
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.listeners = {};
    this.value = '';
    this.textContent = '';
    this._innerHTML = '';
    this.disabled = false;
    this.currentTime = 0;
    this.duration = 10;
    this.paused = true;
    this.playbackRate = 1.0;
    this.muted = false;
    this.src = '';
    this.title = '';
  }
  get innerHTML() { return this._innerHTML; }
  set innerHTML(val) {
    this._innerHTML = String(val);
    if (this._innerHTML === '') this.children = [];
  }
  appendChild(child) { this.children.push(child); return child; }
  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) this.children.splice(idx, 1);
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  getAttribute(k) { return this.attributes[k] !== undefined ? this.attributes[k] : null; }
  removeAttribute(k) { delete this.attributes[k]; }
  addEventListener(evt, fn) {
    if (!this.listeners[evt]) this.listeners[evt] = [];
    this.listeners[evt].push(fn);
  }
  querySelectorAll() { return []; }
  querySelector() { return null; }
  pause() { this.paused = true; }
  play() { this.paused = false; return Promise.resolve(); }
  focus() {}
}

const domRegistry = new Map();
function ensureEl(id, tag = 'div') {
  if (!domRegistry.has(id)) {
    domRegistry.set(id, new MockElement(tag, id));
  }
  return domRegistry.get(id);
}

const TRACKED_IDS = [
  'btn-switch-mode-plan',
  'btn-switch-mode-comp',
  'btn-switch-mode-montage',
  'montage-btn-icon',
  'montage-btn-label',
  'main-workspace',
  'viewer-stage',
  'comp-viewer-stage',
  'comp-video-player',
  'montage-viewer-stage',
  'montage-video-player',
  'montage-stage-shot-id',
  'montage-stage-shot-title',
  'montage-version-badge',
  'btn-regenerate-montage',
  'btn-reveal-montage',
  'montage-loading-overlay',
  'montage-loading-spinner',
  'montage-loading-title',
  'montage-loading-status',
  'montage-loading-bar-fill',
  'montage-loading-percent',
  'montage-loading-detail',
  'montage-loading-error',
  'montage-loading-error-text',
  'btn-close-montage-error',
  'track-shots-icon',
  'track-shots-name',
  'track-header-subtitles',
  'track-header-effects',
  'lane-shots-content',
  'lane-subtitles-content',
  'lane-effects-content',
  'lane-score-content',
  'ruler-ticks',
  'ruler-playhead',
  'ruler-playhead-badge',
  'timeline-scrubber-line',
  'current-bar-display',
  'viewer-watermark'
];
TRACKED_IDS.forEach((id) => ensureEl(id, id.includes('video') ? 'video' : 'div'));

global.document = {
  getElementById: (id) => ensureEl(id),
  createElement: (tag) => new MockElement(tag),
  querySelector: () => null,
  querySelectorAll: () => []
};

const TimelineEngine = require('./src/renderer/timeline.js');
const TakesManager = require('./src/renderer/takes_manager.js');
const { resolveMontageSegments, buildMontage, probeVideoInfo } = require('./src/main/montage_builder.js');

let passed = 0;
let failed = 0;
const asyncQueue = [];

function it(name, fn) {
  try {
    const res = fn();
    if (res && typeof res.then === 'function') {
      asyncQueue.push({ name, promise: res });
    } else {
      console.log(`  ✔ ${name}`);
      passed++;
    }
  } catch (err) {
    console.error(`  ✖ ${name}`);
    console.error(`    ${err.stack || err.message}`);
    failed++;
  }
}

console.log('\n🧪 Suite 1: Compact Labels & Modo Montaje HTML Hooks');
it('index.html uses compact labels PLAN / RODAJE and includes Montaje UI elements', () => {
  const html = fs.readFileSync(path.join(__dirname, 'src/renderer/index.html'), 'utf8');
  assert(!html.includes('>MODO PLAN<'), 'Compact label should not say MODO PLAN');
  assert(!html.includes('>MODO RODAJE<'), 'Compact label should not say MODO RODAJE');
  assert(html.includes('>PLAN<'), 'Missing compact PLAN label');
  assert(html.includes('>RODAJE<'), 'Missing compact RODAJE label');
  assert(html.includes('id="btn-switch-mode-montage"'), 'Missing #btn-switch-mode-montage button');
  assert(html.includes('>GENERAR MONTAJE<'), 'Missing initial GENERAR MONTAJE label');
  assert(html.includes('id="montage-viewer-stage"'), 'Missing #montage-viewer-stage');
  assert(html.includes('id="montage-video-player"'), 'Missing #montage-video-player');
  assert(html.includes('id="track-header-effects"'), 'Missing #track-header-effects');
  assert(html.includes('id="lane-effects-content"'), 'Missing #lane-effects-content');
  assert(html.includes('id="montage-loading-overlay"'), 'Missing #montage-loading-overlay');
});

console.log('\n🎛️  Suite 2: TakesManager Montaje State Machine');
it('Hides montage button when shots are pending, shows GENERAR MONTAJE when all validated, switches to MONTAJE when video exists', () => {
  const mockPlayer = {
    workspaceMode: 'composition',
    mode: 'MODE_B',
    state: 'PAUSED',
    shuttleSpeed: 0,
    currentTime: 0,
    fps: 30,
    shots: [
      { id: 1, title: 'S1', start_time: 0, end_time: 5, director_status: 'approved', is_locked: true },
      { id: 2, title: 'S2', start_time: 5, end_time: 10, director_status: 'review', is_locked: false }
    ],
    media: { montage_video: '' },
    video: ensureEl('video-preview', 'video'),
    audio: ensureEl('audio-master', 'audio'),
    keyframeCanvas: ensureEl('keyframe-canvas', 'canvas'),
    sideInspector: ensureEl('side-inspector'),
    pause() {},
    broadcastState() {},
    getShotAtTime(t) { return this.shots.find((s) => t >= s.start_time && t < s.end_time) || this.shots[0]; }
  };

  const tm = new TakesManager(mockPlayer);
  tm.init();

  const btn = ensureEl('btn-switch-mode-montage');
  const lbl = ensureEl('montage-btn-label');

  tm.updateMontageButtonState();
  assert.strictEqual(btn.style.display, 'none', 'Montage button must stay hidden when shot #2 is pending');

  // Approve all shots
  mockPlayer.shots[1].director_status = 'approved';
  mockPlayer.shots[1].is_locked = true;
  tm.updateMontageButtonState();
  assert.strictEqual(btn.style.display, 'inline-flex', 'Montage button must become visible when all shots are approved');
  assert.strictEqual(lbl.textContent, 'GENERAR MONTAJE');
  assert(btn.classList.contains('btn-montage-generate'));

  // Montage video produced
  mockPlayer.media.montage_video = '/tmp/fake_montage_v01.mp4';
  tm.montageVideoExists = true;
  tm.updateMontageButtonState();
  assert.strictEqual(lbl.textContent, 'MONTAJE');
  assert(!btn.classList.contains('btn-montage-generate'));

  // Enter montage mode
  tm.setWorkspaceMode('montage');
  assert.strictEqual(mockPlayer.workspaceMode, 'montage');
  assert(btn.classList.contains('active'));
  assert.strictEqual(ensureEl('montage-viewer-stage').style.display, 'flex');
  assert.strictEqual(ensureEl('comp-viewer-stage').style.display, 'none');

  // Unlocking a shot hides button and leaves montage mode
  mockPlayer.shots[1].director_status = 'review';
  mockPlayer.shots[1].is_locked = false;
  tm.updateMontageButtonState();
  assert.strictEqual(btn.style.display, 'none');
  assert.strictEqual(mockPlayer.workspaceMode, 'composition');
});

console.log('\n🎞️  Suite 3: TimelineEngine Montaje Track & Empty Efectos Channel');
it('Switching timelineMode to montage hides Voces, shows empty Efectos placeholder, and restores Voces on exit', () => {
  const engine = new TimelineEngine({
    totalDuration: 20,
    shots: [
      { id: 1, title: 'S1', start_time: 0, end_time: 10, duration: 10, video_path: '/tmp/a.mp4', director_status: 'approved' },
      { id: 2, title: 'S2', start_time: 10, end_time: 20, duration: 10, video_path: '/tmp/b.mp4', director_status: 'approved' }
    ],
    subtitles: [
      { start_time: 1, end_time: 5, singer: 'Vega', text: 'Test line' }
    ]
  });
  window.timelineEngine = engine;

  engine.setTimelineMode('montage');
  assert.strictEqual(ensureEl('track-header-subtitles').style.display, 'none', 'Voces header must be hidden in montage');
  assert.strictEqual(ensureEl('lane-subtitles-content').style.display, 'none', 'Voces lane must be hidden in montage');
  assert.strictEqual(ensureEl('track-header-effects').style.display, 'flex', 'Efectos header must be visible in montage');
  assert.strictEqual(ensureEl('lane-effects-content').style.display, 'flex', 'Efectos lane must be visible in montage');
  assert.strictEqual(ensureEl('lane-effects-content').children.length, 1, 'Empty Efectos placeholder must be rendered');
  assert(ensureEl('lane-effects-content').children[0].textContent.includes('Efectos'));
  assert(ensureEl('lane-shots-content').children.length >= 2, 'Top track should still render takes blocks in montage');

  engine.setTimelineMode('takes');
  assert.strictEqual(ensureEl('track-header-subtitles').style.display, '', 'Voces header must reappear in takes');
  assert.strictEqual(ensureEl('lane-subtitles-content').style.display, '', 'Voces lane must reappear in takes');
  assert.strictEqual(ensureEl('track-header-effects').style.display, 'none', 'Efectos header must hide in takes');
  assert.strictEqual(ensureEl('lane-effects-content').style.display, 'none', 'Efectos lane must hide in takes');
});

console.log('\n🎼 Suite 4: Canonical Project Segment Resolution (Read-Only)');
it('Resolves all 19 ordered segments and exact 270.519s duration on Awaken The Lyre', () => {
  const projPath = path.join(os.homedir(), '.timeline-director/projects/05-Awaken-The-Lyre/project.json');
  if (!fs.existsSync(projPath)) {
    console.log('    (skipped: canonical project.json not found on disk)');
    return;
  }
  const projectData = JSON.parse(fs.readFileSync(projPath, 'utf8'));
  const resolved = resolveMontageSegments(projectData);
  assert.strictEqual(resolved.segments.length, 19, `Expected 19 segments (with subtake splits on #09 and #11), got ${resolved.segments.length}`);
  assert(Math.abs(resolved.totalDuration - 270.518667) < 0.01, `Unexpected total duration: ${resolved.totalDuration}`);
  for (const seg of resolved.segments) {
    assert(fs.existsSync(seg.videoPath), `Missing segment video file: ${seg.videoPath}`);
    assert(seg.targetDuration > 0, `Invalid segment duration for ${seg.label}`);
  }
});

console.log('\n🎬 Suite 5: Deterministic buildMontage() FFmpeg Integration');
it('Assembles a real multi-shot MP4 deterministically in a temporary directory and cleans up temp workspace', async () => {
  const workTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'td-montage-test-'));
  try {
    const clip1 = path.join(workTmp, 'clip1.mp4');
    const clip2 = path.join(workTmp, 'clip2.mp4');
    const audio = path.join(workTmp, 'master.wav');
    const projJson = path.join(workTmp, 'project.json');

    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x002b36:s=640x360:r=24:d=1.0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip1], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x1a0033:s=1280x720:r=24:d=1.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip2], { stdio: 'ignore' });
    execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2.0', '-ar', '48000', '-ac', '2', audio], { stdio: 'ignore' });

    const progressEvents = [];
    const projectData = {
      project_name: 'Test Montage',
      fps: 30,
      media: { audio_master: audio },
      shots: [
        { id: 1, title: 'Clip A', start_time: 0, end_time: 1.0, video_path: clip1, director_status: 'approved' },
        { id: 2, title: 'Clip B', start_time: 1.0, end_time: 2.0, video_path: clip2, director_status: 'approved' }
      ]
    };

    const res = await buildMontage({
      projectData,
      projectPath: projJson,
      onProgress: (p) => progressEvents.push(p)
    });

    assert.strictEqual(res.success, true, `buildMontage failed: ${res.error}`);
    assert(fs.existsSync(res.filePath), 'Output montage MP4 does not exist');
    assert.strictEqual(res.versionNum, 1);
    assert.strictEqual(res.resolution, '1280x720');
    assert.strictEqual(res.segmentCount, 2);

    const outInfo = await probeVideoInfo(res.filePath);
    assert(Math.abs(outInfo.duration - 2.0) < 0.25, `Expected ~2.0s montage duration, got ${outInfo.duration}`);
    assert.strictEqual(outInfo.hasAudio, true, 'Output montage must contain muxed master audio');
    assert(progressEvents.some((p) => p.percent === 100 && p.phase === 'done'), 'Missing 100% done progress event');
  } finally {
    fs.rmSync(workTmp, { recursive: true, force: true });
  }
});

(async () => {
  for (const item of asyncQueue) {
    try {
      await item.promise;
      console.log(`  ✔ ${item.name}`);
      passed++;
    } catch (err) {
      console.error(`  ✖ ${item.name}`);
      console.error(`    ${err.stack || err.message}`);
      failed++;
    }
  }
  console.log(`\n──────────────────────────────────────────────────`);
  console.log(`Modo Montaje Suite Results: ${passed} passed, ${failed} failed`);
  console.log(`──────────────────────────────────────────────────\n`);
  process.exit(failed > 0 ? 1 : 0);
})();
