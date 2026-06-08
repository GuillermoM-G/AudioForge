// Analizador de calidad real de audio. Combina ffprobe (declarado) + astats
// (nivel/dinámica/clipping) + espectrograma (frecuencia útil real, corte artificial)
// y deduce formato/bitrate REAL probable y calidad perceptual, SIN fiarse del
// contenedor, el tamaño ni el bitrate PCM. La lógica vive en quality-core.js.
import { spawn } from 'node:child_process'
import { nativeImage } from 'electron'
import { probeMedia, generateSpectrogram } from './converter.js'
import { computeSpectrum, buildVerdict } from './quality-core.js'

// Loudness EBU R128: LUFS integrado (I) y true peak (TP). Sustituye a loudnorm en
// modo análisis — produce los mismos valores (I/TP) a ~1.6x más rápido, porque
// loudnorm hace un trabajo extra de planificación de ganancia que aquí no usamos.
// La salida va a stderr; el resumen ("Summary:") queda al final, por eso conservamos
// la COLA del stderr al recortar (ebur128 emite una línea de metering cada 0.1 s).
function runLoudness(ffmpegPath, filePath, { duration = 0, onProgress = null, pre = null } = {}) {
  return new Promise((resolve) => {
    const af = (pre ? pre + ',' : '') + 'ebur128=peak=true'
    const p = spawn(ffmpegPath, ['-i', filePath, '-af', af, '-f', 'null', '-'])
    let err = ''
    let lastPct = 0
    p.stderr.on('data', (d) => {
      const s = d.toString()
      err += s; if (err.length > 300000) err = err.slice(-300000)
      // Progreso real: ebur128 imprime "t: <segundos>" por cada frame de metering.
      if (onProgress && duration > 0) {
        let m, tsec = null
        const re = /t:\s*([\d.]+)/g
        while ((m = re.exec(s)) !== null) tsec = parseFloat(m[1])
        if (tsec != null) {
          const pct = Math.min(99, Math.max(0, (tsec / duration) * 100))
          if (pct >= lastPct + 2) { lastPct = pct; onProgress(pct) }
        }
      }
    })
    p.on('error', () => resolve(null))
    p.on('close', () => {
      const si = err.lastIndexOf('Summary:')
      const sum = si >= 0 ? err.slice(si) : err
      const mI = sum.match(/Integrated loudness:[\s\S]*?I:\s*(-?[\d.]+)\s*LUFS/)
      const mTp = sum.match(/True peak:[\s\S]*?Peak:\s*(-?[\d.]+)\s*dBFS/)
      const inputI = mI ? parseFloat(mI[1]) : NaN
      const inputTp = mTp ? parseFloat(mTp[1]) : NaN
      if (!isFinite(inputI) && !isFinite(inputTp)) return resolve(null)
      resolve({ inputI, inputTp })
    })
  })
}

function runAstats(ffmpegPath, filePath, { pre = null } = {}) {
  return new Promise((resolve) => {
    const af = (pre ? pre + ',' : '') + 'astats=metadata=1:measure_perchannel=none'
    const args = ['-i', filePath, '-af', af, '-f', 'null', '-']
    const p = spawn(ffmpegPath, args)
    let err = ''
    p.stderr.on('data', (d) => { err += d.toString(); if (err.length > 200000) err = err.slice(-200000) })
    p.on('error', () => resolve(null))
    p.on('close', () => {
      const num = (re) => { const m = err.match(re); if (!m) return null; const v = parseFloat(m[1]); return isFinite(v) ? v : null }
      const peakDb = num(/Peak level dB:\s*(-?[\d.]+)/)
      const rmsDb = num(/RMS level dB:\s*(-?[\d.]+)/)
      const flatFactor = num(/Flat factor:\s*(-?[\d.]+)/)
      const peakCount = num(/Peak count:\s*(-?[\d.]+)/)
      const bm = err.match(/Bit depth:\s*(\d+)/)
      if (peakDb == null && rmsDb == null) return resolve(null)
      resolve({ peakDb, rmsDb, flatFactor, peakCount, bitDepthUsed: bm ? parseInt(bm[1]) : null })
    })
  })
}

// Luminancia media por fila del PNG (BGRA de nativeImage)
function rowEnergyFromBitmap(data, width, height) {
  const rows = new Float32Array(height)
  for (let y = 0; y < height; y++) {
    let sum = 0
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      sum += 0.299 * data[i + 2] + 0.587 * data[i + 1] + 0.114 * data[i]
    }
    rows[y] = sum / width
  }
  return rows
}

// Medición ligera de loudness/pico (sin espectrograma) para las columnas de
// normalización. Devuelve pico, LUFS, ganancia recomendada y nivel de volumen.
export async function measureLoudness({ ffmpegPath, filePath, duration = 0, onProgress = null, pre = null }) {
  const [astats, loud] = await Promise.all([
    runAstats(ffmpegPath, filePath, { pre }).catch(() => null),
    runLoudness(ffmpegPath, filePath, { duration, onProgress, pre }).catch(() => null),
  ])
  const peakDb = loud && isFinite(loud.inputTp) ? loud.inputTp : (astats?.peakDb ?? null)
  const lufs = loud && isFinite(loud.inputI) ? Math.round(loud.inputI * 10) / 10 : null
  const rmsDb = astats?.rmsDb ?? null
  let recommendedGainDb = null
  if (lufs != null) {
    const toTarget = -14 - lufs
    const headroom = peakDb != null ? (-1 - peakDb) : Infinity
    recommendedGainDb = Math.round(Math.min(toTarget, headroom) * 10) / 10
  } else if (peakDb != null) {
    recommendedGainDb = Math.round((-1 - peakDb) * 10) / 10
  }
  let clipRiskCode = null
  if (peakDb != null) clipRiskCode = peakDb >= 0 ? 'high' : peakDb >= -1 ? 'medium' : 'low'
  // Volumen bajo: LUFS por debajo de -20, o pico muy por debajo de fondo de escala.
  const volumeLevel = (lufs != null ? lufs < -20 : (peakDb != null && peakDb < -6)) ? 'low' : 'ok'
  return {
    peakDb: peakDb != null ? Math.round(peakDb * 10) / 10 : null,
    lufs, rmsDb: rmsDb != null ? Math.round(rmsDb * 10) / 10 : null,
    recommendedGainDb, clipRiskCode, volumeLevel,
  }
}

// Primera pasada de loudnorm: mide I/TP/LRA/umbral reales del archivo en formato
// JSON. Estas medidas alimentan la SEGUNDA pasada lineal (buildLoudnormSecondPass),
// que es la que produce una normalización transparente sin compresión dinámica.
// El JSON se imprime al final del stderr de FFmpeg.
export function measureLoudnormStats({ ffmpegPath, filePath, targetLufs = -14, ceilingDb = -1, duration = 0, onProgress = null, pre = null }) {
  return new Promise((resolve) => {
    const af = (pre ? pre + ',' : '') + `loudnorm=I=${targetLufs}:TP=${ceilingDb}:LRA=11:print_format=json`
    const p = spawn(ffmpegPath, ['-i', filePath, '-af', af, '-f', 'null', '-'])
    let err = ''
    let lastPct = 0
    p.stderr.on('data', (d) => {
      const s = d.toString()
      err += s; if (err.length > 400000) err = err.slice(-400000)
      // Progreso real: FFmpeg imprime "time=HH:MM:SS.ms" en las líneas de stats.
      if (onProgress && duration > 0) {
        let m, tsec = null
        const re = /time=(\d+):(\d+):([\d.]+)/g
        while ((m = re.exec(s)) !== null) tsec = (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3])
        if (tsec != null) {
          const pct = Math.min(99, Math.max(0, (tsec / duration) * 100))
          if (pct >= lastPct + 2) { lastPct = pct; onProgress(pct) }
        }
      }
    })
    p.on('error', () => resolve(null))
    p.on('close', () => {
      const m = err.match(/\{[\s\S]*?\}/)
      if (!m) return resolve(null)
      try {
        const j = JSON.parse(m[0])
        const out = {
          input_i: parseFloat(j.input_i), input_tp: parseFloat(j.input_tp),
          input_lra: parseFloat(j.input_lra), input_thresh: parseFloat(j.input_thresh),
          target_offset: parseFloat(j.target_offset),
        }
        resolve(isFinite(out.input_i) ? out : null)
      } catch { resolve(null) }
    })
  })
}

export async function analyzeAudio({ ffmpegPath, ffprobePath, filePath, ext, onProgress = null }) {
  // Sondeo primero (rápido) para conocer la duración → permite reportar progreso
  // real del análisis pesado (ebur128). Las tres pasadas pesadas van en paralelo.
  const probe = await probeMedia(ffprobePath, filePath).catch(() => null)
  if (!probe) return { ok: false }
  const duration = probe.duration || 0
  const [astats, loudness, spec] = await Promise.all([
    runAstats(ffmpegPath, filePath).catch(() => null),
    runLoudness(ffmpegPath, filePath, { duration, onProgress }).catch(() => null),
    generateSpectrogram(ffmpegPath, filePath).catch(() => null),
  ])

  let spectrum = null
  if (spec?.dataUrl) {
    try {
      const img = nativeImage.createFromDataURL(spec.dataUrl)
      const { width, height } = img.getSize()
      const rows = rowEnergyFromBitmap(img.toBitmap(), width, height)
      spectrum = computeSpectrum(rows, height, (probe.sampleRate || 44100) / 2)
    } catch { /* sin espectro */ }
  }
  const result = buildVerdict({ ext: (ext || '').toLowerCase(), probe, astats, loudness, spectrum })
  return { ok: true, spectrogram: spec, result, probe }
}
