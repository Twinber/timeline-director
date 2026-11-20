#!/usr/bin/env python3
"""
Timeline Director Suite — MCP Test Client
(mcp_server/test_client.py)

Automated verification client testing the stdio JSON-RPC 2.0 interface
of mcp_server/server.py using pure Python 3 standard library.
"""

import sys
import os
import json
import subprocess
import time
import tempfile
from pathlib import Path

def run_tests():
    project_root = Path(__file__).resolve().parent.parent
    server_script = project_root / "mcp_server" / "server.py"

    assert server_script.exists(), f"Server script not found at {server_script}"

    print("====================================================")
    print("Running Timeline Director MCP Client Test Suite")
    print("====================================================")

    # Spawn server in a clean temporary directory or workspace
    temp_dir = tempfile.mkdtemp(prefix="mcp_test_")
    test_project_file = Path(temp_dir) / "timeline_project.json"

    # Seed isolated sandbox with a copy of timeline_project.json if it exists
    canonical_source = project_root / "timeline_project.json"
    if canonical_source.exists():
        import shutil
        shutil.copyfile(canonical_source, test_project_file)

    # Always run in isolated offline sandbox so test client NEVER connects to live Electron
    cmd = [sys.executable, str(server_script), "--offline", "--project", str(test_project_file)]
    proc = subprocess.Popen(
        cmd,
        cwd=str(project_root),
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1
    )

    req_id = 0

    def call_rpc(method, params=None, explicit_params=False):
        nonlocal req_id
        req_id += 1
        msg = {
            "jsonrpc": "2.0",
            "id": req_id,
            "method": method,
            "params": params if explicit_params else (params or {})
        }
        line = json.dumps(msg) + "\n"
        proc.stdin.write(line)
        proc.stdin.flush()

        resp_line = proc.stdout.readline()
        if not resp_line:
            stderr_out = proc.stderr.read()
            raise RuntimeError(f"Server closed connection unexpectedly. Stderr: {stderr_out}")

        return json.loads(resp_line.strip())

    try:
        # --- Test 1: MCP Protocol Initialization ---
        print("\n--- Test 1: MCP Protocol Handshake ---")
        init_res = call_rpc("initialize")
        assert init_res.get("jsonrpc") == "2.0", "Response must be JSON-RPC 2.0"
        result = init_res.get("result", {})
        server_info = result.get("serverInfo", {})
        assert server_info.get("name") == "timeline-director", f"Expected name 'timeline-director', got {server_info.get('name')}"
        assert server_info.get("version") == "1.0.0", f"Expected version '1.0.0', got {server_info.get('version')}"
        print(f"✓ Initialized: {server_info.get('name')} v{server_info.get('version')}")

        # Test 1b: Defensive Parameter Validation (params: null must return -32602 without crashing)
        null_res = call_rpc("tools/call", None, explicit_params=True)
        assert null_res.get("error", {}).get("code") == -32602, f"Expected -32602, got {null_res}"
        print("✓ Defensive validation: null params returns -32602 and server stays alive")

        # Test 1c: Non-dict parameter validation (params: string must return -32602)
        str_res = call_rpc("tools/call", "invalid_param_string", explicit_params=True)
        assert str_res.get("error", {}).get("code") == -32602, f"Expected -32602, got {str_res}"
        print("✓ Defensive validation: string params returns -32602 and server stays alive")

        # Test 1d: Standard JSON-RPC Error for Unknown Tool Names (-32601)
        unknown_res = call_rpc("tools/call", {"name": "non_existent_tool"})
        assert unknown_res.get("error", {}).get("code") == -32601, f"Expected -32601, got {unknown_res}"
        assert "non_existent_tool" in unknown_res.get("error", {}).get("message", "")
        print("✓ Standard error -32601 for unknown tool verified")

        # --- Test 2: Tools Listing (17 Tools) ---
        print("\n--- Test 2: Tools Listing ---")
        tools_res = call_rpc("tools/list")
        tools = tools_res.get("result", {}).get("tools", [])
        tool_names = [t.get("name") for t in tools]
        expected_tools = [
            "director_get_state",
            "director_seek",
            "director_add_shot",
            "director_update_shot",
            "director_set_shot_image",
            "director_generate_keyframe",
            "director_load_score",
            "director_set_note",
            "director_update_subtitle",
            "director_export_manifest",
            "director_get_atmosphere",
            "director_update_atmosphere",
            "director_split_atmosphere",
            "director_delete_atmosphere",
            "director_open_project",
            "director_save_project",
            "director_new_project",
            "director_get_cast",
            "director_add_character",
            "director_update_character",
            "director_delete_character",
            "director_split_voice",
            "director_add_voice",
            "director_get_keyframe_queue"
        ]
        assert len(tools) == 24, f"Expected 24 tools, found {len(tools)}"
        for exp in expected_tools:
            assert exp in tool_names, f"Missing tool: {exp}"
        print(f"✓ All 24 tools exposed with valid schemas: {tool_names}")

        # --- Test 3: director_get_state ---
        print("\n--- Test 3: Tool director_get_state ---")
        state_res = call_rpc("tools/call", {"name": "director_get_state", "arguments": {}})
        assert state_res.get("result", {}).get("isError") is False, "director_get_state returned error"
        content_text = state_res["result"]["content"][0]["text"]
        state = json.loads(content_text)
        assert state.get("project_name") == "Awaken The Lyre"
        assert isinstance(state.get("shots"), list) and len(state["shots"]) >= 14
        assert state.get("media", {}).get("bpm") == 93
        print(f"✓ Project state verified: {state['project_name']}, {len(state['shots'])} shots, {state['media']['bpm']} BPM")

        # --- Test 4: director_seek ---
        print("\n--- Test 4: Tool director_seek ---")
        seek_res = call_rpc("tools/call", {"name": "director_seek", "arguments": {"time": 42.0}})
        assert seek_res.get("result", {}).get("isError") is False
        seek_data = json.loads(seek_res["result"]["content"][0]["text"])
        assert seek_data.get("currentTime") == 42.0
        assert seek_data.get("smpte") == "00:00:42:00"
        print(f"✓ Seek to 42.0s successful: {seek_data['smpte']}")

        # --- Test 5: director_seek with non-numeric input ---
        print("\n--- Test 5: director_seek Invalid Input Clamping ---")
        bad_seek = call_rpc("tools/call", {"name": "director_seek", "arguments": {"time": "invalid_time"}})
        assert bad_seek.get("result", {}).get("isError") is False
        bad_data = json.loads(bad_seek["result"]["content"][0]["text"])
        assert bad_data.get("currentTime") == 0.0, "Invalid seek must clamp to 0.0"
        print("✓ Invalid seek cleanly clamped to 0.0s")

        # --- Test 6: director_add_shot ---
        print("\n--- Test 6: Tool director_add_shot ---")
        add_res = call_rpc("tools/call", {
            "name": "director_add_shot",
            "arguments": {
                "start_time": 15.0,
                "end_time": 25.0,
                "title": "Solo de Guitarra Eléctrica",
                "prompt": "Twinber ejecutando solo de guitarra épico en la catedral",
                "character_id": "twinber"
            }
        })
        assert add_res.get("result", {}).get("isError") is False
        add_data = json.loads(add_res["result"]["content"][0]["text"])
        new_shot = add_data.get("newShot")
        assert new_shot.get("title") == "Solo de Guitarra Eléctrica"
        assert new_shot.get("start_time") == 15.0
        assert new_shot.get("end_time") == 25.0
        print(f"✓ Added shot #{new_shot['id']}: '{new_shot['title']}' ({new_shot['start_time']}s - {new_shot['end_time']}s)")

        # --- Test 7: director_add_shot with inverted boundaries ---
        print("\n--- Test 7: director_add_shot Boundary Inversion Error ---")
        inv_add = call_rpc("tools/call", {
            "name": "director_add_shot",
            "arguments": {
                "start_time": 50.0,
                "end_time": 30.0
            }
        })
        assert inv_add.get("result", {}).get("isError") is True, "Inverted shot must return isError=True"
        print(f"✓ Inverted bounds correctly rejected: {inv_add['result']['content'][0]['text']}")

        # --- Test 8: director_update_shot ---
        print("\n--- Test 8: Tool director_update_shot ---")
        upd_res = call_rpc("tools/call", {
            "name": "director_update_shot",
            "arguments": {
                "shot_id": 1,
                "patch": {
                    "title": "Plano 01 — El Despertar del Piano y la Catedral",
                    "prompt": "Catedral gótica sumergida en niebla obsidiana y resonancia armónica"
                }
            }
        })
        assert upd_res.get("result", {}).get("isError") is False
        upd_data = json.loads(upd_res["result"]["content"][0]["text"])
        assert "El Despertar" in upd_data["shot"]["title"]
        print(f"✓ Updated shot #1: '{upd_data['shot']['title']}'")

        # --- Test 9: director_update_shot for non-existent ID ---
        print("\n--- Test 9: director_update_shot Non-Existent ID ---")
        bad_upd = call_rpc("tools/call", {
            "name": "director_update_shot",
            "arguments": {
                "shot_id": 99999,
                "patch": {"title": "Ghost"}
            }
        })
        assert bad_upd.get("result", {}).get("isError") is True
        assert "not found" in bad_upd["result"]["content"][0]["text"].lower()
        print(f"✓ Non-existent shot update rejected: {bad_upd['result']['content'][0]['text']}")

        # --- Test 10: director_set_shot_image ---
        print("\n--- Test 10: Tool director_set_shot_image ---")
        img_res = call_rpc("tools/call", {
            "name": "director_set_shot_image",
            "arguments": {
                "shot_id": 1,
                "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_01_catedral_lira_wide.png"
            }
        })
        assert img_res.get("result", {}).get("isError") is False
        img_data = json.loads(img_res["result"]["content"][0]["text"])
        assert img_data.get("shot", {}).get("image_path") or img_data.get("image_path")
        print("✓ Shot image path set successfully")

        # --- Test 11: director_set_shot_image with invalid format ---
        print("\n--- Test 11: director_set_shot_image Format Validation ---")
        bad_img = call_rpc("tools/call", {
            "name": "director_set_shot_image",
            "arguments": {
                "shot_id": 1,
                "image_path": "/invalid/file.exe"
            }
        })
        assert bad_img.get("result", {}).get("isError") is True
        assert "unsupported" in bad_img["result"]["content"][0]["text"].lower()
        print("✓ Invalid file format rejected")

        # --- Test 12: director_generate_keyframe ---
        print("\n--- Test 12: Tool director_generate_keyframe ---")
        gen_res = call_rpc("tools/call", {
            "name": "director_generate_keyframe",
            "arguments": {
                "shot_id": 1,
                "prompt_override": "Shot 1 revised prompt"
            }
        })
        assert gen_res.get("result", {}).get("isError") is False
        gen_data = json.loads(gen_res["result"]["content"][0]["text"])
        assert gen_data.get("prompt") == "Shot 1 revised prompt"
        print(f"✓ Keyframe generation request generated: {gen_data['prompt']}")

        # --- Test 13: director_set_note ---
        print("\n--- Test 13: Tool director_set_note ---")
        note_res = call_rpc("tools/call", {
            "name": "director_set_note",
            "arguments": {
                "shot_id": 1,
                "note": "Ajustar balance de blancos a 4200K"
            }
        })
        assert note_res.get("result", {}).get("isError") is False
        note_data = json.loads(note_res["result"]["content"][0]["text"])
        assert note_data.get("note") == "Ajustar balance de blancos a 4200K"
        print(f"✓ Director note attached: '{note_data['note']}'")

        # --- Test 14: director_update_subtitle ---
        print("\n--- Test 14: Tool director_update_subtitle ---")
        sub_res = call_rpc("tools/call", {
            "name": "director_update_subtitle",
            "arguments": {
                "subtitle_index": 0,
                "singer": "Vega",
                "text": "En el silencio del cristal..."
            }
        })
        assert sub_res.get("result", {}).get("isError") is False
        sub_data = json.loads(sub_res["result"]["content"][0]["text"])
        assert sub_data.get("subtitle_index") == 0
        print(f"✓ Subtitle index 0 updated")

        # --- Test 15: director_split_voice ---
        print("\n--- Test 15: Tool director_split_voice ---")
        split_res = call_rpc("tools/call", {
            "name": "director_split_voice",
            "arguments": {"time": 23.5}
        })
        assert split_res.get("result", {}).get("isError") is False
        split_data = json.loads(split_res["result"]["content"][0]["text"])
        assert split_data.get("status") == "ok"
        assert split_data.get("split_time") == 23.5
        print("✓ Voice segment split successfully via MCP")

        # --- Test 16: director_load_score ---
        print("\n--- Test 15: Tool director_load_score ---")
        score_res = call_rpc("tools/call", {
            "name": "director_load_score",
            "arguments": {
                "score_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/Take_1_partitura.abc"
            }
        })
        assert score_res.get("result", {}).get("isError") is False
        print("✓ Score path loaded successfully")

        # --- Test 16: director_export_manifest ---
        print("\n--- Test 16: Tool director_export_manifest ---")
        manifest_out_path = Path(temp_dir) / "test_manifest.json"
        exp_res = call_rpc("tools/call", {
            "name": "director_export_manifest",
            "arguments": {
                "output_path": str(manifest_out_path)
            }
        })
        assert exp_res.get("result", {}).get("isError") is False
        assert manifest_out_path.exists(), "Manifest file must exist on disk"
        with open(manifest_out_path, "r", encoding="utf-8") as f:
            manifest_json = json.load(f)
            assert manifest_json.get("project") == "Awaken The Lyre"
            assert isinstance(manifest_json.get("shots"), list)
            assert manifest_json.get("fps") == 30.0
        print(f"✓ RunPod manifest exported and verified: {len(manifest_json['shots'])} shots")

        # --- Test 17: Disk Persistence Verification ---
        print("\n--- Test 17: Disk Persistence Check ---")
        assert test_project_file.exists(), f"Project file {test_project_file} must exist"
        with open(test_project_file, "r", encoding="utf-8") as f:
            disk_project = json.load(f)
            assert any(s.get("title") == "Solo de Guitarra Eléctrica" for s in disk_project.get("shots", [])), "Added shot must persist to disk"
        print("✓ Disk persistence confirmed: state correctly written and preserved")

        # --- Test 18: director_get_atmosphere ---
        print("\n--- Test 18: Tool director_get_atmosphere ---")
        atm_get_res = call_rpc("tools/call", {
            "name": "director_get_atmosphere",
            "arguments": {"time": 10.0}
        })
        assert atm_get_res.get("result", {}).get("isError") is False
        atm_get_data = json.loads(atm_get_res["result"]["content"][0]["text"])
        assert atm_get_data.get("activeAtmosphere") is not None
        assert isinstance(atm_get_data.get("atmosphere"), list)
        print("✓ Atmosphere query returned active macro-block and list")

        # --- Test 19: director_update_atmosphere ---
        print("\n--- Test 19: Tool director_update_atmosphere ---")
        atm_upd_res = call_rpc("tools/call", {
            "name": "director_update_atmosphere",
            "arguments": {
                "atmosphere_id": "atm_1",
                "color_temp": "4400K",
                "prompt": "Gótico industrial con niebla densa y mercurio azul",
                "title": "Noche Penumbra Mercurial"
            }
        })
        assert atm_upd_res.get("result", {}).get("isError") is False
        atm_upd_data = json.loads(atm_upd_res["result"]["content"][0]["text"])
        assert atm_upd_data.get("atmosphere", {}).get("color_temp") == "4400K"
        print("✓ Atmosphere segment updated successfully")

        # --- Test 20: director_split_atmosphere ---
        print("\n--- Test 20: Tool director_split_atmosphere ---")
        atm_split_res = call_rpc("tools/call", {
            "name": "director_split_atmosphere",
            "arguments": {
                "time": 30.0,
                "state": "ESTADO_01B_CLARABOYA",
                "title": "Entrada Luz Claraboya",
                "color_temp": "4800K",
                "prompt": "Foco cenital cruzando la catedral"
            }
        })
        assert atm_split_res.get("result", {}).get("isError") is False
        atm_split_data = json.loads(atm_split_res["result"]["content"][0]["text"])
        new_atm_id = atm_split_data.get("newAtmosphere", {}).get("id")
        assert new_atm_id is not None
        assert len(atm_split_data.get("atmosphere", [])) >= 4
        print(f"✓ Atmosphere split created segment {new_atm_id}")

        # --- Test 21: director_delete_atmosphere ---
        print("\n--- Test 21: Tool director_delete_atmosphere ---")
        atm_del_res = call_rpc("tools/call", {
            "name": "director_delete_atmosphere",
            "arguments": {"atmosphere_id": new_atm_id}
        })
        assert atm_del_res.get("result", {}).get("isError") is False
        atm_del_data = json.loads(atm_del_res["result"]["content"][0]["text"])
        assert not any(a.get("id") == new_atm_id for a in atm_del_data.get("atmosphere", []))
        print(f"✓ Atmosphere segment {new_atm_id} deleted and merged cleanly")

        # --- Test 22: director_save_project ---
        print("\n--- Test 22: Tool director_save_project ---")
        tmp_proj_path = "/tmp/test_timeline_project_save.json"
        save_res = call_rpc("tools/call", {
            "name": "director_save_project",
            "arguments": {"project_path": tmp_proj_path}
        })
        assert save_res.get("result", {}).get("isError") is False
        save_data = json.loads(save_res["result"]["content"][0]["text"])
        assert save_data.get("status") == "ok"
        assert os.path.exists(tmp_proj_path)
        print("✓ Project saved to disk cleanly")

        # --- Test 23: director_open_project ---
        print("\n--- Test 23: Tool director_open_project ---")
        open_res = call_rpc("tools/call", {
            "name": "director_open_project",
            "arguments": {"project_path": tmp_proj_path}
        })
        assert open_res.get("result", {}).get("isError") is False
        open_data = json.loads(open_res["result"]["content"][0]["text"])
        assert open_data.get("project_name") == save_data.get("project_name")
        try:
            os.remove(tmp_proj_path)
        except OSError:
            pass
        print("✓ Project opened from disk cleanly")

        # --- Test 24: director_new_project ---
        print("\n--- Test 24: Tool director_new_project ---")
        new_res = call_rpc("tools/call", {
            "name": "director_new_project",
            "arguments": {
                "project_name": "Nuevo Proyecto Unit Test",
                "duration": 50.0,
                "fps": 30.0,
                "bpm": 128.0
            }
        })
        assert new_res.get("result", {}).get("isError") is False
        new_data = json.loads(new_res["result"]["content"][0]["text"])
        assert new_data.get("project_name") == "Nuevo Proyecto Unit Test"
        assert new_data.get("duration") == 50.0
        assert new_data.get("bpm") == 128.0
        print("✓ New project template initialized successfully")

        # --- Test 25: director_get_cast ---
        print("\n--- Test 25: Tool director_get_cast ---")
        cast_res = call_rpc("tools/call", {"name": "director_get_cast", "arguments": {}})
        assert cast_res.get("result", {}).get("isError") is False
        cast_data = json.loads(cast_res["result"]["content"][0]["text"])
        assert "cast" in cast_data
        print(f"✓ Cast queried cleanly via MCP: {list(cast_data['cast'].keys())}")

        # --- Test 26: director_add_character ---
        print("\n--- Test 26: Tool director_add_character ---")
        add_char_res = call_rpc("tools/call", {
            "name": "director_add_character",
            "arguments": {
                "name": "Kael",
                "role": "Guitarrista Rítmico",
                "tag": "GUITARRISTA",
                "color": "#10b981",
                "character_sheet": "/path/to/kael_sheet.png",
                "avatar": "/path/to/kael_avatar.png",
                "wan_descriptor": "cyberpunk rhythm guitarist"
            }
        })
        assert add_char_res.get("result", {}).get("isError") is False
        add_char_data = json.loads(add_char_res["result"]["content"][0]["text"])
        assert add_char_data.get("character", {}).get("name") == "Kael"
        print("✓ Character Kael added cleanly via MCP")

        # --- Test 27: director_update_character ---
        print("\n--- Test 27: Tool director_update_character ---")
        upd_char_res = call_rpc("tools/call", {
            "name": "director_update_character",
            "arguments": {
                "name": "Kael",
                "character_sheet": "/path/to/kael_sheet_v2.png",
                "tag": "SOLISTA"
            }
        })
        assert upd_char_res.get("result", {}).get("isError") is False
        upd_char_data = json.loads(upd_char_res["result"]["content"][0]["text"])
        assert upd_char_data.get("character", {}).get("tag") == "SOLISTA"
        print("✓ Character Kael updated cleanly via MCP")

        # --- Test 28: director_delete_character ---
        print("\n--- Test 28: Tool director_delete_character ---")
        del_char_res = call_rpc("tools/call", {
            "name": "director_delete_character",
            "arguments": {"name": "Kael"}
        })
        assert del_char_res.get("result", {}).get("isError") is False
        del_char_data = json.loads(del_char_res["result"]["content"][0]["text"])
        assert del_char_data.get("deleted") == "Kael"
        print("✓ Character Kael deleted cleanly via MCP")

        # --- Test 30: director_get_keyframe_queue ---
        print("\n--- Test 30: Tool director_get_keyframe_queue ---")
        queue_res = call_rpc("tools/call", {
            "name": "director_get_keyframe_queue",
            "arguments": {"status": "all"}
        })
        assert queue_res.get("result", {}).get("isError") is False
        queue_data = json.loads(queue_res["result"]["content"][0]["text"])
        assert queue_data.get("status") == "ok"
        assert isinstance(queue_data.get("queue"), list)
        print("✓ Keyframe queue queried cleanly via MCP")

        # --- Test 31: director_add_voice ---
        print("\n--- Test 31: Tool director_add_voice ---")
        add_vox_res = call_rpc("tools/call", {
            "name": "director_add_voice",
            "arguments": {
                "start_time": 10.0,
                "duration": 4.0,
                "singer": "Nova",
                "text": "Locución o frase vocal de prueba"
            }
        })
        assert add_vox_res.get("result", {}).get("isError") is False
        add_vox_data = json.loads(add_vox_res["result"]["content"][0]["text"])
        assert add_vox_data.get("status") == "ok"
        assert add_vox_data.get("segment", {}).get("singer") == "Nova"
        assert add_vox_data.get("segment", {}).get("start_time") == 10.0
        assert add_vox_data.get("segment", {}).get("end_time") == 14.0
        print("✓ Voice segment added cleanly via MCP")

        print("\n====================================================")
        print("ALL 31 MCP CLIENT VERIFICATION TESTS PASSED!")
        print("====================================================")

    finally:
        try:
            proc.terminate()
            proc.wait(timeout=2)
        except Exception:
            proc.kill()

if __name__ == "__main__":
    run_tests()
