import React, { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ListMusic, History as HistoryIcon, Zap, Ban, Trash2, CheckCheck, CheckSquare, Square } from 'lucide-react'
import TitleBar from './components/TitleBar.jsx'
import DropZone from './components/DropZone.jsx'
import FileList from './components/FileList.jsx'
import SettingsPanel from './components/SettingsPanel.jsx'
import MetadataPanel from './components/MetadataPanel.jsx'
import HistoryPanel from './components/HistoryPanel.jsx'
import HistoryDetail from './components/HistoryDetail.jsx'
import AudioPlayer from './components/AudioPlayer.jsx'
import { STRINGS } from './lib/i18n.js'
import { DEFAULT_SETTINGS, extToFormat } from './lib/constants.js'
import { requestAnalysis, setAnalysis } from './lib/analysisCache.js'

let idCounter = 0
const nextId = () => `f${Date.now()}_${idCounter++}`

// Deriva la información de loudness de la fila a partir del análisis de calidad
// completo (evita una segunda medición de FFmpeg solo para el volumen).
function loudnessFromAnalysis(r) {
  if (!r) return null
  const lufs = r.loudnessLufs, peakDb = r.truePeakDb
  const volumeLevel = (lufs != null ? lufs < -20 : (peakDb != null && peakDb < -6)) ? 'low' : 'ok'
  return { volumeLevel, peakDb, lufs, recommendedGainDb: r.recommendedGainDb, clipRiskCode: r.clipRiskCode }
}

export default function App() {
  const [theme, setTheme] = useState('dark')
  const [lang, setLang] = useState('es')
  const [tab, setTab] = useState('queue')
  const [files, setFiles] = useState([])
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [outputDir, setOutputDir] = useState(null)
  const [selectedId, setSelectedId] = useState(null)
  const [selectedHistoryId, setSelectedHistoryId] = useState(null)
  const [metaEdits, setMetaEdits] = useState({})
  const [presets, setPresets] = useState([])
  const [history, setHistory] = useState([])
  const [converting, setConverting] = useState(false)
  const [version, setVersion] = useState('')
  const [toast, setToast] = useState(null)
  // Selección múltiple (para convertir/eliminar/normalizar selección)
  const [normSel, setNormSel] = useState(() => new Set())
  // Selección múltiple del historial (para eliminar varias entradas)
  const [histSel, setHistSel] = useState(() => new Set())
  // Auto-reproducir al pasar de pista (siguiente/anterior o fin de pista)
  const [playerAutoPlay, setPlayerAutoPlay] = useState(false)
  // Progreso global del lote de conversión. `batch` = recuento N/total para la etiqueta;
  // `batchPct` = progreso CONTINUO conjunto (media de % de todos los archivos del lote).
  const [batch, setBatch] = useState({ total: 0, done: 0 })
  const [batchPct, setBatchPct] = useState(0)
  const batchTotalRef = useRef(0)
  const batchProgRef = useRef({})

  const t = STRINGS[lang]
  const filesRef = useRef(files)
  filesRef.current = files
  const stateLoaded = useRef(false)

  // Recalcula el progreso conjunto del lote = media de los % de todos sus archivos.
  const recomputeBatch = useCallback(() => {
    const total = batchTotalRef.current
    if (!total) { setBatchPct(0); return }
    const vals = Object.values(batchProgRef.current)
    const sum = vals.reduce((a, b) => a + b, 0)
    setBatchPct(Math.min(100, sum / total))
  }, [])

  // --- Tema ---
  useEffect(() => {
    const el = document.documentElement
    if (theme === 'dark') el.classList.add('dark')
    else el.classList.remove('dark')
  }, [theme])

  // --- Carga inicial + listeners IPC ---
  useEffect(() => {
    window.api.getVersion().then(setVersion)
    window.api.getPresets().then((p) => setPresets(p || []))
    window.api.getHistory().then((h) => setHistory(h || []))

    const updateFile = (id, patch) =>
      setFiles((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)))

    const offProgress = window.api.onProgress(({ id, percent, eta }) => {
      updateFile(id, { percent, eta })
      // Progreso conjunto continuo: actualiza el % de este archivo y recalcula la media.
      if (batchTotalRef.current && id in batchProgRef.current) {
        batchProgRef.current[id] = percent
        recomputeBatch()
      }
    })
    const offStatus = window.api.onFileStatus(({ id, state, output, error }) => {
      // Progreso global: cuenta cada archivo que alcanza un estado terminal.
      if (state === 'done' || state === 'error' || state === 'cancelled') {
        setBatch((b) => (b.total ? { ...b, done: Math.min(b.total, b.done + 1) } : b))
        if (batchTotalRef.current && id in batchProgRef.current) {
          batchProgRef.current[id] = 100
          recomputeBatch()
        }
      }
      if (state === 'done') {
        // Al completar: quitar de la cola y refrescar el historial
        setFiles((prev) => prev.filter((f) => f.id !== id))
        setSelectedId((sid) => (sid === id ? null : sid))
        window.api.getHistory().then((h) => setHistory(h || []))
      } else {
        updateFile(id, { status: state, ...(output ? { output } : {}), ...(error ? { error } : {}) })
      }
    })
    const offDone = window.api.onQueueDone(({ results }) => {
      setConverting(false)
      const ok = results.filter((r) => r.ok).length
      const err = results.length - ok
      setToast(t.doneToast(ok, err))
      setBatch({ total: 0, done: 0 })
      batchTotalRef.current = 0; batchProgRef.current = {}; setBatchPct(0)
      window.api.getHistory().then((h) => setHistory(h || []))
      // Notificación de escritorio al terminar el lote.
      try {
        if (typeof Notification !== 'undefined' && Notification.permission !== 'denied') {
          const fire = () => new Notification(t.notifyDoneTitle, { body: t.notifyDoneBody(ok, err), silent: false })
          if (Notification.permission === 'granted') fire()
          else Notification.requestPermission().then((p) => { if (p === 'granted') fire() })
        }
      } catch { /* sin notificaciones */ }
    })
    // Refresco en vivo del historial (entradas nuevas / cambios estructurales)
    const offHistory = window.api.onHistoryUpdated(() => {
      window.api.getHistory().then((h) => setHistory(h || []))
    })
    // Empuje incremental: una entrada concreta del historial terminó de analizarse →
    // se fusiona al vuelo (aparece al instante, sin re-leer todo el historial).
    const offEntry = window.api.onHistoryEntryUpdated((entry) => {
      if (!entry?.id) return
      setHistory((prev) => prev.map((h) => (h.id === entry.id ? { ...entry, analysisPercent: 100 } : h)))
    })
    // Progreso del análisis (barrita por archivo en cola E historial), por ruta.
    const offAnalyze = window.api.onAnalyzeProgress(({ path, percent }) => {
      setFiles((prev) => prev.map((f) => (f.path === path && f.analyzing ? { ...f, analysisPercent: percent } : f)))
      setHistory((prev) => prev.map((h) =>
        ((h.converted?.path || h.output) === path && h.post?.status === 'analyzing')
          ? { ...h, analysisPercent: percent } : h
      ))
    })
    // Espectrograma del historial generado por el backend → a la caché compartida, para
    // que aparezca automáticamente (sin pulsar la entrada ni re-analizar).
    const offSpectrum = window.api.onHistorySpectrum(({ path, dataUrl, result }) => {
      if (path && dataUrl) setAnalysis(path, { status: 'ready', dataUrl, result })
    })
    return () => { offProgress(); offStatus(); offDone(); offHistory(); offEntry(); offAnalyze(); offSpectrum() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Auto-ocultar toast
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(id)
  }, [toast])

  // --- Añadir archivos ---
  const addPaths = useCallback(async (paths) => {
    const expanded = await window.api.expandPaths(paths)
    const existing = new Set(filesRef.current.map((f) => f.path))
    const fresh = expanded.filter((p) => !existing.has(p))
    if (!fresh.length) return

    const newFiles = fresh.map((p) => ({
      id: nextId(),
      path: p,
      name: p.split(/[\\/]/).pop(),
      status: 'queued',
      percent: 0,
      eta: null,
      meta: null,
      cover: null,
      output: null,
      error: null,
      analyzing: true,      // análisis de calidad automático en segundo plano
      analysisPercent: 0,
      analysis: null,
    }))
    setFiles((prev) => [...prev, ...newFiles])
    setTab('queue')

    // Probe + carátula en paralelo. El análisis de calidad completo se lanza para
    // TODOS los archivos automáticamente (el backend lo limita en concurrencia);
    // de él derivamos también el loudness de la fila (sin medición extra).
    for (const f of newFiles) {
      window.api.probe(f.path).then((res) => {
        if (res?.ok) setFiles((prev) => prev.map((x) => (x.id === f.id ? { ...x, meta: res.data } : x)))
      })
      window.api.cover(f.path).then((cover) => {
        if (cover) setFiles((prev) => prev.map((x) => (x.id === f.id ? { ...x, cover } : x)))
      })
      requestAnalysis(f.path).then((state) => {
        const r = state?.status === 'ready' ? state.result : null
        setFiles((prev) => prev.map((x) => (
          x.id === f.id ? { ...x, analyzing: false, analysisPercent: 100, analysis: r, loudness: loudnessFromAnalysis(r) || x.loudness } : x
        )))
      })
    }
  }, [])

  // Archivos abiertos vía línea de comandos / "Abrir con…"
  useEffect(() => {
    window.api.getInitialFiles().then((paths) => { if (paths?.length) addPaths(paths) })
    const off = window.api.onOpenFiles((paths) => { if (paths?.length) addPaths(paths) })
    return off
  }, [addPaths])

  // Restaurar estado persistido (ajustes, carpeta, tema/idioma y cola) al arrancar.
  useEffect(() => {
    window.api.getState().then((st) => {
      if (st) {
        if (st.theme) setTheme(st.theme)
        if (st.lang) setLang(st.lang)
        if (st.settings) setSettings((s) => ({ ...s, ...st.settings }))
        if (st.outputDir) setOutputDir(st.outputDir)
        if (Array.isArray(st.queue) && st.queue.length) addPaths(st.queue)
      }
    }).finally(() => { stateLoaded.current = true })
  }, [addPaths])

  // Guardar estado (debounced) cuando cambian ajustes/carpeta/tema/idioma o la cola.
  const queueKey = files.filter((f) => f.status !== 'done').map((f) => f.path).join('|')
  useEffect(() => {
    if (!stateLoaded.current) return
    const id = setTimeout(() => {
      window.api.saveState({ theme, lang, settings, outputDir, queue: queueKey ? queueKey.split('|') : [] })
    }, 600)
    return () => clearTimeout(id)
  }, [theme, lang, settings, outputDir, queueKey])

  // Auto-seleccionar el primer archivo para previsualizar su espectro
  useEffect(() => {
    if (!selectedId && files.length) setSelectedId(files[0].id)
  }, [files, selectedId])

  // Purga la selección múltiple de ids que ya no existen en la cola (al convertir se
  // quitan los completados): evita que el contador se acumule y que "Eliminar
  // selección" quede visible cuando ya no hay nada seleccionado.
  const fileIdsKey = files.map((f) => f.id).join(',')
  useEffect(() => {
    setNormSel((prev) => {
      if (!prev.size) return prev
      const ids = new Set(files.map((f) => f.id))
      let changed = false
      const next = new Set()
      for (const id of prev) { if (ids.has(id)) next.add(id); else changed = true }
      return changed ? next : prev
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileIdsKey])


  // Auto-seleccionar la primera entrada del historial al entrar en la pestaña
  const histKey = (h) => h.id || h.output
  useEffect(() => {
    if (tab === 'history' && !selectedHistoryId && history.length) setSelectedHistoryId(histKey(history[0]))
  }, [tab, history, selectedHistoryId])

  // El auto-análisis del historial lo hace el BACKEND (runPostAnalyses / history:get):
  // genera el veredicto y mueve la barra de la fila. NO pre-analizamos desde el
  // renderer para no duplicar el análisis del mismo archivo (saturaba el limitador
  // compartido —la cola dejaba de analizarse— y hacía saltar la barra del historial).

  // --- Acciones de lista ---
  const removeFile = (id) => {
    setFiles((prev) => prev.filter((f) => f.id !== id))
    if (selectedId === id) setSelectedId(null)
  }
  // Reordenar la cola arrastrando (recibe el nuevo orden de ids desde FileList).
  const reorderFiles = (ids) => setFiles((prev) => {
    const map = new Map(prev.map((f) => [f.id, f]))
    const next = ids.map((id) => map.get(id)).filter(Boolean)
    // Conserva por seguridad cualquier archivo que no estuviera en la lista de ids.
    for (const f of prev) if (!ids.includes(f.id)) next.push(f)
    return next
  })
  const clearList = () => { setFiles((prev) => prev.filter((f) => f.status === 'processing')); setSelectedId(null) }
  const clearDone = () => setFiles((prev) => prev.filter((f) => f.status !== 'done'))
  const cancelFile = (id) => window.api.cancelFile(id)
  const cancelAll = () => window.api.cancelAll()

  // --- Conversión ---
  const startConvert = async () => {
    const useSel = normSel.size > 0
    let pending = files.filter((f) => ['queued', 'error', 'cancelled'].includes(f.status))
    if (useSel) pending = pending.filter((f) => normSel.has(f.id))
    if (!pending.length) return
    setConverting(true)
    setBatch({ total: pending.length, done: 0 })
    // Inicializa el progreso conjunto: todos los archivos del lote a 0% → la barra
    // arranca en 0 y avanza de forma continua (no a saltos al completarse cada uno).
    batchTotalRef.current = pending.length
    batchProgRef.current = Object.fromEntries(pending.map((f) => [f.id, 0]))
    setBatchPct(0)
    const ids = new Set(pending.map((f) => f.id))
    setFiles((prev) => prev.map((f) => (ids.has(f.id) ? { ...f, status: 'queued', percent: 0, eta: null, error: null } : f)))
    // La normalización (si está activa) se aplica a TODOS los archivos que se
    // convierten en este momento (sin alcance/scope).
    // "Mantener formato" (format='keep'): cada archivo conserva su formato y, en lossy,
    // su bitrate de origen → ideal para SOLO normalizar sin perder calidad por cambio.
    const items = pending.map((f) => {
      let fmt = settings.format
      let bitrate = settings.bitrate
      let bitDepth = settings.bitDepth
      if (settings.format === 'keep') {
        fmt = extToFormat(f.path)
        const lossless = ['wav', 'flac', 'aiff', 'aif'].includes(fmt)
        if (lossless) {
          if (f.meta?.bitDepth) bitDepth = String(f.meta.bitDepth) // preservar 16/24/32-bit (sin pérdida)
        } else {
          // Con pérdida: re-codificar a ALTA calidad (≥320, o el de origen si es mayor)
          // para minimizar la pérdida de generación al normalizar.
          const src = f.meta?.bitRate ? Math.round(f.meta.bitRate / 1000) : 0
          bitrate = Math.max(src, 320)
        }
      }
      return {
        id: f.id,
        input: f.path,
        durationSec: f.meta?.duration || 0,
        hasCover: !!f.cover || !!f.meta?.hasCover,
        options: { ...settings, format: fmt, bitrate, bitDepth, normalize: !!settings.normalize, metadata: metaEdits[f.id] || undefined },
      }
    })
    await window.api.startConversion({ items, outputDir })
  }

  // --- Selección múltiple ---
  const toggleSel = (id) => setNormSel((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const removeSelected = () => {
    setFiles((prev) => prev.filter((f) => !(normSel.has(f.id) && f.status !== 'processing')))
    setNormSel(new Set())
  }
  // Seleccionar / deseleccionar todos los archivos seleccionables de la cola.
  const selectableIds = files.filter((f) => f.status !== 'processing').map((f) => f.id)
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => normSel.has(id))
  const toggleSelectAll = () => setNormSel(allSelected ? new Set() : new Set(selectableIds))

  // --- Presets ---
  const savePreset = (name) => {
    const next = [...presets.filter((p) => p.name !== name), { name, settings }]
    setPresets(next)
    window.api.savePresets(next)
  }
  const applyPreset = (p) => setSettings({ ...DEFAULT_SETTINGS, ...p.settings })
  const deletePreset = (name) => {
    const next = presets.filter((p) => p.name !== name)
    setPresets(next)
    window.api.savePresets(next)
  }

  // --- Historial ---
  const clearHistory = () => { window.api.clearHistory(); setHistory([]); setHistSel(new Set()) }
  const toggleHistSel = (k) => setHistSel((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n })
  const histKeys = history.map(histKey)
  const allHistSelected = histKeys.length > 0 && histKeys.every((k) => histSel.has(k))
  const toggleHistSelectAll = () => setHistSel(allHistSelected ? new Set() : new Set(histKeys))
  const removeHistSelected = () => {
    const sel = history.filter((h) => histSel.has(histKey(h)))
    const ids = sel.map((h) => h.id).filter(Boolean)
    window.api.removeHistory(ids)
    setHistory((prev) => prev.filter((h) => !histSel.has(histKey(h))))
    if (selectedHistoryId && histSel.has(selectedHistoryId)) setSelectedHistoryId(null)
    setHistSel(new Set())
  }

  const chooseFolder = async () => {
    const dir = await window.api.selectOutputDir()
    if (dir) setOutputDir(dir)
  }

  const selectedFile = files.find((f) => f.id === selectedId) || null
  const selectedHistoryEntry = history.find((h) => histKey(h) === selectedHistoryId) || null

  // Reproductor acoplado (parte inferior de la columna principal). En la cola
  // reproduce el original del archivo seleccionado; en el historial conmuta A/B entre
  // el original y el convertido del elemento seleccionado.
  let playerSources = []
  let playerCover = null
  if (tab === 'history' && selectedHistoryEntry) {
    const c = selectedHistoryEntry.converted || {}
    const convPath = c.path || selectedHistoryEntry.output
    const convName = c.filename || selectedHistoryEntry.name
    const oPath = selectedHistoryEntry.original?.path || selectedHistoryEntry.input
    const oName = selectedHistoryEntry.original?.filename || oPath
    // El CONVERTIDO va primero → es el que suena por defecto al seleccionar en el historial.
    playerSources = [
      ...(convPath ? [{ id: 'conv', label: t.pConverted, path: convPath, name: convName }] : []),
      ...(oPath && oPath !== convPath ? [{ id: 'orig', label: t.pOriginal, path: oPath, name: oName }] : []),
    ]
    playerCover = selectedHistoryEntry.cover
  } else if (tab === 'queue' && selectedFile) {
    playerSources = [{ id: 'orig', label: t.pOriginal, path: selectedFile.path, name: selectedFile.name }]
    playerCover = selectedFile.cover
  }

  // Navegación de pistas del reproductor (siguiente/anterior) sobre la lista activa.
  const navList = tab === 'history' ? history.map(histKey) : files.map((f) => f.id)
  const navCurrent = tab === 'history' ? selectedHistoryId : selectedId
  const navIdx = navList.indexOf(navCurrent)
  const goToTrack = (dir) => {
    const ni = navIdx + dir
    if (ni < 0 || ni >= navList.length) return
    setPlayerAutoPlay(true)
    if (tab === 'history') setSelectedHistoryId(navList[ni])
    else setSelectedId(navList[ni])
  }
  const hasPrev = navIdx > 0
  const hasNext = navIdx >= 0 && navIdx < navList.length - 1
  const pendingCount = files.filter((f) => ['queued', 'error', 'cancelled'].includes(f.status)).length
  const doneCount = files.filter((f) => f.status === 'done').length
  const selCount = normSel.size
  const selPending = files.filter((f) => normSel.has(f.id) && ['queued', 'error', 'cancelled'].includes(f.status)).length
  const convertCount = selCount > 0 ? selPending : pendingCount

  return (
    <div className="h-full flex flex-col bg-slate-50 dark:bg-[#0b0f17] text-slate-900 dark:text-slate-100 transition-colors">
      <TitleBar
        t={t}
        theme={theme}
        onToggleTheme={() => setTheme((x) => (x === 'dark' ? 'light' : 'dark'))}
        lang={lang}
        onToggleLang={() => setLang((x) => (x === 'es' ? 'en' : 'es'))}
        version={version}
      />

      <div className="flex-1 flex min-h-0">
        {/* Columna principal */}
        <div className="flex-1 flex flex-col min-w-0 p-4 gap-3">
          {/* Tabs */}
          <div className="flex items-center gap-1 shrink-0">
            <TabButton active={tab === 'queue'} onClick={() => setTab('queue')} icon={ListMusic} label={t.queue} badge={files.length} />
            <TabButton active={tab === 'history'} onClick={() => setTab('history')} icon={HistoryIcon} label={t.history} />
            <div className="flex-1" />
            {tab === 'queue' && files.length > 0 && (
              <div className="flex items-center gap-1">
                <button onClick={toggleSelectAll} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400 hover:text-brand-500 dark:hover:text-brand-300 hover:bg-black/5 dark:hover:bg-white/5">
                  {allSelected ? <CheckSquare size={14} /> : <Square size={14} />} {allSelected ? t.deselectAll : t.selectAll}
                </button>
                {doneCount > 0 && (
                  <button onClick={clearDone} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-black/5 dark:hover:bg-white/5">
                    <CheckCheck size={14} /> {t.clearDone}
                  </button>
                )}
                <button onClick={clearList} className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-400 hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5">
                  <Trash2 size={14} /> {t.clearList}
                </button>
              </div>
            )}
          </div>

          {/* Contenido scrollable */}
          <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            {tab === 'queue' ? (
              <div className="flex flex-col gap-3 min-h-full">
                <DropZone t={t} onPaths={addPaths} compact={files.length > 0} />
                <FileList
                  files={files}
                  t={t}
                  selectedId={selectedId}
                  onSelect={(id) => { setSelectedId(id); setPlayerAutoPlay(false) }}
                  onRemove={removeFile}
                  onCancel={cancelFile}
                  onOpen={(p) => window.api.openPath(p)}
                  onShow={(p) => window.api.showItem(p)}
                  normSel={normSel}
                  onToggleSel={toggleSel}
                  onReorder={reorderFiles}
                />
              </div>
            ) : (
              <HistoryPanel
                t={t}
                lang={lang}
                history={history}
                selectedKey={selectedHistoryId}
                onSelect={(h) => { setSelectedHistoryId(histKey(h)); setPlayerAutoPlay(false) }}
                onClear={clearHistory}
                onOpen={(p) => window.api.openPath(p)}
                onShow={(p) => window.api.showItem(p)}
                histSel={histSel}
                onToggleSel={toggleHistSel}
                allSelected={allHistSelected}
                onToggleSelectAll={toggleHistSelectAll}
                onRemoveSelected={removeHistSelected}
              />
            )}
          </div>

          {/* Barra de acción */}
          {tab === 'queue' && (
            <div className="shrink-0 flex items-center gap-3">
              <div className="text-xs text-slate-500 shrink-0">
                {t.filesCount(files.length)}
                {doneCount > 0 && <span className="text-emerald-400"> · {doneCount} {t.statusDone.toLowerCase()}</span>}
              </div>
              {/* Progreso global del lote durante la conversión */}
              {converting && batch.total > 0 ? (
                <div className="flex-1 flex items-center gap-2 px-3 min-w-0">
                  <div className="flex-1 max-w-[260px] h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-brand-500 to-indigo-500"
                      initial={{ width: 0 }}
                      animate={{ width: `${batchPct}%` }}
                      transition={{ ease: 'easeOut', duration: 0.25 }}
                    />
                  </div>
                  <span className="text-[11px] tabular-nums text-slate-500 shrink-0">{Math.round(batchPct)}% · {t.batchProgress(batch.done, batch.total)}</span>
                </div>
              ) : (
                <div className="flex-1" />
              )}
              {selCount > 0 && !converting && (
                <button
                  onClick={removeSelected}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:text-red-400 hover:border-red-400/40 transition-colors"
                >
                  <Trash2 size={16} /> {t.deleteSel} ({selCount})
                </button>
              )}
              {converting && (
                <button
                  onClick={cancelAll}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 text-slate-700 dark:text-slate-300 hover:text-amber-400 hover:border-amber-400/40 transition-colors"
                >
                  <Ban size={16} /> {t.cancelAll}
                </button>
              )}
              <motion.button
                whileHover={{ scale: convertCount && !converting ? 1.02 : 1 }}
                whileTap={{ scale: 0.98 }}
                onClick={startConvert}
                disabled={!convertCount || converting}
                className={`flex items-center gap-2 px-6 py-2.5 rounded-xl text-sm font-semibold shadow-lg transition-all ${
                  convertCount && !converting
                    ? 'bg-gradient-to-br from-brand-500 to-indigo-600 text-white shadow-brand-500/30 hover:shadow-brand-500/50'
                    : 'bg-black/5 dark:bg-white/5 text-slate-500 cursor-not-allowed'
                }`}
              >
                <Zap size={16} className={converting ? 'animate-pulse' : ''} />
                {converting ? t.converting : `${selCount > 0 ? t.convertSel : t.convert}${convertCount ? ` (${convertCount})` : ''}`}
              </motion.button>
            </div>
          )}
        </div>

        {/* Sidebar derecha — contextual: cola muestra ajustes+metadata; historial muestra el detalle del convertido */}
        <div className="w-[340px] shrink-0 border-l border-black/5 dark:border-white/5 bg-black/[0.02] dark:bg-black/20 overflow-y-auto">
          {tab === 'history' ? (
            <div className="p-4">
              <HistoryDetail
                t={t}
                lang={lang}
                entry={selectedHistoryEntry}
                onOpen={(p) => window.api.openPath(p)}
                onShow={(p) => window.api.showItem(p)}
              />
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-black/5 dark:border-white/5">
                <SettingsPanel
                  t={t}
                  settings={settings}
                  setSettings={setSettings}
                  outputDir={outputDir}
                  onChooseFolder={chooseFolder}
                  onClearFolder={() => setOutputDir(null)}
                  presets={presets}
                  onSavePreset={savePreset}
                  onApplyPreset={applyPreset}
                  onDeletePreset={deletePreset}
                />
              </div>
              <div className="p-4">
                <MetadataPanel
                  t={t}
                  file={selectedFile}
                  edits={metaEdits[selectedId]}
                  onEdit={(id, edits) => setMetaEdits((prev) => ({ ...prev, [id]: edits }))}
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Reproductor global — al fondo del todo, a todo el ancho de la ventana */}
      {playerSources.length > 0 && (
        <div className="shrink-0 border-t border-black/5 dark:border-white/5 bg-black/[0.02] dark:bg-black/30 px-4 py-2.5">
          <AudioPlayer
            key={playerSources.map((s) => s.path).join('|')}
            t={t}
            dock
            cover={playerCover}
            sources={playerSources}
            autoPlay={playerAutoPlay}
            onPrev={hasPrev ? () => goToTrack(-1) : null}
            onNext={hasNext ? () => goToTrack(1) : null}
          />
        </div>
      )}

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 border border-black/10 dark:border-white/10 shadow-2xl text-sm text-slate-100"
          >
            <CheckCheck size={16} className="text-emerald-400" />
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function TabButton({ active, onClick, icon: Icon, label, badge }) {
  return (
    <button
      onClick={onClick}
      className={`relative flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-medium transition-colors ${
        active ? 'text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
      }`}
    >
      {active && (
        <motion.div layoutId="tab-bg" className="absolute inset-0 rounded-lg bg-black/[0.07] dark:bg-white/8 border border-black/10 dark:border-white/10" transition={{ type: 'spring', stiffness: 400, damping: 30 }} />
      )}
      <Icon size={16} className="relative z-10" />
      <span className="relative z-10">{label}</span>
      {badge > 0 && (
        <span className="relative z-10 min-w-[18px] h-[18px] px-1 grid place-items-center rounded-full bg-brand-500 text-white text-[10px] font-bold">
          {badge}
        </span>
      )}
    </button>
  )
}
