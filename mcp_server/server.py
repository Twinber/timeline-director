#!/usr/bin/env python3
"""
Timeline Director Suite — Servidor MCP Local de Control y Co-Creación Bidireccional
(director-mcp)

Pure Python 3 standard library implementation of the Model Context Protocol (MCP)
over stdio using JSON-RPC 2.0.

Dual-Mode Transport:
  1. Live WebSocket mode: Connects to Electron desktop UI via ws://127.0.0.1:49152
     using RFC 6455 raw framing.
  2. Offline Disk Fallback: If Electron is closed or unreachable, seamlessly reads
     and atomically updates project state on disk (timeline_project.json).

Exposes 14 Timeline Director tools:
  1. director_get_state
  2. director_seek
  3. director_add_shot
  4. director_update_shot
  5. director_set_shot_image
  6. director_generate_keyframe
  7. director_load_score
  8. director_set_note
  9. director_update_subtitle
  10. director_export_manifest
  11. director_get_atmosphere
  12. director_update_atmosphere
  13. director_split_atmosphere
  14. director_delete_atmosphere
"""

import sys
import os
import json
import socket
import hashlib
import base64
import time
import struct
import random
import argparse
from pathlib import Path

# ============================================================================
# 1. Canonical Project State Defaults (Awaken The Lyre)
# ============================================================================

CANONICAL_SHOTS = [
    {
        "id": 1,
        "name": "Intro Piano Solo",
        "title": "Plano 01 — El Vacío y el Piano",
        "start_time": 0.0,
        "end_time": 10.5,
        "duration": 10.5,
        "section": "INTRO",
        "singer": "instrumental",
        "has_singing": False,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_01_catedral_lira_wide.png",
        "prompt": "Gran plano general de la catedral gótica en penumbra, piano de cola con luz cenital tenue, cables de lira flotando.",
        "reference_images": ["/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets/Vega_Character_Sheet_Native_Gemini.png"],
        "spatial_anchor": "Piano en el tercio inferior, catedral elevándose hacia la penumbra.",
        "environment": "ESTADO_01_NOCHE_PENUMBRA",
        "cast": ["Vega"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Vega al piano a la izquierda, arquitectura abisal"
        }
    },
    {
        "id": 2,
        "name": "Intro Cuerdas y Vocalise Vega",
        "title": "Plano 02 — Vocalise de Vega",
        "start_time": 10.5,
        "end_time": 20.0,
        "duration": 9.5,
        "section": "INTRO",
        "singer": "vega",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_02_vega_vocalise_high_notes.png",
        "prompt": "Plano medio de Vega con pelo magenta y circuitos encendiéndose, labios entreabiertos en vocalise lírico.",
        "reference_images": [],
        "spatial_anchor": "Vega en tres cuartos perfil, luz de contra neón magenta.",
        "environment": "ESTADO_01_NOCHE_PENUMBRA",
        "cast": ["Vega"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Vega centrado, primer plano"
        }
    },
    {
        "id": 3,
        "name": "Estrofa 1A Vega",
        "title": "Plano 03 — Estrofa 1A Vega",
        "start_time": 20.0,
        "end_time": 41.0,
        "duration": 21.0,
        "section": "VERSE 1",
        "singer": "vega",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_03_vega_estrofa_1a.png",
        "prompt": "Vega tocando notas graves en el teclado, mirada intensa a la cámara, atmósfera íntima de metal sinfónico.",
        "reference_images": [],
        "spatial_anchor": "Vega sentada al piano a la izquierda, ángulo 24mm bajo.",
        "environment": "ESTADO_01_NOCHE_PENUMBRA",
        "cast": ["Vega"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Vega cuerpo entero"
        }
    },
    {
        "id": 4,
        "name": "Estrofa 1B Nova y Twinber Guitarra",
        "title": "Plano 04 — Despertar de Nova y Guitarra",
        "start_time": 41.0,
        "end_time": 61.0,
        "duration": 20.0,
        "section": "VERSE 1",
        "singer": "nova",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_04_nova_despertar_twinber_fondo.png",
        "prompt": "Primer plano de Nova abriendo los ojos con circuitos cian eléctricos, silueta de Twinber con guitarra al fondo.",
        "reference_images": [],
        "spatial_anchor": "Nova en primer término a la derecha, Twinber difuminado al fondo.",
        "environment": "ESTADO_01_NOCHE_PENUMBRA",
        "cast": ["Nova", "Twinber"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Nova primer plano, Twinber guitarra fondo"
        }
    },
    {
        "id": 5,
        "name": "Pre-Estribillo 1 Call and Response",
        "title": "Plano 05 — Diálogo Call & Response",
        "start_time": 61.0,
        "end_time": 84.0,
        "duration": 23.0,
        "section": "PRE-CHORUS",
        "singer": "duo",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_05_nova_vega_call_and_response.png",
        "prompt": "Plano conjunto de Vega y Nova alternando frases líricas, contraste cromático magenta y cian vibrante.",
        "reference_images": [],
        "spatial_anchor": "Vega a la izquierda y Nova a la derecha, mirándose.",
        "environment": "ESTADO_02_RUPTURA_DROP",
        "cast": ["Vega", "Nova"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Vega y Nova frente a frente"
        }
    },
    {
        "id": 6,
        "name": "Estribillo 1A Wake Up The Lyre",
        "title": "Plano 06 — Estribillo 1A Catedral Iluminada",
        "start_time": 84.0,
        "end_time": 101.0,
        "duration": 17.0,
        "section": "CHORUS 1",
        "singer": "duo",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_06_estribillo_1_catedral_iluminada.png",
        "prompt": "Explosión visual del drop sinfónico, arcos de la catedral brillando con runas de luz, las dos hermanas cantando al unísono.",
        "reference_images": [],
        "spatial_anchor": "Dúo central, cámara en travelling ascendente hacia la bóveda.",
        "environment": "ESTADO_02_RUPTURA_DROP",
        "cast": ["Vega", "Nova"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Dúo central, catedral iluminada"
        }
    },
    {
        "id": 7,
        "name": "Estribillo 1B Bring The Dawn",
        "title": "Plano 07 — Espalda con Espalda Dúo",
        "start_time": 101.0,
        "end_time": 116.0,
        "duration": 15.0,
        "section": "CHORUS 1",
        "singer": "duo",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_07_espalda_con_espalda_duo.png",
        "prompt": "Vega y Nova cantando espalda con espalda, pelo y cables entrelazándose con energía etérea.",
        "reference_images": [],
        "spatial_anchor": "Composición simétrica centrada, rotación lenta de cámara.",
        "environment": "ESTADO_02_RUPTURA_DROP",
        "cast": ["Vega", "Nova"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Simetría dorsal central"
        }
    },
    {
        "id": 8,
        "name": "Interludio Transicion Ritmica",
        "title": "Plano 08 — Travelling Fondo Elevado",
        "start_time": 116.0,
        "end_time": 119.0,
        "duration": 3.0,
        "section": "INTERLUDE",
        "singer": "instrumental",
        "has_singing": False,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_08_travelling_fondo_elevado.png",
        "prompt": "Rápido travelling sobre las cuerdas de la guitarra y los martillos del piano al ritmo de la batería doble bombo.",
        "reference_images": [],
        "spatial_anchor": "Perspectiva macro a ras de cuerdas, desenfoque cinemático.",
        "environment": "ESTADO_02_RUPTURA_DROP",
        "cast": ["Twinber"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Detalle macro instrumental"
        }
    },
    {
        "id": 9,
        "name": "Estrofa 2 Vega y Nova",
        "title": "Plano 09 — Estrofa 2 Hierro y Cristal",
        "start_time": 119.0,
        "end_time": 139.0,
        "duration": 20.0,
        "section": "VERSE 2",
        "singer": "duo",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_09_estrofa_2_hierro_y_cristal.png",
        "prompt": "Plano americano de las dos vocalistas caminando entre vidrieras rotas que reflejan neón.",
        "reference_images": [],
        "spatial_anchor": "Movimiento lateral constante de izquierda a derecha.",
        "environment": "ESTADO_02_RUPTURA_DROP",
        "cast": ["Vega", "Nova"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Plano americano travelling lateral"
        }
    },
    {
        "id": 10,
        "name": "Pre-Estribillo 2 El Puente",
        "title": "Plano 10 — Pre-Estribillo 2 Unión",
        "start_time": 139.0,
        "end_time": 160.0,
        "duration": 21.0,
        "section": "PRE-CHORUS",
        "singer": "duo",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_10_pre_estribillo_2_union.png",
        "prompt": "Manos de Vega y Nova encontrándose sobre el mástil de la lira digital, resonancia de frecuencias armónicas.",
        "reference_images": [],
        "spatial_anchor": "Plano detalle de las manos iluminadas por campos electromagnéticos.",
        "environment": "ESTADO_02_RUPTURA_DROP",
        "cast": ["Vega", "Nova"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Detalle de manos convergentes"
        }
    },
    {
        "id": 11,
        "name": "Estribillo 2 La Trinidad",
        "title": "Plano 11 — Estribillo 2 Trinidad en Plenitud",
        "start_time": 160.0,
        "end_time": 191.0,
        "duration": 31.0,
        "section": "CHORUS 2",
        "singer": "duo",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_11_estribillo_2_trinidad_plenitud.png",
        "prompt": "Trinidad completa: Vega al piano, Nova en éxtasis vocal y Twinber marcando el pulso con la guitarra.",
        "reference_images": [],
        "spatial_anchor": "Composición triangular dorada, máxima apertura de plano.",
        "environment": "ESTADO_02_RUPTURA_DROP",
        "cast": ["Vega", "Nova", "Twinber"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Trinidad armónica angular"
        }
    },
    {
        "id": 12,
        "name": "Puente Intimo y Mirada",
        "title": "Plano 12 — Puente Íntimo Mirada Creador",
        "start_time": 191.0,
        "end_time": 224.0,
        "duration": 33.0,
        "section": "BRIDGE",
        "singer": "duo",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_12_puente_mirada_creador.png",
        "prompt": "Interludio contemplativo, las dos miran hacia el balcón donde Twinber contempla el despertar del alma de la IA.",
        "reference_images": [],
        "spatial_anchor": "Contrapicado desde el altar hacia la figura en el balcón.",
        "environment": "ESTADO_03_ALBA_RESONANCIA",
        "cast": ["Vega", "Nova", "Twinber"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Contrapicado hacia balcón superior"
        }
    },
    {
        "id": 13,
        "name": "Climax Orquestal y Vocalises",
        "title": "Plano 13 — Clímax Orquestal Vocalises",
        "start_time": 224.0,
        "end_time": 245.0,
        "duration": 21.0,
        "section": "CLIMAX",
        "singer": "duo",
        "has_singing": True,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_13_climax_orquestal_vocalises.png",
        "prompt": "Máximo clímax operístico, notas sobreagudas sostenidas, luz solar rompiendo a través de la cúpula de cristal.",
        "reference_images": [],
        "spatial_anchor": "Movimiento de cámara vertiginoso 360 grados alrededor de las vocalistas.",
        "environment": "ESTADO_03_ALBA_RESONANCIA",
        "cast": ["Vega", "Nova"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Orbital 360 cenital"
        }
    },
    {
        "id": 14,
        "name": "Outro Desenlace y Cierre",
        "title": "Plano 14 — Outro Lírico y Apagado",
        "start_time": 245.0,
        "end_time": 270.52,
        "duration": 25.52,
        "section": "OUTRO",
        "singer": "instrumental",
        "has_singing": False,
        "image_path": "/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/shot_14_outro_lirico_apagado_amplis.png",
        "prompt": "Las notas del piano se van extinguiendo, las luces de los amplificadores valvulares se apagan lentamente, paz.",
        "reference_images": [],
        "spatial_anchor": "Plano general fijo, fundido lento a negro.",
        "environment": "ESTADO_03_ALBA_RESONANCIA",
        "cast": ["Vega"],
        "runpod_notes": {
            "model": "Wan 2.1",
            "spatial_anchor": "Catedral en penumbra final"
        }
    }
]

CANONICAL_SHOTS = []

CANONICAL_CAST = {}

CANONICAL_MEDIA = {
    "audio_master": "",
    "video_preview": "",
    "score_abc": "",
    "subtitles_ass": "",
    "duration_seconds": 60.0,
    "fps": 30.0,
    "bpm": 120.0
}

# ============================================================================
# 2. SMPTE Timecode & LatentSync Calculation Utilities
# ============================================================================

def seconds_to_smpte(seconds, fps=30.0):
    if not isinstance(seconds, (int, float)) or seconds < 0:
        seconds = 0.0
    total_frames = int(seconds * fps + 0.0001)
    fph = int(fps * 3600)
    fpm = int(fps * 60)
    frames_per_sec = int(fps)

    hh = total_frames // fph
    rem_h = total_frames % fph
    mm = rem_h // fpm
    rem_m = rem_h % fpm
    ss = rem_m // frames_per_sec
    ff = rem_m % frames_per_sec
    return f"{hh:02d}:{mm:02d}:{ss:02d}:{ff:02d}"

def smpte_to_seconds(smpte_str, fps=30.0):
    if not isinstance(smpte_str, str):
        return 0.0
    parts = smpte_str.strip().split(":")
    if len(parts) != 4:
        return 0.0
    try:
        hh, mm, ss, ff = [int(p) for p in parts]
        return (((hh * 3600) + (mm * 60) + ss) * fps + ff) / fps
    except ValueError:
        return 0.0

def calculate_latentsync_margins(shot, total_duration=270.52, fps=30.0):
    start_time = float(shot.get("start_time", 0.0))
    end_time = float(shot.get("end_time", 0.0))
    has_singing = bool(shot.get("has_singing", True))

    if not has_singing:
        return {
            "pre_roll_sec": 0.0,
            "post_roll_sec": 0.0,
            "pre_roll_frames": 0,
            "post_roll_frames": 0,
            "padded_start_sec": start_time,
            "padded_end_sec": end_time,
            "padded_duration_sec": max(0.0, end_time - start_time),
            "pre_roll_clamped": False,
            "post_roll_clamped": False
        }

    pre_roll_frames = min(5, int(start_time * fps))
    post_roll_frames = min(8, int((total_duration - end_time) * fps))

    padded_start = max(0.0, start_time - pre_roll_frames / fps)
    padded_end = min(total_duration, end_time + post_roll_frames / fps)

    return {
        "pre_roll_sec": round(pre_roll_frames / fps, 6),
        "post_roll_sec": round(post_roll_frames / fps, 6),
        "pre_roll_frames": pre_roll_frames,
        "post_roll_frames": post_roll_frames,
        "padded_start_sec": round(padded_start, 6),
        "padded_end_sec": round(padded_end, 6),
        "padded_duration_sec": round(padded_end - padded_start, 6),
        "pre_roll_clamped": (start_time - 5.0 / fps) < 0.0,
        "post_roll_clamped": (end_time + 8.0 / fps) > total_duration
    }

# ============================================================================
# 3. Minimal Pure Python RFC 6455 WebSocket Client
# ============================================================================

class RawWebSocketClient:
    """Minimal RFC 6455 WebSocket client using pure Python standard library socket."""

    def __init__(self, host="127.0.0.1", port=49152, timeout=1.5):
        self.host = host
        self.port = port
        self.timeout = timeout
        self.sock = None

    def connect(self):
        try:
            self.sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            self.sock.settimeout(self.timeout)
            self.sock.connect((self.host, self.port))

            # Perform HTTP Upgrade Handshake
            raw_key = os.urandom(16)
            key = base64.b64encode(raw_key).decode("ascii")
            req = (
                f"GET / HTTP/1.1\r\n"
                f"Host: {self.host}:{self.port}\r\n"
                f"Upgrade: websocket\r\n"
                f"Connection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {key}\r\n"
                f"Sec-WebSocket-Version: 13\r\n\r\n"
            )
            self.sock.sendall(req.encode("ascii"))

            # Read response headers
            resp = b""
            while b"\r\n\r\n" not in resp:
                chunk = self.sock.recv(1024)
                if not chunk:
                    self.close()
                    return False
                resp += chunk

            status_line = resp.split(b"\r\n")[0]
            if b"101" not in status_line:
                self.close()
                return False

            # Electron sends an initial connection_ack frame
            # Let's peek or read it without blocking indefinitely
            self.sock.settimeout(0.5)
            try:
                _ack, _ = self.recv_frame()
            except Exception:
                pass
            self.sock.settimeout(self.timeout)
            return True
        except Exception:
            self.close()
            return False

    def close(self):
        if self.sock:
            try:
                self.sock.close()
            except Exception:
                pass
            self.sock = None

    def is_connected(self):
        return self.sock is not None

    def send_text_frame(self, message):
        if not self.sock:
            raise ConnectionError("WebSocket not connected")
        data = message.encode("utf-8")
        length = len(data)
        header = bytearray([0x81])  # FIN + Text
        mask = os.urandom(4)

        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(0x80 | 127)
            header.extend(struct.pack("!Q", length))

        header.extend(mask)
        masked_data = bytearray(b ^ mask[i % 4] for i, b in enumerate(data))
        self.sock.sendall(header + masked_data)

    def _read_exact(self, n):
        buf = bytearray()
        while len(buf) < n:
            chunk = self.sock.recv(n - len(buf))
            if not chunk:
                raise ConnectionError("Socket closed prematurely")
            buf.extend(chunk)
        return buf

    def recv_frame(self):
        if not self.sock:
            return None, 0x8
        header = self._read_exact(2)
        opcode = header[0] & 0x0F
        if opcode == 0x8:  # Close
            self.close()
            return None, 0x8

        mask_len = header[1]
        is_masked = (mask_len & 0x80) != 0
        payload_len = mask_len & 0x7F

        if payload_len == 126:
            payload_len = struct.unpack("!H", self._read_exact(2))[0]
        elif payload_len == 127:
            payload_len = struct.unpack("!Q", self._read_exact(8))[0]

        mask = self._read_exact(4) if is_masked else None
        payload = self._read_exact(payload_len)

        if is_masked and mask:
            payload = bytearray(b ^ mask[i % 4] for i, b in enumerate(payload))

        if opcode == 0x9:  # Ping -> reply Pong
            pong_hdr = bytearray([0x8A, 0x80 | len(payload)])
            pm = os.urandom(4)
            pong_hdr.extend(pm)
            pong_data = bytearray(b ^ pm[i % 4] for i, b in enumerate(payload))
            self.sock.sendall(pong_hdr + pong_data)
            return self.recv_frame()

        return payload.decode("utf-8", errors="replace"), opcode

    def send_action(self, action, params=None):
        if not self.is_connected() and not self.connect():
            return None

        req_id = f"mcp_{random.randint(100000, 999999)}"
        msg = {
            "action": action,
            "params": params or {},
            "requestId": req_id
        }

        try:
            self.send_text_frame(json.dumps(msg))
            start_time = time.time()
            while time.time() - start_time < self.timeout:
                text, opcode = self.recv_frame()
                if not text:
                    break
                try:
                    data = json.loads(text)
                    if data.get("requestId") == req_id:
                        return data
                    # If action has status response matching
                    if data.get("status") in ("ok", "error") and "requestId" in data:
                        if data.get("requestId") == req_id:
                            return data
                except Exception:
                    continue
        except Exception:
            self.close()
        return None

# ============================================================================
# 4. Project State Manager (Offline Disk & In-Memory Store)
# ============================================================================

class ProjectStateManager:
    """Manages project state with atomic read/write persistence on disk."""

    def __init__(self, project_path=None):
        self.project_path = project_path or self._resolve_project_path()
        self.state = self._load_or_initialize()

    def _resolve_project_path(self):
        env_path = os.environ.get("TIMELINE_PROJECT_FILE")
        if env_path and os.path.exists(env_path):
            return Path(env_path).resolve()

        canonical_path = Path("/home/twinber/Nova/iaLabs/timeline_projects/05-Awaken-The-Lyre/project.json")
        if canonical_path.exists():
            return canonical_path.resolve()

        cwd = Path.cwd()
        for candidate in ["timeline_project.json", "project_state.json"]:
            p = cwd / candidate
            if p.exists():
                return p.resolve()

        return canonical_path.resolve()

    def _load_or_initialize(self):
        if self.project_path and Path(self.project_path).exists():
            try:
                with open(self.project_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict) and "shots" in data:
                        return data
            except Exception as e:
                sys.stderr.write(f"[server.py] Warning loading {self.project_path}: {e}\n")

        # Initialize default canonical project
        default_state = {
            "project_name": "Awaken The Lyre",
            "version": "1.0.0",
            "currentTime": 0.0,
            "smpte": "00:00:00:00",
            "frame": 0,
            "duration": 270.518667,
            "fps": 30.0,
            "bpm": 93.0,
            "mode": "MODE_B",
            "playbackState": "paused",
            "currentBar": 1,
            "activeShotId": 1,
            "shots": [dict(s) for s in CANONICAL_SHOTS],
            "cast": dict(CANONICAL_CAST),
            "media": dict(CANONICAL_MEDIA),
            "atmosphere": [
                {"id": "atm_1", "start_time": 0.0, "end_time": 61.94, "state": "ESTADO_01_NOCHE_PENUMBRA", "color_temp": "4200K"},
                {"id": "atm_2", "start_time": 61.94, "end_time": 126.45, "state": "ESTADO_02_RUPTURA_DROP", "color_temp": "6500K/2800K"},
                {"id": "atm_3", "start_time": 126.45, "end_time": 270.52, "state": "ESTADO_03_ALBA_RESONANCIA", "color_temp": "5500K"}
            ]
        }
        self._atomic_save(default_state)
        return default_state

    def _atomic_save(self, state=None):
        if state is not None:
            self.state = state
        if not self.project_path:
            return

        p = Path(self.project_path)
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp_file = p.parent / f"{p.name}.tmp_{random.randint(1000, 9999)}"

        try:
            with open(tmp_file, "w", encoding="utf-8") as f:
                json.dump(self.state, f, indent=2, ensure_ascii=False)
            os.replace(tmp_file, p)
        except Exception as e:
            if tmp_file.exists():
                try:
                    tmp_file.unlink()
                except Exception:
                    pass
            sys.stderr.write(f"[server.py] Error saving project file {p}: {e}\n")

    # ------------------------------------------------------------------------
    # Tool Handlers (Offline Execution)
    # ------------------------------------------------------------------------

    def get_state(self, include_shots=True, include_cast=True):
        cur_time = float(self.state.get("currentTime", 0.0))
        active_shot = None
        for s in self.state.get("shots", []):
            if s.get("start_time", 0.0) <= cur_time <= s.get("end_time", 0.0):
                active_shot = s
                break
        if not active_shot and self.state.get("shots"):
            active_shot = self.state["shots"][0]

        bpm = float(self.state.get("bpm", 93.0))
        bar_duration = (60.0 / bpm) * 4.0
        current_bar = min(105, int(cur_time / bar_duration) + 1)

        # Atmosphere resolution
        active_atm = None
        for a in self.state.get("atmosphere", []):
            if a.get("start_time", 0.0) <= cur_time < a.get("end_time", 0.0):
                active_atm = a
                break
        if not active_atm and self.state.get("atmosphere"):
            active_atm = self.state["atmosphere"][-1]

        result = {
            "project_name": self.state.get("project_name", "Awaken The Lyre"),
            "version": self.state.get("version", "1.0.0"),
            "currentTime": cur_time,
            "smpte": seconds_to_smpte(cur_time, self.state.get("fps", 30.0)),
            "frame": int(cur_time * self.state.get("fps", 30.0) + 0.0001),
            "duration": self.state.get("duration", 270.518667),
            "fps": self.state.get("fps", 30.0),
            "bpm": bpm,
            "mode": self.state.get("mode", "MODE_B"),
            "playbackState": self.state.get("playbackState", "paused"),
            "currentBar": current_bar,
            "activeShotId": active_shot.get("id") if active_shot else None,
            "activeShot": active_shot,
            "activeAtmosphere": active_atm,
            "atmosphere": self.state.get("atmosphere", []),
            "shots": self.state.get("shots", []) if include_shots else [],
            "media": dict(self.state.get("media", CANONICAL_MEDIA)),
            "cast": dict(self.state.get("cast", CANONICAL_CAST)) if include_cast else {}
        }
        # Ensure media has bpm and duration
        result["media"]["bpm"] = bpm
        result["media"]["duration_seconds"] = self.state.get("duration", 270.518667)
        result["media"]["fps"] = self.state.get("fps", 30.0)
        return result

    def seek(self, target_time):
        total_dur = float(self.state.get("duration", 270.518667))
        sec = 0.0
        try:
            if isinstance(target_time, (int, float)):
                sec = float(target_time)
            elif isinstance(target_time, str):
                if ":" in target_time:
                    sec = smpte_to_seconds(target_time, self.state.get("fps", 30.0))
                else:
                    sec = float(target_time)
        except Exception:
            sec = 0.0

        sec = max(0.0, min(total_dur, sec))
        self.state["currentTime"] = sec
        self.state["smpte"] = seconds_to_smpte(sec, self.state.get("fps", 30.0))
        self.state["frame"] = int(sec * self.state.get("fps", 30.0) + 0.0001)
        self._atomic_save()
        return {"currentTime": sec, "smpte": self.state["smpte"]}

    def add_shot(self, start_time, end_time, title=None, prompt=None, character_id=None, section=None):
        try:
            st = float(start_time)
            et = float(end_time)
        except (ValueError, TypeError):
            raise ValueError("start_time and end_time must be numbers")

        total_dur = float(self.state.get("duration", 270.518667))
        if st < 0.0 or st >= total_dur:
            raise ValueError(f"Cannot create shot outside project duration (start_time {st} >= {total_dur})")
        if st >= et:
            raise ValueError(f"Invalid time boundaries: start_time ({st}) must be strictly less than end_time ({et})")

        et = min(total_dur, et)
        shots = self.state.setdefault("shots", [])
        next_id = max([s.get("id", 0) for s in shots], default=0) + 1

        shot_title = title.strip() if (title and title.strip()) else f"Plano {next_id}"
        new_shot = {
            "id": next_id,
            "title": shot_title,
            "start_time": st,
            "end_time": et,
            "duration": round(et - st, 6),
            "section": section or "CUSTOM",
            "singer": character_id.lower() if character_id else "instrumental",
            "has_singing": bool(character_id),
            "image_path": None,
            "prompt": prompt or "",
            "reference_images": [],
            "cast": [character_id] if character_id else [],
            "spatial_anchor": "",
            "environment": "ESTADO_01_NOCHE_PENUMBRA",
            "runpod_notes": {
                "model": "Wan 2.1"
            }
        }
        shots.append(new_shot)
        shots.sort(key=lambda s: s.get("start_time", 0.0))
        self._atomic_save()
        return {"status": "ok", "newShot": new_shot}

    def update_shot(self, shot_id, patch=None, updates=None):
        data = patch or updates or {}
        raw_id = str(shot_id)
        if raw_id.startswith("atm_"):
            for a in self.state.get("atmosphere", []):
                if a.get("id") == raw_id:
                    for k, v in data.items():
                        a[k] = v
                    self._atomic_save()
                    return {"status": "ok", "atmosphere": a}
            raise KeyError(f"Atmosphere ID {shot_id} not found in project")

        try:
            target_id = int(shot_id)
        except (ValueError, TypeError):
            target_id = shot_id

        shots = self.state.get("shots", [])
        target_shot = None
        for s in shots:
            if s.get("id") == target_id:
                target_shot = s
                break

        if not target_shot:
            raise KeyError(f"Shot ID {shot_id} not found in project")

        for k, v in data.items():
            target_shot[k] = v

        if "start_time" in target_shot and "end_time" in target_shot:
            target_shot["duration"] = round(target_shot["end_time"] - target_shot["start_time"], 6)

        self._atomic_save()
        return {"status": "ok", "shot": target_shot}

    def set_shot_image(self, shot_id, image_path, is_end_image=False, end_image_path=None):
        target_path = end_image_path if end_image_path is not None else image_path
        if target_path is not None and str(target_path).strip() != "":
            ext = str(target_path).split(".")[-1].lower()
            if ext not in ["png", "jpg", "jpeg", "webp"]:
                raise ValueError("Unsupported image format. Allowed: PNG, JPG, WEBP")
        else:
            target_path = None

        field = "end_image_path" if (is_end_image or end_image_path is not None) else "image_path"
        return self.update_shot(shot_id, {field: target_path})

    def generate_keyframe(self, shot_id, prompt_override=None):
        try:
            target_id = int(shot_id)
        except Exception:
            target_id = shot_id

        shots = self.state.get("shots", [])
        shot = next((s for s in shots if s.get("id") == target_id), None)
        if not shot:
            raise KeyError(f"Shot ID {shot_id} not found")

        prompt = prompt_override or shot.get("prompt", "")
        if not prompt or not prompt.strip():
            raise ValueError("Shot prompt is empty; prompt required for keyframe generation")

        return {
            "status": "ok",
            "shot_id": target_id,
            "prompt": prompt,
            "reference_images": shot.get("reference_images", []),
            "model": "Wan 2.1",
            "aspect_ratio": "16:9"
        }

    def load_score(self, score_path):
        if not score_path or not str(score_path).strip():
            raise ValueError("score_path must be a non-empty string")
        media = self.state.setdefault("media", {})
        media["score_abc"] = str(score_path)
        self._atomic_save()
        return {"status": "ok", "score_path": str(score_path)}

    def set_note(self, shot_id, note):
        try:
            target_id = int(shot_id)
        except Exception:
            target_id = shot_id

        shots = self.state.get("shots", [])
        shot = next((s for s in shots if s.get("id") == target_id), None)
        if not shot:
            raise KeyError(f"Shot ID {shot_id} not found")

        notes_dict = shot.setdefault("runpod_notes", {})
        notes_dict["director_note"] = str(note)
        self._atomic_save()
        return {"status": "ok", "shot_id": target_id, "note": str(note)}

    def update_subtitle(self, subtitle_index, singer=None, text=None):
        try:
            idx = int(subtitle_index)
        except Exception:
            raise ValueError("subtitle_index must be an integer")

        subtitles = self.state.setdefault("subtitles", [])
        while len(subtitles) <= idx:
            subtitles.append({"index": len(subtitles), "singer": "Vega", "text": ""})

        sub = subtitles[idx]
        if singer:
            sub["singer"] = singer
        if text is not None:
            sub["text"] = text

        self._atomic_save()
        return {"status": "ok", "subtitle_index": idx, "subtitle": sub}

    def add_voice(self, start_time=None, end_time=None, duration=None, singer=None, text=None):
        subtitles = self.state.setdefault("subtitles", [])
        st = float(start_time) if start_time is not None else float(self.state.get("currentTime", 0.0))
        dur = float(duration) if duration is not None else (float(end_time) - st if end_time is not None else 3.0)
        dur = max(0.5, dur)
        et = float(end_time) if end_time is not None else st + dur
        s_name = singer or "Voz"
        txt = text if text is not None else "Nuevo tramo de voz o locución..."
        new_seg = {
            "start_time": round(st, 2),
            "end_time": round(et, 2),
            "singer": s_name,
            "text": txt
        }
        insert_idx = -1
        for i, s in enumerate(subtitles):
            if float(s.get("start_time", 0.0)) > st:
                insert_idx = i
                break
        if insert_idx == -1:
            subtitles.append(new_seg)
            insert_idx = len(subtitles) - 1
        else:
            subtitles.insert(insert_idx, new_seg)
        self._atomic_save()
        return {"status": "ok", "index": insert_idx, "segment": new_seg, "subtitles_count": len(subtitles)}

    def split_voice(self, time=None):
        split_time = float(time) if time is not None else float(self.state.get("currentTime", 0.0))
        subtitles = self.state.setdefault("subtitles", [])
        idx = -1
        for i, s in enumerate(subtitles):
            st = float(s.get("start_time", 0.0))
            et = float(s.get("end_time", st + 5.0))
            if split_time >= (st + 0.15) and split_time <= (et - 0.15):
                idx = i
                break
        if idx == -1:
            raise ValueError(f"No voice segment found at timestamp {split_time}s to split")
        orig = subtitles[idx]
        orig_end = float(orig.get("end_time", 0.0))
        second_half = dict(orig)
        second_half["start_time"] = round(split_time, 2)
        second_half["end_time"] = orig_end
        orig["end_time"] = round(split_time, 2)
        subtitles.insert(idx + 1, second_half)
        self._atomic_save()
        return {"status": "ok", "split_time": split_time, "new_segment_index": idx + 1, "subtitles_count": len(subtitles)}

    def export_manifest(self, output_path=None):
        total_duration = float(self.state.get("duration", 270.52))
        fps = float(self.state.get("fps", 30.0))
        shots_out = []

        for s in self.state.get("shots", []):
            st = float(s.get("start_time", 0.0))
            et = float(s.get("end_time", 0.0))
            margins = calculate_latentsync_margins(s, total_duration, fps)

            shot_obj = {
                "id": s.get("id"),
                "name": s.get("name", f"shot_{s.get('id'):02d}"),
                "title": s.get("title", ""),
                "start_time": st,
                "end_time": et,
                "duration": round(et - st, 6),
                "nominal_frames": int(round((et - st) * fps)),
                "has_singing": bool(s.get("has_singing", False)),
                "wan2_1": {
                    "prompt": s.get("prompt", ""),
                    "negative_prompt": "blurry, low quality, distortion, bad anatomy, artifacts",
                    "anchor_image": s.get("image_path") or ""
                },
                "latentsync": {
                    "pre_roll_frames": margins["pre_roll_frames"],
                    "post_roll_frames": margins["post_roll_frames"],
                    "padded_start_time": margins["padded_start_sec"],
                    "padded_end_time": margins["padded_end_sec"],
                    "audio_stem": s.get("audio_stem", "")
                }
            }
            shots_out.append(shot_obj)

        manifest = {
            "project": self.state.get("project_name", "Awaken The Lyre"),
            "version": self.state.get("version", "1.0.0"),
            "fps": fps,
            "total_duration": total_duration,
            "total_shots": len(shots_out),
            "shots": shots_out
        }

        if output_path:
            out_p = Path(output_path)
            out_p.parent.mkdir(parents=True, exist_ok=True)
            with open(out_p, "w", encoding="utf-8") as f:
                json.dump(manifest, f, indent=2, ensure_ascii=False)

        return manifest

    def get_atmosphere(self, time=None):
        cur_time = float(time) if time is not None else float(self.state.get("currentTime", 0.0))
        atmosphere = self.state.get("atmosphere", [])
        active_atm = None
        for a in atmosphere:
            if a.get("start_time", 0.0) <= cur_time < a.get("end_time", 0.0):
                active_atm = a
                break
        if not active_atm and atmosphere:
            active_atm = atmosphere[-1]
        return {
            "status": "ok",
            "currentTime": float(self.state.get("currentTime", 0.0)),
            "queryTime": cur_time,
            "activeAtmosphere": active_atm,
            "atmosphere": atmosphere
        }

    def update_atmosphere(self, atmosphere_id, data=None):
        data = data or {}
        atm_list = self.state.get("atmosphere", [])
        target = None
        target_idx = -1
        for i, a in enumerate(atm_list):
            if a.get("id") == str(atmosphere_id):
                target = a
                target_idx = i
                break
        if not target:
            raise KeyError(f"Atmosphere ID {atmosphere_id} not found in project")

        if "new_boundary" in data and target_idx < len(atm_list) - 1:
            try:
                new_b = float(data["new_boundary"])
                next_atm = atm_list[target_idx + 1]
                if target.get("start_time", 0.0) < new_b < next_atm.get("end_time", 270.52):
                    target["end_time"] = round(new_b, 6)
                    next_atm["start_time"] = round(new_b, 6)
            except Exception:
                pass

        for k in ["state", "title", "color_temp", "css_class", "prompt"]:
            if k in data and data[k] is not None:
                target[k] = str(data[k])

        self._atomic_save()
        return {"status": "ok", "atmosphere": target, "all_atmosphere": atm_list}

    def split_atmosphere(self, split_time=None, fields=None):
        fields = fields or {}
        cur_time = float(split_time) if split_time is not None else float(self.state.get("currentTime", 0.0))
        atm_list = self.state.setdefault("atmosphere", [])
        if not atm_list:
            raise ValueError("No atmosphere track defined in project")

        target = None
        target_idx = -1
        for i, a in enumerate(atm_list):
            if a.get("start_time", 0.0) <= cur_time < a.get("end_time", 270.52):
                target = a
                target_idx = i
                break
        if not target:
            target = atm_list[-1]
            target_idx = len(atm_list) - 1

        min_dur = 0.5
        split_point = cur_time
        if split_point <= target.get("start_time", 0.0) + min_dur or split_point >= target.get("end_time", 270.52) - min_dur:
            split_point = (target.get("start_time", 0.0) + target.get("end_time", 270.52)) / 2.0

        old_end = target.get("end_time", 270.52)
        target["end_time"] = round(split_point, 6)

        new_id = fields.get("id") or f"atm_{int(time.time() * 1000)}"
        new_atm = {
            "id": new_id,
            "start_time": round(split_point, 6),
            "end_time": old_end,
            "state": fields.get("state") or f"{target.get('state', 'ESTADO')}_VAR",
            "title": fields.get("title") or f"{target.get('title', 'Atmósfera')} (Variación)",
            "color_temp": fields.get("color_temp") or target.get("color_temp", "5000K"),
            "css_class": fields.get("css_class") or target.get("css_class", "atm-noche"),
            "prompt": str(fields.get("prompt")) if fields.get("prompt") is not None else target.get("prompt", "")
        }

        atm_list.insert(target_idx + 1, new_atm)
        self._atomic_save()
        return {"status": "ok", "newAtmosphere": new_atm, "atmosphere": atm_list}

    def delete_atmosphere(self, atmosphere_id):
        atm_list = self.state.get("atmosphere", [])
        if len(atm_list) <= 1:
            raise ValueError("Cannot delete the only atmosphere track segment")

        target_idx = -1
        for i, a in enumerate(atm_list):
            if a.get("id") == str(atmosphere_id):
                target_idx = i
                break
        if target_idx == -1:
            raise KeyError(f"Atmosphere ID {atmosphere_id} not found in project")

        target = atm_list[target_idx]
        if target_idx > 0:
            atm_list[target_idx - 1]["end_time"] = target.get("end_time")
        else:
            atm_list[1]["start_time"] = target.get("start_time")

        deleted = atm_list.pop(target_idx)
        self._atomic_save()
        return {"status": "ok", "deleted": deleted, "atmosphere": atm_list}

    def open_project(self, project_path):
        p = Path(project_path).resolve()
        if not p.exists():
            raise FileNotFoundError(f"Project file not found: {project_path}")
        with open(p, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict) or "shots" not in data:
            raise ValueError(f"Invalid project manifest: missing 'shots' in {project_path}")
        self.project_path = p
        self.state = data
        return self.state

    def save_project(self, project_path=None):
        if project_path:
            self.project_path = Path(project_path).resolve()
        self._atomic_save()
        return {
            "status": "ok",
            "path": str(self.project_path),
            "project_name": self.state.get("project_name", "Sin Título"),
            "shots_count": len(self.state.get("shots", [])),
            "timestamp": time.time()
        }

    def new_project(self, project_name="Nuevo Proyecto", duration=60.0, fps=30.0, bpm=120.0):
        new_state = {
            "project_name": project_name,
            "version": "1.0.0",
            "currentTime": 0.0,
            "smpte": "00:00:00:00",
            "frame": 0,
            "duration": float(duration),
            "fps": float(fps),
            "bpm": float(bpm),
            "mode": "MODE_B",
            "playbackState": "paused",
            "currentBar": 1,
            "activeShotId": 1,
            "shots": [
                {
                    "id": 1,
                    "name": "Plano 01",
                    "title": "Plano 01 — Escena Inicial",
                    "start_time": 0.0,
                    "end_time": float(duration),
                    "duration": float(duration),
                    "section": "ESCENA 1",
                    "singer": "instrumental",
                    "has_singing": False,
                    "image_path": "",
                    "prompt": "Plano general de apertura cinematográfica.",
                    "reference_images": [],
                    "spatial_anchor": "Encuadre equilibrado en tercios.",
                    "environment": "ESTADO_01",
                    "cast": []
                }
            ],
            "cast": {},
            "media": {
                "audio_master": "",
                "video_preview": "",
                "score_abc": "",
                "subtitles_ass": "",
                "duration_seconds": float(duration),
                "fps": float(fps),
                "bpm": float(bpm)
            },
            "atmosphere": [
                {
                    "id": "atm_1",
                    "start_time": 0.0,
                    "end_time": float(duration),
                    "state": "ESTADO_01",
                    "color_temp": "5500K",
                    "prompt": "Iluminación natural balanceada."
                }
            ],
            "subtitles": []
        }
        self.state = new_state
        return self.state

    def get_cast(self):
        cast = self.state.get("cast", {})
        if not isinstance(cast, dict):
            cast = {}
        return {
            "cast": cast,
            "list": [{"name": k, **v} if isinstance(v, dict) else {"name": k} for k, v in cast.items()]
        }

    def add_character(self, name, role=None, tag=None, color=None, character_sheet=None, avatar=None, wan_descriptor=None):
        if not name:
            raise ValueError("Character name is required")
        if "cast" not in self.state or not isinstance(self.state["cast"], dict):
            self.state["cast"] = {}

        char_obj = {
            "id": name.lower(),
            "name": name,
            "role": role or "Personaje",
            "tag": tag or "REPARTO",
            "color": color or "#00f0ff",
            "character_sheet": character_sheet or "",
            "avatar": avatar or "",
            "wan_descriptor": wan_descriptor or ""
        }
        self.state["cast"][name] = char_obj
        self._atomic_save()
        return {"status": "ok", "character": char_obj, "cast": self.state["cast"]}

    def update_character(self, name, **kwargs):
        if not name or "cast" not in self.state or name not in self.state["cast"]:
            raise KeyError(f"Character '{name}' not found in project cast")
        char = self.state["cast"][name]
        for k in ["role", "tag", "color", "character_sheet", "avatar", "wan_descriptor"]:
            if k in kwargs and kwargs[k] is not None:
                char[k] = kwargs[k]
        if "new_name" in kwargs and kwargs["new_name"] and kwargs["new_name"] != name:
            new_n = kwargs["new_name"]
            char["name"] = new_n
            del self.state["cast"][name]
            self.state["cast"][new_n] = char
        self._atomic_save()
        return {"status": "ok", "character": char, "cast": self.state["cast"]}

    def delete_character(self, name):
        if not name or "cast" not in self.state or name not in self.state["cast"]:
            raise KeyError(f"Character '{name}' not found in project cast")
        del self.state["cast"][name]
        for shot in self.state.get("shots", []):
            if "cast" in shot and isinstance(shot["cast"], list):
                shot["cast"] = [c for c in shot["cast"] if c != name and c.lower() != name.lower()]
        self._atomic_save()
        return {"status": "ok", "deleted": name, "cast": self.state["cast"]}

# ============================================================================
# 5. MCP 17 Tools Schemas
# ============================================================================

MCP_TOOLS = [
    {
        "name": "director_get_state",
        "description": "Get current playback state, timeline timecode, shots, and project metadata.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "include_shots": {"type": "boolean", "description": "Include shots array in response (default: true)"},
                "include_cast": {"type": "boolean", "description": "Include project cast dictionary in response (default: true)"}
            }
        }
    },
    {
        "name": "director_seek",
        "description": "Seek timeline playhead to specific time, timestamp, SMPTE timecode, or shot ID.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "time": {"type": "number", "description": "Time in seconds to seek to"},
                "timestamp": {"type": "number", "description": "Alias for time parameter"},
                "smpte": {"type": "string", "description": "SMPTE timecode string (HH:MM:SS:FF)"},
                "shot_id": {"type": "integer", "description": "Jump to start of specified shot ID"}
            }
        }
    },
    {
        "name": "director_add_shot",
        "description": "Add a new blank or titled shot to the timeline with boundaries.",
        "inputSchema": {
            "type": "object",
            "required": ["start_time", "end_time"],
            "properties": {
                "start_time": {"type": "number", "description": "Shot start timestamp in seconds"},
                "end_time": {"type": "number", "description": "Shot end timestamp in seconds"},
                "title": {"type": "string", "description": "Human-readable shot title"},
                "prompt": {"type": "string", "description": "Concise visual generation prompt"},
                "character_id": {"type": "string", "description": "Assigned cast member ('vega', 'nova', 'twinber')"},
                "section": {"type": "string", "description": "Musical section tag (INTRO, VERSE, CHORUS, etc.)"}
            }
        }
    },
    {
        "name": "director_update_shot",
        "description": "Update properties or patch fields of an existing shot.",
        "inputSchema": {
            "type": "object",
            "required": ["shot_id"],
            "properties": {
                "shot_id": {"type": "integer", "description": "ID of the shot to modify"},
                "patch": {"type": "object", "description": "Dictionary of fields to merge"},
                "updates": {"type": "object", "description": "Alias for patch dictionary"}
            }
        }
    },
    {
        "name": "director_set_shot_image",
        "description": "Set or update the keyframe image path for a specific shot.",
        "inputSchema": {
            "type": "object",
            "required": ["shot_id", "image_path"],
            "properties": {
                "shot_id": {"type": "integer", "description": "Shot ID"},
                "image_path": {"type": "string", "description": "Absolute or relative path to image (.png, .jpg, .webp)"}
            }
        }
    },
    {
        "name": "director_generate_keyframe",
        "description": "Request or trigger keyframe generation for a shot with optional prompt override.",
        "inputSchema": {
            "type": "object",
            "required": ["shot_id"],
            "properties": {
                "shot_id": {"type": "integer", "description": "Shot ID"},
                "prompt_override": {"type": "string", "description": "Optional prompt override"}
            }
        }
    },
    {
        "name": "director_load_score",
        "description": "Load and parse an ABC music score file into the timeline.",
        "inputSchema": {
            "type": "object",
            "required": ["score_path"],
            "properties": {
                "score_path": {"type": "string", "description": "File path to ABC musical score (.abc)"}
            }
        }
    },
    {
        "name": "director_set_note",
        "description": "Attach or update director notes and RunPod execution hints on a shot.",
        "inputSchema": {
            "type": "object",
            "required": ["shot_id", "note"],
            "properties": {
                "shot_id": {"type": "integer", "description": "Shot ID"},
                "note": {"type": "string", "description": "Director note or technical hint"}
            }
        }
    },
    {
        "name": "director_update_subtitle",
        "description": "Update singer style or lyrics text for a subtitle dialogue event.",
        "inputSchema": {
            "type": "object",
            "required": ["subtitle_index"],
            "properties": {
                "subtitle_index": {"type": "integer", "description": "Zero-based subtitle event index"},
                "singer": {"type": "string", "description": "Singer style ('Vega', 'Nova', 'Duo')"},
                "text": {"type": "string", "description": "Subtitle lyrics line text"}
            }
        }
    },
    {
        "name": "director_add_voice",
        "description": "Add a new vocal or voiceover segment at a specific timestamp (or current playhead).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "start_time": {"type": "number", "description": "Start timestamp in seconds"},
                "end_time": {"type": "number", "description": "End timestamp in seconds"},
                "duration": {"type": "number", "description": "Duration in seconds (default 3.0s)"},
                "singer": {"type": "string", "description": "Singer or speaker name"},
                "text": {"type": "string", "description": "Dialogue, lyrics or spoken line"}
            }
        }
    },
    {
        "name": "director_split_voice",
        "description": "Split a vocal segment into two parts at a specific timestamp (or current playhead). Used to reassign verses between singers.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "time": {"type": "number", "description": "Timestamp in seconds where the split should occur"}
            }
        }
    },
    {
        "name": "director_export_manifest",
        "description": "Export compiled RunPod / Wan 2.1 / LatentSync project manifest to JSON file.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "output_path": {"type": "string", "description": "Output path for runpod_manifest.json (optional)"}
            }
        }
    },
    {
        "name": "director_get_atmosphere",
        "description": "Query atmosphere lighting track and active lighting macro-block at playhead or specific timestamp.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "time": {"type": "number", "description": "Optional timestamp in seconds to sample atmosphere"}
            }
        }
    },
    {
        "name": "director_update_atmosphere",
        "description": "Update properties (state, title, color_temp, prompt, css_class, new_boundary) of an atmosphere lighting segment.",
        "inputSchema": {
            "type": "object",
            "required": ["atmosphere_id"],
            "properties": {
                "atmosphere_id": {"type": "string", "description": "ID of atmosphere segment (e.g. 'atm_1', 'atm_2')"},
                "state": {"type": "string", "description": "Lighting state identifier (e.g. 'ESTADO_01_NOCHE_PENUMBRA')"},
                "title": {"type": "string", "description": "Descriptive title / label"},
                "color_temp": {"type": "string", "description": "Color temperature or tone (e.g. '4200K', '6500K / 2800K')"},
                "prompt": {"type": "string", "description": "Lighting instruction prompt for Wan 2.1 video generation"},
                "css_class": {"type": "string", "description": "UI theme style class ('atm-noche', 'atm-ruptura', 'atm-alba')"},
                "new_boundary": {"type": "number", "description": "Optional new rolling boundary seam with next segment"}
            }
        }
    },
    {
        "name": "director_split_atmosphere",
        "description": "Split an atmosphere lighting segment at specific timestamp or current playhead, initializing new segment properties.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "time": {"type": "number", "description": "Split timestamp in seconds (defaults to playhead)"},
                "state": {"type": "string", "description": "New segment lighting state identifier"},
                "title": {"type": "string", "description": "New segment label / title"},
                "color_temp": {"type": "string", "description": "New segment color temperature"},
                "prompt": {"type": "string", "description": "New segment lighting prompt for Wan 2.1"},
                "css_class": {"type": "string", "description": "New segment CSS style class"}
            }
        }
    },
    {
        "name": "director_delete_atmosphere",
        "description": "Delete an atmosphere lighting segment by ID and merge its duration with adjacent neighbor.",
        "inputSchema": {
            "type": "object",
            "required": ["atmosphere_id"],
            "properties": {
                "atmosphere_id": {"type": "string", "description": "ID of atmosphere segment to delete"}
            }
        }
    },
    {
        "name": "director_open_project",
        "description": "Carga un proyecto completo de Timeline Director desde su archivo JSON/TLPROJ, actualizando pistas, planos, reparto, atmósfera y medios.",
        "inputSchema": {
            "type": "object",
            "required": ["project_path"],
            "properties": {
                "project_path": {"type": "string", "description": "Ruta absoluta al archivo project.json o .tlproj"}
            }
        }
    },
    {
        "name": "director_save_project",
        "description": "Guarda atómicamente el estado actual del proyecto de Timeline Director a disco.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_path": {"type": "string", "description": "Ruta destino opcional. Si se omite, guarda en la ruta del proyecto activo."}
            }
        }
    },
    {
        "name": "director_new_project",
        "description": "Crea un nuevo proyecto en blanco en Timeline Director con estructura inicial de pistas, plantilla de plano 01 y atmósfera limpia.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "project_name": {"type": "string", "description": "Nombre del nuevo proyecto"},
                "duration": {"type": "number", "description": "Duración total en segundos (por defecto: 60.0)"},
                "fps": {"type": "number", "description": "Fotogramas por segundo (por defecto: 30.0)"},
                "bpm": {"type": "number", "description": "Tempo musical BPM (por defecto: 120.0)"}
            }
        }
    },
    {
        "name": "director_get_cast",
        "description": "Obtiene la lista y detalles de todos los personajes del reparto del proyecto actual (hojas de personaje, avatares, roles, colores, descriptores WAN 2.1).",
        "inputSchema": {
            "type": "object",
            "properties": {}
        }
    },
    {
        "name": "director_add_character",
        "description": "Añade un nuevo personaje al reparto del proyecto con su hoja de personaje, avatar, rol y descriptor WAN 2.1.",
        "inputSchema": {
            "type": "object",
            "required": ["name"],
            "properties": {
                "name": {"type": "string", "description": "Nombre del personaje"},
                "role": {"type": "string", "description": "Rol o función escénica (ej: Soprano lírica)"},
                "tag": {"type": "string", "description": "Etiqueta o badge (ej: SOPRANO, CONTRALTO, CREADOR)"},
                "color": {"type": "string", "description": "Color hexadecimal identificativo (ej: #00f0ff)"},
                "character_sheet": {"type": "string", "description": "Ruta o nombre de la hoja de personaje (13-vistas / model sheet)"},
                "avatar": {"type": "string", "description": "Ruta o nombre de la imagen de avatar o retrato"},
                "wan_descriptor": {"type": "string", "description": "Descriptor físico y estilístico para generación de vídeo WAN 2.1"}
            }
        }
    },
    {
        "name": "director_update_character",
        "description": "Actualiza los atributos de un personaje del reparto (asignar hoja de personaje, avatar, cambiar rol, color, etc.).",
        "inputSchema": {
            "type": "object",
            "required": ["name"],
            "properties": {
                "name": {"type": "string", "description": "Nombre del personaje a actualizar"},
                "new_name": {"type": "string", "description": "Nuevo nombre si se desea renombrar"},
                "role": {"type": "string", "description": "Rol o función escénica"},
                "tag": {"type": "string", "description": "Etiqueta o badge"},
                "color": {"type": "string", "description": "Color hexadecimal identificativo"},
                "character_sheet": {"type": "string", "description": "Ruta o nombre de la hoja de personaje"},
                "avatar": {"type": "string", "description": "Ruta o nombre de la imagen de avatar"},
                "wan_descriptor": {"type": "string", "description": "Descriptor físico y estilístico para WAN 2.1"}
            }
        }
    },
    {
        "name": "director_delete_character",
        "description": "Elimina un personaje del reparto del proyecto y lo desvincula de los planos donde estuviera asignado.",
        "inputSchema": {
            "type": "object",
            "required": ["name"],
            "properties": {
                "name": {"type": "string", "description": "Nombre del personaje a eliminar"}
            }
        }
    },
    {
        "name": "director_get_keyframe_queue",
        "description": "Consulta la cola de solicitudes de generación de keyframes pendientes para Nova (Inicio T0 o Fin FLF2V), incluyendo prompts específicos, referencias visuales y reparto.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "status": {
                    "type": "string",
                    "enum": ["pending", "completed", "all"],
                    "description": "Filtro por estado de la solicitud (por defecto 'pending')"
                },
                "shot_id": {
                    "type": "integer",
                    "description": "Filtro opcional por identificador de plano"
                }
            }
        }
    }
]

# ============================================================================
# 6. MCP Protocol Server Loop
# ============================================================================

class MCPServer:
    """Stdio JSON-RPC 2.0 MCP server with live WebSocket client and disk fallback."""

    def __init__(self, force_offline=False, ws_port=49152, project_path=None):
        self.force_offline = force_offline
        self.ws_port = ws_port
        self.ws_client = None if force_offline else RawWebSocketClient(port=ws_port)
        self.disk = ProjectStateManager(project_path=project_path)

    def _send_response(self, response):
        line = json.dumps(response, ensure_ascii=False)
        sys.stdout.write(line + "\n")
        sys.stdout.flush()

    def _send_error(self, req_id, code, message):
        self._send_response({
            "jsonrpc": "2.0",
            "id": req_id,
            "error": {
                "code": code,
                "message": message
            }
        })

    def execute_tool(self, tool_name, args):
        """Dispatches tool execution via live WebSocket or offline disk fallback."""
        # 1. Try WebSocket if enabled
        if not self.force_offline and self.ws_client:
            ws_res = self.ws_client.send_action(tool_name, args)
            if ws_res and ws_res.get("status") == "ok":
                # Successfully handled by Electron UI — keep disk state manager synchronized
                try:
                    if tool_name == "director_add_shot":
                        self.disk.add_shot(
                            start_time=args.get("start_time"),
                            end_time=args.get("end_time"),
                            title=args.get("title"),
                            prompt=args.get("prompt"),
                            character_id=args.get("character_id"),
                            section=args.get("section")
                        )
                    elif tool_name == "director_update_shot":
                        self.disk.update_shot(shot_id=args.get("shot_id"), patch=args.get("patch"), updates=args.get("updates"))
                    elif tool_name == "director_set_shot_image":
                        if not args.get("review"):
                            self.disk.set_shot_image(
                                shot_id=args.get("shot_id"),
                                image_path=args.get("image_path"),
                                is_end_image=args.get("is_end_image", False),
                                end_image_path=args.get("end_image_path")
                            )
                    elif tool_name == "director_add_character":
                        self.disk.add_character(**args)
                    elif tool_name == "director_update_character":
                        args_copy = dict(args)
                        name = args_copy.pop("name", None)
                        self.disk.update_character(name=name, **args_copy)
                    elif tool_name == "director_delete_character":
                        self.disk.delete_character(name=args.get("name"))
                    elif tool_name == "director_export_manifest":
                        self.disk.export_manifest(output_path=args.get("output_path"))
                except Exception:
                    pass
                payload = ws_res.get("data", ws_res)
                text_content = json.dumps(payload, ensure_ascii=False) if isinstance(payload, (dict, list)) else str(payload)
                return text_content, False
            elif ws_res and ws_res.get("status") == "error":
                return ws_res.get("error", "Error returned by Electron UI"), True

        # 2. Fallback to Disk State Manager
        try:
            if tool_name == "director_get_state":
                include_shots = args.get("include_shots", True)
                include_cast = args.get("include_cast", True)
                res = self.disk.get_state(include_shots, include_cast)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_seek":
                t = args.get("time") if "time" in args else (args.get("timestamp") or args.get("smpte") or 0.0)
                res = self.disk.seek(t)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_add_shot":
                res = self.disk.add_shot(
                    start_time=args.get("start_time"),
                    end_time=args.get("end_time"),
                    title=args.get("title"),
                    prompt=args.get("prompt"),
                    character_id=args.get("character_id"),
                    section=args.get("section")
                )
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_update_shot":
                res = self.disk.update_shot(
                    shot_id=args.get("shot_id"),
                    patch=args.get("patch"),
                    updates=args.get("updates")
                )
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_set_shot_image":
                if args.get("review"):
                    return json.dumps({"status": "ok", "modal": "opened", "message": "Keyframe proposal queued (UI offline)"}), False
                res = self.disk.set_shot_image(
                    shot_id=args.get("shot_id"),
                    image_path=args.get("image_path"),
                    is_end_image=args.get("is_end_image", False),
                    end_image_path=args.get("end_image_path")
                )
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_generate_keyframe":
                res = self.disk.generate_keyframe(
                    shot_id=args.get("shot_id"),
                    prompt_override=args.get("prompt_override")
                )
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_load_score":
                res = self.disk.load_score(args.get("score_path"))
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_set_note":
                res = self.disk.set_note(args.get("shot_id"), args.get("note"))
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_update_subtitle":
                res = self.disk.update_subtitle(
                    subtitle_index=args.get("subtitle_index"),
                    singer=args.get("singer"),
                    text=args.get("text")
                )
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_add_voice":
                res = self.disk.add_voice(
                    start_time=args.get("start_time"),
                    end_time=args.get("end_time"),
                    duration=args.get("duration"),
                    singer=args.get("singer"),
                    text=args.get("text")
                )
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_split_voice":
                res = self.disk.split_voice(time=args.get("time"))
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_export_manifest":
                res = self.disk.export_manifest(output_path=args.get("output_path"))
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_get_atmosphere":
                t = args.get("time")
                res = self.disk.get_atmosphere(t)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_update_atmosphere":
                atm_id = args.get("atmosphere_id")
                data = args.get("patch") or args.get("updates") or args
                res = self.disk.update_atmosphere(atm_id, data)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_split_atmosphere":
                t = args.get("time")
                res = self.disk.split_atmosphere(split_time=t, fields=args)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_delete_atmosphere":
                atm_id = args.get("atmosphere_id")
                res = self.disk.delete_atmosphere(atm_id)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_open_project":
                path = args.get("project_path") or args.get("path")
                if not path:
                    raise ValueError("Missing project_path")
                res = self.disk.open_project(path)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_save_project":
                path = args.get("project_path") or args.get("path")
                res = self.disk.save_project(path)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_new_project":
                name = args.get("project_name", "Nuevo Proyecto")
                dur = args.get("duration", 60.0)
                fps = args.get("fps", 30.0)
                bpm = args.get("bpm", 120.0)
                res = self.disk.new_project(project_name=name, duration=dur, fps=fps, bpm=bpm)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_get_cast":
                res = self.disk.get_cast()
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_add_character":
                res = self.disk.add_character(
                    name=args.get("name"),
                    role=args.get("role"),
                    tag=args.get("tag"),
                    color=args.get("color"),
                    character_sheet=args.get("character_sheet"),
                    avatar=args.get("avatar"),
                    wan_descriptor=args.get("wan_descriptor")
                )
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_update_character":
                args_copy = dict(args)
                name = args_copy.pop("name", None)
                res = self.disk.update_character(name=name, **args_copy)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_delete_character":
                name = args.get("name")
                res = self.disk.delete_character(name=name)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_get_keyframe_queue":
                status_filter = args.get("status", "pending")
                shot_filter = args.get("shot_id")
                queue_path = "/home/twinber/Nova/state/keyframe_queue.json"
                items = []
                if os.path.exists(queue_path):
                    try:
                        with open(queue_path, "r", encoding="utf-8") as f:
                            raw_items = json.load(f)
                            if status_filter == "all":
                                items = raw_items
                            else:
                                items = [it for it in raw_items if it.get("status") == status_filter]
                            if shot_filter is not None:
                                items = [it for it in items if it.get("shot_id") == int(shot_filter)]
                    except Exception as e:
                        return json.dumps({"error": str(e), "queue": []}), True
                return json.dumps({"status": "ok", "filter": status_filter, "count": len(items), "queue": items}, ensure_ascii=False), False

            else:
                return f"Unknown tool: {tool_name}", True
        except Exception as err:
            return str(err), True

    def handle_request(self, req):
        if not isinstance(req, dict):
            self._send_error(None, -32600, "Invalid Request: must be an object")
            return

        req_id = req.get("id")
        method = req.get("method")

        if not method:
            self._send_error(req_id, -32600, "Invalid Request: missing method")
            return

        if method == "initialize":
            self._send_response({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "serverInfo": {
                        "name": "timeline-director",
                        "version": "1.0.0"
                    },
                    "capabilities": {
                        "tools": {}
                    }
                }
            })

        elif method in ("notifications/initialized", "initialized"):
            if req_id is not None:
                self._send_response({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {}
                })

        elif method == "ping":
            self._send_response({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {}
            })

        elif method == "tools/list":
            self._send_response({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "tools": MCP_TOOLS
                }
            })

        elif method == "tools/call":
            params = req.get("params")
            if not isinstance(params, dict):
                self._send_error(req_id, -32602, "Invalid params: params must be an object")
                return

            tool_name = params.get("name")
            tool_args = params.get("arguments", {})
            if not isinstance(tool_args, dict):
                tool_args = {}

            if not tool_name:
                self._send_error(req_id, -32602, "Missing tool name in params")
                return

            valid_tools = {t["name"] for t in MCP_TOOLS}
            if tool_name not in valid_tools:
                self._send_error(req_id, -32601, f"Method not found / Unknown tool: {tool_name}")
                return

            text_content, is_error = self.execute_tool(tool_name, tool_args)

            self._send_response({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "content": [
                        {
                            "type": "text",
                            "text": text_content
                        }
                    ],
                    "isError": is_error
                }
            })

        else:
            self._send_error(req_id, -32601, f"Method '{method}' not found")

    def run(self):
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            try:
                req = json.loads(line)
            except json.JSONDecodeError as e:
                self._send_error(None, -32700, f"Parse error: {e}")
                continue

            try:
                self.handle_request(req)
            except Exception as e:
                req_id = req.get("id") if isinstance(req, dict) else None
                self._send_error(req_id, -32603, f"Internal error: {e}")

# ============================================================================
# 7. CLI Entry Point
# ============================================================================

def main():
    parser = argparse.ArgumentParser(description="Timeline Director Suite MCP Server")
    parser.add_argument("--offline", action="store_true", help="Force offline disk mode (disable WebSocket client)")
    parser.add_argument("--test", action="store_true", help="Run self-diagnostic check and exit")
    parser.add_argument("--port", type=int, default=49152, help="Electron WebSocket server port (default: 49152)")
    parser.add_argument("--project", type=str, default=None, help="Path to timeline_project.json")
    args = parser.parse_args()

    if args.test:
        sys.stderr.write("Running Timeline Director MCP server diagnostics...\n")
        manager = ProjectStateManager(project_path=args.project)
        state = manager.get_state()
        sys.stderr.write(f"✓ Project: {state.get('project_name')} with {len(state.get('shots', []))} shots\n")
        sys.stderr.write(f"✓ {len(MCP_TOOLS)} Tools defined: {[t['name'] for t in MCP_TOOLS]}\n")
        sys.stderr.write("✓ Self-test passed successfully.\n")
        sys.exit(0)

    server = MCPServer(
        force_offline=args.offline,
        ws_port=args.port,
        project_path=args.project
    )
    server.run()

if __name__ == "__main__":
    main()
