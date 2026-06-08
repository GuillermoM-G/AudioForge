// Formatos que admiten codificación VBR de forma fiable en este motor.
export const FORMATS_VBR = new Set(['mp3', 'ogg', 'opus'])

// "Mantener formato": mapea la extensión de ENTRADA al formato de salida equivalente
// (mismo formato) → ideal para SOLO normalizar sin cambiar de formato. Para formatos
// sin codificador propio aquí (wma/ape/alac…) se usa el equivalente más cercano.
export const EXT_TO_FORMAT = {
  mp3: 'mp3', wav: 'wav', flac: 'flac', aac: 'aac', ogg: 'ogg', oga: 'ogg',
  opus: 'opus', m4a: 'm4a', aiff: 'aiff', aif: 'aiff',
  wma: 'mp3', alac: 'm4a', ape: 'flac', mp2: 'mp3', amr: 'mp3', mka: 'mp3', weba: 'opus',
}
export const extToFormat = (path) => {
  const e = String(path || '').split('.').pop().toLowerCase()
  return EXT_TO_FORMAT[e] || 'mp3'
}

// Ajustes de salida por defecto.
export const DEFAULT_SETTINGS = {
  format: 'mp3',
  bitrateMode: 'cbr',
  bitrate: 320,
  quality: 'high',
  sampleRate: 'original',
  channels: 'original',
  bitDepth: '16',
  flacLevel: 5,
  dither: true, // dithering al reducir profundidad de bits (24→16)
  normalize: false,
  keepCover: true,
  // Normalización aplicada al archivo CONVERTIDO (no al original). Cadena profesional
  // por PRESET; cada preset elige ganancia/loudness/compresión/limitación.
  normMode: 'balanced', // 'transparent' | 'balanced' | 'dj' | 'safe' | 'advanced'
  normIntensity: 'medio', // 'suave' | 'medio' | 'fuerte' — cuánto sube el volumen (balanced/dj)
  normPeak: -1,         // dBFS: objetivo de PICO (transparent/advanced-peak/manual)
  normLufs: -14,        // LUFS: objetivo de loudness (balanced/dj/advanced-lufs)
  normCeiling: -1,      // dBTP: techo del limitador de seguridad (true-peak)
  normCompress: false,  // compresión suave (más loudness sin bombeo)
  clipProtect: true,    // protección contra clipping (limitación transparente)
  advTarget: 'peak',    // en avanzado: objetivo principal 'peak' | 'lufs'
  normAttack: 5,        // ms — ataque del limitador (avanzado)
  normRelease: 50,      // ms — release del limitador (avanzado)
}
