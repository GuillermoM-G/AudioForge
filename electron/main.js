import { app, BrowserWindow, ipcMain, dialog, shell, protocol } from 'electron'
import { fileURLToPath } from 'node:url'
import { dirname, join, basename, extname, resolve } from 'node:path'
import { promises as fs, existsSync, statSync, createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import os from 'node:os'
import process from 'node:process'
import { getFfmpegPath, getFfprobePath } from './ffmpeg-paths.js'
import { FORMATS, probeMedia, extractCover, generateSpectrogram, generateSpectrogramLegend, generateWaveform, buildArgs, buildNormalizeArgs, buildNormalizeFilter, resolveNormSpec, preprocessFilter, SOFT_COMPRESSOR, convertFile } from './converter.js'
import { analyzeAudio, measureLoudness, measureLoudnormStats } from './analyzer.js'
import { ANALYSIS_VERSION } from './quality-core.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const isDev = process.env.NODE_ENV === 'development'

const FFMPEG = getFfmpegPath()
const FFPROBE = getFfprobePath()

let mainWindow = null

// Archivos de audio pasados como argumento (soporte "Abrir con…" / arrastrar al .exe)
function audioArgsFrom(argv) {
  return (argv || [])
    .filter((a) => a && !a.startsWith('-') && AUDIO_EXT.has(extname(a).toLowerCase()) && existsSync(a))
}

// Extensiones de audio reconocidas al expandir carpetas
const AUDIO_EXT = new Set([
  '.mp3', '.wav', '.flac', '.aac', '.ogg', '.m4a', '.aiff', '.aif',
  '.wma', '.opus', '.alac', '.ape', '.mp2', '.amr', '.mka', '.oga', '.weba',
])

const initialFiles = audioArgsFrom(process.argv.slice(isDev ? 2 : 1))

// Esquema privilegiado para servir archivos de audio LOCALES al reproductor integrado
// (<audio>) con soporte de Range (búsqueda/seek). Debe registrarse ANTES de app.ready.
// La ruta del archivo viaja codificada en base64url en el pathname.
protocol.registerSchemesAsPrivileged([
  { scheme: 'afmedia', privileges: { stream: true, supportFetchAPI: true, bypassCSP: true, standard: true, secure: true } },
])
const b64url = (s) => Buffer.from(s, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64url = (s) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')

// --- Estado de conversión en curso ---
const activeControllers = new Map() // id -> AbortController

// ---------------------------------------------------------------------------
// Ventana
// ---------------------------------------------------------------------------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0b0f17',
    frame: false,
    titleBarStyle: 'hidden',
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  })

  mainWindow.once('ready-to-show', () => mainWindow.show())

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
  } else {
    mainWindow.loadFile(join(__dirname, '..', 'dist', 'index.html'))
  }
}

const MIME = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.aac': 'audio/aac',
  '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4',
  '.aiff': 'audio/aiff', '.aif': 'audio/aiff', '.weba': 'audio/webm', '.mka': 'audio/x-matroska',
}

app.whenReady().then(() => {
  // Sirve audio local al reproductor con soporte REAL de Range (HTTP 206). Esto es
  // imprescindible para que el <audio> pueda BUSCAR (seek) sin reiniciarse: lee solo
  // el tramo solicitado del archivo mediante un stream, sin cargarlo entero en memoria.
  protocol.handle('afmedia', async (request) => {
    try {
      const url = new URL(request.url)
      const enc = (url.pathname || '').replace(/^\/+/, '')
      const filePath = unb64url(decodeURIComponent(enc))
      if (!existsSync(filePath)) return new Response('Not found', { status: 404 })
      const size = statSync(filePath).size
      const type = MIME[extname(filePath).toLowerCase()] || 'audio/mpeg'
      const rangeHeader = request.headers.get('Range')

      const baseHeaders = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }

      // Petición de rango: "bytes=start-end" → respuesta parcial 206.
      const m = rangeHeader && /bytes=(\d*)-(\d*)/.exec(rangeHeader)
      if (m) {
        let start = m[1] ? parseInt(m[1], 10) : 0
        let end = m[2] ? parseInt(m[2], 10) : size - 1
        if (isNaN(start) || start < 0) start = 0
        if (isNaN(end) || end >= size) end = size - 1
        if (start > end) start = 0
        const stream = createReadStream(filePath, { start, end })
        return new Response(Readable.toWeb(stream), {
          status: 206,
          headers: { ...baseHeaders, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
        })
      }

      // Sin rango: archivo completo (200), pero indicando que admite rangos.
      const stream = createReadStream(filePath)
      return new Response(Readable.toWeb(stream), { status: 200, headers: { ...baseHeaders, 'Content-Length': String(size) } })
    } catch (err) {
      return new Response(String(err?.message || err), { status: 500 })
    }
  })

  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// ---------------------------------------------------------------------------
// Controles de ventana
// ---------------------------------------------------------------------------
ipcMain.on('window:minimize', () => mainWindow?.minimize())
ipcMain.on('window:maximize', () => {
  if (!mainWindow) return
  mainWindow.isMaximized() ? mainWindow.unmaximize() : mainWindow.maximize()
})
ipcMain.on('window:close', () => mainWindow?.close())

// ---------------------------------------------------------------------------
// Diálogos y archivos
// ---------------------------------------------------------------------------
ipcMain.handle('dialog:selectOutputDir', async () => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] })
  return r.canceled ? null : r.filePaths[0]
})

ipcMain.handle('dialog:selectFiles', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Audio', extensions: [...AUDIO_EXT].map((e) => e.slice(1)) }],
  })
  return r.canceled ? [] : r.filePaths
})

async function expandPath(p, out) {
  try {
    const stat = await fs.stat(p)
    if (stat.isDirectory()) {
      const entries = await fs.readdir(p)
      for (const e of entries) await expandPath(join(p, e), out)
    } else if (AUDIO_EXT.has(extname(p).toLowerCase())) {
      out.push(p)
    }
  } catch {
    /* ignorar rutas inaccesibles */
  }
}

ipcMain.handle('files:expand', async (_e, paths) => {
  const out = []
  for (const p of paths || []) await expandPath(p, out)
  return [...new Set(out)]
})

// ---------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------
ipcMain.handle('media:probe', async (_e, path) => {
  try {
    return { ok: true, data: await probeMedia(FFPROBE, path) }
  } catch (err) {
    return { ok: false, error: String(err?.message || err) }
  }
})

ipcMain.handle('media:cover', async (_e, path) => {
  return await extractCover(FFMPEG, path)
})

ipcMain.handle('media:spectrogram', async (_e, path) => {
  return await generateSpectrogram(FFMPEG, path)
})

ipcMain.handle('media:spectrogramLegend', async (_e, path) => {
  return await generateSpectrogramLegend(FFMPEG, path)
})

ipcMain.handle('media:waveform', async (_e, path, opts) => {
  return await generateWaveform(FFMPEG, path, opts || {})
})

// URL afmedia:// para que el reproductor (<audio>) reproduzca un archivo local.
ipcMain.handle('media:url', (_e, path) => (path ? `afmedia://media/${b64url(path)}` : null))

// Análisis de calidad bajo el limitador compartido, con DEDUP por ruta: si la cola
// (en segundo plano) y el panel lateral piden el mismo archivo, solo se analiza una
// vez. Emite `analyze:progress` {path, percent} para la barrita de la fila.
const analyzeInFlight = new Map() // path -> Promise<res>
ipcMain.handle('media:analyze', async (_e, path) => {
  if (analyzeInFlight.has(path)) return analyzeInFlight.get(path)
  const ext = (extname(path) || '').slice(1)
  const send = (percent) => mainWindow?.webContents.send('analyze:progress', { path, percent })
  send(0)
  const p = analysisLimiter(() => analyzeAudio({
    ffmpegPath: FFMPEG, ffprobePath: FFPROBE, filePath: path, ext, onProgress: send,
  })).finally(() => analyzeInFlight.delete(path))
  analyzeInFlight.set(path, p)
  const res = await p
  send(100)
  return res
})

// ---------------------------------------------------------------------------
// Conversión por lotes con pool de concurrencia
// ---------------------------------------------------------------------------
function uniqueOutputPath(input, outputDir, format) {
  const ext = FORMATS[format].ext
  const dir = outputDir || dirname(input)
  const base = basename(input, extname(input))
  let candidate = join(dir, `${base}.${ext}`)
  // Evitar sobrescribir el archivo de origen
  if (resolve(candidate) === resolve(input)) {
    candidate = join(dir, `${base}-converted.${ext}`)
  }
  let i = 1
  while (existsSync(candidate)) {
    candidate = join(dir, `${base} (${i}).${ext}`)
    i++
  }
  return candidate
}

ipcMain.handle('convert:start', async (_e, job) => {
  const { items, outputDir } = job
  const cpu = os.cpus()?.length || 2
  const concurrency = Math.max(1, Math.min(job.concurrency || cpu - 1, 8))

  const send = (channel, payload) => mainWindow?.webContents.send(channel, payload)
  const results = []
  const queue = [...items]

  // Análisis de BAJA PRIORIDAD durante el lote: limita a 1 a la vez para que el historial
  // se vaya analizando según aparece SIN frenar apenas la conversión. Se restaura la
  // concurrencia normal al terminar.
  analysisLimiter.setLimit(1)

  async function worker() {
    while (queue.length) {
      const item = queue.shift()
      if (!item) break
      const controller = new AbortController()
      activeControllers.set(item.id, controller)
      const output = uniqueOutputPath(item.input, outputDir, item.options.format)
      send('convert:status', { id: item.id, state: 'processing', output })
      try {
        // Probe fiable en el momento de convertir (duración + carátula real)
        const info = await probeMedia(FFPROBE, item.input).catch(() => null)
        const durationSec = info?.duration || item.durationSec || 0
        const probe = { hasCover: info ? info.hasCover : item.hasCover, bitDepth: info?.bitDepth || 0 }
        const opt = item.options
        let normalization = null
        if (opt.normalize) {
          // NORMALIZACIÓN EN UNA SOLA PASADA: medimos el ORIGINAL (aplicando el mismo
          // preprocesado de canales/frecuencia que la conversión, para que el loudness
          // coincida con la salida) y luego convertimos+normalizamos en el MISMO proceso
          // de ffmpeg. ~40% más rápido que el flujo de 3 pasadas anterior. El original
          // NUNCA se toca (la salida es un archivo nuevo). El limitador true-peak
          // garantiza que no haya clipping aunque el reencode añada picos inter-muestra.
          const lossy = !!FORMATS[opt.format]?.lossy
          const spec = resolveNormSpec(opt)
          const pre = [preprocessFilter(opt), spec.compress ? SOFT_COMPRESSOR : null].filter(Boolean).join(',') || null
          const onMeasure = (p) => send('convert:progress', { id: item.id, percent: p * 0.35 })
          let measured = null, peakDb = null, lufsBefore = null
          if (spec.method === 'lufs') {
            measured = await measureLoudnormStats({
              ffmpegPath: FFMPEG, filePath: item.input, targetLufs: spec.targetLufs, ceilingDb: spec.ceilingDb,
              duration: durationSec, onProgress: onMeasure, pre,
            }).catch(() => null)
            lufsBefore = measured && isFinite(measured.input_i) ? measured.input_i : null
            peakDb = measured && isFinite(measured.input_tp) ? measured.input_tp : null
          } else {
            const m = await measureLoudness({
              ffmpegPath: FFMPEG, filePath: item.input, duration: durationSec, onProgress: onMeasure, pre,
            }).catch(() => null)
            peakDb = m?.peakDb
            lufsBefore = m?.lufs ?? null
          }
          const nf = buildNormalizeFilter({
            method: spec.method, targetLufs: spec.targetLufs, targetPeak: spec.targetPeak,
            peakDb, measured, ceilingDb: spec.ceilingDb, compress: spec.compress,
            clipProtect: spec.clipProtect, attack: spec.attack, release: spec.release,
            upwardOnly: spec.upwardOnly, push: spec.push, lossy,
          })
          // Conversión + normalización en una sola pasada (35→100%).
          await convertFile({
            ffmpegPath: FFMPEG,
            args: buildArgs({ input: item.input, output, options: { ...opt, normFilter: nf.filter }, probe }),
            durationSec,
            signal: controller.signal,
            onProgress: ({ percent }) => send('convert:progress', { id: item.id, percent: 35 + percent * 0.65 }),
          })
          normalization = {
            enabled: true, mode: opt.normMode || 'balanced', method: spec.method,
            targetPeakDb: spec.method === 'peak' ? spec.targetPeak : null,
            targetLufs: spec.method === 'lufs' ? spec.targetLufs : null,
            gainAppliedDb: nf.gainApplied, clipProtect: spec.clipProtect,
            compress: spec.compress, ceilingDb: spec.ceilingDb, upwardOnly: spec.upwardOnly,
            peakBeforeDb: peakDb != null ? Math.round(peakDb * 10) / 10 : null,
            lufsBeforeDb: lufsBefore != null ? Math.round(lufsBefore * 10) / 10 : null,
            limiterUsed: !!nf.limited, willClip: nf.willClip, targetMissed: !!nf.targetMissed,
            appliedTo: 'converted_file',
          }
        } else {
          await convertFile({
            ffmpegPath: FFMPEG,
            args: buildArgs({ input: item.input, output, options: opt, probe }),
            durationSec,
            signal: controller.signal,
            onProgress: ({ percent, eta }) => send('convert:progress', { id: item.id, percent, eta }),
          })
        }
        send('convert:status', { id: item.id, state: 'done', output })
        const r = { id: item.id, ok: true, output, input: item.input, format: opt.format, options: opt, normalization }
        results.push(r)
        // Historial INMEDIATO + análisis en segundo plano, archivo a archivo (NO al
        // final del lote): la entrada aparece nada más convertirse y empieza a analizarse.
        appendHistory([r]).then((entries) => runPostAnalyses(entries)).catch(() => {})
      } catch (err) {
        const cancelled = controller.signal.aborted
        send('convert:status', {
          id: item.id,
          state: cancelled ? 'cancelled' : 'error',
          error: cancelled ? 'Cancelado' : String(err?.message || err),
        })
        results.push({ id: item.id, ok: false, input: item.input, error: String(err?.message || err) })
      } finally {
        activeControllers.delete(item.id)
      }
    }
  }

  const workers = Array.from({ length: concurrency }, () => worker())
  try {
    await Promise.all(workers)
  } finally {
    // Restaura la concurrencia normal del análisis: los archivos recién convertidos y los
    // pendientes de la cola se analizan ya a pleno ritmo.
    analysisLimiter.setLimit(ANALYSIS_CONCURRENCY)
  }

  // El historial y el análisis ya se fueron añadiendo archivo a archivo durante la
  // conversión (ver el worker). Aquí solo avisamos de que el lote terminó.
  send('convert:done', { results })
  return { results }
})

ipcMain.handle('convert:cancelFile', (_e, id) => {
  activeControllers.get(id)?.abort()
  return true
})

ipcMain.handle('convert:cancelAll', () => {
  for (const c of activeControllers.values()) c.abort()
  return true
})

// ---------------------------------------------------------------------------
// Normalización de ganancia (independiente de la conversión y de la calidad)
// ---------------------------------------------------------------------------
const normControllers = new Map()
function uniqueNormalizedPath(input, suffix) {
  const ext = extname(input)
  const base = basename(input, ext)
  const dir = dirname(input)
  let candidate = join(dir, `${base}${suffix}${ext}`)
  let i = 1
  while (existsSync(candidate)) { candidate = join(dir, `${base}${suffix} (${i})${ext}`); i++ }
  return candidate
}

ipcMain.handle('media:loudness', (_e, path) => measureLoudness({ ffmpegPath: FFMPEG, filePath: path }))

ipcMain.handle('normalize:start', async (_e, job) => {
  const { items, method, targetLufs, targetPeak, gainDb } = job
  const suffix = method === 'lufs' ? '_lufs' : method === 'peak' ? '_normalized' : '_gain'
  const send = (ch, p) => mainWindow?.webContents.send(ch, p)
  const cpu = os.cpus()?.length || 2
  const concurrency = Math.max(1, Math.min(cpu - 1, 6))
  const queue = [...items]
  const results = []
  async function worker() {
    while (queue.length) {
      const it = queue.shift()
      if (!it) break
      const ext = (extname(it.input) || '').slice(1).toLowerCase()
      const output = uniqueNormalizedPath(it.input, suffix)
      const controller = new AbortController()
      normControllers.set(it.id, controller)
      send('normalize:status', { id: it.id, state: 'processing' })
      try {
        let peakDb = it.peakDb
        if (peakDb == null && method !== 'lufs') {
          const m = await measureLoudness({ ffmpegPath: FFMPEG, filePath: it.input }).catch(() => null)
          peakDb = m?.peakDb ?? -1
        }
        // Preservar profundidad de bits en formatos sin pérdida.
        let bitDepth = 0
        if (!FORMATS[ext]?.lossy) {
          const pinfo = await probeMedia(FFPROBE, it.input).catch(() => null)
          bitDepth = pinfo?.bitDepth || 0
        }
        const { args, willClip } = buildNormalizeArgs({ input: it.input, output, ext, method, targetLufs, targetPeak, gainDb, peakDb, bitDepth })
        await convertFile({ ffmpegPath: FFMPEG, args, durationSec: it.durationSec || 0, signal: controller.signal, onProgress: ({ percent }) => send('normalize:progress', { id: it.id, percent }) })
        send('normalize:status', { id: it.id, state: 'normalized', output, willClip })
        results.push({ id: it.id, ok: true, output, willClip })
      } catch (err) {
        const cancelled = controller.signal.aborted
        send('normalize:status', { id: it.id, state: cancelled ? 'cancelled' : 'error', error: String(err?.message || err) })
        results.push({ id: it.id, ok: false })
      } finally {
        normControllers.delete(it.id)
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()))
  send('normalize:done', { results })
  return { results }
})

ipcMain.handle('normalize:cancelAll', () => {
  for (const c of normControllers.values()) c.abort()
  return true
})

// ---------------------------------------------------------------------------
// Historial (persistente en userData)
// ---------------------------------------------------------------------------
function historyPath() {
  return join(app.getPath('userData'), 'history.json')
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await fs.readFile(path, 'utf-8'))
  } catch {
    return fallback
  }
}

function writeHistory(hist) {
  return fs.writeFile(historyPath(), JSON.stringify(hist.slice(0, 200), null, 2)).catch(() => {})
}
function notifyHistory() {
  mainWindow?.webContents.send('history:updated')
}

// Serializa el ciclo leer→modificar→escribir de history.json. Necesario porque el
// análisis del historial ahora corre en un POOL concurrente: sin esto, dos
// actualizaciones simultáneas leerían el mismo JSON y la segunda pisaría a la primera.
let historyLock = Promise.resolve()
function withHistoryLock(fn) {
  const next = historyLock.then(fn, fn)
  historyLock = next.then(() => {}, () => {})
  return next
}

// Crea entradas básicas (estado: analizando) y devuelve las nuevas entradas.
async function appendHistory(results) {
  const ok = results.filter((r) => r.ok)
  if (!ok.length) return []
  const stamp = Date.now()
  const entries = ok.map((r, i) => {
    let originalSize = null
    try { originalSize = statSync(r.input).size } catch { /* ignorar */ }
    return {
      id: `${stamp}-${i}-${Math.floor(Math.random() * 1e9)}`,
      // Campos de nivel superior (lista del historial)
      output: r.output, input: r.input, format: r.format, at: stamp, name: basename(r.output), cover: null,
      // Estructura completa
      original: { filename: basename(r.input), path: r.input, format: (extname(r.input) || '').slice(1).toLowerCase(), size: originalSize },
      converted: { filename: basename(r.output), path: r.output, format: r.format },
      conversion: { status: 'completed', date: stamp, settings: r.options || null },
      normalization: r.normalization || { enabled: false },
      post: { status: 'analyzing', error: '' },
      analysis: null,
    }
  })
  await withHistoryLock(async () => {
    const hist = await readJson(historyPath(), [])
    await writeHistory([...entries, ...hist].slice(0, 200))
  })
  notifyHistory()
  return entries
}

// Limitador de concurrencia COMPARTIDO por TODO el análisis (cola + historial), para
// acotar el total de procesos FFmpeg en vuelo. Cada análisis lanza ~3 procesos en
// paralelo, así que con 16 núcleos: 4 análisis × ~4 procs ≈ 16. El mismo limitador en
// ambos flujos evita que cola e historial juntos saturen la CPU.
// Cada análisis lanza ~3 procesos FFmpeg (astats+ebur128+espectro), mayormente
// monohilo en el decode → para saturar la CPU sin sobre-suscribir, ~núcleos/2.5
// archivos en paralelo (16 núcleos → ~6). El mismo limitador sirve a cola e historial.
const ANALYSIS_CONCURRENCY = Math.max(2, Math.min(Math.round((os.cpus()?.length || 4) / 2.5), 8))
function makeLimiter(initialN) {
  let n = initialN
  let active = 0
  const q = []
  const next = () => {
    if (active >= n || !q.length) return
    active++
    const { fn, resolve, reject } = q.shift()
    Promise.resolve().then(fn).then(resolve, reject).finally(() => { active--; next() })
  }
  const run = (fn) => new Promise((resolve, reject) => { q.push({ fn, resolve, reject }); next() })
  // Cambia el límite de concurrencia en caliente: durante la conversión se baja a 1
  // (análisis en segundo plano de BAJA PRIORIDAD, sin frenar apenas la conversión) y se
  // restaura al terminar. Al subirlo, despacha las tareas que esperaban.
  run.setLimit = (newN) => { n = Math.max(1, newN); for (let i = 0; i < n; i++) next() }
  return run
}
const analysisLimiter = makeLimiter(ANALYSIS_CONCURRENCY)

// Historial: re-análisis del archivo CONVERTIDO en segundo plano, usando el limitador.
const analyzingIds = new Set() // evita re-encolar entradas ya en proceso
function runPostAnalyses(entries) {
  for (const e of entries || []) {
    if (!e?.id || analyzingIds.has(e.id)) continue
    analyzingIds.add(e.id)
    analysisLimiter(() => analyzeEntry(e)).catch(() => {}).finally(() => analyzingIds.delete(e.id))
  }
}
async function analyzeEntry(e) {
  const path = e.converted?.path || e.output
  const ext = (e.converted?.format || e.format || (extname(path) || '').slice(1)).toLowerCase()
  const base = e.converted || { filename: basename(path), path, format: ext }
  let patch
  try {
    // El análisis y la extracción de carátula son independientes → en paralelo.
    // onProgress emite analyze:progress {path} → barrita de progreso en la fila del historial.
    const [res, coverConv] = await Promise.all([
      analyzeAudio({
        ffmpegPath: FFMPEG, ffprobePath: FFPROBE, filePath: path, ext,
        onProgress: (percent) => mainWindow?.webContents.send('analyze:progress', { path, percent }),
      }),
      extractCover(FFMPEG, path, 96).catch(() => null),
    ])
    let cover = coverConv
    if (!cover && (e.original?.path || e.input)) cover = await extractCover(FFMPEG, e.original?.path || e.input, 96).catch(() => null)
    if (res.ok) {
      const r = res.result, p = res.probe || {}
      // Enviar el espectrograma ya generado al renderer → aparece en el historial sin
      // tener que pulsar la entrada ni re-analizar (rellena la caché compartida).
      if (res.spectrogram?.dataUrl) {
        mainWindow?.webContents.send('history:spectrum', { path, dataUrl: res.spectrogram.dataUrl, result: r })
      }
      patch = {
        cover: cover || null,
        converted: {
          ...base, codec: r.codec, bitrateKbps: r.declaredBitrateKbps,
          estBitrateCode: r.estBitrateCode, estKbpsNum: r.estKbpsNum,
          size: p.size || null, duration: p.duration || null, sampleRate: p.sampleRate || null,
          bitDepth: r.bitDepthUsed || null, channels: r.channels || p.channels || null, cover: cover || null,
        },
        analysis: r,
        post: { status: 'completed', error: '' },
        av: ANALYSIS_VERSION,
      }
    } else {
      patch = { cover: cover || null, post: { status: 'error', error: 'No se pudo analizar el archivo' }, av: ANALYSIS_VERSION }
    }
  } catch (err) {
    patch = { post: { status: 'error', error: String(err?.message || err) }, av: ANALYSIS_VERSION }
  }
  await updateEntryById(e.id, patch)
}
async function updateEntryById(id, patch) {
  let updated = null
  await withHistoryLock(async () => {
    const hist = await readJson(historyPath(), [])
    const idx = hist.findIndex((h) => h.id === id)
    if (idx < 0) return
    hist[idx] = { ...hist[idx], ...patch }
    updated = hist[idx]
    await writeHistory(hist)
  })
  // Empuje incremental: el renderer fusiona ESTA entrada al vuelo, sin re-leer todo
  // el historial → el resultado del análisis aparece al instante al completarse.
  if (updated) mainWindow?.webContents.send('history:entryUpdated', updated)
}

// Rellena la carátula de entradas antiguas (sin campo `cover`) una sola vez.
async function backfillCovers(hist) {
  const pending = hist.filter((h) => h.cover === undefined)
  if (!pending.length) return false
  let done = 0
  for (const h of pending) {
    if (done >= 50) break // limitar el trabajo por carga
    done++
    let cover = await extractCover(FFMPEG, h.output, 96).catch(() => null)
    if (!cover && h.input) cover = await extractCover(FFMPEG, h.input, 96).catch(() => null)
    h.cover = cover || null
  }
  return true
}

ipcMain.handle('history:get', async () => {
  // Bajo lock: el pool de análisis puede estar escribiendo entradas a la vez.
  const hist = await withHistoryLock(async () => {
    const h = await readJson(historyPath(), [])
    let changed = false
    // Asegurar id estable en entradas antiguas (necesario para actualizarlas)
    for (let i = 0; i < h.length; i++) {
      if (!h[i].id) { h[i].id = `legacy-${i}-${h[i].at || 0}`; changed = true }
    }
    if (await backfillCovers(h)) changed = true
    if (changed) await writeHistory(h)
    return h
  })
  // Re-analizar en segundo plano las entradas con análisis obsoleto o ausente,
  // para que la lista coincida siempre con la lógica de análisis actual.
  // Re-analiza TODAS las entradas obsoletas automáticamente (el limitador acota la
  // concurrencia, así que no satura aunque haya muchas).
  // Re-analiza: (a) entradas con versión de análisis obsoleta, o (b) entradas SIN
  // análisis que no estén ya en error (p.ej. quedaron en 'analizando'). Así el historial
  // siempre acaba analizándose automáticamente.
  const stale = hist.filter((h) =>
    (h.converted?.path || h.output) && !analyzingIds.has(h.id) &&
    ((h.av || 0) !== ANALYSIS_VERSION || (!h.analysis && h.post?.status !== 'error')),
  )
  if (stale.length) runPostAnalyses(stale)
  return hist
})
ipcMain.handle('history:clear', async () => {
  await fs.writeFile(historyPath(), '[]').catch(() => {})
  return true
})
// Elimina del historial las entradas con los ids indicados (selección múltiple).
ipcMain.handle('history:remove', async (_e, ids) => {
  const set = new Set(ids || [])
  await withHistoryLock(async () => {
    const h = await readJson(historyPath(), [])
    await writeHistory(h.filter((e) => !set.has(e.id)))
  })
  return true
})

// ---------------------------------------------------------------------------
// Presets (persistentes en userData)
// ---------------------------------------------------------------------------
function presetsPath() {
  return join(app.getPath('userData'), 'presets.json')
}
ipcMain.handle('presets:get', () => readJson(presetsPath(), []))
ipcMain.handle('presets:save', async (_e, presets) => {
  await fs.writeFile(presetsPath(), JSON.stringify(presets, null, 2)).catch(() => {})
  return true
})

// ---------------------------------------------------------------------------
// Estado de la app (ajustes, carpeta de salida, tema/idioma y cola) — persistente
// ---------------------------------------------------------------------------
function statePath() {
  return join(app.getPath('userData'), 'app-state.json')
}
ipcMain.handle('state:get', () => readJson(statePath(), null))
ipcMain.handle('state:save', async (_e, state) => {
  await fs.writeFile(statePath(), JSON.stringify(state || {}, null, 2)).catch(() => {})
  return true
})

// ---------------------------------------------------------------------------
// Sistema
// ---------------------------------------------------------------------------
ipcMain.handle('shell:openPath', (_e, path) => shell.openPath(path))
ipcMain.handle('shell:showItem', (_e, path) => shell.showItemInFolder(path))
ipcMain.handle('app:getVersion', () => app.getVersion())
ipcMain.handle('app:initialFiles', () => initialFiles)

// Segunda instancia: reenviar archivos abiertos a la ventana existente
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', (_e, argv) => {
    const files = audioArgsFrom(argv.slice(1))
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
      if (files.length) mainWindow.webContents.send('app:openFiles', files)
    }
  })
}
