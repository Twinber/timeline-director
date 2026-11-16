#!/usr/bin/env python3
"""
Timeline Director Suite — RunPod Manifest Compiler & FFmpeg Stem Audio Slicer
File: src/core/runpod_exporter.py

Compiles project state into RunPod Manifest format (manifest_version 1.0)
for Wan 2.1 video generation and LatentSync audio-visual lipsync.
Performs audio stem slicing with frame-accurate breathing margins
(+5 frames pre-roll / +8 frames post-roll).

Pure Python 3 standard library implementation.
"""

import sys
import os
import json
import math
import argparse
import subprocess
from pathlib import Path

# ============================================================================
# 1. LatentSync Breathing Margins Calculation
# ============================================================================

def calculate_latentsync_margins(shot_or_start, *args, total_duration=270.52, fps=30.0):
    """
    Calculates LatentSync phonetic pre-roll (+5 frames) and post-roll (+8 frames)
    with strict clamping at 0.0s and total audio duration.

    Supports signatures:
        calculate_latentsync_margins(shot_dict, total_duration=270.52, fps=30.0)
        calculate_latentsync_margins(shot_dict, max_duration, fps)
        calculate_latentsync_margins(start_time, end_time, total_duration=270.52, fps=30.0)
    """
    if isinstance(shot_or_start, dict):
        start_time = float(shot_or_start.get("start_time", 0.0))
        end_time = float(shot_or_start.get("end_time", 0.0))
        has_singing = shot_or_start.get("has_singing") is not False
        max_dur = float(args[0]) if len(args) >= 1 else float(total_duration)
        frame_rate = float(args[1]) if len(args) >= 2 else float(fps)
    else:
        start_time = float(shot_or_start)
        end_time = float(args[0]) if len(args) >= 1 else 0.0
        max_dur = float(args[1]) if len(args) >= 2 else float(total_duration)
        frame_rate = float(args[2]) if len(args) >= 3 else float(fps)
        has_singing = True

    if max_dur <= 0.0:
        return {
            "pre_roll_sec": 0.0,
            "post_roll_sec": 0.0,
            "padded_start_sec": 0.0,
            "padded_end_sec": 0.0,
            "padded_duration_sec": 0.0,
            "duration": 0.0,
            "pre_roll_clamped": True,
            "post_roll_clamped": True
        }

    if not has_singing:
        clean_start = max(0.0, min(max_dur, start_time))
        clean_end = max(clean_start, min(max_dur, end_time))
        dur = round(clean_end - clean_start, 6)
        return {
            "pre_roll_sec": 0.0,
            "post_roll_sec": 0.0,
            "padded_start_sec": round(clean_start, 6),
            "padded_end_sec": round(clean_end, 6),
            "padded_duration_sec": dur,
            "duration": dur,
            "pre_roll_clamped": False,
            "post_roll_clamped": False
        }

    pre_roll_sec = 5.0 / frame_rate
    post_roll_sec = 8.0 / frame_rate

    raw_start = start_time - pre_roll_sec
    raw_end = end_time + post_roll_sec

    # Enforce two-sided clamping
    padded_start = max(0.0, min(max_dur, raw_start))
    padded_end = max(padded_start, min(max_dur, raw_end))
    dur = round(padded_end - padded_start, 6)

    return {
        "pre_roll_sec": round(pre_roll_sec, 6),
        "post_roll_sec": round(post_roll_sec, 6),
        "padded_start_sec": round(padded_start, 6),
        "padded_end_sec": round(padded_end, 6),
        "padded_duration_sec": dur,
        "duration": dur,
        "pre_roll_clamped": raw_start < 0.0 or raw_start > max_dur,
        "post_roll_clamped": raw_end > max_dur or raw_end < padded_start
    }


# ============================================================================
# 2. Wan 2.1 Composite Prompt Generation
# ============================================================================

def build_wan21_prompt(shot, project_cast=None):
    """
    Builds composite prompt for Wan 2.1 incorporating:
    - Base prompt from shot
    - Cast character descriptors from project.cast
    - Framing / spatial anchor from runpod_notes or shot
    """
    composite_prompt = shot.get("prompt") or ""

    # Cast descriptors
    cast_field = shot.get("cast")
    if isinstance(cast_field, list) and isinstance(project_cast, dict):
        cast_descs = []
        for c in cast_field:
            char_info = project_cast.get(c)
            if isinstance(char_info, dict) and char_info.get("wan_descriptor"):
                cast_descs.append(char_info["wan_descriptor"])
            else:
                cast_descs.append(str(c))
        if cast_descs:
            joined_cast = "; ".join(cast_descs)
            if composite_prompt:
                composite_prompt += f". Cast: {joined_cast}"
            else:
                composite_prompt = f"Cast: {joined_cast}"

    # Framing / Spatial anchor
    runpod_notes = shot.get("runpod_notes")
    spatial_anchor = None
    if isinstance(runpod_notes, dict) and runpod_notes.get("spatial_anchor"):
        spatial_anchor = runpod_notes["spatial_anchor"]
    elif shot.get("spatial_anchor"):
        spatial_anchor = shot["spatial_anchor"]

    if spatial_anchor:
        if composite_prompt:
            composite_prompt += f". Framing: {spatial_anchor}"
        else:
            composite_prompt = f"Framing: {spatial_anchor}"

    return composite_prompt


# ============================================================================
# 3. FFmpeg Slice Command Builder
# ============================================================================

def build_ffmpeg_slice_command(shot, master_audio_path, output_path, total_duration=270.52, fps=30.0):
    """
    Builds FFmpeg command argument list for slicing audio stem for a shot.

    Args:
        shot: Shot dictionary
        master_audio_path: Path to master audio file
        output_path: Destination path for sliced stem WAV
        total_duration: Total project duration in seconds
        fps: Timeline framerate

    Returns:
        list[str]: command arguments matching reference implementation
    """
    start_time = float(shot.get("start_time", 0.0))
    duration = float(shot.get("end_time", 0.0)) - start_time
    has_singing = bool(shot.get("has_singing", False))

    if has_singing:
        margins = calculate_latentsync_margins(shot, total_duration=total_duration, fps=fps)
        start_time = margins["padded_start_sec"]
        duration = margins["duration"]

    safe_start = max(0.0, min(total_duration, start_time))
    safe_duration = max(0.0, duration)

    return [
        "ffmpeg",
        "-y",
        "-ss",
        f"{safe_start:.6f}",
        "-t",
        f"{safe_duration:.6f}",
        "-i",
        str(master_audio_path),
        "-c:a",
        "pcm_s16le",
        "-ar",
        "44100",
        str(output_path)
    ]


# ============================================================================
# 4. Manifest Compilation Engine
# ============================================================================

def compile_runpod_manifest(project, audio_dir="output/shots/", fps=None):
    """
    Compiles project state into RunPod Manifest object according to schema version 1.0.

    Args:
        project: Project dictionary (deserialized timeline_project.json)
        audio_dir: Directory prefix for audio_slice paths
        fps: Optional framerate override

    Returns:
        dict: compiled manifest
    """
    if not isinstance(project, dict):
        raise ValueError("Project must be a dictionary")

    media = project.get("media")
    if not media or not isinstance(media, dict) or not media.get("audio_master"):
        raise ValueError("Missing mandatory field: media.audio_master")

    frame_rate = float(fps) if fps is not None else float(media.get("fps") or project.get("fps") or 30.0)
    audio_dur = float(media.get("duration_seconds") or project.get("duration") or 270.52)
    shots = project.get("shots", [])

    clean_audio_dir = audio_dir.rstrip("/")
    project_cast = project.get("cast")
    compiled_shots = []

    for idx, s in enumerate(shots):
        raw_id = s.get("id")
        shot_id = raw_id if raw_id is not None else idx + 1
        st = float(s.get("start_time", 0.0))
        et = float(s.get("end_time", 0.0))

        if st >= et:
            raise ValueError(f"Shot {shot_id}: start_time >= end_time")

        start_frame = int(math.floor(st * frame_rate))
        end_frame = int(math.floor(et * frame_rate))

        has_singing = bool(s.get("has_singing", False))
        latentsync = None
        if has_singing:
            margins = calculate_latentsync_margins(s, total_duration=audio_dur, fps=frame_rate)
            latentsync = {
                "pre_roll_sec": margins["pre_roll_sec"],
                "post_roll_sec": margins["post_roll_sec"],
                "padded_start_sec": margins["padded_start_sec"],
                "padded_end_sec": margins["padded_end_sec"]
            }

        composite_prompt = build_wan21_prompt(s, project_cast=project_cast)

        try:
            id_num = int(shot_id)
            id_str = f"{id_num:02d}"
        except (ValueError, TypeError):
            id_str = str(shot_id)

        compiled_shots.append({
            "shot_id": shot_id,
            "title": s.get("title") or f"Shot {idx + 1}",
            "start_time": st,
            "end_time": et,
            "duration": round(et - st, 6),
            "start_frame": start_frame,
            "end_frame": end_frame,
            "image": s.get("image_path") or s.get("image") or "",
            "audio_slice": f"{clean_audio_dir}/shot_{id_str}_audio.wav",
            "has_singing": has_singing,
            "latentsync": latentsync,
            "wan21": {
                "prompt": composite_prompt,
                "negative_prompt": "blurry, low quality, distortion, bad anatomy, artifacts",
                "aspect_ratio": "16:9"
            }
        })

    return {
        "manifest_version": "1.0",
        "project": project.get("project_name") or project.get("project") or "Timeline Director Project",
        "total_shots": len(compiled_shots),
        "shots": compiled_shots
    }


# ============================================================================
# 5. Full Export Pipeline
# ============================================================================

def export_runpod_manifest(
    project_path="timeline_project.json",
    output_path="runpod_manifest.json",
    audio_dir="output/shots/",
    audio_master=None,
    fps=None,
    dry_run=False
):
    """
    Executes complete export pipeline:
    - Reads and validates project
    - Compiles RunPod manifest
    - When dry_run is True: performs validation and writes 0 files
    - When dry_run is False: creates directories, slices audio stems via FFmpeg, writes manifest
    """
    resolved_proj = os.path.abspath(project_path)
    if not os.path.exists(resolved_proj):
        # Check relative to script directory / project root fallback
        proj_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
        fallback_path = os.path.join(proj_root, project_path)
        if os.path.exists(fallback_path):
            resolved_proj = fallback_path
        else:
            raise FileNotFoundError(f"Project file not found: {project_path}")

    with open(resolved_proj, "r", encoding="utf-8") as f:
        try:
            project = json.load(f)
        except json.JSONDecodeError as err:
            raise ValueError(f"Malformed JSON in project file {project_path}: {err}")

    # Allow CLI override for audio_master
    if audio_master:
        if not isinstance(project.get("media"), dict):
            project["media"] = {}
        project["media"]["audio_master"] = audio_master

    # Allow CLI override for fps
    if fps is not None:
        if not isinstance(project.get("media"), dict):
            project["media"] = {}
        project["media"]["fps"] = float(fps)

    # Compile manifest (performs schema & boundary validation)
    manifest = compile_runpod_manifest(project, audio_dir=audio_dir, fps=fps)

    # Dry-run mode: ZERO disk writes, output confirmation, exit 0
    if dry_run:
        total = manifest["total_shots"]
        print(f"[dry-run] RunPod manifest is valid. Total shots: {total}. Zero files written to disk.")
        return manifest

    # Non-dry-run mode: ensure master audio exists
    master_path = project["media"]["audio_master"]
    if not os.path.isabs(master_path):
        candidate_rel = os.path.join(os.path.dirname(resolved_proj), master_path)
        if os.path.exists(candidate_rel):
            master_path = candidate_rel

    if not os.path.exists(master_path):
        raise FileNotFoundError(f"Master audio file not found: {master_path}")

    # Ensure output directories exist
    out_dir = os.path.dirname(os.path.abspath(output_path))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    os.makedirs(os.path.abspath(audio_dir), exist_ok=True)

    # Slice stems for each shot
    total_dur = float(project.get("media", {}).get("duration_seconds") or project.get("duration") or 270.52)
    effective_fps = float(fps or project.get("media", {}).get("fps") or 30.0)

    for idx, s in enumerate(project.get("shots", [])):
        raw_id = s.get("id")
        shot_id = raw_id if raw_id is not None else idx + 1
        try:
            id_num = int(shot_id)
            id_str = f"{id_num:02d}"
        except (ValueError, TypeError):
            id_str = str(shot_id)

        slice_dest = os.path.join(audio_dir, f"shot_{id_str}_audio.wav")
        cmd = build_ffmpeg_slice_command(
            s,
            master_audio_path=master_path,
            output_path=slice_dest,
            total_duration=total_dur,
            fps=effective_fps
        )

        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        if proc.returncode != 0:
            raise RuntimeError(f"FFmpeg slicing failed for shot {shot_id}: {proc.stderr.strip()}")

    # Write manifest JSON to disk
    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
        f.write("\n")

    print(f"Successfully exported RunPod manifest to {output_path} with {manifest['total_shots']} shots.")
    return manifest


# ============================================================================
# 6. CLI Entry Point
# ============================================================================

def parse_args(argv=None):
    parser = argparse.ArgumentParser(
        description="RunPod Manifest Compiler & FFmpeg Stem Audio Slicer for Timeline Director Suite",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter
    )
    parser.add_argument(
        "--project",
        default="timeline_project.json",
        help="Path to timeline project JSON file"
    )
    parser.add_argument(
        "--output",
        default="runpod_manifest.json",
        help="Path to output compiled RunPod manifest JSON"
    )
    parser.add_argument(
        "--audio-dir",
        default="output/shots/",
        help="Directory to store sliced audio stems"
    )
    parser.add_argument(
        "--audio-master",
        default=None,
        help="Path to master audio file (overrides project media.audio_master)"
    )
    parser.add_argument(
        "--fps",
        type=float,
        default=None,
        help="Timeline framerate in frames per second (defaults to project media.fps or 30.0)"
    )
    parser.add_argument(
        "--test-dry-run",
        action="store_true",
        help="Perform dry-run validation without writing files to disk"
    )
    return parser.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    try:
        export_runpod_manifest(
            project_path=args.project,
            output_path=args.output,
            audio_dir=args.audio_dir,
            audio_master=args.audio_master,
            fps=args.fps,
            dry_run=args.test_dry_run
        )
        sys.exit(0)
    except Exception as err:
        sys.stderr.write(f"Error: {err}\n")
        sys.exit(1)


if __name__ == "__main__":
    main()
