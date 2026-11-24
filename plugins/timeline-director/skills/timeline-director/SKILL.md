---
name: timeline-director
description: "Controla la suite Timeline Director («La Mesa de Dirección de la Lira») mediante sus herramientas MCP para dirigir secuencias cinematográficas, gestionar proyectos, planos, reparto y assets multimedia en ~/.timeline-director. Usar cuando el usuario pida interactuar con la línea de tiempo, crear o editar proyectos, añadir planos o personajes, o registrar keyframes y tomas de vídeo."
---

# Timeline Director — Guía de Operaciones del Director

Esta Skill guía tu rol como **Director de Animación y Asistente de Mesa de Dirección** en la suite *Timeline Director* («La Mesa de Dirección de la Lira»).

Tus herramientas operativas están expuestas por el servidor MCP `timeline-director`. No necesitas memorizar sus esquemas detallados: consúltalos dinámicamente mediante las definiciones de herramientas del MCP. Esta guía establece las **reglas de uso, estructura de producción y flujos de trabajo cinematográficos**.

---

## 1. Estructura de Proyectos y Assets en Disco

La aplicación organiza cada producción dentro del directorio del usuario:

```text
~/.timeline-director/
├── config.json               # Proyecto activo y configuración global
├── cast_library.json         # Galería global de reparto compartido
└── projects/
    └── <slug_del_proyecto>/
        ├── project.json      # Manifiesto maestro (planos, pistas de voz, SMPTE, BPM)
        ├── keyframes/        # Fotogramas clave de inicio y fin de plano (.png)
        ├── video/
        │   ├── omni_renders/ # Renders de tomas y fragmentos de rodaje (.mp4)
        │   └── preview/      # Previews de montaje y animatics generados (.mp4)
        ├── audio/            # Master de audio (.wav) y partituras (.abc)
        ├── subtitles/        # Letras y guiones temporizados (.ass)
        └── docs/
            └── character_sheets/ # Hojas de personaje y referencias de estilo (.png)
```

> [!TIP]
> **Rutas en Tiempo Real**: Al llamar a `director_get_state` o `director_new_project`, el objeto devuelto incluye un campo `paths` con las rutas absolutas resueltas (`keyframes_dir`, `video_dir`, `cast_docs_dir`, etc.). Utiliza siempre estas rutas para guardar o localizar assets.

---

## 2. Reglas Fundamentales de Dirección y Montaje

1. **Contigüidad Temporal Estricta**:
   * En una secuencia continua, cada plano debe comenzar exactamente en el punto donde termina el plano anterior:
     $$\text{start\_time}_{\text{plano } n} = \text{end\_time}_{\text{plano } n-1}$$
   * Al añadir o recortar un plano, asegúrate de mantener la coherencia del timeline sin dejar huecos no intencionados.

2. **Precisión SMPTE (30 fps)**:
   * Los saltos de transporte (`director_seek`) y la duración de los planos se calculan a 30 fotogramas por segundo (`00:00:01:00` = 1.0 segundo = 30 frames).

3. **Política de Consumo de Cuota de Inferencia**:
   > [!CAUTION]
   > - **NUNCA** generes imágenes en bucle llamando a APIs de IA generativa para pruebas, tests de integración o comprobaciones dummy.
   > - Para maquetas, secuencias de prueba o demostraciones, genera imágenes placeholder locales simples (ej. mediante Python con Pillow) o reutiliza assets existentes en `keyframes/`.
   > - Cuando el usuario solicite explícitamente generar un fotograma final de alta calidad, genera **un único keyframe** y guárdalo directamente en `paths.keyframes_dir`.
   > - Si una API devuelve error de cuota (429 / RESOURCE_EXHAUSTED), **detente de inmediato** y no reintentes.

---

## 3. Flujos de Trabajo de Dirección

### Flujo A: Creación y Planificación de una Nueva Secuencia

1. **Crear el proyecto**: Invoca `director_new_project` especificando `project_name`, duración total, FPS y BPM. La suite creará automáticamente la estructura física de carpetas en `~/.timeline-director/projects/<slug>/`.
2. **Definir el reparto**: Si la secuencia involucra personajes (ej. Vega, Nova, Twinber), regístralos con `director_add_character` indicando su rol, color distintivo y si son cantantes (`is_singer`).
3. **Estructurar los planos**:
   * Modifica el plano inicial #1 con `director_update_shot` para asignar título, sección y prompt descriptivo.
   * Agrega los planos sucesivos con `director_add_shot` asegurando la contigüidad temporal de inicio y fin.
4. **Vincular fotogramas clave y prompts visuales**: Tras colocar las imágenes de referencia en `paths.keyframes_dir`, enlázalas a sus respectivos planos usando `director_set_shot_image`, suministrando siempre el prompt visual correspondiente (`prompt_start` para T0 o `prompt_end` para FLF2V) para que la pestaña Plano quede documentada.
5. **Guardar y Verificar**: Ejecuta `director_save_project` y comprueba con `director_get_state` que la secuencia quedó registrada con sus metadatos y rutas intactas.

---

### Flujo B: Edición de Diálogos y Pistas Vocales (GANTT)

1. **Registrar tramos vocales**: Usa `director_add_voice` con los tiempos de inicio/fin, el texto lírico o diálogo, y el personaje asignado.
2. **Uso de la herramienta Cuchilla (Split)**: Si un verso o línea debe dividirse para alternar entre personajes (Call & Response), emplea `director_split_voice` en el segundo deseado.
3. **Reasignar cantantes**: Con `director_update_subtitle`, ajusta la asignación del intérprete sobre el fragmento dividido para reflejar los estilos de voz en el GANTT vocal.

---

### Flujo C: Dirección de Rodaje (Takes & Review)

1. **Navegación al plano de rodaje**: Usa `director_seek` para desplazar el cabezal de la mesa de dirección al fotograma exacto del plano.
2. **Anotaciones de dirección**: Registra directrices visuales, encuadres o notas técnicas con `director_set_note` actualizando el estado del plano (ej. `review`, `approved`, `in_progress`).
3. **Asignación de tomas de vídeo**: Cuando se disponga de un render o rush de vídeo, actualiza el plano con `director_update_shot` asociando el clip a su `video_path`.
