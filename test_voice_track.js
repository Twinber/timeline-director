/**
 * Test Suite: Voice Track, Dynamic Cast Colors, Overlap Lanes & Razor Split
 */
const assert = require('assert');
const path = require('path');
const fs = require('fs');

// Mock browser environment
global.window = global;
global.document = {
  activeElement: null,
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: (id) => {
    return {
      id,
      style: {},
      classList: {
        add: () => {},
        remove: () => {},
        toggle: () => {},
        contains: () => false
      },
      querySelectorAll: () => [],
      addEventListener: () => {},
      appendChild: () => {},
      setAttribute: () => {},
      removeAttribute: () => {}
    };
  },
  createElement: (tag) => {
    return {
      tagName: tag.toUpperCase(),
      style: {},
      classList: {
        classes: new Set(),
        add: function(c) { this.classes.add(c); },
        remove: function(c) { this.classes.delete(c); },
        toggle: function(c, val) { if (val !== undefined) { val ? this.classes.add(c) : this.classes.delete(c); } else { this.classes.has(c) ? this.classes.delete(c) : this.classes.add(c); } },
        contains: function(c) { return this.classes.has(c); }
      },
      dataset: {},
      appendChild: () => {},
      addEventListener: () => {},
      setAttribute: () => {},
      removeAttribute: () => {}
    };
  }
};

const TimelineEngine = require('./src/renderer/timeline.js');
const CastManager = require('./src/renderer/cast_manager.js');

console.log('====================================================');
console.log('Running Voice Track & Multitrack Vocal Test Suite');
console.log('====================================================');

// Setup Cast
const cast = new CastManager();
cast.addCharacter('Vega', { name: 'Vega', color: '#f43f5e', role: 'Voz Principal (Contralto)' });
cast.addCharacter('Nova', { name: 'Nova', color: '#38bdf8', role: 'Segunda Voz (Soprano)' });
cast.addCharacter('Twinber', { name: 'Twinber', color: '#a855f7', role: 'Creador' });
global.window.castManager = cast;

// 1. Instantiation
const engine = new TimelineEngine({
  totalDuration: 270.52,
  fps: 30,
  bpm: 93,
  shots: [{ id: 1, start_time: 0, end_time: 10 }],
  subtitles: [
    { start_time: 21.0, end_time: 41.0, singer: 'Vega', text: 'Cold is the wire, silent is the stone' },
    { start_time: 30.0, end_time: 45.0, singer: 'Nova', text: 'Harmonía en contrapunto' }, // Overlaps with Vega [30-41]
    { start_time: 50.0, end_time: 60.0, singer: 'Twinber', text: 'Solo instrumental hablado' } // No overlap
  ]
});

console.log('--- Test 1: TimelineEngine Voice Track Initialization ---');
assert.strictEqual(engine.subtitles.length, 3, 'Engine should have 3 initial vocal segments');
assert.strictEqual(engine.selectedVoiceIndex, -1, 'Initial selectedVoiceIndex should be -1');
console.log('✓ Initial vocal segments registered correctly');

console.log('--- Test 2: Voice Selection ---');
let emittedSeg = null;
let emittedIdx = -1;
engine.onVoiceSelect((seg, idx) => {
  emittedSeg = seg;
  emittedIdx = idx;
});

engine.selectVoice(0);
assert.strictEqual(engine.selectedVoiceIndex, 0, 'selectedVoiceIndex should be 0');
assert.strictEqual(emittedSeg.singer, 'Vega', 'Selected segment singer should be Vega');
assert.strictEqual(emittedIdx, 0, 'Emitted index should be 0');

// When selectVoice is called with seekToStart = true
engine.currentTime = 0;
engine.selectVoice(0, true);
assert.strictEqual(engine.currentTime, 21.0, 'Playhead should seek to segment start_time (21.0s)');
console.log('✓ selectVoice correctly updates state, invokes callbacks, and seeks to start_time when requested');

console.log('--- Test 3: Change Singer & Dynamic Color Mapping ---');
let changeEmitted = false;
engine.onVoiceChange(() => {
  changeEmitted = true;
});

engine.updateVoiceSinger(0, 'Nova');
assert.strictEqual(engine.subtitles[0].singer, 'Nova', 'Singer should be updated to Nova');
assert.strictEqual(changeEmitted, true, 'onVoiceChange should have been triggered');
console.log('✓ updateVoiceSinger correctly updates singer and notifies project');

console.log('--- Test 4: Razor Split (Cuchilla) Tool ---');
// Split Nova's segment [21.0 - 41.0] at playhead time 28.50s
const splitSuccess = engine.splitVoiceSegment(28.50);
assert.strictEqual(splitSuccess, true, 'splitVoiceSegment should succeed inside segment bounds');
assert.strictEqual(engine.subtitles.length, 4, 'Should now have 4 vocal segments after split');
assert.strictEqual(engine.subtitles[0].start_time, 21.0, 'First half start time should remain 21.0');
assert.strictEqual(engine.subtitles[0].end_time, 28.5, 'First half end time should be split point 28.5');
assert.strictEqual(engine.subtitles[1].start_time, 28.5, 'Second half start time should be split point 28.5');
assert.strictEqual(engine.subtitles[1].end_time, 41.0, 'Second half end time should be original end 41.0');
assert.strictEqual(engine.selectedVoiceIndex, 1, 'Second half should be automatically selected');
console.log('✓ Razor split (Cuchilla) partitions verse cleanly and selects second half');

console.log('--- Test 5: Reassign Split Half to another Singer ---');
// Reassign the second half to Vega
engine.updateVoiceSinger(1, 'Vega');
assert.strictEqual(engine.subtitles[1].singer, 'Vega', 'Second half should now be assigned to Vega');
console.log('✓ Second half reassigned to Vega successfully');

console.log('--- Test 6: Delete Voice Segment ---');
const delSuccess = engine.deleteVoiceSegment(1);
assert.strictEqual(delSuccess, true, 'deleteVoiceSegment should return true');
assert.strictEqual(engine.subtitles.length, 3, 'Should have 3 segments after deletion');
assert.strictEqual(engine.selectedVoiceIndex, -1, 'Selection should reset to -1 after deletion');
console.log('✓ deleteVoiceSegment correctly removes segment and resets selection');

console.log('--- Test 7: GANTT Multi-Lane Franjas ---');
let lanes = engine.getVoiceLanes();
assert.ok(Array.isArray(lanes), 'Lanes must be an array');
assert.ok(lanes.includes('Nova'), 'Lanes should include Nova');
assert.ok(lanes.includes('Twinber'), 'Lanes should include Twinber');

// Reassign segment 0 back to Vega: Vega should immediately gain a GANTT lane
engine.updateVoiceSinger(0, 'Vega');
lanes = engine.getVoiceLanes();
assert.ok(lanes.includes('Vega'), 'Lanes should include Vega after assignment');
console.log(`✓ GANTT multi-lane horizontal franjas calculated: [${lanes.join(', ')}]`);

console.log('--- Test 8: Free Trimming (In & Out Points) ---');
// Subtitle 0 is currently: [21.0, 28.5]
// Trim In (left) freely to 19.45s
engine.trimVoice(0, 'left', 19.45);
assert.strictEqual(engine.subtitles[0].start_time, 19.45, 'start_time should freely trim to 19.45s');

// Trim Out (right) freely to 31.80s
engine.trimVoice(0, 'right', 31.80);
assert.strictEqual(engine.subtitles[0].end_time, 31.80, 'end_time should freely trim to 31.80s');
console.log('✓ Free Trimming of In and Out boundaries verified');

console.log('--- Test 9: Horizontal Voice Move ---');
// Move subtitle 0 forward by 5 seconds
const oldDur = engine.subtitles[0].end_time - engine.subtitles[0].start_time;
engine.moveVoice(0, 24.45);
assert.strictEqual(engine.subtitles[0].start_time, 24.45, 'Moved start time should be 24.45s');
const newDur = Number((engine.subtitles[0].end_time - engine.subtitles[0].start_time).toFixed(2));
assert.strictEqual(newDur, Number(oldDur.toFixed(2)), 'Duration must be preserved when moving');
console.log('✓ Horizontal Voice Move preserves exact duration');

console.log('--- Test 10: Agnostic Cast is_singer Checkbox Filtering ---');
// Test dynamic lane generation driven strictly by castManager characters' is_singer property
const mockCast = [
  { name: 'Vega', is_singer: true, color: '#f43f5e' },
  { name: 'Nova', is_singer: true, color: '#38bdf8' },
  { name: 'Twinber', is_singer: false, color: '#a855f7' },
  { name: 'Director', is_singer: false, color: '#64748b' }
];

global.window = {
  castManager: {
    getCast: () => mockCast,
    getCharacter: (name) => mockCast.find(c => c.name === name)
  }
};

let castLanes = engine.getVoiceLanes();
assert.strictEqual(castLanes.length, 2, 'Should only have 2 singer lanes initially (Vega & Nova)');
assert.ok(castLanes.includes('Vega'), 'Lanes should include Vega');
assert.ok(castLanes.includes('Nova'), 'Lanes should include Nova');
assert.ok(!castLanes.includes('Twinber'), 'Twinber should NOT have a lane when is_singer is false');
assert.ok(!castLanes.includes('Director'), 'Director should NOT have a lane when is_singer is false');
assert.ok(!castLanes.includes('Instrumental'), 'Instrumental must NEVER have a vocal lane');

// Now toggle Twinber's is_singer checkbox to true
mockCast.find(c => c.name === 'Twinber').is_singer = true;
castLanes = engine.getVoiceLanes();
assert.strictEqual(castLanes.length, 3, 'Should now have 3 singer lanes (Vega, Nova, Twinber)');
assert.ok(castLanes.includes('Twinber'), 'Twinber should now dynamically gain a GANTT lane');

// Toggle Vega's is_singer checkbox to false
mockCast.find(c => c.name === 'Vega').is_singer = false;
castLanes = engine.getVoiceLanes();
assert.strictEqual(castLanes.length, 2, 'Should have 2 singer lanes after toggling Vega off');
assert.ok(!castLanes.includes('Vega'), 'Vega should be removed from lanes');
console.log('✓ Agnostic cast is_singer checkbox dynamically governs GANTT vocal lanes');

console.log('--- Test 11: Timeline Zoom & Scroll Content Scaling ---');
engine.setZoom(1.0);
assert.strictEqual(engine.zoomLevel, 1.0, 'Zoom level should be 1.0');

engine.setZoom(2.5);
assert.strictEqual(engine.zoomLevel, 2.5, 'Zoom level should be 2.5');

engine.setZoom(12.0); // should clamp to 10.0
assert.strictEqual(engine.zoomLevel, 10.0, 'Zoom level should clamp to 10.0 maximum');

engine.setZoom(0.2); // should clamp to 1.0
assert.strictEqual(engine.zoomLevel, 1.0, 'Zoom level should clamp to 1.0 minimum');
console.log('✓ Timeline zoom level clamping and dynamic resolution verified');

console.log('--- Test 12: Voice Inspector Selector Filtering ---');
// Reset mockCast to standard project state: Vega=true, Nova=true, Twinber=false, Director=false
mockCast.find(c => c.name === 'Vega').is_singer = true;
mockCast.find(c => c.name === 'Nova').is_singer = true;
mockCast.find(c => c.name === 'Twinber').is_singer = false;
mockCast.find(c => c.name === 'Director').is_singer = false;

// Emulate population logic of voxSingerSelect from player.js
function getSelectorOptions(currentSinger) {
  let activeSingers = [];
  if (global.window && global.window.castManager) {
    const castList = global.window.castManager.getCast();
    activeSingers = castList.filter(c => c && c.is_singer === true && c.name).map(c => c.name);
  }
  const optionsList = [];
  for (const name of activeSingers) {
    if (!optionsList.includes(name)) optionsList.push(name);
  }
  if (activeSingers.length >= 2) {
    optionsList.push('Dúo');
  }
  if (currentSinger && !optionsList.includes(currentSinger)) {
    const lower = currentSinger.toLowerCase();
    if (!lower.includes('instrumental')) {
      let isExcluded = false;
      if (global.window && global.window.castManager) {
        const char = global.window.castManager.getCharacter(currentSinger);
        if (char && char.is_singer === false) {
          isExcluded = true;
        }
      }
      if (!isExcluded) {
        optionsList.push(currentSinger);
      }
    }
  }
  return optionsList;
}

const optsDuo = getSelectorOptions('Dúo');
assert.deepStrictEqual(optsDuo, ['Vega', 'Nova', 'Dúo'], 'Options should strictly be active singers + Dúo');
assert.ok(!optsDuo.includes('Twinber'), 'Twinber (is_singer: false) must NEVER be in selector');
assert.ok(!optsDuo.includes('Director'), 'Director (is_singer: false) must NEVER be in selector');
assert.ok(!optsDuo.includes('Instrumental'), 'Instrumental must NEVER be in selector');
assert.strictEqual(optsDuo.filter(x => x === 'Dúo').length, 1, 'Dúo must never be duplicated');

const optsInst = getSelectorOptions('Instrumental');
assert.ok(!optsInst.includes('Instrumental'), 'Passing Instrumental as currentSinger must still not inject it');

// When Twinber is toggled to true
mockCast.find(c => c.name === 'Twinber').is_singer = true;
const optsWithTwinber = getSelectorOptions('Twinber');
assert.ok(optsWithTwinber.includes('Twinber'), 'Twinber should appear when is_singer is true');
assert.deepStrictEqual(optsWithTwinber, ['Vega', 'Nova', 'Twinber', 'Dúo']);
console.log('✓ Voice Inspector singer selector strictly excludes non-singers, Instrumental, and duplicate entries');

// ============================================================================
// Test 13: engine.addVoiceSegment() on existing and empty projects
// ============================================================================
console.log('\n--- Test 13: addVoiceSegment() functionality ---');

// Add to current engine
const initialCount = engine.subtitles.length;
const added1 = engine.addVoiceSegment({
  start_time: 15.0,
  duration: 4.0,
  singer: 'Nova',
  text: 'Frase de prueba 1'
});
assert.strictEqual(engine.subtitles.length, initialCount + 1);
assert.strictEqual(added1.start_time, 15.0);
assert.strictEqual(added1.end_time, 19.0);
assert.strictEqual(added1.singer, 'Nova');
assert.strictEqual(added1.text, 'Frase de prueba 1');

// Verify chronological ordering
for (let i = 0; i < engine.subtitles.length - 1; i++) {
  assert.ok(engine.subtitles[i].start_time <= engine.subtitles[i + 1].start_time, 'Subtitles must remain sorted');
}

// Test on project starting with 0 subtitles (e.g. voiceover only project)
const emptyEngine = new TimelineEngine({
  totalDuration: 120.0,
  fps: 30,
  bpm: 120,
  shots: [{ id: 1, start_time: 0, end_time: 10 }],
  subtitles: []
});
assert.strictEqual(emptyEngine.subtitles.length, 0);
const emptyAdded = emptyEngine.addVoiceSegment({
  start_time: 5.5,
  duration: 3.5,
  singer: 'Locutor',
  text: 'Bienvenido a la narración'
});
assert.strictEqual(emptyEngine.subtitles.length, 1);
assert.strictEqual(emptyEngine.subtitles[0].singer, 'Locutor');
assert.strictEqual(emptyEngine.subtitles[0].start_time, 5.5);
assert.strictEqual(emptyEngine.subtitles[0].end_time, 9.0);
console.log('✓ addVoiceSegment() verified with sorting, duration calculation, and zero-subtitle initial projects');

console.log('\n--- Test 14: Dynamic Playhead Voice Tracking (Audio Tab Sync) ---');
const dynamicEngine = new TimelineEngine({
  totalDuration: 100.0,
  fps: 30,
  bpm: 93,
  shots: [{ id: 1, start_time: 0, end_time: 100 }],
  subtitles: [
    { start_time: 10.0, end_time: 20.0, singer: 'Vega', text: 'Intro Vega' },
    { start_time: 30.0, end_time: 40.0, singer: 'Nova', text: 'Verse Nova' }
  ]
});

let lastTrackedSeg = null;
let lastTrackedIdx = -2;
let lastSource = null;
dynamicEngine.onVoiceSelect((seg, idx, src) => {
  lastTrackedSeg = seg;
  lastTrackedIdx = idx;
  lastSource = src;
});

// 1. Selecting segment 0 seeks to 10.0s and selects it
dynamicEngine.selectVoice(0, true, 'user_click');
assert.strictEqual(dynamicEngine.currentTime, 10.0);
assert.strictEqual(dynamicEngine.selectedVoiceIndex, 0);
assert.strictEqual(lastTrackedIdx, 0);
assert.strictEqual(lastSource, 'user_click');

// 2. Playhead moves to 25.0s (gap / instrumental between 20.0s and 30.0s)
dynamicEngine.setPlayhead(25.0, 'external');
assert.strictEqual(dynamicEngine.selectedVoiceIndex, -1, 'Should unselect in instrumental gap');
assert.strictEqual(lastTrackedIdx, -1, 'Emitted index should be -1 for instrumental gap');
assert.strictEqual(lastTrackedSeg, null);

// 3. Playhead moves into segment 1 (35.0s, Nova)
dynamicEngine.setPlayhead(35.0, 'external');
assert.strictEqual(dynamicEngine.selectedVoiceIndex, 1, 'Should dynamically switch to segment 1');
assert.strictEqual(lastTrackedIdx, 1);
assert.strictEqual(lastTrackedSeg.singer, 'Nova');
assert.strictEqual(lastSource, 'external');

// 4. Playhead moves beyond 40.0s (instrumental outro)
dynamicEngine.setPlayhead(45.0, 'external');
assert.strictEqual(dynamicEngine.selectedVoiceIndex, -1, 'Should return to instrumental after segment 1 ends');
assert.strictEqual(lastTrackedIdx, -1);
console.log('✓ Dynamic voice tracking follows playhead live without freezing/locking selection');

// Clean up global.window mock
delete global.window;

console.log('====================================================');
console.log('ALL VOICE TRACK & MULTITRACK TESTS PASSED PERFECTLY!');
console.log('====================================================');
