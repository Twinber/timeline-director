/**
 * Milestone 5 Canonical Verification Suite: M5_RUNPOD_EXPORTER_AUDIO_SLICER
 *
 * Verifies all Milestone 5 features:
 *   1. CLI Argument Parsing and Defaults (--help, defaults, custom flags, error handling)
 *   2. --test-dry-run Flag Execution (exit 0, stdout confirmation, zero disk writes)
 *   3. Manifest Compilation Schema & Field Types (manifest_version 1.0, 14 shots, all fields)
 *   4. LatentSync Margins & Clamping Behavior (0.0s clamp, EOF clamp, non-singing bypass, framerate scaling)
 *   5. Wan 2.1 Composite Prompt Generation (Cast descriptors, framing, aspect ratio, negative prompt)
 *   6. Audio Slicing & FFmpeg Command Generation (argument structure, execution on synthetic audio, format verification, auto-dirs)
 *   7. Error Validations (missing media.audio_master, inverted start_time >= end_time, missing source audio)
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');

console.log('====================================================');
console.log('Running Milestone 5 Verification Suite (RunPod Exporter)');
console.log('====================================================');

const projectRoot = path.resolve(__dirname);
const scriptPath = path.join(projectRoot, 'src/core/runpod_exporter.py');
const canonicalProject = path.join(projectRoot, 'timeline_project.json');

// Isolated temp directory for disk-writing tests
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'timeline-m5-verify-'));

function cleanupTempDir() {
  try {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  } catch (_) {}
}

function assertCloseTo(actual, expected, tolerance = 0.001, message = '') {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= tolerance,
    `Expected ${actual} to be within ${tolerance} of ${expected} (diff: ${diff}). ${message}`
  );
}

// Generate a synthetic test PCM WAV file using ffmpeg
function createSyntheticWav(destPath, durationSec = 3.0) {
  const res = spawnSync('ffmpeg', [
    '-y',
    '-f', 'lavfi',
    '-i', `sine=frequency=440:duration=${durationSec}`,
    '-c:a', 'pcm_s16le',
    '-ar', '44100',
    destPath
  ], { encoding: 'utf8' });
  assert.strictEqual(res.status, 0, `ffmpeg synthetic audio creation failed: ${res.stderr}`);
  assert.ok(fs.existsSync(destPath), 'Synthetic audio file must exist');
}

(async function runM5Verification() {
  try {
    assert.ok(fs.existsSync(scriptPath), 'src/core/runpod_exporter.py must exist');

    // ========================================================================
    // Suite 1: CLI Argument Parsing and Defaults
    // ========================================================================
    console.log('\n--- Suite 1: CLI Argument Parsing and Defaults ---');

    // 1.1 --help flag
    const helpRun = spawnSync('python3', [scriptPath, '--help'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(helpRun.status, 0, `--help must exit 0: ${helpRun.stderr}`);
    assert.ok(helpRun.stdout.includes('--project'), '--help must document --project');
    assert.ok(helpRun.stdout.includes('--output'), '--help must document --output');
    assert.ok(helpRun.stdout.includes('--audio-dir'), '--help must document --audio-dir');
    assert.ok(helpRun.stdout.includes('--audio-master'), '--help must document --audio-master');
    assert.ok(helpRun.stdout.includes('--fps'), '--help must document --fps');
    assert.ok(helpRun.stdout.includes('--test-dry-run'), '--help must document --test-dry-run');

    // 1.2 Default values in dry-run mode
    const defaultRun = spawnSync('python3', [scriptPath, '--test-dry-run'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(defaultRun.status, 0, `Default dry run failed: ${defaultRun.stderr}`);
    assert.match(defaultRun.stdout, /dry-run|manifest.*valid/i, 'Default run must confirm dry-run');

    // 1.3 Custom flags in dry-run mode
    const customRun = spawnSync('python3', [
      scriptPath,
      '--project', canonicalProject,
      '--output', path.join(tempDir, 'dummy_out.json'),
      '--audio-dir', path.join(tempDir, 'dummy_audio'),
      '--fps', '24.0',
      '--test-dry-run'
    ], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(customRun.status, 0, `Custom dry run failed: ${customRun.stderr}`);
    assert.match(customRun.stdout, /dry-run|manifest.*valid/i);

    // 1.4 Unrecognized flag rejection
    const invalidFlagRun = spawnSync('python3', [scriptPath, '--non-existent-flag-xyz'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(invalidFlagRun.status, 2, 'Unrecognized CLI flag must exit with code 2');

    // 1.5 Missing project file error handling
    const missingProjRun = spawnSync('python3', [
      scriptPath,
      '--project', path.join(tempDir, 'completely_missing_proj.json')
    ], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(missingProjRun.status, 1, 'Missing project file must exit with code 1');
    assert.match(missingProjRun.stderr, /not found/i, 'Stderr must mention file not found');

    console.log('✓ CLI argument parsing, defaults, help, and option handling verified.');

    // ========================================================================
    // Suite 2: `--test-dry-run` Flag Execution
    // ========================================================================
    console.log('\n--- Suite 2: --test-dry-run Flag Execution ---');

    const defaultManifestPath = path.join(projectRoot, 'runpod_manifest.json');
    if (fs.existsSync(defaultManifestPath)) {
      fs.unlinkSync(defaultManifestPath);
    }

    const dryRunRes = spawnSync('python3', [scriptPath, '--test-dry-run'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });

    assert.strictEqual(dryRunRes.status, 0, `Dry-run failed: ${dryRunRes.stderr}`);
    assert.match(dryRunRes.stdout, /dry-run|manifest.*valid/i, 'Dry-run must output confirmation');
    assert.strictEqual(
      fs.existsSync(defaultManifestPath),
      false,
      'Dry-run must NOT write runpod_manifest.json to disk'
    );

    // Dry-run with explicit non-existent nested output path
    const explicitDryPath = path.join(tempDir, 'dry_test_dir', 'manifest.json');
    const dryRunExplicit = spawnSync('python3', [
      scriptPath,
      '--output', explicitDryPath,
      '--audio-dir', path.join(tempDir, 'dry_test_dir', 'stems'),
      '--test-dry-run'
    ], {
      cwd: projectRoot,
      encoding: 'utf8'
    });

    assert.strictEqual(dryRunExplicit.status, 0);
    assert.strictEqual(fs.existsSync(explicitDryPath), false, 'Dry-run must not create output manifest file');
    assert.strictEqual(fs.existsSync(path.join(tempDir, 'dry_test_dir')), false, 'Dry-run must not create directories');

    console.log('✓ --test-dry-run flag execution verified (exit 0, stdout match, zero disk writes).');

    // ========================================================================
    // Suite 3: Manifest Compilation Schema & Field Types
    // ========================================================================
    console.log('\n--- Suite 3: Manifest Compilation Schema & Field Types ---');

    // Compile manifest via Python module directly into JSON string
    const pyCompileRes = spawnSync('python3', [
      '-c',
      `
import sys, json
from src.core.runpod_exporter import compile_runpod_manifest
with open("${canonicalProject}", "r") as f:
    proj = json.load(f)
manifest = compile_runpod_manifest(proj)
print(json.dumps(manifest))
`
    ], {
      cwd: projectRoot,
      encoding: 'utf8'
    });

    assert.strictEqual(pyCompileRes.status, 0, `compile_runpod_manifest failed: ${pyCompileRes.stderr}`);
    const manifest = JSON.parse(pyCompileRes.stdout);

    // Top-level schema assertions
    assert.strictEqual(manifest.manifest_version, '1.0', 'manifest_version must be "1.0"');
    assert.strictEqual(manifest.project, 'Awaken The Lyre', 'project title must match canonical project');
    assert.strictEqual(typeof manifest.total_shots, 'number');
    assert.ok(Array.isArray(manifest.shots), 'shots must be an array');
    assert.strictEqual(manifest.total_shots, 14, 'Canonical project must have 14 shots');
    assert.strictEqual(manifest.shots.length, 14);

    // Shot field types and values
    manifest.shots.forEach((shot, idx) => {
      assert.strictEqual(typeof shot.shot_id, 'number', `Shot ${idx} shot_id must be number`);
      assert.strictEqual(typeof shot.title, 'string', `Shot ${idx} title must be string`);
      assert.strictEqual(typeof shot.start_time, 'number', `Shot ${idx} start_time must be number`);
      assert.strictEqual(typeof shot.end_time, 'number', `Shot ${idx} end_time must be number`);
      assert.strictEqual(typeof shot.duration, 'number', `Shot ${idx} duration must be number`);
      assert.strictEqual(typeof shot.start_frame, 'number', `Shot ${idx} start_frame must be number`);
      assert.strictEqual(typeof shot.end_frame, 'number', `Shot ${idx} end_frame must be number`);
      assert.strictEqual(typeof shot.image, 'string', `Shot ${idx} image must be string`);
      assert.strictEqual(typeof shot.audio_slice, 'string', `Shot ${idx} audio_slice must be string`);
      assert.strictEqual(typeof shot.has_singing, 'boolean', `Shot ${idx} has_singing must be boolean`);
      assert.ok(shot.audio_slice.endsWith('.wav'), `Shot ${idx} audio_slice must end in .wav`);
      assert.ok(shot.audio_slice.includes(`shot_${String(shot.shot_id).padStart(2, '0')}_audio.wav`));

      // Wan 2.1 schema
      assert.ok(shot.wan21, `Shot ${idx} must have wan21 object`);
      assert.strictEqual(shot.wan21.aspect_ratio, '16:9');
      assert.strictEqual(shot.wan21.negative_prompt, 'blurry, low quality, distortion, bad anatomy, artifacts');
      assert.strictEqual(typeof shot.wan21.prompt, 'string');
      assert.ok(shot.wan21.prompt.length > 5);

      // Frame number math
      assert.strictEqual(shot.start_frame, Math.floor(shot.start_time * 30.0));
      assert.strictEqual(shot.end_frame, Math.floor(shot.end_time * 30.0));
      assertCloseTo(shot.duration, shot.end_time - shot.start_time, 0.0001);
    });

    console.log('✓ Manifest compilation schema, field types, and frame numbers verified.');

    // ========================================================================
    // Suite 4: LatentSync Margins & Clamping Behavior
    // ========================================================================
    console.log('\n--- Suite 4: LatentSync Margins & Clamping Behavior ---');

    // 4.1 Non-singing shot has latentsync === null
    const nonSingingShot = manifest.shots[0]; // Shot 1: Instrumental Intro
    assert.strictEqual(nonSingingShot.has_singing, false);
    assert.strictEqual(nonSingingShot.latentsync, null, 'Non-singing shot must have latentsync: null');

    // 4.2 Interior singing shot has pre_roll (+5 frames) and post_roll (+8 frames)
    const interiorSingingShot = manifest.shots[2]; // Shot 3: 20.0s to 41.0s, has_singing = true
    assert.strictEqual(interiorSingingShot.has_singing, true);
    assert.ok(interiorSingingShot.latentsync, 'Singing shot must have latentsync object');
    assertCloseTo(interiorSingingShot.latentsync.pre_roll_sec, 5.0 / 30.0, 0.001); // 0.166667
    assertCloseTo(interiorSingingShot.latentsync.post_roll_sec, 8.0 / 30.0, 0.001); // 0.266667
    assertCloseTo(interiorSingingShot.latentsync.padded_start_sec, 20.0 - (5.0 / 30.0), 0.001); // 19.833333
    assertCloseTo(interiorSingingShot.latentsync.padded_end_sec, 41.0 + (8.0 / 30.0), 0.001); // 41.266667

    // 4.3 Start boundary clamping at 0.0s
    const boundaryStartProj = {
      project_name: 'Start Clamping Test',
      media: { audio_master: 'dummy.wav', duration_seconds: 100.0, fps: 30.0 },
      shots: [
        { id: 1, start_time: 0.0, end_time: 5.0, has_singing: true, prompt: 'Intro vocal' }
      ]
    };
    const pyStartClampRes = spawnSync('python3', [
      '-c',
      `
import sys, json
from src.core.runpod_exporter import compile_runpod_manifest
proj = json.loads('''${JSON.stringify(boundaryStartProj)}''')
m = compile_runpod_manifest(proj)
print(json.dumps(m["shots"][0]["latentsync"]))
`
    ], { cwd: projectRoot, encoding: 'utf8' });

    assert.strictEqual(pyStartClampRes.status, 0);
    const startSync = JSON.parse(pyStartClampRes.stdout);
    assert.strictEqual(startSync.padded_start_sec, 0.0, 'Padded start must clamp to 0.0s when start_time is 0.0');
    assertCloseTo(startSync.padded_end_sec, 5.0 + 8.0 / 30.0, 0.001);

    // 4.4 EOF boundary clamping at total duration
    const boundaryEndProj = {
      project_name: 'End Clamping Test',
      media: { audio_master: 'dummy.wav', duration_seconds: 50.0, fps: 30.0 },
      shots: [
        { id: 1, start_time: 45.0, end_time: 50.0, has_singing: true, prompt: 'Outro vocal' }
      ]
    };
    const pyEndClampRes = spawnSync('python3', [
      '-c',
      `
import sys, json
from src.core.runpod_exporter import compile_runpod_manifest
proj = json.loads('''${JSON.stringify(boundaryEndProj)}''')
m = compile_runpod_manifest(proj)
print(json.dumps(m["shots"][0]["latentsync"]))
`
    ], { cwd: projectRoot, encoding: 'utf8' });

    assert.strictEqual(pyEndClampRes.status, 0);
    const endSync = JSON.parse(pyEndClampRes.stdout);
    assert.strictEqual(endSync.padded_end_sec, 50.0, 'Padded end must clamp to total duration');
    assertCloseTo(endSync.padded_start_sec, 45.0 - 5.0 / 30.0, 0.001);

    // 4.5 Framerate scaling (24 fps and 60 fps)
    const pyFpsRes = spawnSync('python3', [
      '-c',
      `
import sys, json
from src.core.runpod_exporter import calculate_latentsync_margins
m24 = calculate_latentsync_margins({"start_time": 10.0, "end_time": 20.0, "has_singing": True}, 100.0, 24.0)
m60 = calculate_latentsync_margins({"start_time": 10.0, "end_time": 20.0, "has_singing": True}, 100.0, 60.0)
print(json.dumps({"m24": m24, "m60": m60}))
`
    ], { cwd: projectRoot, encoding: 'utf8' });

    assert.strictEqual(pyFpsRes.status, 0);
    const fpsMargins = JSON.parse(pyFpsRes.stdout);
    assertCloseTo(fpsMargins.m24.pre_roll_sec, 5.0 / 24.0, 0.001); // 0.208333
    assertCloseTo(fpsMargins.m24.post_roll_sec, 8.0 / 24.0, 0.001); // 0.333333
    assertCloseTo(fpsMargins.m60.pre_roll_sec, 5.0 / 60.0, 0.001); // 0.083333
    assertCloseTo(fpsMargins.m60.post_roll_sec, 8.0 / 60.0, 0.001); // 0.133333

    console.log('✓ LatentSync margins and clamping behavior (interior, 0.0s, EOF, fps scaling) verified.');

    // ========================================================================
    // Suite 5: Wan 2.1 Composite Prompt Generation
    // ========================================================================
    console.log('\n--- Suite 5: Wan 2.1 Composite Prompt Generation ---');

    // 5.1 Base prompt + Single Cast + Framing
    const shotVega = manifest.shots.find((s) => s.shot_id === 2);
    assert.ok(shotVega, 'Shot 2 must exist');
    assert.ok(shotVega.wan21.prompt.includes('Plano medio de Vega'));
    assert.ok(shotVega.wan21.prompt.includes('Cast: Vega, cyberpunk lyre singer, magenta hair, neon glow'));
    assert.ok(shotVega.wan21.prompt.includes('Framing: Vega centrado, primer plano'));

    // 5.2 Duo Cast Concatenation
    const shotDuo = manifest.shots.find((s) => s.shot_id === 5);
    assert.ok(shotDuo, 'Shot 5 must exist');
    assert.ok(shotDuo.wan21.prompt.includes('Cast: Vega, cyberpunk lyre singer'));
    assert.ok(shotDuo.wan21.prompt.includes('Nova, ethereal cybernetic soprano'));

    // 5.3 Fallback for unknown cast member
    const customCastProj = {
      project_name: 'Custom Cast Test',
      media: { audio_master: 'dummy.wav' },
      cast: {
        Vega: { wan_descriptor: 'Vega Descriptor' }
      },
      shots: [
        { id: 1, start_time: 0, end_time: 5, cast: ['Vega', 'NewHero'], prompt: 'Battle scene' }
      ]
    };
    const pyCustomCastRes = spawnSync('python3', [
      '-c',
      `
import sys, json
from src.core.runpod_exporter import compile_runpod_manifest
proj = json.loads('''${JSON.stringify(customCastProj)}''')
m = compile_runpod_manifest(proj)
print(m["shots"][0]["wan21"]["prompt"])
`
    ], { cwd: projectRoot, encoding: 'utf8' });

    assert.strictEqual(pyCustomCastRes.status, 0);
    const customPrompt = pyCustomCastRes.stdout.trim();
    assert.ok(customPrompt.includes('Battle scene'));
    assert.ok(customPrompt.includes('Vega Descriptor'));
    assert.ok(customPrompt.includes('NewHero'));

    // 5.4 Formatting structure: base prompt, . Cast:, . Framing:
    assert.match(shotVega.wan21.prompt, /^.+(\. Cast: .+)(\. Framing: .+)$/);

    console.log('✓ Wan 2.1 composite prompt generation (base, cast lookup, framing, formatting) verified.');

    // ========================================================================
    // Suite 6: Audio Slicing & FFmpeg Command Generation
    // ========================================================================
    console.log('\n--- Suite 6: Audio Slicing & FFmpeg Command Generation ---');

    // 6.1 Command argument structure verification via Python
    const pyCmdRes = spawnSync('python3', [
      '-c',
      `
import sys, json
from src.core.runpod_exporter import build_ffmpeg_slice_command
shot_singing = {"id": 3, "start_time": 20.0, "end_time": 41.0, "has_singing": True}
shot_inst = {"id": 1, "start_time": 0.0, "end_time": 10.0, "has_singing": False}
cmd_sing = build_ffmpeg_slice_command(shot_singing, "master.wav", "out_sing.wav", 270.52, 30.0)
cmd_inst = build_ffmpeg_slice_command(shot_inst, "master.wav", "out_inst.wav", 270.52, 30.0)
print(json.dumps({"sing": cmd_sing, "inst": cmd_inst}))
`
    ], { cwd: projectRoot, encoding: 'utf8' });

    assert.strictEqual(pyCmdRes.status, 0);
    const cmds = JSON.parse(pyCmdRes.stdout);

    // Verify command template
    assert.strictEqual(cmds.sing[0], 'ffmpeg');
    assert.strictEqual(cmds.sing[1], '-y');
    assert.strictEqual(cmds.sing[2], '-ss');
    assertCloseTo(parseFloat(cmds.sing[3]), 19.833333, 0.001);
    assert.strictEqual(cmds.sing[4], '-t');
    assertCloseTo(parseFloat(cmds.sing[5]), 21.433334, 0.001);
    assert.strictEqual(cmds.sing[6], '-i');
    assert.strictEqual(cmds.sing[7], 'master.wav');
    assert.strictEqual(cmds.sing[8], '-c:a');
    assert.strictEqual(cmds.sing[9], 'pcm_s16le');
    assert.strictEqual(cmds.sing[10], '-ar');
    assert.strictEqual(cmds.sing[11], '44100');
    assert.strictEqual(cmds.sing[12], 'out_sing.wav');

    // Non-singing command: exact nominal start and duration
    assertCloseTo(parseFloat(cmds.inst[3]), 0.0, 0.001);
    assertCloseTo(parseFloat(cmds.inst[5]), 10.0, 0.001);

    // 6.2 Real audio slicing execution on synthetic audio in temp directory
    const testMasterWav = path.join(tempDir, 'synthetic_master.wav');
    createSyntheticWav(testMasterWav, 8.0); // 8 second master wav

    const sliceTestProjPath = path.join(tempDir, 'slice_test_project.json');
    const sliceManifestOut = path.join(tempDir, 'nested_output', 'manifest.json');
    const sliceStemsDir = path.join(tempDir, 'nested_output', 'stems');

    const sliceTestProject = {
      project_name: 'Audio Slice Real Test',
      media: {
        audio_master: testMasterWav,
        duration_seconds: 8.0,
        fps: 30.0
      },
      shots: [
        {
          id: 1,
          title: 'Shot 01 Singing',
          start_time: 1.0,
          end_time: 4.0,
          has_singing: true,
          prompt: 'Singing test'
        },
        {
          id: 2,
          title: 'Shot 02 Instrumental',
          start_time: 4.0,
          end_time: 7.0,
          has_singing: false,
          prompt: 'Instrumental test'
        }
      ]
    };
    fs.writeFileSync(sliceTestProjPath, JSON.stringify(sliceTestProject, null, 2), 'utf8');

    // Run export execution (real audio slicing, no dry-run)
    const exportRun = spawnSync('python3', [
      scriptPath,
      '--project', sliceTestProjPath,
      '--output', sliceManifestOut,
      '--audio-dir', sliceStemsDir
    ], {
      cwd: projectRoot,
      encoding: 'utf8'
    });

    assert.strictEqual(exportRun.status, 0, `Export run failed: ${exportRun.stderr}`);
    assert.ok(fs.existsSync(sliceManifestOut), 'Output manifest file must be created');

    const slice01 = path.join(sliceStemsDir, 'shot_01_audio.wav');
    const slice02 = path.join(sliceStemsDir, 'shot_02_audio.wav');
    assert.ok(fs.existsSync(slice01), 'Sliced stem 1 must exist on disk');
    assert.ok(fs.existsSync(slice02), 'Sliced stem 2 must exist on disk');
    assert.ok(fs.statSync(slice01).size > 1000, 'Stem 1 file size must be non-empty WAV');
    assert.ok(fs.statSync(slice02).size > 1000, 'Stem 2 file size must be non-empty WAV');

    // 6.3 Probe real sliced audio format with ffprobe
    const probeRes = spawnSync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'stream=codec_name,sample_rate,channels',
      '-show_entries', 'format=duration',
      '-of', 'json',
      slice01
    ], { encoding: 'utf8' });

    assert.strictEqual(probeRes.status, 0, `ffprobe failed: ${probeRes.stderr}`);
    const probeInfo = JSON.parse(probeRes.stdout);
    assert.strictEqual(probeInfo.streams[0].codec_name, 'pcm_s16le');
    assert.strictEqual(parseInt(probeInfo.streams[0].sample_rate, 10), 44100);

    // Duration of shot 1: nominal 3.0s + 5/30 + 8/30 = 3.4333s
    const actualDur = parseFloat(probeInfo.format.duration);
    assertCloseTo(actualDur, 3.433333, 0.05, 'Sliced stem 1 duration must match padded breathing margins');

    // 6.4 Auto-creation of nested output directories
    assert.ok(fs.existsSync(path.dirname(sliceManifestOut)), 'Manifest directory auto-created');
    assert.ok(fs.existsSync(sliceStemsDir), 'Audio stems directory auto-created');

    console.log('✓ Audio slicing, FFmpeg command generation, audio format, and auto-directories verified.');

    // ========================================================================
    // Suite 7: Error Validations
    // ========================================================================
    console.log('\n--- Suite 7: Error Validations ---');

    // 7.1 Missing media section
    const noMediaProjPath = path.join(tempDir, 'err_no_media.json');
    fs.writeFileSync(noMediaProjPath, JSON.stringify({ project_name: 'No Media', shots: [] }), 'utf8');
    const noMediaRun = spawnSync('python3', [scriptPath, '--project', noMediaProjPath, '--test-dry-run'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(noMediaRun.status, 1);
    assert.match(noMediaRun.stderr, /media\.audio_master/i, 'Must report missing media.audio_master');

    // 7.2 Missing media.audio_master
    const noMasterProjPath = path.join(tempDir, 'err_no_master.json');
    fs.writeFileSync(noMasterProjPath, JSON.stringify({
      project_name: 'No Master',
      media: { fps: 30.0 },
      shots: []
    }), 'utf8');
    const noMasterRun = spawnSync('python3', [scriptPath, '--project', noMasterProjPath, '--test-dry-run'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(noMasterRun.status, 1);
    assert.match(noMasterRun.stderr, /media\.audio_master/i);

    // 7.3 Shot with start_time >= end_time (equal bounds)
    const invertedProjPath1 = path.join(tempDir, 'err_inverted_equal.json');
    fs.writeFileSync(invertedProjPath1, JSON.stringify({
      media: { audio_master: 'master.wav' },
      shots: [{ id: 1, start_time: 10.0, end_time: 10.0 }]
    }), 'utf8');
    const invertRun1 = spawnSync('python3', [scriptPath, '--project', invertedProjPath1, '--test-dry-run'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(invertRun1.status, 1);
    assert.match(invertRun1.stderr, /start_time >= end_time/i, 'Must reject start_time == end_time');

    // 7.4 Shot with start_time > end_time (strictly inverted)
    const invertedProjPath2 = path.join(tempDir, 'err_inverted_strict.json');
    fs.writeFileSync(invertedProjPath2, JSON.stringify({
      media: { audio_master: 'master.wav' },
      shots: [{ id: 4, start_time: 25.0, end_time: 20.0 }]
    }), 'utf8');
    const invertRun2 = spawnSync('python3', [scriptPath, '--project', invertedProjPath2, '--test-dry-run'], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(invertRun2.status, 1);
    assert.match(invertRun2.stderr, /start_time >= end_time/i, 'Must reject start_time > end_time');

    // 7.5 Missing source audio file in non-dry-run mode
    const missingMasterProjPath = path.join(tempDir, 'err_missing_file.json');
    fs.writeFileSync(missingMasterProjPath, JSON.stringify({
      media: { audio_master: '/path/does/not/exist/master_ghost.wav' },
      shots: [{ id: 1, start_time: 0.0, end_time: 5.0 }]
    }), 'utf8');
    const missingMasterRun = spawnSync('python3', [
      scriptPath,
      '--project', missingMasterProjPath,
      '--output', path.join(tempDir, 'out_ghost.json'),
      '--audio-dir', path.join(tempDir, 'stems_ghost')
    ], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(missingMasterRun.status, 1);
    assert.match(missingMasterRun.stderr, /not found/i, 'Must report master audio file not found');

    console.log('✓ Error validations (missing media, missing audio_master, inverted time, missing file) verified.');

    console.log('\n====================================================');
    console.log('ALL 7 MILESTONE 5 TEST SUITES PASSED PERFECTLY!');
    console.log('====================================================\n');
  } catch (err) {
    console.error('\n✖ MILESTONE 5 SUITE FAILED:', err);
    process.exitCode = 1;
  } finally {
    cleanupTempDir();
  }
})();
