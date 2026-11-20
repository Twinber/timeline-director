/**
 * Timeline Director Suite — Project Cast Manager (`cast_manager.js`)
 * Milestone 3: Dynamic Cast Roster, Character Sheets, and Role Tags.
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
  function checkSheetFile(sheetPath, baseDir = '') {
    if (!sheetPath || typeof sheetPath !== 'string') return false;
    if (!fs || typeof fs.existsSync !== 'function') return false;

    try {
      if (fs.existsSync(sheetPath)) return true;
      const dir = baseDir || (CastManager && CastManager.DEFAULT_SHEETS_DIR) || '';
      if (dir && path) {
        const resolved = path.isAbsolute(sheetPath) ? sheetPath : path.resolve(dir, sheetPath);
        if (fs.existsSync(resolved)) return true;
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  class CastManager {
    /**
     * @param {object|null} initialCast Custom cast dictionary or null for empty cast.
     * @param {object|null} initialLibrary Optional shared library dictionary.
     */
    constructor(initialCast = null, initialLibrary = null) {
      this.cast = {};
      this.library = {};
      if (initialCast && typeof initialCast === 'object') {
        this.loadCast(initialCast);
      }
      if (initialLibrary && typeof initialLibrary === 'object') {
        this.loadLibrary(initialLibrary);
      }
    }

    /**
     * Loads the shared character library.
     * @param {object} libraryData
     */
    loadLibrary(libraryData = {}) {
      this.library = {};
      if (!libraryData || typeof libraryData !== 'object') return;
      Object.entries(libraryData).forEach(([name, data]) => {
        if (!data || typeof data !== 'object') return;
        this.library[name] = {
          id: (data.id || name).toLowerCase(),
          name: data.name || name,
          role: data.role || 'Personaje',
          tag: data.tag || 'REPARTO',
          color: normalizeHexColor(data.color),
          is_singer: Boolean(data.is_singer),
          character_sheet: data.character_sheet || '',
          native_sheet: data.native_sheet || '',
          avatar: data.avatar || ''
        };
      });
    }

    /**
     * Returns the shared library dictionary.
     * @returns {object}
     */
    getLibrary() {
      return { ...this.library };
    }

    /**
     * Returns an array of library characters.
     * @returns {Array<object>}
     */
    getLibraryList() {
      return Object.values(this.library);
    }

    /**
     * Retrieves a character from the shared library by name (case-insensitive).
     * @param {string} name
     * @returns {object|null}
     */
    getLibraryCharacter(name) {
      if (!name || typeof name !== 'string') return null;
      const lower = name.trim().toLowerCase();
      const matchKey = Object.keys(this.library).find(k => k.toLowerCase() === lower);
      return matchKey ? this.library[matchKey] : null;
    }

    /**
     * Saves or updates a character in the shared library.
     * @param {object} charData
     * @returns {object|null}
     */
    saveToLibrary(charData) {
      if (!charData || !charData.name) return null;
      const name = charData.name.trim();
      const entry = {
        id: (charData.id || name).toLowerCase(),
        name: name,
        role: charData.role || 'Personaje',
        tag: charData.tag || 'REPARTO',
        color: normalizeHexColor(charData.color),
        is_singer: Boolean(charData.is_singer),
        character_sheet: charData.character_sheet || '',
        native_sheet: charData.native_sheet || '',
        avatar: charData.avatar || ''
      };
      this.library[name] = entry;
      return entry;
    }

    /**
     * Imports a character from the shared library into the active project cast.
     * @param {string} name
     * @returns {object|null}
     */
    importFromLibrary(name) {
      const char = this.getLibraryCharacter(name);
      if (!char) return null;
      return this.addCharacter(char.name, { ...char });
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

      const isSinger = (data.is_singer !== undefined)
        ? Boolean(data.is_singer)
        : (data.sings !== undefined ? Boolean(data.sings) : false);

      const charObj = {
        id,
        name,
        role: data.role || 'Personaje',
        tag: defaultTag,
        color,
        is_singer: isSinger,
        character_sheet: data.character_sheet || '',
        native_sheet: data.native_sheet || '',
        avatar: data.avatar || ''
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

      if (data.is_singer !== undefined) {
        char.is_singer = Boolean(data.is_singer);
      }
      if (data.sings !== undefined) {
        char.is_singer = Boolean(data.sings);
      }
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
     * Deprecated: Voice stems are handled by the timeline Voces track.
     * @returns {object} Empty stems map.
     */
    getVoiceStems() {
      return {};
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

  CastManager.CANONICAL_SHEETS_DIR = '';
  CastManager.CANONICAL_CAST = {};
  CastManager.DEFAULT_SHEETS_DIR = '';

  return CastManager;
});
