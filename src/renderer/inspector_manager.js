/**
 * inspector_manager.js — Lateral Inspector & Form Controls Manager
 * Suite: Timeline Director («La Mesa de Dirección de la Lira»)
 *
 * Encapsulates the right lateral inspector panel:
 * - Inspector tab switching (Plano, Acción, Voces, Reparto)
 * - Shot details form & two-way data binding (title, prompts, notes, SMPTE in/out)
 * - Dual keyframe preview cards (T0 Start vs FLF2V End) and modal reviews
 * - Image lightbox modal for full-size inspection
 * - References gallery (attached concept art, character turnaround sheets)
 * - Voice track inspector (singer mapping, SMPTE boundaries, lyric editing)
 * - Cast manager (roster, character sheets, avatars, shared library import/export)
 */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.InspectorManager = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function toMediaUrl(filePath) {
    if (!filePath || typeof filePath !== 'string') return '';
    const trimmed = filePath.trim();
    if (!trimmed) return '';
    if (typeof window !== 'undefined') {
      if (typeof window.toMedia === 'function') {
        return window.toMedia(trimmed);
      }
      if (window.electronAPI && typeof window.electronAPI.toMediaUrl === 'function') {
        return window.electronAPI.toMediaUrl(trimmed);
      }
    }
    if (trimmed.startsWith('media-file://') || trimmed.startsWith('media://') || trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('file://') || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
      return trimmed;
    }
    const clean = trimmed.replace(/\\/g, '/');
    const pathWithSlash = clean.startsWith('/') ? clean : '/' + clean;
    return `media-file://${encodeURI(pathWithSlash)}`;
  }

  function extractCleanTitle(rawTitle, id) {
    if (typeof window !== 'undefined' && typeof window.extractCleanShotTitle === 'function') {
      return window.extractCleanShotTitle(rawTitle, id);
    }
    if (!rawTitle) return `Plano #${id}`;
    let title = rawTitle.trim();
    title = title.replace(/^#\d+\s*[-—–]?\s*/, '');
    title = title.replace(/^Plano\s+\d+\s*[-—–]?\s*/i, '');
    return title || `Plano #${id}`;
  }

  function formatSMPTE(seconds, fps = 24) {
    if (typeof window !== 'undefined' && typeof window.secondsToSMPTE === 'function') {
      return window.secondsToSMPTE(seconds, fps);
    }
    const sec = Math.max(0, Number(seconds) || 0);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = Math.floor(sec % 60);
    const f = Math.floor((sec % 1) * fps);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
  }

  function parseTime(str, fps = 24) {
    if (typeof window !== 'undefined' && typeof window.parseTimeToSeconds === 'function') {
      return window.parseTimeToSeconds(str, fps);
    }
    if (typeof str === 'number') return str;
    if (!str) return 0;
    const parts = String(str).trim().split(':');
    if (parts.length === 4) {
      const h = parseInt(parts[0], 10) || 0;
      const m = parseInt(parts[1], 10) || 0;
      const s = parseInt(parts[2], 10) || 0;
      const f = parseInt(parts[3], 10) || 0;
      return (h * 3600) + (m * 60) + s + (f / fps);
    }
    const num = parseFloat(str);
    return isNaN(num) ? 0 : num;
  }

  function escapeHtmlStr(str) {
    if (typeof window !== 'undefined' && typeof window.escapeHtml === 'function') {
      return window.escapeHtml(str);
    }
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  class InspectorManager {
    /**
     * @param {object} player - Reference to parent DualPlayerEngine
     */
    constructor(player) {
      this.player = player;
      this.pendingKeyframeCandidate = null;
      this.currentActiveCharModalTab = 'library';
      this._kfToastTimer = null;

      this.initElements();
      this.bindEvents();
    }

    /**
     * Cache all DOM elements
     */
    initElements() {
      if (typeof document === 'undefined') return;

      // Inspector Containers & Tabs
      this.sideInspector = document.getElementById('side-inspector');
      this.tabBtnShot = document.getElementById('tab-btn-shot');
      this.tabBtnAction = document.getElementById('tab-btn-action');
      this.tabBtnVoice = document.getElementById('tab-btn-voice');
      this.tabBtnCast = document.getElementById('tab-btn-cast');

      // Shot Details Elements (Tab Plano & Tab Acción)
      this.shotIdBadge = document.getElementById('shot-id-badge');
      this.shotTitleInput = document.getElementById('shot-title-input');
      this.actionShotIdBadge = document.getElementById('action-shot-id-badge');
      this.actionShotTitle = document.getElementById('action-shot-title');
      this.shotInDisplay = document.getElementById('shot-in-display');
      this.shotOutDisplay = document.getElementById('shot-out-display');

      // Keyframes Elements (Start T0 & End FLF2V)
      this.shotThumbImg = document.getElementById('shot-thumb-img');
      this.shotThumbPlaceholder = document.getElementById('shot-thumb-placeholder');
      this.shotThumbBox = document.getElementById('shot-thumbnail-box');
      this.btnEditStartImg = document.getElementById('btn-edit-start-img');
      this.btnRemoveStartImg = document.getElementById('btn-remove-start-img');
      this.btnRefineStartKf = document.getElementById('btn-refine-start-kf');
      this.btnRequestStartKf = document.getElementById('btn-request-start-kf');

      this.shotEndThumbImg = document.getElementById('shot-end-thumb-img');
      this.shotEndThumbPlaceholder = document.getElementById('shot-end-thumb-placeholder');
      this.shotEndThumbBox = document.getElementById('shot-end-thumbnail-box');
      this.btnEditEndImg = document.getElementById('btn-edit-end-img');
      this.btnRemoveEndImg = document.getElementById('btn-remove-end-img');
      this.btnRefineEndKf = document.getElementById('btn-refine-end-kf');
      this.btnRequestEndKf = document.getElementById('btn-request-end-kf');

      this.shotPromptInput = document.getElementById('shot-prompt-input');
      this.shotPromptStartInput = document.getElementById('shot-prompt-start-input');
      this.shotPromptEndInput = document.getElementById('shot-prompt-end-input');
      this.checkHasSinging = document.getElementById('check-has-singing');
      this.marginPrerollVal = document.getElementById('margin-preroll-val');
      this.marginPostrollVal = document.getElementById('margin-postroll-val');
      this.marginPaddedRange = document.getElementById('margin-padded-range');
      this.shotDirectorNotesInput = document.getElementById('shot-director-notes-input');
      this.shotNotesSavedBadge = document.getElementById('shot-notes-saved-badge');

      // Voice Inspector Elements (Tab Voces)
      this.voxBadge = document.getElementById('vox-badge');
      this.voxTimeRange = document.getElementById('vox-time-range');
      this.voxSingerSelect = document.getElementById('voice-singer-select');
      this.voxColorDot = document.getElementById('vox-color-dot');
      this.voxTextInput = document.getElementById('voice-text-input');
      this.voxInDisplay = document.getElementById('vox-in-display');
      this.voxOutDisplay = document.getElementById('vox-out-display');
      this.btnVoxAdd = document.getElementById('btn-vox-add');
      this.btnVoxSplit = document.getElementById('btn-vox-split');
      this.btnVoxDelete = document.getElementById('btn-vox-delete');
      this.btnAddVoice = document.getElementById('btn-add-voice');

      // Reference Gallery Elements (Tab Acción / Plano)
      this.referenceCountBadge = document.getElementById('reference-count-badge');
      this.referenceGallery = document.getElementById('reference-gallery');
      this.btnAddRefFile = document.getElementById('btn-add-ref-file');
      this.btnAddRef = document.getElementById('btn-add-ref');
      this.castQuickAddGroup = document.getElementById('cast-quick-add-group');

      // Cast Manager Elements (Tab Reparto)
      this.castRoster = document.getElementById('cast-roster');
      this.castCountBadge = document.getElementById('cast-count-badge');
      this.btnAddChar = document.getElementById('btn-add-character');
      this.modalCharacter = document.getElementById('character-modal');
      this.tabBtnCharLib = document.getElementById('tab-btn-char-library');
      this.tabBtnCharCustom = document.getElementById('tab-btn-char-custom');
      this.paneCharLib = document.getElementById('char-pane-library');
      this.paneCharCustom = document.getElementById('char-pane-custom');
      this.btnSwitchToCustomChar = document.getElementById('btn-switch-to-custom-char');
      this.btnCloseCharModal = document.getElementById('btn-close-char-modal');
      this.btnCancelCharModal = document.getElementById('btn-cancel-char-modal');
      this.charLibraryGrid = document.getElementById('char-library-grid');
      this.btnSaveChar = document.getElementById('btn-save-char');

      // Character Form Inputs
      this.charOrigId = document.getElementById('char-orig-id');
      this.charNameInput = document.getElementById('char-name-input');
      this.charTagInput = document.getElementById('char-tag-input');
      this.charRoleInput = document.getElementById('char-role-input');
      this.charColorInput = document.getElementById('char-color-input');
      this.charSheetInput = document.getElementById('char-sheet-input');
      this.charAvatarInput = document.getElementById('char-avatar-input');
      this.charSingerInput = document.getElementById('char-singer-input');
      this.charSaveToLibraryInput = document.getElementById('char-save-to-library-input');
      this.charSheetPreviewImg = document.getElementById('char-sheet-preview-img');
      this.charSheetPlaceholder = document.getElementById('char-sheet-placeholder');
      this.charAvatarPreviewImg = document.getElementById('char-avatar-preview-img');
      this.charAvatarPlaceholder = document.getElementById('char-avatar-placeholder');
      this.btnBrowseSheet = document.getElementById('btn-browse-sheet');
      this.btnClearSheet = document.getElementById('btn-clear-sheet');
      this.btnBrowseAvatar = document.getElementById('btn-browse-avatar');
      this.btnClearAvatar = document.getElementById('btn-clear-avatar');
      this.charSheetPreviewBox = document.getElementById('char-sheet-preview-box');
      this.charAvatarPreviewBox = document.getElementById('char-avatar-preview-box');

      // Lightbox Modal for Full Image Preview
      this.imagePreviewModal = document.getElementById('image-preview-modal');
      this.modalPreviewImg = document.getElementById('modal-preview-img');
      this.modalImageTitle = document.getElementById('modal-image-title');
      this.modalImagePath = document.getElementById('modal-image-path');
      this.btnCloseImageModal = document.getElementById('btn-close-modal');

      // Keyframe Review & Comparison Modal
      this.keyframeReviewModal = document.getElementById('keyframe-review-modal');
      this.reviewModalTitle = document.getElementById('review-modal-title');
      this.reviewOrigImg = document.getElementById('review-orig-img');
      this.reviewOrigPath = document.getElementById('review-orig-path');
      this.reviewCandImg = document.getElementById('review-cand-img');
      this.reviewCandPath = document.getElementById('review-cand-path');
      this.reviewPromptText = document.getElementById('review-prompt-text');
      this.btnCloseReviewModal = document.getElementById('btn-close-review-modal');
      this.btnAcceptKeyframe = document.getElementById('btn-accept-keyframe');
      this.btnRejectKeyframe = document.getElementById('btn-reject-keyframe');
      this.reviewOrigFrame = document.getElementById('review-orig-frame');
      this.reviewCandFrame = document.getElementById('review-cand-frame');

      // Toast Notifications
      this.kfQueueToast = document.getElementById('kf-queue-toast');
    }

    /**
     * Returns the currently active shot or the shot under the playhead
     */
    getActiveTargetShot() {
      return this.player.currentShot || (typeof this.player.getShotAtTime === 'function' ? this.player.getShotAtTime(this.player.currentTime) : null);
    }

    /**
     * Bind all event listeners for inspector controls
     */
    bindEvents() {
      if (typeof document === 'undefined') return;

      // 1. Tab Navigation
      const tabButtons = document.querySelectorAll('.tab-btn');
      tabButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
          this.switchInspectorTab(btn.dataset.tab);
          if (btn.dataset.tab === 'tab-cast') {
            this.renderCastInspector();
          } else if (btn.dataset.tab === 'tab-voice') {
            this.refreshVoiceInspector();
          }
        });
      });

      // 2. Shot Inputs Binding
      const attachHistoryInputBinding = (inputElem, label) => {
        if (!inputElem) return;
        let valOnFocus = '';
        inputElem.addEventListener('focus', () => {
          valOnFocus = inputElem.value;
        });
        inputElem.addEventListener('change', () => {
          if (inputElem.value !== valOnFocus) {
            this.player.pushHistory(`Editar ${label}`);
            valOnFocus = inputElem.value;
          }
        });
      };

      attachHistoryInputBinding(this.shotTitleInput, 'título');
      attachHistoryInputBinding(this.shotPromptInput, 'prompt de plano');
      attachHistoryInputBinding(this.shotPromptStartInput, 'prompt de inicio');
      attachHistoryInputBinding(this.shotPromptEndInput, 'prompt de fin');

      // Shot Title Input
      if (this.shotTitleInput) {
        this.shotTitleInput.addEventListener('input', () => {
          const activeShot = this.getActiveTargetShot();
          if (activeShot) {
            const val = this.shotTitleInput.value.trim();
            activeShot.title = val;
            activeShot.name = val;
            if (this.player.shotOverlayTitle) {
              this.player.shotOverlayTitle.textContent = val || 'Sin Título';
            }
            if (this.actionShotTitle) {
              this.actionShotTitle.textContent = val || 'Sin Título';
            }
            if (window.timelineEngine) {
              const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
              if (s) {
                s.title = val;
                s.name = val;
                if (window.timelineEngine.timelineMode === 'takes') {
                  window.timelineEngine.renderTrackTakes();
                } else {
                  window.timelineEngine.renderTrackShots();
                }
              }
            }
            this.player.setDirty(true);
          }
        });
      }

      // Shot Prompt Input
      if (this.shotPromptInput) {
        this.shotPromptInput.addEventListener('input', () => {
          const activeShot = this.getActiveTargetShot();
          if (activeShot) {
            activeShot.prompt = this.shotPromptInput.value;
            if (window.timelineEngine) {
              const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
              if (s) s.prompt = this.shotPromptInput.value;
            }
            this.player.setDirty(true);
          }
        });
      }

      // Shot Prompt Start Input
      if (this.shotPromptStartInput) {
        this.shotPromptStartInput.addEventListener('input', () => {
          const activeShot = this.getActiveTargetShot();
          if (activeShot) {
            activeShot.prompt_start = this.shotPromptStartInput.value;
            if (window.timelineEngine) {
              const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
              if (s) s.prompt_start = this.shotPromptStartInput.value;
            }
            this.player.setDirty(true);
          }
        });
      }

      // Shot Prompt End Input
      if (this.shotPromptEndInput) {
        this.shotPromptEndInput.addEventListener('input', () => {
          const activeShot = this.getActiveTargetShot();
          if (activeShot) {
            activeShot.prompt_end = this.shotPromptEndInput.value;
            if (window.timelineEngine) {
              const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
              if (s) s.prompt_end = this.shotPromptEndInput.value;
            }
            this.player.setDirty(true);
          }
        });
      }

      // Shot Director Notes Input
      if (this.shotDirectorNotesInput) {
        this.shotDirectorNotesInput.addEventListener('input', () => {
          const activeShot = this.getActiveTargetShot();
          if (activeShot) {
            activeShot.director_notes = this.shotDirectorNotesInput.value;
            this.player.setDirty(true);
            if (this.player.takesManager && this.player.takesManager.popoverNotesTextarea && document.activeElement !== this.player.takesManager.popoverNotesTextarea) {
              this.player.takesManager.popoverNotesTextarea.value = activeShot.director_notes;
            }
            if (this.player.takesManager && this.player.takesManager.compNoteIndicatorDot) {
              const hasNote = activeShot.director_notes && activeShot.director_notes.trim().length > 0;
              this.player.takesManager.compNoteIndicatorDot.style.display = hasNote ? 'inline' : 'none';
            }
          }
        });

        this.shotDirectorNotesInput.addEventListener('change', async () => {
          const activeShot = this.getActiveTargetShot();
          if (activeShot) {
            this.player.pushHistory(`Editar nota del director en plano #${activeShot.id}`);
            activeShot.director_notes = this.shotDirectorNotesInput.value;
            this.player.setDirty(true);
            if (typeof this.player.saveProject === 'function') {
              await this.player.saveProject();
            }
            if (this.shotNotesSavedBadge) {
              this.shotNotesSavedBadge.style.display = 'inline';
              setTimeout(() => {
                if (this.shotNotesSavedBadge) this.shotNotesSavedBadge.style.display = 'none';
              }, 1500);
            }
          }
        });
      }

      // Has Singing Checkbox
      if (this.checkHasSinging) {
        this.checkHasSinging.addEventListener('change', () => {
          const activeShot = this.getActiveTargetShot();
          if (activeShot) {
            activeShot.has_singing = this.checkHasSinging.checked;
            if (window.timelineEngine) {
              const s = window.timelineEngine.shots.find(sh => sh.id === activeShot.id);
              if (s) s.has_singing = activeShot.has_singing;
            }
            this.updateActiveShot(activeShot);
            this.player.setDirty(true);
            this.player.broadcastState();
          }
        });
      }

      // SMPTE In Display Edit
      if (this.shotInDisplay && this.shotInDisplay.tagName === 'INPUT') {
        let inValOnFocus = '';
        let inHistoryPushed = false;

        this.shotInDisplay.addEventListener('focus', () => {
          inValOnFocus = this.shotInDisplay.value;
          inHistoryPushed = false;
          this.shotInDisplay.select();
        });

        const commitIn = () => {
          const activeShot = this.getActiveTargetShot();
          if (!activeShot) return;
          const parsed = parseTime(this.shotInDisplay.value, this.player.fps);
          if (Math.abs(parsed - activeShot.start_time) > 0.0001) {
            if (!inHistoryPushed) {
              this.player.pushHistory(`Ajustar Punto IN Plano #${activeShot.id}`);
              inHistoryPushed = true;
            }
            this.player.applyShotInPoint(activeShot.id, parsed, false);
          }
          this.shotInDisplay.value = formatSMPTE(activeShot.start_time, this.player.fps);
        };

        this.shotInDisplay.addEventListener('change', commitIn);
        this.shotInDisplay.addEventListener('blur', () => {
          commitIn();
          inHistoryPushed = false;
        });

        this.shotInDisplay.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitIn();
            this.shotInDisplay.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            const activeShot = this.getActiveTargetShot();
            if (activeShot) {
              this.shotInDisplay.value = inValOnFocus || formatSMPTE(activeShot.start_time, this.player.fps);
            }
            this.shotInDisplay.blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const activeShot = this.getActiveTargetShot();
            if (!activeShot) return;
            const step = e.shiftKey ? 1.0 : (1.0 / this.player.fps);
            const delta = e.key === 'ArrowUp' ? step : -step;
            const currentSecs = parseTime(this.shotInDisplay.value, this.player.fps);
            if (!inHistoryPushed) {
              this.player.pushHistory(`Ajustar Punto IN Plano #${activeShot.id}`);
              inHistoryPushed = true;
            }
            this.player.applyShotInPoint(activeShot.id, currentSecs + delta, false);
            this.shotInDisplay.value = formatSMPTE(activeShot.start_time, this.player.fps);
            this.shotInDisplay.select();
          }
        });

        this.shotInDisplay.addEventListener('wheel', (e) => {
          if (document.activeElement === this.shotInDisplay) {
            e.preventDefault();
            const activeShot = this.getActiveTargetShot();
            if (!activeShot) return;
            const step = e.shiftKey ? 1.0 : (1.0 / this.player.fps);
            const delta = e.deltaY < 0 ? step : -step;
            const currentSecs = parseTime(this.shotInDisplay.value, this.player.fps);
            if (!inHistoryPushed) {
              this.player.pushHistory(`Ajustar Punto IN Plano #${activeShot.id}`);
              inHistoryPushed = true;
            }
            this.player.applyShotInPoint(activeShot.id, currentSecs + delta, false);
            this.shotInDisplay.value = formatSMPTE(activeShot.start_time, this.player.fps);
          }
        }, { passive: false });
      }

      // SMPTE Out Display Edit
      if (this.shotOutDisplay && this.shotOutDisplay.tagName === 'INPUT') {
        let outValOnFocus = '';
        let outHistoryPushed = false;

        this.shotOutDisplay.addEventListener('focus', () => {
          outValOnFocus = this.shotOutDisplay.value;
          outHistoryPushed = false;
          this.shotOutDisplay.select();
        });

        const commitOut = () => {
          const activeShot = this.getActiveTargetShot();
          if (!activeShot) return;
          const parsed = parseTime(this.shotOutDisplay.value, this.player.fps);
          if (Math.abs(parsed - activeShot.end_time) > 0.0001) {
            if (!outHistoryPushed) {
              this.player.pushHistory(`Ajustar Punto OUT Plano #${activeShot.id}`);
              outHistoryPushed = true;
            }
            this.player.applyShotOutPoint(activeShot.id, parsed, false);
          }
          this.shotOutDisplay.value = formatSMPTE(activeShot.end_time, this.player.fps);
        };

        this.shotOutDisplay.addEventListener('change', commitOut);
        this.shotOutDisplay.addEventListener('blur', () => {
          commitOut();
          outHistoryPushed = false;
        });

        this.shotOutDisplay.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commitOut();
            this.shotOutDisplay.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            const activeShot = this.getActiveTargetShot();
            if (activeShot) {
              this.shotOutDisplay.value = outValOnFocus || formatSMPTE(activeShot.end_time, this.player.fps);
            }
            this.shotOutDisplay.blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const activeShot = this.getActiveTargetShot();
            if (!activeShot) return;
            const step = e.shiftKey ? 1.0 : (1.0 / this.player.fps);
            const delta = e.key === 'ArrowUp' ? step : -step;
            const currentSecs = parseTime(this.shotOutDisplay.value, this.player.fps);
            if (!outHistoryPushed) {
              this.player.pushHistory(`Ajustar Punto OUT Plano #${activeShot.id}`);
              outHistoryPushed = true;
            }
            this.player.applyShotOutPoint(activeShot.id, currentSecs + delta, false);
            this.shotOutDisplay.value = formatSMPTE(activeShot.end_time, this.player.fps);
            this.shotOutDisplay.select();
          }
        });

        this.shotOutDisplay.addEventListener('wheel', (e) => {
          if (document.activeElement === this.shotOutDisplay) {
            e.preventDefault();
            const activeShot = this.getActiveTargetShot();
            if (!activeShot) return;
            const step = e.shiftKey ? 1.0 : (1.0 / this.player.fps);
            const delta = e.deltaY < 0 ? step : -step;
            const currentSecs = parseTime(this.shotOutDisplay.value, this.player.fps);
            if (!outHistoryPushed) {
              this.player.pushHistory(`Ajustar Punto OUT Plano #${activeShot.id}`);
              outHistoryPushed = true;
            }
            this.player.applyShotOutPoint(activeShot.id, currentSecs + delta, false);
            this.shotOutDisplay.value = formatSMPTE(activeShot.end_time, this.player.fps);
          }
        }, { passive: false });
      }

      // Add Blank Shot Buttons
      const btnAddShot = document.getElementById('btn-add-shot');
      if (btnAddShot) {
        btnAddShot.addEventListener('click', () => {
          if (typeof this.player.addBlankShot === 'function') this.player.addBlankShot();
        });
      }
      const btnAddShotMini = document.getElementById('btn-add-shot-mini');
      if (btnAddShotMini) {
        btnAddShotMini.addEventListener('click', (e) => {
          e.stopPropagation();
          if (typeof this.player.addBlankShot === 'function') this.player.addBlankShot();
        });
      }

      // Start Keyframe Actions
      if (this.btnEditStartImg) {
        this.btnEditStartImg.addEventListener('click', async () => {
          const active = this.getActiveTargetShot();
          if (!active) return;
          if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
            const res = await window.electronAPI.openImageDialog();
            if (res && !res.canceled && res.filePath) {
              this.player.setShotImage(active.id, res.filePath);
            }
          }
        });
      }

      if (this.btnRemoveStartImg) {
        this.btnRemoveStartImg.addEventListener('click', (e) => {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          const active = this.getActiveTargetShot();
          if (!active) return;
          this.player.setShotImage(active.id, null);
        });
      }

      if (this.shotThumbBox) {
        this.shotThumbBox.addEventListener('click', async (e) => {
          if (e.target && e.target.closest && e.target.closest('.btn-kf-action')) return;
          const active = this.getActiveTargetShot();
          if (!active) return;
          if (active.image_path) {
            this.openImagePreviewModal(active.image_path, `${active.title} — Imagen Inicio`);
          } else if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
            const res = await window.electronAPI.openImageDialog();
            if (res && !res.canceled && res.filePath) {
              this.player.setShotImage(active.id, res.filePath);
            }
          }
        });
      }

      // End Keyframe Actions
      if (this.btnEditEndImg) {
        this.btnEditEndImg.addEventListener('click', async () => {
          const active = this.getActiveTargetShot();
          if (!active) return;
          if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
            const res = await window.electronAPI.openImageDialog();
            if (res && !res.canceled && res.filePath) {
              this.player.setShotEndImage(active.id, res.filePath);
            }
          }
        });
      }

      if (this.btnRemoveEndImg) {
        this.btnRemoveEndImg.addEventListener('click', (e) => {
          if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
          const active = this.getActiveTargetShot();
          if (!active) return;
          this.player.setShotEndImage(active.id, null);
        });
      }

      if (this.shotEndThumbBox) {
        this.shotEndThumbBox.addEventListener('click', async (e) => {
          if (e.target && e.target.closest && e.target.closest('.btn-kf-action')) return;
          const active = this.getActiveTargetShot();
          if (!active) return;
          if (active.end_image_path) {
            this.openImagePreviewModal(active.end_image_path, `${active.title} — Imagen Fin`);
          } else if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
            const res = await window.electronAPI.openImageDialog();
            if (res && !res.canceled && res.filePath) {
              this.player.setShotEndImage(active.id, res.filePath);
            }
          }
        });
      }

      // Reference Gallery Add Image Buttons
      const handleAddImage = async () => {
        const activeShot = this.getActiveTargetShot();
        if (!activeShot) return;
        activeShot.reference_images = Array.isArray(activeShot.reference_images) ? activeShot.reference_images : [];

        if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
          const res = await window.electronAPI.openImageDialog();
          if (res && !res.canceled && res.filePath) {
            if (!activeShot.reference_images.includes(res.filePath)) {
              activeShot.reference_images.push(res.filePath);
              this.player.setDirty(true);
              this.renderReferenceImages(activeShot);
              this.player.broadcastState();
            }
          }
        }
      };
      if (this.btnAddRefFile) this.btnAddRefFile.addEventListener('click', handleAddImage);
      if (this.btnAddRef) this.btnAddRef.addEventListener('click', handleAddImage);

      // Lightbox Modal Close Events
      if (this.btnCloseImageModal) {
        this.btnCloseImageModal.addEventListener('click', () => this.closeImagePreviewModal());
      }
      if (this.imagePreviewModal) {
        this.imagePreviewModal.addEventListener('click', (e) => {
          if (e.target === this.imagePreviewModal) this.closeImagePreviewModal();
        });
      }

      // Keyframe Review Modal Events
      if (this.btnCloseReviewModal) {
        this.btnCloseReviewModal.addEventListener('click', () => this.closeKeyframeReviewModal());
      }
      if (this.btnAcceptKeyframe) {
        this.btnAcceptKeyframe.addEventListener('click', () => this.acceptKeyframeCandidate());
      }
      if (this.btnRejectKeyframe) {
        this.btnRejectKeyframe.addEventListener('click', () => this.rejectKeyframeCandidate());
      }
      if (this.keyframeReviewModal) {
        this.keyframeReviewModal.addEventListener('click', (e) => {
          if (e.target === this.keyframeReviewModal) this.closeKeyframeReviewModal();
        });
      }
      if (this.reviewOrigFrame) {
        this.reviewOrigFrame.addEventListener('click', () => {
          if (this.pendingKeyframeCandidate) {
            const path = this.pendingKeyframeCandidate.original_image_path || (this.pendingKeyframeCandidate.target === 'start' ? this.player.currentShot?.image_path : this.player.currentShot?.end_image_path);
            if (path) this.openImagePreviewModal(path, 'Imagen Actual (Original)');
          }
        });
      }
      if (this.reviewCandFrame) {
        this.reviewCandFrame.addEventListener('click', () => {
          if (this.pendingKeyframeCandidate && this.pendingKeyframeCandidate.candidate_image_path) {
            this.openImagePreviewModal(this.pendingKeyframeCandidate.candidate_image_path, 'Propuesta de Mejora (Nova)');
          }
        });
      }

      // Voice Inspector Form Events
      if (this.voxSingerSelect) {
        this.voxSingerSelect.addEventListener('change', () => {
          if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
            const newSinger = this.voxSingerSelect.value;
            this.player.pushHistory('Cambiar Cantante');
            window.timelineEngine.updateVoiceSinger(window.timelineEngine.selectedVoiceIndex, newSinger);
            this.player.setDirty(true);
            this.player.updateLyricsOverlay(this.player.currentTime);
          }
        });
      }

      if (this.voxInDisplay) {
        this.voxInDisplay.addEventListener('change', () => {
          if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
            const idx = window.timelineEngine.selectedVoiceIndex;
            const sub = window.timelineEngine.subtitles[idx];
            if (!sub) return;
            const val = this.voxInDisplay.value.trim();
            let sec = parseFloat(val);
            if (isNaN(sec) || val.includes(':')) {
              sec = parseTime(val, this.player.fps);
            }
            if (!isNaN(sec)) {
              sec = Math.max(0, Math.min((typeof sub.end_time === 'number' ? sub.end_time : sub.start_time + 1) - 0.1, sec));
              this.player.pushHistory('Modificar Punto In de Voz');
              sub.start_time = Number(sec.toFixed(2));
              window.timelineEngine.renderTrackSubtitles();
              window.timelineEngine._emitVoiceChange();
              this.updateVoiceInspector(sub, idx);
            }
          }
        });
      }

      if (this.voxOutDisplay) {
        this.voxOutDisplay.addEventListener('change', () => {
          if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
            const idx = window.timelineEngine.selectedVoiceIndex;
            const sub = window.timelineEngine.subtitles[idx];
            if (!sub) return;
            const val = this.voxOutDisplay.value.trim();
            let sec = parseFloat(val);
            if (isNaN(sec) || val.includes(':')) {
              sec = parseTime(val, this.player.fps);
            }
            if (!isNaN(sec)) {
              sec = Math.max((typeof sub.start_time === 'number' ? sub.start_time : 0.0) + 0.1, Math.min(this.player.totalDuration, sec));
              this.player.pushHistory('Modificar Punto Out de Voz');
              sub.end_time = Number(sec.toFixed(2));
              window.timelineEngine.renderTrackSubtitles();
              window.timelineEngine._emitVoiceChange();
              this.updateVoiceInspector(sub, idx);
            }
          }
        });
      }

      if (this.voxTextInput) {
        this.voxTextInput.addEventListener('input', () => {
          if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
            const newText = this.voxTextInput.value;
            window.timelineEngine.updateVoiceText(window.timelineEngine.selectedVoiceIndex, newText);
            this.player.setDirty(true);
            this.player.updateLyricsOverlay(this.player.currentTime);
          }
        });
      }

      if (this.btnVoxAdd) {
        this.btnVoxAdd.addEventListener('click', () => {
          if (typeof this.player.addVoiceSegment === 'function') this.player.addVoiceSegment();
        });
      }
      if (this.btnAddVoice) {
        this.btnAddVoice.addEventListener('click', () => {
          if (typeof this.player.addVoiceSegment === 'function') this.player.addVoiceSegment();
        });
      }
      if (this.btnVoxSplit) {
        this.btnVoxSplit.addEventListener('click', () => {
          if (typeof this.player.splitVoiceAtCurrentTime === 'function') this.player.splitVoiceAtCurrentTime();
        });
      }
      if (this.btnVoxDelete) {
        this.btnVoxDelete.addEventListener('click', () => {
          if (window.timelineEngine && window.timelineEngine.selectedVoiceIndex >= 0) {
            this.player.pushHistory('Eliminar Tramo Vocal');
            const deleted = window.timelineEngine.deleteVoiceSegment(window.timelineEngine.selectedVoiceIndex);
            if (deleted) {
              this.player.setDirty(true);
              this.updateVoiceInspector(null, -1);
              this.player.updateLyricsOverlay(this.player.currentTime);
            }
          }
        });
      }

      // Cast Events
      this.bindCastEvents();
    }

    /**
     * Switch tab in inspector (tab-shot, tab-action, tab-voice, tab-cast)
     */
    switchInspectorTab(tabId) {
      if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
      const tabButtons = document.querySelectorAll('.tab-btn');
      const tabPanes = document.querySelectorAll('.tab-pane');
      tabButtons.forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
      });
      tabPanes.forEach((pane) => {
        pane.classList.toggle('active', pane.id === tabId);
      });
    }

    /**
     * Update inspector displays with data from the active shot
     */
    updateActiveShot(shot) {
      if (!shot) return;
      this.player.currentShot = shot;

      // Automatic number badge in Inspector
      if (this.shotIdBadge) {
        this.shotIdBadge.textContent = `#${String(shot.id).padStart(2, '0')}`;
      }
      if (this.actionShotIdBadge) {
        this.actionShotIdBadge.textContent = `#${String(shot.id).padStart(2, '0')}`;
      }

      const cleanTitle = extractCleanTitle(shot.title || shot.name, shot.id);

      if (this.actionShotTitle) {
        this.actionShotTitle.textContent = cleanTitle || 'Sin Título';
      }

      // Stage HUD Banner: real shot numbering `#XX` and dynamic score section
      if (this.player.shotOverlayId) {
        this.player.shotOverlayId.textContent = `#${String(shot.id).padStart(2, '0')}`;
      }
      if (this.player.shotOverlayTitle) {
        this.player.shotOverlayTitle.textContent = cleanTitle || 'Sin Título';
      }
      if (typeof this.player.updateHUDScoreSection === 'function') {
        this.player.updateHUDScoreSection(this.player.currentTime);
      }

      // Remove legacy singer badge reference if present
      if (this.player.shotOverlaySinger && typeof this.player.shotOverlaySinger.remove === 'function') {
        this.player.shotOverlaySinger.remove();
        this.player.shotOverlaySinger = null;
      }

      // Inspector Tab: Shot Details
      if (this.shotTitleInput && document.activeElement !== this.shotTitleInput) {
        this.shotTitleInput.value = cleanTitle;
      }
      if (this.shotPromptInput && document.activeElement !== this.shotPromptInput) {
        this.shotPromptInput.value = shot.prompt || '';
      }
      if (this.shotPromptStartInput && document.activeElement !== this.shotPromptStartInput) {
        this.shotPromptStartInput.value = shot.prompt_start || '';
      }
      if (this.shotPromptEndInput && document.activeElement !== this.shotPromptEndInput) {
        this.shotPromptEndInput.value = shot.prompt_end || '';
      }
      if (this.shotDirectorNotesInput && document.activeElement !== this.shotDirectorNotesInput) {
        this.shotDirectorNotesInput.value = shot.director_notes || '';
      }
      if (this.shotInDisplay) {
        const smpteIn = formatSMPTE(shot.start_time, this.player.fps);
        if (this.shotInDisplay.tagName === 'INPUT') {
          if (document.activeElement !== this.shotInDisplay) {
            this.shotInDisplay.value = smpteIn;
          }
        } else {
          this.shotInDisplay.textContent = smpteIn;
        }
      }
      if (this.shotOutDisplay) {
        const smpteOut = formatSMPTE(shot.end_time, this.player.fps);
        if (this.shotOutDisplay.tagName === 'INPUT') {
          if (document.activeElement !== this.shotOutDisplay) {
            this.shotOutDisplay.value = smpteOut;
          }
        } else {
          this.shotOutDisplay.textContent = smpteOut;
        }
      }

      // Keyframe Start Image
      if (this.shotThumbImg && this.shotThumbPlaceholder) {
        if (shot.image_path) {
          const bust = (shot.image_path.includes('?') ? '&' : '?') + 't=' + Date.now();
          this.shotThumbImg.src = toMediaUrl(shot.image_path) + bust;
          this.shotThumbImg.style.display = 'block';
          this.shotThumbPlaceholder.style.display = 'none';
          if (this.btnRemoveStartImg) this.btnRemoveStartImg.style.display = 'inline-block';
        } else {
          this.shotThumbImg.style.display = 'none';
          this.shotThumbPlaceholder.style.display = 'flex';
          if (this.btnRemoveStartImg) this.btnRemoveStartImg.style.display = 'none';
        }
      }

      // Keyframe End Image (FLF2V)
      if (this.shotEndThumbImg && this.shotEndThumbPlaceholder) {
        if (shot.end_image_path) {
          const bust = (shot.end_image_path.includes('?') ? '&' : '?') + 't=' + Date.now();
          this.shotEndThumbImg.src = toMediaUrl(shot.end_image_path) + bust;
          this.shotEndThumbImg.style.display = 'block';
          this.shotEndThumbPlaceholder.style.display = 'none';
          if (this.btnRemoveEndImg) this.btnRemoveEndImg.style.display = 'inline-block';
        } else {
          this.shotEndThumbImg.style.display = 'none';
          this.shotEndThumbPlaceholder.style.display = 'flex';
          if (this.btnRemoveEndImg) this.btnRemoveEndImg.style.display = 'none';
        }
      }

      // Refinement vs New Buttons Adaptive Visibility & Text
      const hasStartImg = Boolean(shot.image_path);
      if (this.btnRefineStartKf) {
        this.btnRefineStartKf.style.display = hasStartImg ? 'inline-flex' : 'none';
        this.btnRefineStartKf.innerHTML = '✨ Mejorar';
        this.btnRefineStartKf.title = 'Pedir mejora/corrección sobre la imagen actual (A/B)';
      }
      if (this.btnRequestStartKf) {
        this.btnRequestStartKf.innerHTML = hasStartImg ? '↻ Nueva' : '⚡ Generar';
        this.btnRequestStartKf.title = hasStartImg ? 'Generar nueva imagen desde cero (sin base)' : 'Pedir keyframe de inicio';
        if (hasStartImg) {
          this.btnRequestStartKf.classList.add('is-secondary');
        } else {
          this.btnRequestStartKf.classList.remove('is-secondary');
        }
      }

      const hasEndImg = Boolean(shot.end_image_path);
      if (this.btnRefineEndKf) {
        this.btnRefineEndKf.style.display = hasEndImg ? 'inline-flex' : 'none';
        this.btnRefineEndKf.innerHTML = '✨ Mejorar';
        this.btnRefineEndKf.title = 'Pedir mejora/corrección sobre la imagen actual (A/B)';
      }
      if (this.btnRequestEndKf) {
        this.btnRequestEndKf.innerHTML = hasEndImg ? '↻ Nueva' : '⚡ Generar';
        this.btnRequestEndKf.title = hasEndImg ? 'Generar nueva imagen desde cero (sin base)' : 'Pedir keyframe de fin';
        if (hasEndImg) {
          this.btnRequestEndKf.classList.add('is-secondary');
        } else {
          this.btnRequestEndKf.classList.remove('is-secondary');
        }
      }

      // Render Reference Images Gallery
      this.renderReferenceImages(shot);
      if (this.player.takesManager) {
        this.player.takesManager.updateValidateShotButtons(shot);
        this.player.takesManager.updateTakeSelector(shot);
      } else if (typeof this.player.updateValidateShotButtons === 'function') {
        this.player.updateValidateShotButtons(shot);
        this.player.updateTakeSelector(shot);
      }

      const isShotLocked = Boolean(shot.director_status === 'approved' || shot.is_locked);
      if (this.btnRefineStartKf) this.btnRefineStartKf.disabled = isShotLocked;
      if (this.btnRequestStartKf) this.btnRequestStartKf.disabled = isShotLocked;
      if (this.btnRefineEndKf) this.btnRefineEndKf.disabled = isShotLocked;
      if (this.btnRequestEndKf) this.btnRequestEndKf.disabled = isShotLocked;

      // Highlight active block on timeline
      if (this.player.laneShotsContent && typeof this.player.laneShotsContent.querySelectorAll === 'function') {
        const activeBlocks = this.player.laneShotsContent.querySelectorAll('.shot-block');
        activeBlocks.forEach((block) => {
          const bId = Number(block.dataset ? block.dataset.shotId : (block.getAttribute && block.getAttribute('data-shot-id')));
          if (bId === shot.id) {
            block.classList.add('active');
          } else {
            block.classList.remove('active');
          }
        });
      }

      // Sync composition side-by-side view if in composition mode
      if (this.player.workspaceMode === 'composition') {
        if (this.player.takesManager && typeof this.player.takesManager.syncCompositionView === 'function') {
          this.player.takesManager.syncCompositionView(this.player.currentTime);
        } else if (typeof this.player.syncCompositionView === 'function') {
          this.player.syncCompositionView(this.player.currentTime);
        }
      }
    }

    /**
     * Update the voice inspector pane
     */
    updateVoiceInspector(seg, idx) {
      if (typeof document === 'undefined') return;
      if (!seg || idx === undefined || idx < 0) {
        if (this.voxBadge) {
          this.voxBadge.textContent = 'INSTRUMENTAL';
          this.voxBadge.style.backgroundColor = '#1e293b';
          this.voxBadge.style.color = '#94a3b8';
        }
        if (this.voxTimeRange) this.voxTimeRange.textContent = '--:--:--:-- - --:--:--:--';
        if (this.voxInDisplay && document.activeElement !== this.voxInDisplay) this.voxInDisplay.value = '--:--:--:--';
        if (this.voxOutDisplay && document.activeElement !== this.voxOutDisplay) this.voxOutDisplay.value = '--:--:--:--';
        if (this.voxTextInput && document.activeElement !== this.voxTextInput) {
          this.voxTextInput.value = '';
        }
        if (this.voxColorDot) {
          this.voxColorDot.style.backgroundColor = '#475569';
          this.voxColorDot.style.boxShadow = 'none';
        }
        if (this.btnVoxSplit) this.btnVoxSplit.disabled = true;
        if (this.btnVoxDelete) this.btnVoxDelete.disabled = true;
        return;
      }

      if (this.btnVoxSplit) this.btnVoxSplit.disabled = false;
      if (this.btnVoxDelete) this.btnVoxDelete.disabled = false;

      const singerName = seg.singer || seg.style || 'Voz';
      let charColor = '#64748b';
      if (window.castManager && typeof window.castManager.getCharacter === 'function') {
        const char = window.castManager.getCharacter(singerName);
        if (char && char.color) charColor = char.color;
      }
      if (!charColor || charColor === '#64748b') {
        const sLower = singerName.toLowerCase();
        if (sLower.includes('vega')) charColor = '#f43f5e';
        else if (sLower.includes('nova')) charColor = '#38bdf8';
        else if (sLower.includes('twinber')) charColor = '#a855f7';
        else if (sLower.includes('duo') || sLower.includes('dúo')) charColor = '#eab308';
        else charColor = '#818cf8';
      }

      if (this.voxBadge) {
        this.voxBadge.textContent = singerName.toUpperCase();
        this.voxBadge.style.backgroundColor = charColor;
        this.voxBadge.style.color = '#0b0c14';
      }

      const st = typeof seg.start_time === 'number' ? seg.start_time : 0;
      const et = typeof seg.end_time === 'number' ? seg.end_time : st + 5;
      const duration = Math.max(0, et - st).toFixed(2);

      if (this.voxTimeRange) {
        this.voxTimeRange.textContent = `${formatSMPTE(st, this.player.fps)} - ${formatSMPTE(et, this.player.fps)} (${duration}s)`;
      }
      if (this.voxInDisplay && document.activeElement !== this.voxInDisplay) {
        this.voxInDisplay.value = formatSMPTE(st, this.player.fps);
      }
      if (this.voxOutDisplay && document.activeElement !== this.voxOutDisplay) {
        this.voxOutDisplay.value = formatSMPTE(et, this.player.fps);
      }

      if (this.voxColorDot) {
        this.voxColorDot.style.backgroundColor = charColor;
        this.voxColorDot.style.boxShadow = `0 0 10px ${charColor}`;
      }

      // Populate Singer Select dynamically with only characters with active voice track
      if (this.voxSingerSelect) {
        let activeSingers = [];
        if (window.castManager) {
          const castList = (typeof window.castManager.getCast === 'function')
            ? window.castManager.getCast()
            : (Array.isArray(window.castManager.cast) ? window.castManager.cast : Object.values(window.castManager.cast || {}));
          activeSingers = castList
            .filter(c => c && c.is_singer === true && c.name)
            .map(c => c.name);
        }

        // Fallback if cast empty or not configured yet
        if (activeSingers.length === 0 && window.timelineEngine && typeof window.timelineEngine.getVoiceLanes === 'function') {
          activeSingers = window.timelineEngine.getVoiceLanes().filter(s => {
            const lower = (s || '').toLowerCase();
            return lower && !lower.includes('instrumental') && !lower.includes('dúo') && !lower.includes('duo');
          });
        }

        const optionsList = [];
        for (const name of activeSingers) {
          if (!optionsList.includes(name)) {
            optionsList.push(name);
          }
        }

        // Add Dúo only if there are 2 or more singers in the project
        if (activeSingers.length >= 2) {
          optionsList.push('Dúo');
        }

        if (singerName && !optionsList.includes(singerName)) {
          const lower = singerName.toLowerCase();
          if (!lower.includes('instrumental')) {
            let isExcluded = false;
            if (window.castManager && typeof window.castManager.getCharacter === 'function') {
              const char = window.castManager.getCharacter(singerName);
              if (char && char.is_singer === false) {
                isExcluded = true;
              }
            }
            if (!isExcluded) {
              optionsList.push(singerName);
            }
          }
        }

        this.voxSingerSelect.innerHTML = optionsList.map(name => {
          return `<option value="${escapeHtmlStr(name)}">${escapeHtmlStr(name)}</option>`;
        }).join('');

        if (optionsList.includes(singerName)) {
          this.voxSingerSelect.value = singerName;
        } else if (optionsList.length > 0) {
          this.voxSingerSelect.value = optionsList[0];
        }
      }

      if (this.voxTextInput && document.activeElement !== this.voxTextInput) {
        this.voxTextInput.value = seg.text || '';
      }
    }

    /**
     * Re-inspect the current voice segment under the playhead
     */
    refreshVoiceInspector() {
      if (window.timelineEngine && Array.isArray(window.timelineEngine.subtitles)) {
        const idx = window.timelineEngine.selectedVoiceIndex;
        if (idx >= 0 && window.timelineEngine.subtitles[idx]) {
          this.updateVoiceInspector(window.timelineEngine.subtitles[idx], idx);
        } else {
          const currentSubIdx = window.timelineEngine.subtitles.findIndex(s => {
            const st = typeof s.start_time === 'number' ? s.start_time : 0;
            const et = typeof s.end_time === 'number' ? s.end_time : st + 5;
            return this.player.currentTime >= st && this.player.currentTime <= et;
          });
          if (currentSubIdx >= 0) {
            window.timelineEngine.selectVoice(currentSubIdx);
          } else {
            this.updateVoiceInspector(null, -1);
          }
        }
      }
    }

    /**
     * Render reference images gallery for a shot
     */
    renderReferenceImages(shot) {
      if (!shot || typeof document === 'undefined') return;
      shot.reference_images = Array.isArray(shot.reference_images) ? shot.reference_images : [];

      if (this.referenceCountBadge) {
        this.referenceCountBadge.textContent = String(shot.reference_images.length);
      }

      if (this.referenceGallery && typeof this.referenceGallery.appendChild === 'function') {
        this.referenceGallery.innerHTML = '';
        if (shot.reference_images.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'ref-empty-state';
          empty.textContent = 'Sin imágenes de referencia asignadas a este plano';
          this.referenceGallery.appendChild(empty);
        } else {
          for (const refPath of shot.reference_images) {
            if (!refPath) continue;
            const card = document.createElement('div');
            card.className = 'ref-card';
            if (!card.dataset) card.dataset = {};
            card.dataset.refPath = refPath;

            const rawName = String(refPath).split(/[\\/]/).pop().replace(/\.[^/.]+$/, '');
            const cleanName = rawName.replace(/_/g, ' ');

            // Thumbnail preview container
            const thumbWrap = document.createElement('div');
            thumbWrap.className = 'ref-thumb-wrapper';
            thumbWrap.title = 'Clic para ampliar vista previa';

            const img = document.createElement('img');
            img.className = 'ref-thumb-img';
            img.alt = cleanName;
            img.src = toMediaUrl(refPath);
            img.onerror = () => {
              if (thumbWrap.classList && typeof thumbWrap.classList.add === 'function') {
                thumbWrap.classList.add('error');
              }
            };
            thumbWrap.appendChild(img);

            const zoomIcon = document.createElement('span');
            zoomIcon.className = 'ref-zoom-icon';
            zoomIcon.textContent = '🔍';
            thumbWrap.appendChild(zoomIcon);

            thumbWrap.addEventListener('click', () => {
              this.openImagePreviewModal(refPath, cleanName);
            });

            // Card footer / label
            const body = document.createElement('div');
            body.className = 'ref-card-body';
            const nameSpan = document.createElement('span');
            nameSpan.className = 'ref-card-name';
            nameSpan.textContent = cleanName;
            nameSpan.title = refPath;
            body.appendChild(nameSpan);

            // Delete button
            const btnDel = document.createElement('button');
            btnDel.type = 'button';
            btnDel.className = 'btn-remove-ref';
            btnDel.title = 'Eliminar referencia de este plano';
            btnDel.textContent = '×';
            btnDel.addEventListener('click', (e) => {
              if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
              const idx = shot.reference_images.indexOf(refPath);
              if (idx >= 0) {
                shot.reference_images.splice(idx, 1);
                this.player.setDirty(true);
                this.renderReferenceImages(shot);
                this.player.broadcastState();
              }
            });

            card.appendChild(thumbWrap);
            card.appendChild(body);
            card.appendChild(btnDel);
            this.referenceGallery.appendChild(card);
          }
        }
      }

      // Cast quick-add buttons
      if (this.castQuickAddGroup && typeof this.castQuickAddGroup.appendChild === 'function' && typeof window !== 'undefined' && window.castManager && typeof window.castManager.getCastReferenceList === 'function') {
        this.castQuickAddGroup.innerHTML = '';
        const castRefs = window.castManager.getCastReferenceList();
        for (const ref of castRefs) {
          if (!ref.character_sheet) continue;
          const isAttached = shot.reference_images.some(p => {
            if (p === ref.character_sheet) return true;
            const pBase = String(p).split(/[\\/]/).pop().toLowerCase();
            const refBase = String(ref.character_sheet).split(/[\\/]/).pop().toLowerCase();
            if (pBase === refBase) return true;
            if (ref.name && ref.name.toLowerCase() === 'vega' && /turnaround_vega/i.test(pBase)) return true;
            if (ref.name && ref.name.toLowerCase() === 'nova' && /turnaround_nova/i.test(pBase)) return true;
            if (ref.name && ref.name.toLowerCase() === 'twinber' && /turnaround_twinber/i.test(pBase)) return true;
            return false;
          });
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `btn-cast-quick ${isAttached ? 'attached' : ''}`;
          btn.innerHTML = `${isAttached ? '✓' : '+'} ${ref.name}`;
          if (ref.color && !isAttached) {
            btn.style.borderColor = ref.color;
          }
          btn.title = isAttached
            ? `Quitar referencia de ${ref.name} de este plano`
            : `Añadir referencia de ${ref.name} a este plano`;

          btn.addEventListener('click', () => {
            const matchingIndices = [];
            shot.reference_images.forEach((p, i) => {
              if (p === ref.character_sheet) {
                matchingIndices.push(i);
              } else {
                const pBase = String(p).split(/[\\/]/).pop().toLowerCase();
                const refBase = String(ref.character_sheet).split(/[\\/]/).pop().toLowerCase();
                if (pBase === refBase) {
                  matchingIndices.push(i);
                } else if (ref.name && ref.name.toLowerCase() === 'vega' && /turnaround_vega/i.test(pBase)) {
                  matchingIndices.push(i);
                } else if (ref.name && ref.name.toLowerCase() === 'nova' && /turnaround_nova/i.test(pBase)) {
                  matchingIndices.push(i);
                } else if (ref.name && ref.name.toLowerCase() === 'twinber' && /turnaround_twinber/i.test(pBase)) {
                  matchingIndices.push(i);
                }
              }
            });
            if (matchingIndices.length > 0) {
              for (let i = matchingIndices.length - 1; i >= 0; i--) {
                shot.reference_images.splice(matchingIndices[i], 1);
              }
            } else {
              shot.reference_images.push(ref.character_sheet);
            }
            this.player.setDirty(true);
            this.renderReferenceImages(shot);
            this.player.broadcastState();
          });
          this.castQuickAddGroup.appendChild(btn);
        }
      }
    }

    /**
     * Bind Cast & Character Modal Events
     */
    bindCastEvents() {
      if (typeof document === 'undefined') return;

      // Add Character Button
      if (this.btnAddChar) {
        this.btnAddChar.addEventListener('click', () => {
          this.openCharacterModal(null);
        });
      }

      // Modal Navigation Tabs
      if (this.tabBtnCharLib) {
        this.tabBtnCharLib.addEventListener('click', () => this.switchCharacterModalTab('library'));
      }
      if (this.tabBtnCharCustom) {
        this.tabBtnCharCustom.addEventListener('click', () => this.switchCharacterModalTab('custom'));
      }
      if (this.btnSwitchToCustomChar) {
        this.btnSwitchToCustomChar.addEventListener('click', () => this.switchCharacterModalTab('custom'));
      }

      // Modal Close buttons
      if (this.btnCloseCharModal) {
        this.btnCloseCharModal.addEventListener('click', () => this.closeCharacterModal());
      }
      if (this.btnCancelCharModal) {
        this.btnCancelCharModal.addEventListener('click', () => this.closeCharacterModal());
      }
      if (this.modalCharacter) {
        this.modalCharacter.addEventListener('click', (e) => {
          if (e.target === this.modalCharacter) this.closeCharacterModal();
        });
      }

      // Color Presets
      const colorPresets = document.querySelectorAll('.btn-color-preset');
      colorPresets.forEach((btn) => {
        btn.addEventListener('click', () => {
          const c = btn.getAttribute('data-color');
          if (c && this.charColorInput) {
            this.charColorInput.value = c;
          }
        });
      });

      // Character Sheet Browse & Clear
      if (this.btnBrowseSheet) {
        this.btnBrowseSheet.addEventListener('click', async () => {
          if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
            const res = await window.electronAPI.openImageDialog({
              title: 'Seleccionar Hoja de Personaje (Character Sheet)'
            });
            if (!res.canceled && res.filePath) {
              this.charSheetInput.value = res.filePath;
              this.updateModalAssetPreview(this.charSheetInput.value, this.charSheetPreviewImg, this.charSheetPlaceholder);
            }
          }
        });
      }
      if (this.btnClearSheet) {
        this.btnClearSheet.addEventListener('click', () => {
          if (this.charSheetInput) this.charSheetInput.value = '';
          this.updateModalAssetPreview('', this.charSheetPreviewImg, this.charSheetPlaceholder);
        });
      }

      // Avatar Browse & Clear
      if (this.btnBrowseAvatar) {
        this.btnBrowseAvatar.addEventListener('click', async () => {
          if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
            const res = await window.electronAPI.openImageDialog({
              title: 'Seleccionar Avatar o Retrato del Personaje'
            });
            if (!res.canceled && res.filePath) {
              this.charAvatarInput.value = res.filePath;
              this.updateModalAssetPreview(this.charAvatarInput.value, this.charAvatarPreviewImg, this.charAvatarPlaceholder);
            }
          }
        });
      }
      if (this.btnClearAvatar) {
        this.btnClearAvatar.addEventListener('click', () => {
          if (this.charAvatarInput) this.charAvatarInput.value = '';
          this.updateModalAssetPreview('', this.charAvatarPreviewImg, this.charAvatarPlaceholder);
        });
      }

      // Live Input Previews
      if (this.charSheetInput) {
        this.charSheetInput.addEventListener('input', () => {
          this.updateModalAssetPreview(this.charSheetInput.value.trim(), this.charSheetPreviewImg, this.charSheetPlaceholder);
        });
      }
      if (this.charAvatarInput) {
        this.charAvatarInput.addEventListener('input', () => {
          this.updateModalAssetPreview(this.charAvatarInput.value.trim(), this.charAvatarPreviewImg, this.charAvatarPlaceholder);
        });
      }

      // Click on Preview Box opens Lightbox
      if (this.charSheetPreviewBox) {
        this.charSheetPreviewBox.addEventListener('click', () => {
          if (this.charSheetInput && this.charSheetInput.value.trim()) {
            this.openImagePreviewModal(this.charSheetInput.value.trim(), 'Hoja de Personaje');
          }
        });
      }
      if (this.charAvatarPreviewBox) {
        this.charAvatarPreviewBox.addEventListener('click', () => {
          if (this.charAvatarInput && this.charAvatarInput.value.trim()) {
            this.openImagePreviewModal(this.charAvatarInput.value.trim(), 'Avatar de Personaje');
          }
        });
      }

      // Save Character Button
      if (this.btnSaveChar) {
        this.btnSaveChar.addEventListener('click', () => {
          this.saveCharacterFromModal();
        });
      }
    }

    /**
     * Render the cast roster in Tab Reparto
     */
    renderCastInspector() {
      if (typeof document === 'undefined') return;
      if (!this.castRoster) return;

      if (!window.castManager && window.CastManager) {
        window.castManager = new window.CastManager();
      }
      if (!window.castManager) return;

      const castEntries = Object.entries(window.castManager.cast);
      if (this.castCountBadge) {
        this.castCountBadge.textContent = `${castEntries.length} Personaje${castEntries.length === 1 ? '' : 's'}`;
      }

      this.castRoster.innerHTML = '';

      for (const [key, rawChar] of castEntries) {
        const charName = rawChar.name || key;
        const charId = rawChar.id || key.toLowerCase();
        rawChar.name = charName;
        rawChar.id = charId;
        const char = rawChar;

        const card = document.createElement('div');
        card.className = 'cast-card';
        const color = char.color || '#00f0ff';
        card.style.borderLeft = `3px solid ${color}`;

        // 1. Header
        const header = document.createElement('div');
        header.className = 'cast-header';

        // Avatar thumb
        const avatarWrap = document.createElement('div');
        avatarWrap.className = 'cast-avatar-thumb';
        avatarWrap.style.borderColor = color;
        avatarWrap.title = (char.avatar || char.character_sheet) ? 'Clic para ampliar imagen en lightbox' : char.name;

        const avatarPath = char.avatar || char.character_sheet || '';
        if (avatarPath) {
          const img = document.createElement('img');
          img.className = 'cast-avatar-img';
          img.src = toMediaUrl(avatarPath);
          img.alt = char.name;
          avatarWrap.appendChild(img);
          avatarWrap.addEventListener('click', () => {
            this.openImagePreviewModal(avatarPath, `Avatar: ${char.name}`);
          });
        } else {
          const fb = document.createElement('span');
          fb.className = 'cast-avatar-fallback';
          fb.textContent = (char.name || 'P')[0].toUpperCase();
          fb.style.color = color;
          avatarWrap.appendChild(fb);
        }

        // Name & Tag
        const info = document.createElement('div');
        info.className = 'cast-header-info';
        const nameRow = document.createElement('div');
        nameRow.className = 'cast-name-row';

        const nameElem = document.createElement('span');
        nameElem.className = 'cast-name';
        nameElem.textContent = char.name;
        nameRow.appendChild(nameElem);

        const tagElem = document.createElement('span');
        tagElem.className = 'cast-tag';
        tagElem.textContent = char.tag || 'REPARTO';
        tagElem.style.color = color;
        tagElem.style.background = `${color}22`;
        nameRow.appendChild(tagElem);
        info.appendChild(nameRow);

        // Actions: Edit & Delete
        const actions = document.createElement('div');
        actions.className = 'cast-actions';

        const btnEdit = document.createElement('button');
        btnEdit.type = 'button';
        btnEdit.className = 'btn-cast-action';
        btnEdit.title = `Editar ${charName}`;
        btnEdit.innerHTML = '✏️ Editar';
        btnEdit.addEventListener('click', (e) => {
          e.stopPropagation();
          this.openCharacterModal(charName);
        });

        const btnDel = document.createElement('button');
        btnDel.type = 'button';
        btnDel.className = 'btn-cast-action delete';
        btnDel.title = `Eliminar ${charName} del reparto`;
        btnDel.innerHTML = '🗑️';
        btnDel.addEventListener('click', (e) => {
          e.stopPropagation();
          if (confirm(`¿Eliminar a "${charName}" del reparto del proyecto?`)) {
            window.castManager.removeCharacter(charName, this.player.shots);
            this.player.setDirty(true);
            this.renderCastInspector();
            if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
              window.timelineEngine.renderTrackSubtitles();
            }
            this.refreshVoiceInspector();
            if (this.player.currentShot) {
              this.renderReferenceImages(this.player.currentShot);
            }
            this.player.broadcastState();
          }
        });

        actions.appendChild(btnEdit);
        actions.appendChild(btnDel);

        header.appendChild(avatarWrap);
        header.appendChild(info);
        header.appendChild(actions);
        card.appendChild(header);

        // 1.5 Voice Track Toggle Checkbox
        const singerRow = document.createElement('div');
        singerRow.className = 'cast-singer-row';

        const singerLabel = document.createElement('label');
        singerLabel.className = 'cast-singer-label';
        singerLabel.title = `Marcar si ${char.name} tiene pista de voz en este proyecto para generar su carril`;

        const chkSinger = document.createElement('input');
        chkSinger.type = 'checkbox';
        chkSinger.className = 'cast-singer-checkbox';
        chkSinger.checked = Boolean(char.is_singer);

        chkSinger.addEventListener('change', (e) => {
          e.stopPropagation();
          const isSinger = chkSinger.checked;
          char.is_singer = isSinger;
          window.castManager.updateCharacter(char.name, { is_singer: isSinger });
          this.player.setDirty(true);
          if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
            window.timelineEngine.renderTrackSubtitles();
          }
          this.refreshVoiceInspector();
          if (typeof this.player.showHistoryToast === 'function') {
            this.player.showHistoryToast(isSinger ? `🎤 ${char.name} añadido a pista de voces` : `🎤 ${char.name} quitado de pista de voces`);
          }
          this.player.broadcastState();
        });

        const singerText = document.createElement('span');
        singerText.className = 'cast-singer-text';
        singerText.innerHTML = `🎤 <strong>Pista de voz</strong>`;

        singerLabel.appendChild(chkSinger);
        singerLabel.appendChild(singerText);
        singerRow.appendChild(singerLabel);
        card.appendChild(singerRow);

        // 2. Role
        if (char.role) {
          const roleElem = document.createElement('div');
          roleElem.className = 'cast-role';
          roleElem.textContent = char.role;
          card.appendChild(roleElem);
        }

        // 3. Character Sheet Bar
        const sheetBar = document.createElement('div');
        sheetBar.className = 'cast-sheet-bar';

        const thumbWrap = document.createElement('div');
        thumbWrap.className = 'cast-sheet-thumb-wrap';
        thumbWrap.title = char.character_sheet ? 'Clic para ampliar hoja en lightbox' : 'Sin hoja asignada';

        if (char.character_sheet) {
          const sheetImg = document.createElement('img');
          sheetImg.className = 'cast-sheet-thumb-img';
          sheetImg.src = toMediaUrl(char.character_sheet);
          sheetImg.alt = `Sheet ${char.name}`;
          thumbWrap.appendChild(sheetImg);

          const zoomIcon = document.createElement('span');
          zoomIcon.className = 'ref-zoom-icon';
          zoomIcon.textContent = '🔍';
          thumbWrap.appendChild(zoomIcon);

          thumbWrap.addEventListener('click', () => {
            this.openImagePreviewModal(char.character_sheet, `Hoja de Personaje: ${char.name}`);
          });
        } else {
          const emptyText = document.createElement('div');
          emptyText.className = 'cast-sheet-thumb-empty';
          emptyText.textContent = 'Sin Hoja';
          thumbWrap.appendChild(emptyText);
        }

        const meta = document.createElement('div');
        meta.className = 'cast-sheet-meta';
        const label = document.createElement('span');
        label.className = 'cast-sheet-label';
        label.textContent = 'Hoja de Personaje:';
        meta.appendChild(label);

        const filename = document.createElement('span');
        filename.className = 'cast-sheet-filename';
        if (char.character_sheet) {
          const baseName = char.character_sheet.split(/[\\/]/).pop();
          filename.textContent = baseName;
          filename.title = char.character_sheet;
        } else {
          filename.textContent = '(Ninguna asignada)';
          filename.style.color = 'var(--text-muted)';
        }
        meta.appendChild(filename);

        // Pick sheet button
        const btnPick = document.createElement('button');
        btnPick.type = 'button';
        btnPick.className = 'btn-cast-sheet-pick';
        btnPick.textContent = char.character_sheet ? '📂 Cambiar Hoja' : '+ Asignar Hoja';
        btnPick.title = `Seleccionar archivo de hoja de personaje para ${char.name}`;
        btnPick.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
            const res = await window.electronAPI.openImageDialog({
              title: `Seleccionar Hoja de Personaje para ${char.name}`
            });
            if (!res.canceled && res.filePath) {
              char.character_sheet = res.filePath;
              window.castManager.updateCharacter(char.name, { character_sheet: res.filePath });
              this.player.setDirty(true);
              this.renderCastInspector();
              if (this.player.currentShot) {
                this.renderReferenceImages(this.player.currentShot);
              }
              this.player.broadcastState();
            }
          }
        });

        sheetBar.appendChild(thumbWrap);
        sheetBar.appendChild(meta);
        sheetBar.appendChild(btnPick);
        card.appendChild(sheetBar);

        // 4. Retrato / Avatar Bar
        const avatarBar = document.createElement('div');
        avatarBar.className = 'cast-sheet-bar cast-avatar-bar';

        const avatarThumbWrap = document.createElement('div');
        avatarThumbWrap.className = 'cast-sheet-thumb-wrap cast-avatar-thumb-wrap';
        avatarThumbWrap.title = char.avatar ? 'Clic para ampliar avatar en lightbox' : 'Sin avatar asignado';

        if (char.avatar) {
          const avImg = document.createElement('img');
          avImg.className = 'cast-sheet-thumb-img';
          avImg.src = toMediaUrl(char.avatar);
          avImg.alt = `Avatar ${char.name}`;
          avatarThumbWrap.appendChild(avImg);

          const zoomIcon = document.createElement('span');
          zoomIcon.className = 'ref-zoom-icon';
          zoomIcon.textContent = '🔍';
          avatarThumbWrap.appendChild(zoomIcon);

          avatarThumbWrap.addEventListener('click', () => {
            this.openImagePreviewModal(char.avatar, `Avatar: ${char.name}`);
          });
        } else {
          const emptyAv = document.createElement('div');
          emptyAv.className = 'cast-sheet-thumb-empty';
          emptyAv.textContent = 'Sin Avatar';
          avatarThumbWrap.appendChild(emptyAv);
        }

        const avMeta = document.createElement('div');
        avMeta.className = 'cast-sheet-meta';
        const avLabel = document.createElement('span');
        avLabel.className = 'cast-sheet-label';
        avLabel.textContent = 'Retrato / Avatar:';
        avMeta.appendChild(avLabel);

        const avFilename = document.createElement('span');
        avFilename.className = 'cast-sheet-filename';
        if (char.avatar) {
          const baseName = char.avatar.split(/[\\/]/).pop();
          avFilename.textContent = baseName;
          avFilename.title = char.avatar;
        } else {
          avFilename.textContent = '(Ninguno asignado)';
          avFilename.style.color = 'var(--text-muted)';
        }
        avMeta.appendChild(avFilename);

        const btnPickAvatar = document.createElement('button');
        btnPickAvatar.type = 'button';
        btnPickAvatar.className = 'btn-cast-sheet-pick btn-cast-avatar-pick';
        btnPickAvatar.textContent = char.avatar ? '🖼️ Cambiar Avatar' : '+ Asignar Avatar';
        btnPickAvatar.title = `Seleccionar archivo de avatar / retrato para ${char.name}`;
        btnPickAvatar.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (window.electronAPI && typeof window.electronAPI.openImageDialog === 'function') {
            const res = await window.electronAPI.openImageDialog({
              title: `Seleccionar Avatar / Retrato para ${char.name}`
            });
            if (!res.canceled && res.filePath) {
              char.avatar = res.filePath;
              window.castManager.updateCharacter(char.name, { avatar: res.filePath });
              this.player.setDirty(true);
              this.renderCastInspector();
              if (this.player.currentShot) {
                this.renderReferenceImages(this.player.currentShot);
              }
              this.player.broadcastState();
            }
          }
        });

        avatarBar.appendChild(avatarThumbWrap);
        avatarBar.appendChild(avMeta);
        avatarBar.appendChild(btnPickAvatar);
        card.appendChild(avatarBar);

        this.castRoster.appendChild(card);
      }
    }

    /**
     * Open Character Modal for edit or create
     */
    openCharacterModal(charName = null) {
      if (typeof document === 'undefined') return;
      if (!this.modalCharacter) return;

      const nav = document.getElementById('char-modal-nav');
      const titleElem = document.getElementById('character-modal-title');
      const char = (charName && window.castManager) ? window.castManager.getCharacter(charName) : null;

      if (char) {
        if (nav) nav.style.display = 'none';
        if (titleElem) titleElem.textContent = `Editar Personaje: ${char.name}`;
        if (this.charOrigId) this.charOrigId.value = char.name;
        if (this.charNameInput) this.charNameInput.value = char.name || '';
        if (this.charTagInput) this.charTagInput.value = char.tag || '';
        if (this.charRoleInput) this.charRoleInput.value = char.role || '';
        if (this.charColorInput) this.charColorInput.value = char.color || '#00f0ff';
        if (this.charSheetInput) this.charSheetInput.value = char.character_sheet || '';
        if (this.charAvatarInput) this.charAvatarInput.value = char.avatar || char.native_sheet || '';
        if (this.charSingerInput) this.charSingerInput.checked = Boolean(char.is_singer);
        if (this.charSaveToLibraryInput) this.charSaveToLibraryInput.checked = true;

        this.switchCharacterModalTab('custom');
      } else {
        if (nav) nav.style.display = 'flex';
        if (titleElem) titleElem.textContent = 'Gestión de Personajes (Reparto)';
        if (this.charOrigId) this.charOrigId.value = '';
        if (this.charNameInput) this.charNameInput.value = '';
        if (this.charTagInput) this.charTagInput.value = '';
        if (this.charRoleInput) this.charRoleInput.value = '';
        if (this.charColorInput) this.charColorInput.value = '#00f0ff';
        if (this.charSheetInput) this.charSheetInput.value = '';
        if (this.charAvatarInput) this.charAvatarInput.value = '';
        if (this.charSingerInput) this.charSingerInput.checked = true;
        if (this.charSaveToLibraryInput) this.charSaveToLibraryInput.checked = true;

        if (window.electronAPI && typeof window.electronAPI.getCastLibrary === 'function' && window.castManager) {
          window.electronAPI.getCastLibrary().then(lib => {
            if (lib && window.castManager) {
              window.castManager.loadLibrary(lib);
              this.renderCharacterLibraryGrid();
            }
          }).catch(() => {});
        }

        this.switchCharacterModalTab('library');
      }

      this.updateModalAssetPreview(this.charSheetInput ? this.charSheetInput.value : '', this.charSheetPreviewImg, this.charSheetPlaceholder);
      this.updateModalAssetPreview(this.charAvatarInput ? this.charAvatarInput.value : '', this.charAvatarPreviewImg, this.charAvatarPlaceholder);

      this.modalCharacter.style.display = 'flex';
    }

    /**
     * Close Character Modal
     */
    closeCharacterModal() {
      if (typeof document === 'undefined') return;
      if (this.modalCharacter) this.modalCharacter.style.display = 'none';
    }

    /**
     * Switch tab inside Character Modal (library vs custom definition)
     */
    switchCharacterModalTab(tabName) {
      if (typeof document === 'undefined') return;
      this.currentActiveCharModalTab = tabName;

      if (tabName === 'library') {
        if (this.tabBtnCharLib) this.tabBtnCharLib.classList.add('active');
        if (this.tabBtnCharCustom) this.tabBtnCharCustom.classList.remove('active');
        if (this.paneCharLib) this.paneCharLib.classList.add('active');
        if (this.paneCharCustom) this.paneCharCustom.classList.remove('active');
        if (this.btnSwitchToCustomChar) this.btnSwitchToCustomChar.style.display = 'inline-block';
        if (this.btnSaveChar) this.btnSaveChar.style.display = 'none';
        this.renderCharacterLibraryGrid();
      } else {
        if (this.tabBtnCharLib) this.tabBtnCharLib.classList.remove('active');
        if (this.tabBtnCharCustom) this.tabBtnCharCustom.classList.add('active');
        if (this.paneCharLib) this.paneCharLib.classList.remove('active');
        if (this.paneCharCustom) this.paneCharCustom.classList.add('active');
        if (this.btnSwitchToCustomChar) this.btnSwitchToCustomChar.style.display = 'none';
        if (this.btnSaveChar) this.btnSaveChar.style.display = 'inline-block';
        if (this.charNameInput) this.charNameInput.focus();
      }
    }

    /**
     * Render the shared character gallery grid in modal
     */
    renderCharacterLibraryGrid() {
      if (typeof document === 'undefined') return;
      if (!this.charLibraryGrid) return;

      this.charLibraryGrid.innerHTML = '';

      const library = (window.castManager && typeof window.castManager.getLibrary === 'function')
        ? window.castManager.getLibrary()
        : {};

      const libChars = Object.values(library || {});

      if (libChars.length === 0) {
        this.charLibraryGrid.innerHTML = `
          <div class="char-library-empty">
            <div style="font-size: 28px; margin-bottom: 8px;">🎭</div>
            <div style="font-weight: 600; color: var(--text-primary); margin-bottom: 4px;">Galería compartida vacía</div>
            <div style="font-size: 12px; color: var(--text-muted); max-width: 320px; line-height: 1.4;">
              No hay personajes guardados aún. Cambia a la pestaña <strong>"✨ Definir Personaje"</strong> para crear el primero y guardarlo en la biblioteca global.
            </div>
          </div>
        `;
        return;
      }

      for (const char of libChars) {
        const card = document.createElement('div');
        card.className = 'char-lib-card';
        const color = char.color || '#00f0ff';
        card.style.borderLeft = `3px solid ${color}`;

        const cardHeader = document.createElement('div');
        cardHeader.className = 'char-lib-header';

        const avatarWrap = document.createElement('div');
        avatarWrap.className = 'char-lib-avatar-thumb';
        avatarWrap.style.borderColor = color;

        const avatarPath = char.avatar || char.character_sheet || '';
        if (avatarPath) {
          const img = document.createElement('img');
          img.className = 'char-lib-avatar-img';
          img.src = toMediaUrl(avatarPath);
          img.alt = char.name;
          avatarWrap.appendChild(img);
          avatarWrap.addEventListener('click', (e) => {
            e.stopPropagation();
            this.openImagePreviewModal(avatarPath, `Avatar: ${char.name}`);
          });
        } else {
          const fb = document.createElement('span');
          fb.className = 'char-avatar-fallback';
          fb.textContent = (char.name || 'P')[0].toUpperCase();
          fb.style.color = color;
          avatarWrap.appendChild(fb);
        }
        cardHeader.appendChild(avatarWrap);

        const infoWrap = document.createElement('div');
        infoWrap.className = 'char-lib-info';

        const nameRow = document.createElement('div');
        nameRow.className = 'char-lib-name-row';

        const nameSpan = document.createElement('span');
        nameSpan.className = 'char-lib-name';
        nameSpan.textContent = char.name;
        nameRow.appendChild(nameSpan);

        const tagSpan = document.createElement('span');
        tagSpan.className = 'cast-tag';
        tagSpan.textContent = char.tag || 'REPARTO';
        tagSpan.style.color = color;
        tagSpan.style.background = `${color}22`;
        nameRow.appendChild(tagSpan);
        infoWrap.appendChild(nameRow);

        const roleSpan = document.createElement('div');
        roleSpan.className = 'char-lib-role';
        roleSpan.textContent = char.role || 'Personaje del proyecto';
        infoWrap.appendChild(roleSpan);

        cardHeader.appendChild(infoWrap);
        card.appendChild(cardHeader);

        const cardFooter = document.createElement('div');
        cardFooter.className = 'char-lib-footer';

        const inProject = window.castManager && window.castManager.hasCharacter(char.name);

        if (inProject) {
          const badge = document.createElement('span');
          badge.className = 'char-already-added-badge';
          badge.innerHTML = '✓ En el proyecto';
          cardFooter.appendChild(badge);
        } else {
          const btnImport = document.createElement('button');
          btnImport.type = 'button';
          btnImport.className = 'btn-primary btn-char-import';
          btnImport.innerHTML = '+ Añadir al Proyecto';
          btnImport.addEventListener('click', (e) => {
            e.stopPropagation();
            if (window.castManager && typeof window.castManager.importFromLibrary === 'function') {
              window.castManager.importFromLibrary(char.name);
              this.player.setDirty(true);
              this.renderCastInspector();
              if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
                window.timelineEngine.renderTrackSubtitles();
              }
              this.refreshVoiceInspector();
              if (this.player.currentShot) {
                this.renderReferenceImages(this.player.currentShot);
              }
              this.player.broadcastState();
              this.renderCharacterLibraryGrid();
            }
          });
          cardFooter.appendChild(btnImport);
        }

        card.appendChild(cardFooter);
        this.charLibraryGrid.appendChild(card);
      }
    }

    /**
     * Save Character data from modal into CastManager and library
     */
    saveCharacterFromModal() {
      if (typeof document === 'undefined' || !window.castManager) return;

      const origId = (this.charOrigId?.value || '').trim();
      const name = (this.charNameInput?.value || '').trim();
      if (!name) {
        alert('Por favor, indica un nombre para el personaje.');
        return;
      }

      const tag = (this.charTagInput?.value || '').trim();
      const role = (this.charRoleInput?.value || '').trim();
      const color = this.charColorInput?.value || '#00f0ff';
      const character_sheet = (this.charSheetInput?.value || '').trim();
      const avatar = (this.charAvatarInput?.value || '').trim();
      const is_singer = this.charSingerInput ? this.charSingerInput.checked : false;

      const charData = {
        name,
        tag: tag || (role ? role.split(/[\s·,]+/)[0].toUpperCase() : 'REPARTO'),
        role: role || 'Personaje',
        color,
        is_singer,
        character_sheet,
        avatar
      };

      if (origId && window.castManager.hasCharacter(origId)) {
        window.castManager.updateCharacter(origId, charData);
      } else {
        window.castManager.addCharacter(name, charData);
      }

      if (this.charSaveToLibraryInput && this.charSaveToLibraryInput.checked) {
        if (typeof window.castManager.saveToLibrary === 'function') {
          window.castManager.saveToLibrary(charData);
        }
        if (window.electronAPI && typeof window.electronAPI.saveToCastLibrary === 'function') {
          window.electronAPI.saveToCastLibrary(charData).catch(err => console.warn('Could not persist to cast library:', err));
        }
      }

      this.closeCharacterModal();
      this.player.setDirty(true);
      this.renderCastInspector();
      if (window.timelineEngine && typeof window.timelineEngine.renderTrackSubtitles === 'function') {
        window.timelineEngine.renderTrackSubtitles();
      }
      this.refreshVoiceInspector();
      if (this.player.currentShot) {
        this.renderReferenceImages(this.player.currentShot);
      }
      this.player.broadcastState();
    }

    /**
     * Update modal thumbnail preview element
     */
    updateModalAssetPreview(filePath, imgElement, placeholderElement) {
      if (!imgElement || !placeholderElement) return;
      if (filePath && filePath.trim()) {
        imgElement.src = toMediaUrl(filePath.trim());
        imgElement.style.display = 'block';
        placeholderElement.style.display = 'none';
        imgElement.onerror = () => {
          imgElement.style.display = 'none';
          placeholderElement.style.display = 'flex';
          placeholderElement.textContent = 'No encontrada';
        };
      } else {
        imgElement.removeAttribute('src');
        imgElement.style.display = 'none';
        placeholderElement.style.display = 'flex';
        placeholderElement.textContent = (placeholderElement.id && placeholderElement.id.includes('sheet')) ? 'Sin Hoja' : 'Sin Avatar';
      }
    }

    /**
     * Open Lightbox Modal for Image Preview
     */
    openImagePreviewModal(imagePath, title) {
      if (typeof document === 'undefined') return;
      if (!this.imagePreviewModal || !this.modalPreviewImg) return;

      this.modalPreviewImg.src = toMediaUrl(imagePath);
      if (this.modalImageTitle) this.modalImageTitle.textContent = title || 'Previsualización de Referencia';
      if (this.modalImagePath) this.modalImagePath.textContent = imagePath;
      this.imagePreviewModal.style.display = 'flex';
    }

    /**
     * Close Lightbox Modal
     */
    closeImagePreviewModal() {
      if (typeof document === 'undefined') return;
      if (!this.imagePreviewModal) return;
      this.imagePreviewModal.style.display = 'none';
      if (this.modalPreviewImg) this.modalPreviewImg.src = '';
    }

    /**
     * Show Keyframe Review Modal for A/B comparison
     */
    showKeyframeReviewModal(data) {
      if (typeof document === 'undefined' || !data) return;
      this.pendingKeyframeCandidate = data;
      if (!this.keyframeReviewModal) return;

      const shotId = Number(data.shot_id);
      const shot = (this.player.shots && this.player.shots.find(s => s.id === shotId)) || this.player.currentShot;
      const target = data.target || (data.is_end_image ? 'end' : 'start');
      const targetLabel = target === 'start' ? 'Inicio (T0)' : 'Fin (FLF2V)';

      const origPath = data.original_image_path || (target === 'start' ? shot?.image_path : shot?.end_image_path);
      const candPath = data.candidate_image_path || data.image_path;

      if (this.reviewModalTitle) {
        const shotTitle = (shot && shot.title) ? ` — ${shot.title}` : '';
        this.reviewModalTitle.textContent = `Plano ${shotId}${shotTitle} [${targetLabel}]`;
      }

      if (this.reviewOrigImg) {
        if (origPath) {
          this.reviewOrigImg.src = toMediaUrl(origPath);
          this.reviewOrigImg.style.display = 'block';
        } else {
          this.reviewOrigImg.src = '';
          this.reviewOrigImg.style.display = 'none';
        }
      }
      if (this.reviewOrigPath) {
        this.reviewOrigPath.textContent = origPath ? origPath.split(/[\\/]/).pop() : '(Sin imagen previa)';
        this.reviewOrigPath.title = origPath || '';
      }

      if (this.reviewCandImg) {
        if (candPath) {
          this.reviewCandImg.src = toMediaUrl(candPath);
          this.reviewCandImg.style.display = 'block';
        } else {
          this.reviewCandImg.src = '';
          this.reviewCandImg.style.display = 'none';
        }
      }
      if (this.reviewCandPath) {
        this.reviewCandPath.textContent = candPath ? candPath.split(/[\\/]/).pop() : '';
        this.reviewCandPath.title = candPath || '';
      }

      if (this.reviewPromptText) {
        this.reviewPromptText.textContent = data.prompt || data.correction_prompt || '(Sin prompt especificado)';
      }

      this.keyframeReviewModal.style.display = 'flex';
    }

    /**
     * Close Keyframe Review Modal
     */
    closeKeyframeReviewModal() {
      if (typeof document === 'undefined') return;
      if (this.keyframeReviewModal) this.keyframeReviewModal.style.display = 'none';
      this.pendingKeyframeCandidate = null;
    }

    /**
     * Accept keyframe candidate from review modal
     */
    acceptKeyframeCandidate() {
      if (!this.pendingKeyframeCandidate) return;
      const { shot_id, target, candidate_image_path } = this.pendingKeyframeCandidate;
      const sid = Number(shot_id);
      const isEnd = target === 'end';

      try {
        if (isEnd) {
          this.player.setShotEndImage(sid, candidate_image_path);
        } else {
          this.player.setShotImage(sid, candidate_image_path);
        }

        if (typeof this.player.saveProject === 'function') {
          this.player.saveProject();
        }

        this.showQueueToast(`✓ Propuesta aceptada y aplicada al Plano ${sid} [${isEnd ? 'Fin' : 'Inicio'}]`, true);
      } catch (err) {
        console.error('[KeyframeReview] Error accepting candidate:', err);
        this.showQueueToast(`✖ Error al aplicar propuesta: ${err.message}`, false);
      }

      this.closeKeyframeReviewModal();
    }

    /**
     * Reject keyframe candidate from review modal
     */
    rejectKeyframeCandidate() {
      if (!this.pendingKeyframeCandidate) return;
      const { shot_id, target } = this.pendingKeyframeCandidate;
      const sid = Number(shot_id);
      const isEnd = target === 'end';
      this.showQueueToast(`✖ Propuesta descartada. Se conserva la imagen actual del Plano ${sid} [${isEnd ? 'Fin' : 'Inicio'}]`, false);
      this.closeKeyframeReviewModal();
    }

    /**
     * Show toast for keyframe queue notifications
     */
    showQueueToast(message, isSuccess = true) {
      if (typeof document === 'undefined') return;
      const toast = this.kfQueueToast || document.getElementById('kf-queue-toast');
      if (!toast) return;

      toast.textContent = message;
      toast.className = `kf-queue-toast ${isSuccess ? 'success' : 'error'}`;
      toast.style.display = 'flex';
      if (this._kfToastTimer) clearTimeout(this._kfToastTimer);
      this._kfToastTimer = setTimeout(() => {
        toast.style.display = 'none';
      }, 4000);
    }
  }

  return InspectorManager;
});
