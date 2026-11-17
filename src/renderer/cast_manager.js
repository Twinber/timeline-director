/**
 * Timeline Director Suite — Project Cast Manager (`cast_manager.js`)
 * Milestone 3: Dynamic Cast Roster, Character Sheets, Voice Stems, and Wan 2.1 Descriptors.
 *
 * Compatible with Browser (`window.CastManager`) and CommonJS / Node.js (`module.exports`).
 */

(function (root, factory) {
  if (typeof module === 'object' && typeof module.exports === 'object') {
    const fs = typeof require === 'function' ? require('fs') : null;
    const path = typeof require === 'function' ? require('path') : null;
    module.exports = factory(fs, path);
  } else {
    root.CastManager = factory(null, null);
  }
})(typeof self !== 'undefined' ? self : this, function (fs, path) {
  'use strict';

  const CANONICAL_SHEETS_DIR = '/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets';

  const CANONICAL_CAST = {
    Vega: {
      id: 'vega',
      name: 'Vega',
      role: 'Contralto profunda',
      tag: 'CONTRALTO',
      color: '#fc84c0',
      character_sheet: 'Vega_Character_Sheet_13views.png',
      native_sheet: 'Vega_Character_Sheet_Native_Gemini.png',
      avatar: 'vega_avatar_canonico.png',
      voice_stem: 'audio/shots/vega_stem.wav',
      wan_descriptor: 'Vega, cyberpunk lyre singer, magenta hair, neon glow'
    },
    Nova: {
      id: 'nova',
      name: 'Nova',
      role: 'Soprano lírica',
      tag: 'SOPRANO',
      color: '#00f0ff',
      character_sheet: 'Nova_Character_Sheet_13views.png',
      native_sheet: 'Nova_Character_Sheet_Native_Gemini.png',
      avatar: 'nova_avatar_canonico.png',
      voice_stem: 'audio/shots/nova_stem.wav',
      wan_descriptor: 'Nova, ethereal cybernetic soprano, silver-white hair, cyan circuitry'
    },
    Twinber: {
      id: 'twinber',
      name: 'Twinber',
      role: 'El Creador / Arquitecto y Guitarrista',
      tag: 'CREADOR',
      color: '#ffd700',
      character_sheet: 'Twinber_Character_Sheet_13views.png',
      native_sheet: 'Twinber_Character_Sheet_Native_Gemini.png',
      avatar: 'twinber_avatar_canonico.png',
      voice_stem: '',
      wan_descriptor: 'Twinber, mentor and creator, dark trenchcoat, observant gaze'
    }
  };

  /**
   * Helper to validate and normalize 6-digit hex color.
   */
  function normalizeHexColor(color) {
    if (typeof color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(color.trim())) {
      return color.trim();
    }
    return '#CCCCCC';
  }

  /**
   * Helper to check if a character sheet file exists on disk.
   */
  function checkSheetFile(sheetPath) {
    if (!sheetPath || typeof sheetPath !== 'string') return false;
    if (!fs || typeof fs.existsSync !== 'function') return false;

    // Check direct path
    try {
      if (fs.existsSync(sheetPath)) return true;
    } catch (_) {
      // ignore
    }

    // Check in canonical directory
    try {
      const resolved = path ? path.join(CANONICAL_SHEETS_DIR, path.basename(sheetPath)) : `${CANONICAL_SHEETS_DIR}/${sheetPath}`;
      if (fs.existsSync(resolved)) return true;
    } catch (_) {
      // ignore
    }

    // Check if filename maps turnaround -> 13views
    if (/turnaround_vega/i.test(sheetPath)) {
      try {
        const alt = path ? path.join(CANONICAL_SHEETS_DIR, 'Vega_Character_Sheet_13views.png') : `${CANONICAL_SHEETS_DIR}/Vega_Character_Sheet_13views.png`;
        if (fs.existsSync(alt)) return true;
      } catch (_) {
        // ignore
      }
    }
    if (/turnaround_nova/i.test(sheetPath)) {
      try {
        const alt = path ? path.join(CANONICAL_SHEETS_DIR, 'Nova_Character_Sheet_13views.png') : `${CANONICAL_SHEETS_DIR}/Nova_Character_Sheet_13views.png`;
        if (fs.existsSync(alt)) return true;
      } catch (_) {
        // ignore
      }
    }
    if (/turnaround_twinber/i.test(sheetPath)) {
      try {
        const alt = path ? path.join(CANONICAL_SHEETS_DIR, 'Twinber_Character_Sheet_13views.png') : `${CANONICAL_SHEETS_DIR}/Twinber_Character_Sheet_13views.png`;
        if (fs.existsSync(alt)) return true;
      } catch (_) {
        // ignore
      }
    }

    return false;
  }

  class CastManager {
    /**
     * @param {object|null} initialCast Custom cast dictionary or null for canonical cast.
     */
    constructor(initialCast = null) {
      this.cast = {};
      if (initialCast && typeof initialCast === 'object') {
        this.loadCast(initialCast);
      } else {
        for (const [key, details] of Object.entries(CANONICAL_CAST)) {
          this.cast[key] = { ...details };
        }
      }
    }

    /**
     * Loads a cast dictionary, normalizing names and IDs.
     * @param {object} castData
     */
    loadCast(castData) {
      this.cast = {};
      if (castData && typeof castData === 'object') {
        for (const [key, details] of Object.entries(castData)) {
          const charName = (details && details.name) || key;
          this.addCharacter(charName, { ...details, name: charName });
        }
      }
    }

    /**
     * Returns an array of character objects.
     * @returns {Array<object>}
     */
    getCast() {
      return Object.values(this.cast);
    }

    /**
     * Checks if a character exists in the roster by name or id.
     * @param {string} idOrName
     * @returns {boolean}
     */
    hasCharacter(idOrName) {
      return Boolean(this.getCharacter(idOrName));
    }

    /**
     * Retrieves a character by ID or Name (case-insensitive).
     * @param {string} idOrName
     * @returns {object|null}
     */
    getCharacter(idOrName) {
      if (!idOrName || typeof idOrName !== 'string') return null;

      // Direct property lookup
      if (Object.prototype.hasOwnProperty.call(this.cast, idOrName)) {
        const found = this.cast[idOrName];
        if (!found.name) found.name = idOrName;
        return found;
      }

      // Case-insensitive lookup
      const lower = idOrName.toLowerCase().trim();
      for (const [key, char] of Object.entries(this.cast)) {
        if (key.toLowerCase() === lower || (char.id && char.id.toLowerCase() === lower) || (char.name && char.name.toLowerCase() === lower)) {
          if (!char.name) char.name = key;
          return char;
        }
      }

      return null;
    }

    /**
     * Adds a new character to the cast or updates an existing one.
     * @param {string|object} nameOrObj Character name or full character object.
     * @param {object} [details={}] Character attributes if first argument is a string name.
     * @returns {object} The created/updated character object.
     */
    addCharacter(nameOrObj, details = {}) {
      let name = '';
      let data = {};

      if (typeof nameOrObj === 'object' && nameOrObj !== null) {
        name = nameOrObj.name || nameOrObj.id || 'Personaje';
        data = { ...nameOrObj, ...details };
      } else {
        name = String(nameOrObj || 'Personaje').trim();
        data = { ...details };
      }

      const color = normalizeHexColor(data.color);
      const id = data.id || name.toLowerCase();
      const defaultTag = data.tag || (data.role ? String(data.role).split(/[\s·,]+/)[0].toUpperCase() : 'REPARTO');

      const charObj = {
        id,
        name,
        role: data.role || 'Personaje',
        tag: defaultTag,
        color,
        character_sheet: data.character_sheet || '',
        native_sheet: data.native_sheet || '',
        avatar: data.avatar || '',
        voice_stem: data.voice_stem || '',
        wan_descriptor: data.wan_descriptor || ''
      };

      this.cast[name] = charObj;
      return charObj;
    }

    /**
     * Updates an existing character's attributes.
     * @param {string} idOrName
     * @param {object} data
     * @returns {object|null} Updated character object or null if not found.
     */
    updateCharacter(idOrName, data = {}) {
      const char = this.getCharacter(idOrName);
      if (!char) return null;

      if (data.color !== undefined) {
        char.color = normalizeHexColor(data.color);
      }
      if (data.name !== undefined && data.name.trim()) {
        const oldName = char.name;
        char.name = data.name.trim();
        if (oldName !== char.name && this.cast[oldName]) {
          delete this.cast[oldName];
          this.cast[char.name] = char;
        }
      }
      if (data.role !== undefined) char.role = String(data.role);
      if (data.tag !== undefined) char.tag = String(data.tag);
      if (data.character_sheet !== undefined) char.character_sheet = String(data.character_sheet);
      if (data.native_sheet !== undefined) char.native_sheet = String(data.native_sheet);
      if (data.avatar !== undefined) char.avatar = String(data.avatar);
      if (data.voice_stem !== undefined) char.voice_stem = String(data.voice_stem);
      if (data.wan_descriptor !== undefined) char.wan_descriptor = String(data.wan_descriptor);

      return char;
    }

    /**
     * Removes a character from the cast and optionally removes them from shots.
     * @param {string} idOrName
     * @param {Array<object>} [shots=[]]
     */
    removeCharacter(idOrName, shots = []) {
      const char = this.getCharacter(idOrName);
      if (!char) return;

      const charName = char.name;
      const charId = char.id;

      // Delete from cast roster
      for (const key of Object.keys(this.cast)) {
        if (key === charName || key.toLowerCase() === charId.toLowerCase()) {
          delete this.cast[key];
        }
      }

      // Remove from shots cast arrays
      if (Array.isArray(shots)) {
        for (const shot of shots) {
          if (Array.isArray(shot.cast)) {
            shot.cast = shot.cast.filter((c) => c !== charName && c !== charId);
          }
        }
      }
    }

    /**
     * Assigns one or more cast members to a shot.
     * @param {object} shot
     * @param {string|Array<string>} characterNames
     */
    assignToShot(shot, characterNames) {
      if (!shot) return;
      const names = Array.isArray(characterNames) ? characterNames : [characterNames];
      shot.cast = [...names];
    }

    /**
     * Validates character presence in roster and whether their character sheet exists on disk.
     * @param {string} idOrName
     * @returns {{ exists: boolean, sheetExists: boolean }}
     */
    validateCharacter(idOrName) {
      const char = this.getCharacter(idOrName);
      if (!char) {
        return { exists: false, sheetExists: false };
      }
      const sheetExists = checkSheetFile(char.character_sheet);
      return { exists: true, sheetExists };
    }

    /**
     * Returns a list of reference objects for UI checkboxes and inspector selection.
     * @returns {Array<{ name: string, character_sheet: string, exists: boolean }>}
     */
    getCastReferenceList() {
      return Object.entries(this.cast).map(([name, char]) => ({
        name,
        character_sheet: char.character_sheet || char.native_sheet || char.avatar || '',
        avatar: char.avatar || '',
        color: char.color || '#00f0ff',
        tag: char.tag || 'REPARTO',
        exists: checkSheetFile(char.character_sheet || char.native_sheet || char.avatar)
      }));
    }

    /**
     * Returns a dictionary of characters with voice stems for LatentSync audio compilation.
     * @returns {object} Map of characterName -> voice_stem path.
     */
    getVoiceStems() {
      const stems = {};
      for (const [name, char] of Object.entries(this.cast)) {
        if (char.voice_stem) {
          stems[name] = char.voice_stem;
          stems[char.id] = char.voice_stem;
        }
      }
      return stems;
    }

    /**
     * Renders an interactive cast selector (chips/checkboxes) inside a DOM container.
     * @param {HTMLElement} containerElement
     * @param {Array<string>} selectedCharacterIds
     * @param {function} onSelectCallback
     */
    renderSelector(containerElement, selectedCharacterIds = [], onSelectCallback = null) {
      if (!containerElement || typeof document === 'undefined') return;
      containerElement.innerHTML = '';

      const selectedSet = new Set(selectedCharacterIds.map((s) => String(s).toLowerCase()));

      for (const char of this.getCast()) {
        const chip = document.createElement('label');
        chip.className = `cast-select-chip ${selectedSet.has(char.id.toLowerCase()) ? 'selected' : ''}`;
        chip.style.borderColor = char.color;

        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.value = char.id;
        checkbox.checked = selectedSet.has(char.id.toLowerCase());
        checkbox.addEventListener('change', () => {
          if (checkbox.checked) {
            selectedSet.add(char.id.toLowerCase());
            chip.classList.add('selected');
          } else {
            selectedSet.delete(char.id.toLowerCase());
            chip.classList.remove('selected');
          }
          if (typeof onSelectCallback === 'function') {
            onSelectCallback(Array.from(selectedSet));
          }
        });

        const dot = document.createElement('span');
        dot.className = 'chip-color-dot';
        dot.style.backgroundColor = char.color;

        const text = document.createElement('span');
        text.className = 'chip-label';
        text.textContent = char.name;

        chip.appendChild(checkbox);
        chip.appendChild(dot);
        chip.appendChild(text);
        containerElement.appendChild(chip);
      }
    }
  }

  CastManager.CANONICAL_SHEETS_DIR = CANONICAL_SHEETS_DIR;
  CastManager.CANONICAL_CAST = CANONICAL_CAST;

  return CastManager;
});
