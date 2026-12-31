const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

/**
 * Determine whether a shot's `video_path` points to a single subtake clip
 * rather than a full shot master covering the entire shot interval.
 * Mirrors the exact detection rule in `takes_manager.js` and `player.js`.
 * @param {object} shot
 * @returns {boolean}
 */
function isShotVideoASubtake(shot) {
  if (!shot || !shot.video_path || !Array.isArray(shot.subtakes) || shot.subtakes.length === 0) {
    return false;
  }
  const base = String(shot.video_path).toLowerCase();
  const sid = String(shot.id);
  const padded = sid.padStart(2, '0');
  return shot.subtakes.some((sub) => {
    if (!sub) return false;
    if (sub.video_path === shot.video_path) return true;
    const subId = String(sub.id || '').toLowerCase();
    if (!subId) return false;
    return (
      base.includes(`_${subId}_`) ||
      base.includes(`_${sid}${subId}_`) ||
      base.includes(`shot_${padded}${subId}`)
    );
  });
}

function cleanLabel(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  return raw.replace(/^Plano\s+\d+\s*[-—–:]\s*/i, '').replace(/^#\d+\s*[-—–:]?\s*/, '').trim() || fallback;
}

/**
 * Resolve the deterministic ordered list of video segments required to build
 * the final project montage.
 * @param {object} projectData
 * @returns {{ segments: Array<object>, totalDuration: number }}
 */
function resolveMontageSegments(projectData) {
  if (!projectData || !Array.isArray(projectData.shots) || projectData.shots.length === 0) {
    throw new Error('No hay planos en el proyecto para generar el montaje.');
  }

  const shots = [...projectData.shots].sort((a, b) => (Number(a.start_time) || 0) - (Number(b.start_time) || 0));
  const segments = [];
  let totalDuration = 0;

  for (const shot of shots) {
    const sid = shot.id;
    const padded = String(sid).padStart(2, '0');
    const shotHasMaster = Boolean(shot.video_path && typeof shot.video_path === 'string' && shot.video_path.trim() && !isShotVideoASubtake(shot));

    if (shotHasMaster) {
      const sTime = Number(shot.start_time) || 0;
      const eTime = Number(shot.end_time) || sTime;
      const dur = Math.max(0.04, eTime - sTime);
      const title = cleanLabel(shot.title || shot.name, `Plano ${sid}`);
      segments.push({
        shotId: sid,
        subtakeId: null,
        label: `#${padded} ${title}`,
        videoPath: shot.video_path,
        startTime: sTime,
        endTime: eTime,
        targetDuration: dur
      });
      totalDuration += dur;
    } else if (Array.isArray(shot.subtakes) && shot.subtakes.length > 0) {
      const subs = [...shot.subtakes].sort((a, b) => (Number(a.start_time) || 0) - (Number(b.start_time) || 0));
      for (const sub of subs) {
        if (!sub || !sub.video_path || typeof sub.video_path !== 'string' || !sub.video_path.trim()) {
          throw new Error(`La subtoma #${padded}${String((sub && sub.id) || '').toUpperCase()} no tiene vídeo asignado.`);
        }
        const sTime = Number(sub.start_time) || 0;
        const eTime = Number(sub.end_time) || sTime;
        const dur = Math.max(0.04, eTime - sTime);
        let subIdStr = String(sub.id || '').toUpperCase();
        if (subIdStr.startsWith(padded)) subIdStr = subIdStr.slice(padded.length);
        else if (subIdStr.startsWith(String(sid))) subIdStr = subIdStr.slice(String(sid).length);
        const subName = sub.name || `Subtoma ${subIdStr || sub.id}`;
        segments.push({
          shotId: sid,
          subtakeId: sub.id,
          label: `#${padded}${subIdStr} ${subName}`,
          videoPath: sub.video_path,
          startTime: sTime,
          endTime: eTime,
          targetDuration: dur
        });
        totalDuration += dur;
      }
    } else {
      throw new Error(`El plano #${padded} no tiene vídeo ni subtomas renderizadas.`);
    }
  }

  return { segments, totalDuration };
}

/**
 * Probe video stream metadata via ffprobe asynchronously.
 * @param {string} filePath
 * @returns {Promise<{duration: number, width: number, height: number, hasAudio: boolean}>}
 */
function probeVideoInfo(filePath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-v', 'error',
      '-show_entries', 'format=duration:stream=codec_type,width,height',
      '-of', 'json',
      filePath
    ];
    const proc = spawn('ffprobe', args);
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => {
      if (code !== 0) {
        return reject(new Error(`ffprobe falló (${code}) en ${path.basename(filePath)}: ${stderr.trim()}`));
      }
      try {
        const parsed = JSON.parse(stdout || '{}');
        const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
        const vStream = streams.find((s) => s.codec_type === 'video') || {};
        const aStream = streams.find((s) => s.codec_type === 'audio');
        const dur = Number(parsed.format && parsed.format.duration) || 0;
        resolve({
          duration: dur,
          width: Number(vStream.width) || 0,
          height: Number(vStream.height) || 0,
          hasAudio: Boolean(aStream)
        });
      } catch (err) {
        reject(new Error(`Error leyendo JSON de ffprobe en ${path.basename(filePath)}: ${err.message}`));
      }
    });
  });
}

/**
 * Spawn FFmpeg asynchronously without blocking the Electron main event loop.
 * @param {string[]} args
 * @returns {Promise<{code: number, stderr: string}>}
 */
function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args);
    let stderr = '';
    proc.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    proc.on('error', (err) => reject(err));
    proc.on('close', (code) => resolve({ code, stderr }));
  });
}

function formatFfconcatPath(filePath) {
  return String(filePath || '').replace(/\\/g, '/').replace(/'/g, "'\\''");
}

function makeEven(n, fallback) {
  const v = Number(n) || fallback;
  return v % 2 === 0 ? v : v - 1;
}

/**
 * Build the final assembled montage MP4 deterministically from validated shots.
 * @param {{ projectData: object, projectPath?: string, onProgress?: function }} params
 */
async function buildMontage({ projectData, projectPath, onProgress } = {}) {
  const emit = (payload) => {
    if (typeof onProgress === 'function') {
      try { onProgress(payload); } catch (_) {}
    }
  };

  let resolved;
  try {
    resolved = resolveMontageSegments(projectData);
  } catch (err) {
    return { success: false, error: err.message };
  }

  const { segments } = resolved;
  for (const seg of segments) {
    if (!seg.videoPath || !fs.existsSync(seg.videoPath)) {
      return {
        success: false,
        error: `Falta archivo de vídeo para ${seg.label}: ${seg.videoPath || '(vacío)'}`
      };
    }
  }

  emit({ phase: 'analyzing', current: 0, total: segments.length, percent: 3, message: 'Analizando planos y resoluciones...' });

  let tmpDir = null;
  try {
    const infos = [];
    let maxW = 0;
    let maxH = 0;
    for (const seg of segments) {
      const info = await probeVideoInfo(seg.videoPath);
      infos.push(info);
      if (info.width > maxW) maxW = info.width;
      if (info.height > maxH) maxH = info.height;
    }

    const W = makeEven(maxW, 1280) || 1280;
    const H = makeEven(maxH, 720) || 720;
    const targetFps = Number(projectData.fps) || 30;

    const audioMaster = projectData.media && (projectData.media.audio_master || projectData.media.audioMaster);
    const hasMasterAudio = Boolean(audioMaster && typeof audioMaster === 'string' && fs.existsSync(audioMaster));

    const outDir = (projectPath && typeof projectPath === 'string')
      ? path.join(path.dirname(projectPath), 'video', 'montage')
      : path.join(os.homedir(), '.timeline-director', 'projects', 'montage');
    fs.mkdirSync(outDir, { recursive: true });

    let highestVer = 0;
    for (const f of fs.readdirSync(outDir)) {
      const m = f.match(/v(\d+)/i);
      if (m) {
        const num = parseInt(m[1], 10);
        if (num > highestVer) highestVer = num;
      }
    }
    const nextVer = highestVer + 1;
    const now = new Date();
    const ts = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
    let outFilePath = path.join(outDir, `montaje_v${String(nextVer).padStart(2, '0')}_${ts}.mp4`);
    if (fs.existsSync(outFilePath)) {
      outFilePath = path.join(outDir, `montaje_v${String(nextVer).padStart(2, '0')}_${ts}_${Date.now().toString(36)}.mp4`);
    }

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-montage-'));
    const normalizedPaths = [];

    // Phase 1: Normalize each segment to exact duration, resolution, fps and sar
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const info = infos[i];
      const percent = Math.round(5 + (i / segments.length) * 80);
      emit({
        phase: 'normalizing',
        current: i + 1,
        total: segments.length,
        percent,
        label: seg.label,
        message: `Normalizando ${seg.label} (${i + 1}/${segments.length})...`
      });

      const targetDur = Math.max(0.04, Number(seg.targetDuration.toFixed(4)));
      const vfParts = [
        `scale=${W}:${H}:force_original_aspect_ratio=decrease`,
        `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black`,
        'setsar=1',
        `fps=${targetFps}`
      ];
      if (info.duration < targetDur - 0.02) {
        const padDur = (targetDur - info.duration + 0.25).toFixed(3);
        vfParts.push(`tpad=stop_mode=clone:stop_duration=${padDur}`);
      }
      vfParts.push(`trim=start=0:duration=${targetDur.toFixed(4)}`);
      vfParts.push('setpts=PTS-STARTPTS');
      vfParts.push('format=yuv420p');
      const vf = vfParts.join(',');

      const segOut = path.join(tmpDir, `seg_${String(i).padStart(3, '0')}.mp4`);
      let args;
      if (hasMasterAudio) {
        args = [
          '-y',
          '-i', seg.videoPath,
          '-vf', vf,
          '-an',
          '-c:v', 'libx264',
          '-preset', 'fast',
          '-crf', '17',
          '-pix_fmt', 'yuv420p',
          '-video_track_timescale', '30000',
          segOut
        ];
      } else if (info.hasAudio) {
        args = [
          '-y',
          '-i', seg.videoPath,
          '-vf', vf,
          '-af', `apad,atrim=0:${targetDur.toFixed(4)},asetpts=PTS-STARTPTS`,
          '-c:v', 'libx264',
          '-preset', 'fast',
          '-crf', '17',
          '-pix_fmt', 'yuv420p',
          '-video_track_timescale', '30000',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ar', '48000',
          '-ac', '2',
          segOut
        ];
      } else {
        args = [
          '-y',
          '-i', seg.videoPath,
          '-f', 'lavfi',
          '-t', targetDur.toFixed(4),
          '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
          '-filter_complex', `[0:v]${vf}[vout]`,
          '-map', '[vout]',
          '-map', '1:a:0',
          '-c:v', 'libx264',
          '-preset', 'fast',
          '-crf', '17',
          '-pix_fmt', 'yuv420p',
          '-video_track_timescale', '30000',
          '-c:a', 'aac',
          '-b:a', '192k',
          '-ar', '48000',
          '-ac', '2',
          segOut
        ];
      }

      const res = await runFfmpeg(args);
      if (res.code !== 0 || !fs.existsSync(segOut)) {
        return {
          success: false,
          error: `Error normalizando ${seg.label}: FFmpeg devolvió código ${res.code}. ${res.stderr.slice(-400)}`
        };
      }
      normalizedPaths.push(segOut);
    }

    // Phase 2: Concat and mux master audio
    emit({
      phase: 'assembling',
      current: segments.length,
      total: segments.length,
      percent: 88,
      message: 'Ensamblando vídeo final y sincronizando audio máster...'
    });

    const concatListPath = path.join(tmpDir, 'concat_list.txt');
    const concatContent = normalizedPaths
      .map((p) => `file '${formatFfconcatPath(p)}'`)
      .join('\n');
    fs.writeFileSync(concatListPath, concatContent, 'utf8');

    const finalArgs = hasMasterAudio
      ? [
          '-y',
          '-f', 'concat',
          '-safe', '0',
          '-i', concatListPath,
          '-i', audioMaster,
          '-map', '0:v:0',
          '-map', '1:a:0',
          '-c:v', 'copy',
          '-c:a', 'aac',
          '-b:a', '320k',
          '-ar', '48000',
          '-ac', '2',
          '-shortest',
          '-movflags', '+faststart',
          outFilePath
        ]
      : [
          '-y',
          '-f', 'concat',
          '-safe', '0',
          '-i', concatListPath,
          '-c:v', 'copy',
          '-c:a', 'copy',
          '-movflags', '+faststart',
          outFilePath
        ];

    const finalRes = await runFfmpeg(finalArgs);
    if (finalRes.code !== 0 || !fs.existsSync(outFilePath)) {
      return {
        success: false,
        error: `Error ensamblando el montaje final: FFmpeg devolvió código ${finalRes.code}. ${finalRes.stderr.slice(-400)}`
      };
    }

    // Phase 3: Final verification
    const stat = fs.statSync(outFilePath);
    const outInfo = await probeVideoInfo(outFilePath);
    emit({
      phase: 'done',
      current: segments.length,
      total: segments.length,
      percent: 100,
      message: 'Montaje final completado'
    });

    return {
      success: true,
      filePath: outFilePath,
      fileName: path.basename(outFilePath),
      sizeBytes: stat.size,
      sizeFormatted: `${(stat.size / (1024 * 1024)).toFixed(1)} MB`,
      duration: outInfo.duration,
      versionNum: nextVer,
      resolution: `${W}x${H}`,
      fps: targetFps,
      segmentCount: segments.length
    };
  } catch (err) {
    return { success: false, error: err.message };
  } finally {
    if (tmpDir && fs.existsSync(tmpDir)) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch (_) {}
    }
  }
}

module.exports = {
  isShotVideoASubtake,
  resolveMontageSegments,
  formatFfconcatPath,
  probeVideoInfo,
  runFfmpeg,
  buildMontage
};
