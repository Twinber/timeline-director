/**
 * Milestone 4 Canonical Verification Suite: M4_MCP_SERVER_INTEGRATION
 *
 * Verifies all Milestone 4 features:
 *   1. Python MCP Server Script & Executability (server.py, test_client.py, py_compile)
 *   2. MCP Protocol Handshake & 10 Tools Listing via stdio JSON-RPC
 *   3. All 10 Timeline Director Tools Execution over stdio
 *   4. Offline Disk Fallback & Boundary Error Handling (inverted bounds, non-existent shots, atomic persistence)
 *   5. Live WebSocket Dual-Mode Transport & Transparent Fallback
 *   6. Gemini MCP Config Registration (/home/twinber/.gemini/config/mcp_config.json)
 *   7. Execution of Automated Python Test Client (mcp_server/test_client.py)
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { WebSocketServer } = require('ws');

console.log('====================================================');
console.log('Running Milestone 4 Verification Suite (MCP Server)');
console.log('====================================================');

const projectRoot = path.resolve(__dirname);
const serverScript = path.join(projectRoot, 'mcp_server', 'server.py');
const testClientScript = path.join(projectRoot, 'mcp_server', 'test_client.py');
const mcpConfigPath = '/home/twinber/.gemini/config/mcp_config.json';

// Helper to spawn server and run RPC calls
function createRpcSession(args = []) {
  const child = spawn('python3', [serverScript, ...args], {
    cwd: projectRoot,
    stdio: ['pipe', 'pipe', 'pipe']
  });

  let idCounter = 0;

  function call(method, params = {}) {
    return new Promise((resolve, reject) => {
      idCounter++;
      const reqId = idCounter;
      const payload = JSON.stringify({
        jsonrpc: '2.0',
        id: reqId,
        method,
        params
      }) + '\n';

      let stdoutBuf = '';
      const timer = setTimeout(() => {
        child.stdout.removeListener('data', onData);
        reject(new Error(`Timeout waiting for response to ${method} (id: ${reqId})`));
      }, 4000);

      function onData(chunk) {
        stdoutBuf += chunk.toString('utf8');
        const lines = stdoutBuf.split('\n');
        for (const line of lines) {
          if (!line.trim()) continue;
          try {
            const parsed = JSON.parse(line);
            if (parsed.id === reqId) {
              clearTimeout(timer);
              child.stdout.removeListener('data', onData);
              resolve(parsed);
              return;
            }
          } catch (_) {}
        }
      }

      child.stdout.on('data', onData);
      child.stdin.write(payload);
    });
  }

  function close() {
    try {
      child.kill('SIGTERM');
    } catch (_) {}
  }

  return { child, call, close };
}

(async () => {
  const projectFile = path.join(projectRoot, 'timeline_project.json');
  const projectBackup = fs.existsSync(projectFile) ? fs.readFileSync(projectFile, 'utf8') : null;
  const canonicalFile = '/home/twinber/Nova/iaLabs/timeline_projects/05-Awaken-The-Lyre/project.json';
  const canonicalBackup = fs.existsSync(canonicalFile) ? fs.readFileSync(canonicalFile, 'utf8') : null;
  try {
    // ========================================================================
    // Suite 1: Python MCP Server Files & Syntax
    // ========================================================================
    console.log('\n--- Suite 1: Python MCP Server Scripts & Compilation ---');
    assert.ok(fs.existsSync(serverScript), `mcp_server/server.py must exist at ${serverScript}`);
    assert.ok(fs.existsSync(testClientScript), `mcp_server/test_client.py must exist at ${testClientScript}`);

    // Verify shebang and executability
    const serverContent = fs.readFileSync(serverScript, 'utf8');
    assert.ok(serverContent.startsWith('#!/usr/bin/env python3'), 'server.py must start with python3 shebang');

    const clientContent = fs.readFileSync(testClientScript, 'utf8');
    assert.ok(clientContent.startsWith('#!/usr/bin/env python3'), 'test_client.py must start with python3 shebang');

    // Verify clean Python syntax compilation
    const compileServer = spawnSync('python3', ['-m', 'py_compile', serverScript], { encoding: 'utf8' });
    assert.strictEqual(compileServer.status, 0, `server.py compilation failed: ${compileServer.stderr}`);

    const compileClient = spawnSync('python3', ['-m', 'py_compile', testClientScript], { encoding: 'utf8' });
    assert.strictEqual(compileClient.status, 0, `test_client.py compilation failed: ${compileClient.stderr}`);

    // Test --test flag
    const testFlagCheck = spawnSync('python3', [serverScript, '--test'], { encoding: 'utf8' });
    assert.strictEqual(testFlagCheck.status, 0, `server.py --test failed: ${testFlagCheck.stderr}`);
    assert.ok(testFlagCheck.stderr.includes('Tools defined'), 'server.py --test must output diagnostics');

    console.log('✓ server.py and test_client.py verified with clean Python 3 compilation and diagnostics.');

    // ========================================================================
    // Suite 2: MCP Protocol Handshake & Tools Listing
    // ========================================================================
    console.log('\n--- Suite 2: MCP Protocol Handshake & Tools Listing ---');
    const session = createRpcSession(['--offline']);

    // 2.1 initialize
    const initRes = await session.call('initialize', {});
    assert.strictEqual(initRes.jsonrpc, '2.0');
    assert.ok(initRes.result, 'initialize must return result');
    assert.strictEqual(initRes.result.serverInfo.name, 'timeline-director');
    assert.strictEqual(initRes.result.serverInfo.version, '1.0.0');
    assert.ok(initRes.result.capabilities && initRes.result.capabilities.tools !== undefined);

    // 2.2 tools/list
    const listRes = await session.call('tools/list', {});
    assert.strictEqual(listRes.jsonrpc, '2.0');
    const tools = listRes.result.tools;
    assert.ok(Array.isArray(tools), 'tools must be an array');
    assert.strictEqual(tools.length, 24, 'Must expose exactly 24 MCP tools');

    const expectedTools = [
      'director_get_state',
      'director_seek',
      'director_add_shot',
      'director_update_shot',
      'director_set_shot_image',
      'director_generate_keyframe',
      'director_load_score',
      'director_set_note',
      'director_update_subtitle',
      'director_split_voice',
      'director_add_voice',
      'director_export_manifest',
      'director_get_atmosphere',
      'director_update_atmosphere',
      'director_split_atmosphere',
      'director_delete_atmosphere',
      'director_open_project',
      'director_save_project',
      'director_new_project',
      'director_get_cast',
      'director_add_character',
      'director_update_character',
      'director_delete_character',
      'director_get_keyframe_queue'
    ];

    const foundNames = tools.map(t => t.name);
    for (const exp of expectedTools) {
      assert.ok(foundNames.includes(exp), `Missing tool schema for: ${exp}`);
      const t = tools.find(x => x.name === exp);
      assert.ok(t.description && t.description.length > 0, `Tool ${exp} must have description`);
      assert.strictEqual(t.inputSchema.type, 'object', `Tool ${exp} inputSchema must be type object`);
    }

    console.log('✓ Handshake initialize and tools/list returned exactly 24 tools with full schemas.');

    // ========================================================================
    // Suite 3: All 10 MCP Tools Execution
    // ========================================================================
    console.log('\n--- Suite 3: All 10 MCP Tools Execution over Stdio ---');

    // Tool 1: director_get_state
    const stateRes = await session.call('tools/call', { name: 'director_get_state', arguments: {} });
    assert.strictEqual(stateRes.result.isError, false);
    const stateJson = JSON.parse(stateRes.result.content[0].text);
    assert.strictEqual(stateJson.project_name, 'Awaken The Lyre');
    assert.strictEqual(stateJson.media.bpm, 93);
    assert.ok(Array.isArray(stateJson.shots));
    assert.ok(stateJson.shots.length >= 14);
    assert.ok(Array.isArray(stateJson.atmosphere), 'director_get_state exposes atmosphere track');
    assert.ok(stateJson.activeAtmosphere !== undefined, 'director_get_state resolves activeAtmosphere');

    // Tool 2: director_seek
    const seekRes = await session.call('tools/call', { name: 'director_seek', arguments: { time: 84.0 } });
    assert.strictEqual(seekRes.result.isError, false);
    const seekData = JSON.parse(seekRes.result.content[0].text);
    assert.strictEqual(seekData.currentTime, 84.0);
    assert.strictEqual(seekData.smpte, '00:01:24:00');

    // Tool 3: director_add_shot
    const addRes = await session.call('tools/call', {
      name: 'director_add_shot',
      arguments: {
        start_time: 12.0,
        end_time: 18.0,
        title: 'Interludio Armónico',
        prompt: 'Vega y Nova en plano detalle mientras la luz solar entra por la claraboya',
        character_id: 'nova'
      }
    });
    assert.strictEqual(addRes.result.isError, false);
    const addData = JSON.parse(addRes.result.content[0].text);
    assert.strictEqual(addData.newShot.title, 'Interludio Armónico');
    assert.strictEqual(addData.newShot.start_time, 12.0);
    assert.strictEqual(addData.newShot.end_time, 18.0);
    const newShotId = addData.newShot.id;

    // Tool 4: director_update_shot
    const updateRes = await session.call('tools/call', {
      name: 'director_update_shot',
      arguments: {
        shot_id: newShotId,
        patch: {
          title: 'Interludio Armónico Modificado',
          prompt: 'Revisión: niebla azul-cian con filamentos góticos'
        }
      }
    });
    assert.strictEqual(updateRes.result.isError, false);
    const updateData = JSON.parse(updateRes.result.content[0].text);
    assert.strictEqual(updateData.shot.title, 'Interludio Armónico Modificado');

    // Tool 4 Parity: atmosphere update via director_update_shot
    const atmUpdateRes = await session.call('tools/call', {
      name: 'director_update_shot',
      arguments: {
        shot_id: 'atm_1',
        patch: {
          color_temp: '4300K',
          prompt: 'Niebla fría y penumbra con sutil resplandor de mercurio'
        }
      }
    });
    assert.strictEqual(atmUpdateRes.result.isError, false);
    const atmUpdateData = JSON.parse(atmUpdateRes.result.content[0].text);
    assert.strictEqual(atmUpdateData.atmosphere.color_temp, '4300K');

    // Tool 5: director_set_shot_image
    const imgRes = await session.call('tools/call', {
      name: 'director_set_shot_image',
      arguments: {
        shot_id: 1,
        image_path: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_01_catedral_lira_wide.png'
      }
    });
    assert.strictEqual(imgRes.result.isError, false);
    const imgData = JSON.parse(imgRes.result.content[0].text);
    assert.ok(imgData.image_path || imgData.shot?.image_path);

    // Tool 6: director_generate_keyframe
    const genRes = await session.call('tools/call', {
      name: 'director_generate_keyframe',
      arguments: {
        shot_id: 1,
        prompt_override: 'Gran plano general actualizado con 4200K'
      }
    });
    assert.strictEqual(genRes.result.isError, false);
    const genData = JSON.parse(genRes.result.content[0].text);
    assert.strictEqual(genData.prompt, 'Gran plano general actualizado con 4200K');

    // Tool 7: director_load_score
    const scoreRes = await session.call('tools/call', {
      name: 'director_load_score',
      arguments: {
        score_path: '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Take_1_partitura.abc'
      }
    });
    assert.strictEqual(scoreRes.result.isError, false);

    // Tool 8: director_set_note
    const noteRes = await session.call('tools/call', {
      name: 'director_set_note',
      arguments: {
        shot_id: 1,
        note: 'Nota de dirección: mantener temperatura de color gótica'
      }
    });
    assert.strictEqual(noteRes.result.isError, false);
    const noteData = JSON.parse(noteRes.result.content[0].text);
    assert.strictEqual(noteData.note, 'Nota de dirección: mantener temperatura de color gótica');

    // Tool 9: director_update_subtitle
    const subRes = await session.call('tools/call', {
      name: 'director_update_subtitle',
      arguments: {
        subtitle_index: 0,
        singer: 'Vega',
        text: 'En el silencio del cristal...'
      }
    });
    assert.strictEqual(subRes.result.isError, false);

    // Tool 10: director_split_voice
    const splitVoiceRes = await session.call('tools/call', {
      name: 'director_split_voice',
      arguments: { time: 23.5 }
    });
    assert.strictEqual(splitVoiceRes.result.isError, false);
    const splitVoiceData = JSON.parse(splitVoiceRes.result.content[0].text);
    assert.strictEqual(splitVoiceData.status, 'ok');

    // Tool 11: director_export_manifest
    const tempManifest = path.join(projectRoot, 'temp_test_manifest.json');
    const exportRes = await session.call('tools/call', {
      name: 'director_export_manifest',
      arguments: { output_path: tempManifest }
    });
    assert.strictEqual(exportRes.result.isError, false);
    assert.ok(fs.existsSync(tempManifest), 'Manifest file must be created');
    const manifestJson = JSON.parse(fs.readFileSync(tempManifest, 'utf8'));
    assert.strictEqual(manifestJson.project, 'Awaken The Lyre');
    assert.ok(manifestJson.shots.length >= 14);
    fs.unlinkSync(tempManifest);

    // Tool 11: director_get_atmosphere
    const getAtmRes = await session.call('tools/call', {
      name: 'director_get_atmosphere',
      arguments: { time: 5.0 }
    });
    assert.strictEqual(getAtmRes.result.isError, false);
    const getAtmData = JSON.parse(getAtmRes.result.content[0].text);
    assert.ok(getAtmData.activeAtmosphere && getAtmData.activeAtmosphere.id === 'atm_1');
    assert.ok(Array.isArray(getAtmData.atmosphere) && getAtmData.atmosphere.length >= 3);

    // Tool 12: director_update_atmosphere
    const updAtmRes = await session.call('tools/call', {
      name: 'director_update_atmosphere',
      arguments: {
        atmosphere_id: 'atm_1',
        title: 'Noche Penumbra (Master Gótico)',
        prompt: 'Iluminación azul-cian con veladuras de polvo suspendido y sombras afiladas'
      }
    });
    assert.strictEqual(updAtmRes.result.isError, false);
    const updAtmData = JSON.parse(updAtmRes.result.content[0].text);
    assert.strictEqual(updAtmData.atmosphere.title, 'Noche Penumbra (Master Gótico)');

    // Tool 13: director_split_atmosphere
    const splitAtmRes = await session.call('tools/call', {
      name: 'director_split_atmosphere',
      arguments: {
        time: 25.0,
        state: 'ESTADO_01_SOLO_INICIAL',
        title: 'Solo de Piano en Foco',
        color_temp: '3800K',
        prompt: 'Haz cenital blanco cálido sobre el teclado'
      }
    });
    assert.strictEqual(splitAtmRes.result.isError, false);
    const splitAtmData = JSON.parse(splitAtmRes.result.content[0].text);
    const createdAtmId = splitAtmData.newAtmosphere.id;
    assert.ok(createdAtmId.startsWith('atm_'));
    assert.strictEqual(splitAtmData.newAtmosphere.title, 'Solo de Piano en Foco');

    // Tool 14: director_delete_atmosphere
    const delAtmRes = await session.call('tools/call', {
      name: 'director_delete_atmosphere',
      arguments: { atmosphere_id: createdAtmId }
    });
    assert.strictEqual(delAtmRes.result.isError, false);
    const delAtmData = JSON.parse(delAtmRes.result.content[0].text);
    assert.ok(!delAtmData.atmosphere.some(a => a.id === createdAtmId));

    // Tool 15: director_save_project
    const tmpSavePath = path.join(projectRoot, 'tests', 'fixtures', 'test_save_project.json');
    fs.mkdirSync(path.dirname(tmpSavePath), { recursive: true });
    const saveRes = await session.call('tools/call', {
      name: 'director_save_project',
      arguments: { project_path: tmpSavePath }
    });
    assert.strictEqual(saveRes.result.isError, false);
    const saveData = JSON.parse(saveRes.result.content[0].text);
    assert.strictEqual(saveData.status, 'ok');
    assert.ok(fs.existsSync(tmpSavePath), 'Project file must be saved to disk');

    // Tool 16: director_open_project
    const openRes = await session.call('tools/call', {
      name: 'director_open_project',
      arguments: { project_path: tmpSavePath }
    });
    assert.strictEqual(openRes.result.isError, false);
    const openData = JSON.parse(openRes.result.content[0].text);
    assert.strictEqual(openData.project_name, saveData.project_name);
    try { fs.unlinkSync(tmpSavePath); } catch (_) {}

    // Tool 17: director_new_project
    const newProjRes = await session.call('tools/call', {
      name: 'director_new_project',
      arguments: { project_name: 'Proyecto Test MCP', duration: 45.0, bpm: 110.0 }
    });
    assert.strictEqual(newProjRes.result.isError, false);
    const newProjData = JSON.parse(newProjRes.result.content[0].text);
    assert.strictEqual(newProjData.project_name, 'Proyecto Test MCP');
    assert.strictEqual(newProjData.duration, 45.0);
    assert.strictEqual(newProjData.bpm, 110.0);
    assert.strictEqual(newProjData.shots.length, 1);

    // Tool 18: director_get_cast
    const getCastRes = await session.call('tools/call', {
      name: 'director_get_cast',
      arguments: {}
    });
    assert.strictEqual(getCastRes.result.isError, false);
    const getCastData = JSON.parse(getCastRes.result.content[0].text);
    assert.ok(getCastData.cast !== undefined);

    // Tool 19: director_add_character
    const addCharRes = await session.call('tools/call', {
      name: 'director_add_character',
      arguments: {
        name: 'Kael',
        role: 'Guitarrista',
        tag: 'GUITARRISTA',
        color: '#10b981',
        character_sheet: '/path/kael_sheet.png',
        avatar: '/path/kael_avatar.png',
        wan_descriptor: 'cyberpunk rhythm guitarist'
      }
    });
    assert.strictEqual(addCharRes.result.isError, false);
    const addCharData = JSON.parse(addCharRes.result.content[0].text);
    assert.strictEqual(addCharData.character.name, 'Kael');

    // Tool 20: director_update_character
    const updCharRes = await session.call('tools/call', {
      name: 'director_update_character',
      arguments: {
        name: 'Kael',
        character_sheet: '/path/kael_sheet_v2.png',
        tag: 'SOLISTA'
      }
    });
    assert.strictEqual(updCharRes.result.isError, false);
    const updCharData = JSON.parse(updCharRes.result.content[0].text);
    assert.strictEqual(updCharData.character.tag, 'SOLISTA');

    // Tool 21: director_delete_character
    const delCharRes = await session.call('tools/call', {
      name: 'director_delete_character',
      arguments: { name: 'Kael' }
    });
    assert.strictEqual(delCharRes.result.isError, false);
    const delCharData = JSON.parse(delCharRes.result.content[0].text);
    assert.strictEqual(delCharData.deleted, 'Kael');

    // Tool 23: director_get_keyframe_queue
    const queueRes = await session.call('tools/call', {
      name: 'director_get_keyframe_queue',
      arguments: { status: 'all' }
    });
    assert.strictEqual(queueRes.result.isError, false);
    const queueData = JSON.parse(queueRes.result.content[0].text);
    assert.strictEqual(queueData.status, 'ok');
    assert.ok(Array.isArray(queueData.queue));

    // Tool 24: director_add_voice
    const addVoxRes = await session.call('tools/call', {
      name: 'director_add_voice',
      arguments: {
        start_time: 15.0,
        duration: 4.0,
        singer: 'Nova',
        text: 'Línea de voz creada vía MCP stdio'
      }
    });
    assert.strictEqual(addVoxRes.result.isError, false);
    const addVoxData = JSON.parse(addVoxRes.result.content[0].text);
    assert.strictEqual(addVoxData.status, 'ok');
    assert.strictEqual(addVoxData.segment.singer, 'Nova');
    assert.strictEqual(addVoxData.segment.start_time, 15.0);

    session.close();
    console.log('✓ All 24 MCP tools executed successfully over stdio with verified payloads.');

    // ========================================================================
    // Suite 4: Offline Disk Fallback & Boundary Error Handling
    // ========================================================================
    console.log('\n--- Suite 4: Offline Disk Fallback & Error Boundaries ---');
    const errSession = createRpcSession(['--offline']);
    await errSession.call('initialize');

    // 4.1 Inverted Boundaries
    const invRes = await errSession.call('tools/call', {
      name: 'director_add_shot',
      arguments: { start_time: 40.0, end_time: 20.0 }
    });
    assert.strictEqual(invRes.result.isError, true, 'Inverted boundaries must set isError=true');

    // 4.2 Non-Existent Shot Update
    const badUpdRes = await errSession.call('tools/call', {
      name: 'director_update_shot',
      arguments: { shot_id: 999999, patch: { title: 'Ghost' } }
    });
    assert.strictEqual(badUpdRes.result.isError, true);
    assert.ok(badUpdRes.result.content[0].text.toLowerCase().includes('not found'));

    // 4.3 Malformed Timestamp Clean Clamping
    const malformedSeek = await errSession.call('tools/call', {
      name: 'director_seek',
      arguments: { time: 'invalid_time_string' }
    });
    assert.strictEqual(malformedSeek.result.isError, false);
    const clampedData = JSON.parse(malformedSeek.result.content[0].text);
    assert.strictEqual(clampedData.currentTime, 0.0, 'Malformed seek must clamp to 0.0');

    // 4.4 Unsupported Image Format
    const badImgRes = await errSession.call('tools/call', {
      name: 'director_set_shot_image',
      arguments: { shot_id: 1, image_path: 'malicious.exe' }
    });
    assert.strictEqual(badImgRes.result.isError, true);
    assert.ok(badImgRes.result.content[0].text.toLowerCase().includes('unsupported'));

    // 4.5 Defensive Params Validation (params: null must return -32602 without crashing)
    const nullParamRes = await errSession.call('tools/call', null);
    assert.ok(nullParamRes.error, 'Must return error object for null params');
    assert.strictEqual(nullParamRes.error.code, -32602, 'Must return -32602 for null params');
    assert.ok(nullParamRes.error.message.includes('Invalid params'), 'Error message must describe invalid params');

    // 4.6 Non-dict params (string params must return -32602)
    const strParamRes = await errSession.call('tools/call', 'invalid_string');
    assert.ok(strParamRes.error, 'Must return error object for string params');
    assert.strictEqual(strParamRes.error.code, -32602, 'Must return -32602 for string params');

    // 4.7 Unknown tool name (must return -32601)
    const unknownToolRes = await errSession.call('tools/call', { name: 'non_existent_tool' });
    assert.ok(unknownToolRes.error, 'Must return error object for unknown tool');
    assert.strictEqual(unknownToolRes.error.code, -32601, 'Must return -32601 for unknown tool');
    assert.ok(unknownToolRes.error.message.includes('Unknown tool'), 'Error message must note unknown tool');

    errSession.close();
    console.log('✓ Boundary error handling, clamping, format validations, and protocol defenses (-32602, -32601) verified.');

    // ========================================================================
    // Suite 5: Live WebSocket Dual-Mode Transport
    // ========================================================================
    console.log('\n--- Suite 5: Live WebSocket Dual-Mode Transport ---');
    const testWsPort = 49158;
    const wss = new WebSocketServer({ port: testWsPort, host: '127.0.0.1' });

    let wsHandshakeReceived = false;
    let wsCommandReceived = false;

    wss.on('connection', (ws) => {
      wsHandshakeReceived = true;
      ws.send(JSON.stringify({
        type: 'connection_ack',
        app: 'Timeline Director Suite',
        port: testWsPort
      }));

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString());
          if (msg.action === 'director_get_state') {
            wsCommandReceived = true;
            ws.send(JSON.stringify({
              status: 'ok',
              requestId: msg.requestId,
              data: {
                project_name: 'Awaken The Lyre (Live WS Electron)',
                version: '1.0.0',
                media: { bpm: 93 },
                shots: []
              }
            }));
          }
        } catch (_) {}
      });
    });

    await new Promise(resolve => wss.on('listening', resolve));

    // Spawn MCP server pointing to test WebSocket port
    const liveSession = createRpcSession(['--port', String(testWsPort)]);
    await liveSession.call('initialize');

    const liveState = await liveSession.call('tools/call', { name: 'director_get_state', arguments: {} });
    assert.strictEqual(liveState.result.isError, false);
    const liveData = JSON.parse(liveState.result.content[0].text);
    assert.strictEqual(liveData.project_name, 'Awaken The Lyre (Live WS Electron)');
    assert.ok(wsHandshakeReceived, 'WebSocket handshake must be completed');
    assert.ok(wsCommandReceived, 'Command must be relayed over WebSocket');

    liveSession.close();
    wss.close();
    console.log('✓ Live WebSocket RFC 6455 transport and bidirectional dispatch verified.');

    // ========================================================================
    // Suite 6: MCP Config Registration (/home/twinber/.gemini/config/mcp_config.json)
    // ========================================================================
    console.log('\n--- Suite 6: Gemini MCP Config Registration ---');
    assert.ok(fs.existsSync(mcpConfigPath), `mcp_config.json must exist at ${mcpConfigPath}`);

    const config = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8'));
    assert.ok(config.mcpServers, 'Must contain mcpServers');

    const entry = config.mcpServers['timeline-director'];
    assert.ok(entry, 'timeline-director must be registered in mcpServers');
    assert.strictEqual(entry.command, '/usr/bin/python3', 'command must be /usr/bin/python3');
    assert.ok(Array.isArray(entry.args) && entry.args.length >= 1, 'args must be array with script path');
    assert.strictEqual(path.resolve(entry.args[0]), path.resolve(serverScript));
    assert.strictEqual(path.resolve(entry.cwd), projectRoot);
    assert.strictEqual(entry.disabled, false);

    // Verify preservation of pre-existing servers
    assert.ok(config.mcpServers.blender, 'Pre-existing server blender must be preserved');
    assert.ok(config.mcpServers['google-photos'], 'Pre-existing server google-photos must be preserved');
    assert.ok(config.mcpServers['google-workspace'], 'Pre-existing server google-workspace must be preserved');

    console.log('✓ /home/twinber/.gemini/config/mcp_config.json registration verified with existing servers preserved.');

    // ========================================================================
    // Suite 7: Automated Python Test Client
    // ========================================================================
    console.log('\n--- Suite 7: Automated Python Test Client ---');
    const clientRun = spawnSync('python3', [testClientScript], {
      cwd: projectRoot,
      encoding: 'utf8'
    });
    assert.strictEqual(clientRun.status, 0, `mcp_server/test_client.py failed: ${clientRun.stderr}`);
    assert.ok(clientRun.stdout.includes('ALL 31 MCP CLIENT VERIFICATION TESTS PASSED'), 'test_client.py must pass all 31 tests');
    console.log('✓ python3 mcp_server/test_client.py passed all 31 tests cleanly.');

    console.log('\n====================================================');
    console.log('ALL 7 MILESTONE 4 TEST SUITES PASSED PERFECTLY!');
    console.log('====================================================\n');
  } catch (err) {
    console.error('\n✖ MILESTONE 4 SUITE FAILED:', err);
    process.exitCode = 1;
  } finally {
    if (projectBackup && fs.existsSync(projectFile)) {
      fs.writeFileSync(projectFile, projectBackup, 'utf8');
    }
    if (canonicalBackup && fs.existsSync(canonicalFile)) {
      fs.writeFileSync(canonicalFile, canonicalBackup, 'utf8');
    }
  }
})();
