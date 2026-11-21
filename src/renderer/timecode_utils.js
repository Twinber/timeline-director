/**
 * timecode_utils.js — Centralized SMPTE Timecode & Audio/Video Temporal Math
 * Suite: Timeline Director («La Mesa de Dirección de la Lira»)
 *
 * Provides frame-accurate conversions between seconds, frames, and SMPTE (HH:MM:SS:FF)
 * strings at arbitrary framerates (24, 25, 29.97, 30, 60 fps).
 */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    const utils = factory();
    root.TimecodeUtils = utils;
    root.secondsToSMPTE = utils.secondsToSMPTE;
    root.smpteToSeconds = utils.smpteToSeconds;
    root.parseTimeToSeconds = utils.parseTimeToSeconds;
    root.formatSMPTE = utils.formatSMPTE;
    root.toMediaUrl = utils.toMediaUrl;
    root.toMedia = utils.toMediaUrl;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Convert seconds to SMPTE Timecode HH:MM:SS:FF at specified FPS.
   * Uses an epsilon guard (+0.0001) to prevent precision truncation artifacts.
   * @param {number} seconds
   * @param {number} [fps=30.0]
   * @returns {string} Formatted SMPTE string "HH:MM:SS:FF"
   */
  function secondsToSMPTE(seconds, fps = 30.0) {
    if (typeof seconds !== 'number' || isNaN(seconds) || seconds < 0) {
      seconds = 0;
    }
    const safeFps = Number(fps) || 30.0;
    const totalFrames = Math.floor(seconds * safeFps + 0.0001);
    const fph = Math.round(safeFps * 3600);
    const fpm = Math.round(safeFps * 60);
    const framesPerSec = Math.round(safeFps);

    const hh = Math.floor(totalFrames / fph);
    const remH = totalFrames % fph;
    const mm = Math.floor(remH / fpm);
    const remM = remH % fpm;
    const ss = Math.floor(remM / framesPerSec);
    const ff = remM % framesPerSec;

    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}:${pad(ff)}`;
  }

  /**
   * Alias for secondsToSMPTE for interoperability.
   * @param {number} seconds
   * @param {number} [fps=30.0]
   * @returns {string}
   */
  function formatSMPTE(seconds, fps = 30.0) {
    return secondsToSMPTE(seconds, fps);
  }

  /**
   * Alias for secondsToSMPTE.
   * @param {number} seconds
   * @param {number} [fps=30.0]
   * @returns {string}
   */
  function secondsToTimecode(seconds, fps = 30.0) {
    return secondsToSMPTE(seconds, fps);
  }

  /**
   * Convert SMPTE Timecode HH:MM:SS:FF or flexible time string to seconds.
   * Supports:
   * - "HH:MM:SS:FF" (4 parts)
   * - "MM:SS:FF" or "HH:MM:SS" (3 parts)
   * - "MM:SS" (2 parts)
   * - Plain seconds string or number (e.g. "65.5", "65s", 65)
   * @param {string|number} timeInput
   * @param {number} [fps=30.0]
   * @returns {number} Time in seconds
   */
  function parseTimeToSeconds(timeInput, fps = 30.0) {
    if (typeof timeInput === 'number') {
      return isNaN(timeInput) ? 0 : Math.max(0, timeInput);
    }
    if (typeof timeInput !== 'string') return 0;
    const clean = timeInput.trim();
    if (!clean) return 0;

    const safeFps = Number(fps) || 30.0;

    if (clean.includes(':')) {
      const parts = clean.split(':').map((p) => parseFloat(p) || 0);
      if (parts.length === 4) {
        const [hh, mm, ss, ff] = parts;
        return (((hh * 3600) + (mm * 60) + ss) * safeFps + ff) / safeFps;
      }
      if (parts.length === 3) {
        const [p1, p2, p3] = parts;
        if (p1 >= 1 && p1 <= 60 && p2 < 60 && p3 < safeFps) {
          return (((p1 * 60) + p2) * safeFps + p3) / safeFps;
        }
        return (p1 * 3600) + (p2 * 60) + p3;
      }
      if (parts.length === 2) {
        const [mm, ss] = parts;
        return (mm * 60) + ss;
      }
    }

    const num = parseFloat(clean.replace(/[^\d.-]/g, ''));
    return isNaN(num) ? 0 : Math.max(0, num);
  }

  /**
   * Convert SMPTE Timecode string to seconds.
   * @param {string} smpte
   * @param {number} [fps=30.0]
   * @returns {number} Time in seconds
   */
  function smpteToSeconds(smpte, fps = 30.0) {
    return parseTimeToSeconds(smpte, fps);
  }

  /**
   * Alias for parseTimeToSeconds.
   * @param {string} timecode
   * @param {number} [fps=30.0]
   * @returns {number}
   */
  function timecodeToSeconds(timecode, fps = 30.0) {
    return parseTimeToSeconds(timecode, fps);
  }

  /**
   * Convert seconds to integer frame index.
   * @param {number} seconds
   * @param {number} [fps=30.0]
   * @returns {number}
   */
  function secondsToFrames(seconds, fps = 30.0) {
    return Math.floor(Math.max(0, Number(seconds) || 0) * (Number(fps) || 30.0) + 0.0001);
  }

  /**
   * Convert frame index to seconds.
   * @param {number} frames
   * @param {number} [fps=30.0]
   * @returns {number}
   */
  function framesToSeconds(frames, fps = 30.0) {
    return Math.max(0, Number(frames) || 0) / (Number(fps) || 30.0);
  }

  /**
   * Clamps a timestamp strictly between min and max bounds.
   * @param {number} time
   * @param {number} [min=0]
   * @param {number} [max=Infinity]
   * @returns {number}
   */
  function clampTime(time, min = 0, max = Infinity) {
    const t = Number(time) || 0;
    return Math.max(min, Math.min(max, t));
  }

  /**
   * Escape HTML to prevent XSS in dynamic DOM string templates.
   * @param {string} str
   * @returns {string}
   */
  function escapeHtml(str) {
    if (typeof str !== 'string') return '';
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /**
   * Convert an absolute local file path to a streaming media-file:// URL.
   * Uses electronAPI.toMediaUrl when available.
   * @param {string} filePath
   * @returns {string}
   */
  function toMediaUrl(filePath) {
    if (!filePath || typeof filePath !== 'string') return '';
    const trimmed = filePath.trim();
    if (!trimmed) return '';
    if (typeof window !== 'undefined' && window.electronAPI && typeof window.electronAPI.toMediaUrl === 'function') {
      return window.electronAPI.toMediaUrl(trimmed);
    }
    if (trimmed.startsWith('media-file://') || trimmed.startsWith('media://') || trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('file://') || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
      return trimmed;
    }
    const clean = trimmed.replace(/\\/g, '/');
    const pathWithSlash = clean.startsWith('/') ? clean : '/' + clean;
    return `media-file://${encodeURI(pathWithSlash)}`;
  }

  return {
    secondsToSMPTE,
    formatSMPTE,
    secondsToTimecode,
    smpteToSeconds,
    timecodeToSeconds,
    parseTimeToSeconds,
    secondsToFrames,
    framesToSeconds,
    clampTime,
    escapeHtml,
    toMediaUrl
  };
});
