const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('api', {
  // --- Selección de archivos / carpetas ---
  selectOutputDir: () => ipcRenderer.invoke('dialog:selectOutputDir'),
  selectFiles: () => ipcRenderer.invoke('dialog:selectFiles'),
  expandPaths: (paths) => ipcRenderer.invoke('files:expand', paths),

  // Resuelve la ruta absoluta de un objeto File arrastrado (Electron 32+)
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return null
    }
  },

  // --- Metadata ---
  probe: (path) => ipcRenderer.invoke('media:probe', path),
  cover: (path) => ipcRenderer.invoke('media:cover', path),
  spectrogram: (path) => ipcRenderer.invoke('media:spectrogram', path),
  spectrogramLegend: (path) => ipcRenderer.invoke('media:spectrogramLegend', path),
  waveform: (path, opts) => ipcRenderer.invoke('media:waveform', path, opts),
  analyze: (path) => ipcRenderer.invoke('media:analyze', path),

  // URL afmedia:// para reproducir un archivo local en el <audio> integrado.
  // Codifica la ruta en base64url (sin IPC: el preload tiene acceso a Buffer).
  mediaUrl: (path) => {
    if (!path) return null
    try {
      const b = Buffer.from(path, 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      return `afmedia://media/${b}`
    } catch {
      return null
    }
  },
  onAnalyzeProgress: (cb) => { const fn = (_e, d) => cb(d); ipcRenderer.on('analyze:progress', fn); return () => ipcRenderer.removeListener('analyze:progress', fn) },

  // --- Loudness / Normalización ---
  loudness: (path) => ipcRenderer.invoke('media:loudness', path),
  normalizeStart: (job) => ipcRenderer.invoke('normalize:start', job),
  normalizeCancelAll: () => ipcRenderer.invoke('normalize:cancelAll'),
  onNormProgress: (cb) => { const fn = (_e, d) => cb(d); ipcRenderer.on('normalize:progress', fn); return () => ipcRenderer.removeListener('normalize:progress', fn) },
  onNormStatus: (cb) => { const fn = (_e, d) => cb(d); ipcRenderer.on('normalize:status', fn); return () => ipcRenderer.removeListener('normalize:status', fn) },
  onNormDone: (cb) => { const fn = (_e, d) => cb(d); ipcRenderer.on('normalize:done', fn); return () => ipcRenderer.removeListener('normalize:done', fn) },

  // --- Conversión ---
  startConversion: (job) => ipcRenderer.invoke('convert:start', job),
  cancelAll: () => ipcRenderer.invoke('convert:cancelAll'),
  cancelFile: (id) => ipcRenderer.invoke('convert:cancelFile', id),
  onProgress: (cb) => {
    const fn = (_e, data) => cb(data)
    ipcRenderer.on('convert:progress', fn)
    return () => ipcRenderer.removeListener('convert:progress', fn)
  },
  onFileStatus: (cb) => {
    const fn = (_e, data) => cb(data)
    ipcRenderer.on('convert:status', fn)
    return () => ipcRenderer.removeListener('convert:status', fn)
  },
  onQueueDone: (cb) => {
    const fn = (_e, data) => cb(data)
    ipcRenderer.on('convert:done', fn)
    return () => ipcRenderer.removeListener('convert:done', fn)
  },

  // --- Historial ---
  getHistory: () => ipcRenderer.invoke('history:get'),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  removeHistory: (ids) => ipcRenderer.invoke('history:remove', ids),
  onHistoryUpdated: (cb) => {
    const fn = () => cb()
    ipcRenderer.on('history:updated', fn)
    return () => ipcRenderer.removeListener('history:updated', fn)
  },
  onHistoryEntryUpdated: (cb) => {
    const fn = (_e, entry) => cb(entry)
    ipcRenderer.on('history:entryUpdated', fn)
    return () => ipcRenderer.removeListener('history:entryUpdated', fn)
  },
  // Espectrograma del historial generado por el backend (para mostrarlo sin re-analizar).
  onHistorySpectrum: (cb) => {
    const fn = (_e, data) => cb(data)
    ipcRenderer.on('history:spectrum', fn)
    return () => ipcRenderer.removeListener('history:spectrum', fn)
  },

  // --- Presets ---
  getPresets: () => ipcRenderer.invoke('presets:get'),
  savePresets: (presets) => ipcRenderer.invoke('presets:save', presets),

  // --- Estado persistente (ajustes, carpeta, tema/idioma, cola) ---
  getState: () => ipcRenderer.invoke('state:get'),
  saveState: (state) => ipcRenderer.invoke('state:save', state),

  // --- Sistema ---
  openPath: (path) => ipcRenderer.invoke('shell:openPath', path),
  showItem: (path) => ipcRenderer.invoke('shell:showItem', path),
  getVersion: () => ipcRenderer.invoke('app:getVersion'),
  getInitialFiles: () => ipcRenderer.invoke('app:initialFiles'),
  onOpenFiles: (cb) => {
    const fn = (_e, paths) => cb(paths)
    ipcRenderer.on('app:openFiles', fn)
    return () => ipcRenderer.removeListener('app:openFiles', fn)
  },

  // --- Controles de ventana ---
  windowMinimize: () => ipcRenderer.send('window:minimize'),
  windowMaximize: () => ipcRenderer.send('window:maximize'),
  windowClose: () => ipcRenderer.send('window:close'),
})
