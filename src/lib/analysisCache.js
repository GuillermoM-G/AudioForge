// Caché compartida del análisis de calidad por RUTA de archivo. La usan tanto el
// análisis automático en segundo plano (al añadir a la cola) como el panel lateral
// (Spectrogram). El backend deduplica por ruta, así que aunque ambos pidan el mismo
// archivo solo se analiza una vez; aquí cacheamos el resultado (incluido el dataUrl
// del espectrograma) para que seleccionar un archivo ya analizado sea instantáneo.

const cache = new Map()      // path -> { status:'ready'|'error', dataUrl?, result? }
const inflight = new Map()   // path -> Promise<state>
const listeners = new Set()  // () => void
const order = []             // rutas en orden de inserción (para acotar memoria)
const MAX_ENTRIES = 80       // límite de espectrogramas cacheados (cada uno ~100 KB)

function emit() { for (const fn of listeners) fn() }

function store(path, state) {
  if (!cache.has(path)) order.push(path)
  cache.set(path, state)
  // Evicción FIFO para no acumular cientos de dataUrls en memoria.
  while (order.length > MAX_ENTRIES) {
    const old = order.shift()
    if (old !== path) cache.delete(old)
  }
}

export function getAnalysis(path) { return cache.get(path) }

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) }

// Inyecta un análisis ya calculado (p.ej. el que generó el BACKEND para el historial)
// en la caché → el espectrograma aparece sin re-analizar ni esperar a pulsar.
export function setAnalysis(path, state) {
  if (!path || !state) return
  store(path, state)
  emit()
}

// Lanza (o reutiliza) el análisis de un archivo. Devuelve una promesa con el estado.
export function requestAnalysis(path) {
  if (!path) return Promise.resolve({ status: 'error' })
  if (cache.has(path)) return Promise.resolve(cache.get(path))
  if (inflight.has(path)) return inflight.get(path)
  const p = window.api.analyze(path).then((res) => {
    const state = res?.ok && res.spectrogram?.dataUrl
      ? { status: 'ready', dataUrl: res.spectrogram.dataUrl, result: res.result }
      : { status: 'error' }
    store(path, state); inflight.delete(path); emit()
    return state
  }).catch(() => {
    const state = { status: 'error' }
    store(path, state); inflight.delete(path); emit()
    return state
  })
  inflight.set(path, p)
  return p
}
