/**
 * preview_manager.js — Video Preview Versions & Local FFmpeg Animatic Generator
 * Suite: Timeline Director («La Mesa de Dirección de la Lira»)
 *
 * Encapsulates:
 * - Preview version discovery, listing & active version tracking
 * - Local animatic preview rendering via FFmpeg (IPC generateLocalPreview)
 * - Progress tracking & UI updates
 * - Quick-switcher dropdown in header
 * - Unified Monitor Dropdown (Mode A video versions vs Mode B Storyboard)
 */

(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory();
  } else {
    root.PreviewManager = factory();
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

  class PreviewManager {
    /**
     * @param {object} player - Reference to parent DualPlayerEngine
     */
    constructor(player) {
      this.player = player;
      this._isGeneratingPreview = false;
      this._previewVersionsData = [];

      // DOM Elements
      this.btnOpenPreviewManager = null;
      this.btnProjectPreviewVersions = null;
      this.btnProjectGeneratePreview = null;
      this.modalPreviewVersions = null;
      this.btnClosePreviewModal = null;
      this.btnCancelPreviewModal = null;
      this.selectPreviewVersion = null;
      this.btnRefreshPreviewList = null;
      this.btnStartGeneratePreview = null;
      this.previewVersionsList = null;
      this.previewVersionsCount = null;
      this.previewActiveName = null;
      this.previewActiveDetails = null;

      // Generator form & progress
      this.previewGenLabel = null;
      this.previewGenRes = null;
      this.previewGenFps = null;
      this.previewGenBurnSubs = null;
      this.previewGenProgressBox = null;
      this.previewProgressStatus = null;
      this.previewProgressBar = null;
      this.previewProgressPercent = null;
      this.previewProgressInfo = null;

      // Monitor Dropdown
      this.btnMonitorMenu = null;
      this.monitorDropdownMenu = null;
      this.monitorIcon = null;
      this.monitorCurrentDisplay = null;
      this.monitorPreviewVersionsList = null;
      this.btnMonitorSelectModeB = null;
      this.monitorModeBRadio = null;
      this.btnMonitorOpenPreviewMgr = null;
      this.btnMonitorGeneratePreview = null;
    }

    init() {
      if (typeof document === 'undefined') return;

      // Cache DOM Elements
      this.btnOpenPreviewManager = document.getElementById('btn-open-preview-manager');
      this.btnProjectPreviewVersions = document.getElementById('btn-project-preview-versions');
      this.btnProjectGeneratePreview = document.getElementById('btn-project-generate-preview');
      this.modalPreviewVersions = document.getElementById('modal-preview-versions');
      this.btnClosePreviewModal = document.getElementById('btn-close-preview-modal');
      this.btnCancelPreviewModal = document.getElementById('btn-cancel-preview-modal');
      this.selectPreviewVersion = document.getElementById('select-preview-version');
      this.btnRefreshPreviewList = document.getElementById('btn-refresh-preview-list');
      this.btnStartGeneratePreview = document.getElementById('btn-start-generate-preview');
      this.previewVersionsList = document.getElementById('preview-versions-list');
      this.previewVersionsCount = document.getElementById('preview-versions-count');
      this.previewActiveName = document.getElementById('preview-active-name');
      this.previewActiveDetails = document.getElementById('preview-active-details');

      this.previewGenLabel = document.getElementById('preview-gen-label');
      this.previewGenRes = document.getElementById('preview-gen-res');
      this.previewGenFps = document.getElementById('preview-gen-fps');
      this.previewGenBurnSubs = document.getElementById('preview-gen-burn-subs');
      this.previewGenProgressBox = document.getElementById('preview-gen-progress-box');
      this.previewProgressStatus = document.getElementById('preview-progress-status');
      this.previewProgressBar = document.getElementById('preview-progress-bar');
      this.previewProgressPercent = document.getElementById('preview-progress-percent');
      this.previewProgressInfo = document.getElementById('preview-progress-info');

      this.btnMonitorMenu = document.getElementById('btn-monitor-menu');
      this.monitorDropdownMenu = document.getElementById('monitor-dropdown-menu');
      this.monitorIcon = document.getElementById('monitor-icon');
      this.monitorCurrentDisplay = document.getElementById('monitor-current-display');
      this.monitorPreviewVersionsList = document.getElementById('monitor-preview-versions-list');
      this.btnMonitorSelectModeB = document.getElementById('btn-monitor-select-mode-b');
      this.monitorModeBRadio = document.getElementById('monitor-mode-b-radio');
      this.btnMonitorOpenPreviewMgr = document.getElementById('btn-monitor-open-preview-mgr');
      this.btnMonitorGeneratePreview = document.getElementById('btn-monitor-generate-preview');

      this.bindEvents();
    }

    bindEvents() {
      // 1. Modal open/close triggers
      if (this.btnOpenPreviewManager) {
        this.btnOpenPreviewManager.addEventListener('click', () => this.openPreviewVersionsModal());
      }
      if (this.btnProjectPreviewVersions) {
        this.btnProjectPreviewVersions.addEventListener('click', () => {
          if (this.player.projectDropdownMenu) this.player.projectDropdownMenu.style.display = 'none';
          this.openPreviewVersionsModal();
        });
      }
      if (this.btnProjectGeneratePreview) {
        this.btnProjectGeneratePreview.addEventListener('click', () => {
          if (this.player.projectDropdownMenu) this.player.projectDropdownMenu.style.display = 'none';
          this.openPreviewVersionsModal(true);
        });
      }

      if (this.btnClosePreviewModal) {
        this.btnClosePreviewModal.addEventListener('click', () => this.closePreviewVersionsModal());
      }
      if (this.btnCancelPreviewModal) {
        this.btnCancelPreviewModal.addEventListener('click', () => this.closePreviewVersionsModal());
      }
      if (this.modalPreviewVersions) {
        this.modalPreviewVersions.addEventListener('click', (e) => {
          if (e.target === this.modalPreviewVersions) this.closePreviewVersionsModal();
        });
      }

      // 2. Quick Switcher in Header
      if (this.selectPreviewVersion) {
        this.selectPreviewVersion.addEventListener('change', () => {
          const targetPath = this.selectPreviewVersion.value;
          if (targetPath) {
            this.switchPreviewVersion(targetPath);
          }
        });
      }

      // 3. Refresh Versions Button in Modal
      if (this.btnRefreshPreviewList) {
        this.btnRefreshPreviewList.addEventListener('click', () => this.refreshPreviewVersions());
      }

      // 4. Start Local Generation Button
      if (this.btnStartGeneratePreview) {
        this.btnStartGeneratePreview.addEventListener('click', () => this.startLocalPreviewGeneration());
      }

      // 5. FFmpeg Progress Listener from Main Process
      if (window.electronAPI && typeof window.electronAPI.onPreviewProgress === 'function') {
        window.electronAPI.onPreviewProgress((data) => {
          this.handlePreviewProgress(data);
        });
      }

      // 6. Monitor Dropdown Menu
      if (this.btnMonitorMenu && this.monitorDropdownMenu) {
        this.btnMonitorMenu.addEventListener('click', (e) => {
          e.stopPropagation();
          const isOpen = this.monitorDropdownMenu.style.display === 'block';
          if (isOpen) {
            this.closeMonitorMenu();
          } else {
            this.openMonitorMenu();
          }
        });

        if (typeof window !== 'undefined') {
          window.addEventListener('click', (e) => {
            if (this.monitorDropdownMenu && !this.monitorDropdownMenu.contains(e.target) && e.target !== this.btnMonitorMenu) {
              this.closeMonitorMenu();
            }
          });

          window.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
              this.closeMonitorMenu();
            }
          });
        }
      }

      if (this.btnMonitorSelectModeB) {
        this.btnMonitorSelectModeB.addEventListener('click', () => {
          this.closeMonitorMenu();
          this.player.setMode('MODE_B');
        });
      }

      if (this.btnMonitorOpenPreviewMgr) {
        this.btnMonitorOpenPreviewMgr.addEventListener('click', () => {
          this.closeMonitorMenu();
          this.openPreviewVersionsModal();
        });
      }

      if (this.btnMonitorGeneratePreview) {
        this.btnMonitorGeneratePreview.addEventListener('click', () => {
          this.closeMonitorMenu();
          this.openPreviewVersionsModal(true);
        });
      }
    }

    openMonitorMenu() {
      if (typeof this.player.closeProjectMenu === 'function') {
        this.player.closeProjectMenu();
      }
      if (!this.monitorDropdownMenu) return;
      this.monitorDropdownMenu.style.display = 'block';
      if (this.btnMonitorMenu) {
        this.btnMonitorMenu.classList.add('active');
      }
    }

    closeMonitorMenu() {
      if (!this.monitorDropdownMenu) return;
      this.monitorDropdownMenu.style.display = 'none';
      if (this.btnMonitorMenu) {
        this.btnMonitorMenu.classList.remove('active');
      }
    }

    updateMonitorDropdownDisplay() {
      if (!this.monitorCurrentDisplay || !this.monitorIcon) return;

      if (this.player.mode === 'MODE_B') {
        this.monitorIcon.textContent = '🖼️';
        this.monitorCurrentDisplay.textContent = 'Storyboard Dinámico';
        if (this.monitorModeBRadio) this.monitorModeBRadio.textContent = '●';
        if (this.btnMonitorSelectModeB) this.btnMonitorSelectModeB.classList.add('selected');
        if (this.monitorPreviewVersionsList) {
          const radios = this.monitorPreviewVersionsList.querySelectorAll('.item-radio');
          radios.forEach((r) => { r.textContent = '○'; });
          const items = this.monitorPreviewVersionsList.querySelectorAll('.monitor-version-item');
          items.forEach((it) => it.classList.remove('selected'));
        }
      } else {
        this.monitorIcon.textContent = '📺';
        if (this.monitorModeBRadio) this.monitorModeBRadio.textContent = '○';
        if (this.btnMonitorSelectModeB) this.btnMonitorSelectModeB.classList.remove('selected');

        const versions = this._previewVersionsData || [];
        const curPath = (this.player.media && (this.player.media.video_preview || this.player.media.videoPreview)) || '';
        const activeVer = versions.find((v) => v.isActive) || versions.find((v) => v.path === curPath);

        let displayName = 'Sin vídeo';
        if (activeVer) {
          displayName = activeVer.label || activeVer.name;
          if (displayName.toLowerCase().includes('master')) {
            displayName = 'Master Original';
          }
        } else if (curPath) {
          const basename = curPath.split(/[\\/]/).pop().replace(/\.mp4$/i, '');
          displayName = basename.toLowerCase().includes('master') ? 'Master Original' : basename;
        }

        if (displayName.length > 20) {
          displayName = displayName.substring(0, 18) + '…';
        }
        this.monitorCurrentDisplay.textContent = displayName;

        if (this.monitorPreviewVersionsList) {
          const items = this.monitorPreviewVersionsList.querySelectorAll('.monitor-version-item');
          items.forEach((it, idx) => {
            const ver = versions[idx];
            const isAct = ver && (ver.isActive || ver.path === curPath);
            const radio = it.querySelector('.item-radio');
            if (radio) radio.textContent = isAct ? '●' : '○';
            it.classList.toggle('selected', !!isAct);
          });
        }
      }
    }

    openPreviewVersionsModal(focusGenerator = false) {
      if (!this.modalPreviewVersions) return;
      this.refreshPreviewVersions();
      this.modalPreviewVersions.style.display = 'flex';
      if (focusGenerator && this.previewGenLabel) {
        setTimeout(() => this.previewGenLabel.focus(), 50);
      }
    }

    closePreviewVersionsModal() {
      if (this.modalPreviewVersions) {
        this.modalPreviewVersions.style.display = 'none';
      }
    }

    async refreshPreviewVersions() {
      if (!window.electronAPI || typeof window.electronAPI.listPreviewVersions !== 'function') return;

      try {
        const curPath = (this.player.media && (this.player.media.video_preview || this.player.media.videoPreview)) || '';
        const res = await window.electronAPI.listPreviewVersions({
          currentPreviewPath: curPath,
          projectPath: this.player.projectPath
        });

        if (!res || !res.success) {
          this._previewVersionsData = [];
          if (this.previewVersionsCount) {
            this.previewVersionsCount.textContent = '0';
          }
          if (this.previewActiveName) {
            this.previewActiveName.textContent = curPath ? curPath.split(/[\\/]/).pop() : 'Ninguno';
          }
          if (this.previewActiveDetails) {
            this.previewActiveDetails.textContent = this.player.projectPath
              ? 'No se encontraron versiones de preview para este proyecto.'
              : 'Abre o crea un proyecto para gestionar versiones de vídeo.';
          }
          if (this.selectPreviewVersion) {
            this.selectPreviewVersion.innerHTML = '<option value="">Sin versiones detectadas</option>';
          }
          if (this.previewVersionsList) {
            this.previewVersionsList.innerHTML = '<div class="version-meta-text" style="padding:12px;text-align:center;">No se encontró carpeta de preview</div>';
          }
          this.updateMonitorDropdownDisplay();
          return;
        }

        const versions = Array.isArray(res.versions) ? res.versions : [];
        this._previewVersionsData = versions;

        if (this.previewVersionsCount) {
          this.previewVersionsCount.textContent = String(versions.length);
        }

        // Quick-Switcher in Header
        if (this.selectPreviewVersion) {
          this.selectPreviewVersion.innerHTML = '';
          if (versions.length === 0) {
            const opt = document.createElement('option');
            opt.value = '';
            opt.textContent = 'Sin versiones disponibles';
            this.selectPreviewVersion.appendChild(opt);
          } else {
            for (const ver of versions) {
              const opt = document.createElement('option');
              opt.value = ver.path;
              opt.textContent = `${ver.label || ver.name} (${ver.sizeFormatted})`;
              if (ver.isActive) {
                opt.selected = true;
              }
              this.selectPreviewVersion.appendChild(opt);
            }
          }
        }

        // Active Box in Modal
        const activeVer = versions.find((v) => v.isActive);
        if (this.previewActiveName) {
          this.previewActiveName.textContent = activeVer ? activeVer.name : (curPath ? curPath.split(/[\\/]/).pop() : 'Ninguno asignado');
        }
        if (this.previewActiveDetails) {
          if (activeVer) {
            this.previewActiveDetails.textContent = `${activeVer.sizeFormatted} · ${activeVer.mtime ? new Date(activeVer.mtime).toLocaleString() : ''} · ${activeVer.path}`;
          } else if (curPath) {
            this.previewActiveDetails.textContent = `Archivo actual: ${curPath}`;
          } else {
            this.previewActiveDetails.textContent = 'Selecciona una versión de la lista o genera una nueva con FFmpeg en local.';
          }
        }

        // List Cards in Modal
        if (this.previewVersionsList) {
          this.previewVersionsList.innerHTML = '';
          if (versions.length === 0) {
            this.previewVersionsList.innerHTML = '<div class="version-meta-text" style="padding:16px;text-align:center;color:var(--text-muted);">No hay vídeos de preview en el directorio. ¡Genera el primero!</div>';
          } else {
            for (const ver of versions) {
              const card = document.createElement('div');
              card.className = `preview-version-card ${ver.isActive ? 'is-active' : ''}`;

              const mainCol = document.createElement('div');
              mainCol.className = 'version-card-main';

              const topRow = document.createElement('div');
              topRow.className = 'version-card-top';

              const tag = document.createElement('span');
              tag.className = 'version-tag-pill';
              const vMatch = ver.name.match(/v(\d+)/i);
              tag.textContent = ver.name.toLowerCase().includes('master') ? 'MASTER' : (vMatch ? `v${vMatch[1]}` : 'REV');

              const nameSpan = document.createElement('span');
              nameSpan.className = 'version-name-label';
              nameSpan.title = ver.path;
              nameSpan.textContent = ver.name;

              topRow.appendChild(tag);
              topRow.appendChild(nameSpan);

              const meta = document.createElement('div');
              meta.className = 'version-meta-text';
              const dateStr = ver.mtime ? new Date(ver.mtime).toLocaleString() : '';
              meta.textContent = `${ver.sizeFormatted} · Modificado: ${dateStr}`;

              mainCol.appendChild(topRow);
              mainCol.appendChild(meta);

              const actionsCol = document.createElement('div');
              actionsCol.className = 'version-actions';

              if (ver.isActive) {
                const activeBadge = document.createElement('span');
                activeBadge.className = 'badge-version-active';
                activeBadge.textContent = 'ACTIVA';
                actionsCol.appendChild(activeBadge);
              } else {
                const btnActivate = document.createElement('button');
                btnActivate.type = 'button';
                btnActivate.className = 'btn-activate-version';
                btnActivate.textContent = 'Activar';
                btnActivate.title = `Conmutar reproducción a ${ver.name}`;
                btnActivate.addEventListener('click', () => {
                  this.switchPreviewVersion(ver.path);
                });
                actionsCol.appendChild(btnActivate);
              }

              card.appendChild(mainCol);
              card.appendChild(actionsCol);
              this.previewVersionsList.appendChild(card);
            }
          }
        }

        // Populate Unified Monitor Dropdown
        if (this.monitorPreviewVersionsList) {
          this.monitorPreviewVersionsList.innerHTML = '';
          if (versions.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'dropdown-empty-text';
            empty.style.padding = '8px 12px';
            empty.style.color = 'var(--text-muted)';
            empty.style.fontSize = '11px';
            empty.textContent = 'Sin versiones disponibles';
            this.monitorPreviewVersionsList.appendChild(empty);
          } else {
            for (const ver of versions) {
              const btn = document.createElement('button');
              btn.type = 'button';
              btn.className = `dropdown-item monitor-version-item ${ver.isActive && this.player.mode === 'MODE_A' ? 'selected' : ''}`;

              const icon = document.createElement('span');
              icon.className = 'item-icon';
              icon.textContent = '🎞️';

              const label = document.createElement('span');
              label.className = 'item-label';
              label.textContent = ver.label || ver.name;
              label.title = `${ver.label || ver.name} (${ver.sizeFormatted})`;
              btn.title = `${ver.label || ver.name} (${ver.sizeFormatted})`;

              const size = document.createElement('span');
              size.className = 'item-shortcut';
              size.textContent = ver.sizeFormatted;

              const radio = document.createElement('span');
              radio.className = 'item-radio';
              radio.textContent = (ver.isActive && this.player.mode === 'MODE_A') ? '●' : '○';

              btn.appendChild(icon);
              btn.appendChild(label);
              btn.appendChild(size);
              btn.appendChild(radio);

              btn.addEventListener('click', () => {
                this.closeMonitorMenu();
                this.switchPreviewVersion(ver.path);
                if (this.player.mode !== 'MODE_A') {
                  this.player.setMode('MODE_A');
                }
              });

              this.monitorPreviewVersionsList.appendChild(btn);
            }
          }
        }

        // Update Monitor HUD Display
        this.updateMonitorDropdownDisplay();
      } catch (err) {
        console.warn('[PreviewManager] Error refreshing preview versions:', err);
      }
    }

    async switchPreviewVersion(newPath) {
      if (!newPath || !this.player.media) return;
      const curPath = this.player.media.video_preview || this.player.media.videoPreview || '';
      if (curPath === newPath) return;

      const savedTime = this.player.currentTime;
      const wasPlaying = this.player.isPlaying;
      if (wasPlaying) this.player.pause();

      this.player.pushHistory(`Cambiar versión preview a ${newPath.split(/[\\/]/).pop()}`);
      this.player.media.video_preview = newPath;

      if (this.player.video) {
        this.player.video.src = toMediaUrl(newPath);
        this.player.video.load();
        this.player.video.currentTime = savedTime;
        if (wasPlaying) {
          this.player.video.play().catch(() => {});
        }
      }

      this.player.setDirty(true);
      this.player.broadcastState();
      this.player.showHistoryToast(`Cargada versión: ${newPath.split(/[\\/]/).pop()}`);
      await this.refreshPreviewVersions();
    }

    async startLocalPreviewGeneration() {
      if (this._isGeneratingPreview) return;
      if (!window.electronAPI || typeof window.electronAPI.generateLocalPreview !== 'function') {
        alert('La API de generación local no está disponible en este entorno.');
        return;
      }

      this._isGeneratingPreview = true;
      if (this.btnStartGeneratePreview) {
        this.btnStartGeneratePreview.disabled = true;
        this.btnStartGeneratePreview.textContent = '⏳ Renderizando con FFmpeg...';
      }

      if (this.previewGenProgressBox) {
        this.previewGenProgressBox.style.display = 'block';
      }
      if (this.previewProgressStatus) {
        this.previewProgressStatus.textContent = 'Iniciando pipeline de montaje FFmpeg...';
      }
      if (this.previewProgressBar) {
        this.previewProgressBar.style.width = '0%';
      }
      if (this.previewProgressPercent) {
        this.previewProgressPercent.textContent = '0%';
      }
      if (this.previewProgressInfo) {
        this.previewProgressInfo.textContent = 'Analizando keyframes y duraciones de planos...';
      }

      try {
        const resChoice = (this.previewGenRes && this.previewGenRes.value) || '1920x1080';
        const [w, h] = resChoice.split('x').map(Number);
        const fps = (this.previewGenFps && Number(this.previewGenFps.value)) || this.player.fps || 30;
        const burnSubs = this.previewGenBurnSubs ? this.previewGenBurnSubs.checked : true;
        const label = (this.previewGenLabel && this.previewGenLabel.value.trim()) || undefined;

        const params = {
          projectPath: this.player.projectPath,
          projectData: this.player.serializeProject(),
          currentPreviewPath: this.player.media && (this.player.media.video_preview || this.player.media.videoPreview),
          versionLabel: label,
          resolution: { w, h },
          fps,
          burnSubtitles: burnSubs
        };

        const result = await window.electronAPI.generateLocalPreview(params);

        if (result && result.success) {
          if (this.previewProgressStatus) {
            this.previewProgressStatus.textContent = '¡Renderizado completado con éxito!';
          }
          if (this.previewProgressBar) {
            this.previewProgressBar.style.width = '100%';
          }
          if (this.previewProgressPercent) {
            this.previewProgressPercent.textContent = '100%';
          }
          if (this.previewProgressInfo) {
            this.previewProgressInfo.textContent = `${result.fileName} (${result.sizeFormatted})`;
          }

          this.player.showHistoryToast(`Nueva versión ${result.fileName} lista (${result.sizeFormatted})`);

          await this.refreshPreviewVersions();
          await this.switchPreviewVersion(result.filePath);

          if (this.previewGenLabel) {
            this.previewGenLabel.value = '';
          }

          setTimeout(() => {
            if (this.previewGenProgressBox) {
              this.previewGenProgressBox.style.display = 'none';
            }
          }, 2500);
        } else {
          const errMsg = (result && result.error) || 'Error desconocido durante la codificación';
          if (this.previewProgressStatus) {
            this.previewProgressStatus.textContent = 'Error en la generación';
          }
          if (this.previewProgressInfo) {
            this.previewProgressInfo.textContent = errMsg;
          }
          this.player.showHistoryToast(`Error al generar preview: ${errMsg}`);
        }
      } catch (err) {
        console.error('[PreviewManager] generateLocalPreview error:', err);
        if (this.previewProgressStatus) {
          this.previewProgressStatus.textContent = 'Fallo en la llamada';
        }
        if (this.previewProgressInfo) {
          this.previewProgressInfo.textContent = err.message;
        }
        this.player.showHistoryToast(`Fallo: ${err.message}`);
      } finally {
        this._isGeneratingPreview = false;
        if (this.btnStartGeneratePreview) {
          this.btnStartGeneratePreview.disabled = false;
          this.btnStartGeneratePreview.innerHTML = '<span class="btn-icon">⚡</span> Iniciar Renderizado Local';
        }
      }
    }

    handlePreviewProgress(data) {
      if (!this._isGeneratingPreview || !data) return;

      if (data.frame && this.player.totalFrames) {
        const pct = Math.min(99, Math.max(1, Math.round((data.frame / this.player.totalFrames) * 100)));
        if (this.previewProgressBar) {
          this.previewProgressBar.style.width = `${pct}%`;
        }
        if (this.previewProgressPercent) {
          this.previewProgressPercent.textContent = `${pct}%`;
        }
        if (this.previewProgressStatus) {
          this.previewProgressStatus.textContent = `Codificando con FFmpeg (${pct}%)...`;
        }
        if (this.previewProgressInfo) {
          this.previewProgressInfo.textContent = `Fotograma: ${data.frame} / ${this.player.totalFrames} | Tiempo: ${data.time || '00:00:00'}`;
        }
      } else if (data.time) {
        if (this.previewProgressInfo) {
          this.previewProgressInfo.textContent = `Tiempo codificado: ${data.time}`;
        }
      }
    }
  }

  return PreviewManager;
});
