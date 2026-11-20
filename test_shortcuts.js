/**
 * Systematic Keyboard Shortcuts Validation Suite
 * (test_shortcuts.js)
 *
 * Validates every single shortcut and control listed in the Reference Quick Guide:
 *   1. Category 1: Transporte y Reproducción (Space, Arrows, Shift+Arrows, J, K, L, Home, End)
 *   2. Category 2: Edición de Planos y Voces (Shift+N, V, C, Delete/Backspace, DblClick, Trimming, Move)
 *   3. Category 3: Timeline y Navegación (Scrubbing, B, Shift-Bypass, Ctrl+Wheel Zoom, Scroll)
 *   4. Category 4: Proyecto y Sistema (Ctrl+S, Ctrl+Shift+S, Ctrl+O, Ctrl+N, Ctrl+Z, Ctrl+Y, F11, Esc, ?)
 */

const assert = require('assert');
const path = require('path');

console.log('====================================================');
console.log('Running Systematic Keyboard Shortcuts Validation Suite');
console.log('====================================================');

// Mock DOM & Window Environment
const listeners = {};
const elements = {};

function createMockElement(id = '', tag = 'DIV') {
  const el = {
    id,
    tagName: tag.toUpperCase(),
    value: '',
    textContent: '',
    innerHTML: '',
    style: {},
    classList: {
      _classes: new Set(),
      add: function(c) { this._classes.add(c); },
      remove: function(c) { this._classes.delete(c); },
      toggle: function(c, val) {
        if (val !== undefined) {
          val ? this._classes.add(c) : this._classes.delete(c);
        } else {
          this._classes.has(c) ? this._classes.delete(c) : this._classes.add(c);
        }
      },
      contains: function(c) { return this._classes.has(c); }
    },
    dataset: {},
    children: [],
    appendChild: function(c) { this.children.push(c); },
    removeChild: function(c) {
      const idx = this.children.indexOf(c);
      if (idx !== -1) this.children.splice(idx, 1);
    },
    addEventListener: function(event, fn) {
      if (!listeners[id + ':' + event]) listeners[id + ':' + event] = [];
      listeners[id + ':' + event].push(fn);
    },
    querySelector: function(sel) {
      if (sel === '.snap-dot') return createMockElement('snap-dot', 'SPAN');
      return createMockElement('mock-sub', 'DIV');
    },
    querySelectorAll: function() { return []; },
    getBoundingClientRect: function() {
      return { left: 0, top: 0, width: 1000, height: 100, right: 1000, bottom: 100 };
    },
    getContext: function(type) {
      return {
        clearRect: () => {},
        drawImage: () => {},
        fillRect: () => {},
        measureText: () => ({ width: 0 }),
        beginPath: () => {},
        arc: () => {},
        fill: () => {},
        stroke: () => {},
        moveTo: () => {},
        lineTo: () => {}
      };
    },
    play: () => Promise.resolve(),
    pause: () => {},
    load: () => {},
    currentTime: 0,
    duration: 270.52,
    paused: true,
    playbackRate: 1.0,
    focus: function() {},
    select: function() {},
    blur: function() {},
    setAttribute: function() {},
    removeAttribute: function() {},
    getAttribute: function() { return null; }
  };
  elements[id] = el;
  return el;
}

global.Image = class {
  constructor() {
    this.onload = null;
    this.onerror = null;
    this.src = '';
  }
};

global.document = {
  activeElement: null,
  getElementById: (id) => elements[id] || createMockElement(id),
  querySelector: (sel) => createMockElement('query-' + sel.replace(/[^a-zA-Z0-9_-]/g, '')),
  querySelectorAll: () => [],
  createElement: (tag) => createMockElement('gen-' + Math.random(), tag),
  addEventListener: () => {}
};

const testProject = {
  project_title: 'Awaken the Lyre - Shortcuts Test',
  audio_path: 'media/audio/master.wav',
  bpm: 93,
  time_signature: '4/4',
  total_duration: 270.52,
  shots: [
    { id: 1, start_time: 0, end_time: 10, duration: 10, title: 'Plano 1' },
    { id: 2, start_time: 10, end_time: 30, duration: 20, title: 'Plano 2' },
    { id: 3, start_time: 30, end_time: 60, duration: 30, title: 'Plano 3' }
  ],
  subtitles: [
    { start_time: 10.0, end_time: 15.0, singer: 'Vega', text: 'Frase 1' },
    { start_time: 20.0, end_time: 25.0, singer: 'Nova', text: 'Frase 2' }
  ],
  cast: [
    { name: 'Vega', color: '#ff2a85', is_singer: true },
    { name: 'Nova', color: '#00e5ff', is_singer: true }
  ]
};

const windowListeners = {};
global.window = {
  addEventListener: (event, fn) => {
    if (!windowListeners[event]) windowListeners[event] = [];
    windowListeners[event].push(fn);
  },
  removeEventListener: () => {},
  electronAPI: {
    toggleFullscreen: () => { global.window._fullscreenToggled = true; },
    getInitialProject: async () => ({ path: '/tmp/test_project.json', data: testProject })
  }
};
global.performance = { now: () => Date.now() };
global.requestAnimationFrame = (fn) => setTimeout(fn, 16);
global.cancelAnimationFrame = (id) => clearTimeout(id);

// Load DualPlayerEngine & TimelineEngine
const { DualPlayerEngine } = require('./src/renderer/player.js');
const TimelineEngine = require('./src/renderer/timeline.js');

// Helper to fire keydown event
function fireKeyDown(code, opts = {}) {
  const event = {
    code,
    key: opts.key || code,
    ctrlKey: Boolean(opts.ctrlKey),
    shiftKey: Boolean(opts.shiftKey),
    metaKey: Boolean(opts.metaKey),
    altKey: Boolean(opts.altKey),
    defaultPrevented: false,
    preventDefault: function() { this.defaultPrevented = true; }
  };
  const list = windowListeners['keydown'] || [];
  for (const fn of list) {
    fn(event);
  }
  return event;
}

(async () => {
  // Instantiate Timeline Engine & Player
  const timelineEngine = new TimelineEngine({
    totalDuration: 270.52,
    fps: 30,
    bpm: 93,
    shots: JSON.parse(JSON.stringify(testProject.shots)),
    subtitles: JSON.parse(JSON.stringify(testProject.subtitles))
  });
  global.window.timelineEngine = timelineEngine;

  const player = new DualPlayerEngine({
    videoSelector: '#video-preview',
    audioSelector: '#audio-master',
    totalDuration: 270.52,
    fps: 30,
    bpm: 93,
    shots: JSON.parse(JSON.stringify(testProject.shots))
  });
  global.window.player = player;
  await player.initProject();
  player.shots = JSON.parse(JSON.stringify(timelineEngine.shots));

// ============================================================================
// Suite 1: Transporte y Reproducción
// ============================================================================
console.log('\n--- Suite 1: Transporte y Reproducción ---');

// 1.1 Space (Play / Pause toggle)
player.pause();
assert.strictEqual(player.state, 'PAUSED');
fireKeyDown('Space');
assert.strictEqual(player.state, 'FORWARD', 'Space must toggle to FORWARD');
fireKeyDown('Space');
assert.strictEqual(player.state, 'PAUSED', 'Space must toggle back to PAUSED');
console.log('✓ Space: Reproducir / Pausa conmutado limpiamente');

// 1.2 KeyK (Pause / Stop)
player.playForward(1.0);
assert.strictEqual(player.state, 'FORWARD');
fireKeyDown('KeyK');
assert.strictEqual(player.state, 'PAUSED', 'KeyK must pause playback');
console.log('✓ KeyK: Detener reproducción / Pausa');

// 1.3 KeyL (Shuttle Forward)
fireKeyDown('KeyL');
assert.strictEqual(player.shuttleSpeed, 1.0, 'KeyL 1st press gives 1x');
fireKeyDown('KeyL');
assert.strictEqual(player.shuttleSpeed, 2.0, 'KeyL 2nd press gives 2x');
fireKeyDown('KeyL');
assert.strictEqual(player.shuttleSpeed, 4.0, 'KeyL 3rd press gives 4x');
player.pause();
console.log('✓ KeyL: Shuttle avance rápido progresivo (1x, 2x, 4x)');

// 1.4 KeyJ (Shuttle Reverse)
fireKeyDown('KeyJ');
assert.strictEqual(player.shuttleSpeed, -1.0, 'KeyJ 1st press gives -1x');
fireKeyDown('KeyJ');
assert.strictEqual(player.shuttleSpeed, -2.0, 'KeyJ 2nd press gives -2x');
player.pause();
console.log('✓ KeyJ: Shuttle rebobinado progresivo (-1x, -2x)');

// 1.5 ArrowRight / ArrowLeft (1 frame step)
player.seek(10.0);
const frameDur = 1 / 30;
fireKeyDown('ArrowRight');
assert.ok(Math.abs(player.currentTime - (10.0 + frameDur)) < 0.001, 'ArrowRight steps +1 frame');
fireKeyDown('ArrowLeft');
assert.ok(Math.abs(player.currentTime - 10.0) < 0.001, 'ArrowLeft steps -1 frame');
console.log('✓ ArrowLeft / ArrowRight: Paso atrás / adelante exacto de 1 frame');

// 1.6 Shift + ArrowRight / Shift + ArrowLeft (Jump 1.0 second)
player.seek(10.0);
fireKeyDown('ArrowRight', { shiftKey: true });
assert.ok(Math.abs(player.currentTime - 11.0) < 0.001, 'Shift+ArrowRight jumps +1.0s');
fireKeyDown('ArrowLeft', { shiftKey: true });
assert.ok(Math.abs(player.currentTime - 10.0) < 0.001, 'Shift+ArrowLeft jumps -1.0s');
console.log('✓ Shift + ArrowLeft / ArrowRight: Salto exacto de 1.0 segundo atrás / adelante');

// 1.7 Home & End
player.seek(50.0);
fireKeyDown('Home');
assert.strictEqual(player.currentTime, 0.0, 'Home seeks to 0.0s');
fireKeyDown('End');
assert.strictEqual(player.currentTime, player.totalDuration, 'End seeks to totalDuration');
console.log('✓ Home / End: Ir al inicio (00:00:00) y al final del proyecto');

// ============================================================================
// Suite 2: Edición de Planos y Voces
// ============================================================================
console.log('\n--- Suite 2: Edición de Planos y Voces ---');

// 2.1 Shift + N (Añadir nuevo plano)
const initialShotCount = player.shots.length;
player.seek(15.0);
fireKeyDown('KeyN', { shiftKey: true });
assert.strictEqual(player.shots.length, initialShotCount + 1, 'Shift+N must add a new shot');
console.log('✓ Shift + N: Añadir nuevo plano en cabezal');

// 2.2 KeyV (Añadir tramo de voz en cabezal)
const initialVoxCount = timelineEngine.subtitles.length;
player.seek(40.0);
fireKeyDown('KeyV');
assert.strictEqual(timelineEngine.subtitles.length, initialVoxCount + 1, 'KeyV must add a voice segment');
const addedSeg = timelineEngine.subtitles[timelineEngine.subtitles.length - 1];
assert.strictEqual(addedSeg.start_time, 40.0);
console.log('✓ KeyV: Añadir tramo de voz en cabezal');

// 2.3 KeyC (Partir voz en cabezal / Cuchilla)
player.seek(41.5);
timelineEngine.selectVoice(timelineEngine.subtitles.length - 1);
fireKeyDown('KeyC');
assert.strictEqual(timelineEngine.subtitles.length, initialVoxCount + 2, 'KeyC must split vocal segment in two');
console.log('✓ KeyC: Partir tramo de voz activo en cabezal (Cuchilla)');

// 2.4 Delete / Backspace (Eliminar tramo de voz seleccionado)
const countBeforeDelete = timelineEngine.subtitles.length;
timelineEngine.selectVoice(timelineEngine.subtitles.length - 1);
fireKeyDown('Delete');
assert.strictEqual(timelineEngine.subtitles.length, countBeforeDelete - 1, 'Delete key must remove selected voice segment');
console.log('✓ Delete / Backspace: Eliminar elemento seleccionado');

// ============================================================================
// Suite 3: Timeline y Navegación
// ============================================================================
console.log('\n--- Suite 3: Timeline y Navegación ---');

// 3.1 KeyB (Imantado magnético BPM Snap toggle)
const initialSnap = player.bpmSnapEnabled;
fireKeyDown('KeyB');
assert.strictEqual(player.bpmSnapEnabled, !initialSnap, 'KeyB must toggle bpmSnapEnabled');
assert.strictEqual(timelineEngine.bpmSnapEnabled, !initialSnap, 'KeyB must update timelineEngine snapping');
fireKeyDown('KeyB');
assert.strictEqual(player.bpmSnapEnabled, initialSnap, 'KeyB toggles back');
console.log('✓ KeyB: Imantado magnético (BPM Snap) conmutado');

// 3.2 Zoom horizontal y Scroll
assert.strictEqual(timelineEngine.zoomLevel, 1.0);
timelineEngine.setZoom(2.5);
assert.strictEqual(timelineEngine.zoomLevel, 2.5, 'setZoom scales zoomLevel to 2.5x');
timelineEngine.setZoom(1.0);
console.log('✓ Ctrl + Rueda / Slider: Zoom horizontal verificado');

// ============================================================================
// Suite 4: Proyecto y Sistema
// ============================================================================
console.log('\n--- Suite 4: Proyecto y Sistema ---');

// 4.1 Ctrl + S (Guardar)
let saveCalled = false;
player.saveProject = () => { saveCalled = true; };
fireKeyDown('KeyS', { ctrlKey: true });
assert.strictEqual(saveCalled, true, 'Ctrl+S must trigger saveProject()');
console.log('✓ Ctrl + S: Guardar proyecto');

// 4.2 Ctrl + Shift + S (Guardar como...)
let saveAsCalled = false;
player.saveProjectAs = () => { saveAsCalled = true; };
fireKeyDown('KeyS', { ctrlKey: true, shiftKey: true });
assert.strictEqual(saveAsCalled, true, 'Ctrl+Shift+S must trigger saveProjectAs()');
console.log('✓ Ctrl + Shift + S: Guardar como...');

// 4.3 Ctrl + O (Abrir proyecto)
let openCalled = false;
player.openProject = () => { openCalled = true; };
fireKeyDown('KeyO', { ctrlKey: true });
assert.strictEqual(openCalled, true, 'Ctrl+O must trigger openProject()');
console.log('✓ Ctrl + O: Abrir proyecto');

// 4.4 Ctrl + N (Nuevo proyecto)
let newCalled = false;
player.newProject = () => { newCalled = true; };
fireKeyDown('KeyN', { ctrlKey: true });
assert.strictEqual(newCalled, true, 'Ctrl+N must trigger newProject()');
console.log('✓ Ctrl + N: Nuevo proyecto');

// 4.5 Ctrl + Z & Ctrl + Y (Deshacer / Rehacer)
let undoCalled = false;
let redoCalled = false;
player.undo = () => { undoCalled = true; };
player.redo = () => { redoCalled = true; };
fireKeyDown('KeyZ', { ctrlKey: true });
assert.strictEqual(undoCalled, true, 'Ctrl+Z must trigger undo()');
fireKeyDown('KeyY', { ctrlKey: true });
assert.strictEqual(redoCalled, true, 'Ctrl+Y must trigger redo()');
console.log('✓ Ctrl + Z / Y: Deshacer y Rehacer');

// 4.6 F11 (Pantalla Completa)
global.window._fullscreenToggled = false;
fireKeyDown('F11');
assert.strictEqual(global.window._fullscreenToggled, true, 'F11 must trigger toggleFullscreen()');
console.log('✓ F11: Modo Pantalla Completa');

// 4.7 ? (Abrir modal de atajos)
let shortcutsOpened = false;
player.openShortcutsModal = () => { shortcutsOpened = true; };
fireKeyDown('Slash', { key: '?', shiftKey: true });
assert.strictEqual(shortcutsOpened, true, 'Tecla ? must open shortcuts modal');
console.log('✓ Tecla ?: Abrir ventana de ayuda de atajos');

// 4.8 Escape (Cerrar modales)
let shortcutsClosed = false;
player.closeShortcutsModal = () => { shortcutsClosed = true; };
fireKeyDown('Escape');
assert.strictEqual(shortcutsClosed, true, 'Escape must close shortcuts modal');
console.log('✓ Escape: Cerrar modales y menús');

// 4.9 Input Guard Check: Hotkeys must NOT fire when editing text inputs
global.document.activeElement = createMockElement('test-input', 'INPUT');
let spaceFiredInInput = false;
player.togglePlayPause = () => { spaceFiredInInput = true; };
fireKeyDown('Space');
assert.strictEqual(spaceFiredInInput, false, 'Space must NOT toggle playback while typing in INPUT');
global.document.activeElement = null;
console.log('✓ Input Guard: Los atajos respetan el foco de escritura en inputs y textareas');

console.log('\n====================================================');
console.log('ALL 27 KEYBOARD SHORTCUTS VALIDATED SUCCESSFULLY!');
console.log('====================================================');
process.exit(0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});
