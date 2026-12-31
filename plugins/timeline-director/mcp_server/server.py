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

Exposes 18 Timeline Director tools:
  1. director_get_state
  2. director_seek
  3. director_add_shot
  4. director_update_shot
  5. director_set_shot_image
  6. director_load_score
  7. director_set_note
  8. director_update_subtitle
  9. director_add_voice
  10. director_split_voice
  11. director_open_project
  12. director_save_project
  13. director_new_project
  14. director_get_cast
  15. director_add_character
  16. director_update_character
  17. director_delete_character
  18. director_delete_shot
"""

import sys
import os
import json
import re
import socket
import hashlib
import base64
import time
import struct
import random
import argparse
import math
from pathlib import Path

# ============================================================================
# 1. Canonical Project State Defaults
# ============================================================================

CANONICAL_SHOTS = []

CANONICAL_CAST = {}

CANONICAL_MEDIA = {
    "audio_master": "",
    "video_preview": "",
    "score_abc": "",
    "subtitles_ass": "",
    "duration_seconds": 0.0,
    "fps": 30.0,
    "bpm": 120.0
}

# ============================================================================
# 2. SMPTE Timecode Calculation Utilities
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

        home = Path.home()
        cfg_path = home / ".timeline-director" / "config.json"
        if cfg_path.exists():
            try:
                with open(cfg_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                    last_proj = cfg.get("last_opened_project") or cfg.get("lastOpenProject")
                    if last_proj and Path(last_proj).exists():
                        return Path(last_proj).resolve()
            except Exception:
                pass

        cwd = Path.cwd()
        for candidate in ["timeline_project.json", "project_state.json", "project.json"]:
            p = cwd / candidate
            if p.exists():
                return p.resolve()

        return None

    def _empty_state(self):
        return {
            "project_loaded": False,
            "project_name": None,
            "version": "1.0.0",
            "currentTime": 0.0,
            "smpte": "00:00:00:00",
            "frame": 0,
            "duration": 0.0,
            "fps": 30.0,
            "bpm": 120.0,
            "mode": "MODE_B",
            "playbackState": "paused",
            "currentBar": 0,
            "activeShotId": None,
            "shots": [],
            "cast": {},
            "media": dict(CANONICAL_MEDIA),
            "subtitles": []
        }

    def _has_active_project(self):
        return bool(self.project_path) and bool(self.state.get("project_loaded", True))

    def _require_active_project(self):
        if not self._has_active_project():
            raise ValueError(
                "No active project loaded. Create one with director_new_project or open one with director_open_project."
            )

    def _load_or_initialize(self):
        if self.project_path and Path(self.project_path).exists():
            try:
                with open(self.project_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    if isinstance(data, dict) and "shots" in data:
                        return data
            except Exception as e:
                sys.stderr.write(f"[server.py] Warning loading {self.project_path}: {e}\n")

        # Never auto-create or preload a hardcoded default project on first run
        return self._empty_state()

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

    def get_paths(self):
        home = Path.home()
        work_dir = (home / ".timeline-director").resolve()
        projects_dir = (work_dir / "projects").resolve()
        if self.project_path:
            p = Path(self.project_path).resolve()
            project_dir = p.parent
            return {
                "work_dir": str(work_dir),
                "projects_dir": str(projects_dir),
                "project_dir": str(project_dir),
                "project_file": str(p),
                "keyframes_dir": str((project_dir / "keyframes").resolve()),
                "video_dir": str((project_dir / "video" / "omni_renders").resolve()),
                "preview_dir": str((project_dir / "video" / "preview").resolve()),
                "cast_docs_dir": str((project_dir / "docs" / "character_sheets").resolve()),
                "cast_library_file": str(self._get_cast_library_path().resolve())
            }

        return {
            "work_dir": str(work_dir),
            "projects_dir": str(projects_dir),
            "project_dir": None,
            "project_file": None,
            "keyframes_dir": None,
            "video_dir": None,
            "preview_dir": None,
            "cast_docs_dir": None,
            "cast_library_file": str(self._get_cast_library_path().resolve())
        }

    def _update_config_last_project(self, project_path):
        try:
            home = Path.home()
            cfg_path = home / ".timeline-director" / "config.json"
            cfg = {}
            if cfg_path.exists():
                with open(cfg_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
            p_str = str(Path(project_path).resolve())
            cfg["last_opened_project"] = p_str
            cfg["lastOpenProject"] = p_str
            recents = cfg.get("recent_projects", [])
            if not isinstance(recents, list):
                recents = []
            recents = [p_str] + [x for x in recents if x != p_str]
            cfg["recent_projects"] = recents[:10]
            cfg["recentProjects"] = recents[:10]
            cfg_path.parent.mkdir(parents=True, exist_ok=True)
            with open(cfg_path, "w", encoding="utf-8") as f:
                json.dump(cfg, f, indent=2, ensure_ascii=False)
        except Exception as e:
            sys.stderr.write(f"[server.py] Warning updating config: {e}\n")

    # ------------------------------------------------------------------------
    # Tool Handlers (Offline Execution)
    # ------------------------------------------------------------------------

    def get_state(self, include_shots=True, include_cast=True):
        project_loaded = self._has_active_project()
        cur_time = float(self.state.get("currentTime", 0.0))
        duration = float(self.state.get("duration", 0.0))
        fps = float(self.state.get("fps", 30.0))
        bpm = float(self.state.get("bpm", 120.0))
        active_shot = None
        for s in self.state.get("shots", []):
            if s.get("start_time", 0.0) <= cur_time <= s.get("end_time", 0.0):
                active_shot = s
                break
        if not active_shot and self.state.get("shots"):
            active_shot = self.state["shots"][0]

        bar_duration = (60.0 / bpm) * 4.0 if bpm > 0 else 2.0
        total_bars = max(1, math.ceil(duration / bar_duration)) if duration > 0 else 0
        current_bar = min(total_bars, int(cur_time / bar_duration) + 1) if total_bars > 0 else 0

        result = {
            "project_loaded": project_loaded,
            "project_name": self.state.get("project_name") if project_loaded else None,
            "version": self.state.get("version", "1.0.0"),
            "currentTime": cur_time,
            "smpte": seconds_to_smpte(cur_time, fps),
            "frame": int(cur_time * fps + 0.0001),
            "duration": duration,
            "fps": fps,
            "bpm": bpm,
            "mode": self.state.get("mode", "MODE_B"),
            "playbackState": self.state.get("playbackState", "paused"),
            "currentBar": current_bar,
            "totalBars": total_bars,
            "activeShotId": active_shot.get("id") if active_shot else None,
            "activeShot": active_shot,
            "shots": self.state.get("shots", []) if include_shots else [],
            "media": dict(self.state.get("media", CANONICAL_MEDIA)),
            "cast": dict(self.state.get("cast", CANONICAL_CAST)) if include_cast else {},
            "paths": self.get_paths()
        }
        # Ensure media has bpm and duration
        result["media"]["bpm"] = bpm
        result["media"]["duration_seconds"] = duration
        result["media"]["fps"] = fps
        return result

    def seek(self, target_time):
        self._require_active_project()
        total_dur = float(self.state.get("duration", 0.0))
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
        self._require_active_project()
        try:
            st = float(start_time)
            et = float(end_time)
        except (ValueError, TypeError):
            raise ValueError("start_time and end_time must be numbers")

        total_dur = float(self.state.get("duration", 0.0))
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
        }
        shots.append(new_shot)
        shots.sort(key=lambda s: s.get("start_time", 0.0))
        self._atomic_save()
        return {"status": "ok", "newShot": new_shot}

    def update_shot(self, shot_id, patch=None, updates=None, subtake_id=None, **kwargs):
        self._require_active_project()
        data = patch or updates or {}
        if not data and kwargs:
            data = kwargs
        sub_id = subtake_id or data.get("subtake_id")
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

        if sub_id and "subtakes" in target_shot:
            target_sub = None
            for sub in target_shot["subtakes"]:
                if str(sub.get("id")).lower() == str(sub_id).lower():
                    target_sub = sub
                    break
            if target_sub:
                for k, v in data.items():
                    if k not in ["shot_id", "subtake_id", "action"]:
                        target_sub[k] = v
                if "video_path" in data and data["video_path"]:
                    v_clips = target_sub.setdefault("video_clips", [])
                    if data["video_path"] not in v_clips:
                        v_clips.append(data["video_path"])
                self._atomic_save()
                return {"status": "ok", "shot_id": target_id, "subtake": target_sub}

        for k, v in data.items():
            if k not in ["shot_id", "subtake_id", "action"]:
                target_shot[k] = v

        if "start_time" in target_shot and "end_time" in target_shot:
            target_shot["duration"] = round(target_shot["end_time"] - target_shot["start_time"], 6)

        # Defensive: Segregate subtake files out of shot.video_clips
        if "video_clips" in target_shot and isinstance(target_shot["video_clips"], list) and "subtakes" in target_shot:
            target_shot["video_clips"] = [
                c for c in target_shot["video_clips"]
                if not re.search(r'shot_\d+[a-z]_|subtake', os.path.basename(str(c)), re.IGNORECASE)
            ]

        self._atomic_save()
        return {"status": "ok", "shot": target_shot}

    def set_shot_image(self, shot_id, image_path=None, is_end_image=False, end_image_path=None, prompt=None, prompt_start=None, prompt_end=None):
        target_path = end_image_path if end_image_path is not None else image_path
        if target_path is not None and str(target_path).strip() != "":
            ext = str(target_path).split(".")[-1].lower()
            if ext not in ["png", "jpg", "jpeg", "webp"]:
                raise ValueError("Unsupported image format. Allowed: PNG, JPG, WEBP")
        else:
            target_path = None

        patch = {}
        if is_end_image or end_image_path is not None:
            patch["end_image_path"] = target_path
            p = prompt_end if prompt_end is not None else prompt
            if p is not None:
                patch["prompt_end"] = str(p)
        else:
            patch["image_path"] = target_path
            p = prompt_start if prompt_start is not None else prompt
            if p is not None:
                patch["prompt_start"] = str(p)

        if prompt_start is not None and "prompt_start" not in patch:
            patch["prompt_start"] = str(prompt_start)
        if prompt_end is not None and "prompt_end" not in patch:
            patch["prompt_end"] = str(prompt_end)

        return self.update_shot(shot_id, patch)

    def load_score(self, score_path):
        self._require_active_project()
        if not score_path or not str(score_path).strip():
            raise ValueError("score_path must be a non-empty string")
        media = self.state.setdefault("media", {})
        media["score_abc"] = str(score_path)
        self._atomic_save()
        return {"status": "ok", "score_path": str(score_path)}

    def set_note(self, shot_id, note):
        self._require_active_project()
        try:
            target_id = int(shot_id)
        except Exception:
            target_id = shot_id

        shots = self.state.get("shots", [])
        shot = next((s for s in shots if s.get("id") == target_id), None)
        if not shot:
            raise KeyError(f"Shot ID {shot_id} not found")

        shot["director_notes"] = str(note)
        self._atomic_save()
        return {"status": "ok", "shot_id": target_id, "note": str(note)}

    def update_subtitle(self, subtitle_index, singer=None, text=None):
        self._require_active_project()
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
        self._require_active_project()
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
        self._require_active_project()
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
        else:
            self._require_active_project()
        self._atomic_save()
        return {
            "status": "ok",
            "path": str(self.project_path),
            "project_name": self.state.get("project_name", "Sin Título"),
            "shots_count": len(self.state.get("shots", [])),
            "timestamp": time.time()
        }

    def new_project(self, project_name="Nuevo Proyecto", duration=60.0, fps=30.0, bpm=120.0):
        safe_name = re.sub(r'[/\\?%*:|"<> ]+', '_', project_name).strip('_') or "nuevo_proyecto"
        home = Path.home()
        new_proj_dir = home / ".timeline-director" / "projects" / safe_name
        self.project_path = new_proj_dir / "project.json"

        # Ensure asset directories exist on disk
        (new_proj_dir / "keyframes").mkdir(parents=True, exist_ok=True)
        (new_proj_dir / "video" / "omni_renders").mkdir(parents=True, exist_ok=True)
        (new_proj_dir / "video" / "preview").mkdir(parents=True, exist_ok=True)
        (new_proj_dir / "docs" / "character_sheets").mkdir(parents=True, exist_ok=True)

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
            "subtitles": []
        }
        self.state = new_state
        self._atomic_save()

        res = dict(new_state)
        res["paths"] = self.get_paths()
        return res

    def _get_cast_library_path(self) -> Path:
        home = Path.home()
        cfg_path = home / ".timeline-director" / "config.json"
        if cfg_path.exists():
            try:
                with open(cfg_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                    custom = cfg.get("cast_library_path")
                    if custom and Path(custom).exists():
                        return Path(custom).resolve()
            except Exception:
                pass
        return (home / ".timeline-director" / "cast_library.json").resolve()

    def _get_cast_library(self):
        lib_path = self._get_cast_library_path()
        try:
            if lib_path.exists():
                with open(lib_path, "r", encoding="utf-8") as f:
                    return json.load(f)
        except Exception:
            pass
        return {}

    def _save_to_cast_library(self, char_obj):
        lib_path = self._get_cast_library_path()
        try:
            lib = self._get_cast_library()
            lib[char_obj["name"]] = char_obj
            lib_path.parent.mkdir(parents=True, exist_ok=True)
            with open(lib_path, "w", encoding="utf-8") as f:
                json.dump(lib, f, indent=2, ensure_ascii=False)
        except Exception:
            pass

    def _remove_from_cast_library(self, name):
        lib_path = self._get_cast_library_path()
        try:
            lib = self._get_cast_library()
            target_key = next((k for k in lib if k.lower() == name.lower()), None)
            if target_key:
                del lib[target_key]
                lib_path.parent.mkdir(parents=True, exist_ok=True)
                with open(lib_path, "w", encoding="utf-8") as f:
                    json.dump(lib, f, indent=2, ensure_ascii=False)
        except Exception:
            pass

    def get_cast(self, include_library=False):
        cast = self.state.get("cast", {})
        if not isinstance(cast, dict):
            cast = {}
        res = {
            "cast": cast,
            "list": [{"name": k, **v} if isinstance(v, dict) else {"name": k} for k, v in cast.items()]
        }
        if include_library:
            res["library"] = self._get_cast_library()
        return res

    def add_character(self, name, role=None, tag=None, color=None, character_sheet=None, avatar=None, save_to_library=False):
        self._require_active_project()
        if not name:
            raise ValueError("Character name is required")
        if "cast" not in self.state or not isinstance(self.state["cast"], dict):
            self.state["cast"] = {}

        lib_entry = self._get_cast_library().get(name, {})

        char_obj = {
            "id": name.lower(),
            "name": name,
            "role": role or lib_entry.get("role") or "Personaje",
            "tag": tag or lib_entry.get("tag") or "REPARTO",
            "color": color or lib_entry.get("color") or "#00f0ff",
            "character_sheet": character_sheet or lib_entry.get("character_sheet") or "",
            "avatar": avatar or lib_entry.get("avatar") or ""
        }
        self.state["cast"][name] = char_obj
        self._atomic_save()
        if save_to_library:
            self._save_to_cast_library(char_obj)
        return {"status": "ok", "character": char_obj, "cast": self.state["cast"]}

    def update_character(self, name, save_to_library=False, **kwargs):
        self._require_active_project()
        if not name or "cast" not in self.state or name not in self.state["cast"]:
            raise KeyError(f"Character '{name}' not found in project cast")
        char = self.state["cast"][name]
        for k in ["role", "tag", "color", "character_sheet", "avatar"]:
            if k in kwargs and kwargs[k] is not None:
                char[k] = kwargs[k]
        if "new_name" in kwargs and kwargs["new_name"] and kwargs["new_name"] != name:
            new_n = kwargs["new_name"]
            char["name"] = new_n
            del self.state["cast"][name]
            self.state["cast"][new_n] = char
        self._atomic_save()
        if save_to_library:
            self._save_to_cast_library(char)
        return {"status": "ok", "character": char, "cast": self.state["cast"]}

    def delete_character(self, name, delete_from_library=False):
        self._require_active_project()
        if not name or "cast" not in self.state or name not in self.state["cast"]:
            raise KeyError(f"Character '{name}' not found in project cast")
        del self.state["cast"][name]
        for shot in self.state.get("shots", []):
            if "cast" in shot and isinstance(shot["cast"], list):
                shot["cast"] = [c for c in shot["cast"] if c != name and c.lower() != name.lower()]
        self._atomic_save()
        if delete_from_library:
            self._remove_from_cast_library(name)
        return {"status": "ok", "deleted": name, "cast": self.state["cast"]}

    def delete_shot(self, shot_id: int):
        self._require_active_project()
        shots = self.state.get("shots", [])
        if len(shots) <= 1:
            raise ValueError("No se puede eliminar el único plano del proyecto")
        idx = -1
        for i, s in enumerate(shots):
            if s.get("id") == shot_id:
                idx = i
                break
        if idx == -1:
            raise KeyError(f"Plano #{shot_id} no encontrado")
        removed = shots.pop(idx)
        dur = removed.get("duration")
        if dur is None:
            dur = max(0.0, float(removed.get("end_time", 0.0)) - float(removed.get("start_time", 0.0)))
        delta = float(dur)
        for i in range(idx, len(shots)):
            shots[i]["start_time"] = round(float(shots[i]["start_time"]) - delta, 6)
            shots[i]["end_time"] = round(float(shots[i]["end_time"]) - delta, 6)
        for i in range(len(shots)):
            shots[i]["id"] = i + 1
        self.state["shots"] = shots
        self._atomic_save()
        return {"status": "ok", "deleted_id": shot_id, "shots_count": len(shots)}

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
        "description": "Update properties or patch fields of an existing shot, or an individual subtake if subtake_id is provided.",
        "inputSchema": {
            "type": "object",
            "required": ["shot_id"],
            "properties": {
                "shot_id": {"type": "integer", "description": "ID of the shot to modify"},
                "subtake_id": {"type": "string", "description": "Optional subtake ID (e.g. '5a', '5b', '5c') to update an individual subtake"},
                "video_path": {"type": "string", "description": "Video render path for the shot or subtake"},
                "director_status": {"type": "string", "description": "Status (review, approved, pending)"},
                "take_prompts": {"type": "object", "description": "Dictionary of prompts per clip"},
                "patch": {"type": "object", "description": "Dictionary of fields to merge"},
                "updates": {"type": "object", "description": "Alias for patch dictionary"}
            }
        }
    },
    {
        "name": "director_set_shot_image",
        "description": "Set or update the keyframe image path (T0 start or FLF2V end) and visual prompt for a specific shot.",
        "inputSchema": {
            "type": "object",
            "required": ["shot_id"],
            "properties": {
                "shot_id": {"type": "integer", "description": "Shot ID"},
                "image_path": {"type": "string", "description": "Absolute or relative path to start image (.png, .jpg, .webp)"},
                "end_image_path": {"type": "string", "description": "Absolute or relative path to end image (FLF2V) (.png, .jpg, .webp)"},
                "is_end_image": {"type": "boolean", "description": "True if image_path is the end keyframe"},
                "prompt": {"type": "string", "description": "Visual prompt used to generate or describe the keyframe"},
                "prompt_start": {"type": "string", "description": "Visual prompt specifically for start frame (T0)"},
                "prompt_end": {"type": "string", "description": "Visual prompt specifically for end frame (FLF2V)"}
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
        "name": "director_open_project",
        "description": "Carga un proyecto completo de Timeline Director desde su archivo JSON/TLPROJ, actualizando pistas, planos, reparto y medios.",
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
        "description": "Crea un nuevo proyecto en blanco en Timeline Director con estructura inicial de pistas y plantilla de plano 01.",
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
        "description": "Obtiene la lista y detalles de todos los personajes del reparto del proyecto actual (hojas de personaje, avatares, roles, colores).",
        "inputSchema": {
            "type": "object",
            "properties": {}
        }
    },
    {
        "name": "director_add_character",
        "description": "Añade un nuevo personaje al reparto del proyecto con su hoja de personaje, avatar, rol y etiqueta.",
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
                "save_to_library": {"type": "boolean", "description": "Guardar también en la galería global compartida (default: false)"}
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
                "save_to_library": {"type": "boolean", "description": "Actualizar también en la galería global compartida (default: false)"}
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
                "name": {"type": "string", "description": "Nombre del personaje a eliminar"},
                "delete_from_library": {"type": "boolean", "description": "Eliminar también de la galería global compartida (default: false)"}
            }
        }
    },
    {
        "name": "director_delete_shot",
        "description": "Elimina un plano del proyecto por su shot_id, ejecutando ripple delete y re-enumerando automáticamente los planos restantes.",
        "inputSchema": {
            "type": "object",
            "required": ["shot_id"],
            "properties": {
                "shot_id": {"type": "integer", "description": "ID del plano a eliminar"}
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
                payload = ws_res.get("data", ws_res)
                # Keep self.disk pointing to active project if path was returned or changed
                if isinstance(payload, dict):
                    active_path = (
                        payload.get("project_path") or
                        payload.get("projectPath") or
                        (payload.get("paths") and payload["paths"].get("project_file"))
                    )
                    if active_path:
                        self.disk.project_path = str(active_path)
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

            elif tool_name in ["director_update_shot", "director_update_subtake"]:
                res = self.disk.update_shot(
                    shot_id=args.get("shot_id"),
                    subtake_id=args.get("subtake_id"),
                    patch=args.get("patch") or args,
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
                    end_image_path=args.get("end_image_path"),
                    prompt=args.get("prompt"),
                    prompt_start=args.get("prompt_start"),
                    prompt_end=args.get("prompt_end")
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
                    save_to_library=args.get("save_to_library", False)
                )
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_update_character":
                args_copy = dict(args)
                name = args_copy.pop("name", None)
                save_to_lib = args_copy.pop("save_to_library", False)
                res = self.disk.update_character(name=name, save_to_library=save_to_lib, **args_copy)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_delete_character":
                name = args.get("name")
                del_lib = args.get("delete_from_library", False)
                res = self.disk.delete_character(name=name, delete_from_library=del_lib)
                return json.dumps(res, ensure_ascii=False), False

            elif tool_name == "director_delete_shot":
                shot_id = int(args.get("shot_id") if "shot_id" in args else args.get("id"))
                res = self.disk.delete_shot(shot_id=shot_id)
                return json.dumps(res, ensure_ascii=False), False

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
        proj_label = state.get('project_name') or 'No active project loaded'
        sys.stderr.write(f"✓ Project: {proj_label} with {len(state.get('shots', []))} shots\n")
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
