'use strict';

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const {
  getWorkPaths,
  loadConfig,
  loadSettings,
  resolveInitialProject
} = require('./src/main/index.js');

const { TimelineEngine } = (() => {
  const mod = require('./src/renderer/timeline.js');
  return { TimelineEngine: mod.TimelineEngine || mod };
})();

console.log('====================================================');
console.log('Running Clean First-Run (Zero Projects) Test Suite');
console.log('====================================================');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rmSafe(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch (_) {}
}

function createMockElement(id) {
  const el = {
    id,
    tagName: 'DIV',
    textContent: '',
    value: '',
    innerHTML: '',
    style: {},
    dataset: {},
    children: [],
    classList: {
      _set: new Set(),
      add(c) { this._set.add(c); },
      remove(c) { this._set.delete(c); },
      toggle(c, force) {
        if (force === undefined) {
          if (this._set.has(c)) this._set.delete(c);
          else this._set.add(c);
        } else if (force) {
          this._set.add(c);
        } else {
          this._set.delete(c);
        }
      },
      contains(c) { return this._set.has(c); }
    },
    addEventListener: () => {},
    removeEventListener: () => {},
    setAttribute(k, v) { this[k] = v; },
    getAttribute(k) { return this[k] !== undefined ? this[k] : null; },
    removeAttribute(k) { delete this[k]; },
    appendChild(child) { this.children.push(child); return child; },
    querySelector: () => null,
    querySelectorAll: () => [],
    getBoundingClientRect: () => ({ left: 0, width: 1000, height: 100 }),
    getContext: () => ({
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      fillRect: () => {},
      clearRect: () => {},
      beginPath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      arc: () => {},
      fill: () => {},
      stroke: () => {},
      roundRect: () => {},
      fillText: () => {},
      drawImage: () => {},
      createRadialGradient: () => ({ addColorStop: () => {} })
    }),
    load: () => {},
    play: () => Promise.resolve(),
    pause: () => {},
    remove: () => {}
  };
  return el;
}

(async () => {
  const tempHome = makeTempDir('td_first_run_');
  try {
    // ------------------------------------------------------------------------
    // 1. Main Process Helpers: Missing & Empty ~/.timeline-director/
    // ------------------------------------------------------------------------
    console.log('\n--- Suite 1: Main Process Clean First-Run ---');
    const paths = getWorkPaths(tempHome);
    assert.ok(!fs.existsSync(paths.workDir), 'Temp work dir must not exist initially');

    const cfg = loadConfig(paths);
    assert.strictEqual(cfg.last_opened_project, null, 'Default config must not set last_opened_project');
    assert.deepStrictEqual(cfg.recent_projects, [], 'Default config must have empty recent_projects');

    const settings = loadSettings(paths);
    assert.strictEqual(settings.lastOpenProject, null, 'Default settings lastOpenProject must be null');
    assert.deepStrictEqual(settings.recentProjects, [], 'Default settings recentProjects must be empty');

    const initialMissing = resolveInitialProject(paths);
    assert.deepStrictEqual(initialMissing, { path: null, data: null }, 'Missing workDir must return null project');
    assert.ok(!fs.existsSync(paths.workDir), 'resolveInitialProject must not create ~/.timeline-director/');

    // Empty projects directory
    fs.mkdirSync(paths.defaultProjectsDir, { recursive: true });
    const initialEmpty = resolveInitialProject(paths);
    assert.deepStrictEqual(initialEmpty, { path: null, data: null }, 'Empty projects dir must return null project');
    assert.deepStrictEqual(fs.readdirSync(paths.defaultProjectsDir), [], 'No default project folder may be created');

    // Config pointing to missing project file
    fs.writeFileSync(
      paths.configFile,
      JSON.stringify({ last_opened_project: path.join(paths.defaultProjectsDir, 'deleted', 'project.json') }),
      'utf8'
    );
    const initialDeleted = resolveInitialProject(paths);
    assert.deepStrictEqual(initialDeleted, { path: null, data: null }, 'Deleted last_opened_project must return null project');

    // Config pointing to an existing valid project file
    const validProjDir = path.join(paths.defaultProjectsDir, 'mi-proyecto');
    const validProjFile = path.join(validProjDir, 'project.json');
    fs.mkdirSync(validProjDir, { recursive: true });
    const validProjData = { project_name: 'Mi Proyecto', duration: 30, fps: 24, bpm: 110, shots: [] };
    fs.writeFileSync(validProjFile, JSON.stringify(validProjData), 'utf8');
    fs.writeFileSync(
      paths.configFile,
      JSON.stringify({ last_opened_project: validProjFile, recent_projects: [validProjFile] }),
      'utf8'
    );
    const initialValid = resolveInitialProject(paths);
    assert.strictEqual(initialValid.path, validProjFile);
    assert.strictEqual(initialValid.data.project_name, 'Mi Proyecto');
    console.log('✓ Main process clean first-run & explicit project resolution passed.');

    // ------------------------------------------------------------------------
    // 2. Renderer: DualPlayerEngine Empty State & TimelineEngine Defaults
    // ------------------------------------------------------------------------
    console.log('\n--- Suite 2: Renderer Empty / Welcome State ---');
    const domElements = new Map();
    const getEl = (id) => {
      if (!domElements.has(id)) domElements.set(id, createMockElement(id));
      return domElements.get(id);
    };

    global.document = {
      getElementById: getEl,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => createMockElement('dyn'),
      activeElement: null,
      title: '',
      body: createMockElement('body')
    };
    global.window = {
      addEventListener: () => {},
      removeEventListener: () => {},
      electronAPI: {
        getInitialProject: async () => ({ path: null, data: null }),
        sendMCPState: () => {},
        toMediaUrl: (p) => `media-file://${p}`
      }
    };
    global.Image = class { constructor() { this.src = ''; } };

    const tl = new TimelineEngine();
    assert.strictEqual(tl.totalDuration, 0.0, 'TimelineEngine default totalDuration should be 0');
    assert.strictEqual(tl.bpm, 120.0, 'TimelineEngine default bpm should be 120');
    assert.deepStrictEqual(tl.scoreSections, [], 'TimelineEngine default scoreSections should be empty');
    assert.strictEqual(tl.activeShotId, null, 'TimelineEngine default activeShotId should be null');
    tl.laneScore = createMockElement('lane-score-content');
    tl.totalDuration = 0;
    tl.renderTrackScore();
    assert.strictEqual(tl.scoreSections.length, 0, 'renderTrackScore with 0 duration must keep scoreSections empty');
    tl.currentBarDisplay = getEl('current-bar-display');
    tl.setPlayhead(0, 'external');
    assert.strictEqual(tl.currentBarDisplay.textContent, 'COMPÁS — / —', 'Bar display must show empty placeholder');

    global.window.timelineEngine = tl;

    const { DualPlayerEngine, CANONICAL_SHOTS } = require('./src/renderer/player.js');
    assert.deepStrictEqual(CANONICAL_SHOTS, [], 'CANONICAL_SHOTS must be empty (no hardcoded seed project)');

    const player = new DualPlayerEngine();
    await player.initProject();

    assert.strictEqual(player.hasProject, false, 'hasProject must be false on clean first run');
    assert.strictEqual(player.projectPath, null, 'projectPath must be null on clean first run');
    assert.strictEqual(player.projectName, '', 'projectName must be empty on clean first run');
    assert.strictEqual(player.shots.length, 0, 'shots must be empty on clean first run');
    assert.strictEqual(player.totalDuration, 0.0, 'totalDuration must be 0 on clean first run');
    assert.strictEqual(player.totalFrames, 0, 'totalFrames must be 0 on clean first run');
    assert.strictEqual(getEl('project-name-display').textContent, 'Sin proyecto');
    assert.strictEqual(getEl('welcome-empty-state').style.display, 'flex', 'Welcome overlay must be visible');
    assert.strictEqual(getEl('shot-overlay').style.display, 'none', 'Shot overlay must be hidden');
    assert.strictEqual(getEl('current-bar-display').textContent, 'COMPÁS — / —');

    // Empty state actions must not crash or produce NaN
    player.seek(10);
    assert.strictEqual(player.currentTime, 0);
    player.renderCanvasFrame(0);
    const fullState = player.getFullState();
    assert.strictEqual(fullState.project_loaded, false);
    assert.strictEqual(fullState.project_name, null);
    assert.strictEqual(fullState.currentBar, 0);
    assert.strictEqual(fullState.totalBars, 0);
    const saveRes = await player.saveProject();
    assert.strictEqual(saveRes.success, false, 'saveProject must not silently save without an active project');

    // Transition from empty state into a real project
    player.loadProject({
      project_name: 'Primer Proyecto',
      duration: 40.0,
      fps: 25.0,
      bpm: 120.0,
      shots: [{ id: 1, name: 'Apertura', title: 'Apertura', start_time: 0, end_time: 40, duration: 40 }],
      media: { duration_seconds: 40.0, fps: 25.0, bpm: 120.0 }
    }, validProjFile);
    assert.strictEqual(player.hasProject, true);
    assert.strictEqual(player.projectName, 'Primer Proyecto');
    assert.strictEqual(getEl('project-name-display').textContent, 'Primer Proyecto');
    assert.strictEqual(getEl('welcome-empty-state').style.display, 'none', 'Welcome overlay must hide once project loads');
    assert.notStrictEqual(getEl('shot-overlay').style.display, 'none', 'Shot overlay must restore once project loads');
    console.log('✓ Renderer empty / welcome state and project load transition passed.');

    // ------------------------------------------------------------------------
    // 3. MCP Server (server.py): Isolated Clean First-Run
    // ------------------------------------------------------------------------
    console.log('\n--- Suite 3: MCP Server Clean First-Run ---');
    const mcpHome = makeTempDir('td_mcp_first_run_');
    try {
      const serverPy = path.join(__dirname, 'plugins', 'timeline-director', 'mcp_server', 'server.py');
      const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
      const env = {
        ...process.env,
        HOME: mcpHome,
        USERPROFILE: mcpHome,
        TIMELINE_PROJECT_FILE: ''
      };
      delete env.TIMELINE_PROJECT_FILE;

      // 3.1 --test flag must exit 0 and NOT create 05-Awaken-The-Lyre
      const selfTest = spawnSync(pythonCmd, [serverPy, '--offline', '--test'], {
        cwd: mcpHome,
        env,
        encoding: 'utf8'
      });
      assert.strictEqual(selfTest.status, 0, `server.py --test failed: ${selfTest.stderr}`);
      assert.ok(
        selfTest.stderr.includes('No active project loaded'),
        `Expected 'No active project loaded' in stderr, got: ${selfTest.stderr}`
      );
      assert.ok(
        !fs.existsSync(path.join(mcpHome, '.timeline-director')),
        'server.py --test must not create ~/.timeline-director/'
      );

      // 3.2 stdio JSON-RPC session with empty HOME
      const rpcInput = [
        JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
        JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'director_get_state', arguments: {} } }),
        JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'director_get_cast', arguments: {} } }),
        JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'director_add_shot', arguments: { start_time: 0, end_time: 5 } } }),
        JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'director_new_project', arguments: { project_name: 'Clean Test Project', duration: 20, fps: 30, bpm: 120 } } })
      ].join('\n') + '\n';

      const rpcRes = spawnSync(pythonCmd, [serverPy, '--offline'], {
        cwd: mcpHome,
        env,
        input: rpcInput,
        encoding: 'utf8'
      });
      assert.strictEqual(rpcRes.status, 0, `server.py RPC run failed: ${rpcRes.stderr}`);
      const responses = rpcRes.stdout.trim().split('\n').map((l) => JSON.parse(l));
      assert.strictEqual(responses.length, 5, 'Expected 5 JSON-RPC responses');

      const statePayload = JSON.parse(responses[1].result.content[0].text);
      assert.strictEqual(statePayload.project_loaded, false);
      assert.strictEqual(statePayload.project_name, null);
      assert.deepStrictEqual(statePayload.shots, []);
      assert.strictEqual(statePayload.paths.project_file, null);
      assert.strictEqual(statePayload.paths.project_dir, null);

      const castPayload = JSON.parse(responses[2].result.content[0].text);
      assert.deepStrictEqual(castPayload, { cast: {}, list: [] });

      assert.strictEqual(responses[3].result.isError, true, 'director_add_shot must error when no project is loaded');
      assert.ok(
        !fs.existsSync(path.join(mcpHome, '.timeline-director', 'projects', '05-Awaken-The-Lyre')),
        'Must never auto-create 05-Awaken-The-Lyre'
      );

      const newProjPayload = JSON.parse(responses[4].result.content[0].text);
      assert.strictEqual(newProjPayload.project_name, 'Clean Test Project');
      assert.ok(fs.existsSync(path.join(mcpHome, '.timeline-director', 'projects', 'Clean_Test_Project', 'project.json')));
      assert.ok(
        !fs.existsSync(path.join(mcpHome, '.timeline-director', 'projects', '05-Awaken-The-Lyre')),
        'Creating a new project must never touch 05-Awaken-The-Lyre'
      );
      console.log('✓ MCP server clean first-run (no auto-creation, graceful empty state, new_project) passed.');
    } finally {
      rmSafe(mcpHome);
    }

    // ------------------------------------------------------------------------
    // 4. Static Check: No Hardcoded Awaken The Lyre in Runtime Source Files
    // ------------------------------------------------------------------------
    console.log('\n--- Suite 4: Static Hardcoded-Project Check ---');
    const filesToCheck = [
      path.join(__dirname, 'src', 'main', 'index.js'),
      path.join(__dirname, 'src', 'renderer', 'index.html'),
      path.join(__dirname, 'src', 'renderer', 'player.js'),
      path.join(__dirname, 'src', 'renderer', 'timeline.js'),
      path.join(__dirname, 'src', 'renderer', 'preview_manager.js'),
      path.join(__dirname, 'plugins', 'timeline-director', 'mcp_server', 'server.py')
    ];
    for (const file of filesToCheck) {
      const content = fs.readFileSync(file, 'utf8');
      assert.ok(!/05-Awaken-The-Lyre/i.test(content), `Found hardcoded 05-Awaken-The-Lyre in ${file}`);
      assert.ok(!/Awaken The Lyre/i.test(content), `Found hardcoded 'Awaken The Lyre' in ${file}`);
      assert.ok(!/Awaken_The_Lyre/i.test(content), `Found hardcoded Awaken_The_Lyre in ${file}`);
    }
    console.log('✓ Static check confirmed zero hardcoded Awaken The Lyre references in runtime source.');

    console.log('\n====================================================');
    console.log('✔ ALL CLEAN FIRST-RUN TESTS PASSED');
    console.log('====================================================');
  } finally {
    rmSafe(tempHome);
  }
})().catch((err) => {
  console.error('\n❌ First-run test failed:', err);
  process.exit(1);
});
