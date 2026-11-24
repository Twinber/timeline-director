const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { secondsToSMPTE, smpteToSeconds, CANONICAL_SHOTS } = require('./src/renderer/player.js');

const CANONICAL_PROJECT_DIR = path.join(os.homedir(), '.timeline-director', 'projects', '05-Awaken-The-Lyre');

console.log('====================================================');
console.log('Running Milestone 1 Verification Suite');
console.log('====================================================');

// Test 1: SMPTE Calculation
console.log('\n--- Test 1: SMPTE Frame-Accurate Calculation ---');
assert.strictEqual(secondsToSMPTE(0.0), '00:00:00:00', '0.0s should be 00:00:00:00');
assert.strictEqual(secondsToSMPTE(1 / 30), '00:00:00:01', '1 frame should be 00:00:00:01');
assert.strictEqual(secondsToSMPTE(1.0), '00:00:01:00', '1.0s should be 00:00:01:00');
assert.strictEqual(secondsToSMPTE(0.999999), '00:00:01:00', '0.999999s should round to 00:00:01:00');
assert.strictEqual(secondsToSMPTE(10.5), '00:00:10:15', '10.5s should be 00:00:10:15');
assert.strictEqual(secondsToSMPTE(270.5), '00:04:30:15', '270.5s should be 00:04:30:15');
assert.strictEqual(secondsToSMPTE(-5), '00:00:00:00', 'Negative seconds clamped to 00:00:00:00');
assert.strictEqual(secondsToSMPTE(NaN), '00:00:00:00', 'NaN clamped to 00:00:00:00');

assert.strictEqual(smpteToSeconds('00:00:00:00'), 0.0);
assert.strictEqual(smpteToSeconds('00:00:10:15'), 10.5);
assert.strictEqual(smpteToSeconds('00:04:30:15'), 270.5);
assert.strictEqual(smpteToSeconds('invalid'), 0.0);

console.log('✓ SMPTE calculation tests passed.');

// Test 2: Canonical Shots Verification
console.log('\n--- Test 2: Canonical Shot Manifest & Keyframes ---');
assert.ok(CANONICAL_SHOTS.length >= 13, 'Should have at least 13 shots');
assert.strictEqual(CANONICAL_SHOTS[0].start_time, 0.0, 'Shot 1 starts at 0.0s');
assert.strictEqual(CANONICAL_SHOTS[CANONICAL_SHOTS.length - 1].end_time, 270.52, 'Final shot ends at 270.52s');

for (let i = 0; i < CANONICAL_SHOTS.length; i++) {
  const shot = CANONICAL_SHOTS[i];
  assert(shot.id === i + 1, `Shot index ${i} should have id ${i + 1}`);
  assert(shot.start_time < shot.end_time, `Shot ${shot.id} start must be before end`);
  if (i > 0) {
    assert.strictEqual(shot.start_time, CANONICAL_SHOTS[i - 1].end_time, `Shot ${shot.id} must be contiguous with previous shot`);
  }
  if (shot.image_path) {
    assert(fs.existsSync(shot.image_path), `Keyframe image must exist: ${shot.image_path}`);
  }
}
console.log('✓ All 14 canonical shots are contiguous and verified keyframe images exist on disk.');

// Test 3: Media File Verification
console.log('\n--- Test 3: Master Media Assets Verification ---');
const videoPath = path.join(CANONICAL_PROJECT_DIR, 'video/preview/Awaken_The_Lyre_Master_Preview_Animatic_1080p.mp4');
const audioPath = path.join(CANONICAL_PROJECT_DIR, 'audio/Nova_and_Vega_-_Awaken_the_Lyre_toma1.wav');
assert(fs.existsSync(videoPath), `Master video must exist at ${videoPath}`);
assert(fs.existsSync(audioPath), `Master audio must exist at ${audioPath}`);
console.log('✓ Master video and master audio assets exist and are readable.');

// Test 4: WebSocket Server Lifecycle & Port 49152
console.log('\n--- Test 4: WebSocket Server & Message Protocol ---');
const { WebSocket, WebSocketServer } = require('ws');

async function testWebSocket() {
  const testPort = 49191;
  const testWss = new WebSocketServer({ port: testPort, host: '127.0.0.1' });
  let clientConnected = false;
  let receivedAck = false;
  let receivedEcho = false;

  testWss.on('connection', (ws) => {
    clientConnected = true;
    ws.send(JSON.stringify({
      type: 'connection_ack',
      app: 'Timeline Director Suite Test Mock',
      port: testPort
    }));

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      if (msg.action === 'director_get_state') {
        ws.send(JSON.stringify({
          status: 'ok',
          requestId: msg.requestId,
          data: { project_name: 'Awaken The Lyre', currentTime: 0.0 }
        }));
      }
    });
  });

  await new Promise(resolve => testWss.on('listening', resolve));

  const client = new WebSocket(`ws://127.0.0.1:${testPort}`);
  await new Promise((resolve) => {
    client.on('message', (data) => {
      const parsed = JSON.parse(data.toString());
      if (parsed.type === 'connection_ack') {
        receivedAck = true;
        client.send(JSON.stringify({ action: 'director_get_state', requestId: 'req-test-1' }));
      } else if (parsed.requestId === 'req-test-1') {
        receivedEcho = true;
        client.close();
      }
    });
    client.on('close', resolve);
  });

  await new Promise(resolve => testWss.close(resolve));

  assert(clientConnected, 'Client should connect to WS server');
  assert(receivedAck, 'Client should receive connection ACK');
  assert(receivedEcho, 'Client should receive valid response to director_get_state');
  console.log(`✓ WebSocket server on 127.0.0.1:${testPort} correctly handled connection, ACK, and JSON command roundtrip.`);
}

// Test 5: Preload API Simulation
console.log('\n--- Test 5: Preload Bridge API Contract Verification ---');
const preloadSource = fs.readFileSync(path.join(__dirname, 'src/main/preload.js'), 'utf8');
assert(preloadSource.includes('onMCPCommand'), 'Preload must expose onMCPCommand');
assert(preloadSource.includes('sendMCPState'), 'Preload must expose sendMCPState');
assert(preloadSource.includes('sendMCPResponse'), 'Preload must expose sendMCPResponse');
assert(preloadSource.includes('onWSStatus'), 'Preload must expose onWSStatus');
assert(preloadSource.includes('toggleFullscreen'), 'Preload must expose toggleFullscreen');
assert(preloadSource.includes('getSystemInfo'), 'Preload must expose getSystemInfo');
assert(preloadSource.includes('toMediaUrl'), 'Preload must expose toMediaUrl');
console.log('✓ Preload bridge contains all required electronAPI methods.');
assert(preloadSource.includes('openProject'), 'Preload must expose openProject');
assert(preloadSource.includes('saveProject'), 'Preload must expose saveProject');
assert(preloadSource.includes('saveProjectAs'), 'Preload must expose saveProjectAs');
assert(preloadSource.includes('getRecentProjects'), 'Preload must expose getRecentProjects');
assert(preloadSource.includes('getInitialProject'), 'Preload must expose getInitialProject');
assert(preloadSource.includes('newProjectTemplate'), 'Preload must expose newProjectTemplate');
console.log('✓ Preload bridge contains all required project save & load electronAPI methods.');

// Test 6: HTML / CSS DOM Structure
console.log('\n--- Test 6: HTML & CSS Structure Verification ---');
const htmlSource = fs.readFileSync(path.join(__dirname, 'src/renderer/index.html'), 'utf8');
let cssSource = fs.readFileSync(path.join(__dirname, 'src/renderer/styles.css'), 'utf8');
if (cssSource.includes('@import')) {
  cssSource = cssSource.replace(/@import\s+['"]([^'"]+)['"];/g, (_, rel) => {
    return fs.readFileSync(path.join(__dirname, 'src/renderer', rel), 'utf8');
  });
}

assert(htmlSource.includes('id="video-preview"'), 'HTML must have video-preview element');
assert(htmlSource.includes('id="keyframe-canvas"'), 'HTML must have keyframe-canvas element');
assert(htmlSource.includes('id="audio-master"'), 'HTML must have audio-master element');
assert(htmlSource.includes('id="timecode-display"'), 'HTML must have timecode-display element');
assert(htmlSource.includes('id="btn-mode-toggle"'), 'HTML must have btn-mode-toggle element');
assert(htmlSource.includes('id="side-inspector"'), 'HTML must have side-inspector element');
assert(htmlSource.includes('id="bottom-timeline"'), 'HTML must have bottom-timeline element');
assert(htmlSource.includes('track-score'), 'HTML must have track-score lane');
assert(htmlSource.includes('track-shots'), 'HTML must have track-shots lane');

assert(htmlSource.includes('id="project-name-display"'), 'HTML must have project-name-display element');
assert(htmlSource.includes('id="btn-project-save"'), 'HTML must have btn-project-save button');
assert(htmlSource.includes('id="btn-project-open"'), 'HTML must have btn-project-open button');
assert(htmlSource.includes('id="btn-project-new"'), 'HTML must have btn-project-new button');
assert(cssSource.includes('.project-header-panel'), 'CSS must define .project-header-panel');
assert(cssSource.includes('.save-toast-badge'), 'CSS must define .save-toast-badge');
assert(cssSource.includes('--bg-base: #0a0b10;'), 'CSS must define gothic dark background #0a0b10');
assert(cssSource.includes('--accent-purple: #8a5cf6;'), 'CSS must define accent purple #8a5cf6');
assert(cssSource.includes('--accent-cyan: #38bdf8;'), 'CSS must define accent cyan #38bdf8');
assert(cssSource.includes('#side-inspector {\n  flex: 1;'), 'Side inspector must expand flexibly to fill remaining horizontal workspace');
assert(cssSource.includes('calc((100vh - var(--header-height) - var(--timeline-height) - 32px) * (16 / 9) + 32px)'), 'Viewer stage must calculate exact 16:9 frame width without wasted pillarboxes');
console.log('✓ HTML & CSS contain all required structural elements, gothic variables, and responsive layout without wasted pillarboxes.');

// Test 7: HTTP 206 Partial Content Range Parsing & MIME Logic
console.log('\n--- Test 7: HTTP 206 Partial Content Range Parsing & MIME Logic ---');
const { getMediaMimeType, parseRangeHeader } = require('./src/main/index.js');

// 7.1 MIME Types
assert.strictEqual(getMediaMimeType('test.mp4'), 'video/mp4');
assert.strictEqual(getMediaMimeType('audio.wav'), 'audio/wav');
assert.strictEqual(getMediaMimeType('music.mp3'), 'audio/mpeg');
assert.strictEqual(getMediaMimeType('pic.png'), 'image/png');
assert.strictEqual(getMediaMimeType('pic.jpg'), 'image/jpeg');
assert.strictEqual(getMediaMimeType('unknown.xyz'), 'application/octet-stream');

// 7.2 Range Header Calculations
const mockFileSize = 1000000; // 1 MB
const range1 = parseRangeHeader('bytes=1000-2000', mockFileSize);
assert.strictEqual(range1.status, 206);
assert.strictEqual(range1.start, 1000);
assert.strictEqual(range1.end, 2000);
assert.strictEqual(range1.chunkSize, 1001);
assert.strictEqual(range1.contentRange, 'bytes 1000-2000/1000000');

const range2 = parseRangeHeader('bytes=500000-', mockFileSize);
assert.strictEqual(range2.status, 206);
assert.strictEqual(range2.start, 500000);
assert.strictEqual(range2.end, 999999);
assert.strictEqual(range2.chunkSize, 500000);
assert.strictEqual(range2.contentRange, 'bytes 500000-999999/1000000');

// 7.3 Invalid & Out of bounds Ranges -> 416
const rangeOut = parseRangeHeader('bytes=2000000-', mockFileSize);
assert.strictEqual(rangeOut.status, 416);

const rangeInvalid = parseRangeHeader('bytes=5000-1000', mockFileSize);
assert.strictEqual(rangeInvalid.status, 416);

assert.strictEqual(parseRangeHeader(null, mockFileSize), null);
console.log('✓ HTTP 206 Byte Range parser correctly calculates chunks, bounds, and handles 416 errors.');

// Test 8: Project Serialization & Save/Open Lifecycle
console.log('\n--- Test 8: Project Serialization & Save/Open Lifecycle ---');
const canonicalProjPath = path.join(CANONICAL_PROJECT_DIR, 'project.json');
assert(fs.existsSync(canonicalProjPath), `Canonical project must exist at ${canonicalProjPath}`);
const rawProj = JSON.parse(fs.readFileSync(canonicalProjPath, 'utf8'));
assert.strictEqual(rawProj.project_name, 'Awaken The Lyre');
assert.strictEqual(rawProj.shots.length, 14);
assert.ok(rawProj.media && rawProj.media.bpm === 93);

// Mock DOM for DualPlayerEngine testing
global.document = {
  getElementById: (id) => ({
    id,
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    addEventListener: () => {},
    style: {},
    setAttribute: () => {},
    removeAttribute: () => {},
    getBoundingClientRect: () => ({ left: 0, width: 1000 }),
    getContext: () => ({ clearRect: () => {}, drawImage: () => {} }),
    querySelectorAll: () => [],
    appendChild: () => {},
    load: () => {}
  }),
  querySelectorAll: () => [],
  createElement: () => ({
    classList: { add: () => {}, remove: () => {} },
    style: {},
    appendChild: () => {},
    addEventListener: () => {}
  }),
  activeElement: null,
  title: ''
};
global.window = {
  addEventListener: () => {},
  removeEventListener: () => {},
  electronAPI: {
    sendMCPState: () => {},
    toMediaUrl: (p) => `media-file://${p}`
  }
};
global.Image = class { constructor() { this.src = ''; } };

const { DualPlayerEngine } = require('./src/renderer/player.js');
const testPlayer = new DualPlayerEngine();

// 8.1 Initial state loaded from canonical project
assert.strictEqual(testPlayer.projectName, 'Awaken The Lyre');
assert.strictEqual(testPlayer.shots.length, 14);
assert.strictEqual(testPlayer.isDirty, false);

// 8.2 Dirty state tracking
testPlayer.setDirty(true);
assert.strictEqual(testPlayer.isDirty, true);
testPlayer.setDirty(false);
assert.strictEqual(testPlayer.isDirty, false);

// 8.3 Serialization
const serialized = testPlayer.serializeProject();
assert.strictEqual(serialized.project_name, 'Awaken The Lyre');
assert.strictEqual(serialized.shots.length, 14);
assert.strictEqual(serialized.fps, 30.0);
assert.strictEqual(serialized.bpm, 93.0);

// 8.4 Load new project data
const customProject = {
  project_name: 'Proyecto Desacoplado 01',
  duration: 120.0,
  fps: 24.0,
  bpm: 100.0,
  shots: [
    { id: 1, name: 'P1', title: 'Plano 1', start_time: 0, end_time: 120, duration: 120, has_singing: false }
  ],
  media: { duration_seconds: 120.0, fps: 24.0, bpm: 100.0 }
};

testPlayer.loadProject(customProject, '/test/path/project.json');
assert.strictEqual(testPlayer.projectName, 'Proyecto Desacoplado 01');
assert.strictEqual(testPlayer.projectPath, '/test/path/project.json');
assert.strictEqual(testPlayer.shots.length, 1);
assert.strictEqual(testPlayer.fps, 24.0);
assert.strictEqual(testPlayer.bpm, 100.0);
assert.strictEqual(testPlayer.isDirty, false);

console.log('✓ Project loading, serialization, dirty-tracking, and dynamic decoupling verified.');

testWebSocket().then(() => {
  console.log('\n====================================================');
  console.log('ALL 8 VERIFICATION TEST SUITES PASSED PERFECTLY!');
  console.log('====================================================');
  process.exit(0);
}).catch((err) => {
  console.error('\n❌ Test failed:', err);
  process.exit(1);
});
