/**
 * takes_manager.js — Modo Rodaje & Video Takes / Rushes Manager
 * Suite: Timeline Director («La Mesa de Dirección de la Lira»)
 *
 * Encapsulates the side-by-side Composition Mode (Modo Rodaje) logic:
 * - Left/Right Dual Stage View (Planificación vs Rodaje)
 * - Video player for rendered shot takes (comp-video-player)
 * - Take selection & try switching (select-comp-shot-take)
 * - Import new video try from disk
 * - Shot approval & validation (lock shot, clear director notes)
 * - Take generation prompt popover management
 */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.TakesManager = factory();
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
    if (!rawTitle) return `Plano #${id}`;
    let title = rawTitle.trim();
    title = title.replace(/^#\d+\s*[-—–]?\s*/, '');
    title = title.replace(/^Plano\s+\d+\s*[-—–]?\s*/i, '');
    return title || `Plano #${id}`;
  }

  class TakesManager {
    /**
     * @param {object} player - Reference to parent DualPlayerEngine
     */
    constructor(player) {
      this.player = player;
      this.lastTakeShotId = null;
      this._popoverBadgeTimeout = null;

      // DOM Elements
      this.btnModePlan = null;
      this.btnModeComp = null;
      this.mainWorkspace = null;
      this.compViewerStage = null;
      this.compVideoPlayer = null;
      this.compNoRenderBox = null;
      this.compStageShotId = null;
      this.compStageShotTitle = null;
      this.selectCompShotTake = null;
      this.compTakeSelectorGroup = null;
      this.btnCompAddTake = null;
      this.btnCompValidateShot = null;
      this.compValidateLabel = null;
      this.btnCompPromptPopover = null;
      this.compPromptIndicatorDot = null;
      this.compPromptPopover = null;
      this.popoverPromptBadge = null;
      this.popoverPromptClipName = null;
      this.popoverPromptTextarea = null;
      this.btnClosePromptPopover = null;
      this.btnCopyPopoverPrompt = null;
      this.btnSavePopoverPrompt = null;
      this.popoverPromptSavedStatus = null;
    }

    /**
     * Cache DOM elements and bind event listeners
     */
    init() {
      if (typeof document === 'undefined') return;

      this.btnModePlan = document.getElementById('btn-switch-mode-plan');
      this.btnModeComp = document.getElementById('btn-switch-mode-comp');
      this.mainWorkspace = document.getElementById('main-workspace');

      this.compViewerStage = document.getElementById('comp-viewer-stage');
      this.compVideoPlayer = document.getElementById('comp-video-player');
      if (this.compVideoPlayer) {
        this.compVideoPlayer.muted = true;
      }
      this.compNoRenderBox = document.getElementById('comp-no-render-box');
      this.compStageShotId = document.getElementById('comp-stage-shot-id');
      this.compStageShotTitle = document.getElementById('comp-stage-shot-title');
      this.selectCompShotTake = document.getElementById('select-comp-shot-take');
      this.compTakeSelectorGroup = document.getElementById('comp-take-selector-group');
      this.btnCompAddTake = document.getElementById('btn-comp-add-take');
      this.btnCompValidateShot = document.getElementById('btn-comp-validate-shot');
      this.compValidateLabel = document.getElementById('comp-validate-label');

      this.btnCompPromptPopover = document.getElementById('btn-comp-prompt-popover') || document.getElementById('btn-comp-note-popover');
      this.compPromptIndicatorDot = document.getElementById('comp-prompt-indicator-dot') || document.getElementById('comp-note-indicator-dot');
      this.compPromptPopover = document.getElementById('comp-take-prompt-popover') || document.getElementById('comp-director-note-popover');
      this.popoverPromptBadge = document.getElementById('popover-prompt-badge') || document.getElementById('popover-shot-badge');
      this.popoverPromptClipName = document.getElementById('popover-prompt-clip-name');
      this.popoverPromptTextarea = document.getElementById('popover-prompt-textarea');
      this.btnClosePromptPopover = document.getElementById('btn-close-prompt-popover') || document.getElementById('btn-close-comp-popover');
      this.btnCopyPopoverPrompt = document.getElementById('btn-copy-popover-prompt');
      this.btnSavePopoverPrompt = document.getElementById('btn-save-popover-prompt');
      this.popoverPromptSavedStatus = document.getElementById('popover-prompt-saved-status');

      this.bindEvents();
    }

    bindEvents() {
      if (this.btnModePlan) {
        this.btnModePlan.addEventListener('click', () => {
          this.setWorkspaceMode('plan');
        });
      }
      if (this.btnModeComp) {
        this.btnModeComp.addEventListener('click', () => {
          this.setWorkspaceMode('composition');
        });
      }

      // Validate / Lock Shot Button
      if (this.btnCompValidateShot) {
        this.btnCompValidateShot.addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleValidateShot();
        });
      }

      // Try / Take Selector
      if (this.selectCompShotTake) {
        this.selectCompShotTake.addEventListener('click', (e) => {
          e.stopPropagation();
        });
        this.selectCompShotTake.addEventListener('change', async (e) => {
          const chosenPath = e.target.value;
          const shot = this.player.currentShot || this.player.getShotAtTime(this.player.currentTime);
          if (!shot || !chosenPath) return;
          if (shot.video_path === chosenPath) return;

          this.player.pushHistory(`Cambiar toma activa en plano #${shot.id}`);
          shot.video_path = chosenPath;
          this.player.setDirty(true);

          if (this.compVideoPlayer) {
            this.compVideoPlayer.setAttribute('data-loaded-path', chosenPath);
            this.compVideoPlayer.src = toMediaUrl(chosenPath);
            const localTime = Math.max(0, this.player.currentTime - shot.start_time);
            this.compVideoPlayer.currentTime = localTime;
            if (this.player.state === 'FORWARD') {
              this.compVideoPlayer.play().catch(() => {});
            } else {
              this.compVideoPlayer.pause();
            }
          }

          this.syncTakePromptPopover(shot);

          if (typeof this.player.saveProject === 'function') {
            await this.player.saveProject();
          }
        });
      }

      // Import new Try button
      if (this.btnCompAddTake) {
        this.btnCompAddTake.addEventListener('click', async (e) => {
          e.stopPropagation();
          const shot = this.player.currentShot || this.player.getShotAtTime(this.player.currentTime);
          if (!shot) return;
          if (!window.electronAPI || !window.electronAPI.openVideoDialog) return;

          const res = await window.electronAPI.openVideoDialog({
            title: `Importar nuevo vídeo / Try para Plano #${shot.id} (${shot.title || shot.name || ''})`
          });
          if (res && !res.canceled && res.filePath) {
            if (!Array.isArray(shot.video_clips)) {
              shot.video_clips = shot.video_path ? [shot.video_path] : [];
            }
            if (!shot.video_clips.includes(res.filePath)) {
              shot.video_clips.push(res.filePath);
            }
            shot.video_path = res.filePath;
            this.lastTakeShotId = null; // force re-render
            this.updateTakeSelector(shot);
            this.syncCompositionView(this.player.currentTime);
            this.player.setDirty(true);
            if (typeof this.player.saveProject === 'function') {
              await this.player.saveProject();
            }
          }
        });
      }

      // Take Prompt Popover toggle
      if (this.btnCompPromptPopover) {
        this.btnCompPromptPopover.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!this.compPromptPopover) return;
          const isHidden = this.compPromptPopover.style.display === 'none' || !this.compPromptPopover.style.display;
          if (isHidden) {
            this.compPromptPopover.style.display = 'flex';
            const shot = this.player.currentShot || this.player.getShotAtTime(this.player.currentTime);
            this.syncTakePromptPopover(shot);
            if (this.popoverPromptTextarea) {
              this.popoverPromptTextarea.focus();
            }
          } else {
            this.compPromptPopover.style.display = 'none';
          }
        });
      }

      if (this.btnClosePromptPopover) {
        this.btnClosePromptPopover.addEventListener('click', (e) => {
          e.stopPropagation();
          if (this.compPromptPopover) {
            this.compPromptPopover.style.display = 'none';
          }
        });
      }

      // Copy Prompt
      if (this.btnCopyPopoverPrompt) {
        this.btnCopyPopoverPrompt.addEventListener('click', (e) => {
          e.stopPropagation();
          if (!this.popoverPromptTextarea) return;
          const text = this.popoverPromptTextarea.value || '';
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).catch(() => {});
          }
          this.showPopoverSavedBadge('✓ Copiado');
        });
      }

      // Save Popover Prompt
      if (this.btnSavePopoverPrompt) {
        this.btnSavePopoverPrompt.addEventListener('click', async (e) => {
          e.stopPropagation();
          const shot = this.player.currentShot || this.player.getShotAtTime(this.player.currentTime);
          if (!shot) return;
          const currentClip = shot.video_path || (shot.video_clips && shot.video_clips[0]) || '';
          if (!shot.take_prompts) shot.take_prompts = {};
          const val = this.popoverPromptTextarea ? this.popoverPromptTextarea.value : '';
          if (currentClip) {
            shot.take_prompts[currentClip] = val;
          }
          shot.prompt = val;
          this.player.pushHistory(`Guardar prompt de toma en plano #${shot.id}`);
          this.player.setDirty(true);
          this.showPopoverSavedBadge('✓ Guardado');
          if (this.compPromptIndicatorDot) {
            this.compPromptIndicatorDot.style.display = (val && val.trim().length > 0) ? 'inline' : 'none';
          }
          if (typeof this.player.saveProject === 'function') {
            await this.player.saveProject();
          }
        });
      }

      if (this.popoverPromptTextarea) {
        this.popoverPromptTextarea.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            if (this.btnSavePopoverPrompt) this.btnSavePopoverPrompt.click();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            if (this.compPromptPopover) this.compPromptPopover.style.display = 'none';
          }
        });
        this.popoverPromptTextarea.addEventListener('input', () => {
          const shot = this.player.currentShot || this.player.getShotAtTime(this.player.currentTime);
          if (!shot) return;
          const currentClip = shot.video_path || (shot.video_clips && shot.video_clips[0]) || '';
          if (!shot.take_prompts) shot.take_prompts = {};
          const val = this.popoverPromptTextarea.value;
          if (currentClip) {
            shot.take_prompts[currentClip] = val;
          }
          shot.prompt = val;
          this.player.setDirty(true);
          if (this.compPromptIndicatorDot) {
            this.compPromptIndicatorDot.style.display = (val && val.trim().length > 0) ? 'inline' : 'none';
          }
        });
      }
    }

    /**
     * Switch between Plan Mode and Composition / Rodaje Mode
     * @param {'plan'|'composition'} mode
     */
    setWorkspaceMode(mode) {
      this.player.workspaceMode = mode === 'composition' ? 'composition' : 'plan';
      const isRodaje = this.player.workspaceMode === 'composition';

      if (this.btnModePlan) {
        this.btnModePlan.classList.toggle('active', !isRodaje);
      }
      if (this.btnModeComp) {
        this.btnModeComp.classList.toggle('active', isRodaje);
      }
      if (this.mainWorkspace) {
        this.mainWorkspace.classList.toggle('mode-composition-active', isRodaje);
      }
      if (this.compViewerStage) {
        this.compViewerStage.style.display = isRodaje ? 'flex' : 'none';
      }
      if (this.player.sideInspector) {
        this.player.sideInspector.style.display = isRodaje ? 'none' : 'flex';
      }

      const watermark = document.getElementById('viewer-watermark');
      if (watermark) {
        watermark.textContent = isRodaje
          ? 'PLANIFICACIÓN · KEYFRAME T0'
          : (this.player.mode === 'MODE_B' ? 'MODO B · STORYBOARD DINÁMICO' : 'MODO A · ANIMATIC MASTER');
      }

      // Update timeline track header (🎬 Tomas vs 🎞️ Planos)
      const trackIcon = document.getElementById('track-shots-icon');
      const trackName = document.getElementById('track-shots-name');
      if (trackIcon) trackIcon.textContent = isRodaje ? '🎬' : '🎞️';
      if (trackName) trackName.textContent = isRodaje ? 'Tomas' : 'Planos';

      if (window.timelineEngine && typeof window.timelineEngine.setTimelineMode === 'function') {
        window.timelineEngine.setTimelineMode(isRodaje ? 'takes' : 'shots');
      }

      if (isRodaje) {
        if (this.player.keyframeCanvas) {
          this.player.keyframeCanvas.style.display = 'block';
        }
        if (this.player.videoPreview && this.player.mode === 'MODE_B') {
          this.player.videoPreview.style.display = 'none';
        }
        this.syncCompositionView(this.player.currentTime);
      } else {
        if (this.compVideoPlayer) {
          this.compVideoPlayer.pause();
        }
        if (this.compPromptPopover) {
          this.compPromptPopover.style.display = 'none';
        }
        if (this.player.mode === 'MODE_A' && this.player.videoPreview) {
          this.player.videoPreview.style.display = 'block';
          if (this.player.keyframeCanvas) this.player.keyframeCanvas.style.display = 'none';
        }
      }
      this.player.broadcastState();
    }

    showPopoverSavedBadge(text = '✓ Guardado') {
      const el = this.popoverPromptSavedStatus;
      if (el) {
        el.textContent = text;
        el.style.display = 'inline';
        clearTimeout(this._popoverBadgeTimeout);
        this._popoverBadgeTimeout = setTimeout(() => {
          if (el) el.style.display = 'none';
        }, 2000);
      }
    }

    syncTakePromptPopover(shot) {
      if (!shot) shot = this.player.currentShot || this.player.getShotAtTime(this.player.currentTime);
      if (!shot) return;

      let p = '';
      const t = this.player.currentTime;

      if (Array.isArray(shot.subtakes) && shot.subtakes.length > 0) {
        const activeSub = shot.subtakes.find((s) => t >= s.start_time && t < s.end_time) || shot.subtakes[0];
        if (activeSub) {
          const subLabel = activeSub.name || `Subtoma ${activeSub.id}`;
          p = activeSub.prompt || '';
          if (this.popoverPromptBadge) {
            this.popoverPromptBadge.textContent = `#${String(shot.id).padStart(2, '0')}${activeSub.id ? activeSub.id.toUpperCase() : ''} · ${subLabel}`;
          }
          if (this.popoverPromptClipName) {
            const fn = (activeSub.video_path || '').split('/').pop() || subLabel;
            this.popoverPromptClipName.textContent = `${subLabel}: ${fn}`;
          }
        }
      }

      if (!p) {
        const currentClip = shot.video_path || (shot.video_clips && shot.video_clips.length > 0 ? shot.video_clips[shot.video_clips.length - 1] : '');
        const filename = currentClip ? currentClip.split('/').pop() : 'Sin toma';
        const clips = Array.isArray(shot.video_clips) ? shot.video_clips : (shot.video_path ? [shot.video_path] : []);
        let takeIdx = clips.indexOf(currentClip);
        if (takeIdx < 0 && clips.length > 0) takeIdx = clips.length - 1;
        const takeNum = takeIdx >= 0 ? (takeIdx + 1) : 1;

        if (this.popoverPromptBadge) {
          this.popoverPromptBadge.textContent = `#${String(shot.id).padStart(2, '0')} · Toma ${takeNum}`;
        }
        if (this.popoverPromptClipName) {
          this.popoverPromptClipName.textContent = `Toma ${takeNum}: ${filename}`;
        }

        if (shot.take_prompts && currentClip && shot.take_prompts[currentClip]) {
          p = shot.take_prompts[currentClip];
        } else if (shot.take_prompts && shot.take_prompts[`v${takeNum}`]) {
          p = shot.take_prompts[`v${takeNum}`];
        } else if (shot.prompt) {
          p = shot.prompt;
        }
      }

      if (this.popoverPromptTextarea) {
        this.popoverPromptTextarea.value = p || '';
      }

      if (this.compPromptIndicatorDot) {
        const hasPrompt = p && p.trim().length > 0;
        this.compPromptIndicatorDot.style.display = hasPrompt ? 'inline' : 'none';
      }
    }

    syncCompositionView(time) {
      if (this.player.workspaceMode !== 'composition') return;
      const t = typeof time === 'number' ? time : this.player.currentTime;
      const shot = this.player.getShotAtTime(t);

      if (this.compStageShotId && shot) {
        let shotIdText = `#${String(shot.id).padStart(2, '0')}`;
        if (Array.isArray(shot.subtakes) && shot.subtakes.length > 0) {
          const activeSub = shot.subtakes.find((s) => t >= s.start_time && t < s.end_time) || shot.subtakes[0];
          if (activeSub && activeSub.id) {
            shotIdText = `#${String(shot.id).padStart(2, '0')}${activeSub.id.toUpperCase()}`;
          }
        }
        this.compStageShotId.textContent = shotIdText;
      }
      if (this.compStageShotTitle && shot) {
        const cleanTitle = extractCleanTitle(shot.title || shot.name, shot.id);
        this.compStageShotTitle.textContent = cleanTitle || 'Sin Título';
      }

      if (this.compPromptIndicatorDot) {
        const hasNote = shot && shot.director_notes && shot.director_notes.trim().length > 0;
        this.compPromptIndicatorDot.style.display = hasNote ? 'inline' : 'none';
      }

      if (this.popoverPromptBadge && shot) {
        this.popoverPromptBadge.textContent = `#${String(shot.id).padStart(2, '0')}`;
      }

      this.updateValidateShotButtons(shot);
      this.updateTakeSelector(shot);

      if (this.compPromptPopover && this.compPromptPopover.style.display !== 'none') {
        if (this.popoverPromptTextarea && document.activeElement !== this.popoverPromptTextarea && shot) {
          this.syncTakePromptPopover(shot);
        }
      } else {
        this.syncTakePromptPopover(shot);
      }

      if (this.player.shotDirectorNotesInput && document.activeElement !== this.player.shotDirectorNotesInput && shot) {
        this.player.shotDirectorNotesInput.value = shot.director_notes || '';
      }

      const hasVideo = shot && shot.video_path;
      if (hasVideo) {
        if (this.compNoRenderBox) {
          this.compNoRenderBox.style.display = 'none';
        }
        if (this.compVideoPlayer) {
          this.compVideoPlayer.style.display = 'block';
          const expectedSrc = toMediaUrl(shot.video_path);
          if (this.compVideoPlayer.getAttribute('data-loaded-path') !== shot.video_path) {
            this.compVideoPlayer.setAttribute('data-loaded-path', shot.video_path);
            this.compVideoPlayer.src = expectedSrc;
          }
          this.compVideoPlayer.muted = true;

          const localTime = Math.max(0, t - shot.start_time);
          if (Math.abs(this.compVideoPlayer.currentTime - localTime) > 0.15) {
            this.compVideoPlayer.currentTime = localTime;
          }

          if (this.player.state === 'FORWARD') {
            if (this.compVideoPlayer.paused) {
              this.compVideoPlayer.play().catch(() => {});
            }
          } else {
            if (!this.compVideoPlayer.paused) {
              this.compVideoPlayer.pause();
            }
          }
        }
      } else {
        if (this.compNoRenderBox) {
          this.compNoRenderBox.style.display = 'flex';
        }
        if (this.compVideoPlayer) {
          this.compVideoPlayer.style.display = 'none';
          if (!this.compVideoPlayer.paused) {
            this.compVideoPlayer.pause();
          }
        }

        // Auto-stop if playing into unrendered shot in composition mode
        if (this.player.state === 'FORWARD') {
          this.player.pause();
        }
      }
    }

    renderCompositionView() {
      this.syncCompositionView(this.player.currentTime);
    }

    async toggleValidateShot(targetShot = null) {
      const shot = targetShot || this.player.currentShot || this.player.getShotAtTime(this.player.currentTime);
      if (!shot) return;

      const isCurrentlyApproved = shot.director_status === 'approved' || shot.is_locked === true;

      if (!isCurrentlyApproved) {
        this.player.pushHistory(`Validar toma y fijar plano #${shot.id}`);
        shot.director_status = 'approved';
        shot.is_locked = true;
        shot.director_notes = '';

        if (this.popoverPromptTextarea) this.popoverPromptTextarea.value = '';
        if (this.player.shotDirectorNotesInput) this.player.shotDirectorNotesInput.value = '';
        if (this.compPromptIndicatorDot) this.compPromptIndicatorDot.style.display = 'none';
        if (this.compPromptPopover) this.compPromptPopover.style.display = 'none';

        this.updateValidateShotButtons(shot);
        this.updateTakeSelector(shot);

        if (window.timelineEngine) {
          const s = window.timelineEngine.shots.find((sh) => sh.id === shot.id);
          if (s) {
            s.director_status = 'approved';
            s.is_locked = true;
            s.director_notes = '';
          }
          window.timelineEngine.renderTrackShots();
        }

        this.player.setDirty(true);
        if (typeof this.player.saveProject === 'function') {
          await this.player.saveProject();
        }
        this.player.showSaveBadge();
      } else {
        this.player.pushHistory(`Desbloquear plano #${shot.id}`);
        shot.director_status = 'review';
        shot.is_locked = false;

        this.updateValidateShotButtons(shot);
        this.updateTakeSelector(shot);

        if (window.timelineEngine) {
          const s = window.timelineEngine.shots.find((sh) => sh.id === shot.id);
          if (s) {
            s.director_status = 'review';
            s.is_locked = false;
          }
          window.timelineEngine.renderTrackShots();
        }

        this.player.setDirty(true);
        if (typeof this.player.saveProject === 'function') {
          await this.player.saveProject();
        }
        this.player.showSaveBadge();
      }
    }

    updateValidateShotButtons(shot) {
      if (!shot) return;
      const isApproved = shot.director_status === 'approved' || shot.is_locked === true;

      if (this.btnCompValidateShot) {
        if (isApproved) {
          this.btnCompValidateShot.classList.add('validated');
          this.btnCompValidateShot.title = 'Toma fijada y aprobada (Clic para desbloquear y reabrir)';
          if (this.compValidateLabel) this.compValidateLabel.textContent = 'Fijada';
        } else {
          this.btnCompValidateShot.classList.remove('validated');
          this.btnCompValidateShot.title = 'Validar toma: fija el plano como aprobado y limpia notas pendientes';
          if (this.compValidateLabel) this.compValidateLabel.textContent = 'Validar';
        }
      }
    }

    updateTakeSelector(shot) {
      if (!this.selectCompShotTake) return;

      const currentShotId = shot ? shot.id : null;
      const currentVideoPath = shot ? shot.video_path : null;

      const clips = [];
      if (shot && Array.isArray(shot.video_clips)) {
        shot.video_clips.forEach((p) => {
          if (p && !clips.includes(p)) clips.push(p);
        });
      }
      if (shot && shot.video_path && !clips.includes(shot.video_path)) {
        clips.push(shot.video_path);
      }

      const currentOptionsCount = this.selectCompShotTake.options ? this.selectCompShotTake.options.length : 0;
      const needsRebuild = (this.lastTakeShotId !== currentShotId || currentOptionsCount !== clips.length || currentOptionsCount === 0);

      if (needsRebuild) {
        this.lastTakeShotId = currentShotId;
        this.selectCompShotTake.innerHTML = '';

        if (!shot) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'Sin plano';
          this.selectCompShotTake.appendChild(opt);
          this.selectCompShotTake.disabled = true;
          return;
        }

        if (clips.length === 0) {
          const opt = document.createElement('option');
          opt.value = '';
          opt.textContent = 'Sin renders';
          this.selectCompShotTake.appendChild(opt);
          this.selectCompShotTake.disabled = true;
          return;
        }

        this.selectCompShotTake.disabled = false;
        const totalTakes = clips.length;

        clips.forEach((clipPath, idx) => {
          const opt = document.createElement('option');
          opt.value = clipPath;
          const takeNum = idx + 1;
          let label = `Try ${takeNum}/${totalTakes}`;
          if (clipPath.includes('v1_initial_takes') || (idx === 0 && totalTakes > 1)) {
            label += ' (V1 Inicial)';
          } else if (idx === totalTakes - 1 && totalTakes > 1) {
            label += ` (V${takeNum} Actual)`;
          } else if (totalTakes > 1) {
            label += ` (V${takeNum})`;
          }
          opt.textContent = label;
          if (clipPath === shot.video_path) {
            opt.selected = true;
          }
          this.selectCompShotTake.appendChild(opt);
        });
      }

      if (currentVideoPath && this.selectCompShotTake.value !== currentVideoPath) {
        this.selectCompShotTake.value = currentVideoPath;
      }
    }

    play(speed = 1.0) {
      if (this.compVideoPlayer && this.compVideoPlayer.style.display !== 'none') {
        this.compVideoPlayer.playbackRate = speed;
        this.compVideoPlayer.play().catch(() => {});
      }
    }

    pause() {
      if (this.compVideoPlayer && !this.compVideoPlayer.paused) {
        this.compVideoPlayer.pause();
      }
    }
  }

  return TakesManager;
});
