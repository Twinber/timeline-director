/**
 * Timeline Director Suite — ASS Subtitle Editor (`subtitle_editor.js`)
 * Milestone 3: ASS v4.00+ parser, serializer, color-coded singer styles,
 * and rapid singer switching via hotkeys 1 (Vega), 2 (Nova), 3 (Duo).
 *
 * Compatible with Browser (`window.SubtitleEditor`) and CommonJS / Node.js (`module.exports`).
 */

(function (root, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') {
    module.exports = factory();
  } else {
    root.SubtitleEditor = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SINGER_MAP = {
    '1': 'Vega',
    '2': 'Nova',
    '3': 'Duo',
    'vega': 'Vega',
    'nova': 'Nova',
    'duo': 'Duo',
    'instrumental': 'Instrumental'
  };

  const SINGER_COLORS = {
    Vega: '#fc84c0',
    Nova: '#00f0ff',
    Duo: '#ffd700',
    Instrumental: '#b0b0b0'
  };

  const DEFAULT_STYLES = {
    Vega: { Name: 'Vega', PrimaryColour: '&H00FC84C0', Fontname: 'Inter', Fontsize: '52' },
    Nova: { Name: 'Nova', PrimaryColour: '&H00FFE500', Fontname: 'Inter', Fontsize: '52' },
    Duo: { Name: 'Duo', PrimaryColour: '&H0024D6FF', Fontname: 'Inter', Fontsize: '54' },
    Instrumental: { Name: 'Instrumental', PrimaryColour: '&H00B0B0B0', Fontname: 'Inter', Fontsize: '44' }
  };

  /**
   * Converts ASS timecode string (H:MM:SS.cc or H:MM:SS.cs) to seconds float.
   */
  function assTimeToSeconds(timeStr) {
    if (!timeStr || typeof timeStr !== 'string') return 0.0;
    const parts = timeStr.trim().split(':');
    if (parts.length < 3) return 0.0;
    const hours = parseFloat(parts[0]) || 0;
    const mins = parseFloat(parts[1]) || 0;
    const secs = parseFloat(parts[2]) || 0;
    return hours * 3600 + mins * 60 + secs;
  }

  /**
   * Converts seconds float to ASS timecode string (H:MM:SS.cc).
   */
  function secondsToAssTime(seconds) {
    const s = Math.max(0, Number(seconds) || 0);
    const hours = Math.floor(s / 3600);
    const mins = Math.floor((s % 3600) / 60);
    const secs = (s % 60).toFixed(2);
    const parts = secs.split('.');
    const wholeSecs = String(parts[0]).padStart(2, '0');
    const centis = String(parts[1] || '00').padEnd(2, '0');
    return `${hours}:${String(mins).padStart(2, '0')}:${wholeSecs}.${centis}`;
  }

  class SubtitleEditor {
    /**
     * @param {object} [options={}]
     */
    constructor(options = {}) {
      this.styles = JSON.parse(JSON.stringify(DEFAULT_STYLES));
      this.events = [];
      this.activeSubtitleIndex = options.activeSubtitleIndex !== undefined ? options.activeSubtitleIndex : 0;
      this.onChangeCallbacks = [];

      if (options.assContent) {
        this.loadASS(options.assContent);
      } else if (Array.isArray(options.events)) {
        this.events = JSON.parse(JSON.stringify(options.events));
      }
    }

    /**
     * Parses ASS text into styles and events AST.
     * @param {string} content
     * @returns {{ styles: object, events: Array<object> }}
     */
    static parseASS(content) {
      const styles = {};
      const events = [];

      if (!content || typeof content !== 'string') {
        return { styles: JSON.parse(JSON.stringify(DEFAULT_STYLES)), events: [] };
      }

      const lines = content.split(/\r?\n/);
      let currentSection = '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith(';')) continue;

        if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
          currentSection = trimmed.slice(1, -1).trim();
          continue;
        }

        if (currentSection === 'V4+ Styles' && trimmed.startsWith('Style:')) {
          const parts = trimmed.slice(6).split(',').map((p) => p.trim());
          const name = parts[0];
          if (name) {
            styles[name] = {
              Name: name,
              Fontname: parts[1] || 'Inter',
              Fontsize: parts[2] || '50',
              PrimaryColour: parts[3] || '&H00FFFFFF'
            };
          }
        } else if (currentSection === 'Events' && trimmed.startsWith('Dialogue:')) {
          const colonIdx = trimmed.indexOf(':');
          const rawParts = trimmed.slice(colonIdx + 1).split(',');
          if (rawParts.length >= 10) {
            const text = rawParts.slice(9).join(',');
            events.push({
              Layer: rawParts[0].trim(),
              Start: rawParts[1].trim(),
              End: rawParts[2].trim(),
              Style: rawParts[3].trim(),
              Name: rawParts[4].trim(),
              MarginL: rawParts[5].trim(),
              MarginR: rawParts[6].trim(),
              MarginV: rawParts[7].trim(),
              Effect: rawParts[8].trim(),
              Text: text
            });
          }
        }
      }

      // Inject default styles if missing
      for (const [key, val] of Object.entries(DEFAULT_STYLES)) {
        if (!styles[key]) styles[key] = { ...val };
      }

      return { styles, events };
    }

    /**
     * Serializes parsed AST into valid ASS v4.00+ script string.
     * @param {object} [ast=null]
     * @returns {string}
     */
    static exportASS(ast = null) {
      const targetStyles = (ast && ast.styles) ? ast.styles : DEFAULT_STYLES;
      const targetEvents = (ast && ast.events) ? ast.events : [];

      let output = `[Script Info]\nTitle: Timeline Director Subtitles\nScriptType: v4.00+\nWrapStyle: 0\nScaledBorderAndShadow: yes\nPlayResX: 1920\nPlayResY: 1080\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour\n`;

      for (const s of Object.values(targetStyles)) {
        output += `Style: ${s.Name},${s.Fontname || 'Inter'},${s.Fontsize || '50'},${s.PrimaryColour || '&H00FFFFFF'}\n`;
      }

      output += `\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;

      for (const e of targetEvents) {
        output += `Dialogue: ${e.Layer || 0},${e.Start},${e.End},${e.Style},${e.Name || ''},0,0,0,,${e.Text}\n`;
      }

      return output;
    }

    /**
     * Remaps the singer of a single dialogue event.
     * @param {object} event
     * @param {string|number} keyOrSinger '1' (Vega), '2' (Nova), '3' (Duo), or singer name.
     */
    static remapSinger(event, keyOrSinger) {
      if (!event) return;
      const keyStr = String(keyOrSinger).trim();
      const mapped = SINGER_MAP[keyStr] || SINGER_MAP[keyStr.toLowerCase()];
      if (mapped) {
        event.Style = mapped;
      } else if (DEFAULT_STYLES[keyStr]) {
        event.Style = keyStr;
      }
    }

    /**
     * Loads an ASS string into this editor instance.
     * @param {string} assContent
     */
    loadASS(assContent) {
      const parsed = SubtitleEditor.parseASS(assContent);
      this.styles = parsed.styles;
      this.events = parsed.events;
      this.notifyChange();
    }

    /**
     * Exports current subtitles to ASS script.
     * @returns {string}
     */
    exportASS() {
      return SubtitleEditor.exportASS({ styles: this.styles, events: this.events });
    }

    /**
     * Sets the singer for a subtitle event at specified index.
     * @param {number} subtitleIndex
     * @param {string|number} singer '1' (Vega), '2' (Nova), '3' (Duo), or singer name.
     * @returns {object|null} Updated dialogue event.
     */
    setSinger(subtitleIndex, singer) {
      if (subtitleIndex < 0 || subtitleIndex >= this.events.length) {
        return null;
      }
      const event = this.events[subtitleIndex];
      SubtitleEditor.remapSinger(event, singer);
      this.notifyChange(subtitleIndex, event);
      return event;
    }

    /**
     * Remaps singer by dialogue index.
     * @param {number} dialogueIndex
     * @param {string|number} newSinger
     * @returns {object|null}
     */
    remapSinger(dialogueIndex, newSinger) {
      return this.setSinger(dialogueIndex, newSinger);
    }

    /**
     * Remaps currently active subtitle dialogue.
     * @param {string|number} newSinger
     * @returns {object|null}
     */
    remapActiveSinger(newSinger) {
      return this.setSinger(this.activeSubtitleIndex, newSinger);
    }

    /**
     * Sets active subtitle index.
     * @param {number} index
     */
    setActiveIndex(index) {
      if (index >= 0 && index < this.events.length) {
        this.activeSubtitleIndex = index;
      }
    }

    /**
     * Finds subtitle event active at time in seconds.
     * @param {number} timeSec
     * @returns {{ event: object, index: number }|null}
     */
    getSubtitleAtTime(timeSec) {
      for (let i = 0; i < this.events.length; i++) {
        const e = this.events[i];
        const start = assTimeToSeconds(e.Start);
        const end = assTimeToSeconds(e.End);
        if (timeSec >= start && timeSec <= end) {
          return { event: e, index: i };
        }
      }
      return null;
    }

    /**
     * Handles keyboard hotkey event.
     * @param {KeyboardEvent|object} event Event with code or key.
     * @returns {boolean} True if hotkey was handled.
     */
    handleKeyDown(event) {
      if (!event) return false;

      // Check active form elements
      if (typeof document !== 'undefined' && document.activeElement) {
        const tag = document.activeElement.tagName;
        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || document.activeElement.isContentEditable) {
          return false;
        }
      }

      const code = event.code || '';
      const key = event.key || '';

      if (code === 'Digit1' || key === '1') {
        this.remapActiveSinger('1');
        return true;
      } else if (code === 'Digit2' || key === '2') {
        this.remapActiveSinger('2');
        return true;
      } else if (code === 'Digit3' || key === '3') {
        this.remapActiveSinger('3');
        return true;
      }

      return false;
    }

    /**
     * Returns color associated with a singer name or style.
     * @param {string} singer
     * @returns {string} Hex color.
     */
    static getSingerColor(singer) {
      const norm = SINGER_MAP[String(singer).toLowerCase()] || singer;
      return SINGER_COLORS[norm] || '#b0b0b0';
    }

    /**
     * Registers a callback for subtitle mutations.
     * @param {function} callback (index, event) => void
     */
    onChange(callback) {
      if (typeof callback === 'function') {
        this.onChangeCallbacks.push(callback);
      }
    }

    notifyChange(index = -1, event = null) {
      for (const cb of this.onChangeCallbacks) {
        try {
          cb(index, event, this.events);
        } catch (_) {
          // ignore
        }
      }
    }

    /**
     * Renders visual blocks on the subtitles track lane.
     * @param {HTMLElement} laneElement
     * @param {number} totalDuration
     */
    renderTrackSubtitles(laneElement, totalDuration) {
      if (!laneElement || typeof document === 'undefined') return;
      laneElement.innerHTML = '';

      const dur = Math.max(0.1, Number(totalDuration) || 270.52);

      for (let i = 0; i < this.events.length; i++) {
        const e = this.events[i];
        const startSec = assTimeToSeconds(e.Start);
        const endSec = assTimeToSeconds(e.End);
        const blockDur = Math.max(0.1, endSec - startSec);

        const leftPercent = (startSec / dur) * 100;
        const widthPercent = (blockDur / dur) * 100;

        const block = document.createElement('div');
        const singerClass = `singer-${(e.Style || 'instrumental').toLowerCase()}`;
        block.className = `subtitle-block ${singerClass} ${i === this.activeSubtitleIndex ? 'active' : ''}`;
        block.style.left = `${leftPercent}%`;
        block.style.width = `${Math.max(0.8, widthPercent)}%`;
        block.style.backgroundColor = `${SubtitleEditor.getSingerColor(e.Style)}22`;
        block.style.borderColor = SubtitleEditor.getSingerColor(e.Style);

        // Strip ASS tags for display
        const cleanText = (e.Text || '').replace(/\{[^}]*\}/g, '').trim();
        block.textContent = `${e.Style || 'Voz'}: «${cleanText}»`;
        block.title = `${e.Style} [${e.Start} - ${e.End}]: ${cleanText}`;

        block.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.setActiveIndex(i);
          this.renderTrackSubtitles(laneElement, totalDuration);
        });

        laneElement.appendChild(block);
      }
    }
  }

  SubtitleEditor.DEFAULT_STYLES = DEFAULT_STYLES;
  SubtitleEditor.SINGER_MAP = SINGER_MAP;
  SubtitleEditor.SINGER_COLORS = SINGER_COLORS;
  SubtitleEditor.assTimeToSeconds = assTimeToSeconds;
  SubtitleEditor.secondsToAssTime = secondsToAssTime;

  return SubtitleEditor;
});
