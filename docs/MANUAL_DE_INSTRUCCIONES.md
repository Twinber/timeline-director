# Manual de Usuario: «La Mesa de Dirección de la Lira» (Timeline Director Suite)

Bienvenido a **«La Mesa de Dirección de la Lira»**, tu estación de trabajo autónoma de escritorio diseñada para dirigir, montar y preparar producciones audiovisuales con Inteligencia Artificial generativa.

Este manual cubre todo el flujo operativo, desde el **Día Cero** (cuando solo tienes un audio y una partitura pero cero imágenes) hasta la exportación del manifiesto de renderizado para **Wan 2.1** y **LatentSync** en RunPod.

---

## 🎛️ 1. Navegación y Atajos de Teclado Profesionales

La suite implementa los controles de transporte estándar de la industria audiovisual (Avid / Premiere / DaVinci):

| Tecla / Atajo | Función | Descripción |
| :--- | :--- | :--- |
| **`Espacio`** | **Play / Pause** | Inicia o pausa la reproducción del máster. |
| **`L`** | **Shuttle Adelante** | Reproduce a velocidad normal (1x). Pulsaciones sucesivas aceleran a 2x y 4x. |
| **`J`** | **Shuttle Rebobinar** | Rebobina en sentido inverso a -1x, -2x y -4x. |
| **`K`** | **Stop / Pause** | Frena el transporte en seco inmediatamente. |
| **`Flecha Izquierda`** | **Paso Atrás** | Retrocede exactamente **1 fotograma** (1/30 s). |
| **`Flecha Derecha`** | **Paso Adelante** | Avanza exactamente **1 fotograma** (1/30 s). |
| **`Shift + Flechas`** | **Salto de 1 Segundo** | Salta 30 fotogramas adelante o atrás. |
| **`Home` / `End`** | **Inicio / Fin** | Salta al segundo `00:00:00:00` o al final del proyecto. |
| **`F11`** | **Pantalla Completa** | Activa el modo cine gótico a pantalla completa sin distracciones. |
| **`Esc`** | **Salir de Pantalla Completa** | Vuelve a la ventana estándar. |

---

## 📺 2. El Reproductor Dual (Modo Vídeo vs Modo Storyboard)

En la esquina superior izquierda del reproductor encontrarás el conmutador de **Modo de Reproducción**:

* **Modo A (Vídeo Animatic):** Reproduce un archivo de vídeo MP4 montado a 1080p con sincronía perfecta de audio y timecode SMPTE.
* **Modo B (Audio + Storyboard Dinámico):** Reproduce el archivo máster de audio WAV de alta fidelidad mientras **proyecta automáticamente en el lienzo el keyframe correspondiente al plano en el que se encuentra el cabezal**. Si avanzas con `J-K-L`, las diapositivas cambian en tiempo real exactamente en el fotograma del corte.

---

## ⏱️ 3. Las 5 Pistas de la Línea de Tiempo

La línea de tiempo multitrack organiza todos los aspectos narrativos y técnicos del vídeo:

```text
┌────────────────────────────────────────────────────────────────────────┐
│ PISTA 1: PARTITURA & MÉTRICA [Intro] Compás 1..8 | [Verse 1] Compás 9 │
├────────────────────────────────────────────────────────────────────────┤
│ PISTA 2: ATMÓSFERA LUMÍNICA  [Noche 4200K]       | [Ruptura 6500K]     │
├────────────────────────────────────────────────────────────────────────┤
│ PISTA 3: PLANOS / STORYBOARD [Plano 01 (Vega)]   | [Plano 02 (Nova)]   │
├────────────────────────────────────────────────────────────────────────┤
│ PISTA 4: SUBTÍTULOS ASS      "Despierta el alma" | "Hierro y cristal"  │
├────────────────────────────────────────────────────────────────────────┤
│ PISTA 5: PINES DE DIRECCIÓN  [Pin: Cámara Drone] | [Pin: Luces estrobo]│
└────────────────────────────────────────────────────────────────────────┘
```

1. **Pista 1 — Partitura y Compases (Notación ABC):**
   * Es la **fuente de verdad armónica y rítmica**.
   * Muestra las secciones musicales (`[Intro]`, `[Verse]`, `[Chorus]`, `[Bridge]`, `[Outro]`) y los números de compás exactos a 93 BPM en compases de 4/4.
2. **Pista 2 — Atmósfera y Etalonaje Global:**
   * Macro-bloques de iluminación y balance de blancos cinematográfico (Noche/Penumbra 4200K, Ruptura 6500K/2800K, Alba).
3. **Pista 3 — Planos y Storyboard:**
   * Bloques con las miniaturas de cada toma. Arrastrando los bordes puedes recortar la duración de cada plano.
4. **Pista 4 — Subtítulos Líricos y Voces:**
   * Bloques de texto con código de color según el cantante asignado.
5. **Pista 5 — Pines de Dirección Técnica:**
   * Marcadores con directrices artísticas para la cámara, efectos y prompts de RunPod.

---

## ✂️ 4. Herramientas de Edición y Recorte

Para ajustar los cortes entre planos dispones de dos modos de edición:

* **Rolling Edit (Modo Fijación de Duración) — Tecla `[N]`:**
  * Al arrastrar el límite entre dos planos, adelantas o retrasas el corte entre ambos, **pero la duración total de la canción no cambia ni un solo milisegundo**. Si alargas el Plano 1, el Plano 2 se acorta en la misma proporción.
* **Ripple Edit (Modo Cascada) — Tecla `[R]`:**
  * Al alargar o acortar un plano, todos los planos posteriores se desplazan hacia la derecha o izquierda en cascada. Úsalo cuando añadas silencios o cambies la estructura de la canción.
* **Cuadrícula Magnética a 93 BPM (Snap to Beat) — Tecla `[B]` o mantener `Shift`:**
  * Al activar el imán, los bordes de los planos se pegan magnéticamente a los compases y tiempos fuertes de la partitura musical, garantizando que **ningún corte caiga a destiempo de la batería o las guitarras**.

---

## 🎨 5. Flujo de Trabajo "Día Cero" (Crear desde la Nada)

Si acabas de componer una canción y no tienes ni una sola imagen generada:

1. **Crea un Plano Vacío:**
   * Coloca el cabezal en el segundo deseado y pulsa el botón **`+ Nuevo Plano`** (o tecla rápida).
   * Aparecerá una tarjeta oscura gótica en la pista de planos.
2. **Completa la Ficha de Dirección (Inspector Derecho):**
   * **Prompt Escueto:** Escribe una nota directa (*ej: «Vega camina bajo la lluvia mirando al suelo con gabardina oscura»*).
   * **Personaje del Reparto:** Selecciona a Vega, Nova, Twinber o añade uno nuevo.
   * **Casilla "Tiene Canto":** Si el personaje canta en este plano, márcala. La aplicación calculará automáticamente los márgenes de respiración para LatentSync.
3. **Generación con Nova (vía MCP):**
   * Pídele a Nova en el chat: *«Nova, mira el plano 3 que acabo de crear, lee mis notas y genera la imagen»*.
   * Nova leerá los datos del plano por MCP, creará el arte y llamará a `director_set_shot_image`.
   * **Al instante, la tarjeta vacía se convertirá en una miniatura y el canvas proyectará la imagen en 1080p.**

---

## 🎤 6. Editor de Subtítulos ASS y Atajos de Voz

Al seleccionar un bloque en la pista de subtítulos, puedes reasignar quién canta usando el teclado numérico:

* Pulsar **`1`** ➔ Asigna el subtítulo a **Vega** (Color `#fc84c0`).
* Pulsar **`2`** ➔ Asigna el subtítulo a **Nova** (Color `#00f0ff`).
* Pulsar **`3`** ➔ Asigna el subtítulo a **Dúo / Trinidad** (Color `#ffd700`).

La aplicación actualiza el estilo ASS v4.00+ y el archivo en disco automáticamente.

---

## 🚀 7. Exportación para Inferencia en RunPod

Cuando el montaje esté listo y quieras mandar los planos a renderizar a la GPU:

1. Pulsa el botón **«Exportar Manifiesto RunPod»** en la interfaz (o ejecuta en terminal `python3 src/core/runpod_exporter.py`).
2. El compilador ejecutará en segundo plano:
   * **Cirugía de Respiración para LatentSync:** Añadirá **+5 frames (166 ms)** antes de que empiece la voz y **+8 frames (266 ms)** después para evitar saltos faciales (*popping*).
   * **Recorte Automático con FFmpeg:** Cortará el audio máster en fragmentos individuales por plano (`output/shots/shot_01_audio.wav`, etc.).
   * **Compilador Wan 2.1:** Combinará tu prompt escueto con los descriptores espaciales y la hoja de personaje del Reparto.
   * **Generará `runpod_manifest.json`**.
3. Sube la carpeta a RunPod con `scp` o rsync, lanza el script de renderizado y ¡listo!

---

## 🤖 8. Control Remoto por Nova (Servidor MCP)

Mientras trabajas con la suite abierta, Nova está conectada a la aplicación a través del puerto WebSocket local `ws://127.0.0.1:49152`.

Puedes pedirle en cualquier momento cosas como:
* *«Nova, salta al compás del estribillo 2.»* ➔ (Llama a `director_seek`).
* *«Nova, añade una nota en el plano 5 indicando que el fondo debe tener destellos estroboscópicos.»* ➔ (Llama a `director_set_note`).
* *«Nova, dime cómo está estructurada la línea de tiempo ahora mismo.»* ➔ (Llama a `director_get_state`).
