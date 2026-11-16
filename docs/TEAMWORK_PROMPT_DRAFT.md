# Borrador de Tarea de Teamwork (Teamwork Task Prompt Draft - Revisión 2)

**Proyecto:** Timeline Director Suite («La Mesa de Dirección de la Lira»)  
**Directorio de trabajo:** `/home/twinber/Projects/timeline-director`  
**Referencia:** `/home/twinber/Projects/timeline-director/docs/PLAN_IMPLEMENTACION.md`

---

## Objetivo General
Construir una suite de escritorio autónoma profesional en Electron + Node.js denominada «La Mesa de Dirección de la Lira» (Timeline Director Suite) para el ciclo completo de preproducción, creación de storyboard desde cero, dirección lírica y preparación de inferencia para vídeo con IA.

---

## Requisitos de Implementación

### R1. Shell de Electron y Reproductor Multimedia Frame-Accurate
Aplicación de escritorio en Electron + Node.js con aceleración por hardware. Soporta tanto reproducción de vídeo 1080p como modo "Audio + Storyboard Dinámico" (reproducción del audio máster mientras conmuta automáticamente los keyframes asignados a cada plano en tiempo real). Pantalla completa (F11/Esc) y controles de transporte profesionales (J-K-L, Space).

### R2. Línea de Tiempo Multitrack Universal con Partitura Musical (ABC) y Planos Dinámicos
Línea de tiempo multitrack completamente desacoplada (de 0 a N planos dinámicos, con creación de nuevos planos, división, borrado y reordenación):
1. **Pista de Partitura y Estructura Musical:** Visualización alineada con el timecode de las secciones de la canción (`[Intro]`, `[Verse]`, `[Chorus]`, `[Bridge]`, `[Outro]`), compases numerados y soporte para partituras en notación ABC (como las generadas por YuE2 / Cadentrail), actuando como la fuente de verdad métrica y armónica.
2. **Pista de Atmósfera y Etalonaje Global:** Macro-bloques de iluminación (Noche, Ruptura, Alba, etc.).
3. **Pista de Planos / Storyboard:** Bloques de planos con miniaturas dinámicas, soporte de recorte en Rolling Edit y Ripple Edit.
4. **Pista de Subtítulos Líricos y Voces:** Sincronización palabra/frase con asignación de cantante.
5. **Pista de Pines de Dirección:** Marcadores con notas técnicas para RunPod.
* Incluye cuadrícula musical magnética conmutable con tecla [B] o Shift imantando cortes a los compases de la partitura.

### R3. Flujo de Storyboard "Día Cero": Generación de Keyframes y Reparto Dinámico
Permite arrancar proyectos donde solo existe el audio y la partitura (cero imágenes iniciales):
- **Creación de Planos desde Cero:** Crear un tramo temporal en blanco en la línea de tiempo.
- **Ficha de Generación de Keyframe:** El usuario escribe un prompt escueto y asocia una o varias fotos de referencia (del elenco del *Project Cast* o imágenes del proyecto).
- **Inserción Automática:** En cuanto Nova (o el generador) procesa la imagen, esta se inserta automáticamente como keyframe del plano en la línea de tiempo y se visualiza en el canvas principal.
- **Reparto Dinámico (Project Cast):** Gestor desacoplado para configurar personajes (nombres, colores, hojas de personaje, stems vocales y descriptores espaciales para Wan 2.1).

### R4. Servidor MCP Local de Control y Co-Creación Bidireccional (`director-mcp`)
Servidor MCP en Python implementando la especificación estándar Model Context Protocol (stdio), registrado en `/home/twinber/.gemini/config/mcp_config.json`, comunicado con Electron mediante WebSocket local (`ws://localhost:49152`) o lectura/escritura directa en disco si la ventana está cerrada.
Expone herramientas para:
- Consultar estado completo del timeline y partitura (`director_get_state`).
- Navegación temporal (`director_seek`).
- Creación y ajuste de planos (`director_add_shot`, `director_update_shot`).
- **Generación e inyección de keyframes (`director_set_shot_image`, `director_generate_keyframe`):** Permite a Nova leer el prompt y las referencias de un plano, generar el arte y montarlo directamente en el tramo correspondiente.
- Cargar estructura de partitura ABC (`director_load_score`).
- Inyectar notas técnicas de RunPod y corregir subtítulos ASS.
- Sellar manifiesto final (`director_export_manifest`).

### R5. Compilador de Manifiesto RunPod y Recorte de Audio
Compilador (`runpod_exporter.py`) que procesa el proyecto para generar `runpod_manifest.json` para Wan 2.1 y LatentSync, calculando automáticamente márgenes de respiración (pre-roll +5 frames / 166 ms y post-roll +8 frames / 266 ms), y recorta automáticamente mediante FFmpeg los fragmentos de stem de audio por plano.

---

## Recursos de Verificación
- Plan de implementación: `/home/twinber/Projects/timeline-director/docs/PLAN_IMPLEMENTACION.md`
- Partitura / Estructura musical de prueba: Partitura ABC o marcas de tiempo de `iaLabs/proyectos/05-Awaken-The-Lyre/prompts/letra_original.md`
- Audio máster: `/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/audio/master/Nova_and_Vega_-_Awaken_the_Lyre_toma1.wav`
- Vídeo máster 1080p: `/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/video/preview/Awaken_The_Lyre_Master_Preview_Animatic_1080p.mp4`
- Keyframes y Hojas de personaje: `/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/keyframes/` y `/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/character_sheets/`
- Subtítulos ASS: `/home/twinber/Nova/iaLabs/proyectos/05-Awaken-The-Lyre/docs/subtitles_awaken_the_lyre.ass`

---

## Criterios de Aceptación

### Shell, Reproductor y Partitura
- [ ] La aplicación Electron inicia limpiamente mediante `npm start` desde `/home/twinber/Projects/timeline-director`.
- [ ] Permite reproducir tanto vídeo 1080p montado como modo "Audio + Storyboard Dinámico" proyectando las imágenes fijas en sus respectivos tramos.
- [ ] La pista de partitura muestra compases numerados y secciones musicales (`[Intro]`, `[Verse]`, `[Chorus]`, etc.) sirviendo como guía rítmica visual.

### Storyboard Dinámico y Generación "Día Cero"
- [ ] Permite crear nuevos planos en blanco en la línea de tiempo arrastrando o pulsando `+ Nuevo Plano`.
- [ ] La ficha del plano permite introducir un prompt escueto y seleccionar imágenes de referencia.
- [ ] Al recibir una imagen generada (vía MCP o subida local), el plano actualiza su miniatura y su proyección en el reproductor inmediatamente.

### Línea de Tiempo y Cuadrícula BPM
- [ ] Visualiza simultáneamente las pistas (Partitura/Estructura, Atmósfera, Planos con miniaturas, Subtítulos y Notas de dirección).
- [ ] Soporta recorte de planos en modo Rolling Edit y Ripple Edit.
- [ ] La cuadrícula BPM imanta magnéticamente los bordes de los bloques a los compases musicales (tecla [B] o Shift).

### Reparto e Inspector
- [ ] Permite dar de alta, editar y asignar personajes con colores, hojas de referencia y descriptores Wan 2.1.
- [ ] El inspector calcula y muestra el pre-roll (+5 frames) y post-roll (+8 frames) para clips con canto.
- [ ] El editor de subtítulos ASS permite reasignar cantantes usando atajos numéricos 1, 2 y 3.

### Servidor MCP
- [ ] El servidor `timeline-director` está configurado y registrado en `/home/twinber/.gemini/config/mcp_config.json`.
- [ ] Responde a llamadas stdio de MCP (`director_get_state`, `director_seek`, `director_add_shot`, `director_update_shot`, `director_set_shot_image`, `director_set_note`, `director_update_subtitle`, `director_export_manifest`).
- [ ] Con la ventana de Electron abierta, ejecuta saltos de cabezal y actualizaciones visuales en tiempo real a través de WebSocket (`ws://localhost:49152`).

### Manifiesto RunPod y Validación
- [ ] `runpod_exporter.py` genera un archivo `runpod_manifest.json` válido con los datos de planos y parámetros Wan 2.1 / LatentSync.
- [ ] Ejecuta el recorte de stems de audio vía FFmpeg con los márgenes de pre-roll y post-roll exactos.
- [ ] Las validaciones automatizadas (`node --check src/main/index.js`, verificación de importación de `server.py` y ejecución en seco `runpod_exporter.py --test-dry-run`) se completan exitosamente sin errores.
