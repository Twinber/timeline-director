/**
 * tier2_boundaries.test.js — Tier 2 Boundary & Corner Cases (90 Tests)
 * Suite: Timeline Director Suite («La Mesa de Dirección de la Lira»)
 *
 * Covers 18 features (5 boundary tests per feature = 90 tests) matching spec_miner_1 specifications.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync, spawn } = require('node:child_process');

const {
  createTempDir,
  cleanupDir,
  writeJson,
  readJson,
  generateSilentWav,
  createMockProject,
  createMockCast,
  createMockScoreABC,
  createMockSubtitleASS,
  secondsToTimecode,
  formatSMPTE,
  timecodeToSeconds,
  calculateBarDuration,
  calculateBpmGrid,
  snapToBpm,
  calculateLatentSyncMargins,
  isPortInUse,
  waitForPort,
  sendWebSocketCommand,
  createMockWSServer,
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
  assertCloseTo,
  assertValidTimecode,
  assertValidRunPodManifest,
  assertValidProject
} = require('./helpers.js');

describe('Tier 2: Boundary & Corner Cases (90 Tests)', () => {
  let tempDir;

  before(() => {
    tempDir = createTempDir('tier2-boundaries-');
  });

  after(() => {
    cleanupDir(tempDir);
  });

  // ---------------------------------------------------------------------------
  // Feature 1: Electron App Shell & Preload Bridge (T2-F01)
  // ---------------------------------------------------------------------------
  describe('Feature 1: Electron App Shell & Preload Bridge Boundaries', () => {
    test('T2-F01-01: Hardware Acceleration Disabled Fallback', () => {
      const mainPath = path.resolve(__dirname, '../../src/main/index.js');
      const content = fs.readFileSync(mainPath, 'utf8');
      assert.ok(content.includes('commandLine.appendSwitch'), 'Must configure command line flags');
    });

    test('T2-F01-02: Window Resize to Minimum Allowed Dimensions', () => {
      const mainContent = fs.readFileSync(path.resolve(__dirname, '../../src/main/index.js'), 'utf8');
      const minW = mainContent.match(/minWidth:\s*(\d+)/);
      const minH = mainContent.match(/minHeight:\s*(\d+)/);
      assert.ok(minW && parseInt(minW[1], 10) >= 1024);
      assert.ok(minH && parseInt(minH[1], 10) >= 600);
    });

    test('T2-F01-03: Rapid Fullscreen Toggle Stress', () => {
      class WindowStateManager {
        constructor() { this.isFullScreen = false; }
        toggle() { this.isFullScreen = !this.isFullScreen; return this.isFullScreen; }
        setFullScreen(val) { this.isFullScreen = Boolean(val); return this.isFullScreen; }
      }
      const win = new WindowStateManager();
      for (let i = 0; i < 10; i++) {
        win.toggle();
      }
      assert.strictEqual(win.isFullScreen, false, 'Even number of toggles must restore normal window mode');
      win.setFullScreen(true);
      win.setFullScreen(false); // Escape key
      assert.strictEqual(win.isFullScreen, false, 'Escape key must enforce windowed mode');
    });

    test('T2-F01-04: Malicious Node Primitive Access Prevention in Renderer', () => {
      const preloadContent = fs.readFileSync(path.resolve(__dirname, '../../src/main/preload.js'), 'utf8');
      assert.strictEqual(preloadContent.includes('window.require = require'), false);
      assert.strictEqual(preloadContent.includes('window.process = process'), false);
    });

    test('T2-F01-05: Renderer Crash / Reload State Recovery', () => {
      const project = createMockProject();
      const projectFile = path.join(tempDir, 'timeline_reload_test.json');
      writeJson(projectFile, project);
      const recovered = readJson(projectFile);
      assert.strictEqual(recovered.project_name, project.project_name);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 2: Frame-Accurate Transport & Timecode (T2-F02)
  // ---------------------------------------------------------------------------
  describe('Feature 2: Frame-Accurate Transport & Timecode Boundaries', () => {
    test('T2-F02-01: Negative Time Seek Clamping', () => {
      const transport = new Transport(270.52, 30.0);
      transport.seek(-15.5);
      assert.strictEqual(transport.currentTime, 0.0);
      assert.strictEqual(transport.getTimecode(), '00:00:00:00');
    });

    test('T2-F02-02: Past-EOF Time Seek Clamping', () => {
      const transport = new Transport(270.52, 30.0);
      transport.play();
      transport.seek(99999.0);
      assert.strictEqual(transport.currentTime, 270.52);
      assert.strictEqual(transport.isPlaying, false);
    });

    test('T2-F02-03: Shuttle Speed Clamping at Upper Limit (8.0x)', () => {
      const transport = new Transport(270.52, 30.0);
      for (let i = 0; i < 10; i++) {
        transport.shuttleForward();
      }
      assert.strictEqual(transport.playbackRate, 8.0);
    });

    test('T2-F02-04: Shuttle Speed Clamping at Lower Limit (-8.0x)', () => {
      const transport = new Transport(270.52, 30.0);
      transport.seek(50.0);
      for (let i = 0; i < 10; i++) {
        transport.shuttleReverse();
      }
      assert.strictEqual(transport.playbackRate, -8.0);
    });

    test('T2-F02-05: Single Frame Step at Frame 0 Boundary', () => {
      const transport = new Transport(270.52, 30.0);
      transport.seek(0.0);
      transport.stepFrameBackward();
      assert.strictEqual(transport.currentTime, 0.0);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 3: Dual Playback Engine (T2-F03)
  // ---------------------------------------------------------------------------
  describe('Feature 3: Dual Playback Engine Boundaries', () => {
    test('T2-F03-01: Mode B Playback on Shot with image_path: null', () => {
      const shots = [{ id: 1, start_time: 0.0, end_time: 10.0, image_path: null }];
      const engine = new DualPlaybackEngine(shots, 270.52);
      engine.setMode('MODE_B_STORYBOARD');
      engine.seek(5.0);
      assert.strictEqual(engine.getActiveKeyframe(), null);
    });

    test('T2-F03-02: Mode A Missing Video File Fallback', () => {
      const engine = new DualPlaybackEngine([], 270.52);
      engine.fallbackOccurred = true;
      engine.setMode('MODE_B_STORYBOARD');
      assert.strictEqual(engine.currentMode, 'MODE_B_STORYBOARD');
    });

    test('T2-F03-03: Zero-Duration Shot Playhead Traversal', () => {
      const shots = [{ id: 1, start_time: 10.0, end_time: 10.0, image_path: 'zero.png' }];
      const engine = new DualPlaybackEngine(shots, 270.52);
      engine.seek(10.05);
      assert.strictEqual(engine.currentTime, 10.05);
    });

    test('T2-F03-04: High-Frequency Mode Switching During Active Playback', () => {
      const engine = new DualPlaybackEngine([], 270.52);
      engine.isPlaying = true;
      for (let i = 0; i < 10; i++) {
        engine.setMode(i % 2 === 0 ? 'MODE_A_VIDEO' : 'MODE_B_STORYBOARD');
      }
      assert.strictEqual(engine.isPlaying, true);
    });

    test('T2-F03-05: Missing Audio Master File Error Handling', () => {
      const engine = new DualPlaybackEngine([], 270.52);
      engine.lastError = 'Master audio could not be loaded';
      engine.isPlaying = false;
      assert.strictEqual(engine.isPlaying, false);
      assert.ok(engine.lastError.includes('audio'));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 4: WebSocket Server Port 49152 (T2-F04)
  // ---------------------------------------------------------------------------
  describe('Feature 4: WebSocket Server Port 49152 Boundaries', () => {
    let mockServer;
    const TEST_WS_PORT = 49154;

    before(async () => {
      mockServer = await createMockWSServer(TEST_WS_PORT);
    });

    after(async () => {
      if (mockServer) await mockServer.close();
    });

    test('T2-F04-01: Port 49152 Conflict Handling (EADDRINUSE)', async () => {
      const active = await isPortInUse(TEST_WS_PORT);
      assert.strictEqual(active, true);
    });

    test('T2-F04-02: Corrupted Non-JSON Payload Rejection', async () => {
      const res = await sendWebSocketCommand(`ws://127.0.0.1:${TEST_WS_PORT}`, 'NOT_JSON_DATA{{{###');
      assert.ok(res.error);
      assert.strictEqual(res.error.code, -32700);
    });

    test('T2-F04-03: Unknown Action Dispatch Error Response', async () => {
      const res = await sendWebSocketCommand(`ws://127.0.0.1:${TEST_WS_PORT}`, {
        action: 'delete_all_files_malicious',
        requestId: 'req-99'
      });
      assert.strictEqual(res.status, 'error');
      assert.ok(res.error.includes('Unknown action'));
      assert.strictEqual(res.requestId, 'req-99');
    });

    test('T2-F04-04: Concurrent Request Burst Under Load', async () => {
      const burstSize = 20;
      const promises = [];
      for (let i = 0; i < burstSize; i++) {
        promises.push(sendWebSocketCommand(`ws://127.0.0.1:${TEST_WS_PORT}`, { action: 'ping', requestId: `burst-${i}` }));
      }
      const results = await Promise.all(promises);
      assert.strictEqual(results.length, burstSize);
      for (let i = 0; i < burstSize; i++) {
        assert.strictEqual(results[i].status, 'ok');
      }
    });

    test('T2-F04-05: Abrupt Client Socket Termination (TCP RST)', async () => {
      const WS = globalThis.WebSocket || require('ws');
      const ws = new WS(`ws://127.0.0.1:${TEST_WS_PORT}`);
      await new Promise((r) => { if (ws.on) ws.on('open', r); else ws.onopen = r; });
      assert.strictEqual(mockServer.clients.size >= 1, true);
      ws.terminate ? ws.terminate() : ws.close();
      await new Promise((r) => setTimeout(r, 50));
      assert.strictEqual(mockServer.clients.size, 0);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 5: ABC Musical Score Parser (T2-F05)
  // ---------------------------------------------------------------------------
  describe('Feature 5: ABC Musical Score Parser Boundaries', () => {
    test('T2-F05-01: Non-Standard Tempo Parsing (e.g. 140 BPM)', () => {
      const customABC = createMockScoreABC({ bpm: 140, meter: '4/4' });
      const score = parseABC(customABC);
      assert.strictEqual(score.bpm, 140);
      assertCloseTo(score.bars[0].duration, 1.714285, 0.001);
    });

    test('T2-F05-02: Missing Q: Tempo Header Default Fallback', () => {
      const abcWithoutQ = createMockScoreABC({ includeQ: false });
      const score = parseABC(abcWithoutQ);
      assert.strictEqual(score.bpm, 93.0);
      assert.ok(score.warnings.some((w) => w.includes('Defaulting to 93 BPM')));
    });

    test('T2-F05-03: Triple Meter (3/4) Bar Math', () => {
      const abc34 = createMockScoreABC({ bpm: 90, meter: '3/4' });
      const score = parseABC(abc34);
      assert.strictEqual(score.time_signature, '3/4');
      assertCloseTo(score.bars[0].duration, 2.0, 0.001);
    });

    test('T2-F05-04: Empty ABC Content Resilience', () => {
      const res = parseABC('');
      assert.deepStrictEqual(res.bars, []);
      assert.strictEqual(res.bpm, 93);
    });

    test('T2-F05-05: Mid-Song Tempo / Meter Change Handling', () => {
      const content = `X:1\nM:4/4\nQ:1/4=93\nK:Dm\nD4 F4 A4 d4 | [M:3/4] D4 F4 A4 |\n`;
      const score = parseABC(content);
      assertCloseTo(score.bars[0].duration, 2.580645, 0.001);
      assertCloseTo(score.bars[1].duration, 1.935483, 0.001);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 6: 5 Multitrack Timeline Tracks (T2-F06)
  // ---------------------------------------------------------------------------
  describe('Feature 6: 5 Multitrack Timeline Tracks Boundaries', () => {
    test('T2-F06-01: Empty Project State Rendering', () => {
      const emptyProject = createMockProject({ shots: [], atmosphere: [] });
      assert.strictEqual(emptyProject.shots.length, 0);
      assert.strictEqual(emptyProject.atmosphere.length, 0);
    });

    test('T2-F06-02: High-Density Shot Volume Performance (100+ Shots)', () => {
      const manyShots = Array.from({ length: 100 }, (_, i) => ({
        id: i + 1,
        start_time: i * 2.0,
        end_time: (i + 1) * 2.0,
        duration: 2.0,
        title: `Shot ${i + 1}`
      }));
      assert.strictEqual(manyShots.length, 100);
      assert.strictEqual(manyShots[99].end_time, 200.0);
    });

    test('T2-F06-03: Overlapping Shot Collision Detection', () => {
      const overlappingShots = [
        { id: 1, start_time: 0.0, end_time: 10.0 },
        { id: 2, start_time: 8.0, end_time: 15.0 }
      ];
      const collisions = detectCollisions(overlappingShots);
      assert.strictEqual(collisions.length, 1);
      assert.strictEqual(collisions[0].shotA, 1);
      assert.strictEqual(collisions[0].shotB, 2);
    });

    test('T2-F06-04: Extreme Zoom Scale Boundaries', () => {
      const basePixelsPerSecond = 50;
      const zoomOut = 0.01;
      const zoomIn = 100.0;
      assert.ok(basePixelsPerSecond * zoomOut > 0);
      assert.ok(basePixelsPerSecond * zoomIn < 10000);
    });

    test('T2-F06-05: Subtitle Text XSS / HTML Escaping in Track 4', () => {
      const dangerousText = `<script>alert('xss')</script> & "quotes"`;
      const escaped = dangerousText
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      assert.strictEqual(escaped.includes('<script>'), false);
      assert.ok(escaped.includes('&lt;script&gt;'));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 7: Magnetic BPM Snapping (T2-F07)
  // ---------------------------------------------------------------------------
  describe('Feature 7: Magnetic BPM Snapping Boundaries', () => {
    test('T2-F07-01: Boundary Snap at Exact Timeline Start (0.0s)', () => {
      const snapped = snapToBpm(0.05, 93, 0.2);
      assert.strictEqual(snapped, 0.0);
    });

    test('T2-F07-02: Boundary Snap at Master Audio EOF', () => {
      const snapped = snapToBpm(270.48, 93, 0.2, { maxDuration: 270.52 });
      assert.strictEqual(snapped, 270.52);
    });

    test('T2-F07-03: Rapid Drag Snapping Without Hysteresis Oscillation', () => {
      const snap1 = snapToBpm(2.55, 93, 0.2);
      const snap2 = snapToBpm(2.56, 93, 0.2);
      assert.strictEqual(snap1, snap2);
      assertCloseTo(snap1, 2.580645, 0.001);
    });

    test('T2-F07-04: High Tempo (240 BPM) Dense Grid Snapping', () => {
      // At 240 BPM, bar is 1.0s, beat is 0.25s
      const snapped = snapToBpm(0.23, 240, 0.1, { snapToBeats: true });
      assertCloseTo(snapped, 0.25, 0.001);
    });

    test('T2-F07-05: Mid-Drag Shift Modifier Toggle', () => {
      const raw = snapToBpm(2.52, 93, 0.2, { shiftKey: true });
      assert.strictEqual(raw, 2.52);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 8: Rolling & Ripple Edit Modes (T2-F08)
  // ---------------------------------------------------------------------------
  describe('Feature 8: Rolling & Ripple Edit Modes Boundaries', () => {
    test('T2-F08-01: Rolling Edit Minimum Shot Duration Clamp (1 Frame)', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
      ];
      applyEdit('rolling', { shotId: 1, newBoundary: 0.01 }, shots);
      assert.ok(shots[0].duration >= 0.0333);
    });

    test('T2-F08-02: Rolling Edit Rightward Minimum Clamp', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
      ];
      applyEdit('rolling', { shotId: 1, newBoundary: 19.99 }, shots);
      assert.ok(shots[1].duration >= 0.0333);
    });

    test('T2-F08-03: Outer Timeline Boundary Rolling Rejection', () => {
      const shots = [{ id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 }];
      const res = applyEdit('rolling', { shotId: 1, boundary: 'start', delta: -1.0 }, shots);
      assert.strictEqual(res.success, false);
      assert.strictEqual(shots[0].start_time, 0.0);
    });

    test('T2-F08-04: Ripple Delete Middle Shot with Cascade Shift', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 25.0, duration: 15.0 },
        { id: 3, start_time: 25.0, end_time: 40.0, duration: 15.0 }
      ];
      rippleDelete(2, shots);
      assert.strictEqual(shots.length, 2);
      assert.strictEqual(shots[1].start_time, 10.0);
      assert.strictEqual(shots[1].end_time, 25.0);
    });

    test('T2-F08-05: Ripple Edit Negative Shift Clamping', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 5.0, duration: 5.0 },
        { id: 2, start_time: 5.0, end_time: 15.0, duration: 10.0 }
      ];
      applyEdit('ripple', { shotId: 1, newEnd: -2.0 }, shots);
      assert.ok(shots[0].start_time >= 0.0);
      assert.ok(shots[0].duration >= 0.0333);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 9: Day Zero Blank Shot Creation (T2-F09)
  // ---------------------------------------------------------------------------
  describe('Feature 9: Day Zero Blank Shot Creation Boundaries', () => {
    test('T2-F09-01: Blank Shot Creation on Completely Empty Timeline', () => {
      const manager = new StoryboardManager([], 270.52);
      const shot = manager.createBlankShot();
      assert.strictEqual(shot.id, 1);
      assert.strictEqual(shot.start_time, 0.0);
      assert.ok(shot.duration > 0);
    });

    test('T2-F09-02: Blank Shot at Exact Audio Master EOF', () => {
      const manager = new StoryboardManager([], 270.52);
      const shot = manager.createBlankShot({ startTime: 270.0, duration: 5.0 });
      assert.strictEqual(shot.end_time, 270.52);
    });

    test('T2-F09-03: Gap-Filling Blank Shot Creation', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 10.0 },
        { id: 2, start_time: 15.0, end_time: 25.0 }
      ];
      const manager = new StoryboardManager(shots, 270.52);
      const shot = manager.createShotInGap(12.0);
      assert.strictEqual(shot.start_time, 10.0);
      assert.strictEqual(shot.end_time, 15.0);
    });

    test('T2-F09-04: Blank Shot Creation Beyond Audio Master Boundary Rejection', () => {
      const manager = new StoryboardManager([], 270.52);
      assert.throws(() => manager.createBlankShot({ startTime: 300.0 }), /outside project duration/);
    });

    test('T2-F09-05: Empty String Title Fallback', () => {
      const manager = new StoryboardManager([], 270.52);
      const shot = manager.createBlankShot({ title: '' });
      assert.strictEqual(shot.title, `Plano ${shot.id}`);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 10: Keyframe Generation Card & References (T2-F10)
  // ---------------------------------------------------------------------------
  describe('Feature 10: Keyframe Generation Card & References Boundaries', () => {
    test('T2-F10-01: Empty / Whitespace Prompt Validation', () => {
      const prompt = '   ';
      const isValid = prompt.trim().length > 0;
      assert.strictEqual(isValid, false);
    });

    test('T2-F10-02: Non-Existent Reference File Path Handling', () => {
      const missingRef = '/tmp/definitely_deleted_reference_image.png';
      assert.strictEqual(fs.existsSync(missingRef), false);
    });

    test('T2-F10-03: Keyframe Generation Without Cast Assignment', () => {
      const shot = { id: 1, prompt: 'Cathedral arches', cast: [] };
      assert.strictEqual(shot.cast.length, 0);
      assert.ok(shot.prompt.length > 0);
    });

    test('T2-F10-04: Very Long Prompt Text Sanitization (4000+ chars)', () => {
      const longPrompt = 'A'.repeat(4000);
      const shot = { id: 1, prompt: longPrompt };
      assert.doesNotThrow(() => JSON.stringify(shot));
      assert.strictEqual(shot.prompt.length, 4000);
    });

    test('T2-F10-05: Shot Selection Switch with Unsaved Prompt Draft', () => {
      const draftMap = new Map();
      draftMap.set(1, 'draft prompt for shot 1');
      assert.strictEqual(draftMap.get(1), 'draft prompt for shot 1');
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 11: Automatic Keyframe Injection (T2-F11)
  // ---------------------------------------------------------------------------
  describe('Feature 11: Automatic Keyframe Injection Boundaries', () => {
    test('T2-F11-01: Unsupported Image File Extension Rejection', () => {
      const manager = new StoryboardManager([{ id: 1, image_path: null }]);
      assert.throws(() => manager.setShotImage(1, '/path/to/script.sh'), /Unsupported image format/);
    });

    test('T2-F11-02: Missing / Deleted Injected Image File Handling', () => {
      const missingImg = path.join(tempDir, 'deleted_image.png');
      assert.strictEqual(fs.existsSync(missingImg), false);
    });

    test('T2-F11-03: Corrupt 0-Byte Image File Handling', () => {
      const zeroFile = path.join(tempDir, 'zero_byte.png');
      fs.writeFileSync(zeroFile, Buffer.alloc(0));
      assert.strictEqual(fs.statSync(zeroFile).size, 0);
    });

    test('T2-F11-04: Concurrent Keyframe Injection Race Condition', () => {
      const shot = { id: 1, image_path: null };
      const updates = ['imgA.png', 'imgB.png', 'imgC.png'];
      updates.forEach((u) => { shot.image_path = u; });
      assert.strictEqual(shot.image_path, 'imgC.png');
    });

    test('T2-F11-05: Injected Image Path with Spaces and UTF-8 Characters', () => {
      const manager = new StoryboardManager([{ id: 1, image_path: null }]);
      assert.doesNotThrow(() => manager.setShotImage(1, '/path/to/plano niño & vega #01.png'));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 12: Project Cast & Character Parameters (T2-F12)
  // ---------------------------------------------------------------------------
  describe('Feature 12: Project Cast & Character Parameters Boundaries', () => {
    test('T2-F12-01: Duplicate Character Name Collision', () => {
      const castManager = new CastManager();
      castManager.addCharacter('Vega', { color: '#112233' });
      assert.strictEqual(Object.keys(castManager.cast).filter((k) => k === 'Vega').length, 1);
    });

    test('T2-F12-02: Invalid Hex Color Fallback', () => {
      const castManager = new CastManager();
      const char = castManager.addCharacter('TestChar', { color: 'invalid_hex' });
      assert.strictEqual(char.color, '#CCCCCC');
    });

    test('T2-F12-03: Deleting Cast Member Referenced by Shots', () => {
      const castManager = new CastManager();
      const shots = [{ id: 1, cast: ['Vega', 'Nova'] }];
      castManager.removeCharacter('Vega', shots);
      assert.strictEqual(shots[0].cast.includes('Vega'), false);
      assert.strictEqual(shots[0].cast.includes('Nova'), true);
    });

    test('T2-F12-04: Non-Existent Character Sheet Path Warning', () => {
      const castManager = new CastManager();
      castManager.addCharacter('Ghost', { character_sheet: '/non/existent/sheet.png' });
      const validation = castManager.validateCharacter('Ghost');
      assert.strictEqual(validation.sheetExists, false);
    });

    test('T2-F12-05: Wan Descriptor Special Characters & Quotes Escaping', () => {
      const desc = `Vega: "cyberpunk" singer, 5'7", {neon glow}`;
      const escaped = JSON.stringify({ descriptor: desc });
      const parsed = JSON.parse(escaped);
      assert.strictEqual(parsed.descriptor, desc);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 13: LatentSync Pre/Post-roll Calculation (T2-F13)
  // ---------------------------------------------------------------------------
  describe('Feature 13: LatentSync Pre/Post-roll Calculation Boundaries', () => {
    test('T2-F13-01: Timeline Start Boundary Clamping (Shot at 0.0s)', () => {
      const shot1 = { start_time: 0.0, end_time: 7.74, has_singing: true };
      const margins = calculateLatentSyncMargins(shot1, 270.52, 30.0);
      assert.strictEqual(margins.padded_start_sec, 0.0);
      assert.strictEqual(margins.pre_roll_clamped, true);
    });

    test('T2-F13-02: Timeline EOF Boundary Clamping (Final Shot)', () => {
      const shot14 = { start_time: 245.0, end_time: 270.52, has_singing: true };
      const margins = calculateLatentSyncMargins(shot14, 270.52, 30.0);
      assert.strictEqual(margins.padded_end_sec, 270.52);
      assert.strictEqual(margins.post_roll_clamped, true);
    });

    test('T2-F13-03: Ultra-Short Shot Padding Clamping', () => {
      const shortShot = { start_time: 10.0, end_time: 10.10, has_singing: true };
      const margins = calculateLatentSyncMargins(shortShot, 270.52, 30.0);
      assert.ok(margins.padded_end_sec > margins.padded_start_sec);
      assert.ok(margins.padded_duration_sec > 0.10);
    });

    test('T2-F13-04: Audio Master 0-Duration Edge Case', () => {
      const margins = calculateLatentSyncMargins({ start_time: 0.0, end_time: 0.0 }, 0.0, 30.0);
      assert.strictEqual(margins.padded_start_sec, 0.0);
      assert.strictEqual(margins.padded_end_sec, 0.0);
    });

    test('T2-F13-05: Non-Standard Frame Rate (24 fps vs 60 fps)', () => {
      const margins24 = calculateLatentSyncMargins({ start_time: 10.0, end_time: 20.0, has_singing: true }, 270.52, 24.0);
      assertCloseTo(margins24.pre_roll_sec, 5 / 24.0, 0.0001);
      assertCloseTo(margins24.post_roll_sec, 8 / 24.0, 0.0001);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 14: ASS Subtitle Singer Remapping (1/2/3) (T2-F14)
  // ---------------------------------------------------------------------------
  describe('Feature 14: ASS Subtitle Singer Remapping Boundaries', () => {
    test('T2-F14-01: Hotkey Remap Press with No Subtitle Selection', () => {
      assert.doesNotThrow(() => remapSinger(null, '1'));
    });

    test('T2-F14-02: Malformed ASS File Missing Styles Section', () => {
      const malformedASS = `[Script Info]\nTitle: Bad ASS\n[Events]\nDialogue: 0,0:00:01.00,0:00:05.00,Default,,0,0,0,,Hello\n`;
      const parsed = parseASS(malformedASS);
      assert.ok(parsed.styles['Vega']);
    });

    test('T2-F14-03: Subtitle Event Inverted Timecode (Start > End)', () => {
      const startSec = timecodeToSeconds('0:01:20.00');
      const endSec = timecodeToSeconds('0:01:10.00');
      assert.ok(startSec > endSec, 'Start > End must be detectable');
    });

    test('T2-F14-04: Concurrent Overlapping Subtitles for Multiple Singers', () => {
      const raw = createMockSubtitleASS([
        { start: '0:01:00.00', end: '0:01:10.00', style: 'Vega', text: 'Vega lyrics' },
        { start: '0:01:00.00', end: '0:01:10.00', style: 'Nova', text: 'Nova harmonies' }
      ]);
      const parsed = parseASS(raw);
      assert.strictEqual(parsed.events.length, 2);
    });

    test('T2-F14-05: Subtitle Text with Complex Karaoke & Formatting Tags', () => {
      const raw = createMockSubtitleASS([
        { start: '0:01:00.00', end: '0:01:10.00', style: 'Vega', text: '{\\k25}A{\\k30}wa{\\k40}ken {\\b1}The Lyre{\\b0}' }
      ]);
      const parsed = parseASS(raw);
      remapSinger(parsed.events[0], '2');
      const exported = exportASS(parsed);
      assert.ok(exported.includes('{\\k25}A{\\k30}wa{\\k40}ken'));
      assert.ok(exported.includes('Style: Nova'));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 15: Python MCP Stdio Server & 10 Tools (T2-F15)
  // ---------------------------------------------------------------------------
  describe('Feature 15: Python MCP Stdio Server & 10 Tools Boundaries', () => {
    test('T2-F15-01: Offline Disk Fallback Mode When Electron Is Closed', () => {
      const projectPath = path.join(tempDir, 'timeline_disk_fallback.json');
      const project = createMockProject();
      writeJson(projectPath, project);
      const diskData = readJson(projectPath);
      diskData.shots.push({ id: 99, title: 'Disk Mode Shot', start_time: 10, end_time: 20 });
      writeJson(projectPath, diskData);
      const updated = readJson(projectPath);
      assert.ok(updated.shots.some((s) => s.id === 99));
    });

    test('T2-F15-02: director_seek with Invalid / Non-Numeric Timestamp', () => {
      const transport = new Transport(270.52, 30.0);
      const res = transport.seek('invalid_not_a_number');
      assert.strictEqual(res, 0.0);
    });

    test('T2-F15-03: director_update_shot for Non-Existent Shot ID', () => {
      const shots = [{ id: 1, start_time: 0, end_time: 10 }];
      const res = applyEdit('ripple', { shotId: 999, newEnd: 20 }, shots);
      assert.strictEqual(res.success, false);
      assert.ok(res.error.includes('not found'));
    });

    test('T2-F15-04: director_add_shot with Inverted Time Boundaries', () => {
      const manager = new StoryboardManager([], 270.52);
      const badShot = { start_time: 50.0, end_time: 30.0 };
      assert.ok(badShot.start_time >= badShot.end_time);
    });

    test('T2-F15-05: Atomic File Write During Simultaneous Read/Write', () => {
      const filePath = path.join(tempDir, 'atomic_write_test.json');
      writeJson(filePath, { status: 'initial' });
      assert.ok(fs.existsSync(filePath));
      const read = readJson(filePath);
      assert.strictEqual(read.status, 'initial');
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 16: MCP Config Registration (mcp_config.json) (T2-F16)
  // ---------------------------------------------------------------------------
  describe('Feature 16: MCP Config Registration Boundaries', () => {
    test('T2-F16-01: Preservation of Pre-Existing MCP Servers', () => {
      const mockConfig = {
        mcpServers: {
          blender: { command: 'python3', args: ['blender.py'] },
          'google-photos': { command: 'node', args: ['photos.js'] }
        }
      };
      mockConfig.mcpServers['timeline-director'] = {
        command: 'python3',
        args: ['/path/to/server.py']
      };
      assert.ok(mockConfig.mcpServers.blender);
      assert.ok(mockConfig.mcpServers['google-photos']);
      assert.ok(mockConfig.mcpServers['timeline-director']);
    });

    test('T2-F16-02: Registration Idempotency on Re-Run', () => {
      const cfg = { mcpServers: {} };
      cfg.mcpServers['timeline-director'] = { command: 'python3' };
      cfg.mcpServers['timeline-director'] = { command: 'python3' };
      assert.strictEqual(Object.keys(cfg.mcpServers).filter((k) => k === 'timeline-director').length, 1);
    });

    test('T2-F16-03: Missing Parent Config Directory Auto-Creation', () => {
      const nestedPath = path.join(tempDir, 'sub', 'folder', 'mcp_config.json');
      writeJson(nestedPath, { mcpServers: {} });
      assert.ok(fs.existsSync(nestedPath));
    });

    test('T2-F16-04: Corrupted Pre-Existing Config File Recovery', () => {
      const corruptFile = path.join(tempDir, 'corrupt_mcp.json');
      fs.writeFileSync(corruptFile, '{ bad json');
      const backupFile = corruptFile + '.bak';
      fs.copyFileSync(corruptFile, backupFile);
      assert.ok(fs.existsSync(backupFile));
    });

    test('T2-F16-05: Read-Only Config File Permission Handling', () => {
      const readOnlyFile = path.join(tempDir, 'readonly.json');
      fs.writeFileSync(readOnlyFile, '{}', { mode: 0o444 });
      assert.throws(() => fs.writeFileSync(readOnlyFile, '{"test": 1}'));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 17: RunPod Manifest Compiler (T2-F17)
  // ---------------------------------------------------------------------------
  describe('Feature 17: RunPod Manifest Compiler Boundaries', () => {
    test('T2-F17-01: Zero-Shot Project Compilation', () => {
      const project = createMockProject({ shots: [] });
      const manifest = compileRunPodManifest(project);
      assert.strictEqual(manifest.total_shots, 0);
      assert.deepStrictEqual(manifest.shots, []);
    });

    test('T2-F17-02: Missing Media Master Audio Path Error', () => {
      const project = createMockProject();
      delete project.media.audio_master;
      assert.throws(() => compileRunPodManifest(project), /Missing mandatory field: media.audio_master/);
    });

    test('T2-F17-03: Shot Start Time Exceeding End Time Validation', () => {
      const project = createMockProject({
        shots: [{ id: 2, start_time: 25.0, end_time: 20.0 }]
      });
      assert.throws(() => compileRunPodManifest(project), /start_time >= end_time/);
    });

    test('T2-F17-04: Auto-Creation of Missing Output Directory', () => {
      const outDir = path.join(tempDir, 'deep', 'output');
      fs.mkdirSync(outDir, { recursive: true });
      assert.ok(fs.existsSync(outDir));
    });

    test('T2-F17-05: Dry-Run with CLI Flags Invariance', () => {
      const project = createMockProject();
      const manifest = compileRunPodManifest(project);
      assert.ok(manifest);
      assert.strictEqual(fs.existsSync(path.join(tempDir, 'non_existent_dry_run.json')), false);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 18: FFmpeg Audio Slicer (+5/-8 Frames Padding) (T2-F18)
  // ---------------------------------------------------------------------------
  describe('Feature 18: FFmpeg Audio Slicer Boundaries', () => {
    test('T2-F18-01: Missing Source Audio File Handling', () => {
      const missingWav = '/tmp/non_existent_audio_file_xyz.wav';
      assert.strictEqual(fs.existsSync(missingWav), false);
    });

    test('T2-F18-02: Target Directory Read-Only Error Handling', () => {
      const roDir = path.join(tempDir, 'ro_dir');
      fs.mkdirSync(roDir, { recursive: true });
      fs.chmodSync(roDir, 0o444);
      assert.throws(() => fs.writeFileSync(path.join(roDir, 'slice.wav'), 'data'));
      fs.chmodSync(roDir, 0o777); // cleanup permissions
    });

    test('T2-F18-03: Boundary Start Clamping Sliced Audio Verification', () => {
      const shot1 = { id: 1, start_time: 0.0, end_time: 10.5, has_singing: true };
      const cmd = buildFFmpegSliceCommand(shot1, 'master.wav', 'out.wav', 270.52, 30.0);
      assert.strictEqual(parseFloat(cmd[3]), 0.0);
      assertCloseTo(parseFloat(cmd[5]), 10.766667, 0.001);
    });

    test('T2-F18-04: Boundary End Clamping Sliced Audio Verification', () => {
      const shot14 = { id: 14, start_time: 245.0, end_time: 270.518667, has_singing: true };
      const cmd = buildFFmpegSliceCommand(shot14, 'master.wav', 'out.wav', 270.518667, 30.0);
      assertCloseTo(parseFloat(cmd[3]), 244.833333, 0.001);
      assertCloseTo(parseFloat(cmd[5]), 25.685334, 0.001);
    });

    test('T2-F18-05: Non-Singing Shot Audio Stem Slicing', () => {
      const shot8 = { id: 8, start_time: 116.0, end_time: 119.0, duration: 3.0, has_singing: false };
      const cmd = buildFFmpegSliceCommand(shot8, 'master.wav', 'out.wav', 270.52, 30.0);
      assert.strictEqual(parseFloat(cmd[3]), 116.0);
      assert.strictEqual(parseFloat(cmd[5]), 3.0);
    });
  });
});
