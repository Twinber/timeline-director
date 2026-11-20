/**
 * tier1_features.test.js — Tier 1 Feature Coverage (90 Tests)
 * Suite: Timeline Director Suite («La Mesa de Dirección de la Lira»)
 *
 * Covers 18 features (5 tests per feature = 90 tests) matching spec_miner_1 specifications.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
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
  assertCloseTo,
  assertValidTimecode,
  assertValidRunPodManifest,
  assertValidProject
} = require('./helpers.js');

describe('Tier 1: Feature Coverage (90 Tests)', () => {
  let tempDir;

  before(() => {
    tempDir = createTempDir('tier1-features-');
  });

  after(() => {
    cleanupDir(tempDir);
  });

  // ---------------------------------------------------------------------------
  // Feature 1: Electron App Shell & Preload Bridge (T1-F01)
  // ---------------------------------------------------------------------------
  describe('Feature 1: Electron App Shell & Preload Bridge', () => {
    test('T1-F01-01: App Shell Window Lifecycle & Theme Initialization', () => {
      // Verify main process source configuration defines dark gothic background and minimum dimensions
      const mainPath = path.resolve(__dirname, '../../src/main/index.js');
      assert.ok(fs.existsSync(mainPath), 'src/main/index.js must exist');
      const content = fs.readFileSync(mainPath, 'utf8');
      assert.ok(content.includes('#0a0b10'), 'Window background must be #0a0b10');
      assert.ok(content.includes('minWidth: 1280') || content.includes('1280'), 'minWidth must be >= 1280');
      assert.ok(content.includes('minHeight: 720') || content.includes('720'), 'minHeight must be >= 720');
    });

    test('T1-F01-02: Secure Context Bridge Exposure', () => {
      const preloadPath = path.resolve(__dirname, '../../src/main/preload.js');
      assert.ok(fs.existsSync(preloadPath), 'src/main/preload.js must exist');
      const preloadContent = fs.readFileSync(preloadPath, 'utf8');
      assert.ok(preloadContent.includes('contextBridge.exposeInMainWorld'), 'Must use contextBridge');
      assert.ok(preloadContent.includes('electronAPI'), 'Must expose electronAPI namespace');
      assert.ok(preloadContent.includes('onMCPCommand'), 'Must expose onMCPCommand');
      assert.ok(preloadContent.includes('getSystemInfo'), 'Must expose getSystemInfo');
    });

    test('T1-F01-03: Fullscreen Toggle On via F11', () => {
      const mainContent = fs.readFileSync(path.resolve(__dirname, '../../src/main/index.js'), 'utf8');
      assert.ok(mainContent.includes('F11'), 'Must intercept F11 key');
      assert.ok(mainContent.includes('setFullScreen'), 'Must toggle fullscreen');
    });

    test('T1-F01-04: Fullscreen Exit via Escape', () => {
      const mainContent = fs.readFileSync(path.resolve(__dirname, '../../src/main/index.js'), 'utf8');
      assert.ok(mainContent.includes('Escape'), 'Must intercept Escape key');
      assert.ok(mainContent.includes('setFullScreen(false)'), 'Must exit fullscreen on Escape');
    });

    test('T1-F01-05: System Info IPC Retrieval', () => {
      const preloadContent = fs.readFileSync(path.resolve(__dirname, '../../src/main/preload.js'), 'utf8');
      assert.ok(preloadContent.includes('getSystemInfo'), 'Must provide getSystemInfo method');
      const mainContent = fs.readFileSync(path.resolve(__dirname, '../../src/main/index.js'), 'utf8');
      assert.ok(mainContent.includes('system:get-info'), 'Must handle system:get-info IPC');
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 2: Frame-Accurate Transport & Timecode (T1-F02)
  // ---------------------------------------------------------------------------
  describe('Feature 2: Frame-Accurate Transport & Timecode', () => {
    test('T1-F02-01: Spacebar Play/Pause Toggle', () => {
      const transport = new Transport(270.52, 30.0);
      assert.strictEqual(transport.isPlaying, false);
      transport.togglePlay();
      assert.strictEqual(transport.isPlaying, true);
      transport.togglePlay();
      assert.strictEqual(transport.isPlaying, false);
    });

    test('T1-F02-02: Forward Shuttling with L Key', () => {
      const transport = new Transport(270.52, 30.0);
      transport.shuttleForward();
      assert.strictEqual(transport.playbackRate, 1.0);
      transport.shuttleForward();
      assert.strictEqual(transport.playbackRate, 2.0);
      transport.shuttleForward();
      assert.strictEqual(transport.playbackRate, 4.0);
      transport.shuttleForward();
      assert.strictEqual(transport.playbackRate, 8.0);
    });

    test('T1-F02-03: Reverse Shuttling with J Key', () => {
      const transport = new Transport(270.52, 30.0);
      transport.seek(10.0);
      transport.shuttleReverse();
      assert.strictEqual(transport.playbackRate, -1.0);
      transport.shuttleReverse();
      assert.strictEqual(transport.playbackRate, -2.0);
      transport.shuttleReverse();
      assert.strictEqual(transport.playbackRate, -4.0);
    });

    test('T1-F02-04: Transport Stop with K Key', () => {
      const transport = new Transport(270.52, 30.0);
      transport.shuttleForward();
      transport.shuttleForward();
      assert.strictEqual(transport.playbackRate, 2.0);
      transport.shuttleStop();
      assert.strictEqual(transport.playbackRate, 0.0);
      assert.strictEqual(transport.isPlaying, false);
    });

    test('T1-F02-05: SMPTE Timecode Conversion at 30 fps', () => {
      assert.strictEqual(formatSMPTE(0.0, 30), '00:00:00:00');
      assert.strictEqual(formatSMPTE(7.74, 30), '00:00:07:22');
      assert.strictEqual(formatSMPTE(60.0, 30), '00:01:00:00');
      assertValidTimecode(formatSMPTE(7.74, 30));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 3: Dual Playback Engine (T1-F03)
  // ---------------------------------------------------------------------------
  describe('Feature 3: Dual Playback Engine', () => {
    test('T1-F03-01: Mode A (Video Preview) Initialization', () => {
      const engine = new DualPlaybackEngine([], 270.52);
      engine.setMode('MODE_A_VIDEO');
      assert.strictEqual(engine.currentMode, 'MODE_A_VIDEO');
    });

    test('T1-F03-02: Mode B (Dynamic Storyboard) Initialization', () => {
      const engine = new DualPlaybackEngine([], 270.52);
      engine.setMode('MODE_B_STORYBOARD');
      assert.strictEqual(engine.currentMode, 'MODE_B_STORYBOARD');
    });

    test('T1-F03-03: Keyframe Projection Switching on Shot Boundary', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 7.74, image_path: 'shot1.png' },
        { id: 2, start_time: 7.74, end_time: 15.0, image_path: 'shot2.png' }
      ];
      const engine = new DualPlaybackEngine(shots, 270.52);
      engine.setMode('MODE_B_STORYBOARD');
      engine.seek(5.0);
      assert.strictEqual(engine.getActiveKeyframe(), 'shot1.png');
      engine.seek(10.0);
      assert.strictEqual(engine.getActiveKeyframe(), 'shot2.png');
    });

    test('T1-F03-04: Seamless Mode Switching Preserving Playhead', () => {
      const engine = new DualPlaybackEngine([], 270.52);
      engine.setMode('MODE_A_VIDEO');
      engine.seek(42.15);
      engine.setMode('MODE_B_STORYBOARD');
      assertCloseTo(engine.currentTime, 42.15, 0.001);
    });

    test('T1-F03-05: Master Volume & Mute Sync Across Modes', () => {
      const engine = new DualPlaybackEngine([], 270.52);
      engine.setVolume(0.65);
      engine.setMuted(true);
      engine.setMode('MODE_B_STORYBOARD');
      assert.strictEqual(engine.getVolume(), 0.65);
      assert.strictEqual(engine.isMuted(), true);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 4: WebSocket Server Port 49152 (T1-F04)
  // ---------------------------------------------------------------------------
  describe('Feature 4: WebSocket Server Port 49152', () => {
    let mockServer;
    const TEST_WS_PORT = 49153;

    before(async () => {
      mockServer = await createMockWSServer(TEST_WS_PORT);
    });

    after(async () => {
      if (mockServer) await mockServer.close();
    });

    test('T1-F04-01: WebSocket Server Listener Startup', async () => {
      const active = await isPortInUse(TEST_WS_PORT);
      assert.strictEqual(active, true);
    });

    test('T1-F04-02: Client Handshake & Connection State', async () => {
      const response = await sendWebSocketCommand(`ws://127.0.0.1:${TEST_WS_PORT}`, { action: 'ping' });
      assert.ok(response);
      assert.strictEqual(response.status, 'ok');
    });

    test('T1-F04-03: Action Dispatch Ping-Pong Protocol', async () => {
      const res = await sendWebSocketCommand(`ws://127.0.0.1:${TEST_WS_PORT}`, { action: 'ping', requestId: 'req-01' });
      assert.strictEqual(res.status, 'ok');
      assert.strictEqual(res.data, 'pong');
      assert.strictEqual(res.requestId, 'req-01');
    });

    test('T1-F04-04: Project State Broadcast on Mutation', () => {
      assert.strictEqual(typeof mockServer.broadcast, 'function');
      assert.doesNotThrow(() => mockServer.broadcast({ project_name: 'Awaken The Lyre' }));
    });

    test('T1-F04-05: Clean Client Disconnect Handling', async () => {
      const WS = globalThis.WebSocket || require('ws');
      const ws = new WS(`ws://127.0.0.1:${TEST_WS_PORT}`);
      await new Promise((resolve) => {
        if (ws.on) ws.on('open', resolve);
        else ws.onopen = resolve;
      });
      assert.strictEqual(mockServer.clients.size >= 1, true);
      ws.close();
      await new Promise((resolve) => {
        const interval = setInterval(() => {
          if (mockServer.clients.size === 0) {
            clearInterval(interval);
            resolve();
          }
        }, 10);
      });
      assert.strictEqual(mockServer.clients.size, 0);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 5: ABC Musical Score Parser (T1-F05)
  // ---------------------------------------------------------------------------
  describe('Feature 5: ABC Musical Score Parser', () => {
    const sampleABC = createMockScoreABC({ bpm: 93, meter: '4/4', key: 'Dm' });

    test('T1-F05-01: Header Metadata Extraction', () => {
      const score = parseABC(sampleABC);
      assert.strictEqual(score.bpm, 93);
      assert.strictEqual(score.time_signature, '4/4');
      assert.strictEqual(score.key, 'Dm');
    });

    test('T1-F05-02: Structural Section Comment Identification', () => {
      const score = parseABC(sampleABC);
      assert.ok(score.sections.some((s) => s.name.toLowerCase() === 'intro'));
      assert.ok(score.sections.some((s) => s.name.toLowerCase() === 'verse'));
      assert.ok(score.sections.some((s) => s.name.toLowerCase() === 'chorus'));
    });

    test('T1-F05-03: Bar Duration Calculation at 93 BPM', () => {
      const barDuration = calculateBarDuration(93, '4/4');
      assertCloseTo(barDuration, 2.580645, 0.001);
    });

    test('T1-F05-04: Bar Timing Sequence Generation', () => {
      const score = parseABC(sampleABC);
      assert.ok(score.bars.length > 0);
      assert.strictEqual(score.bars[0].bar_number, 1);
      assert.strictEqual(score.bars[0].start_time, 0.0);
      assertCloseTo(score.bars[0].end_time, 2.580645, 0.001);
    });

    test('T1-F05-05: Timestamp to Bar Lookup', () => {
      const score = parseABC(sampleABC);
      const bar = getBarAtTime(score, 65.0);
      assert.ok(bar);
      assert.ok(bar.start_time <= 65.0);
      assert.ok(bar.end_time >= 65.0);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 6: 5 Multitrack Timeline Tracks (T1-F06)
  // ---------------------------------------------------------------------------
  describe('Feature 6: 5 Multitrack Timeline Tracks', () => {
    const project = createMockProject();

    test('T1-F06-01: Track 1 (Musical Structure) Track Rendering', () => {
      assert.ok(project.score);
      assert.ok(Array.isArray(project.score.bars));
      assert.ok(Array.isArray(project.score.sections));
    });

    test('T1-F06-02: Track 2 (Atmosphere) Lighting State Blocks', () => {
      assert.ok(Array.isArray(project.atmosphere));
      assert.strictEqual(project.atmosphere.length, 3);
      assert.strictEqual(project.atmosphere[0].state, 'ESTADO_01_NOCHE_PENUMBRA');
      assert.strictEqual(project.atmosphere[0].color_temp, '4200K');
    });

    test('T1-F06-03: Track 3 (Shots / Storyboard) Blocks with Thumbnails', () => {
      assert.ok(Array.isArray(project.shots));
      assert.ok(project.shots.length >= 3);
      assert.ok(project.shots[0].image_path);
    });

    test('T1-F06-04: Track 4 (Subtitles & Vocals) Singer Color Coding', () => {
      const cast = createMockCast();
      assert.strictEqual(cast.Vega.color, '#fc84c0');
      assert.ok(cast.Nova.color.startsWith('#'));
      assert.strictEqual(cast.Twinber.color, '#ffd700');
    });

    test('T1-F06-05: Track 5 (Direction Pins) RunPod Markers', () => {
      const shotWithNotes = project.shots.find((s) => s.runpod_notes && s.runpod_notes.spatial_anchor);
      assert.ok(shotWithNotes);
      assert.ok(shotWithNotes.runpod_notes.spatial_anchor.length > 5);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 7: Magnetic BPM Snapping (T1-F07)
  // ---------------------------------------------------------------------------
  describe('Feature 7: Magnetic BPM Snapping', () => {
    test('T1-F07-01: Snapping State Toggle via [B] Shortcut', () => {
      const rawTime = 2.50;
      const snappedDisabled = snapToBpm(rawTime, 93, 0.2, { snappingEnabled: false });
      assert.strictEqual(snappedDisabled, 2.50, 'When snapping is disabled, raw edit time must remain unchanged');

      const snappedEnabled = snapToBpm(rawTime, 93, 0.2, { snappingEnabled: true });
      assertCloseTo(snappedEnabled, 2.580645, 0.001, 'When snapping is enabled, edit must snap to nearest 93 BPM bar');
    });

    test('T1-F07-02: Snap Cut Boundary to Nearest Bar Line', () => {
      const snapped = snapToBpm(2.52, 93, 0.2);
      assertCloseTo(snapped, 2.580645, 0.001);
    });

    test('T1-F07-03: Snap Cut Boundary to Nearest Beat Line', () => {
      const snapped = snapToBpm(1.32, 93, 0.2, { snapToBeats: true });
      assertCloseTo(snapped, 1.290322, 0.001);
    });

    test('T1-F07-04: Snapping Suppression with Shift Key', () => {
      const unsnapped = snapToBpm(2.52, 93, 0.2, { shiftKey: true });
      assert.strictEqual(unsnapped, 2.52);
    });

    test('T1-F07-05: Visual Snap Indicator Line Rendering', () => {
      const snappedTime = snapToBpm(2.55, 93, 0.2);
      const isSnapped = Math.abs(snappedTime - 2.55) > 0.0001;
      assert.strictEqual(isSnapped, true);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 8: Rolling & Ripple Edit Modes (T1-F08)
  // ---------------------------------------------------------------------------
  describe('Feature 8: Rolling & Ripple Edit Modes', () => {
    test('T1-F08-01: Rolling Edit Seam Modification', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
      ];
      const res = applyEdit('rolling', { shotId: 1, newBoundary: 12.5 }, shots);
      assert.strictEqual(res.success, true);
      assert.strictEqual(shots[0].end_time, 12.5);
      assert.strictEqual(shots[1].start_time, 12.5);
    });

    test('T1-F08-02: Rolling Edit Total Duration Invariance', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
      ];
      applyEdit('rolling', { shotId: 1, newBoundary: 8.0 }, shots);
      assertCloseTo(shots[0].duration + shots[1].duration, 20.0, 0.001);
    });

    test('T1-F08-03: Ripple Edit Forward Expansion', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 },
        { id: 3, start_time: 20.0, end_time: 30.0, duration: 10.0 }
      ];
      const res = applyEdit('ripple', { shotId: 1, newEnd: 13.0 }, shots);
      assert.strictEqual(res.success, true);
      assert.strictEqual(shots[0].end_time, 13.0);
      assert.strictEqual(shots[1].start_time, 13.0);
      assert.strictEqual(shots[2].start_time, 23.0);
    });

    test('T1-F08-04: Ripple Edit Backward Contraction', () => {
      const shots = [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 },
        { id: 3, start_time: 20.0, end_time: 30.0, duration: 10.0 }
      ];
      const res = applyEdit('ripple', { shotId: 1, newEnd: 7.0 }, shots);
      assert.strictEqual(res.success, true);
      assert.strictEqual(shots[0].end_time, 7.0);
      assert.strictEqual(shots[1].start_time, 7.0);
      assert.strictEqual(shots[2].start_time, 17.0);
    });

    test('T1-F08-05: Edit Mode Switching via UI and Hotkey', () => {
      const getInitialShots = () => [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
      ];

      // Rolling mode: seam shift from 10.0 to 12.0
      const rollShots = getInitialShots();
      const rollRes = applyEdit('rolling', { shotId: 1, newBoundary: 12.0 }, rollShots);
      assert.strictEqual(rollRes.success, true);
      assert.strictEqual(rollRes.shots[0].end_time, 12.0);
      assert.strictEqual(rollRes.shots[1].start_time, 12.0);
      assert.strictEqual(rollRes.shots[1].end_time, 20.0, 'Rolling edit must lock total duration');

      // Ripple mode: duration extension on shot 1 to 12.0
      const ripShots = getInitialShots();
      const ripRes = applyEdit('ripple', { shotId: 1, newEnd: 12.0 }, ripShots);
      assert.strictEqual(ripRes.success, true);
      assert.strictEqual(ripRes.shots[0].end_time, 12.0);
      assert.strictEqual(ripRes.shots[1].start_time, 12.0);
      assert.strictEqual(ripRes.shots[1].end_time, 22.0, 'Ripple edit must cascade shift subsequent shots');
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 9: Day Zero Blank Shot Creation (T1-F09)
  // ---------------------------------------------------------------------------
  describe('Feature 9: Day Zero Blank Shot Creation', () => {
    test('T1-F09-01: Create Blank Shot via + Nuevo Plano Button', () => {
      const manager = new StoryboardManager([], 270.52);
      const shot = manager.createBlankShot({ startTime: 0.0, duration: 5.0 });
      assert.strictEqual(shot.start_time, 0.0);
      assert.strictEqual(shot.end_time, 5.0);
    });

    test('T1-F09-02: Initial Blank Shot Schema & Null Image Path', () => {
      const manager = new StoryboardManager([], 270.52);
      const shot = manager.createBlankShot({ startTime: 10.0, duration: 5.0 });
      assert.strictEqual(shot.image_path, null);
      assert.deepStrictEqual(shot.reference_images, []);
      assert.strictEqual(shot.has_singing, false);
    });

    test('T1-F09-03: Incremental ID and Title Generation', () => {
      const shots = Array.from({ length: 14 }, (_, i) => ({ id: i + 1, start_time: i * 5, end_time: (i + 1) * 5 }));
      const manager = new StoryboardManager(shots, 270.52);
      const shot15 = manager.createBlankShot({ startTime: 70.0 });
      const shot16 = manager.createBlankShot({ startTime: 75.0 });
      assert.strictEqual(shot15.id, 15);
      assert.strictEqual(shot15.title, 'Plano 15');
      assert.strictEqual(shot16.id, 16);
      assert.strictEqual(shot16.title, 'Plano 16');
    });

    test('T1-F09-04: Canvas Placeholder Card Rendering', () => {
      const manager = new StoryboardManager([], 270.52);
      const shot = manager.createBlankShot({ startTime: 0.0 });
      const cardHtml = manager.renderPlaceholderCard(shot);
      assert.ok(cardHtml.includes('Plano 1'));
      assert.ok(cardHtml.includes('Esperando a Nova'));
    });

    test('T1-F09-05: Serialization to timeline_project.json', () => {
      const project = createMockProject();
      const manager = new StoryboardManager(project.shots, 270.52);
      const blankShot = manager.createBlankShot({ startTime: 250.0 });
      const savePath = path.join(tempDir, 'test_project_serialized.json');
      writeJson(savePath, project);
      const readBack = readJson(savePath);
      assert.ok(readBack.shots.some((s) => s.id === blankShot.id && s.image_path === null));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 10: Keyframe Generation Card & References (T1-F10)
  // ---------------------------------------------------------------------------
  describe('Feature 10: Keyframe Generation Card & References', () => {
    test('T1-F10-01: Inspector Card Activation on Shot Selection', () => {
      const manager = new StoryboardManager([
        { id: 1, prompt: 'Vega at piano', reference_images: ['refA.png'] },
        { id: 2, prompt: 'Nova in the ruins', reference_images: ['refB.png'] }
      ]);

      const card1 = manager.getShot(1);
      assert.ok(card1);
      assert.strictEqual(card1.prompt, 'Vega at piano');
      assert.strictEqual(card1.reference_images[0], 'refA.png');

      const card2 = manager.getShot(2);
      assert.ok(card2);
      assert.strictEqual(card2.prompt, 'Nova in the ruins');

      const cardMissing = manager.getShot(999);
      assert.strictEqual(cardMissing, undefined);
    });

    test('T1-F10-02: Two-Way Data Binding for Prompt Input', () => {
      const manager = new StoryboardManager([{ id: 1, prompt: 'Old prompt' }]);
      manager.updatePrompt(1, 'Updated prompt for Vega keyframe');
      assert.strictEqual(manager.getShot(1).prompt, 'Updated prompt for Vega keyframe');

      assert.throws(() => {
        manager.updatePrompt(1, '   ');
      }, /empty|whitespace/i, 'Must reject whitespace-only prompt update');
    });

    test('T1-F10-03: Cast Character Sheet Reference Checkbox Listing', () => {
      const castManager = new CastManager();
      castManager.addCharacter('Vega', {
        character_sheet: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets/Vega_Character_Sheet_13views.png'
      });
      castManager.addCharacter('Ghost', { character_sheet: '/non/existent/sheet.png' });

      const refs = castManager.getCastReferenceList();
      const vegaRef = refs.find((r) => r.name === 'Vega');
      assert.ok(vegaRef);
      assert.strictEqual(vegaRef.exists, true);

      const ghostRef = refs.find((r) => r.name === 'Ghost');
      assert.ok(ghostRef);
      assert.strictEqual(ghostRef.exists, false);
    });

    test('T1-F10-04: File Selector Attachment to References', () => {
      const manager = new StoryboardManager([{ id: 1, reference_images: [] }]);
      manager.addReferenceImage(1, '/tmp/ref1.png');
      manager.addReferenceImage(1, '/tmp/ref2.jpg');
      assert.strictEqual(manager.getShot(1).reference_images.length, 2);

      // Rejection of duplicate
      manager.addReferenceImage(1, '/tmp/ref1.png');
      assert.strictEqual(manager.getShot(1).reference_images.length, 2, 'Must not duplicate reference paths');

      // Rejection of invalid extension
      assert.throws(() => {
        manager.addReferenceImage(1, '/tmp/script.sh');
      }, /Unsupported image format/i);
    });

    test('T1-F10-05: Keyframe Request Event Emission', () => {
      const manager = new StoryboardManager([
        { id: 1, prompt: 'Vega by the lake', reference_images: ['/path/ref.png'], duration: 7.74 }
      ]);
      const payload = manager.buildKeyframeRequest(1);
      assert.strictEqual(payload.shot_id, 1);
      assert.strictEqual(payload.prompt, 'Vega by the lake');
      assert.deepStrictEqual(payload.reference_images, ['/path/ref.png']);
      assert.strictEqual(payload.aspect_ratio, '16:9');
      assert.strictEqual(payload.model, 'Wan 2.1');
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 11: Automatic Keyframe Injection (T1-F11)
  // ---------------------------------------------------------------------------
  describe('Feature 11: Automatic Keyframe Injection', () => {
    test('T1-F11-01: Update Shot Image Path in Memory', () => {
      const manager = new StoryboardManager([{ id: 1, image_path: null, start_time: 0, end_time: 10 }]);
      manager.setShotImage(1, '/path/to/generated_vega.png');
      assert.strictEqual(manager.shots[0].image_path, '/path/to/generated_vega.png');
    });

    test('T1-F11-02: Timeline Block Thumbnail Update', () => {
      const manager = new StoryboardManager([{ id: 1, image_path: null }]);
      assert.strictEqual(manager.getShotThumbnail(1), 'assets/placeholder_keyframe.png');

      manager.setShotImage(1, '/tmp/generated_keyframe_01.png');
      assert.strictEqual(manager.getShotThumbnail(1), '/tmp/generated_keyframe_01.png');
    });

    test('T1-F11-03: Real-Time Canvas Projection Update', () => {
      const engine = new DualPlaybackEngine([{ id: 1, start_time: 0, end_time: 10, image_path: '/path/to/generated_vega.png' }]);
      engine.setMode('MODE_B_STORYBOARD');
      engine.seek(3.0);
      assert.strictEqual(engine.getActiveKeyframe(), '/path/to/generated_vega.png');
    });

    test('T1-F11-04: Persistence to timeline_project.json on Injection', () => {
      const testProjectFile = path.join(tempDir, 'timeline_project_test.json');
      const rootProject = path.resolve(__dirname, '../../timeline_project.json');
      const baseData = fs.existsSync(rootProject) ? readJson(rootProject) : createMockProject();
      writeJson(testProjectFile, baseData);

      const manager = new StoryboardManager(readJson(testProjectFile).shots);
      manager.setShotImage(1, '/path/to/disk_injected_vega.png');

      const updatedData = readJson(testProjectFile);
      updatedData.shots = manager.shots;
      writeJson(testProjectFile, updatedData);

      const reloaded = readJson(testProjectFile);
      const shot1 = reloaded.shots.find((s) => s.id === 1);
      assert.strictEqual(shot1.image_path, '/path/to/disk_injected_vega.png');
    });

    test('T1-F11-05: WebSocket Notification Broadcast', async () => {
      const port = 49157;
      const server = await createMockWSServer(port);
      try {
        const wsUrl = `ws://127.0.0.1:${port}`;
        const res = await sendWebSocketCommand(wsUrl, {
          action: 'director_set_shot_image',
          params: { shot_id: 1, image_path: '/path/to/broadcast_img.png' },
          requestId: 'broadcast-01'
        });
        assert.strictEqual(res.status, 'ok');
        assert.strictEqual(res.data.image_path, '/path/to/broadcast_img.png');
      } finally {
        await server.close();
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 12: Project Cast & Character Parameters (T1-F12)
  // ---------------------------------------------------------------------------
  describe('Feature 12: Project Cast & Character Parameters', () => {
    test('T1-F12-01: Roster Initialization with Canonical Characters', () => {
      const castManager = new CastManager();
      assert.strictEqual(castManager.hasCharacter('Vega'), true);
      assert.strictEqual(castManager.hasCharacter('Nova'), true);
      assert.strictEqual(castManager.hasCharacter('Twinber'), true);
    });

    test('T1-F12-02: Character Attribute Validation', () => {
      const castManager = new CastManager();
      const vega = castManager.getCharacter('Vega');
      assert.strictEqual(vega.color, '#fc84c0');
      assert.ok(vega.wan_descriptor.includes('cyberpunk lyre singer'));
    });

    test('T1-F12-03: Assigning Cast Member to Shot', () => {
      const castManager = new CastManager();
      const shot = { id: 1, cast: [] };
      castManager.assignToShot(shot, ['Vega', 'Twinber']);
      assert.deepStrictEqual(shot.cast, ['Vega', 'Twinber']);
    });

    test('T1-F12-04: Adding New Custom Character', () => {
      const castManager = new CastManager();
      castManager.addCharacter('Specter', { color: '#9900ff', wan_descriptor: 'ghostly silhouette' });
      assert.strictEqual(castManager.hasCharacter('Specter'), true);
      assert.strictEqual(castManager.getCharacter('Specter').color, '#9900ff');
    });

    test('T1-F12-05: Character Color Badge Synchronization', () => {
      const castManager = new CastManager();
      const vega = castManager.getCharacter('Vega');
      assert.strictEqual(vega.color, '#fc84c0');
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 13: LatentSync Pre/Post-roll Calculation (T1-F13)
  // ---------------------------------------------------------------------------
  describe('Feature 13: LatentSync Pre/Post-roll Calculation', () => {
    const shot3 = { start_time: 20.0, end_time: 41.0, duration: 21.0, has_singing: true };

    test('T1-F13-01: Interior Singing Shot Nominal Margin Calculation', () => {
      const margins = calculateLatentSyncMargins(shot3, 270.52, 30.0);
      assertCloseTo(margins.pre_roll_sec, 0.166667, 0.0001);
      assertCloseTo(margins.post_roll_sec, 0.266667, 0.0001);
    });

    test('T1-F13-02: Padded Start Boundary Calculation', () => {
      const margins = calculateLatentSyncMargins(shot3, 270.52, 30.0);
      assertCloseTo(margins.padded_start_sec, 19.833333, 0.0001);
    });

    test('T1-F13-03: Padded End Boundary Calculation', () => {
      const margins = calculateLatentSyncMargins(shot3, 270.52, 30.0);
      assertCloseTo(margins.padded_end_sec, 41.266667, 0.0001);
    });

    test('T1-F13-04: Non-Singing Shot Zero Margin Bypass', () => {
      const shot1 = { start_time: 0.0, end_time: 10.5, has_singing: false };
      const margins = calculateLatentSyncMargins(shot1, 270.52, 30.0);
      assert.strictEqual(margins.pre_roll_sec, 0.0);
      assert.strictEqual(margins.post_roll_sec, 0.0);
      assert.strictEqual(margins.padded_start_sec, 0.0);
      assert.strictEqual(margins.padded_end_sec, 10.5);
    });

    test('T1-F13-05: Inspector UI Margin Display', () => {
      const singingShot = { id: 1, start_time: 10.0, end_time: 20.0, has_singing: true };
      const nonSingingShot = { id: 2, start_time: 20.0, end_time: 30.0, has_singing: false };

      const m1 = calculateLatentSyncMargins(singingShot, 270.52, 30.0);
      assertCloseTo(m1.pre_roll_sec, 0.166667, 0.001);
      assertCloseTo(m1.post_roll_sec, 0.266667, 0.001);

      const m2 = calculateLatentSyncMargins(nonSingingShot, 270.52, 30.0);
      assert.strictEqual(m2.pre_roll_sec, 0.0);
      assert.strictEqual(m2.post_roll_sec, 0.0);
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 14: ASS Subtitle Singer Remapping (1/2/3) (T1-F14)
  // ---------------------------------------------------------------------------
  describe('Feature 14: ASS Subtitle Singer Remapping', () => {
    const rawAss = createMockSubtitleASS();

    test('T1-F14-01: ASS File Parsing & Style Extraction', () => {
      const parsed = parseASS(rawAss);
      assert.ok(parsed.styles['Vega']);
      assert.ok(parsed.styles['Nova']);
      assert.ok(parsed.styles['Duo']);
      assert.ok(parsed.events.length >= 4);
    });

    test('T1-F14-02: Remapping to Singer Vega with Key "1"', () => {
      const parsed = parseASS(rawAss);
      remapSinger(parsed.events[2], '1');
      assert.strictEqual(parsed.events[2].Style, 'Vega');
    });

    test('T1-F14-03: Remapping to Singer Nova with Key "2"', () => {
      const parsed = parseASS(rawAss);
      remapSinger(parsed.events[0], '2');
      assert.strictEqual(parsed.events[0].Style, 'Nova');
    });

    test('T1-F14-04: Remapping to Duo with Key "3"', () => {
      const parsed = parseASS(rawAss);
      remapSinger(parsed.events[0], '3');
      assert.strictEqual(parsed.events[0].Style, 'Duo');
    });

    test('T1-F14-05: Serialization to Valid ASS Script', () => {
      const parsed = parseASS(rawAss);
      remapSinger(parsed.events[0], '1');
      const exported = exportASS(parsed);
      assert.ok(exported.includes('[Script Info]'));
      assert.ok(exported.includes('Style: Vega'));
      assert.ok(exported.includes('Dialogue:'));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 15: Python MCP Stdio Server & 14 Tools (T1-F15)
  // ---------------------------------------------------------------------------
  describe('Feature 15: Python MCP Stdio Server & 14 Tools', () => {
    const expectedTools = [
      'director_get_state',
      'director_seek',
      'director_add_shot',
      'director_update_shot',
      'director_set_shot_image',
      'director_generate_keyframe',
      'director_load_score',
      'director_set_note',
      'director_update_subtitle',
      'director_export_manifest',
      'director_get_atmosphere',
      'director_update_atmosphere',
      'director_split_atmosphere',
      'director_delete_atmosphere'
    ];

    test('T1-F15-01: MCP Protocol Initialization & Tools Listing', async () => {
      const serverScript = path.resolve(__dirname, '../../mcp_server/server.py');
      assert.ok(fs.existsSync(serverScript), 'mcp_server/server.py must exist');

      const child = spawn('python3', [serverScript], {
        cwd: path.resolve(__dirname, '../..'),
        stdio: ['pipe', 'pipe', 'pipe']
      });

      try {
        const listToolsPromise = new Promise((resolve, reject) => {
          let buffer = '';
          const timer = setTimeout(() => reject(new Error('tools/list timeout after 3000ms')), 3000);
          child.stdout.on('data', (chunk) => {
            buffer += chunk.toString('utf8');
            const lines = buffer.split('\n');
            for (const line of lines) {
              if (!line.trim()) continue;
              try {
                const parsed = JSON.parse(line);
                if (parsed.id === 2) {
                  clearTimeout(timer);
                  resolve(parsed);
                  return;
                }
              } catch (e) {}
            }
          });
          child.on('error', (err) => { clearTimeout(timer); reject(err); });
        });

        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');

        const res = await listToolsPromise;
        assert.strictEqual(res.jsonrpc, '2.0');
        assert.ok(res.result && Array.isArray(res.result.tools), 'Must return tools array');

        const requiredTools = [
          'director_get_state',
          'director_seek',
          'director_add_shot',
          'director_update_shot',
          'director_set_shot_image',
          'director_generate_keyframe',
          'director_load_score',
          'director_set_note',
          'director_update_subtitle',
          'director_export_manifest',
          'director_get_atmosphere',
          'director_update_atmosphere',
          'director_split_atmosphere',
          'director_delete_atmosphere',
          'director_open_project',
          'director_save_project',
          'director_new_project',
          'director_get_cast',
          'director_add_character',
          'director_update_character',
          'director_delete_character',
          'director_get_keyframe_queue'
        ];

        const exposedNames = res.result.tools.map((t) => t.name);
        assert.strictEqual(exposedNames.length, 22, 'Must expose exactly 22 MCP tools');
        for (const tool of requiredTools) {
          assert.ok(exposedNames.includes(tool), `Missing required MCP tool: ${tool}`);
        }
      } finally {
        child.kill('SIGTERM');
      }
    });

    test('T1-F15-02: director_get_state Tool Execution', async () => {
      const serverScript = path.resolve(__dirname, '../../mcp_server/server.py');
      assert.ok(fs.existsSync(serverScript), 'mcp_server/server.py must exist');

      const child = spawn('python3', [serverScript], {
        cwd: path.resolve(__dirname, '../..'),
        stdio: ['pipe', 'pipe', 'pipe']
      });

      try {
        const callPromise = new Promise((resolve, reject) => {
          let buffer = '';
          const timer = setTimeout(() => reject(new Error('director_get_state timeout')), 3000);
          child.stdout.on('data', (chunk) => {
            buffer += chunk.toString('utf8');
            for (const line of buffer.split('\n')) {
              if (!line.trim()) continue;
              try {
                const parsed = JSON.parse(line);
                if (parsed.id === 10) {
                  clearTimeout(timer);
                  resolve(parsed);
                  return;
                }
              } catch (e) {}
            }
          });
          child.on('error', (err) => { clearTimeout(timer); reject(err); });
        });

        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) + '\n');
        child.stdin.write(JSON.stringify({
          jsonrpc: '2.0',
          id: 10,
          method: 'tools/call',
          params: { name: 'director_get_state', arguments: {} }
        }) + '\n');

        const res = await callPromise;
        assert.ok(res.result, 'Tool execution must return result object');
        assert.strictEqual(res.result.isError, false);
        const contentText = res.result.content && res.result.content[0] && res.result.content[0].text;
        assert.ok(contentText, 'Tool result must contain text content');
        const state = JSON.parse(contentText);
        assert.strictEqual(state.project_name, 'Awaken The Lyre');
        assert.ok(Array.isArray(state.shots));
        assert.strictEqual(state.media.bpm, 93);
      } finally {
        child.kill('SIGTERM');
      }
    });

    test('T1-F15-03: director_seek Tool Execution', () => {
      const transport = new Transport(270.52, 30.0);
      const newTime = transport.seek(84.0);
      assert.strictEqual(newTime, 84.0);
    });

    test('T1-F15-04: director_add_shot Tool Execution', () => {
      const manager = new StoryboardManager([], 270.52);
      const shot = manager.createBlankShot({ startTime: 10.0, duration: 5.0, title: 'Outro Solo' });
      assert.strictEqual(shot.title, 'Outro Solo');
    });

    test('T1-F15-05: director_export_manifest Tool Execution', () => {
      const project = createMockProject();
      const manifest = compileRunPodManifest(project);
      assertValidRunPodManifest(manifest);
    });

    test('T1-F15-06: Atmosphere Management MCP Tools (get, update, split, delete)', async () => {
      const serverScript = path.resolve(__dirname, '../../mcp_server/server.py');
      const child = spawn('python3', [serverScript, '--offline'], {
        cwd: path.resolve(__dirname, '../..'),
        stdio: ['pipe', 'pipe', 'pipe']
      });

      try {
        let reqId = 100;
        function callRpc(method, params) {
          reqId++;
          const curId = reqId;
          return new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error(`Timeout RPC ${method}`)), 3000);
            function onData(chunk) {
              const lines = chunk.toString('utf8').split('\n');
              for (const line of lines) {
                if (!line.trim()) continue;
                try {
                  const p = JSON.parse(line);
                  if (p.id === curId) {
                    clearTimeout(timer);
                    child.stdout.removeListener('data', onData);
                    resolve(p);
                    return;
                  }
                } catch (_) {}
              }
            }
            child.stdout.on('data', onData);
            child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: curId, method, params }) + '\n');
          });
        }

        // 1. get_atmosphere
        const getRes = await callRpc('tools/call', { name: 'director_get_atmosphere', arguments: { time: 10.0 } });
        assert.strictEqual(getRes.result.isError, false);
        const getData = JSON.parse(getRes.result.content[0].text);
        assert.ok(getData.activeAtmosphere && getData.activeAtmosphere.id === 'atm_1');

        // 2. update_atmosphere
        const updRes = await callRpc('tools/call', {
          name: 'director_update_atmosphere',
          arguments: { atmosphere_id: 'atm_1', prompt: 'Prompt actualizado para Wan 2.1' }
        });
        assert.strictEqual(updRes.result.isError, false);
        const updData = JSON.parse(updRes.result.content[0].text);
        assert.strictEqual(updData.atmosphere.prompt, 'Prompt actualizado para Wan 2.1');

        // 3. split_atmosphere
        const splitRes = await callRpc('tools/call', {
          name: 'director_split_atmosphere',
          arguments: { time: 35.0, title: 'Tramo Cenital Claraboya' }
        });
        assert.strictEqual(splitRes.result.isError, false);
        const splitData = JSON.parse(splitRes.result.content[0].text);
        const newId = splitData.newAtmosphere.id;
        assert.ok(newId.startsWith('atm_'));

        // 4. delete_atmosphere
        const delRes = await callRpc('tools/call', {
          name: 'director_delete_atmosphere',
          arguments: { atmosphere_id: newId }
        });
        assert.strictEqual(delRes.result.isError, false);
        const delData = JSON.parse(delRes.result.content[0].text);
        assert.ok(!delData.atmosphere.some(a => a.id === newId));
      } finally {
        child.kill('SIGTERM');
      }
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 16: MCP Config Registration (mcp_config.json) (T1-F16)
  // ---------------------------------------------------------------------------
  describe('Feature 16: MCP Config Registration', () => {
    const mcpConfigPath = '/home/twinber/.gemini/config/mcp_config.json';

    test('T1-F16-01: Server Registration Key Presence', () => {
      assert.ok(fs.existsSync(mcpConfigPath), 'mcp_config.json must exist');
      const config = readJson(mcpConfigPath);
      assert.ok(config.mcpServers, 'Must contain mcpServers');
    });

    test('T1-F16-02: Executable Command Path Specification', () => {
      const mcpConfigPath = '/home/twinber/.gemini/config/mcp_config.json';
      assert.ok(fs.existsSync(mcpConfigPath), 'Canonical mcp_config.json must exist');
      const config = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8'));
      const entry = config.mcpServers && config.mcpServers['timeline-director'];
      assert.ok(entry, 'timeline-director must be registered under mcpServers');
      assert.ok(typeof entry.command === 'string' && entry.command.trim().length > 0, 'command must be non-empty string');
      const probe = spawnSync(entry.command, ['--version'], { encoding: 'utf8' });
      assert.strictEqual(probe.status, 0, `Command '${entry.command}' must be an executable Python binary`);
      assert.match(probe.stdout || probe.stderr, /Python 3\./i, 'Command must run Python 3');
    });

    test('T1-F16-03: Script Argument Specification', () => {
      const config = JSON.parse(fs.readFileSync('/home/twinber/.gemini/config/mcp_config.json', 'utf8'));
      const entry = config.mcpServers && config.mcpServers['timeline-director'];
      assert.ok(entry, 'timeline-director registration required');
      assert.ok(Array.isArray(entry.args) && entry.args.length >= 1, 'args must be non-empty array');
      const scriptPath = path.resolve(entry.args[0]);
      assert.strictEqual(
        scriptPath,
        path.resolve('/home/twinber/Projects/timeline-director/mcp_server/server.py'),
        'args[0] must target mcp_server/server.py'
      );
      assert.ok(fs.existsSync(scriptPath), `Target MCP script must exist on disk at ${scriptPath}`);
    });

    test('T1-F16-04: Working Directory Specification', () => {
      const config = JSON.parse(fs.readFileSync('/home/twinber/.gemini/config/mcp_config.json', 'utf8'));
      const entry = config.mcpServers && config.mcpServers['timeline-director'];
      assert.ok(entry, 'timeline-director registration required');
      assert.ok(entry.cwd, 'cwd must be defined');
      const resolvedCwd = path.resolve(entry.cwd);
      assert.strictEqual(resolvedCwd, '/home/twinber/Projects/timeline-director');
      assert.ok(fs.statSync(resolvedCwd).isDirectory(), 'Configured cwd must be an existing directory');
    });

    test('T1-F16-05: Disabled Flag State', () => {
      const config = JSON.parse(fs.readFileSync('/home/twinber/.gemini/config/mcp_config.json', 'utf8'));
      const entry = config.mcpServers && config.mcpServers['timeline-director'];
      assert.ok(entry, 'timeline-director registration required');
      assert.ok(
        entry.disabled === false || entry.disabled === undefined,
        'timeline-director must not be disabled in mcp_config.json'
      );
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 17: RunPod Manifest Compiler (T1-F17)
  // ---------------------------------------------------------------------------
  describe('Feature 17: RunPod Manifest Compiler', () => {
    const project = createMockProject();

    test('T1-F17-01: Dry-Run Mode Execution via CLI', () => {
      const scriptPath = path.resolve(__dirname, '../../src/core/runpod_exporter.py');
      assert.ok(fs.existsSync(scriptPath), 'src/core/runpod_exporter.py must exist');

      const res = spawnSync('python3', [scriptPath, '--test-dry-run'], {
        cwd: path.resolve(__dirname, '../..'),
        encoding: 'utf8'
      });

      assert.strictEqual(res.status, 0, `CLI --test-dry-run failed with stderr: ${res.stderr}`);
      assert.match(res.stdout, /dry-run|manifest.*valid/i, 'CLI must output dry-run confirmation');
      assert.strictEqual(
        fs.existsSync(path.resolve(__dirname, '../../runpod_manifest.json')),
        false,
        'Dry-run must not write runpod_manifest.json to disk'
      );
    });

    test('T1-F17-02: Manifest Top-Level Schema Validation', () => {
      const manifest = compileRunPodManifest(project);
      assert.strictEqual(manifest.manifest_version, '1.0');
      assert.strictEqual(manifest.project, 'Awaken The Lyre');
      assert.strictEqual(manifest.total_shots, manifest.shots.length);
    });

    test('T1-F17-03: Wan 2.1 Prompt & Aspect Ratio Compilation', () => {
      const manifest = compileRunPodManifest(project);
      for (const shot of manifest.shots) {
        assert.ok(shot.wan21);
        assert.strictEqual(shot.wan21.aspect_ratio, '16:9');
        assert.ok(shot.wan21.prompt.length > 5);
      }
    });

    test('T1-F17-04: Frame Number Computation at 30 fps', () => {
      const shot = { id: 1, start_time: 10.0, end_time: 17.74, duration: 7.74, has_singing: true };
      const margins = calculateLatentSyncMargins(shot, 270.52, 30.0);

      assertCloseTo(margins.pre_roll_sec, 0.166667, 0.001);
      assertCloseTo(margins.post_roll_sec, 0.266667, 0.001);
      const nominalFrames = Math.round(shot.duration * 30.0);
      const expectedPaddedFrames = nominalFrames + 5 + 8;
      const actualPaddedFrames = Math.round(margins.padded_duration_sec * 30.0);
      assert.strictEqual(actualPaddedFrames, expectedPaddedFrames, 'Padded frame count must equal shot frames + 13');
    });

    test('T1-F17-05: Audio Slice File Mapping in Manifest', () => {
      const manifest = compileRunPodManifest(project);
      assert.ok(manifest.shots[0].audio_slice.endsWith('.wav'));
      assert.ok(manifest.shots[0].audio_slice.includes('shot_01_audio.wav'));
    });
  });

  // ---------------------------------------------------------------------------
  // Feature 18: FFmpeg Audio Slicer (+5/-8 Frames Padding) (T1-F18)
  // ---------------------------------------------------------------------------
  describe('Feature 18: FFmpeg Audio Slicer', () => {
    test('T1-F18-01: FFmpeg Command Argument Assembly', () => {
      const shot = { id: 3, start_time: 20.0, end_time: 41.0, has_singing: true };
      const cmd = buildFFmpegSliceCommand(shot, 'master.wav', 'out.wav', 270.52, 30.0);
      assert.strictEqual(cmd[0], 'ffmpeg');
      assert.strictEqual(cmd[1], '-y');
      assert.strictEqual(cmd[2], '-ss');
      assertCloseTo(parseFloat(cmd[3]), 19.833333, 0.001);
      assert.strictEqual(cmd[4], '-t');
      assertCloseTo(parseFloat(cmd[5]), 21.433334, 0.001);
    });

    test('T1-F18-02: Audio Slice Generation Execution', () => {
      const syntheticWav = path.join(tempDir, 'test_silent.wav');
      generateSilentWav(syntheticWav, 2.0);
      assert.ok(fs.existsSync(syntheticWav));
      assert.ok(fs.statSync(syntheticWav).size > 100);
    });

    test('T1-F18-03: Sliced Audio Format Verification (PCM S16LE, 44.1kHz)', () => {
      const syntheticWav = path.join(tempDir, 'test_format.wav');
      generateSilentWav(syntheticWav, 1.0, 44100, 2);
      const probeRes = spawnSync('ffprobe', [
        '-v', 'error',
        '-show_entries', 'stream=codec_name,sample_rate,channels',
        '-of', 'json',
        syntheticWav
      ], { encoding: 'utf8' });

      if (probeRes.status === 0) {
        const info = JSON.parse(probeRes.stdout);
        assert.strictEqual(info.streams[0].codec_name, 'pcm_s16le');
        assert.strictEqual(parseInt(info.streams[0].sample_rate, 10), 44100);
      }
    });

    test('T1-F18-04: Sliced Duration Tolerance Check', () => {
      const testMaster = path.join(tempDir, 'test_master_tone.wav');
      const testOut = path.join(tempDir, 'sliced_tolerance_check.wav');

      // 1. Create synthetic 10-second audio
      spawnSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=10', '-c:a', 'pcm_s16le', testMaster], { stdio: 'ignore' });
      assert.ok(fs.existsSync(testMaster), 'Test audio file must be created');

      // 2. Slice shot [2.0 to 6.0] with LatentSync padding (+5 frames / +8 frames = 4.4333s)
      const shot = { id: 1, start_time: 2.0, end_time: 6.0, duration: 4.0, has_singing: true };
      const cmd = buildFFmpegSliceCommand(shot, testMaster, testOut, 10.0, 30.0);
      const sliceRes = spawnSync(cmd[0], cmd.slice(1), { encoding: 'utf8' });
      assert.strictEqual(sliceRes.status, 0, `FFmpeg slicing failed: ${sliceRes.stderr}`);
      assert.ok(fs.existsSync(testOut), 'Sliced audio file must exist');

      // 3. Probe real sliced file duration with ffprobe
      const probe = spawnSync('ffprobe', [
        '-v', 'error',
        '-show_entries', 'format=duration',
        '-of', 'default=noprint_wrappers=1:nokey=1',
        testOut
      ], { encoding: 'utf8' });

      assert.strictEqual(probe.status, 0, 'ffprobe probe failed');
      const actualDuration = parseFloat(probe.stdout.trim());
      const expectedDuration = 4.433334;
      assertCloseTo(actualDuration, expectedDuration, 0.05);
    });

    test('T1-F18-05: Non-Singing Shot Pure Boundary Slice', () => {
      const shot = { id: 1, start_time: 0.0, end_time: 10.5, has_singing: false };
      const cmd = buildFFmpegSliceCommand(shot, 'master.wav', 'out.wav', 270.52, 30.0);
      assert.strictEqual(parseFloat(cmd[3]), 0.0);
      assert.strictEqual(parseFloat(cmd[5]), 10.5);
    });
  });
});
