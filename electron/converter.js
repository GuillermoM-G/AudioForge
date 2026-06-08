// Motor de conversión: probe de metadata, extracción de carátula,
// construcción de argumentos FFmpeg y ejecución con progreso.
import { spawn, execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import os from 'node:os'

// ---------------------------------------------------------------------------
// Perfiles de formato de salida
// ---------------------------------------------------------------------------
export const FORMATS = {
  mp3: { ext: 'mp3', codec: 'libmp3lame', lossy: true, vbr: true },
  wav: { ext: 'wav', codec: 'pcm_s16le', lossy: false },
  flac: { ext: 'flac', codec: 'flac', lossy: false },
  aac: { ext: 'aac', codec: 'aac', lossy: true, vbr: false },
  ogg: { ext: 'ogg', codec: 'libvorbis', lossy: true, vbr: true },
  opus: { ext: 'opus', codec: 'libopus', lossy: true, vbr: true },
  m4a: { ext: 'm4a', codec: 'aac', lossy: true, vbr: false },
  aiff: { ext: 'aiff', codec: 'pcm_s16be', lossy: false },
}

// Formatos que admiten carátula embebida de forma fiable
// Formatos cuyo contenedor admite carátula embebida de forma fiable.
// (WAV/RIFF no admite stream de imagen; OGG requiere base64 en comentario vorbis;
//  AAC/ADTS no tiene contenedor de metadata — esos no pueden llevar carátula.)
const COVER_SUPPORT = new Set(['mp3', 'flac', 'm4a', 'aiff'])

// Contador para nombres de temporales únicos aun bajo concurrencia (Date.now()
// puede repetirse entre llamadas casi simultáneas del pool de análisis).
let tmpSeq = 0
function tmpName(prefix, ext) {
  return join(os.tmpdir(), `${prefix}-${process.pid}-${Date.now()}-${tmpSeq++}.${ext}`)
}

// Mapa calidad VBR (0 = mejor) por códec
const MP3_VBR_QUALITY = { high: 0, medium: 4, low: 7 }
const VORBIS_VBR_QUALITY = { high: 8, medium: 5, low: 3 }

// Profundidad de bits para formatos sin pérdida
function losslessCodec(format, bitDepth) {
  const d = String(bitDepth || 16)
  if (format === 'wav') {
    return { '16': 'pcm_s16le', '24': 'pcm_s24le', '32': 'pcm_s32le' }[d] || 'pcm_s16le'
  }
  if (format === 'aiff') {
    return { '16': 'pcm_s16be', '24': 'pcm_s24be', '32': 'pcm_s32be' }[d] || 'pcm_s16be'
  }
  return null
}

// ---------------------------------------------------------------------------
// Probe de metadata vía ffprobe
// ---------------------------------------------------------------------------
export function probeMedia(ffprobePath, filePath) {
  return new Promise((resolve, reject) => {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath,
    ]
    execFile(ffprobePath, args, { maxBuffer: 1024 * 1024 * 16 }, (err, stdout) => {
      if (err) return reject(err)
      try {
        const data = JSON.parse(stdout)
        const audio = (data.streams || []).find((s) => s.codec_type === 'audio') || {}
        const hasCover = (data.streams || []).some(
          (s) => s.codec_type === 'video' && (s.disposition?.attached_pic === 1 || true)
        )
        const tags = data.format?.tags || {}
        const lower = {}
        for (const [k, v] of Object.entries(tags)) lower[k.toLowerCase()] = v
        // Profundidad de bits real del stream (para preservarla al normalizar lossless).
        const bitDepth = parseInt(audio.bits_per_raw_sample) || parseInt(audio.bits_per_sample) || 0
        resolve({
          duration: parseFloat(data.format?.duration) || 0,
          bitRate: parseInt(data.format?.bit_rate) || 0,
          sampleRate: parseInt(audio.sample_rate) || 0,
          channels: audio.channels || 0,
          bitDepth,
          codec: audio.codec_name || '',
          formatName: data.format?.format_name || '',
          size: parseInt(data.format?.size) || 0,
          hasCover,
          tags: {
            title: lower.title || '',
            artist: lower.artist || '',
            album: lower.album || '',
            albumartist: lower.album_artist || lower.albumartist || '',
            genre: lower.genre || '',
            date: lower.date || lower.year || '',
            track: lower.track || '',
            comment: lower.comment || '',
          },
        })
      } catch (e) {
        reject(e)
      }
    })
  })
}

// Extrae la carátula embebida y la devuelve como dataURL. Con `size`, la escala a
// ese ancho máximo (para miniaturas ligeras del historial).
export async function extractCover(ffmpegPath, filePath, size = 0) {
  const tmp = tmpName('af-cover', 'jpg')
  const vf = size ? ['-vf', `scale='min(${size},iw)':-1`] : []
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-y', '-i', filePath, '-an', ...vf, '-vcodec', 'mjpeg', '-frames:v', '1', tmp])
    p.on('error', () => resolve(null))
    p.on('close', async (code) => {
      if (code !== 0) return resolve(null)
      try {
        const buf = await fs.readFile(tmp)
        await fs.unlink(tmp).catch(() => {})
        resolve(`data:image/jpeg;base64,${buf.toString('base64')}`)
      } catch {
        resolve(null)
      }
    })
  })
}

// Genera un espectrograma (tiempo × frecuencia) del archivo y lo devuelve como
// dataURL PNG. La escala de frecuencia es LINEAL: la fila superior de la imagen
// corresponde a Nyquist (sampleRate/2) y la inferior a 0 Hz, lo que permite
// mapear cualquier fila a una frecuencia exacta para analizar el corte real.
export function generateSpectrogram(ffmpegPath, filePath, { width = 1024, height = 320 } = {}) {
  const tmp = tmpName('af-spec', 'png')
  // Downmix a mono para una lectura de energía limpia + espectrograma de intensidad.
  const lavfi = `aformat=channel_layouts=mono,showspectrumpic=s=${width}x${height}:mode=combined:color=intensity:scale=log:fscale=lin:legend=0:gain=1.1`
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-y', '-i', filePath, '-lavfi', lavfi, '-frames:v', '1', tmp])
    p.on('error', () => resolve(null))
    p.on('close', async (code) => {
      if (code !== 0) return resolve(null)
      try {
        const buf = await fs.readFile(tmp)
        await fs.unlink(tmp).catch(() => {})
        resolve({ dataUrl: `data:image/png;base64,${buf.toString('base64')}`, width, height })
      } catch {
        resolve(null)
      }
    })
  })
}

// Genera una FORMA DE ONDA (peak envelope) del archivo y la devuelve como dataURL
// PNG con fondo transparente — para el comparador A/B y el reproductor. Muestra la
// envolvente de pico por canal apilada, lo que permite comparar visualmente dinámica
// y clipping entre original y convertido.
export function generateWaveform(ffmpegPath, filePath, { width = 1000, height = 240, color = '6366f1' } = {}) {
  const tmp = tmpName('af-wave', 'png')
  // scale=sqrt expande las amplitudes bajas → la onda se ve más amplia y legible
  // (un -20 dB ocuparía ~10% en lineal); draw=full = envolvente sólida.
  const lavfi = `showwavespic=s=${width}x${height}:colors=0x${color}:split_channels=0:scale=sqrt:draw=full`
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-y', '-i', filePath, '-lavfi', lavfi, '-frames:v', '1', tmp])
    p.on('error', () => resolve(null))
    p.on('close', async (code) => {
      if (code !== 0) return resolve(null)
      try {
        const buf = await fs.readFile(tmp)
        await fs.unlink(tmp).catch(() => {})
        resolve({ dataUrl: `data:image/png;base64,${buf.toString('base64')}`, width, height })
      } catch {
        resolve(null)
      }
    })
  })
}

// Genera un espectrograma CON LEYENDA (eje de frecuencia, eje de tiempo y escala
// de dB) dibujada por FFmpeg, para la vista ampliada. Es una segunda imagen aparte
// de la "limpia" porque la leyenda añade márgenes que romperían el análisis de píxeles.
export function generateSpectrogramLegend(ffmpegPath, filePath, { width = 860, height = 380 } = {}) {
  const tmp = tmpName('af-specleg', 'png')
  const lavfi = `aformat=channel_layouts=mono,showspectrumpic=s=${width}x${height}:mode=combined:color=intensity:scale=log:fscale=lin:legend=1:gain=1.1`
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath, ['-y', '-i', filePath, '-lavfi', lavfi, '-frames:v', '1', tmp])
    p.on('error', () => resolve(null))
    p.on('close', async (code) => {
      if (code !== 0) return resolve(null)
      try {
        const buf = await fs.readFile(tmp)
        await fs.unlink(tmp).catch(() => {})
        resolve({ dataUrl: `data:image/png;base64,${buf.toString('base64')}` })
      } catch {
        resolve(null)
      }
    })
  })
}

// ---------------------------------------------------------------------------
// Construcción de argumentos de conversión
// ---------------------------------------------------------------------------
export function buildArgs({ input, output, options, probe }) {
  const fmt = FORMATS[options.format]
  if (!fmt) throw new Error(`Formato no soportado: ${options.format}`)

  const args = ['-y', '-i', input]

  // La normalización NO se aplica aquí: la conversión solo convierte. La ganancia
  // se aplica en un segundo paso sobre el archivo CONVERTIDO (ver buildNormalizeArgs).

  // Mapeo de pistas: audio siempre; carátula si procede
  const keepCover =
    options.keepCover !== false &&
    probe?.hasCover &&
    COVER_SUPPORT.has(options.format)
  if (keepCover) {
    args.push('-map', '0:a', '-map', '0:v:0?', '-c:v', 'copy', '-disposition:v:0', 'attached_pic')
  } else {
    args.push('-map', '0:a')
  }

  // Códec de audio
  let ditherFilter = null
  if (fmt.lossy) {
    args.push('-c:a', fmt.codec)
    const mode = options.bitrateMode || 'cbr'
    const br = parseInt(options.bitrate) || 192
    if (options.format === 'opus') {
      // Opus codifica con -b:a como objetivo; -vbr on/off según el modo elegido.
      args.push('-b:a', `${br}k`, '-vbr', mode === 'vbr' ? 'on' : 'off')
    } else if (mode === 'vbr' && fmt.vbr) {
      if (options.format === 'mp3') {
        args.push('-q:a', String(MP3_VBR_QUALITY[options.quality] ?? 2))
      } else if (options.format === 'ogg') {
        args.push('-q:a', String(VORBIS_VBR_QUALITY[options.quality] ?? 6))
      }
    } else {
      args.push('-b:a', `${br}k`)
    }
    if (options.format === 'm4a' || options.format === 'aac') {
      // El codificador AAC nativo es experimental para algunos modos
      args.push('-strict', '-2')
    }
  } else {
    const codec = losslessCodec(options.format, options.bitDepth) || fmt.codec
    args.push('-c:a', codec)
    if (options.format === 'flac') {
      args.push('-compression_level', String(options.flacLevel ?? 5))
      if (options.bitDepth === '24') args.push('-sample_fmt', 's32')
    }
    // Dithering al REDUCIR la profundidad de bits (p.ej. máster 24-bit → 16-bit):
    // añade ruido de conformado para evitar distorsión de cuantización. Solo si la
    // fuente tiene más bits que el destino. triangular_hp = buen estándar perceptual.
    const targetDepth = parseInt(options.bitDepth) || 16
    const srcDepth = probe?.bitDepth || 0
    if (options.dither !== false && srcDepth && targetDepth < srcDepth) {
      ditherFilter = 'aresample=dither_method=triangular_hp'
    }
  }

  // Frecuencia de muestreo
  if (options.sampleRate && options.sampleRate !== 'original') {
    args.push('-ar', String(options.sampleRate))
  }
  // Canales
  if (options.channels && options.channels !== 'original') {
    args.push('-ac', options.channels === 'mono' ? '1' : '2')
  }
  // Cadena de filtros de audio: normalización (ganancia/limitador) ANTES del dither
  // (el dither va al final, en la cuantización de salida). En PASADA ÚNICA la conversión
  // y la normalización ocurren en el mismo proceso → más rápido.
  const af = []
  if (options.normFilter) af.push(options.normFilter)
  if (ditherFilter) af.push(ditherFilter)
  if (af.length) args.push('-af', af.join(','))

  // Metadata: copiar de origen y aplicar ediciones
  args.push('-map_metadata', '0')
  if (options.metadata) {
    for (const [key, val] of Object.entries(options.metadata)) {
      if (val !== undefined && val !== null && String(val).length) {
        args.push('-metadata', `${key}=${val}`)
      }
    }
  }

  // Contenedor para m4a (necesita ipod/mp4)
  if (options.format === 'm4a') args.push('-f', 'ipod')

  // MP3: escribir ID3v2.3 (no v2.4). Windows Explorer y muchos reproductores solo
  // muestran la carátula y metadata si están en ID3v2.3.
  if (options.format === 'mp3') args.push('-id3v2_version', '3', '-write_id3v2', '1')
  // AIFF: la carátula va en un chunk ID3 que hay que habilitar explícitamente.
  if (options.format === 'aiff' && keepCover) args.push('-write_id3v2', '1')

  // Progreso legible por máquina en stdout
  args.push('-progress', 'pipe:1', '-nostats')
  args.push(output)
  return args
}

// dB → amplitud lineal (0..1) para el techo del limitador.
const dbToLin = (db) => Math.pow(10, db / 20)

// Compresor SUAVE opcional. Ratio bajo (2:1), ataque medio y release lento con
// detección de pico: rebaja solo los picos más altos preservando los transitorios
// y la sensación de dinámica → permite ganar loudness después SIN bombeo ni
// aplastamiento. makeup=0: la ganancia la aporta la etapa siguiente, no el compresor.
// makeup=1 (unidad, sin ganancia de makeup; el rango válido de FFmpeg es 1..64): la
// ganancia la aporta la etapa siguiente, el compresor solo doma picos.
export const SOFT_COMPRESSOR = 'acompressor=threshold=-18dB:ratio=2:attack=20:release=250:knee=6:makeup=1:detection=peak'

// Margen extra de true-peak para formatos CON PÉRDIDA: el códec añade picos
// inter-muestra al recodificar, así que el procesamiento interno apunta 1 dB por
// debajo del techo pedido → la salida final queda ≈ en el techo, sin clipping.
const LOSSY_TP_HEADROOM = 1.0

// Limitador de pico con lookahead, usado como RED DE SEGURIDAD de true-peak. Nunca
// recorta de forma brusca (limita con anticipación); asc suaviza la liberación para
// evitar bombeo; level=disabled evita que suba el nivel por su cuenta. El techo se
// fija ~1 dB bajo 0 dBFS (headroom estándar para inter-sample peaks tras recodificar).
function peakLimiter(ceilingDb, { attack = 5, release = 50 } = {}) {
  // Acotamos TODOS los parámetros a los rangos válidos de alimiter para que un valor
  // mal configurado NO rompa el filtergraph: limit [0.0625,1.0], attack [0.1,80] ms,
  // release [1,8000] ms. (Un campo vacío del usuario llegaba como 0 → error.)
  const lin = Math.min(1, Math.max(0.0625, dbToLin(ceilingDb)))
  const a = Math.min(80, Math.max(0.1, Number.isFinite(attack) && attack > 0 ? attack : 5))
  const r = Math.min(8000, Math.max(1, Number.isFinite(release) && release > 0 ? release : 50))
  return `alimiter=limit=${lin.toFixed(4)}:attack=${a}:release=${r}:asc=1:level=disabled`
}

// Resuelve un PRESET de normalización a una especificación de cadena concreta. Cada
// preset decide qué procesamiento conviene (ganancia/loudness/compresión/limitación)
// para llegar al objetivo sonando lo mejor posible, sin recortar frecuencias.
//   - transparent: mínima intervención → normaliza por pico al techo, sin compresión.
//   - balanced:    loudness consistente conservando dinámica (LUFS -14 lineal).
//   - dj:          más presencia/volumen (compresión suave + LUFS -9 + limitación).
//   - safe:        prioriza no distorsionar (pico a -3 dBFS, techo -2, sin compresión).
//   - advanced:    manual → objetivo de PICO (dBFS) o LUFS + techo + compresión + límite.
export function resolveNormSpec(opt = {}) {
  // numOr: convierte a número válido o usa el valor por defecto. OJO: el isFinite GLOBAL
  // coacciona ('' → 0), por eso usamos Number.isFinite tras Number() y descartamos vacíos
  // → un campo vacío del usuario NO se vuelve 0 (que rompía alimiter / loudnorm).
  const numOr = (v, def) => {
    if (v === '' || v === null || v === undefined) return def
    const n = Number(v)
    return Number.isFinite(n) ? n : def
  }
  // El techo/pico NO puede superar 0 dBFS (no existe headroom positivo en digital).
  const clampCeil = (v, def) => Math.min(0, numOr(v, def))
  const ceiling = clampCeil(opt.normCeiling, -1)
  const base = {
    ceilingDb: ceiling, compress: false, clipProtect: opt.clipProtect !== false,
    attack: Math.min(80, Math.max(0.1, numOr(opt.normAttack, 5))),
    release: Math.min(8000, Math.max(1, numOr(opt.normRelease, 50))),
  }
  // upwardOnly: en los PRESETS la normalización SOLO sube el volumen; nunca baja un
  // tema que ya suena fuerte (si acaso, el limitador doma los picos para quitar
  // clipping, pero sin bajar el cuerpo). En manual avanzado se respeta el objetivo exacto.
  // Intensidad CONFIGURABLE (suave/medio/fuerte) → objetivo de loudness. Cuanto más
  // fuerte, más volumen (y en DJ, más trabajo del limitador). Equilibrado y DJ usan
  // tablas distintas (DJ apunta más alto).
  const intensity = ['suave', 'medio', 'fuerte'].includes(opt.normIntensity) ? opt.normIntensity : 'medio'
  const balLufs = { suave: -16, medio: -14, fuerte: -12 }[intensity]
  const djLufs = { suave: -12, medio: -10, fuerte: -8 }[intensity]
  // push: solo DJ y manual avanzado EMPUJAN al objetivo de loudness (el limitador aporta
  // el extra). Los presets tranquilos topan en el headroom → conservan la dinámica.
  switch (opt.normMode) {
    case 'transparent': return { ...base, method: 'peak', targetPeak: ceiling, compress: false, upwardOnly: true, push: false }
    // Equilibrado: loudness consistente conservando dinámica; intensidad y compresión
    // opcional configurables.
    case 'balanced': return { ...base, method: 'lufs', targetLufs: balLufs, compress: !!opt.normCompress, upwardOnly: true, push: false }
    // DJ: empuja a un objetivo alto (configurable) + limitador true-peak. Compresión
    // opcional para más cuerpo/agresividad (a costa de algo de dinámica).
    case 'dj': return { ...base, method: 'lufs', targetLufs: djLufs, compress: !!opt.normCompress, upwardOnly: true, push: true }
    case 'safe': return { ...base, method: 'peak', targetPeak: Math.min(ceiling, -3), ceilingDb: Math.min(ceiling, -2), compress: false, upwardOnly: true, push: false }
    case 'advanced': return {
      ...base,
      method: opt.advTarget === 'lufs' ? 'lufs' : 'peak',
      targetPeak: clampCeil(opt.normPeak, -1),
      targetLufs: numOr(opt.normLufs, -14),
      compress: !!opt.normCompress,
      upwardOnly: false, push: true,
    }
    default: return { ...base, method: 'lufs', targetLufs: numOr(opt.normLufs, -14), upwardOnly: true, push: false }
  }
}

// Filtro loudnorm de SEGUNDA PASADA (lineal y transparente) construido a partir de
// las medidas de la primera pasada. linear=true aplica una ÚNICA ganancia lineal
// (sin compresión dinámica) salvo que el true-peak obligue a recular para no pasar
// del techo → conserva la dinámica al máximo y evita el bombeo del modo de 1 pasada.
// Sin medidas (fallback) cae a una sola pasada con limitador de true-peak integrado.
export function buildLoudnormSecondPass({ targetLufs = -14, ceilingDb = -1, lra = 11, measured = null }) {
  const parts = [`I=${targetLufs}`, `TP=${ceilingDb}`, `LRA=${lra}`]
  if (measured && isFinite(measured.input_i) && isFinite(measured.input_tp)) {
    parts.push(
      `measured_I=${measured.input_i}`,
      `measured_TP=${measured.input_tp}`,
      `measured_LRA=${isFinite(measured.input_lra) ? measured.input_lra : 7}`,
      `measured_thresh=${isFinite(measured.input_thresh) ? measured.input_thresh : -34}`,
      'linear=true',
    )
    if (isFinite(measured.target_offset)) parts.push(`offset=${measured.target_offset}`)
  }
  return `loudnorm=${parts.join(':')}`
}

// Filtro de preprocesado que IMITA los cambios de la conversión (canales y frecuencia)
// para que la medición de loudness/pico sobre el ORIGINAL coincida con la salida real
// → permite normalizar en UNA sola pasada midiendo el original.
export function preprocessFilter(options = {}) {
  const f = []
  if (options.channels === 'mono') f.push('aformat=channel_layouts=mono')
  else if (options.channels === 'stereo') f.push('aformat=channel_layouts=stereo')
  if (options.sampleRate && options.sampleRate !== 'original') f.push(`aresample=${options.sampleRate}`)
  return f.join(',')
}

// Construye SOLO la cadena de filtros de normalización (sin -i/-c/output) para poder
// aplicarla en la MISMA pasada de conversión (1 sola pasada). Filosofía:
//   - SOLO SUBE el volumen (upwardOnly en presets): nunca baja un tema que ya suena
//     fuerte. Si un tema viene con clipping, el limitador doma los picos para quitarlo
//     SIN bajar el cuerpo → conserva la pegada y el volumen.
//   - El limitador true-peak (red de seguridad) garantiza el techo: arregla clipping
//     y permite empujar temas flojos al objetivo sin pasarse.
//   - Sin compresión por defecto (preserva transitorios/pegada); opcional en avanzado.
export function buildNormalizeFilter({
  method, targetLufs, targetPeak, peakDb, measured = null,
  ceilingDb = -1, compress = false, clipProtect = true, attack = 5, release = 50,
  upwardOnly = false, push = false, lossy = false,
}) {
  // Headroom (margen bajo el techo) para que el TRUE-peak final no lo supere:
  //  - sin limitación (ganancia pura): el overshoot inter-muestra es pequeño (~0.3).
  //  - con limitación/compresión (push/DJ): el limitador crea topes planos que elevan
  //    los picos inter-muestra ~1 dB → más margen. En lossy se suma el peor caso del códec.
  const limiting = push || compress
  const headroom = lossy ? (limiting ? 1.5 : LOSSY_TP_HEADROOM) : (limiting ? 1.0 : 0.3)
  const encCeil = ceilingDb - headroom
  const chain = []
  let willClip = false, gainApplied = null, limited = false, targetMissed = false
  let postPeak = null, hadMeasure = true

  if (compress) chain.push(SOFT_COMPRESSOR)

  if (method === 'lufs') {
    if (measured && isFinite(measured.input_i)) {
      const gainLoud = targetLufs - measured.input_i
      let g = gainLoud
      // push=false (presets tranquilos): NO empujamos por encima del headroom → el pico
      // se queda en el techo y la dinámica se conserva (si no llega al loudness, mejor
      // un poco más bajo que aplastado). push=true (DJ/manual): empuja al objetivo y el
      // limitador aporta el extra (algo de limitación en los picos, no aplastamiento).
      if (!push && isFinite(measured.input_tp)) g = Math.min(g, encCeil - measured.input_tp)
      if (upwardOnly) g = Math.max(0, g) // nunca bajar un tema que ya suena fuerte
      gainApplied = Math.round(g * 10) / 10
      targetMissed = g < gainLoud - 0.5 // se topó antes de llegar al loudness objetivo
      chain.push(`volume=${g.toFixed(2)}dB`)
      if (isFinite(measured.input_tp)) postPeak = measured.input_tp + g
    } else {
      chain.push(`loudnorm=I=${targetLufs}:TP=${encCeil}:LRA=11`) // fallback sin medidas
      hadMeasure = false
    }
  } else { // peak — objetivo de pico (siempre ≤ techo, no necesita empuje)
    const tgt = (isFinite(targetPeak) ? targetPeak : ceilingDb) - headroom
    let g = tgt - (peakDb ?? 0)
    if (upwardOnly) g = Math.max(0, g)
    gainApplied = Math.round(g * 10) / 10
    chain.push(`volume=${g.toFixed(2)}dB`)
    postPeak = (peakDb ?? -120) + g
  }

  // Limitador true-peak: SOLO cuando hace falta → así los presets tranquilos conservan
  // el 100% de la dinámica (el limitador no entra). Hace falta si: empujamos (DJ),
  // hay compresión, no hubo medidas (fallback), o el pico tras la ganancia supera el
  // techo (incluye temas que YA venían con clipping → se quita sin bajar el cuerpo).
  const overCeil = postPeak != null && postPeak > encCeil + 0.05
  const needLimiter = clipProtect && (push || compress || !hadMeasure || overCeil)
  if (needLimiter) {
    chain.push(peakLimiter(encCeil, { attack, release }))
    limited = overCeil || compress || push
    willClip = overCeil
  }

  return { filter: chain.join(',') || 'anull', gainApplied, willClip, limited, targetMissed }
}

// Variante que produce los ARGUMENTOS COMPLETOS de ffmpeg para normalizar un archivo
// ya convertido (usado por tests y por flujos de 2 pasadas). Internamente usa
// buildNormalizeFilter para la cadena.
export function buildNormalizeArgs({
  input, output, ext, method,
  targetLufs, targetPeak, peakDb,
  measured = null, ceilingDb = -1, compress = false, clipProtect = true,
  attack = 5, release = 50, upwardOnly = false, push = false,
  keepCover = true, hasCover = false, bitDepth = 0, bitrate = 0,
}) {
  const fmt = FORMATS[ext] || { codec: 'pcm_s16le' }
  const lossy = !!fmt.lossy
  const lossCodec = !lossy && bitDepth ? losslessCodec(ext, String(bitDepth)) : null
  const { filter, gainApplied, willClip, limited, targetMissed } = buildNormalizeFilter({
    method, targetLufs, targetPeak, peakDb, measured, ceilingDb, compress, clipProtect, attack, release, upwardOnly, push, lossy,
  })
  const args = ['-y', '-i', input, '-af', filter]
  const cover = keepCover && hasCover && COVER_SUPPORT.has(ext)
  if (cover) args.push('-map', '0:a', '-map', '0:v:0?', '-c:v', 'copy', '-disposition:v:0', 'attached_pic')
  else args.push('-map', '0:a')
  args.push('-map_metadata', '0', '-c:a', lossCodec || fmt.codec)
  if (fmt.lossy && bitrate) args.push('-b:a', `${parseInt(bitrate)}k`)
  if (ext === 'flac' && (bitDepth === 24 || bitDepth === 32)) args.push('-sample_fmt', 's32')
  if (ext === 'm4a') args.push('-f', 'ipod')
  if (ext === 'mp3') args.push('-id3v2_version', '3', '-write_id3v2', '1')
  args.push('-progress', 'pipe:1', '-nostats', output)
  return { args, willClip, gainApplied, filter, limited, targetMissed }
}

// ---------------------------------------------------------------------------
// Ejecución de la conversión con reporte de progreso
// ---------------------------------------------------------------------------
export function convertFile({ ffmpegPath, args, durationSec, onProgress, signal }) {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath, args)
    let stderr = ''
    const startedAt = performance.now()

    if (signal) {
      const onAbort = () => {
        proc.kill('SIGKILL')
      }
      signal.addEventListener('abort', onAbort, { once: true })
      proc.on('close', () => signal.removeEventListener('abort', onAbort))
    }

    proc.stdout.on('data', (chunk) => {
      const text = chunk.toString()
      // Buscar out_time_us / out_time_ms para calcular el porcentaje
      const m = text.match(/out_time_(us|ms)=(\d+)/)
      if (m && durationSec > 0) {
        const value = parseInt(m[2])
        const seconds = m[1] === 'us' ? value / 1e6 : value / 1e3
        const percent = Math.min(99, Math.max(0, (seconds / durationSec) * 100))
        const elapsed = (performance.now() - startedAt) / 1000
        const eta = percent > 1 ? elapsed * (100 / percent - 1) : null
        onProgress?.({ percent, eta })
      }
    })

    proc.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
      if (stderr.length > 8000) stderr = stderr.slice(-8000)
    })

    proc.on('error', (err) => reject(err))
    proc.on('close', (code) => {
      if (signal?.aborted) return reject(new Error('cancelled'))
      if (code === 0) {
        onProgress?.({ percent: 100, eta: 0 })
        resolve()
      } else {
        reject(new Error(stderr.split('\n').filter(Boolean).slice(-3).join(' ') || `ffmpeg salió con código ${code}`))
      }
    })
  })
}
