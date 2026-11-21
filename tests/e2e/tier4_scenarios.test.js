/**
 * tier4_scenarios.test.js — Tier 4 Real-World Application Scenarios (5 Workflows)
 * Suite: Timeline Director Suite («La Mesa de Dirección de la Lira»)
 *
 * Implements the 5 complete production lifecycle scenarios matching spec_miner_2.
 */

const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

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

describe('Tier 4: Real-World Application Scenarios (5 Workflows)', () => {
  let tempDir;
  let mockServer;
  const SCENARIOS_WS_PORT = 49156;

  before(async () => {
    tempDir = createTempDir('tier4-scenarios-');
    mockServer = await createMockWSServer(SCENARIOS_WS_PORT);
  });

  after(async () => {
    cleanupDir(tempDir);
    if (mockServer) await mockServer.close();
  });

  // ---------------------------------------------------------------------------
  // Scenario 1: Day Zero Project Bootstrapping
  // ---------------------------------------------------------------------------
  test('Scenario 1: Day Zero Project Bootstrapping (Audio + Empty Score -> Blank Shots -> Keyframe Injection)', () => {
    // 1. Initialize project with audio and score
    const project = createMockProject({ shots: [] });
    assert.strictEqual(project.shots.length, 0);

    // 2. Score ingestion: parse ABC score
    const scoreABC = createMockScoreABC({ bpm: 93, meter: '4/4' });
    const parsedScore = parseABC(scoreABC);
    assert.strictEqual(parsedScore.bpm, 93);
    assert.strictEqual(parsedScore.time_signature, '4/4');
    assertCloseTo(parsedScore.bars[0].duration, 2.580645, 0.001);
    assert.ok(parsedScore.bars.length >= 105);

    // 3. Create blank shot on Day Zero
    const storyboard = new StoryboardManager(project.shots, project.media.duration_seconds);
    const shot1 = storyboard.createBlankShot({
      startTime: 0.0,
      duration: 7.7419,
      title: 'Shot 01 - Intro Piano',
      section: 'Intro'
    });

    // 4. Verify blank state
    assert.strictEqual(shot1.image_path, null);
    assert.strictEqual(shot1.start_time, 0.0);
    assertCloseTo(shot1.end_time, 7.7419, 0.001);

    const dualEngine = new DualPlaybackEngine(project.shots, project.media.duration_seconds);
    dualEngine.setMode('MODE_B_STORYBOARD');
    dualEngine.seek(2.0);
    assert.strictEqual(dualEngine.getActiveKeyframe(), null);

    // 5. Populate Generation Card (prompt + references)
    shot1.prompt = 'Gran Plano General, Catedral de la Lira flotando en el abismo, suelo obsidiana reflectante, Vega al piano';
    const vegaSheet = path.join(os.homedir(), '.timeline-director', 'projects', '05-Awaken-The-Lyre', 'docs', 'character_sheets', 'Vega_Character_Sheet_13views.png');
    shot1.reference_images.push(vegaSheet);

    // 6. Deliver generated keyframe image
    const keyframeFile = path.join(tempDir, 'shot_01_generated.png');
    fs.writeFileSync(keyframeFile, Buffer.alloc(100));
    storyboard.setShotImage(shot1.id, keyframeFile);

    // 7. Verify injected state
    assert.strictEqual(shot1.image_path, keyframeFile);
    dualEngine.seek(2.0);
    assert.strictEqual(dualEngine.getActiveKeyframe(), keyframeFile);
  });

  // ---------------------------------------------------------------------------
  // Scenario 2: Harmonic Edit Synchronization
  // ---------------------------------------------------------------------------
  test('Scenario 2: Harmonic Edit Synchronization (93 BPM Snap -> Rolling Edit seam -> Ripple Edit duration cascade)', () => {
    // 1. Initialize timeline with 3 shots
    const shots = [
      { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
      { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 },
      { id: 3, start_time: 20.0, end_time: 41.0, duration: 21.0 }
    ];
    const initialTotalDuration = shots[2].end_time - shots[0].start_time;
    assert.strictEqual(initialTotalDuration, 41.0);

    // 2. Snap to 93 BPM grid
    // Bar 4 is at 4 * 2.580645 = 10.32258s
    const targetSeam = 10.2;
    const snappedSeam = snapToBpm(targetSeam, 93, 0.2);
    assertCloseTo(snappedSeam, 10.32258, 0.001);

    // 3. Rolling edit seam adjustment
    applyEdit('rolling', { shotId: 1, newBoundary: snappedSeam }, shots);
    assertCloseTo(shots[0].end_time, 10.32258, 0.001);
    assertCloseTo(shots[1].start_time, 10.32258, 0.001);
    assertCloseTo(shots[0].duration + shots[1].duration, 20.0, 0.001); // Invariance preserved!
    assert.strictEqual(shots[2].end_time, 41.0); // Total duration unchanged

    // 4. Ripple edit duration trimming
    // Trim Shot 2 right boundary towards 18.2s -> snaps to Bar 7 (18.064516s)
    const targetEnd = 18.2;
    const snappedEnd = snapToBpm(targetEnd, 93, 0.2);
    assertCloseTo(snappedEnd, 18.064516, 0.001);

    applyEdit('ripple', { shotId: 2, newEnd: snappedEnd }, shots);
    assertCloseTo(shots[1].end_time, 18.064516, 0.001);
    // Shot 2 duration = 18.064516 - 10.32258 = 7.741936s (exactly 3 bars!)
    assertCloseTo(shots[1].duration, 7.741936, 0.001);
    // Shot 3 shifts left by delta = 18.064516 - 20.0 = -1.935484s
    assertCloseTo(shots[2].start_time, 18.064516, 0.001);
    assertCloseTo(shots[2].end_time, 39.064516, 0.001);
  });

  // ---------------------------------------------------------------------------
  // Scenario 3: Bidirectional MCP Co-Creation
  // ---------------------------------------------------------------------------
  test('Scenario 3: Bidirectional MCP Co-Creation (Transport Seek -> Add Shot -> Inject Keyframe -> Query State)', async () => {
    const project = createMockProject();
    const transport = new Transport(270.52, 30.0);
    const storyboard = new StoryboardManager(project.shots, 270.52);

    // Tool Call 1: director_seek
    const seekRes = await sendWebSocketCommand(`ws://127.0.0.1:${SCENARIOS_WS_PORT}`, {
      action: 'director_seek',
      params: { timestamp: 41.0 },
      requestId: 'req-seek-41'
    });
    assert.strictEqual(seekRes.status, 'ok');
    transport.seek(seekRes.data.currentTime);
    assert.strictEqual(transport.currentTime, 41.0);
    assert.strictEqual(transport.getTimecode(), '00:00:41:00');

    // Tool Call 2: director_add_shot
    const newShot = storyboard.createBlankShot({
      startTime: 41.0,
      duration: 20.0,
      title: 'Shot 04 - Estrofa 1B',
      section: 'Verse'
    });
    assert.strictEqual(newShot.start_time, 41.0);
    assert.strictEqual(newShot.end_time, 61.0);
    assert.strictEqual(newShot.section, 'Verse');

    // Tool Call 3: director_set_shot_image
    const keyframePath = path.join(tempDir, 'shot_04_nova_twinber.png');
    fs.writeFileSync(keyframePath, Buffer.alloc(50));
    storyboard.setShotImage(newShot.id, keyframePath);
    assert.strictEqual(newShot.image_path, keyframePath);

    // Tool Call 4: director_get_state
    const stateRes = await sendWebSocketCommand(`ws://127.0.0.1:${SCENARIOS_WS_PORT}`, {
      action: 'director_get_state',
      requestId: 'req-state-verify'
    });
    assert.strictEqual(stateRes.status, 'ok');
    assert.strictEqual(stateRes.data.project_name, 'Awaken The Lyre');
  });

  // ---------------------------------------------------------------------------
  // Scenario 4: Vocal Subtitle & Cast Alignment
  // ---------------------------------------------------------------------------
  test('Scenario 4: Vocal Subtitle & Cast Alignment (ASS Sync -> Hotkey Singer Remap -> Multi-Lane Voice Track Split)', () => {
    // 1. Load subtitles & cast
    const dialogues = [
      { start: '0:01:01.50', end: '0:01:06.50', style: 'Default', text: 'Can you hear the current rising through the dark?' },
      { start: '0:01:06.50', end: '0:01:11.50', style: 'Default', text: 'I feel the resonance waking in the wire.' },
      { start: '0:01:11.50', end: '0:01:17.00', style: 'Default', text: 'Awaken the lyre, let the sound ascend!' }
    ];
    const rawASS = createMockSubtitleASS(dialogues);
    const parsed = parseASS(rawASS);
    const castManager = new CastManager();

    // 2. Remap styles via hotkeys 1, 2, 3
    remapSinger(parsed.events[0], '1'); // Vega
    remapSinger(parsed.events[1], '2'); // Nova
    remapSinger(parsed.events[2], '3'); // Duo

    // 3. Verify styles
    assert.strictEqual(parsed.events[0].Style, 'Vega');
    assert.strictEqual(parsed.events[1].Style, 'Nova');
    assert.strictEqual(parsed.events[2].Style, 'Duo');

    // 4. Update shot covering this phrase [61.0 .. 84.0]
    const shot5 = {
      id: 5,
      title: 'Shot 05 - Call and Response',
      start_time: 61.0,
      end_time: 84.0,
      duration: 23.0,
      cast: ['Vega', 'Nova'],
      has_singing: true
    };
    castManager.assignToShot(shot5, ['Vega', 'Nova']);
    assert.deepStrictEqual(shot5.cast.sort(), ['Nova', 'Vega']);

    // 5. Vocal Track Razor Split & Duration Preservation on Shot 5
    const voiceSegment = { id: 'seg-phrase-3', start: 61.0, end: 84.0, singer: 'Vega', text: 'Awaken the lyre' };
    const [partA, partB] = splitVoiceSegment(voiceSegment, 72.5);
    assert.strictEqual(partA.singer, 'Vega');
    assert.strictEqual(partB.singer, 'Vega');
    assert.strictEqual(partA.start, 61.0);
    assert.strictEqual(partA.end, 72.5);
    assert.strictEqual(partB.start, 72.5);
    assert.strictEqual(partB.end, 84.0);
    assertCloseTo(partA.duration, 11.5, 0.001);
    assertCloseTo(partB.duration, 11.5, 0.001);
    assertCloseTo(partA.duration + partB.duration, voiceSegment.end - voiceSegment.start, 0.001);
  });

  // ---------------------------------------------------------------------------
  // Scenario 5: Local Animatic Preview Generation & Audio Slicing (Plan vs Rodaje Transition)
  // ---------------------------------------------------------------------------
  test('Scenario 5: Local Animatic Preview Generation & Audio Slicing (Plan vs Rodaje Transition)', () => {
    // 1. Load canonical Toma 1 project
    const project = createMockProject();
    assert.ok(project.shots.length >= 4);

    // Shot 1: Instrumental [0.0 .. 10.5] (has_singing: false)
    const shot1 = project.shots.find((s) => s.id === 1);
    assert.strictEqual(shot1.has_singing, false);

    // Shot 2: Vocalise [10.5 .. 20.0] (has_singing: true)
    const shot2 = project.shots.find((s) => s.id === 2);
    assert.strictEqual(shot2.has_singing, true);

    // Shot 14: Outro ending at master duration [245.0 .. 270.518667] (has_singing: true)
    const shot14 = project.shots.find((s) => s.id === 14);
    assert.strictEqual(shot14.has_singing, true);

    // 2. Clean FFmpeg Slice Command Verification (Exact boundaries without artificial padding)
    const cmd1 = buildFFmpegSliceCommand(shot1, 'master.wav', 'out1.wav', 270.518667, 30.0);
    assert.strictEqual(parseFloat(cmd1[3]), 0.0);
    assertCloseTo(parseFloat(cmd1[5]), 10.5, 0.001);

    const cmd2 = buildFFmpegSliceCommand(shot2, 'master.wav', 'out2.wav', 270.518667, 30.0);
    assertCloseTo(parseFloat(cmd2[3]), 10.5, 0.001);
    assertCloseTo(parseFloat(cmd2[5]), 9.5, 0.001);

    const cmd14 = buildFFmpegSliceCommand(shot14, 'master.wav', 'out14.wav', 270.518667, 30.0);
    assertCloseTo(parseFloat(cmd14[3]), 245.0, 0.001);
    assertCloseTo(parseFloat(cmd14[5]), 25.518667, 0.001); // Clamped at audio EOF!

    // 3. Create synthetic audio fixture and test FFmpeg slicing
    const syntheticMaster = path.join(tempDir, 'synthetic_master.wav');
    generateSilentWav(syntheticMaster, 3.0, 44100, 2);
    assert.ok(fs.existsSync(syntheticMaster));

    const testSliceOut = path.join(tempDir, 'test_slice_out.wav');
    const ffmpegRes = spawnSync('ffmpeg', [
      '-y',
      '-ss', '0.500000',
      '-t', '1.000000',
      '-i', syntheticMaster,
      '-c:a', 'pcm_s16le',
      '-ar', '44100',
      testSliceOut
    ], { encoding: 'utf8' });

    assert.strictEqual(ffmpegRes.status, 0);
    assert.ok(fs.existsSync(testSliceOut));

    // Probe duration of generated slice
    const probeRes = spawnSync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'json',
      testSliceOut
    ], { encoding: 'utf8' });

    if (probeRes.status === 0) {
      const probeData = JSON.parse(probeRes.stdout);
      assertCloseTo(parseFloat(probeData.format.duration), 1.0, 0.05);
    }

    // 4. Local Animatic Preview Generation and Version Auto-Increment
    const existingPreviews = ['preview_v01.mp4', 'preview_v02.mp4'];
    const nextVer = calculateNextPreviewVersion(existingPreviews);
    assert.strictEqual(nextVer, 'v03');

    const animaticShots = [
      { id: 1, duration: 10.5, image_path: path.join(tempDir, 'shot_01.png') },
      { id: 2, duration: 9.5, image_path: path.join(tempDir, 'shot_02.png') }
    ];
    fs.writeFileSync(animaticShots[0].image_path, Buffer.alloc(10));
    fs.writeFileSync(animaticShots[1].image_path, Buffer.alloc(10));

    const previewOut = path.join(tempDir, `preview_${nextVer}.mp4`);
    const animaticCmd = buildFFmpegAnimaticCommand(animaticShots, syntheticMaster, previewOut, 30.0);
    assert.strictEqual(animaticCmd[0], 'ffmpeg');
    assert.ok(animaticCmd.includes(previewOut));
    assert.ok(animaticCmd.includes('-filter_complex'));
  });
});
