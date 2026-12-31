# Timeline Director Suite 🎬✨
> **An AI-Native Non-Linear Editor (NLE) & Creative Direction Studio for Generative Video**

[![License: MIT](https://img.shields.io/badge/License-MIT-purple.svg)](LICENSE)
[![Electron](https://img.shields.io/badge/Electron-30+-47848F?logo=electron&logoColor=white)](https://electronjs.org/)
[![MCP Ready](https://img.shields.io/badge/MCP-Protocol_2.0-blueviolet.svg)](https://modelcontextprotocol.io/)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9+-blue.svg)](https://python.org/)

**Timeline Director Suite** («La Mesa de Dirección») es una estación de trabajo de escritorio profesional de código abierto construida sobre **Electron, Node.js y Python**.

Ha sido diseñada desde cero para cerrar la brecha entre la **dirección cinematográfica humana** y la **generación autónoma con agentes de IA** (Gemini, Claude, Antigravity, ComfyUI, Wan 2.1, LTX Video). Mientras los editores tradicionales (Premiere, DaVinci) son cajas negras sin API para agentes, y las herramientas de IA generativa carecen de una línea de tiempo editorial real, Timeline Director Suite une ambos mundos mediante el **Model Context Protocol (MCP)** y un puente en tiempo real por **WebSocket**.

---

## 🏛️ Arquitectura: Dual-Mode (En Vivo + Offline)

El corazón de la suite es su arquitectura de transporte desacoplada. Permite que un agente inteligente co-dirija contigo viendo los cambios al instante en tu monitor, o trabaje en segundo plano mientras la aplicación está cerrada.

```mermaid
flowchart TD
    subgraph AGENT["🤖 Entorno de Agentes IA (Gemini / Claude / Cursor)"]
        LLM["Agente IA / Co-Director"]
    end

    subgraph MCP_LAYER["⚡ Capa MCP (Python 3)"]
        MCPServer["server.py (20 Herramientas MCP)"]
    end

    subgraph DESKTOP["🖥️ Desktop Studio (Electron + Canvas)"]
        UI["Ventana de Edición en Vivo"]
        WS["Servidor WebSocket Local (ws://127.0.0.1:49152)"]
    end

    subgraph STORAGE["💾 Persistencia Local"]
        JSON[("timeline_project.json")]
    end

    LLM <== "stdio (JSON-RPC 2.0)" ==> MCPServer
    MCPServer -- "1. Modo En Vivo (latencia 0ms)" --> WS
    WS --> UI
    MCPServer -. "2. Fallback Offline (App cerrada)" .-> JSON
    UI <== "Lectura / Escritura" ==> JSON
```

### ¿Por qué MCP + WebSocket?
1. **MCP vía `stdio`:** Es el estándar por el cual los LLMs ejecutan herramientas estructuradas sin depender de redes externas ni librerías complejas.
2. **WebSocket local (`ws://127.0.0.1:49152`):** Es el cordón umbilical en tiempo real con la ventana gráfica. Cuando el agente ejecuta `director_seek(time: 42.0)` o asigna un keyframe, el cabezal, los inspectores y el lienzo del monitor saltan de inmediato ante tus ojos.
3. **Fallback a Disco:** Si la interfaz gráfica está cerrada, el servidor MCP edita directamente el archivo del proyecto (`timeline_project.json`). Al abrir la aplicación más tarde, todo tu montaje está actualizado.

---

## 🌟 Características Principales

### 1. Reproductor Dual Cinemático (Modo A / Modo B)
* **Modo A (Vídeo / Animatic):** Reproducción de vídeo montado con aceleración por hardware y precisión absoluta de timecode SMPTE (`HH:MM:SS:FF` a 30 fps).
* **Modo B (Día Cero / Storyboard Dinámico):** Permite dirigir desde el primer minuto, cuando solo tienes la pista de audio máster pero cero vídeo renderizado. Proyecta automáticamente en el lienzo el keyframe correspondiente al plano sobre el que se encuentra el cabezal con cambio instantáneo en el corte exacto.

### 2. Inspector Editorial en 4 Pilares Limpios
El inspector lateral desacopla la intención artística de la infraestructura técnica:

* **🎞️ Plano:** Identificación del plano, código de tiempo SMPTE (Punto In / Punto Out) y sistema de doble fotograma clave (**Imagen Inicio T0** e **Imagen Fin FLF2V**) con generación y refinamiento de prompts visuales.
* **🎬 Acción:** Intención de animación, gestos y movimientos de cámara (sin ataduras a modelos específicos) acompañado de una galería de referencias visuales con atajos a las hojas de personaje.
* **🎤 Voces:** Franjas vocales polifónicas en visualización GANTT, vinculación de cantantes, editor de texto lírico y herramienta de cuchilla (`KeyC`) para corte de versos.
* **🎭 Reparto:** Roster canónico de personajes por proyecto (nombre, color de identificación, rol, etiquetas y hojas de personaje canónicas validadas contra disco).

### 3. Línea de Tiempo Multitrack con Imantado Musical (BPM Snap)
* **Imantado a BPM:** Cuadrícula magnética acompasada al tempo del proyecto musical (o partituras ABC).
* **Edición Rolling & Ripple:** Desplazamiento de cortes contiguos (*Rolling*) que preserva la duración global del master de audio sin descuadrar la música, o desplazamiento en cascada (*Ripple*).
* **Controles de Transporte Profesionales:** Shuttle J-K-L progresivo (1x, 2x, 4x, -1x, -2x, -4x), avance por fotograma (`ArrowLeft` / `ArrowRight`) y pantalla completa (`F11`).

---

## 🛠️ Herramientas MCP Disponibles (20 Tools)

Cualquier modelo o agente conectado a través del servidor MCP puede inspeccionar y manipular el proyecto:

| Categoría | Herramientas MCP |
| :--- | :--- |
| **Transporte & Estado** | `director_get_state`, `director_seek` |
| **Edición de Planos** | `director_add_shot`, `director_update_shot`, `director_set_shot_image`, `director_generate_keyframe`, `director_get_keyframe_queue` |
| **Pista Vocal & Letras**| `director_add_voice`, `director_split_voice`, `director_update_subtitle`, `director_load_score` |
| **Reparto (Cast)** | `director_get_cast`, `director_add_character`, `director_update_character`, `director_delete_character` |
| **Gestión de Proyecto** | `director_open_project`, `director_save_project`, `director_new_project`, `director_export_manifest`, `director_set_note` |

---

## ⌨️ Atajos de Teclado Profesionales

| Atajo | Acción |
| :--- | :--- |
| **`Espacio`** | Reproducir / Pausa |
| **`J` / `K` / `L`** | Rebobinar / Frenar / Avance progresivo (1x, 2x, 4x) |
| **`←` / `→`** | Paso atrás / adelante de 1 fotograma (Frame-accurate) |
| **`Shift + ←` / `→`** | Salto de 1.0 segundo (30 fotogramas) |
| **`Home` / `End`** | Ir al inicio (`00:00:00:00`) o al final de la línea |
| **`Shift + N`** | Crear nuevo plano en la posición del cabezal |
| **`V`** | Añadir nuevo tramo de voz en el cabezal |
| **`C`** | Cuchilla: dividir tramo vocal seleccionado |
| **`Supr` / `Backspace`** | Eliminar el elemento seleccionado |
| **`B`** | Conmutar imantado magnético por compás (BPM Snap) |
| **`Ctrl + S`** | Guardar proyecto |
| **`F11`** | Modo Pantalla Completa |
| **`?`** | Ventana emergente con todos los atajos |

---

## 🚀 Inicio Rápido

### Requisitos
* **Node.js** >= 18.0.0
* **Python** >= 3.9 (con librería estándar, sin dependencias pesadas de terceros)

### Instalación
```bash
# Clonar el repositorio
git clone https://github.com/tu-usuario/timeline-director.git
cd timeline-director

# Instalar dependencias de Electron
npm install
```

### Ejecutar la Aplicación Gráfica
```bash
npm start
```

### Ejecutar el Servidor MCP (para Agentes de IA)
```bash
python3 mcp_server/server.py
```

### Configuración MCP en Gemini / Claude / Cursor
Añade el servidor a tu configuración de MCP (`mcp_config.json`):
```json
{
  "mcpServers": {
    "timeline-director": {
      "command": "python3",
      "args": ["/ruta/absoluta/a/timeline-director/mcp_server/server.py"]
    }
  }
}
```
*(En Windows, usa `"command": "python"` si `python3` no está en tu `PATH`.)*

---

## 📦 Empaquetado e Instaladores (Windows & Linux)

La suite usa **`electron-builder`** para generar ejecutables independientes sin necesidad de instalar Node.js:

```bash
# Empaquetar AppImage para Linux (en dist/)
npm run dist:linux

# Empaquetar instalador NSIS + portable .exe para Windows (en Windows)
npm run dist:win

# Empaquetar versión portátil .zip para Windows x64 desde Linux (sin Wine)
npm run dist:win:zip
```

### Descargar `.exe` compilados desde GitHub Actions
Cada push a `master` (o tag `v*`) ejecuta el workflow [`.github/workflows/build.yml`](.github/workflows/build.yml) que corre los tests en **Linux y Windows** y publica como artefactos descargables:
* **`timeline-director-windows-x64`**: instalador Setup `.exe` y versión portable `.exe`.
* **`timeline-director-linux-x64`**: `.AppImage` para Linux x64.

### FFmpeg en Windows (para generar previews y montaje final)
La app funciona en Windows sin instalar nada más para abrir proyectos, reproducir medios y editar la línea de tiempo. Para **exportar previews animatic o el montaje final MP4**, instala FFmpeg en el sistema:
```powershell
winget install Gyan.FFmpeg
```
*(Después reinicia la aplicación para que detecte `ffmpeg` y `ffprobe` en el `PATH`.)*

---

## 🧪 Verificación y Batería de Pruebas

El proyecto cuenta con una cobertura integral de pruebas automatizadas:

```bash
# Ejecutar todas las suites de Node.js y atajos
npm test

# Ejecutar el cliente de prueba del protocolo MCP
python3 mcp_server/test_client.py
```

---

## 📜 Licencia

Distribuido bajo la licencia **MIT**. Consulta `LICENSE` para más detalles.
