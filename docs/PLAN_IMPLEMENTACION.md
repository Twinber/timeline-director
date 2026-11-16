# Plan de Implementación: «La Mesa de Dirección de la Lira» (Timeline Director Suite)

## Goal Description
Construir una suite de escritorio autónoma profesional en **Electron + Node.js** denominada **«La Mesa de Dirección de la Lira»** (*Timeline Director Suite*), ubicada en `/home/twinber/Projects/timeline-director/`.

Esta herramienta cubrirá el **ciclo completo de preproducción audiovisual con IA**, desde el **Día Cero** (cuando solo existe el audio y la partitura pero cero imágenes generadas) hasta el máster de vídeo animatic y la exportación de inferencia para **Wan 2.1** y **LatentSync** en RunPod.

Permitirá a Twinber:
1. Crear planos desde cero y diseñar el storyboard directamente en la línea de tiempo.
2. Contar con una pista de **Partitura Musical y Estructura (notación ABC / compases)** como fuente de verdad métrica y armónica.
3. Generar keyframes interactuando con Nova: Twinber introduce un prompt escueto y referencias visuales; Nova procesa la imagen vía MCP y la inserta en el plano al vuelo.
4. Conmutar entre modo vídeo montado y modo *"Audio + Storyboard Dinámico"*.
5. Recortar planos (*Rolling* y *Ripple Edit*), editar subtítulos ASS cromáticos y aplicar cuadrícula magnética a 93 BPM.
6. Controlar la herramienta de forma bidireccional con Nova mediante un servidor **MCP local (`director-mcp`)** con WebSocket bridge.

```mermaid
graph TD
    subgraph DiaCero ["Fase 1: Día Cero (Sin Imágenes)"]
        AudioIn["Audio Máster (.wav)"]
        ScoreIn["Partitura / Notación ABC (.abc)"]
        BlankShots["Creación de Planos Vacíos en Timeline"]
        AudioIn --> BlankShots
        ScoreIn --> BlankShots
    end

    subgraph CoCreacion ["Fase 2: Generación de Storyboard con Nova"]
        TwinberBrief["Prompt escueto + Fotos de Referencia"]
        MCPCall["Llamada MCP: director_generate_keyframe"]
        NovaGen["Nova genera el Keyframe"]
        AutoInject["Inserción automática en el tramo del plano"]
        TwinberBrief --> MCPCall --> NovaGen --> AutoInject
    end

    subgraph AnimaticReview ["Fase 3: Animatic Dinámico y Edición"]
        Playback["Reproductor 1080p Frame-Accurate"]
        GridBPM["Cuadrícula Magnética a 93 BPM (Vega)"]
        SubtitlesASS["Subtítulos ASS (Nova/Vega/Dúo)"]
        AtmosphereTrack["Pista de Atmósfera Lumínica (4200K / 6500K / Alba)"]
        AutoInject --> Playback
        GridBPM --> Playback
        SubtitlesASS --> Playback
        AtmosphereTrack --> Playback
    end

    subgraph ExportRunPod ["Fase 4: Preparación para Inferencia en GPU"]
        Slicer["Recorte de Stems con Padding (+5/-8 frames)"]
        WanCompiler["Compilador de Prompts Espaciales Wan 2.1"]
        ManifestOut["runpod_manifest.json"]
        Playback --> Slicer --> ManifestOut
        Playback --> WanCompiler --> ManifestOut
    end
```

---

## User Review Required

> [!IMPORTANT]
> **Soporte de Flujo de Storyboard Día Cero**: La aplicación ya no asume que existen 14 planos pre-renderizados. Se concibe para abrir un audio y una partitura ABC vacía, permitiendo a Twinber pulsar `+ Nuevo Plano`, escribir un prompt escueto, asignar referencias y pedirle a Nova que pinte y monte la imagen en la línea de tiempo.

> [!NOTE]
> **La Partitura como Fuente de Verdad**: La pista de partitura musical parsea secciones (`[Intro]`, `[Verse]`, `[Chorus]`) y compases numerados a 93 BPM, garantizando que el corte visual coincida con la métrica armónica antes de mirar la letra.

---

## Proposed Changes

### Componente 1: Shell de Electron y Reproductor Híbrido

#### [NEW] `/home/twinber/Projects/timeline-director/src/main/index.js`
* Inicialización de la ventana Electron (aceleración por hardware, pantalla completa con F11/Esc, fondo gótico `#0a0b10`).
* Servidor WebSocket local en puerto `49152` para el puente bidireccional MCP.
* Modo dual de reproducción: vídeo MP4 montado O audio máster WAV sincronizado con proyección de keyframes fijos por plano.

#### [NEW] `/home/twinber/Projects/timeline-director/src/main/preload.js`
* Exposición segura de APIs de disco, IPC y carga de activos `file://`.

---

### Componente 2: Línea de Tiempo Multitrack y Generador de Storyboard

#### [NEW] `/home/twinber/Projects/timeline-director/src/renderer/index.html`
* Interfaz de postproducción profesional oscura:
  * **Cabecera:** Timecode SMPTE, compás actual, selector de modo (*Rolling/Ripple*), botón `Snap BPM [B]`, botón `+ Nuevo Plano` y botón `Sellar Versión`.
  * **Centro:** Canvas de proyección 1080p (con cambio dinámico de imágenes al avanzar el audio). Panel inspector lateral con pestañas: *Generación de Keyframe*, *Parámetros RunPod*, *Subtítulos ASS* y *Reparto (Cast)*.
  * **Línea de Tiempo Inferior:** 5 Pistas:
    1. *Pista de Partitura / Estructura Musical:* Compases numerados y etiquetas de sección ([Intro], [Chorus]...).
    2. *Pista de Atmósfera:* Bloques de iluminación global.
    3. *Pista de Planos (Storyboard):* Bloques con miniaturas, redimensionables con ratón.
    4. *Pista de Subtítulos:* Bloques coloreados por cantante.
    5. *Pista de Notas RunPod:* Pines de dirección.

#### [NEW] `/home/twinber/Projects/timeline-director/src/renderer/timeline.js`
* Motor de línea de tiempo interactivo:
  * Creación dinámica de planos (`+ Nuevo Plano` en el segundo actual).
  * Imantado magnético a 93 BPM conmutable con `[B]` o `Shift`.
  * Modo *Rolling Edit* (modifica el corte entre planos adyacentes manteniendo la duración total clavada al audio) y *Ripple Edit* (desplazamiento en cascada).

#### [NEW] `/home/twinber/Projects/timeline-director/src/renderer/score_parser.js`
* Parser de partituras (notación ABC o archivo de estructura de canción). Extrae tempo, compases, tiempos fuertes y marcas de sección para alimentar la pista de partitura.

#### [NEW] `/home/twinber/Projects/timeline-director/src/renderer/storyboard_generator.js`
* Ficha para planos en blanco:
  * Campo de texto para prompt escueto.
  * Selector múltiple de imágenes de referencia (hojas de personaje del Cast o imágenes locales).
  * Botón *"Solicitar Keyframe a Nova"* (emite evento al servidor MCP).
  * Asignación inmediata de la imagen generada a la miniatura del plano y al proyector.

---

### Componente 3: Servidor MCP Local de Control y Co-Creación (`director-mcp`)

#### [NEW] `/home/twinber/Projects/timeline-director/mcp_server/server.py`
* Servidor MCP stdio en Python conectado con WebSocket (`ws://localhost:49152`):
  * `director_get_state()`: Devuelve planos, partitura, subtítulos y estado.
  * `director_seek(timestamp_or_shot)`: Salta el cabezal de vídeo.
  * `director_add_shot(start_time, end_time, title, section)`: Crea un plano en blanco.
  * `director_update_shot(shot_id, start_time, end_time, mode)`: Modifica corte.
  * `director_set_shot_image(shot_id, image_path)`: Asigna la imagen generada al plano.
  * `director_generate_keyframe(shot_id, prompt, reference_images)`: Nova procesa la generación y la monta en el timeline.
  * `director_load_score(score_path)`: Carga una partitura ABC.
  * `director_set_note(shot_id, target, model, prompt, note)`: Clava notas para RunPod.
  * `director_update_subtitle(sub_id, text, speaker)`: Ajusta subtítulos.
  * `director_export_manifest()`: Sella `runpod_manifest.json` y ejecuta el slicing de audio con FFmpeg.

---

### Componente 4: Compilador de Manifiesto RunPod y Recorte de Audio

#### [NEW] `/home/twinber/Projects/timeline-director/src/core/runpod_exporter.py`
* Script ejecutor que:
  1. Recorta con FFmpeg los stems de audio para LatentSync aplicando pre-roll (+5 frames / 166 ms) y post-roll (+8 frames / 266 ms).
  2. Compila el diccionario de Wan 2.1 inyectando anclajes espaciales y descriptores del Cast.
  3. Genera `runpod_manifest.json` validado.

---

## Verification Plan

### Automated Tests
1. Verificación de dependencias y sintaxis:
   ```bash
   cd /home/twinber/Projects/timeline-director && npm run lint || node --check src/main/index.js
   ```
2. Test del parser de partitura ABC:
   ```bash
   node -e 'const { parseABC } = require("./src/renderer/score_parser.js"); console.log("Score parser OK");'
   ```
3. Test del servidor MCP y exportador:
   ```bash
   python3 -c "import sys; sys.path.insert(0, '/home/twinber/Projects/timeline-director/mcp_server'); import server; print('MCP Server OK')"
   python3 /home/twinber/Projects/timeline-director/src/core/runpod_exporter.py --test-dry-run
   ```

### Manual Verification
1. Abrir un proyecto "Día Cero" con solo audio máster y partitura ABC.
2. Crear 3 planos vacíos con `+ Nuevo Plano`.
3. Escribir un prompt escueto en el Plano 1 con fotos de referencia y ejecutar la generación.
4. Comprobar que la imagen aparece en el plano y se proyecta al reproducir el audio.
5. Probar el snapping con `[B]` alineando el corte con el compás de la partitura.
