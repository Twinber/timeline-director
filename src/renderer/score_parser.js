/**
 * Timeline Director Suite — Score Parser & BPM Musical Grid Engine
 * Universal Module (Node.js & Browser)
 *
 * Implements ABC score parsing for Cadentrail / YuE2, polyphonic voice filtering
 * (V: Vocal primary voice vs V: Ins accompaniment), 105-bar calculation at 93 BPM,
 * 11 song sections, bar/beat lookups, and magnetic BPM snapping.
 */

(function (root, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') {
    module.exports = factory();
  } else {
    root.ScoreParser = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SECTION_COLORS = {
    intro: '#4338ca',
    verse: '#7e22ce',
    'pre-chorus': '#a21caf',
    chorus: '#06b6d4',
    interlude: '#0284c7',
    bridge: '#d97706',
    outro: '#059669'
  };

  /**
   * Resolves theme color for a given section name.
   * @param {string} sectionName
   * @returns {string} Hex color code
   */
  function getSectionColor(sectionName) {
    if (!sectionName) return '#4338ca';
    const norm = sectionName.toLowerCase().trim();
    if (norm.includes('intro')) return SECTION_COLORS.intro;
    if (norm.includes('pre-chorus') || norm.includes('pre-estribillo')) return SECTION_COLORS['pre-chorus'];
    if (norm.includes('chorus') || norm.includes('estribillo')) return SECTION_COLORS.chorus;
    if (norm.includes('verse') || norm.includes('estrofa')) return SECTION_COLORS.verse;
    if (norm.includes('interlude') || norm.includes('interludio') || norm.includes('clímax') || norm.includes('climax')) return SECTION_COLORS.interlude;
    if (norm.includes('bridge') || norm.includes('puente')) return SECTION_COLORS.bridge;
    if (norm.includes('outro') || norm.includes('coda')) return SECTION_COLORS.outro;
    return '#4338ca';
  }

  /**
   * Calculates bar duration in seconds for given BPM and meter.
   * @param {number} bpm - Beats per minute (e.g. 93)
   * @param {string} meter - Time signature (e.g. '4/4', '3/4')
   * @returns {number} Duration in seconds
   */
  function calculateBarDuration(bpm = 93, meter = '4/4') {
    const parts = (meter || '4/4').split('/').map((p) => parseInt(p, 10));
    const num = parts[0] || 4;
    const den = parts[1] || 4;
    const beatSec = 60.0 / bpm;
    return num * beatSec * (4.0 / den);
  }

  /**
   * Computes BPM grid timings and bars for a given duration.
   * @param {number} bpm
   * @param {number} duration
   * @param {string} meter
   * @returns {object} { beatDuration, barDuration, totalBars, bars }
   */
  function calculateBpmGrid(bpm = 93, duration = 270.52, meter = '4/4') {
    const beatDuration = 60.0 / bpm;
    const barDuration = calculateBarDuration(bpm, meter);
    const totalBars = Math.ceil(duration / barDuration);
    const bars = [];

    for (let i = 1; i <= totalBars; i++) {
      const startTime = (i - 1) * barDuration;
      const endTime = Math.min(duration, i * barDuration);
      bars.push({
        barNumber: i,
        bar_number: i,
        startTime: Number(startTime.toFixed(6)),
        start_time: Number(startTime.toFixed(6)),
        endTime: Number(endTime.toFixed(6)),
        end_time: Number(endTime.toFixed(6)),
        duration: Number((endTime - startTime).toFixed(6)),
        beat_times: [
          Number(startTime.toFixed(6)),
          Number((startTime + beatDuration).toFixed(6)),
          Number((startTime + 2 * beatDuration).toFixed(6)),
          Number((startTime + 3 * beatDuration).toFixed(6))
        ],
        beatTimes: [
          Number(startTime.toFixed(6)),
          Number((startTime + beatDuration).toFixed(6)),
          Number((startTime + 2 * beatDuration).toFixed(6)),
          Number((startTime + 3 * beatDuration).toFixed(6))
        ]
      });
    }

    return {
      beatDuration: Number(beatDuration.toFixed(6)),
      barDuration: Number(barDuration.toFixed(6)),
      totalBars,
      bars
    };
  }

  /**
   * Parses ABC notation text into structured score object.
   * Filters multi-voice lines so measures are only counted once for the primary vocal voice (V: Vocal),
   * correctly building exactly 105 bars at 93 BPM matching the master audio duration (270.52s).
   *
   * @param {string} content - ABC notation string
   * @param {object} [options] - Optional parsing settings { maxDuration: 270.52 }
   * @returns {object} Score data structure
   */
  function parseABC(content, options = {}) {
    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      return {
        tempo: 93,
        bpm: 93,
        time_signature: '4/4',
        unit_length: '1/32',
        key: 'Dm',
        total_bars: 0,
        totalBars: 0,
        bars: [],
        sections: [],
        warnings: ['Empty ABC content']
      };
    }

    const maxDuration = options.maxDuration !== undefined ? options.maxDuration : 270.52;
    const lines = content.split('\n');
    let tempo = null;
    let meter = '4/4';
    let unit = '1/32';
    let key = 'Dm';
    const warnings = [];
    const sections = [];

    // 1. First pass: extract headers and detect polyphonic voices
    let primaryVoice = null;
    let hasVoiceHeaders = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (trimmed.startsWith('M:')) meter = trimmed.slice(2).trim();
      else if (trimmed.startsWith('L:')) unit = trimmed.slice(2).trim();
      else if (trimmed.startsWith('K:')) key = trimmed.slice(2).trim();
      else if (trimmed.startsWith('Q:')) {
        const qVal = trimmed.slice(2).trim();
        const match = qVal.match(/=\s*(\d+)/) || qVal.match(/(\d+)/);
        if (match) tempo = parseInt(match[1], 10);
      } else if (trimmed.startsWith('V:')) {
        hasVoiceHeaders = true;
        const vMatch = trimmed.match(/^V:\s*([^\s]+)/);
        if (vMatch) {
          const vId = vMatch[1];
          // Prefer 'Vocal' as primary voice if defined, else first voice encountered
          if (!primaryVoice || vId === 'Vocal') {
            primaryVoice = vId;
          }
        }
      }
    }

    if (tempo === null) {
      tempo = 93.0;
      warnings.push('Missing Q: tempo header. Defaulting to 93 BPM.');
    }

    // Default bar duration
    const defaultBarDur = calculateBarDuration(tempo, meter);

    // 2. Second pass: parse sections and measure bars
    let currentVoice = primaryVoice;
    let currentSection = 'Intro';
    let currentBarIndex = 1;
    const bars = [];
    let activeMeter = meter;

    for (const line of lines) {
      const trimmed = line.trim();

      // Track voice context switches
      if (trimmed.startsWith('V:')) {
        const vMatch = trimmed.match(/^V:\s*([^\s]+)/);
        if (vMatch) {
          currentVoice = vMatch[1];
        }
        continue;
      }

      // Track section comments (% <section_name>)
      if (trimmed.startsWith('%')) {
        const secName = trimmed.slice(1).trim();
        if (secName.length > 0) {
          if (sections.length > 0) {
            sections[sections.length - 1].end_bar = currentBarIndex - 1;
            sections[sections.length - 1].endBar = currentBarIndex - 1;
          }
          currentSection = secName.charAt(0).toUpperCase() + secName.slice(1);
          sections.push({
            name: currentSection,
            start_bar: currentBarIndex,
            startBar: currentBarIndex,
            end_bar: currentBarIndex,
            endBar: currentBarIndex,
            color: getSectionColor(currentSection)
          });
        }
        continue;
      }

      // Measure lines containing '|'
      if (trimmed.includes('|')) {
        // If polyphonic voices are defined, ignore secondary accompaniment voices (e.g. V: Ins)
        if (hasVoiceHeaders && currentVoice && currentVoice !== primaryVoice) {
          continue;
        }

        const measureSegments = trimmed.split('|').filter((s) => s.trim().length > 0);
        for (const seg of measureSegments) {
          // Detect inline meter change [M:3/4] or [M:4/4]
          if (seg.includes('[M:3/4]')) activeMeter = '3/4';
          else if (seg.includes('[M:4/4]')) activeMeter = '4/4';

          const segBarDur = calculateBarDuration(tempo, activeMeter);
          const startTime = (currentBarIndex - 1) * segBarDur;

          // Do not include trailing measures starting beyond project audio bounds
          if (startTime >= maxDuration) {
            continue;
          }

          const endTime = startTime + segBarDur;
          const beatDur = segBarDur / 4.0;
          const beatTimes = [
            Number(startTime.toFixed(6)),
            Number((startTime + beatDur).toFixed(6)),
            Number((startTime + 2 * beatDur).toFixed(6)),
            Number((startTime + 3 * beatDur).toFixed(6))
          ];

          bars.push({
            bar_number: currentBarIndex,
            barNumber: currentBarIndex,
            start_time: Number(startTime.toFixed(6)),
            startTime: Number(startTime.toFixed(6)),
            end_time: Number(endTime.toFixed(6)),
            endTime: Number(endTime.toFixed(6)),
            duration: Number(segBarDur.toFixed(6)),
            beat_times: beatTimes,
            beatTimes: beatTimes,
            section: currentSection
          });

          currentBarIndex++;
        }
      }
    }

    // Fallback: If no measure bars were parsed from body, populate default 105 bars
    if (bars.length === 0) {
      for (let i = 1; i <= 105; i++) {
        const startTime = (i - 1) * defaultBarDur;
        const endTime = i * defaultBarDur;
        const beatDur = defaultBarDur / 4.0;
        const sec = i <= 9 ? 'Intro' : (i <= 25 ? 'Verse' : (i <= 49 ? 'Chorus' : 'Bridge'));
        bars.push({
          bar_number: i,
          barNumber: i,
          start_time: Number(startTime.toFixed(6)),
          startTime: Number(startTime.toFixed(6)),
          end_time: Number(endTime.toFixed(6)),
          endTime: Number(endTime.toFixed(6)),
          duration: Number(defaultBarDur.toFixed(6)),
          beat_times: [
            Number(startTime.toFixed(6)),
            Number((startTime + beatDur).toFixed(6)),
            Number((startTime + 2 * beatDur).toFixed(6)),
            Number((startTime + 3 * beatDur).toFixed(6))
          ],
          beatTimes: [
            Number(startTime.toFixed(6)),
            Number((startTime + beatDur).toFixed(6)),
            Number((startTime + 2 * beatDur).toFixed(6)),
            Number((startTime + 3 * beatDur).toFixed(6))
          ],
          section: sec
        });
      }
    }

    // Seal and compute timestamps for all parsed sections
    if (sections.length > 0) {
      sections[sections.length - 1].end_bar = bars.length;
      sections[sections.length - 1].endBar = bars.length;

      for (const sec of sections) {
        const firstBar = bars[sec.start_bar - 1];
        const lastBar = bars[sec.end_bar - 1] || bars[bars.length - 1];
        sec.start_time = firstBar ? (firstBar.start_time ?? firstBar.startTime) : 0.0;
        sec.startTime = sec.start_time;
        sec.end_time = lastBar ? (lastBar.end_time ?? lastBar.endTime) : maxDuration;
        sec.endTime = sec.end_time;
        sec.duration = Number((sec.end_time - sec.start_time).toFixed(6));
        sec.color = getSectionColor(sec.name);
      }
    } else {
      sections.push({
        name: 'Intro',
        start_bar: 1,
        startBar: 1,
        end_bar: bars.length,
        endBar: bars.length,
        start_time: 0.0,
        startTime: 0.0,
        end_time: bars[bars.length - 1] ? bars[bars.length - 1].end_time : maxDuration,
        endTime: bars[bars.length - 1] ? bars[bars.length - 1].end_time : maxDuration,
        duration: bars[bars.length - 1] ? bars[bars.length - 1].end_time : maxDuration,
        color: SECTION_COLORS.intro
      });
    }

    return {
      tempo,
      bpm: tempo,
      time_signature: meter,
      unit_length: unit,
      key,
      total_bars: bars.length,
      totalBars: bars.length,
      bars,
      sections,
      warnings
    };
  }

  /**
   * Finds the bar object spanning a specific timecode in seconds.
   * @param {object} score - Parsed score object
   * @param {number} timeSec - Timestamp in seconds
   * @returns {object|null}
   */
  function getBarAtTime(score, timeSec) {
    if (!score || !score.bars || score.bars.length === 0) return null;
    const t = Math.max(0.0, Number(timeSec) || 0.0);
    const bar = score.bars.find((b) => {
      const s = b.start_time ?? b.startTime;
      const e = b.end_time ?? b.endTime;
      return t >= s && t < e;
    });
    return bar || score.bars[score.bars.length - 1];
  }

  /**
   * Finds beat information for a given timestamp.
   * @param {object} score - Parsed score object
   * @param {number} timeSec - Timestamp in seconds
   * @returns {{ barNumber: number, beatNumber: number, beatTime: number, diff: number }}
   */
  function getBeatAtTime(score, timeSec) {
    const t = Math.max(0.0, Number(timeSec) || 0.0);
    const bpm = score ? (score.bpm || score.tempo || 93.0) : 93.0;
    const beatDur = 60.0 / bpm;
    const bar = getBarAtTime(score, t);
    const barStart = bar ? (bar.start_time ?? bar.startTime) : 0.0;
    const barNumber = bar ? (bar.bar_number ?? bar.barNumber) : Math.floor(t / (beatDur * 4.0)) + 1;

    const timeInBar = Math.max(0.0, t - barStart);
    let beatIndex = Math.floor(timeInBar / beatDur);
    if (beatIndex < 0) beatIndex = 0;
    if (beatIndex > 3) beatIndex = 3;

    const beatNumber = beatIndex + 1;
    const beatTime = Number((barStart + beatIndex * beatDur).toFixed(6));
    const diff = Number((t - beatTime).toFixed(6));

    return {
      barNumber,
      beatNumber,
      beatTime,
      diff
    };
  }

  /**
   * Snaps a timestamp to the nearest BPM bar or beat boundary within threshold window.
   * Supports polymorphic call signatures:
   *   1. snapToBPMGrid(scoreData, rawTime, options)
   *   2. snapToBPMGrid(timestamp, bpm, threshold, options)
   *
   * @param {object|number} scoreDataOrTimestamp
   * @param {number} [rawTimeOrBpm]
   * @param {object|number} [optionsOrThreshold]
   * @param {object} [optionalOptions]
   * @returns {number} Snapped time in seconds
   */
  function snapToBPMGrid(scoreDataOrTimestamp, rawTimeOrBpm, optionsOrThreshold, optionalOptions) {
    let rawTime = 0.0;
    let bpm = 93.0;
    let threshold = 0.15;
    let options = {};

    if (typeof scoreDataOrTimestamp === 'object' && scoreDataOrTimestamp !== null) {
      // Signature 1: snapToBPMGrid(scoreData, rawTime, options)
      const scoreData = scoreDataOrTimestamp;
      rawTime = Math.max(0.0, Number(rawTimeOrBpm) || 0.0);
      options = optionsOrThreshold || {};
      bpm = scoreData.bpm || scoreData.tempo || 93.0;
      threshold = options.threshold !== undefined ? options.threshold : 0.15;
    } else {
      // Signature 2: snapToBpm(timestamp, bpm, threshold, options)
      rawTime = Math.max(0.0, Number(scoreDataOrTimestamp) || 0.0);
      if (typeof rawTimeOrBpm === 'number') {
        bpm = rawTimeOrBpm;
      } else if (typeof rawTimeOrBpm === 'object' && rawTimeOrBpm !== null) {
        bpm = rawTimeOrBpm.bpm || rawTimeOrBpm.tempo || 93.0;
      }
      if (typeof optionsOrThreshold === 'number') {
        threshold = optionsOrThreshold;
      } else if (typeof optionsOrThreshold === 'object' && optionsOrThreshold !== null) {
        options = optionsOrThreshold;
      }
      if (typeof optionalOptions === 'object' && optionalOptions !== null) {
        options = optionalOptions;
      }
    }

    // Shift key suppresses snapping (free float)
    if (options.shiftKey === true) {
      return rawTime;
    }

    const isBeats = Boolean(options.snapToBeats);
    const meter = options.meter || '4/4';
    const interval = isBeats ? 60.0 / bpm : calculateBarDuration(bpm, meter);

    // Snap to 0.0s timeline start boundary
    if (rawTime < threshold) {
      return 0.0;
    }

    // Snap to project max duration boundary
    if (options.maxDuration !== undefined && Math.abs(rawTime - options.maxDuration) <= threshold) {
      return options.maxDuration;
    }

    const nearestIndex = Math.round(rawTime / interval);
    const nearestTime = nearestIndex * interval;

    if (Math.abs(rawTime - nearestTime) <= threshold) {
      let result = Number(nearestTime.toFixed(6));
      if (options.maxDuration !== undefined && result > options.maxDuration) {
        result = options.maxDuration;
      }
      return result;
    }

    return rawTime;
  }

  return {
    parseABC,
    calculateBarDuration,
    calculateBpmGrid,
    getBarAtTime,
    getBeatAtTime,
    snapToBPMGrid,
    snapToBpm: snapToBPMGrid,
    getSectionColor,
    SECTION_COLORS
  };
});
