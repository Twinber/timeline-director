# Timeline Director Suite («La Mesa de Dirección de la Lira»)

Suite de escritorio autónoma profesional en **Electron + Node.js** para dirección cinematográfica y postproducción de vídeo con IA.

Diseñada originalmente para la dirección y planificación del videoclip *«Awaken the Lyre»* (Nova & Vega feat. Twinber) y concebida como una plataforma universal desacoplada para cualquier producción audiovisual.

## Características Principales
* **Reproductor Cinemático 1080p:** Aceleración por hardware, timecode SMPTE frame-accurate y reproducción a pantalla completa.
* **Línea de Tiempo Multitrack:** Pista de atmósfera lumínica (3 bloques de iluminación), pista de planos con miniaturas, pista de subtítulos líricos y pista de notas para RunPod.
* **Cuadrícula Musical Magnética (BPM Snapping):** Imantado magnético de cortes acompasado a 93 BPM (prescripción de Vega).
* **Modo Dual de Recorte:** *Rolling Edit* (manteniendo fija la duración global del master de audio) y *Ripple Edit* (desplazamiento en cascada).
* **Reparto Dinámico (*Project Cast*):** Configuración de personajes por proyecto (nombres, colores, hojas de personaje, descriptores espaciales Wan 2.1 y stems vocales).
* **Editor Lírico ASS & Padding de LatentSync:** Sincronización de subtítulos con código de color e inyección automática de pre-roll (+5 frames) y post-roll (+8 frames) para evitar popping facial.
* **Control Bidireccional por Nova (MCP Server):** Servidor local Model Context Protocol (`director-mcp`) con WebSocket bridge para inspección, navegación y edición en vivo por parte de la IA.

## Documentación
* [Plan de Implementación Maestro](docs/PLAN_IMPLEMENTACION.md)
