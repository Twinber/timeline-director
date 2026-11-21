---
name: timeline-director
description: "Controla Timeline Director Suite («La Mesa de Dirección de la Lira») mediante su servidor MCP y gestiona la creación de proyectos, planos, rodaje de tomas y assets multimedia en ~/.timeline-director. Usar cuando el usuario pida interactuar con la línea de tiempo, crear o editar proyectos, añadir planos o personajes, o registrar keyframes y tomas de vídeo."
---

# Timeline Director Suite — Guía de Operaciones del Director

Esta Skill instruye al agente para actuar como **Director de Animación y Asistente de Mesa de Dirección** en la suite *Timeline Director* («La Mesa de Dirección de la Lira»), interactuando mediante las herramientas MCP de `timeline-director` y gestionando assets multimedia en disco.

---

## 1. Regla de Oro Arquitectónica: Separación de Código y Assets

1. **El código fuente de la aplicación** reside exclusivamente en su repositorio de instalación (ej. `/home/twinber/Projects/timeline-director`). **NUNCA** guardes assets multimedia, imágenes generadas, tomas de vídeo ni renders en el repositorio de código.
2. **Todos los datos de proyectos y assets de producción** residen exclusivamente en la carpeta de trabajo del usuario en su `$HOME`:
   ```text
   ~/.timeline-director/
   ├── config.json               # Configuración global y último proyecto activo
   ├── cast_library.json         # Reparto global compartido
   └── projects/
       └── <slug-del-proyecto>/
           ├── project.json      # Manifiesto del proyecto (planos, pistas de voz, SMPTE)
           ├── keyframes/        # Fotogramas clave T0 y FLF2V (.png)
           ├── video/
           │   ├── omni_renders/ # Renders de tomas, rushes y fragmentos de rodaje (.mp4)
           │   └── preview/      # Previews y animatics locales generados por FFmpeg (.mp4)
           ├── audio/            # Audio maestro (.wav) y partitura musical (.abc)
           ├── subtitles/        # Letras y subtítulos (.ass)
           └── docs/
               └── character_sheets/ # Hojas de personaje y avatares del reparto (.png)
   ```

---

## 2. Herramientas MCP Disponibles (`timeline-director`)

El servidor MCP expone 17 herramientas especializadas. Todas las operaciones en vivo sincronizan en tiempo real con la ventana de Electron vía WebSocket:

| Herramienta MCP | Propósito | Parámetros Clave |
| :--- | :--- | :--- |
| `director_get_state` | Consulta el estado del timeline, plano activo, duración, BPM, personajes y el diccionario `paths` con todas las rutas absolutas. | `include_shots`, `include_cast` |
| `director_new_project` | Inicializa un nuevo proyecto y crea automáticamente su árbol de carpetas en `~/.timeline-director/projects/<slug>/`. | `project_name`, `duration`, `fps`, `bpm` |
| `director_open_project` | Carga un proyecto existente desde disco. | `project_path` |
| `director_save_project` | Guarda atómicamente el estado del proyecto en disco. | `project_path` (opcional) |
| `director_seek` | Desplaza el cabezal de reproducción a un segundo o código SMPTE. | `time` (ej. `12.5` o `"00:00:12:15"`) |
| `director_add_shot` | Crea un nuevo plano en el timeline. | `start_time`, `end_time`, `title`, `prompt`, `section` |
| `director_update_shot` | Modifica metadatos de un plano existente. | `shot_id`, `title`, `prompt`, `video_path`, `is_locked` |
| `director_set_shot_image` | Asocia la imagen de keyframe (`image_path`) a un plano. | `shot_id`, `image_path` |
| `director_set_note` | Asocia notas de dirección a un plano. | `shot_id`, `notes`, `status` |
| `director_get_cast` | Consulta el elenco de personajes del proyecto. | (ninguno) |
| `director_add_character`| Da de alta un personaje en el reparto. | `name`, `role`, `tag`, `color`, `character_sheet`, `avatar`, `save_to_library` |
| `director_update_character` | Modifica datos o avatares de un personaje. | `name`, `role`, `character_sheet`, `avatar` |
| `director_delete_character` | Elimina un personaje del reparto. | `name` |
| `director_add_voice` | Registra un tramo vocal en el GANTT. | `start_time`, `end_time`, `text`, `singer` |
| `director_split_voice` | Aplica la herramienta cuchilla para dividir un tramo de voz. | `voice_id`, `split_time` |
| `director_update_subtitle`| Edita texto o tiempos de un subtítulo. | `index`, `text`, `start_time`, `end_time` |
| `director_load_score` | Carga una partitura ABC para snapping magnético por compases. | `score_path` |

---

## 3. Guía de Manejo de Assets y Gestión Estricta de Cuotas

> [!CAUTION]
> **POLÍTICA DE CONSUMO DE CUOTA DE GEMINI**:
> - **NUNCA** generes imágenes repetitivas en bucle llamando a APIs de IA generativa si estás en modo de prueba, test de integración o prototipado.
> - **NUNCA** reintentes llamadas a la API de generación si recibes un error de límite de cuota (429 / RESOURCE_EXHAUSTED).
> - Para secuencias dummy, prototipos o pruebas automatizadas:
>   * Crea imágenes placeholder locales simples (ejecutando un pequeño script en Python con Pillow o generando un PNG minimalista).
>   * O copia un asset existente desde el proyecto canónico `05-Awaken-The-Lyre`.
>   * Si el usuario pide explícitamente generar una imagen artística final con IA, genera **como máximo una imagen** y guárdala directamente en la carpeta canónica `paths.keyframes_dir`.

---

## 4. Flujo de Trabajo: Creación de un Proyecto y Secuencia

Cuando el usuario pida crear un nuevo proyecto o una secuencia con personajes (ej. Twinber):

### Paso 1: Inicializar el proyecto
Llama a `director_new_project`:
```json
{
  "name": "director_new_project",
  "arguments": {
    "project_name": "Secuencia Twinber Estudio",
    "duration": 30.0,
    "bpm": 120.0
  }
}
```
Esto creará automáticamente la carpeta en `~/.timeline-director/projects/Secuencia_Twinber_Estudio/` y devolverá el diccionario `paths`.

### Paso 2: Consultar las rutas del proyecto
Si necesitas verificar las rutas de assets, llama a `director_get_state`:
```json
{
  "name": "director_get_state",
  "arguments": {}
}
```
Lee `state.paths.keyframes_dir`, `state.paths.cast_docs_dir`, etc.

### Paso 3: Registrar el personaje en el reparto
Llama a `director_add_character`:
```json
{
  "name": "director_add_character",
  "arguments": {
    "name": "Twinber",
    "role": "El Creador · Arquitecto, Compositor y Guitarrista",
    "tag": "CREADOR",
    "color": "#ffd700",
    "save_to_library": true
  }
}
```

### Paso 4: Configurar los planos de la secuencia
El nuevo proyecto inicia con un plano base (#1).
- Actualiza el Plano 1:
```json
{
  "name": "director_update_shot",
  "arguments": {
    "shot_id": 1,
    "title": "Plano 01 — Twinber afinando la guitarra en penumbra",
    "prompt": "Twinber sentado junto al amplificador, afinando la guitarra eléctrica.",
    "section": "INTRO"
  }
}
```
- Ajusta el final del Plano 1 (ej. a 12.0s) y añade el Plano 2:
```json
{
  "name": "director_add_shot",
  "arguments": {
    "start_time": 12.0,
    "end_time": 30.0,
    "title": "Plano 02 — Acorde inicial y encendido de la catedral",
    "prompt": "Twinber rasguea el primer acorde mirando hacia el ventanal de la lira.",
    "section": "CLIMAX"
  }
}
```

### Paso 5: Generar y vincular los assets
Genera o copia las imágenes de keyframe hacia `paths.keyframes_dir`:
- `~/.timeline-director/projects/Secuencia_Twinber_Estudio/keyframes/shot_01_twinber_intro.png`
- `~/.timeline-director/projects/Secuencia_Twinber_Estudio/keyframes/shot_02_twinber_acorde.png`

Vincula cada imagen con `director_set_shot_image`:
```json
{
  "name": "director_set_shot_image",
  "arguments": {
    "shot_id": 1,
    "image_path": "/home/twinber/.timeline-director/projects/Secuencia_Twinber_Estudio/keyframes/shot_01_twinber_intro.png"
  }
}
```

### Paso 6: Guardar y verificar
Llama a `director_save_project` y valida con `director_get_state` que los 2 planos están presentes, tienen sus imágenes asociadas y el personaje Twinber está asignado.
