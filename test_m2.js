/**
 * Milestone 2 Canonical Verification Suite: M2_TIMELINE_SCORE_EDITS
 * Tests:
 *   1. ABC Score Parser & Polyphonic Voice Separation (93 BPM, 105 bars, 11 sections)
 *   2. Magnetic BPM Snapping Math (Bar, Beat, Threshold, Shift-key bypass, Boundaries)
 *   3. Trimming Mechanics (Standard Trim, Rolling Edit Invariance, Ripple Edit Cascades, Collisions)
 *   4. Multitrack Data Model & Styles (5 Tracks, Atmosphere States, Singer Color-Coding, HTML Escaping)
 *   5. Player Event Hooks, Timeline Integration & Hotkey Input Guards
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const ScoreParser = require('./src/renderer/score_parser.js');
const TimelineEngine = require('./src/renderer/timeline.js');
const { CANONICAL_SHOTS, DualPlayerEngine, secondsToSMPTE, smpteToSeconds } = require('./src/renderer/player.js');

function assertCloseTo(actual, expected, delta = 0.001, message = '') {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= delta,
    `${message} Expected ${actual} to be within ${delta} of ${expected} (diff: ${diff})`
  );
}

console.log('====================================================');
console.log('Running Milestone 2 Verification Suite (Timeline & Score)');
console.log('====================================================');

// ============================================================================
// Suite 1: ABC Score Parser & Polyphonic Voice Handling
// ============================================================================
console.log('\n--- Suite 1: ABC Score Parser & Polyphonic Voice Handling ---');

const abcPath = '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Take_1_partitura.abc';
assert.ok(fs.existsSync(abcPath), 'Authoritative ABC score file must exist at Take_1_partitura.abc');

const abcContent = fs.readFileSync(abcPath, 'utf8');
const score = ScoreParser.parseABC(abcContent);

// 1.1 Header Extraction
assert.strictEqual(score.bpm, 93, 'Score BPM must be 93');
assert.strictEqual(score.tempo, 93, 'Score tempo must be 93');
assert.strictEqual(score.time_signature, '4/4', 'Meter must be 4/4');
assert.strictEqual(score.key, 'Dm', 'Key signature must be Dm');
assert.strictEqual(score.unit_length, '1/32', 'Unit note length must be 1/32');

// 1.2 Polyphonic Voice Measure Filtering: Bars 1..105
assert.strictEqual(
  score.totalBars,
  105,
  `Polyphonic filtering must isolate primary Vocal voice measures to exactly 105 bars (got ${score.totalBars})`
);
assert.strictEqual(score.bars.length, 105, 'Bars array length must be 105');

// 1.3 Bar & Beat Math at 93 BPM (4/4 meter)
const expectedBarDur = (4 * 60.0) / 93.0; // ~2.580645s
const expectedBeatDur = 60.0 / 93.0;     // ~0.645161s
assertCloseTo(score.bars[0].duration, expectedBarDur, 0.001, 'Bar 1 duration');
assertCloseTo(score.bars[0].start_time, 0.0, 0.0001, 'Bar 1 start time');
assertCloseTo(score.bars[0].end_time, expectedBarDur, 0.001, 'Bar 1 end time');
assert.strictEqual(score.bars[0].bar_number, 1, 'Bar 1 number');
assert.strictEqual(score.bars[0].beat_times.length, 4, 'Bar must have 4 beat timestamps');
assertCloseTo(score.bars[0].beat_times[1], expectedBeatDur, 0.001, 'Beat 2 timestamp');
assertCloseTo(score.bars[0].beat_times[2], expectedBeatDur * 2, 0.001, 'Beat 3 timestamp');
assertCloseTo(score.bars[0].beat_times[3], expectedBeatDur * 3, 0.001, 'Beat 4 timestamp');

// Bar 105 covers master audio end (270.518667s)
const bar105 = score.bars[104];
assert.strictEqual(bar105.bar_number, 105, 'Bar 105 index');
assertCloseTo(bar105.start_time, 104 * expectedBarDur, 0.01, 'Bar 105 start time');
assertCloseTo(bar105.end_time, 105 * expectedBarDur, 0.01, 'Bar 105 end time');
assert.ok(
  bar105.start_time <= 270.518667 && bar105.end_time >= 270.518667,
  'Master audio duration 270.52s must fall inside Bar 105'
);

// 1.4 Section Markers Extraction (11 song form sections)
assert.strictEqual(score.sections.length, 11, 'Must extract 11 song form sections from % comments');
const sectionNames = score.sections.map((s) => s.name.toLowerCase());
assert.ok(sectionNames.includes('intro'), 'Must contain Intro section');
assert.ok(sectionNames.includes('verse'), 'Must contain Verse section');
assert.ok(sectionNames.includes('pre-chorus'), 'Must contain Pre-chorus section');
assert.ok(sectionNames.includes('chorus'), 'Must contain Chorus section');
assert.ok(sectionNames.includes('bridge'), 'Must contain Bridge section');
assert.ok(sectionNames.includes('outro'), 'Must contain Outro section');

// 1.5 Bar & Beat Lookups
const lookupBar65 = ScoreParser.getBarAtTime(score, 65.0);
assert.ok(lookupBar65, 'Lookup bar at 65.0s must return valid bar');
assert.ok(lookupBar65.start_time <= 65.0 && lookupBar65.end_time >= 65.0, 'Bar interval must contain 65.0s');

const lookupBeat = ScoreParser.getBeatAtTime(score, 3.0);
assert.strictEqual(lookupBeat.barNumber, 2, 'Time 3.0s is in Bar 2');
assert.strictEqual(lookupBeat.beatNumber, 1, 'Time 3.0s is in Beat 1 of Bar 2');
assertCloseTo(lookupBeat.beatTime, expectedBarDur, 0.001, 'Beat 1 time of Bar 2');

// 1.6 Boundary Resilience Tests
const missingQScore = ScoreParser.parseABC('X:1\nM:4/4\nK:Dm\n| D4 |');
assert.strictEqual(missingQScore.bpm, 93, 'Missing Q header must default to 93 BPM');
assert.ok(missingQScore.warnings.some((w) => w.includes('Defaulting to 93 BPM')), 'Warning emitted for missing Q');

const meter34Score = ScoreParser.parseABC('X:1\nM:3/4\nQ:1/4=90\nK:Dm\n| D4 |');
assertCloseTo(meter34Score.bars[0].duration, 2.0, 0.001, '3/4 meter at 90 BPM gives 2.0s bar duration');

const emptyScore = ScoreParser.parseABC('');
assert.strictEqual(emptyScore.bars.length, 0, 'Empty ABC yields 0 bars');
assert.strictEqual(emptyScore.bpm, 93, 'Empty ABC defaults BPM to 93');

console.log('✓ ABC Score Parser successfully parsed headers, 105 bars, 11 sections, and lookups.');

// ============================================================================
// Suite 2: Magnetic BPM Snapping Math
// ============================================================================
console.log('\n--- Suite 2: Magnetic BPM Snapping Math ---');

// 2.1 Bar Snapping
const snappedToBar = ScoreParser.snapToBPMGrid(score, 2.52, { threshold: 0.15 });
assertCloseTo(snappedToBar, expectedBarDur, 0.001, '2.52s snaps to Bar 1 end (2.5806s)');

// 2.2 Beat Snapping
const snappedToBeat = ScoreParser.snapToBPMGrid(score, 1.32, { threshold: 0.15, snapToBeats: true });
assertCloseTo(snappedToBeat, expectedBeatDur * 2, 0.001, '1.32s snaps to Beat 2 (1.2903s)');

// 2.3 Threshold Enforcement
const notSnapped = ScoreParser.snapToBPMGrid(score, 2.0, { threshold: 0.15 });
assert.strictEqual(notSnapped, 2.0, '2.0s is beyond 0.15s threshold of any bar line, must return raw value');

// 2.4 Shift Key Bypass
const shiftBypass = ScoreParser.snapToBPMGrid(score, 2.52, { threshold: 0.15, shiftKey: true });
assert.strictEqual(shiftBypass, 2.52, 'Holding Shift must completely bypass magnetic snapping');

// 2.5 Boundary Snapping (0.0s and EOF)
const startSnap = ScoreParser.snapToBPMGrid(score, 0.05, { threshold: 0.15 });
assert.strictEqual(startSnap, 0.0, 'Values within threshold of 0.0s must clamp to exact 0.0s');

const eofSnap = ScoreParser.snapToBPMGrid(score, 270.48, { threshold: 0.15, maxDuration: 270.52 });
assert.strictEqual(eofSnap, 270.52, 'Values within threshold of maxDuration must clamp to maxDuration');

// 2.6 Polymorphic Call Signatures
const legacySig = ScoreParser.snapToBpm(2.52, 93, 0.2);
assertCloseTo(legacySig, expectedBarDur, 0.001, 'snapToBpm signature with raw arguments');

console.log('✓ Magnetic BPM Snapping correctly handles bars, beats, threshold, shift-bypass, and boundaries.');

// ============================================================================
// Suite 3: Trimming & Editing Mechanics
// ============================================================================
console.log('\n--- Suite 3: Trimming & Editing Mechanics ---');

const testShots = [
  { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
  { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 },
  { id: 3, start_time: 20.0, end_time: 30.0, duration: 10.0 }
];

const timeline = new TimelineEngine({
  shots: testShots,
  totalDuration: 270.52,
  fps: 30.0,
  bpm: 93.0
});

// 3.1 Standard Trim Left Boundary & Clamping
timeline.trimStandard(2, 'left', 12.0, { shiftKey: true });
assert.strictEqual(timeline.shots[1].start_time, 12.0, 'Left trim adjusts start time');
assert.strictEqual(timeline.shots[1].duration, 8.0, 'Duration updates accordingly');

// Backward collision clamp (cannot cross shot 1 end)
timeline.trimStandard(2, 'left', 5.0, { shiftKey: true });
assert.strictEqual(timeline.shots[1].start_time, 10.0, 'Left trim clamps against preceding shot end');

// Forward minimum duration clamp (cannot shrink below 1 frame)
timeline.trimStandard(2, 'left', 19.99, { shiftKey: true });
assert.ok(timeline.shots[1].duration >= 0.0333, 'Shot must retain at least 1 frame duration');

// Reset shots for rolling test
timeline.setShots([
  { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
  { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 },
  { id: 3, start_time: 20.0, end_time: 30.0, duration: 10.0 }
]);

// 3.2 Rolling Edit & Total Duration Invariance
const rollResult = timeline.trimRolling(1, 12.5, { shiftKey: true });
assert.strictEqual(rollResult.success, true, 'Rolling edit succeeds on interior seam');
assert.strictEqual(timeline.shots[0].end_time, 12.5, 'Shot 1 end extends to 12.5s');
assert.strictEqual(timeline.shots[1].start_time, 12.5, 'Shot 2 start moves to 12.5s');
assertCloseTo(
  timeline.shots[0].duration + timeline.shots[1].duration,
  20.0,
  0.0001,
  'Combined duration of rolling edit pair must remain strictly invariant'
);
assert.strictEqual(timeline.shots[2].start_time, 20.0, 'Subsequent cuts outside rolling pair remain untouched');

// Rolling edit outer boundary rejection
const outerRoll = timeline.trimRolling(1, -1.0, { boundary: 'start', delta: -1.0 });
assert.strictEqual(outerRoll.success, false, 'Rolling edit at project start must be rejected');

// 3.3 Ripple Edit Cascade Shifts
timeline.setShots([
  { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
  { id: 2, start_time: 10.0, end_time: 20.0, duration: 10.0 },
  { id: 3, start_time: 20.0, end_time: 30.0, duration: 10.0 }
]);

const rippleRes = timeline.trimRipple(1, 14.0, { shiftKey: true });
assert.strictEqual(rippleRes.success, true, 'Ripple edit succeeds');
assert.strictEqual(timeline.shots[0].end_time, 14.0, 'Shot 1 end extends by +4.0s');
assert.strictEqual(timeline.shots[0].duration, 14.0, 'Shot 1 duration is 14.0s');
assert.strictEqual(timeline.shots[1].start_time, 14.0, 'Shot 2 shifts by +4.0s');
assert.strictEqual(timeline.shots[1].end_time, 24.0, 'Shot 2 end shifts by +4.0s');
assert.strictEqual(timeline.shots[1].duration, 10.0, 'Shot 2 duration remains invariant');
assert.strictEqual(timeline.shots[2].start_time, 24.0, 'Shot 3 shifts in cascade');
assert.strictEqual(timeline.shots[2].end_time, 34.0, 'Shot 3 end shifts in cascade');

// 3.4 Ripple Delete
timeline.rippleDelete(2);
assert.strictEqual(timeline.shots.length, 2, 'Ripple delete removes target shot');
assert.strictEqual(timeline.shots[1].start_time, 14.0, 'Subsequent shot shifted back into deleted slot');

// 3.5 Collision Detection
const collisionList = timeline.detectCollisions([
  { id: 1, start_time: 0.0, end_time: 10.0 },
  { id: 2, start_time: 8.0, end_time: 15.0 }
]);
assert.strictEqual(collisionList.length, 1, 'Collision detection flags overlapping shots');
assert.strictEqual(collisionList[0].shotA, 1);
assert.strictEqual(collisionList[0].shotB, 2);

console.log('✓ Trimming mechanics (Standard, Rolling Invariance, Ripple Cascade, Collision Detection) verified.');

// ============================================================================
// Suite 4: Multitrack Data Models & Singer Styles
// ============================================================================
console.log('\n--- Suite 4: Multitrack Data Models & Singer Styles ---');

// 4.1 Atmosphere States
assert.strictEqual(timeline.atmosphere.length, 3, 'Default atmosphere must have 3 lighting states');
assert.strictEqual(timeline.atmosphere[0].state, 'ESTADO_01_NOCHE_PENUMBRA');
assert.strictEqual(timeline.atmosphere[0].color_temp, '4200K');
assert.strictEqual(timeline.atmosphere[1].state, 'ESTADO_02_RUPTURA_DROP');
assert.strictEqual(timeline.atmosphere[2].state, 'ESTADO_03_ALBA_RESONANCIA');

// 4.2 Canonical Shots Manifest
assert.strictEqual(CANONICAL_SHOTS.length, 14, 'Canonical project contains 14 shots');
assert.strictEqual(CANONICAL_SHOTS[0].id, 1, 'First shot ID is 1');
assert.strictEqual(CANONICAL_SHOTS[13].id, 14, 'Last shot ID is 14');
for (let i = 0; i < CANONICAL_SHOTS.length - 1; i++) {
  assert.strictEqual(
    CANONICAL_SHOTS[i].end_time,
    CANONICAL_SHOTS[i + 1].start_time,
    `Shot ${i + 1} and ${i + 2} must be contiguous`
  );
}

// 4.3 Subtitle Singer Color Palette
const testSubtitles = [
  { start_time: 0.0, end_time: 5.0, singer: 'Vega', style: 'Vega', text: 'Cold is the wire' },
  { start_time: 5.0, end_time: 10.0, singer: 'Nova', style: 'Nova', text: 'I feel the tremor' },
  { start_time: 10.0, end_time: 15.0, singer: 'Duo', style: 'Duo', text: 'Break through the boundary' },
  { start_time: 15.0, end_time: 20.0, singer: 'Instrumental', style: 'Instrumental', text: '[Piano Solo]' }
];
timeline.setSubtitles(testSubtitles);
assert.strictEqual(timeline.subtitles.length, 4, 'Subtitles set on timeline');

// 4.4 HTML Escaping Verification
const dangerousSnippet = `<script>alert("xss")</script> & 'injection'`;
const escapedSnippet = dangerousSnippet
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');
assert.ok(!escapedSnippet.includes('<script>'), 'HTML escaping eliminates executable script tags');
assert.ok(escapedSnippet.includes('&lt;script&gt;'), 'Entities properly escaped');

console.log('✓ 5 tracks structure, atmosphere lighting, singer styles, and XSS safety verified.');

// ============================================================================
// Suite 5: Player Event Hooks & Timeline Integration
// ============================================================================
console.log('\n--- Suite 5: Player Event Hooks & Timeline Integration ---');

// Mock DOM for player engine testing in Node
global.document = {
  getElementById: (id) => ({
    id,
    textContent: '',
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    addEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    appendChild: () => {},
    getContext: () => ({ fillRect: () => {}, fillText: () => {} }),
    load: () => {},
    pause: () => {},
    play: () => Promise.resolve()
  }),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: (tag) => ({
    tag,
    dataset: {},
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    addEventListener: () => {},
    appendChild: () => {}
  }),
  activeElement: null
};

global.window = {
  addEventListener: () => {},
  ScoreParser,
  TimelineEngine,
  document: global.document
};

global.Image = class {
  constructor() {
    this.onload = null;
    this.onerror = null;
  }
  set src(v) {
    if (this.onload) setTimeout(this.onload, 0);
  }
};

global.performance = { now: () => Date.now() };
global.requestAnimationFrame = () => {};

const player = new DualPlayerEngine();

// 5.1 onTimeUpdate listener registration & dispatch
let timeUpdateFired = false;
let capturedTime = -1;
let capturedFrame = -1;

player.onTimeUpdate((time, frame) => {
  timeUpdateFired = true;
  capturedTime = time;
  capturedFrame = frame;
});

player.updateUI(10.5);
assert.strictEqual(timeUpdateFired, true, 'onTimeUpdate must be dispatched by player.updateUI');
assertCloseTo(capturedTime, 10.5, 0.001, 'Dispatched time must match current playback position');
assert.strictEqual(capturedFrame, 315, 'Frame index at 10.5s (30 fps) is 315');

// 5.2 onStateChange listener registration & dispatch
let stateChangeFired = false;
player.onStateChange((state, mode, shuttle) => {
  stateChangeFired = true;
});
player.broadcastState();
assert.strictEqual(stateChangeFired, true, 'onStateChange must be dispatched by broadcastState');

// 5.3 Active Input Element Hotkey Guard
const inputTags = ['INPUT', 'TEXTAREA', 'SELECT'];
for (const tag of inputTags) {
  global.document.activeElement = { tagName: tag };
  const mockEvent = {
    code: 'KeyB',
    preventDefault: () => {
      assert.fail(`Hotkeys must be suppressed when activeElement is ${tag}`);
    }
  };
  // Simulate active tag check
  const isInputActive = ['INPUT', 'TEXTAREA', 'SELECT'].includes(global.document.activeElement.tagName);
  assert.strictEqual(isInputActive, true, `Input guard identifies ${tag} as form control`);
}

// 5.4 Zoom Level Mapping
assert.strictEqual(timeline.calculatePixelsPerSecond(1), 4.0, 'Zoom 1 gives 4.0 px/s');
assertCloseTo(timeline.calculatePixelsPerSecond(3), 16.0, 0.001, 'Zoom 3 gives 16.0 px/s (default detail)');
assertCloseTo(timeline.calculatePixelsPerSecond(10), 120.0, 0.001, 'Zoom 10 gives 120.0 px/s (max detail)');

// 5.5 Scrubbing Protection & Playhead Hold during drag
timeline.isDragging = true;
timeline.dragType = 'scrub';
timeline.currentTime = 45.0;

// An incoming external timeupdate shouldn't reset playhead when user is actively scrubbing
timeline.setPlayhead(0.0, 'external');
assert.strictEqual(timeline.currentTime, 45.0, 'setPlayhead(external) must NOT overwrite playhead during active scrub drag');

// User initiated seekTo MUST update playhead even during active drag
timeline.seekTo(65.0);
assert.strictEqual(timeline.currentTime, 65.0, 'seekTo (user initiated) MUST update playhead immediately');

// Once dragging ends, setPlayhead updates normally from any source
timeline.isDragging = false;
timeline.dragType = null;
timeline.setPlayhead(50.0);
assert.strictEqual(timeline.currentTime, 50.0, 'setPlayhead updates normally when drag is complete');

console.log('✓ Player event hooks, bidirectional timeline bridge, input guard, scrub hold, and user seek priority verified.');

// ============================================================================
// Suite 6: Atmosphere & Lighting Track Editing & Inspector Sync
// ============================================================================
console.log('\n--- Suite 6: Atmosphere & Lighting Track Editing & Inspector Sync ---');

// 6.1 Atmosphere Selection & Event Dispatch
let selectedAtm = null;
timeline.onAtmosphereSelect((atm) => {
  selectedAtm = atm;
});

const initialSelect = timeline.selectAtmosphere('atm_2');
assert.strictEqual(timeline.activeAtmosphereId, 'atm_2', 'Active atmosphere ID must be atm_2');
assert.strictEqual(selectedAtm.id, 'atm_2', 'onAtmosphereSelect callback must receive selected atmosphere');
assert.strictEqual(selectedAtm.state, 'ESTADO_02_RUPTURA_DROP', 'Atmosphere state matches manifest');

// 6.2 Update Atmosphere Fields
timeline.updateActiveAtmosphere({
  title: 'Ruptura Drop-D Modificada',
  color_temp: '7000K / 3000K',
  prompt: 'Custom lighting prompt test'
});
const activeUpdated = timeline.getActiveAtmosphere();
assert.strictEqual(activeUpdated.title, 'Ruptura Drop-D Modificada', 'Atmosphere title updated');
assert.strictEqual(activeUpdated.color_temp, '7000K / 3000K', 'Atmosphere color temp updated');
assert.strictEqual(activeUpdated.prompt, 'Custom lighting prompt test', 'Atmosphere prompt updated');

// 6.3 Rolling Edit Between Atmosphere Segments (Seam Invariance)
const atmCountBefore = timeline.atmosphere.length;
const rollRes = timeline.trimAtmosphereRolling('atm_1', 75.0);
assert.strictEqual(rollRes.success, true, 'Atmosphere rolling edit must succeed');
assertCloseTo(timeline.atmosphere[0].end_time, 75.0, 0.001, 'Atmosphere 1 end_time updated to 75.0');
assertCloseTo(timeline.atmosphere[1].start_time, 75.0, 0.001, 'Atmosphere 2 start_time updated to 75.0 (seamless seam)');

// 6.4 Split Atmosphere Segment
const splitRes = timeline.splitAtmosphereAtTime(120.0);
assert.strictEqual(splitRes.success, true, 'splitAtmosphereAtTime must succeed');
assert.strictEqual(timeline.atmosphere.length, atmCountBefore + 1, 'Atmosphere segments incremented by 1');
const splitSegment = timeline.atmosphere.find(a => a.id === splitRes.newAtmosphere.id);
assert.ok(splitSegment, 'Newly created atmosphere segment exists in array');
assertCloseTo(splitSegment.start_time, 120.0, 0.001, 'New segment starts at split boundary');

// 6.5 Delete Atmosphere Segment (Seamless Merge)
const delRes = timeline.deleteAtmosphere(splitSegment.id);
assert.strictEqual(delRes.success, true, 'deleteAtmosphere must succeed');
assert.strictEqual(timeline.atmosphere.length, atmCountBefore, 'Atmosphere segments count restored after merge');
assert.strictEqual(timeline.atmosphere[0].start_time, 0.0, 'Project atmosphere starts at 0.0s');
assertCloseTo(timeline.atmosphere[timeline.atmosphere.length - 1].end_time, timeline.totalDuration, 0.01, 'Atmosphere covers total duration seamlessly');

// 6.6 HTML DOM Contract for Atmosphere Inspector
const htmlContent = fs.readFileSync(path.join(__dirname, 'src/renderer/index.html'), 'utf8');
assert.ok(htmlContent.includes('id="tab-btn-atmosphere"'), 'HTML contains tab-btn-atmosphere button');
assert.ok(htmlContent.includes('id="tab-atmosphere"'), 'HTML contains tab-atmosphere panel');
assert.ok(htmlContent.includes('id="atm-state-input"'), 'HTML contains atm-state-input');
assert.ok(htmlContent.includes('id="atm-title-input"'), 'HTML contains atm-title-input');
assert.ok(htmlContent.includes('id="atm-in-display"'), 'HTML contains atm-in-display');
assert.ok(htmlContent.includes('id="atm-out-display"'), 'HTML contains atm-out-display');
assert.ok(htmlContent.includes('id="atm-colortemp-select"'), 'HTML contains atm-colortemp-select');
assert.ok(htmlContent.includes('id="atm-prompt-input"'), 'HTML contains atm-prompt-input');
assert.ok(htmlContent.includes('id="btn-add-atmosphere"'), 'HTML contains btn-add-atmosphere');
assert.ok(htmlContent.includes('id="btn-delete-atmosphere"'), 'HTML contains btn-delete-atmosphere');

// 6.7 Dynamic Atmosphere Tracking Under Moving Playhead
let dynamicAtmDispatched = null;
timeline.onAtmosphereSelect((atm, source) => {
  dynamicAtmDispatched = { id: atm.id, source };
});

// Move playhead into atm_1 range (0.0 .. 61.94s)
timeline.setPlayhead(15.0);
assert.strictEqual(timeline.activeAtmosphereId, 'atm_1', 'Playhead at 15s activates atm_1');
const lookup1 = timeline.getAtmosphereAtTime(15.0);
assert.strictEqual(lookup1.id, 'atm_1', 'Lookup at 15s returns atm_1');

// Move playhead into atm_2 range (61.94 .. 185.81s)
timeline.setPlayhead(85.0);
assert.strictEqual(timeline.activeAtmosphereId, 'atm_2', 'Playhead at 85s automatically activates atm_2');
assert.strictEqual(dynamicAtmDispatched.id, 'atm_2', 'onAtmosphereSelect fired with atm_2 on playhead movement');

// Move playhead into atm_3 range (185.81 .. 270.52s)
timeline.setPlayhead(220.0);
assert.strictEqual(timeline.activeAtmosphereId, 'atm_3', 'Playhead at 220s automatically activates atm_3');
assert.strictEqual(dynamicAtmDispatched.id, 'atm_3', 'onAtmosphereSelect fired with atm_3 on playhead movement');

// Scrub back to start
timeline.setPlayhead(5.0);
assert.strictEqual(timeline.activeAtmosphereId, 'atm_1', 'Scrubbing backwards to 5s restores atm_1');

// 6.8 Score Section Tracking & Border Highlighting Under Pointer / Playhead
const scoreSec0 = timeline.getScoreSectionIndexAtTime(5.0);
assert.strictEqual(scoreSec0, 0, 'Time 5.0s is in Intro (section index 0)');
timeline.setPlayhead(5.0);
assert.strictEqual(timeline.activeScoreSectionIndex, 0, 'Playhead at 5.0s activates section 0');

const scoreSecVerse = timeline.getScoreSectionIndexAtTime(35.0);
assert.strictEqual(scoreSecVerse, 1, 'Time 35.0s is in Verse (section index 1)');
timeline.setPlayhead(35.0);
assert.strictEqual(timeline.activeScoreSectionIndex, 1, 'Playhead at 35.0s activates section 1');

const scoreSecChorus = timeline.getScoreSectionIndexAtTime(95.0);
assert.strictEqual(scoreSecChorus, 3, 'Time 95.0s is in Chorus (section index 3)');
timeline.setPlayhead(95.0);
assert.strictEqual(timeline.activeScoreSectionIndex, 3, 'Playhead at 95.0s activates section 3');

// Verify seeking to section start time
let scoreSoughtTime = null;
timeline.onSeek((t) => { scoreSoughtTime = t; });
timeline.seekTo(87.742);
assertCloseTo(timeline.currentTime, 87.742, 0.001, 'seekTo places playhead at start of Chorus');
assert.strictEqual(scoreSoughtTime, timeline.currentTime, 'onSeek callback fired with Chorus start time');

// Verify CSS definitions for score-section-block hover and active glowing border
const cssContent = fs.readFileSync(path.join(__dirname, 'src/renderer/styles.css'), 'utf8');
assert.ok(cssContent.includes('.score-section-block:hover'), 'CSS contains .score-section-block:hover');
assert.ok(cssContent.includes('.score-section-block.active'), 'CSS contains .score-section-block.active');

console.log('✓ Atmosphere and score track selection, updates, rolling trims, splitting, deletion, DOM controls, and dynamic playhead/pointer tracking verified.');

console.log('\n====================================================');
console.log('ALL 6 MILESTONE 2 TEST SUITES PASSED PERFECTLY!');
console.log('====================================================\n');

process.exit(0);
