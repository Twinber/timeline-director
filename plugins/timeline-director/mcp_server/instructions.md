# Servidor MCP Timeline Director — Instrucciones Operativas

El servidor MCP `timeline-director` comunica al agente con la suite de montaje cinematográfico *Timeline Director* («La Mesa de Dirección de la Lira»).

---

## 1. Modos de Transporte

1. **WebSocket en Vivo (`ws://127.0.0.1:49152`)**:
   * Si la aplicación de escritorio en Electron está abierta, todas las herramientas MCP despachan sus acciones directamente a la interfaz gráfica en tiempo real.
   * La ventana de Electron actualiza visualmente la pista de planos, el proyector de keyframes, las tomas de vídeo y el cabezal de reproducción.
2. **Fallback Atómico a Disco**:
   * Si Electron no está ejecutándose, las herramientas leen y actualizan atómicamente el archivo `project.json` del proyecto activo en `~/.timeline-director/projects/<slug>/`.

---

## 2. Resolución de Rutas Canónicas

Nunca adivines rutas en disco. Invoca `director_get_state` o `director_new_project` y consulta el diccionario `paths`:
* `paths.work_dir`: Directorio base (`~/.timeline-director`)
* `paths.project_dir`: Raíz del proyecto activo (`~/.timeline-director/projects/<slug>`)
* `paths.project_file`: Manifiesto JSON (`.../project.json`)
* `paths.keyframes_dir`: Carpeta para fotogramas clave T0 y FLF2V (`.../keyframes`)
* `paths.video_dir`: Carpeta para renders y fragmentos de rodaje (`.../video/omni_renders`)
* `paths.preview_dir`: Carpeta para animatics y previews exportados (`.../video/preview`)
* `paths.cast_docs_dir`: Carpeta de fichas de personaje (`.../docs/character_sheets`)
* `paths.cast_library_file`: Galería global de reparto compartido (`~/.timeline-director/cast_library.json`)

---

## 3. Rodaje y Registro de Tomas (`director_update_shot`)

Para registrar nuevos renders de vídeo o versiones de tomas en un plano, utiliza `director_update_shot` pasando:

```json
{
  "shot_id": 1,
  "video_path": "/home/twinber/.timeline-director/projects/05-Awaken-The-Lyre/video/omni_renders/shot_01_omni_v2.mp4",
  "video_clips": [
    "/home/twinber/.timeline-director/projects/05-Awaken-The-Lyre/video/omni_renders/shot_01_omni_v1.mp4",
    "/home/twinber/.timeline-director/projects/05-Awaken-The-Lyre/video/omni_renders/shot_01_omni_v2.mp4"
  ],
  "take_prompts": {
    "/home/twinber/.timeline-director/projects/05-Awaken-The-Lyre/video/omni_renders/shot_01_omni_v1.mp4": "Slow forward camera push towards piano...",
    "/home/twinber/.timeline-director/projects/05-Awaken-The-Lyre/video/omni_renders/shot_01_omni_v2.mp4": "Fluid continuous flight arriving at Vega close-up..."
  },
  "subtakes": [
    {
      "id": "1a",
      "name": "Subtoma 1A",
      "label": "Subtoma 1A (Apertura)",
      "start_time": 0.0,
      "end_time": 5.0,
      "duration": 5.0,
      "video_path": "/home/twinber/.timeline-director/projects/05-Awaken-The-Lyre/video/omni_renders/shot_01_subtake_1a.mp4",
      "thumb_path": "/home/twinber/.timeline-director/projects/05-Awaken-The-Lyre/keyframes/shot_01_catedral_lira_wide.png",
      "prompt": "Vuelo de cámara inicial sobre el suelo de obsidiana..."
    }
  ],
  "director_status": "review"
}
```

---

## 4. Persistencia y Transporte

* **Salto de cabezal**: Tras asociar un vídeo o fotograma, invoca siempre `director_seek(time=start_time)` para posicionar la mesa de dirección exactamente en el plano trabajado.
* **Persistencia atómica**: Llama a `director_save_project` para garantizar que todas las mutaciones queden consolidadas en el archivo `project.json` en disco.
