/**
 * Milestone 3 Canonical Verification Suite: M3_STORYBOARD_CAST_LATENTSYNC
 *
 * Verifies all Milestone 3 features:
 *   1. Project Cast Manager (Vega, Nova, Twinber configuration, sheet validation, custom characters, hex color fallback, voice stems)
 *   2. ASS Subtitle Editor (Parsing, Style extraction, Rapid singer remapping via keys 1, 2, 3, Serialization)
 *   3. Day Zero Storyboard & Blank Shots (Interactive creation, boundary clamping, incremental IDs, gap filling, placeholder cards)
 *   4. Clip Inspector & LatentSync Margin Calculations (Interior singing shot, start boundary clamping at 0.0s, EOF clamping, non-singing bypass, non-standard fps)
 *   5. Automatic Keyframe Insertion & Player Projector Sync (Immediate thumbnail update, active projector frame refresh, inspector sync)
 *   6. HTML Integration & Scripts Verification (Script inclusions in index.html, DOM hooks, syntax checks)
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const CastManager = require('./src/renderer/cast_manager.js');
const SubtitleEditor = require('./src/renderer/subtitle_editor.js');
const TimelineEngine = require('./src/renderer/timeline.js');
const { CANONICAL_SHOTS, DualPlayerEngine, calculateLatentSyncMargins, secondsToSMPTE, smpteToSeconds } = require('./src/renderer/player.js');

function assertCloseTo(actual, expected, delta = 0.001, message = '') {
  const diff = Math.abs(actual - expected);
  assert.ok(
    diff <= delta,
    `${message} Expected ${actual} to be within ${delta} of ${expected} (diff: ${diff})`
  );
}

console.log('====================================================');
console.log('Running Milestone 3 Verification Suite (Storyboard & Cast)');
console.log('====================================================');

// ============================================================================
// Suite 1: Project Cast Manager (`src/renderer/cast_manager.js`)
// ============================================================================
console.log('\n--- Suite 1: Project Cast Manager ---');

// 1.1 Pure Architecture: New CastManager must be completely empty by default
const emptyCast = new CastManager();
assert.strictEqual(emptyCast.getCast().length, 0, 'New CastManager without project data must start 100% empty');
assert.strictEqual(emptyCast.hasCharacter('Vega'), false, 'Empty CastManager must not contain any hardcoded characters');

// 1.2 Loading Project Cast Data
const sampleCast = {
  Vega: {
    id: 'vega',
    name: 'Vega',
    role: 'Contralto profunda',
    tag: 'CONTRALTO',
    color: '#fc84c0',
    character_sheet: 'Vega_Character_Sheet_Native_Gemini.png',
    native_sheet: 'Vega_Character_Sheet_Native_Gemini.png',
    avatar: 'vega_avatar_canonico.png'
  },
  Nova: {
    id: 'nova',
    name: 'Nova',
    role: 'Soprano lírica',
    tag: 'SOPRANO',
    color: '#00f0ff',
    character_sheet: 'Nova_Character_Sheet_Native_Gemini.png',
    native_sheet: 'Nova_Character_Sheet_Native_Gemini.png',
    avatar: 'nova_avatar_canonico.png'
  },
  Twinber: {
    id: 'twinber',
    name: 'Twinber',
    role: 'El Creador / Arquitecto y Guitarrista',
    tag: 'CREADOR',
    color: '#ffd700',
    character_sheet: 'Twinber_Character_Sheet_Native_Gemini.png',
    native_sheet: 'Twinber_Character_Sheet_Native_Gemini.png',
    avatar: 'twinber_avatar_canonico.png'
  }
};

CastManager.DEFAULT_SHEETS_DIR = '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets';
const castManager = new CastManager(sampleCast);
assert.strictEqual(castManager.hasCharacter('Vega'), true, 'CastManager must contain Vega after loading');
assert.strictEqual(castManager.hasCharacter('Nova'), true, 'CastManager must contain Nova after loading');
assert.strictEqual(castManager.hasCharacter('Twinber'), true, 'CastManager must contain Twinber after loading');

// 1.3 Case-insensitive retrieval
const vega = castManager.getCharacter('vega');
assert.ok(vega, 'getCharacter must support lowercase "vega"');
assert.strictEqual(vega.name, 'Vega');
assert.strictEqual(vega.color, '#fc84c0');
assert.strictEqual(vega.role, 'Contralto profunda');
assert.strictEqual(vega.character_sheet, 'Vega_Character_Sheet_Native_Gemini.png');

const nova = castManager.getCharacter('nova');
assert.ok(nova, 'getCharacter must support lowercase "nova"');
assert.strictEqual(nova.name, 'Nova');
assert.strictEqual(nova.color, '#00f0ff');
assert.strictEqual(nova.role, 'Soprano lírica');
assert.strictEqual(nova.character_sheet, 'Nova_Character_Sheet_Native_Gemini.png');

const twinber = castManager.getCharacter('twinber');
assert.ok(twinber, 'getCharacter must support lowercase "twinber"');
assert.strictEqual(twinber.name, 'Twinber');
assert.strictEqual(twinber.color, '#ffd700');
assert.strictEqual(twinber.character_sheet, 'Twinber_Character_Sheet_Native_Gemini.png');

// 1.3 getCast array return
const allCast = castManager.getCast();
assert.ok(Array.isArray(allCast), 'getCast must return an array');
assert.strictEqual(allCast.length, 3, 'Default cast roster must have 3 members');

// 1.4 Adding Custom Character with Color Sanitization
const customChar = castManager.addCharacter('Specter', {
  color: '#9900ff',
  role: 'Vocalista Invitado'
});
assert.strictEqual(customChar.name, 'Specter');
assert.strictEqual(customChar.color, '#9900ff');
assert.strictEqual(castManager.hasCharacter('Specter'), true);

const badColorChar = castManager.addCharacter('Glitch', { color: 'not_a_valid_hex' });
assert.strictEqual(badColorChar.color, '#CCCCCC', 'Invalid hex color must fall back to #CCCCCC');

// 1.5 Update Character
const updatedVega = castManager.updateCharacter('Vega', { role: 'Voz Principal Solista' });
assert.strictEqual(updatedVega.role, 'Voz Principal Solista', 'updateCharacter must update role');

// 1.6 Deleting Character Cascading to Shots
const testShots = [{ id: 1, cast: ['Specter', 'Vega'] }, { id: 2, cast: ['Specter'] }];
castManager.removeCharacter('Specter', testShots);
assert.strictEqual(castManager.hasCharacter('Specter'), false, 'Character Specter must be removed');
assert.deepStrictEqual(testShots[0].cast, ['Vega'], 'Specter must be removed from shot 1');
assert.deepStrictEqual(testShots[1].cast, [], 'Specter must be removed from shot 2');

// 1.7 Character Sheet Disk Validation
const vegaVal = castManager.validateCharacter('Vega');
assert.strictEqual(vegaVal.exists, true, 'Vega exists in roster');
assert.strictEqual(vegaVal.sheetExists, true, 'Vega canonical character sheet exists on disk');

const ghostVal = castManager.validateCharacter('Ghost');
assert.strictEqual(ghostVal.exists, false, 'Non-existent character returns exists: false');

// 1.8 Pure Separation of Concerns: Character entity does not hold audio stems (timeline responsibility)
assert.strictEqual(vega.voice_stem, undefined, 'Characters must not store audio stem paths');
assert.strictEqual(nova.voice_stem, undefined, 'Characters must not store audio stem paths');

// 1.9 Tags, Character Sheets & Dynamic Cast Reference List
assert.strictEqual(vega.tag, 'CONTRALTO', 'Vega tag must be CONTRALTO');
assert.strictEqual(nova.tag, 'SOPRANO', 'Nova tag must be SOPRANO');
assert.strictEqual(twinber.tag, 'CREADOR', 'Twinber tag must be CREADOR');

const hero = castManager.addCharacter('Kael', {
  role: 'Guitarrista Rítmico',
  tag: 'GUITARRISTA',
  color: '#10b981',
  character_sheet: '/path/to/kael_sheet.png',
  avatar: '/path/to/kael_avatar.png'
});
assert.strictEqual(hero.name, 'Kael');
assert.strictEqual(hero.tag, 'GUITARRISTA');
assert.strictEqual(hero.character_sheet, '/path/to/kael_sheet.png');
assert.strictEqual(hero.avatar, '/path/to/kael_avatar.png');
assert.strictEqual(hero.color, '#10b981');

const updatedHero = castManager.updateCharacter('Kael', {
  character_sheet: '/path/to/kael_sheet_v2.png',
  tag: 'SOLISTA'
});
assert.strictEqual(updatedHero.character_sheet, '/path/to/kael_sheet_v2.png');
assert.strictEqual(updatedHero.tag, 'SOLISTA');

const refsWithKael = castManager.getCastReferenceList();
const kaelRef = refsWithKael.find(r => r.name === 'Kael');
assert.ok(kaelRef, 'Kael must appear in getCastReferenceList');
assert.strictEqual(kaelRef.character_sheet, '/path/to/kael_sheet_v2.png');
assert.strictEqual(kaelRef.tag, 'SOLISTA');
castManager.removeCharacter('Kael');
assert.strictEqual(castManager.hasCharacter('Kael'), false);

// 1.10 Shared Cast Library (Cross-project persistent character repository)
const freshProjectCast = new CastManager(); // Empty project
assert.strictEqual(freshProjectCast.getCast().length, 0, 'New project has 0 characters');

freshProjectCast.loadLibrary({
  Nova: {
    id: 'nova',
    name: 'Nova',
    role: 'Soprano lírica cibernética',
    tag: 'SOPRANO',
    color: '#00f0ff',
    character_sheet: 'Nova_Character_Sheet_Native_Gemini.png',
    avatar: 'nova_avatar_canonico.png',
    is_singer: true
  },
  Vega: {
    id: 'vega',
    name: 'Vega',
    role: 'Contralto profunda de metal sinfónico',
    tag: 'CONTRALTO',
    color: '#fc84c0',
    character_sheet: 'Vega_Character_Sheet_Native_Gemini.png',
    avatar: 'vega_avatar_canonico.png',
    is_singer: true
  }
});

const lib = freshProjectCast.getLibrary();
assert.ok(lib.Nova, 'Library must contain Nova');
assert.ok(lib.Vega, 'Library must contain Vega');
assert.strictEqual(freshProjectCast.getLibraryCharacter('nova').name, 'Nova');
assert.strictEqual(freshProjectCast.getCast().length, 0, 'Loading library must not automatically populate project cast until imported');

// Import Nova into fresh project
const importedNova = freshProjectCast.importFromLibrary('Nova');
assert.strictEqual(importedNova.name, 'Nova');
assert.strictEqual(freshProjectCast.hasCharacter('Nova'), true, 'Nova must now exist in project cast');
assert.strictEqual(freshProjectCast.hasCharacter('Vega'), false, 'Vega was not imported yet');

// Save a new character to library
freshProjectCast.saveToLibrary({
  name: 'Orion',
  role: 'Sintetizador Cósmico',
  tag: 'SYNTH',
  color: '#38bdf8'
});
assert.ok(freshProjectCast.getLibraryCharacter('orion'), 'Orion must now be in shared library');
assert.strictEqual(freshProjectCast.getLibraryCharacter('orion').color, '#38bdf8');

console.log('✓ Project Cast Manager methods, characters, validation, tags, character sheets, and shared cast library verified.');

// ============================================================================
// Suite 2: ASS Subtitle Editor (`src/renderer/subtitle_editor.js`)
// ============================================================================
console.log('\n--- Suite 2: ASS Subtitle Editor ---');

const sampleAss = `[Script Info]
Title: Awaken the Lyre Subtitles
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour
Style: Vega,DejaVu Sans,42,&H00FC84C0
Style: Nova,DejaVu Sans,42,&H00FFE500
Style: Duo,DejaVu Sans,46,&H0024D6FF
Style: Instrumental,DejaVu Sans,28,&H00B0B0B0

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:20.00,0:00:41.00,Vega,,0,0,0,,{\\k30}En el silencio del cristal...
Dialogue: 0,0:00:41.00,0:01:01.00,Vega,,0,0,0,,{\\k25}Siento el pulso despertar...
Dialogue: 0,0:01:01.00,0:01:24.00,Nova,,0,0,0,,{\\k40}La lira despierta en la penumbra...
Dialogue: 0,0:01:24.00,0:01:41.00,Duo,,0,0,0,,{\\b1}¡Que cante el metal y el alma!{\\b0}
`;

const subEditor = new SubtitleEditor({ assContent: sampleAss });

// 2.1 Parsing and Style Extraction
assert.strictEqual(subEditor.events.length, 4, 'Must parse 4 dialogue events');
assert.ok(subEditor.styles.Vega, 'Style Vega must be parsed');
assert.ok(subEditor.styles.Nova, 'Style Nova must be parsed');
assert.ok(subEditor.styles.Duo, 'Style Duo must be parsed');

// 2.2 Rapid Singer Remapping via Numeric Keys
// Remap event 1 (index 1) to Nova using key '2'
subEditor.setSinger(1, '2');
assert.strictEqual(subEditor.events[1].Style, 'Nova', 'Key "2" must remap to Nova');

// Remap event 2 (index 2) to Duo using key '3'
subEditor.remapSinger(2, '3');
assert.strictEqual(subEditor.events[2].Style, 'Duo', 'Key "3" must remap to Duo');

// Remap event 3 (index 3) to Vega using key '1'
subEditor.remapSinger(3, '1');
assert.strictEqual(subEditor.events[3].Style, 'Vega', 'Key "1" must remap to Vega');

// 2.3 Serialization
const exportedAss = subEditor.exportASS();
assert.ok(exportedAss.includes('[Script Info]'), 'Exported ASS must include [Script Info]');
assert.ok(exportedAss.includes('Style: Vega'), 'Exported ASS must include Style Vega');
assert.ok(exportedAss.includes('Style: Nova'), 'Exported ASS must include Style Nova');
assert.ok(exportedAss.includes('Style: Duo'), 'Exported ASS must include Style Duo');
assert.ok(exportedAss.includes('{\\b1}¡Que cante el metal y el alma!{\\b0}'), 'Exported ASS must preserve formatting tags');

// 2.4 Time conversion utilities
assertCloseTo(SubtitleEditor.assTimeToSeconds('0:01:24.50'), 84.50, 0.001);
assert.strictEqual(SubtitleEditor.secondsToAssTime(84.50), '0:01:24.50');

// 2.5 Active singer hotkey handler
subEditor.setActiveIndex(0);
subEditor.handleKeyDown({ code: 'Digit2' });
assert.strictEqual(subEditor.events[0].Style, 'Nova', 'Active dialogue remapped to Nova via Digit2 hotkey');

subEditor.handleKeyDown({ code: 'Digit3' });
assert.strictEqual(subEditor.events[0].Style, 'Duo', 'Active dialogue remapped to Duo via Digit3 hotkey');

// 2.6 Default Styles Fallback on Malformed ASS
const parsedMalformed = SubtitleEditor.parseASS('[Events]\nDialogue: 0,0:00:01.00,0:00:05.00,Default,,0,0,0,,Raw dialogue');
assert.ok(parsedMalformed.styles.Vega, 'Vega style must be auto-injected on missing styles section');
assert.ok(parsedMalformed.styles.Nova, 'Nova style must be auto-injected on missing styles section');

console.log('✓ ASS Subtitle Editor parser, serializer, hotkey remapping (1/2/3) verified.');

// ============================================================================
// Suite 3: Day Zero Storyboard & Blank Shots (`src/renderer/timeline.js`)
// ============================================================================
console.log('\n--- Suite 3: Day Zero Storyboard & Blank Shots ---');

const timeline = new TimelineEngine({ totalDuration: 270.52, fps: 30.0 });

// 3.1 Blank Shot Creation on Empty Timeline
const blank1 = timeline.createBlankShot({ startTime: 0.0, duration: 7.74 });
assert.strictEqual(blank1.id, 1, 'First blank shot ID must be 1');
assert.strictEqual(blank1.start_time, 0.0);
assert.strictEqual(blank1.end_time, 7.74);
assert.strictEqual(blank1.image_path, null, 'Blank shot image_path must be null');
assert.deepStrictEqual(blank1.reference_images, [], 'Blank shot reference_images must be empty');
assert.strictEqual(blank1.has_singing, false, 'Default has_singing must be false');
assert.strictEqual(blank1.title, 'Plano 1', 'Default title must be "Plano 1"');

// 3.2 Sequential Blank Shots with Custom Metadata
const blank2 = timeline.addBlankShot({
  startTime: 7.74,
  duration: 10.0,
  title: 'Vega al piano',
  prompt: 'Plano medio de Vega ante el piano gótico en penumbra',
  cast: ['Vega']
});
assert.strictEqual(blank2.id, 2);
assert.strictEqual(blank2.title, 'Vega al piano');
assert.strictEqual(blank2.prompt, 'Plano medio de Vega ante el piano gótico en penumbra');
assert.deepStrictEqual(blank2.cast, ['Vega']);

// 3.3 Boundary Clamping at Audio Master EOF
const eofShot = timeline.createBlankShot({ startTime: 268.0, duration: 10.0 });
assert.strictEqual(eofShot.start_time, 268.0);
assert.strictEqual(eofShot.end_time, 270.52, 'End time must be clamped to project totalDuration (270.52s)');
assertCloseTo(eofShot.duration, 2.52, 0.001);

// 3.4 Out-of-bounds Rejection
assert.throws(
  () => timeline.createBlankShot({ startTime: 300.0 }),
  /Cannot create shot outside project duration/i,
  'Must reject creation starting beyond project totalDuration'
);

// 3.5 Gap-filling blank shot creation
const gapTimeline = new TimelineEngine({
  totalDuration: 270.52,
  shots: [
    { id: 1, start_time: 0.0, end_time: 10.0, duration: 10.0 },
    { id: 2, start_time: 15.0, end_time: 25.0, duration: 10.0 }
  ]
});
const gapShot = gapTimeline.createShotInGap(12.5);
assert.strictEqual(gapShot.start_time, 10.0, 'Gap shot must start at end of previous shot (10.0s)');
assert.strictEqual(gapShot.end_time, 15.0, 'Gap shot must end at start of next shot (15.0s)');
assert.strictEqual(gapShot.duration, 5.0);

// 3.6 Placeholder Card Procedural Rendering
const cardHtml = timeline.renderPlaceholderCard(blank2);
assert.ok(cardHtml.includes('Vega al piano'), 'Placeholder card must display shot title');
assert.ok(cardHtml.includes('Esperando a Nova'), 'Placeholder card must display waiting banner');

console.log('✓ Day Zero storyboard blank shots, gap filling, and placeholder cards verified.');

// ============================================================================
// Suite 4: Clip Inspector & LatentSync Calculation
// ============================================================================
console.log('\n--- Suite 4: Clip Inspector & LatentSync Calculation ---');

// 4.1 Nominal Interior Singing Shot (e.g. Shot 03: 20.0s to 41.0s)
const interiorSingingShot = { start_time: 20.0, end_time: 41.0, duration: 21.0, has_singing: true };
const marginsNominal = calculateLatentSyncMargins(interiorSingingShot, 270.52, 30.0);

assertCloseTo(marginsNominal.pre_roll_sec, 0.166667, 0.0001, 'Nominal pre-roll must be +5 frames / 166.7ms');
assertCloseTo(marginsNominal.post_roll_sec, 0.266667, 0.0001, 'Nominal post-roll must be +8 frames / 266.7ms');
assertCloseTo(marginsNominal.padded_start_sec, 19.833333, 0.0001, 'Padded start must subtract 5 frames');
assertCloseTo(marginsNominal.padded_end_sec, 41.266667, 0.0001, 'Padded end must add 8 frames');
assert.strictEqual(marginsNominal.pre_roll_clamped, false, 'Interior shot pre-roll is not clamped');
assert.strictEqual(marginsNominal.post_roll_clamped, false, 'Interior shot post-roll is not clamped');
assert.strictEqual(marginsNominal.nominal_frames, 630, '21s * 30fps = 630 nominal frames');
assert.strictEqual(marginsNominal.padded_frames, 643, '630 + 5 + 8 = 643 padded frames (+13 frames total)');

// 4.2 Start Boundary Clamping at 0.0s
const startShot = { start_time: 0.0, end_time: 10.0, duration: 10.0, has_singing: true };
const marginsStart = calculateLatentSyncMargins(startShot, 270.52, 30.0);
assert.strictEqual(marginsStart.padded_start_sec, 0.0, 'Padded start at 0.0s must be clamped to 0.0');
assert.strictEqual(marginsStart.pre_roll_clamped, true, 'pre_roll_clamped must be true at start boundary');
assertCloseTo(marginsStart.padded_end_sec, 10.266667, 0.0001, 'Post-roll is still added');

// 4.3 EOF Boundary Clamping at 270.52s
const eofSingingShot = { start_time: 250.0, end_time: 270.52, duration: 20.52, has_singing: true };
const marginsEOF = calculateLatentSyncMargins(eofSingingShot, 270.52, 30.0);
assert.strictEqual(marginsEOF.padded_end_sec, 270.52, 'Padded end at EOF must be clamped to totalDuration');
assert.strictEqual(marginsEOF.post_roll_clamped, true, 'post_roll_clamped must be true at EOF boundary');

// 4.4 Non-Singing Shot Margin Bypass
const nonSingingShot = { start_time: 10.0, end_time: 20.0, duration: 10.0, has_singing: false };
const marginsNonSinging = calculateLatentSyncMargins(nonSingingShot, 270.52, 30.0);
assert.strictEqual(marginsNonSinging.pre_roll_sec, 0.0, 'Non-singing pre-roll must be 0.0');
assert.strictEqual(marginsNonSinging.post_roll_sec, 0.0, 'Non-singing post-roll must be 0.0');
assert.strictEqual(marginsNonSinging.padded_start_sec, 10.0, 'Non-singing padded start equals nominal start');
assert.strictEqual(marginsNonSinging.padded_end_sec, 20.0, 'Non-singing padded end equals nominal end');
assert.strictEqual(marginsNonSinging.nominal_frames, marginsNonSinging.padded_frames, 'Frames match exactly');

// 4.5 Dynamic Frame Rate Calculation (24 fps and 60 fps)
const margins24 = calculateLatentSyncMargins({ start_time: 10.0, end_time: 20.0, has_singing: true }, 270.52, 24.0);
assertCloseTo(margins24.pre_roll_sec, 5 / 24.0, 0.0001, '24 fps pre-roll is 5/24s');
assertCloseTo(margins24.post_roll_sec, 8 / 24.0, 0.0001, '24 fps post-roll is 8/24s');

const margins60 = calculateLatentSyncMargins({ start_time: 10.0, end_time: 20.0, has_singing: true }, 270.52, 60.0);
assertCloseTo(margins60.pre_roll_sec, 5 / 60.0, 0.0001, '60 fps pre-roll is 5/60s');
assertCloseTo(margins60.post_roll_sec, 8 / 60.0, 0.0001, '60 fps post-roll is 8/60s');

console.log('✓ LatentSync pre/post-roll calculations, clamping, and framerate scaling verified.');

// ============================================================================
// Suite 5: Keyframe Assignment & Dual Player Projector Sync
// ============================================================================
console.log('\n--- Suite 5: Keyframe Assignment & Projector Sync ---');

// Mock DOM elements for headless DualPlayerEngine testing
global.document = {
  activeElement: null,
  querySelector: () => null,
  querySelectorAll: () => [],
  getElementById: (id) => ({
    id,
    src: '',
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    getContext: () => ({
      fillStyle: '',
      fillRect: () => {},
      drawImage: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} }),
      beginPath: () => {},
      arc: () => {},
      fill: () => {},
      stroke: () => {},
      fillText: () => {}
    }),
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelector: () => null,
    querySelectorAll: () => [],
    appendChild: () => {},
    innerHTML: '',
    value: '',
    textContent: '',
    dataset: {}
  }),
  createElement: (tag) => ({
    tagName: tag.toUpperCase(),
    style: {},
    classList: { add: () => {}, remove: () => {}, toggle: () => {} },
    dataset: {},
    appendChild: () => {},
    addEventListener: () => {}
  })
};
global.window = {
  addEventListener: () => {},
  document: global.document,
  electronAPI: null
};
global.Image = class {
  constructor() {
    this.src = '';
    this.complete = true;
    this.naturalWidth = 1920;
    this.naturalHeight = 1080;
  }
};
global.requestAnimationFrame = (fn) => setTimeout(fn, 16);

const player = new DualPlayerEngine();

// 5.1 Set Shot Image Path and Validation
const assignedShot = player.setShotImage(1, '/test/path/vega_keyframe_01.png');
assert.strictEqual(assignedShot.image_path, '/test/path/vega_keyframe_01.png');
assert.strictEqual(player.shots[0].image_path, '/test/path/vega_keyframe_01.png');

// Rejection of invalid extension
assert.throws(
  () => player.setShotImage(1, '/test/bad_extension.sh'),
  /Unsupported image format/i,
  'Must reject unsupported image extension (.sh)'
);

// 5.2 Projector Sync When Parked on Shot
player.seek(5.0); // Within Shot 1 (0.0 to 10.5s)
assert.strictEqual(player.getActiveKeyframe(), '/test/path/vega_keyframe_01.png');

player.setShotImage(1, '/test/path/vega_updated_01.webp');
assert.strictEqual(player.getActiveKeyframe(), '/test/path/vega_updated_01.webp', 'getActiveKeyframe must reflect new image immediately');

// 5.3 TimelineEngine Prompt & Reference Binding
const tl = new TimelineEngine({ totalDuration: 270.52 });
tl.createBlankShot({ startTime: 0.0, duration: 10.0, title: 'Plano 1' });

tl.updatePrompt(1, 'Vega al atardecer frente a la catedral');
assert.strictEqual(tl.getShot(1).prompt, 'Vega al atardecer frente a la catedral');

assert.throws(() => tl.updatePrompt(1, '   '), /whitespace/i, 'Must reject empty prompt');

tl.addReferenceImage(1, '/sheets/vega_sheet.png');
tl.addReferenceImage(1, '/sheets/catedral.jpg');
assert.strictEqual(tl.getShot(1).reference_images.length, 2);

// Deduplication
tl.addReferenceImage(1, '/sheets/vega_sheet.png');
assert.strictEqual(tl.getShot(1).reference_images.length, 2, 'Must deduplicate reference images');

// Keyframe Request Generation
const req = tl.buildKeyframeRequest(1);
assert.strictEqual(req.shot_id, 1);
assert.strictEqual(req.prompt, 'Vega al atardecer frente a la catedral');
assert.strictEqual(req.model, 'Wan 2.1');
assert.strictEqual(req.aspect_ratio, '16:9');

console.log('✓ Keyframe assignment, active projector sync, and prompt binding verified.');

// ============================================================================
// Suite 6: HTML Integration & Clean Syntax Checks
// ============================================================================
console.log('\n--- Suite 6: HTML Integration & Clean Syntax Checks ---');

const htmlContent = fs.readFileSync(path.join(__dirname, 'src/renderer/index.html'), 'utf8');

// 6.1 Scripts inclusion
assert.ok(htmlContent.includes('<script src="cast_manager.js"></script>'), 'index.html must include cast_manager.js');
assert.ok(htmlContent.includes('<script src="subtitle_editor.js"></script>'), 'index.html must include subtitle_editor.js');
assert.ok(htmlContent.includes('<script src="score_parser.js"></script>'), 'index.html must include score_parser.js');
assert.ok(htmlContent.includes('<script src="timeline.js"></script>'), 'index.html must include timeline.js');
assert.ok(htmlContent.includes('<script src="player.js"></script>'), 'index.html must include player.js');

// 6.2 Key DOM Hooks
assert.ok(htmlContent.includes('id="btn-add-shot"'), 'index.html must contain #btn-add-shot');
assert.ok(htmlContent.includes('id="shot-prompt-input"'), 'index.html must contain #shot-prompt-input');
assert.ok(htmlContent.includes('id="tab-shot"'), 'index.html must contain #tab-shot');
assert.ok(htmlContent.includes('id="tab-btn-shot"'), 'index.html must contain #tab-btn-shot');
assert.ok(htmlContent.includes('id="tab-action"'), 'index.html must contain #tab-action');
assert.ok(htmlContent.includes('id="tab-btn-action"'), 'index.html must contain #tab-btn-action');
assert.ok(htmlContent.includes('id="action-shot-id-badge"'), 'index.html must contain #action-shot-id-badge');
assert.ok(htmlContent.includes('id="action-shot-title"'), 'index.html must contain #action-shot-title');
assert.ok(!htmlContent.includes('id="tab-runpod"'), 'tab-runpod must be removed');
assert.ok(!htmlContent.includes('id="tab-btn-runpod"'), 'tab-btn-runpod must be removed');
assert.ok(!htmlContent.includes('id="select-environment"'), 'Redundant select-environment dropdown must be removed');
assert.ok(!htmlContent.includes('id="tab-atmosphere"'), 'Atmosphere tab must be removed');
assert.ok(!htmlContent.includes('id="char-descriptor-input"'), 'Redundant Wan 2.1 descriptor input must be removed from character modal');

// 6.4 Reference Images Gallery & Lightbox Modal DOM Hooks
assert.ok(htmlContent.includes('id="reference-gallery"'), 'index.html must contain #reference-gallery');
assert.ok(htmlContent.includes('id="btn-add-ref-file"'), 'index.html must contain #btn-add-ref-file');
assert.ok(htmlContent.includes('id="cast-quick-add-group"'), 'index.html must contain #cast-quick-add-group');
assert.ok(htmlContent.includes('id="image-preview-modal"'), 'index.html must contain #image-preview-modal');
assert.ok(htmlContent.includes('id="modal-preview-img"'), 'index.html must contain #modal-preview-img');
assert.ok(htmlContent.includes('id="btn-close-modal"'), 'index.html must contain #btn-close-modal');

// 6.5 Dynamic Cast Roster & Character Management Modal Hooks
assert.ok(htmlContent.includes('id="tab-cast"'), 'index.html must contain #tab-cast');
assert.ok(htmlContent.includes('id="btn-add-character"'), 'index.html must contain #btn-add-character');
assert.ok(htmlContent.includes('id="cast-count-badge"'), 'index.html must contain #cast-count-badge');
assert.ok(htmlContent.includes('id="cast-roster"'), 'index.html must contain #cast-roster');
assert.ok(htmlContent.includes('id="character-modal"'), 'index.html must contain #character-modal');
assert.ok(htmlContent.includes('id="tab-btn-char-library"'), 'index.html must contain #tab-btn-char-library');
assert.ok(htmlContent.includes('id="tab-btn-char-custom"'), 'index.html must contain #tab-btn-char-custom');
assert.ok(htmlContent.includes('id="char-library-grid"'), 'index.html must contain #char-library-grid');
assert.ok(htmlContent.includes('id="char-name-input"'), 'index.html must contain #char-name-input');
assert.ok(htmlContent.includes('id="char-tag-input"'), 'index.html must contain #char-tag-input');
assert.ok(htmlContent.includes('id="char-sheet-input"'), 'index.html must contain #char-sheet-input');
assert.ok(htmlContent.includes('id="char-save-to-library-input"'), 'index.html must contain #char-save-to-library-input');
assert.ok(htmlContent.includes('id="btn-browse-sheet"'), 'index.html must contain #btn-browse-sheet');
assert.ok(htmlContent.includes('id="btn-save-char"'), 'index.html must contain #btn-save-char');

const cssContent = fs.readFileSync(path.join(__dirname, 'src/renderer/styles.css'), 'utf8');
assert.ok(cssContent.includes('.reference-gallery'), 'styles.css must style .reference-gallery');
assert.ok(cssContent.includes('.ref-card'), 'styles.css must style .ref-card');
assert.ok(cssContent.includes('.btn-remove-ref'), 'styles.css must style .btn-remove-ref');
assert.ok(cssContent.includes('.image-modal-backdrop'), 'styles.css must style .image-modal-backdrop');
assert.ok(cssContent.includes('.action-tab-header'), 'styles.css must style .action-tab-header');
assert.ok(cssContent.includes('.action-shot-title'), 'styles.css must style .action-shot-title');
assert.ok(cssContent.includes('.cast-tab-header'), 'styles.css must style .cast-tab-header');
assert.ok(cssContent.includes('.cast-avatar-thumb'), 'styles.css must style .cast-avatar-thumb');
assert.ok(cssContent.includes('.cast-sheet-bar'), 'styles.css must style .cast-sheet-bar');
assert.ok(cssContent.includes('.cast-avatar-bar'), 'styles.css must style .cast-avatar-bar');
assert.ok(cssContent.includes('.btn-cast-sheet-pick'), 'styles.css must style .btn-cast-sheet-pick');
assert.ok(cssContent.includes('.character-modal-dialog'), 'styles.css must style .character-modal-dialog');
assert.ok(cssContent.includes('.char-modal-nav'), 'styles.css must style .char-modal-nav');
assert.ok(cssContent.includes('.char-lib-card'), 'styles.css must style .char-lib-card');
assert.ok(cssContent.includes('.btn-char-import'), 'styles.css must style .btn-char-import');
assert.ok(cssContent.includes('.char-already-added-badge'), 'styles.css must style .char-already-added-badge');

// 6.3 Syntax checks on all renderer JS files
const filesToCheck = [
  'src/renderer/cast_manager.js',
  'src/renderer/subtitle_editor.js',
  'src/renderer/score_parser.js',
  'src/renderer/timeline.js',
  'src/renderer/player.js'
];

for (const relPath of filesToCheck) {
  const fullPath = path.join(__dirname, relPath);
  execSync(`node --check ${fullPath}`);
}
console.log('✓ All 5 renderer scripts passed node --check without syntax errors.');

console.log('\n====================================================');
console.log('ALL 6 MILESTONE 3 TEST SUITES PASSED PERFECTLY!');
console.log('====================================================\n');

process.exit(0);
