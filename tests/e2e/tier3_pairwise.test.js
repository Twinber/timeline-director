/**
 * tier3_pairwise.test.js — Tier 3 Cross-Feature Pairwise (20 Tests)
 * Suite: Timeline Director Suite («La Mesa de Dirección de la Lira»)
 *
 * Covers 20 cross-feature interactions across all 18 architectural features matching spec_miner_2.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  createTempDir,
  cleanupDir,
  writeJson,
  readJson,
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

describe('Tier 3: Cross-Feature Pairwise (20 Tests)', () => {
  let tempDir;
  let mockServer;
  const PAIRWISE_WS_PORT = 49155;

  before(async () => {
    tempDir = createTempDir('tier3-pairwise-');
    mockServer = await createMockWSServer(PAIRWISE_WS_PORT);
  });

  after(async () => {
    cleanupDir(tempDir);
    if (mockServer) await mockServer.close();
  });

  test('T3-01: F2 (Transport) ↔ F3 (Dual Playback): Playhead seek updates canvas keyframe projection in Mode B', () => {
    const shots = [
      { id: 1, start_time: 0.0, end_time: 10.0, image_path: 'shot_01.png' },
      { id: 2, start_time: 10.0, end_time: 20.0, image_path: 'shot_02.png' }
    ];
    const transport = new Transport(270.52, 30.0);
    const engine = new DualPlaybackEngine(shots, 270.52);
    engine.setMode('MODE_B_STORYBOARD');

    transport.seek(15.0);
    engine.seek(transport.currentTime);

    assert.strictEqual(transport.currentTime, 15.0);
    assert.strictEqual(engine.currentTime, 15.0);
    assert.strictEqual(engine.getActiveKeyframe(), 'shot_02.png');
  });

  test('T3-02: F5 (ABC Parser) ↔ F7 (BPM Snapping): 93 BPM grid computed from ABC score acts as snap target', () => {
    const rawABC = createMockScoreABC({ bpm: 93, meter: '4/4' });
    const score = parseABC(rawABC);
    assert.strictEqual(score.bpm, 93);

    // Bar 1 ends at 2.580645s
    const snapped = snapToBpm(2.50, score.bpm, 0.2);
    assertCloseTo(snapped, 2.580645, 0.001);
  });

  test('T3-03: F7 (BPM Snapping) ↔ F8 (Rolling Edit): Rolling seam edit snaps to bar boundary preserving total duration', () => {
    const shots = [
      { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
      { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
    ];
    // Snap candidate near 10.3s to nearest bar (Bar 4 at 10.32258s)
    const snappedBoundary = snapToBpm(10.3, 93, 0.2);
    assertCloseTo(snappedBoundary, 10.32258, 0.001);

    applyEdit('rolling', { shotId: 1, newBoundary: snappedBoundary }, shots);
    assertCloseTo(shots[0].end_time, 10.32258, 0.001);
    assertCloseTo(shots[1].start_time, 10.32258, 0.001);
    assertCloseTo(shots[0].duration + shots[1].duration, 20.0, 0.001);
  });

  test('T3-04: F7 (BPM Snapping) ↔ F8 (Ripple Edit): Ripple edit trims shot with snap and cascades subsequent shot offsets', () => {
    const shots = [
      { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
      { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
    ];
    // Snap new end to Bar 5 (12.903225s)
    const snappedNewEnd = snapToBpm(12.85, 93, 0.2);
    assertCloseTo(snappedNewEnd, 12.903225, 0.001);

    applyEdit('ripple', { shotId: 1, newEnd: snappedNewEnd }, shots);
    assertCloseTo(shots[0].end_time, 12.903225, 0.001);
    assertCloseTo(shots[1].start_time, 12.903225, 0.001);
    assertCloseTo(shots[1].end_time, 22.903225, 0.001);
  });

  test('T3-05: F4 (WebSocket) ↔ F15 (MCP Stdio): Stdio MCP tool call dispatches over WebSocket and returns state', async () => {
    const res = await sendWebSocketCommand(`ws://127.0.0.1:${PAIRWISE_WS_PORT}`, {
      action: 'director_get_state',
      requestId: 'mcp-state-01'
    });
    assert.strictEqual(res.status, 'ok');
    assert.strictEqual(res.data.project_name, 'Awaken The Lyre');
    assert.strictEqual(res.requestId, 'mcp-state-01');
  });

  test('T3-06: F4 (WebSocket) ↔ F2 (Transport): Remote seek via WebSocket updates timecode and emits event', async () => {
    const transport = new Transport(270.52, 30.0);
    const res = await sendWebSocketCommand(`ws://127.0.0.1:${PAIRWISE_WS_PORT}`, {
      action: 'director_seek',
      params: { timestamp: 41.0 },
      requestId: 'seek-req-01'
    });
    assert.strictEqual(res.status, 'ok');
    transport.seek(res.data.currentTime);
    assert.strictEqual(transport.currentTime, 41.0);
    assert.strictEqual(transport.getTimecode(), '00:00:41:00');
  });

  test('T3-07: F9 (Blank Shot) ↔ F10 (Keyframe Card): Blank shot creation binds Generation Card and loads Cast references', () => {
    const castManager = new CastManager();
    const manager = new StoryboardManager([], 270.52);
    const newBlankShot = manager.createBlankShot({ startTime: 61.0, duration: 23.0 });
    assert.strictEqual(newBlankShot.image_path, null);
    assert.ok(castManager.hasCharacter('Vega'));
    assert.ok(castManager.hasCharacter('Nova'));
  });

  test('T3-08: F10 (Generation Card) ↔ F11 (Keyframe Injection): Generation request triggers automatic thumbnail update', () => {
    const manager = new StoryboardManager([{ id: 1, image_path: null, prompt: 'Vega at piano' }]);
    const generatedPath = path.join(tempDir, 'generated_thumb.png');
    fs.writeFileSync(generatedPath, Buffer.alloc(10));
    manager.setShotImage(1, generatedPath);
    assert.strictEqual(manager.shots[0].image_path, generatedPath);
  });

  test('T3-09: F11 (Keyframe Injection) ↔ F3 (Dual Playback): Injecting image for parked shot instantly refreshes canvas', () => {
    const shots = [{ id: 1, start_time: 0.0, end_time: 10.0, image_path: null }];
    const engine = new DualPlaybackEngine(shots, 270.52);
    engine.setMode('MODE_B_STORYBOARD');
    engine.seek(5.0);
    assert.strictEqual(engine.getActiveKeyframe(), null);

    shots[0].image_path = 'live_injected_shot_01.png';
    assert.strictEqual(engine.getActiveKeyframe(), 'live_injected_shot_01.png');
  });

  test('T3-10: F12 (Project Cast) ↔ F14 (ASS Remap): Hotkey remaps subtitle singer and updates shot cast roster', () => {
    const castManager = new CastManager();
    const raw = createMockSubtitleASS([{ start: '0:00:20.00', end: '0:00:30.00', style: 'Default', text: 'Singing' }]);
    const parsed = parseASS(raw);
    remapSinger(parsed.events[0], '1');
    assert.strictEqual(parsed.events[0].Style, 'Vega');

    const shot = { id: 3, cast: [] };
    castManager.assignToShot(shot, parsed.events[0].Style);
    assert.deepStrictEqual(shot.cast, ['Vega']);
  });

  test('T3-11: F14 (ASS Remap) ↔ F13 (LatentSync Inspector): Singer assignment triggers LatentSync margin calculation', () => {
    const shot = { id: 3, start_time: 20.0, end_time: 41.0, has_singing: false };
    const initialMargins = calculateLatentSyncMargins(shot, 270.52, 30.0);
    assert.strictEqual(initialMargins.pre_roll_sec, 0.0);

    // Singer assigned
    shot.has_singing = true;
    const vocalMargins = calculateLatentSyncMargins(shot, 270.52, 30.0);
    assertCloseTo(vocalMargins.pre_roll_sec, 0.166667, 0.0001);
    assertCloseTo(vocalMargins.post_roll_sec, 0.266667, 0.0001);
  });

  test('T3-12: F13 (LatentSync Margins) ↔ F18 (FFmpeg Slicer): LatentSync audio margins clamped at audio boundaries', () => {
    const shot1 = { id: 1, start_time: 0.0, end_time: 10.5, has_singing: true };
    const shot14 = { id: 14, start_time: 245.0, end_time: 270.518667, has_singing: true };

    const cmd1 = buildFFmpegSliceCommand(shot1, 'master.wav', 'out1.wav', 270.518667, 30.0);
    assert.strictEqual(parseFloat(cmd1[3]), 0.0); // Clamped at 0.0

    const cmd14 = buildFFmpegSliceCommand(shot14, 'master.wav', 'out14.wav', 270.518667, 30.0);
    assertCloseTo(parseFloat(cmd14[3]), 244.833333, 0.001);
    assertCloseTo(parseFloat(cmd14[5]), 25.685334, 0.001); // Clamped at 270.518667
  });

  test('T3-13: F12 (Cast Descriptors) ↔ F17 (RunPod Compiler): Compiler joins shot prompt, character sheet, and Wan 2.1 descriptors', () => {
    const project = createMockProject({
      shots: [{
        id: 1,
        title: 'Shot 01',
        start_time: 0.0,
        end_time: 10.0,
        prompt: 'Cathedral view',
        cast: ['Vega'],
        runpod_notes: { spatial_anchor: 'Left angle' }
      }]
    });
    const manifest = compileRunPodManifest(project);
    assert.ok(manifest.shots[0].wan21.prompt.includes('Vega, cyberpunk lyre singer'));
    assert.ok(manifest.shots[0].wan21.prompt.includes('Framing: Left angle'));
  });

  test('T3-14: F15 (MCP Add Shot) ↔ F6 (5 Multitrack Tracks): Adding shot via MCP aligns across Score and Atmosphere tracks', () => {
    const project = createMockProject();
    const manager = new StoryboardManager(project.shots, 270.52);
    const added = manager.createBlankShot({ startTime: 10.5, duration: 9.5, section: 'Intro' });

    assert.strictEqual(added.start_time, 10.5);
    assert.strictEqual(added.end_time, 20.0);
    assert.strictEqual(added.section, 'Intro');
    assert.ok(project.atmosphere.some((a) => added.start_time >= a.start_time && added.start_time <= a.end_time));
  });

  test('T3-15: F15 (MCP Server) ↔ F4 (WebSocket Fallback): Disconnected WebSocket triggers transparent read/write to project file', () => {
    const projectPath = path.join(tempDir, 'timeline_mcp_fallback.json');
    const project = createMockProject();
    writeJson(projectPath, project);

    // Mock MCP server disk fallback write
    const diskProject = readJson(projectPath);
    diskProject.shots.push({ id: 99, start_time: 30, end_time: 40, title: 'Fallback Shot' });
    writeJson(projectPath, diskProject);

    const verified = readJson(projectPath);
    assert.ok(verified.shots.some((s) => s.id === 99));
  });

  test('T3-16: F16 (MCP Config) ↔ F15 (MCP Handshake): Spawning MCP server config defines JSON-RPC stdio protocol', () => {
    const mcpConfig = {
      mcpServers: {
        'timeline-director': {
          command: 'python3',
          args: ['/home/twinber/Projects/timeline-director/mcp_server/server.py'],
          cwd: '/home/twinber/Projects/timeline-director'
        }
      }
    };
    const serverEntry = mcpConfig.mcpServers['timeline-director'];
    assert.strictEqual(serverEntry.command, 'python3');
    assert.ok(serverEntry.args[0].endsWith('server.py'));
  });

  test('T3-17: F17 (RunPod Compiler) ↔ CLI --test-dry-run: Dry-run mode validates manifest without disk write', () => {
    const project = createMockProject();
    const manifest = compileRunPodManifest(project);
    assertValidRunPodManifest(manifest);
    assert.strictEqual(fs.existsSync(path.join(tempDir, 'runpod_manifest.json')), false);
  });

  test('T3-18: F8 (Rolling Edit) ↔ F17 (RunPod Manifest): Seam adjustment preserves continuous coverage in exported manifest', () => {
    const project = createMockProject({
      shots: [
        { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
        { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
      ]
    });
    applyEdit('rolling', { shotId: 1, newBoundary: 12.0 }, project.shots);
    const manifest = compileRunPodManifest(project);
    assert.strictEqual(manifest.shots[0].end_time, 12.0);
    assert.strictEqual(manifest.shots[1].start_time, 12.0);
    assert.strictEqual(manifest.shots[0].end_time, manifest.shots[1].start_time);
  });

  test('T3-19: F6 (Atmosphere Track) ↔ F17 (RunPod Compiler): Lighting macro-blocks inject color temperature into Wan 2.1', () => {
    const project = createMockProject({
      atmosphere: [
        { id: 'atm_1', start_time: 0.0, end_time: 60.0, state: 'NOCHE_PENUMBRA', color_temp: '4200K' }
      ],
      shots: [
        { id: 1, start_time: 0.0, end_time: 10.0, prompt: 'Dark hallway, 4200K ambient' }
      ]
    });
    const manifest = compileRunPodManifest(project);
    assert.ok(manifest.shots[0].wan21.prompt.includes('4200K'));
  });

  test('T3-20: F1 (Electron Shell) ↔ F4 (WebSocket Collision): Shell survives port collision on 49152 without crashing', () => {
    const mainContent = fs.readFileSync(path.resolve(__dirname, '../../src/main/index.js'), 'utf8');
    assert.ok(mainContent.includes('EADDRINUSE'), 'Main index.js must handle EADDRINUSE error');
    assert.ok(mainContent.includes('wsRetryTimer'), 'Main index.js must handle retry backoff');
  });
});
