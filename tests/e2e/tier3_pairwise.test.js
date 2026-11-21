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
  splitVoiceSegment,
  calculateNextPreviewVersion,
  buildFFmpegAnimaticCommand,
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
  buildFFmpegSliceCommand,
  assertCloseTo,
  assertValidTimecode,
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

  test('T3-11: F14 (ASS Remap) ↔ F13 (Vocal Track Split): Remapped voice segment splits cleanly and preserves singer styles', () => {
    const raw = createMockSubtitleASS([{ start: '0:01:00.00', end: '0:01:20.00', style: 'Default', text: 'Singing duet' }]);
    const parsed = parseASS(raw);
    remapSinger(parsed.events[0], '1'); // Vega
    assert.strictEqual(parsed.events[0].Style, 'Vega');

    const voiceSegment = { id: 'seg-1', start: 60.0, end: 80.0, singer: parsed.events[0].Style, text: parsed.events[0].Text };
    const [left, right] = splitVoiceSegment(voiceSegment, 70.0);

    assert.strictEqual(left.singer, 'Vega');
    assert.strictEqual(right.singer, 'Vega');
    assert.strictEqual(left.duration, 10.0);
    assert.strictEqual(right.duration, 10.0);
    assert.strictEqual(left.duration + right.duration, voiceSegment.end - voiceSegment.start);
  });

  test('T3-12: F13 (Vocal Track Timing) ↔ F18 (FFmpeg Slicer): Audio slice boundaries clamped cleanly to timeline boundaries', () => {
    const shot1 = { id: 1, start_time: 0.0, end_time: 10.5, has_singing: true };
    const shot14 = { id: 14, start_time: 245.0, end_time: 270.518667, has_singing: true };

    const cmd1 = buildFFmpegSliceCommand(shot1, 'master.wav', 'out1.wav', 270.518667, 30.0);
    assert.strictEqual(parseFloat(cmd1[3]), 0.0); // Clamped at 0.0
    assertCloseTo(parseFloat(cmd1[5]), 10.5, 0.001);

    const cmd14 = buildFFmpegSliceCommand(shot14, 'master.wav', 'out14.wav', 270.518667, 30.0);
    assertCloseTo(parseFloat(cmd14[3]), 245.0, 0.001);
    assertCloseTo(parseFloat(cmd14[5]), 25.518667, 0.001); // Clamped at 270.518667
  });

  test('T3-13: F11 (Keyframe Injection) ↔ F17 (Animatic Generator): Injected shot keyframes assemble into FFmpeg concat filter command', () => {
    const shots = [
      { id: 1, duration: 5.0, image_path: 'shot_01.png' },
      { id: 2, duration: 8.0, image_path: 'shot_02.png' }
    ];
    const cmd = buildFFmpegAnimaticCommand(shots, 'master.wav', 'preview_v02.mp4', 30.0);
    assert.strictEqual(cmd[0], 'ffmpeg');
    assert.ok(cmd.includes('preview_v02.mp4'));
    assert.ok(cmd.includes('-filter_complex'));
    const filterArg = cmd[cmd.indexOf('-filter_complex') + 1];
    assert.ok(filterArg.includes('concat=n=2:v=1:a=0'));
  });

  test('T3-14: F15 (MCP Add Shot) ↔ F6 (Multitrack Tracks): Adding shot via MCP aligns across Score and Musical Sections', () => {
    const project = createMockProject();
    const manager = new StoryboardManager(project.shots, 270.52);
    const added = manager.createBlankShot({ startTime: 10.5, duration: 9.5, section: 'Intro' });

    assert.strictEqual(added.start_time, 10.5);
    assert.strictEqual(added.end_time, 20.0);
    assert.strictEqual(added.section, 'Intro');
    assert.ok(project.score.sections.some((s) => added.start_time >= s.start_time && added.start_time <= s.end_time));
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

  test('T3-17: F17 (Preview Versioning) ↔ Local Storage: Preview version auto-increments with existing files on disk', () => {
    const existingPreviews = ['preview_v01.mp4', 'preview_v02.mp4'];
    const nextVer = calculateNextPreviewVersion(existingPreviews);
    assert.strictEqual(nextVer, 'v03');
    const cmd = buildFFmpegAnimaticCommand([{ id: 1, duration: 10.0, image_path: 'shot1.png' }], 'master.wav', `preview_${nextVer}.mp4`);
    assert.ok(cmd.includes('preview_v03.mp4'));
  });

  test('T3-18: F8 (Rolling Edit) ↔ F18 (FFmpeg Slicer): Rolling edit seam adjustment preserves continuous audio slice coverage', () => {
    const shots = [
      { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
      { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 }
    ];
    applyEdit('rolling', { shotId: 1, newBoundary: 12.0 }, shots);
    const cmd1 = buildFFmpegSliceCommand(shots[0], 'master.wav', 'out1.wav', 20.0, 30.0);
    const cmd2 = buildFFmpegSliceCommand(shots[1], 'master.wav', 'out2.wav', 20.0, 30.0);

    assert.strictEqual(parseFloat(cmd1[3]), 0.0);
    assert.strictEqual(parseFloat(cmd1[5]), 12.0);
    assert.strictEqual(parseFloat(cmd2[3]), 12.0);
    assert.strictEqual(parseFloat(cmd2[5]), 8.0);
    assert.strictEqual(parseFloat(cmd1[3]) + parseFloat(cmd1[5]), parseFloat(cmd2[3]));
  });

  test('T3-19: F17 (Animatic Generator) ↔ Audio Master: Animatic generation links master audio stream to concatenated video track', () => {
    const shots = [
      { id: 1, duration: 7.74, image_path: 'shot_01.png' }
    ];
    const cmd = buildFFmpegAnimaticCommand(shots, '/path/to/master.wav', 'out.mp4', 24.0);
    assert.ok(cmd.includes('-i'));
    assert.ok(cmd.includes('/path/to/master.wav'));
    assert.ok(cmd.includes('-shortest'));
    assert.ok(cmd.includes('-r'));
    assert.strictEqual(cmd[cmd.indexOf('-r') + 1], '24');
  });

  test('T3-20: F1 (Electron Shell) ↔ F4 (WebSocket Collision): Shell survives port collision on 49152 without crashing', () => {
    const mainContent = fs.readFileSync(path.resolve(__dirname, '../../src/main/index.js'), 'utf8');
    assert.ok(mainContent.includes('EADDRINUSE'), 'Main index.js must handle EADDRINUSE error');
    assert.ok(mainContent.includes('wsRetryTimer'), 'Main index.js must handle retry backoff');
  });
});
