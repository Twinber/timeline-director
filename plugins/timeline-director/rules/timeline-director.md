---
trigger: always_on
description: Protocolo de rodaje y sincronización en vivo con Timeline Director («La Mesa de Dirección de la Lira»).
---

# Protocolo de Rodaje Obligatorio — Timeline Director Suite

Este protocolo rige de forma estricta e incondicional cualquier tarea de generación de imágenes, renders de vídeo, edición de planos o rodaje cinemático junto a Twinber.

---

## 1. Estación de Trabajo Viva (Single Source of Truth)

* **Timeline Director** es la estación viva de montaje y dirección de Twinber ejecutándose en **Electron** con su puente WebSocket (`ws://127.0.0.1:49152`).
* Todas las acciones de dirección deben reflejarse en tiempo real en la mesa de dirección mediante las herramientas MCP de `timeline-director`.

---

## 2. Prohibición de Entrega Desacoplada en Terminal

* **NUNCA pidas el visto bueno al usuario mostrando vídeos sueltos o rutas de terminal.**
* No des por finalizada una toma ni preguntes al usuario qué le parece un render si este no ha sido previamente montado, vinculado y proyectado en Timeline Director.
* El usuario revisa y valida sus tomas directamente sobre el reproductor y la línea de tiempo de la aplicación, no inspeccionando archivos huérfanos por consola.

---

## 3. Protocolo Obligatorio de Inyección de Assets y Rodaje

Cada vez que generes o edites un render de vídeo o un fotograma clave (keyframe):

1. **Ubicación Canónica en Disco**:
   * Coloca el archivo inmediatamente dentro del árbol de carpetas del proyecto en `$HOME/.timeline-director/projects/<slug>/`:
     * Keyframes / Storyboard: `keyframes/<nombre_archivo>.png`
     * Rushes / Renders de vídeo: `video/omni_renders/<nombre_archivo>.mp4`

2. **Sincronización en Vivo con MCP**:
   * **Para clips de vídeo / tomas**:
     * Invoca `director_update_shot` para el plano correspondiente pasando:
       * `video_path`: ruta absoluta del clip principal seleccionado.
       * `video_clips`: array actualizado con el nuevo clip añadido al histórico de tomas.
       * `take_prompts`: diccionario mapeando `{ "<ruta_del_clip>": "<prompt cinemático utilizado>" }`.
       * `subtakes`: lista de subtomas temporizadas si el plano está fragmentado.
       * `director_status`: `"review"`.
   * **Para fotogramas clave (Keyframes T0 y FLF2V)**:
     * **PROHIBICIÓN DE PROMPTS VACÍOS**: Todo fotograma clave generado, reencuadrado o asignado debe registrar SIEMPRE su descripción/prompt visual en la pestaña Plano del inspector. Jamás dejar en blanco «PROMPT VISUAL INICIO» ni «PROMPT VISUAL FIN».
     * **Fotograma de Inicio (T0)**: Invoca `director_set_shot_image` pasando:
       * `shot_id`: ID del plano.
       * `image_path`: ruta absoluta del keyframe T0.
       * `prompt_start` (o `prompt`): prompt visual exacto que define o generó la imagen T0.
     * **Fotograma de Fin (FLF2V)**: Invoca `director_set_shot_image` pasando:
       * `shot_id`: ID del plano.
       * `end_image_path`: ruta absoluta del keyframe final.
       * `is_end_image`: `true`.
       * `prompt_end` (o `prompt`): prompt visual exacto que define o generó la imagen final.
     * Si se usa `director_update_shot`, incluir `prompt_start` y/o `prompt_end` en la mutación para que la ficha quede 100% documentada.

3. **Posicionamiento del Cabezal**:
   * Invoca `director_seek` con el `start_time` del plano (`director_seek(time=start_time)`) para que el reproductor de Electron salte automáticamente al plano modificado y lo proyecte en pantalla.

4. **Persistencia Atómica**:
   * Invoca `director_save_project` para consolidar el estado en disco.

---

## 4. Cierre de Turno e Interacción con el Usuario

Solo **DESPUÉS** de haber completado los pasos anteriores (inyección física, actualización del plano en MCP, seek al cabezal y guardado atómico), responde a Twinber informándole de que la toma está montada en la mesa de dirección, indicando el número de plano, el código SMPTE y los detalles visuales de la toma para su revisión.
