// Lógica PURA del análisis de calidad (sin dependencias de Electron) para poder
// testearla en Node. analyzer.js la alimenta con datos del espectrograma (vía
// nativeImage) y los tests con datos rawvideo de FFmpeg.

const LOSSLESS = new Set(['wav', 'flac', 'aiff', 'aif'])

// Versión de la lógica de análisis: al subirla, las entradas del historial con un
// análisis más antiguo se vuelven a analizar automáticamente para mantener la coherencia.
export const ANALYSIS_VERSION = 6

// Analiza el perfil de energía por fila del espectrograma (fila 0 = Nyquist).
// Devuelve: techo de contenido real, corte abrupto (cliff) tipo códec, etc.
export function computeSpectrum(rowEnergy, height, nyquist) {
  const sm = new Float32Array(height)
  for (let y = 0; y < height; y++) {
    let s = 0, n = 0
    for (let j = -2; j <= 2; j++) { const yy = y + j; if (yy >= 0 && yy < height) { s += rowEnergy[yy]; n++ } }
    sm[y] = s / n
  }
  const sorted = Array.from(sm).sort((a, b) => a - b)
  const floor = sorted[Math.floor(sorted.length * 0.05)]
  const max = sorted[Math.floor(sorted.length * 0.98)]
  const range = Math.max(1, max - floor)
  const freq = (row) => (nyquist * (height - 1 - row)) / (height - 1)
  const rowOf = (f) => Math.round((1 - Math.min(f, nyquist) / nyquist) * (height - 1))
  const mean = (a, b) => { let s = 0, n = 0; for (let y = Math.max(0, a); y <= Math.min(height - 1, b); y++) { s += sm[y]; n++ } return n ? s / n : floor }

  // Techo de contenido: frecuencia más alta con energía sostenida sobre el suelo.
  const thr = floor + range * 0.12
  let ceilRow = height - 1
  for (let y = 0; y < height - 7; y++) {
    if (sm[y] > thr && sm[y + 3] > thr && sm[y + 6] > thr) { ceilRow = y; break }
  }
  const contentCeilingHz = freq(ceilRow)

  // Corte abrupto (cliff): caída brusca a SILENCIO digital, típica de códec con pérdida.
  const w = 5
  const bandRows = Math.max(6, Math.round((700 * height) / nyquist))
  const yMax = Math.min(height - 1 - w, Math.floor(height * (1 - 3500 / nyquist)))
  let bestE = -Infinity, bestY = -1, bestBelow = 0, bestFar = 0
  for (let y = w; y <= yMax; y++) {
    const below = mean(y + 1, y + w), above = mean(y - w, y - 1), e = below - above
    if (e > bestE) { bestE = e; bestY = y; bestBelow = below; bestFar = mean(y - bandRows - w, y - bandRows) }
  }
  const hasDark = range >= max * 0.15 // existe una región realmente oscura (silencio)
  const aboveSilent = bestFar <= floor + range * 0.12
  const isCliff = bestY > 0 && hasDark && aboveSilent && bestBelow >= floor + range * 0.15 && bestE >= range * 0.20
  const cliffHz = isCliff ? Math.max(0, freq(bestY) - 800) : null

  // Frecuencia útil máxima: el corte si lo hay; si no, el techo de contenido.
  const maxUsefulHz = isCliff ? cliffHz : contentCeilingHz
  const edgeStrength = bestE / range
  // Presencia de energía por encima de umbrales (banda [f, Nyquist])
  const present = (f) => (mean(0, rowOf(f)) - floor) / range

  return {
    contentCeilingHz, cliffHz, isCliff, maxUsefulHz, edgeStrength, hasDark,
    present16: present(16000), present18: present(18000), present20: present(20000),
  }
}

export function buildVerdict({ ext, probe, astats, loudness, spectrum }) {
  ext = (ext || '').toLowerCase()
  const sampleRateK = (probe.sampleRate || 44100) / 2000 // Nyquist en kHz
  const isLossless = LOSSLESS.has(ext)
  const declaredKbps = probe.bitRate ? Math.round(probe.bitRate / 1000) : null

  // Dinámica (cresta = pico - RMS) y clipping — se calculan ANTES del techo porque el
  // clipping afecta a la lectura espectral.
  const crestDb = astats && astats.peakDb != null && astats.rmsDb != null ? astats.peakDb - astats.rmsDb : null
  let drCode = null
  if (crestDb != null) drCode = crestDb >= 14 ? 'wide' : crestDb >= 10 ? 'normal' : crestDb >= 6 ? 'reduced' : 'compressed'
  // Clipping: pico por encima de 0 dBFS (overs) o pico al máximo con mesetas planas.
  const clipping = !!(astats && astats.peakDb != null && (
    astats.peakDb > 0.05 ||
    (astats.peakDb >= -0.1 && ((astats.flatFactor || 0) > 0 || (astats.peakCount || 0) > 50))
  ))

  // Techo de frecuencia útil. CONSISTENCIA ANTE CLIPPING: un máster clippeado mete
  // distorsión de banda ancha que puede crear un FALSO "corte" y hacer leer una
  // frecuencia útil más baja de la real. Si hay clipping, usamos el techo de CONTENIDO
  // real (no el corte) y NO lo tratamos como corte de códec → un máster clippeado lee
  // su contenido verdadero, coherente con su versión normalizada (sin el falso bajón).
  let isCliff = spectrum ? spectrum.isCliff : false
  let ceilHz = spectrum ? spectrum.maxUsefulHz : sampleRateK * 1000
  // Solo se corrige si el corte es claramente FALSO (artefacto del clipping): el techo de
  // CONTENIDO real se extiende MUY por encima (>3 kHz) del corte detectado. Un corte de
  // códec REAL no tiene contenido por encima (gap ~0) → se conserva, para no confundir un
  // transcodificado/fake-lossless con un máster genuino.
  if (clipping && isCliff && spectrum && (spectrum.contentCeilingHz - spectrum.cliffHz) > 3000) {
    ceilHz = spectrum.contentCeilingHz
    isCliff = false
  }
  const ceilingK = ceilHz / 1000
  // Un sin-pérdida SIN corte de códec es una copia fiel del máster: aunque su techo
  // de frecuencia sea bajo, eso refleja la naturaleza del máster (la música real tiene
  // espectro "pink", con poca energía cerca de 20 kHz), no una pérdida. Lo tratamos
  // como genuino. Los lossy SIEMPRE tienen corte abrupto, así que esto no los abarca.
  const faithfulLossless = isLossless && !isCliff
  // Espectro completo: contenido casi hasta Nyquist y SIN corte abrupto. Tolerancia
  // -0.8 kHz (antes -0.6) para no penalizar másters genuinos que rozan Nyquist.
  const fullSpectrum = !isCliff && ceilingK >= sampleRateK - 0.8

  // Bitrate de fuente estimado a partir de la frecuencia útil (NO del tamaño/contenedor).
  let estBitrateCode, estKbpsNum
  if (faithfulLossless) { estBitrateCode = 'lossless'; estKbpsNum = 1000 }
  else if (fullSpectrum) { estBitrateCode = isLossless ? 'lossless' : 'high'; estKbpsNum = 1000 }
  else if (ceilingK >= 20.5) { estBitrateCode = '320'; estKbpsNum = 320 }
  else if (ceilingK >= 19) { estBitrateCode = '256'; estKbpsNum = 256 }
  else if (ceilingK >= 17) { estBitrateCode = '192'; estKbpsNum = 192 }
  else if (ceilingK >= 15.5) { estBitrateCode = '160'; estKbpsNum = 160 }
  else if (ceilingK >= 14) { estBitrateCode = '128'; estKbpsNum = 128 }
  else if (ceilingK >= 11) { estBitrateCode = '96'; estKbpsNum = 96 }
  else { estBitrateCode = '64'; estKbpsNum = 64 }

  // FALSOS:
  //  - un contenedor sin pérdida con un corte abrupto = origen con pérdida.
  //  - "hi-res" falso: contenedor sin pérdida a >48 kHz pero sin contenido útil por
  //    encima de ~24 kHz (un hi-res real tendría energía ultrasónica; un upscale no).
  const hiResClaim = isLossless && sampleRateK > 25 // Nyquist > 25 kHz ⇒ SR > 50 kHz
  const isFakeHiRes = hiResClaim && ceilingK < 24
  const isFakeUpscale = (isLossless && isCliff) || isFakeHiRes
  const fakeHighBitrate = !isLossless && declaredKbps != null && declaredKbps >= 256 && isCliff && estKbpsNum <= declaredKbps * 0.6
  const isTranscoded = isFakeUpscale || fakeHighBitrate

  // Artefactos de compresión (por frecuencia útil)
  let artifactsCode
  if (faithfulLossless) artifactsCode = 'none' // copia fiel: sin artefactos de códec
  else if (fullSpectrum && isLossless) artifactsCode = 'none'
  else if (ceilingK >= 20.5) artifactsCode = 'light'
  else if (ceilingK >= 18) artifactsCode = 'light'
  else if (ceilingK >= 16) artifactsCode = 'moderate'
  else artifactsCode = 'severe'

  // CALIDAD PERCEPTUAL — nunca por contenedor/tamaño/bitrate declarado.
  let qualityCode
  if (isFakeUpscale) {
    // Un sin-pérdida que en realidad viene de MP3/AAC: Regular o Mala según el corte.
    qualityCode = ceilingK >= 17 ? 'regular' : 'mala'
  } else {
    let score
    if (ceilingK >= 21) score = 4
    else if (ceilingK >= 20) score = 3.2
    else if (ceilingK >= 19) score = 2.8
    else if (ceilingK >= 17) score = 2.2
    else if (ceilingK >= 15.5) score = 1.6
    else if (ceilingK >= 13.5) score = 1.2
    else score = 0.6
    // Copia lossless fiel (sin corte de códec): el techo bajo es del máster, no un
    // defecto → mínimo 'buena' por contenido. El clipping y la dinámica pobre SÍ
    // siguen restando, porque son defectos reales de masterización.
    if (faithfulLossless) score = Math.max(score, 3.0)
    if (clipping) score -= 1
    if (crestDb != null) { if (crestDb < 6) score -= 1; else if (crestDb < 9) score -= 0.4 }
    // "Excelente" SOLO para sin-pérdida real, espectro completo y sin defectos.
    if (score >= 3.6 && fullSpectrum && isLossless && !clipping && (crestDb == null || crestDb >= 9)) qualityCode = 'excelente'
    else if (score >= 2.6) qualityCode = 'buena'
    else if (score >= 1.5) qualityCode = 'regular'
    else qualityCode = 'mala'
  }
  // ROBUSTEZ ANTE CLIPPING: un máster clippeado/caliente satura el espectrograma y hace
  // que el corte de frecuencia se lea más bajo del real → no rebajar a 'mala' solo por
  // eso. Suelo 'regular' (el clipping es un defecto real, pero la calidad espectral no es
  // medible con fiabilidad). El badge de clipping y la advertencia siguen visibles.
  if (clipping && !isFakeUpscale && qualityCode === 'mala') qualityCode = 'regular'

  // Loudness (LUFS integrado) y true peak → ganancia recomendada y riesgo de clipping.
  const loudnessLufs = loudness && isFinite(loudness.inputI) ? loudness.inputI : null
  const truePeakDb = loudness && isFinite(loudness.inputTp) ? loudness.inputTp : (astats?.peakDb ?? null)
  let recommendedGainDb = null
  if (loudnessLufs != null) {
    const toTarget = -14 - loudnessLufs // objetivo de streaming -14 LUFS
    const headroom = truePeakDb != null ? (-1 - truePeakDb) : Infinity // sin pasar de -1 dBTP
    recommendedGainDb = Math.round(Math.min(toTarget, headroom) * 10) / 10
  }
  let clipRiskCode = null
  if (truePeakDb != null) clipRiskCode = truePeakDb >= 0 ? 'high' : truePeakDb >= -1 ? 'medium' : 'low'

  // Confianza — conservadora ante la duda.
  let confidenceCode
  const dur = probe.duration || 0
  if (dur < 4) confidenceCode = 'low'
  else if (isCliff && (spectrum?.edgeStrength ?? 0) >= 0.25) confidenceCode = 'high'
  else if (fullSpectrum && ceilingK >= sampleRateK - 0.4 && (spectrum?.present18 ?? 0) > 0.1) confidenceCode = 'high'
  else if (isLossless && !isCliff && ceilingK < sampleRateK - 0.6) confidenceCode = 'medium' // sin-pérdida con poco agudo: dudoso
  else confidenceCode = 'medium'
  // Con clipping la medición espectral es poco fiable (espectrograma saturado) → baja confianza.
  if (clipping) confidenceCode = 'low'

  return {
    declaredFormat: ext.toUpperCase(),
    codec: probe.codec || '',
    channels: probe.channels || 0,
    sizeBytes: probe.size || 0,
    declaredBitrateKbps: declaredKbps,
    probableRealLossy: isFakeUpscale,
    isLossless,
    sampleRateK,
    durationSec: dur,
    isCutoff: isCliff,
    fullSpectrum,
    cutoffK: ceilingK,
    maxUsefulHz: Math.round(ceilingK * 1000),
    estBitrateCode,
    estKbpsNum: (fullSpectrum || estBitrateCode === 'lossless') ? null : estKbpsNum,
    qualityCode,
    artifactsCode,
    drCode,
    dynamicRangeDb: crestDb != null ? Math.round(crestDb * 10) / 10 : null,
    loudnessLufs: loudnessLufs != null ? Math.round(loudnessLufs * 10) / 10 : null,
    truePeakDb: truePeakDb != null ? Math.round(truePeakDb * 10) / 10 : null,
    recommendedGainDb,
    clipRiskCode,
    bitDepthUsed: astats?.bitDepthUsed ?? null,
    clipping,
    isTranscoded,
    isFakeUpscale,
    confidenceCode,
    av: ANALYSIS_VERSION,
  }
}
