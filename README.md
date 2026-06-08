# AudioForge 🎵

Conversor y **normalizador de audio profesional, portable y 100% offline** para Windows. Sin instalación: descomprime y ejecuta el `.exe`.

![formatos](https://img.shields.io/badge/formatos-MP3·WAV·FLAC·AAC·OGG·OPUS·M4A·AIFF-3b82f6)

> **Este repositorio contiene el código fuente.** El ejecutable portable es un artefacto que se genera al compilar (ver [Compilar desde el código](#️-compilar-desde-el-código-desarrolladores)) y se publica en la pestaña [**Releases**](https://github.com/GuillermoM-G/AudioForge/releases). No se versiona en el repo (binarios y carpeta `release/` están en `.gitignore`).

AudioForge no es un conversor básico: combina conversión por lotes, **análisis de calidad real** del audio, **normalización con cadena de procesamiento profesional** (loudness/pico, compresión y limitación true‑peak) y un **reproductor A/B** para comparar original ↔ convertido — pensado para que cualquiera (sepa o no de sonido) obtenga un resultado profesional.

## ✨ Características

### Conversión
- **Portable y offline** — FFmpeg embebido; funciona en cualquier Windows x64 sin instalar nada.
- **Arrastrar y soltar** archivos *o carpetas completas* (exploración recursiva).
- **Conversión por lotes en paralelo** (multi‑hilo, escala con los núcleos de la CPU) con **progreso conjunto** y por archivo.
- **Formatos:** MP3, WAV, FLAC, AAC, OGG, **Opus**, M4A, AIFF.
- **CBR/VBR**, presets 96–320 kbps, sin pérdida 16/24/32‑bit, **dithering** al reducir profundidad de bits.
- **Frecuencia de muestreo** (22.05k–96k) y **canales** (mono/estéreo) configurables.
- **↺ Mantener formato** — cada archivo conserva su formato; ideal para **solo normalizar** sin cambiar de formato (lossless = cero pérdida; lossy = re‑codifica a ≥320 kbps para perder lo mínimo).
- **Reordenar la cola** arrastrando · **selección múltiple** y **seleccionar todo** · selección/eliminación por lotes.

### Normalización profesional (cadena inteligente)
La normalización actúa como una **cadena de audio profesional** que elige ganancia, compresión y limitación según cada archivo, **sin recortar frecuencias ni aplastar la dinámica**, y **sin clipping** (limitador true‑peak con headroom para el códec). Presets configurables y **explicados**:

| Preset | Qué hace |
|---|---|
| **Transparente** | Mínima intervención: ganancia al pico objetivo, limita solo si hace falta. Conserva toda la dinámica. |
| **Loudness equilibrado** | Volumen consistente (−14 LUFS) conservando la dinámica. Intensidad configurable (Suave/Media/Fuerte). |
| **DJ / Club** | Más presencia y volumen percibido vía limitador true‑peak. Intensidad configurable; compresión opcional. |
| **Máx. anti‑clipping** | Prioriza no distorsionar (pico −3 dBFS, techo −2 dBTP). |
| **Manual avanzado** | Control total: objetivo de pico/LUFS, techo, ataque/release del limitador y compresión. |

- **Solo sube el volumen**: nunca baja un tema que ya suena fuerte (si trae clipping, lo doma con el limitador sin bajar el cuerpo).
- Avisa si no puede llegar al objetivo sin degradar (prioriza la dinámica).
- Resumen en el historial: preset, ganancia aplicada, techo, si actuó el limitador.

### Análisis de calidad REAL
- **Espectrograma + forma de onda** (conmutables) con vista ampliada.
- Detección de la **frecuencia útil real**, corte de códec, **bitrate efectivo**, rango dinámico, **LUFS**, **true peak**, clipping y artefactos — **sin fiarse del bitrate/extensión declarados**.
- **Detecta falsificaciones**: falsos lossless, falsos MP3 320, transcodificaciones y "hi‑res" falso.
- **Robusto ante clipping**: un máster clippeado no se infravalora por un falso corte de frecuencia.
- Análisis **automático** de la cola y del historial (en segundo plano, con barra de progreso).

### Reproductor integrado
- Reproductor acoplado abajo: **play/pausa, barra de progreso (seek), volumen, duración y nombre**.
- **Bucle** y **anterior/siguiente** (reproducción continua de la lista).
- En el historial, conmutador **A/B Original ↔ Convertido** (por defecto suena el convertido).

### Comparador A/B
- Vista ampliada **Original vs Convertido**: espectrograma / forma de onda + **métricas antes/después** (calidad, frecuencia útil, bitrate, sample rate, rango dinámico, loudness, true peak).

### Interfaz
- Tema **oscuro/claro**, animaciones suaves, **multilenguaje** (Español/English).
- Historial persistente, presets personalizables, edición de metadata ID3, carátula.

> **Nota sobre GPU:** la aceleración GPU de FFmpeg solo aplica a vídeo. La conversión de audio es de CPU; AudioForge optimiza con **procesamiento paralelo multi‑hilo**.

## 🚀 Uso

1. Descarga **`AudioForge-Win64-Portable.zip`** desde [**Releases**](https://github.com/GuillermoM-G/AudioForge/releases) (o compílalo tú mismo, ver más abajo), descomprímelo y abre **`AudioForge.exe`**.
2. Arrastra tus archivos o carpetas a la ventana.
3. Elige formato y ajustes en el panel derecho. Para **solo normalizar**, activa **Normalizar**, elige preset y pulsa **↺ Mantener formato**.
4. (Opcional) Carpeta de salida, metadata, reordenar la cola.
5. Pulsa **Convertir**.

> Para ver el **espectro/forma de onda y la calidad real**, selecciona un archivo (panel derecho) y amplía el análisis. En el **Historial**, abre la **Comparación A/B** para ver original vs convertido.

## 📦 Distribución

Los binarios se publican en la pestaña [**Releases**](https://github.com/GuillermoM-G/AudioForge/releases). Al compilar se generan en la carpeta `release/` (ignorada por Git):

| Distribución | Archivo | Cuándo usarla |
|---|---|---|
| **Carpeta portable (recomendada)** | `AudioForge-Win64-Portable.zip` → `AudioForge.exe` | **Funciona con Smart App Control activado** (Windows 11). Usa el runtime de Electron sin modificar, de reputación reconocida. |
| Ejecutable único | `AudioForge-Portable-1.0.0.exe` | Cómodo (un archivo) en PCs **sin** Smart App Control. |

### ⚠️ Sobre Smart App Control (Windows 11)
SAC bloquea ejecutables **únicos sin reputación ni firma**. La **carpeta portable** evita el problema porque su lanzador es el runtime de Electron sin alterar (hash reputado). Si tienes SAC activado, **usa la carpeta portable**.

### Generar la carpeta portable
```powershell
npm run build:renderer
powershell -ExecutionPolicy Bypass -File scripts/build-portable.ps1
```
> Genera `release/AudioForge-Win64-Portable.zip`. Súbelo como *asset* a una Release de GitHub para distribuirlo.

---

## 🛠️ Compilar desde el código (desarrolladores)

```bash
npm install
npm run dev            # desarrollo (Vite + Electron)
npm run build:renderer # compila la interfaz a dist/
npm run build          # genera release/AudioForge-Portable-1.0.0.exe (exe único)
```

Tests del motor (sin GUI):
```bash
node scripts/qualitytest.mjs    # análisis de calidad (falsos lossless/320, transcodes)
node scripts/normtest.mjs       # normalización: presets, sin clip, no aplastar, no bajar fuertes
node scripts/detect320test.mjs  # MP3 320 vs lossless
node scripts/bitdepthtest.mjs   # profundidad de bits en normalización
```

### Stack
- **Electron** (proceso principal + ventana sin marco; protocolo `afmedia://` para el reproductor con seek).
- **React + Vite + TailwindCSS + Framer Motion** (interfaz).
- **FFmpeg / FFprobe** embebidos (`ffmpeg-static`, `ffprobe-static`).
- **electron-builder** (portable) + `scripts/build-portable.ps1` (carpeta portable compatible con SAC).

### Estructura
```
electron/        Proceso principal y motor
  main.js          Ventana, IPC, cola con concurrencia, normalización 1 pasada,
                   historial, presets, protocolo de medios (reproductor)
  preload.cjs      Puente seguro (contextBridge)
  converter.js     Probe, carátula, espectrograma/forma de onda, buildArgs,
                   resolveNormSpec + buildNormalizeFilter (cadena profesional)
  analyzer.js      Medición loudness/true-peak/astats + análisis de calidad
  quality-core.js  Lógica PURA del veredicto de calidad (testeable sin Electron)
  ffmpeg-paths.js  Resolución de binarios (dev vs empaquetado)
src/             Renderer React
  App.jsx          Estado global, orquestación, reproductor acoplado
  components/      TitleBar, DropZone, FileList, SettingsPanel, MetadataPanel,
                   HistoryPanel, HistoryDetail, Spectrogram, AudioPlayer, ABCompareModal
  lib/             i18n, constantes, caché de análisis, utilidades de formato
scripts/         build-portable.ps1, prepare-ffmpeg.js y tests (*.mjs)
```
