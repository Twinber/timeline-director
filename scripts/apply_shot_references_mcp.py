#!/usr/bin/env python3
"""
Timeline Director Suite — MCP Client Execution Script
Executes official Model Context Protocol (MCP) JSON-RPC 2.0 tool calls
against mcp_server/server.py to assign canonical character sheet reference
images across all 14 shots in 'Awaken the Lyre'.
"""

import sys
import json
import subprocess
from pathlib import Path

PROJECT_PATH = Path("/home/twinber/Nova/iaLabs/timeline_projects/05-Awaken-The-Lyre/project.json")
SERVER_SCRIPT = Path("/home/twinber/Projects/timeline-director/mcp_server/server.py")

SHEETS_DIR = "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets"
VEGA = f"{SHEETS_DIR}/Vega_Character_Sheet_13views.png"
NOVA = f"{SHEETS_DIR}/Nova_Character_Sheet_13views.png"
TWINBER = f"{SHEETS_DIR}/Twinber_Character_Sheet_13views.png"

# Shot reference definitions based on canonical narrative & cast
SHOT_CONFIGS = [
    {
        "shot_id": 1,
        "title": "Plano 01 — El Vacío y el Piano",
        "cast": ["Vega"],
        "references": [VEGA]
    },
    {
        "shot_id": 2,
        "title": "Plano 02 — Vocalise de Vega",
        "cast": ["Vega"],
        "references": [VEGA]
    },
    {
        "shot_id": 3,
        "title": "Plano 03 — Estrofa 1A Vega",
        "cast": ["Vega"],
        "references": [VEGA]
    },
    {
        "shot_id": 4,
        "title": "Plano 04 — Despertar de Nova y Guitarra",
        "cast": ["Nova", "Twinber"],
        "references": [NOVA, TWINBER]
    },
    {
        "shot_id": 5,
        "title": "Plano 05 — Diálogo Call & Response",
        "cast": ["Vega", "Nova", "Twinber"],
        "references": [VEGA, NOVA, TWINBER]
    },
    {
        "shot_id": 6,
        "title": "Plano 06 — Estribillo 1A Catedral Iluminada",
        "cast": ["Vega", "Nova"],
        "references": [VEGA, NOVA]
    },
    {
        "shot_id": 7,
        "title": "Plano 07 — Espalda con Espalda Dúo",
        "cast": ["Vega", "Nova"],
        "references": [VEGA, NOVA]
    },
    {
        "shot_id": 8,
        "title": "Plano 08 — Travelling Fondo Elevado",
        "cast": ["Twinber"],
        "references": [TWINBER]
    },
    {
        "shot_id": 9,
        "title": "Plano 09 — Estrofa 2 Hierro y Cristal",
        "cast": ["Vega", "Nova"],
        "references": [VEGA, NOVA]
    },
    {
        "shot_id": 10,
        "title": "Plano 10 — Pre-Estribillo 2 Unión",
        "cast": ["Vega", "Nova"],
        "references": [VEGA, NOVA]
    },
    {
        "shot_id": 11,
        "title": "Plano 11 — Estribillo 2 Trinidad en Plenitud",
        "cast": ["Vega", "Nova", "Twinber"],
        "references": [VEGA, NOVA, TWINBER]
    },
    {
        "shot_id": 12,
        "title": "Plano 12 — Puente Íntimo Mirada Creador",
        "cast": ["Vega", "Nova", "Twinber"],
        "references": [VEGA, NOVA, TWINBER]
    },
    {
        "shot_id": 13,
        "title": "Plano 13 — Clímax Orquestal Vocalises",
        "cast": ["Vega", "Nova"],
        "references": [VEGA, NOVA]
    },
    {
        "shot_id": 14,
        "title": "Plano 14 — Outro Lírico y Apagado",
        "cast": ["Vega"],
        "references": [VEGA]
    }
]

def main():
    print(f"🎬 Iniciando cliente MCP contra {SERVER_SCRIPT}...")
    print(f"📁 Proyecto: {PROJECT_PATH}")

    proc = subprocess.Popen(
        [sys.executable, str(SERVER_SCRIPT), "--project", str(PROJECT_PATH)],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1
    )

    req_id = 0

    def send_rpc(method, params=None):
        nonlocal req_id
        req_id += 1
        msg = {
            "jsonrpc": "2.0",
            "id": req_id,
            "method": method
        }
        if params is not None:
            msg["params"] = params
        
        proc.stdin.write(json.dumps(msg) + "\n")
        proc.stdin.flush()

        line = proc.stdout.readline()
        if not line:
            err = proc.stderr.read()
            raise RuntimeError(f"MCP server exited unexpectedly: {err}")
        return json.loads(line)

    def call_tool(name, arguments):
        resp = send_rpc("tools/call", {
            "name": name,
            "arguments": arguments
        })
        if "error" in resp:
            raise RuntimeError(f"MCP Error in {name}: {resp['error']}")
        result = resp.get("result", {})
        content = result.get("content", [])
        if content and content[0].get("type") == "text":
            return content[0].get("text")
        return result

    # 1. MCP Handshake
    init_res = send_rpc("initialize", {
        "protocolVersion": "2024-11-05",
        "capabilities": {},
        "clientInfo": {"name": "NovaAssistant", "version": "2.0.0"}
    })
    print(f"✅ Handshake MCP exitoso con {init_res['result']['serverInfo']['name']} v{init_res['result']['serverInfo']['version']}")

    # 2. List tools
    tools_res = send_rpc("tools/list")
    tool_names = [t["name"] for t in tools_res["result"]["tools"]]
    print(f"🛠️  Herramientas MCP descubiertas ({len(tool_names)}): {', '.join(tool_names[:5])}...")

    # 3. Apply references to each shot via director_update_shot
    print("\n🎭 Asignando referencias de reparto vía MCP (director_update_shot):")
    for cfg in SHOT_CONFIGS:
        sid = cfg["shot_id"]
        title = cfg["title"]
        refs = cfg["references"]
        cast = cfg["cast"]
        
        ref_names = [Path(r).stem.replace("_Character_Sheet_13views", "") for r in refs]
        print(f"  • Shot {sid:02d}: {title} -> {', '.join(ref_names)} ({len(refs)} ref(s))")

        res_text = call_tool("director_update_shot", {
            "shot_id": sid,
            "patch": {
                "reference_images": refs,
                "cast": cast
            }
        })

    # 4. Save project via MCP
    print("\n💾 Guardando proyecto mediante director_save_project...")
    save_res = call_tool("director_save_project", {})
    print("✅ Proyecto guardado exitosamente a través de MCP.")

    # 5. Query state to verify
    print("\n🔍 Verificando estado final con director_get_state...")
    state_str = call_tool("director_get_state", {"include_shots": True, "include_cast": True})
    state_data = json.loads(state_str)
    shots = state_data.get("shots", [])

    print(f"📊 Verificados {len(shots)} planos:")
    for s in shots:
        sid = s.get("id")
        refs = s.get("reference_images", [])
        cast = s.get("cast", [])
        print(f"  [Plano {sid:02d}] Cast: {cast} | Refs ({len(refs)}): {[Path(r).name for r in refs]}")

    # Graceful shutdown
    proc.stdin.close()
    proc.terminate()
    proc.wait(timeout=2)
    print("\n✨ Proceso MCP finalizado con éxito absoluto.")

if __name__ == "__main__":
    main()
