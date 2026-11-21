# Guía de Desarrollo para Agentes — Timeline Director Suite

Este documento contiene las directrices técnicas, arquitectura y protocolos de desarrollo para agentes y desarrolladores que contribuyen al código fuente de **Timeline Director Suite** («La Mesa de Dirección de la Lira»).

---

## 1. Arquitectura del Sistema

La aplicación es un entorno de dirección cinematográfica y edición multimedia basado en **Electron**:

```text
timeline-director/
├── src/
│   ├── main/
│   │   └── main.js              # Proceso principal: ciclo de vida de ventana, protocolo media://, IPC
│   ├── preload/
│   │   └── preload.js           # Context Bridge seguro (window.electronAPI)
│   └── renderer/
│       ├── index.html           # Shell visual de la mesa de dirección
│       ├── player.js            # Núcleo: transporte, playback dual (Modo A/B), timeline, WebSocket bridge
│       ├── takes_manager.js     # Modo Rodaje: subtomas, panel de takes, prompts de vídeo
│       ├── inspector_manager.js # Panel lateral: inspectores (Plano, Acción, Voces, Reparto)
│       ├── preview_manager.js   # Versiones de preview de vídeo y animatics (FFmpeg)
│       └── timecode_utils.js    # Utilidades de SMPTE a 30 fps, cálculo de fotogramas y segundos
├── plugins/
│   └── timeline-director/       # Plugin de Antigravity (Agent Plugins 1.0.0)
│       ├── plugin.json          # Manifiesto del plugin
│       ├── mcp.json             # Declaración de servidor MCP stdio
│       ├── skills/              # Guías de uso operativo para agentes
│       └── mcp_server/server.py # Fuente física canónica del servidor MCP
└── mcp_server/
    └── server.py                # Symlink relativo -> plugins/timeline-director/mcp_server/server.py
```

---

## 2. Servidor MCP y Puente WebSocket

* **Fuente única de verdad**: El código de `server.py` reside exclusivamente en [`plugins/timeline-director/mcp_server/server.py`](file:///home/twinber/Projects/timeline-director/plugins/timeline-director/mcp_server/server.py). [`mcp_server/server.py`](file:///home/twinber/Projects/timeline-director/mcp_server/server.py) es un symlink relativo para evitar duplicación.
* **Transporte Dual**:
  1. **WebSocket en Vivo (`ws://127.0.0.1:49152`)**: Si Electron está abierto, las acciones se despachan a la interfaz gráfica vía WebSocket. Electron es la **Single Source of Truth** en este modo.
  2. **Fallback a Disco**: Si Electron está cerrado, `server.py` lee y actualiza atómicamente el archivo `project.json` en disco mediante `ProjectStateManager`.
* **Aislamiento de Proyectos**: En modo WebSocket, `server.py` no debe ejecutar escrituras duplicadas a disco sobre archivos predeterminados. Si se crea o abre otro proyecto, debe actualizar el puntero `self.disk.project_path`.

---

## 3. Almacenamiento de Datos del Usuario y Proyectos

* **Principio de Desacoplamiento**: El repositorio Git **NUNCA** debe contener proyectos de usuario ni archivos multimedia pesados (.mp4, .wav, .png).
* **Directorio de Trabajo**: Todos los proyectos y configuraciones residen en `$HOME/.timeline-director/`:
  * `config.json`: Último proyecto abierto y lista de proyectos recientes.
  * `cast_library.json`: Reparto global compartido.
  * `projects/<slug>/`: Carpeta individual de cada proyecto (`project.json`, `keyframes/`, `video/`, etc.).

---

## 4. Verificación y Suite de Tests

Toda modificación en el código debe pasar el 100% de la suite unificada:

```bash
./test_all.sh
```

### Componentes de la suite (9 suites):
1. `node test_m1.js`: Base y transporte SMPTE.
2. `node test_m2.js`: Timeline, snapping musical y parser ABC.
3. `node test_m3.js`: Storyboard Day Zero y gestión de reparto.
4. `node test_m4.js`: Protocolo y servidor MCP.
5. `python3 mcp_server/test_client.py`: Verificación de las 17 herramientas MCP.
6. `node tests/e2e/runner.js`: Suite E2E completa (206 tests en 4 tiers).
7. `node test_voice_track.js`: Pistas de voz y GANTT multilínea.
8. `node test_shortcuts.js`: Los 27 atajos de teclado.
9. `node test_preview_versions.js`: Versionado e integridad de previews de vídeo.

> [!IMPORTANT]
> **Aislamiento en Tests**: Si un test modifica el estado de un proyecto, debe operar sobre un archivo temporal o restaurar inmediatamente el estado canónico de `~/.timeline-director/projects/05-Awaken-The-Lyre/project.json` para no romper suites subsecuentes.

---

## 5. Empaquetado e Instalación del Plugin

El plugin oficial para Antigravity se ubica en [`plugins/timeline-director/`](file:///home/twinber/Projects/timeline-director/plugins/timeline-director/).

* **Validar plugin**:
  ```bash
  agy plugin validate plugins/timeline-director
  ```
* **Instalar / Reinstalar plugin**:
  ```bash
  agy plugin install plugins/timeline-director
  ```
  *(Se instala en `~/.gemini/config/plugins/timeline-director/`)*.
