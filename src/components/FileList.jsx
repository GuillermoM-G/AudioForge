import React from 'react'
import { motion, AnimatePresence, Reorder, useDragControls } from 'framer-motion'
import {
  Music, CheckCircle2, XCircle, Loader2, Clock, X, FolderOpen, Play, Ban, Disc3, Volume2, Check, GripVertical,
} from 'lucide-react'
import { formatBytes, formatDuration, formatEta } from '../lib/format.js'

const STATUS = {
  queued: { color: 'text-slate-600 dark:text-slate-400', bg: 'bg-slate-400/10', icon: Clock, key: 'statusQueued' },
  processing: { color: 'text-brand-400', bg: 'bg-brand-500/10', icon: Loader2, key: 'statusProcessing' },
  done: { color: 'text-emerald-400', bg: 'bg-emerald-500/10', icon: CheckCircle2, key: 'statusDone' },
  error: { color: 'text-red-400', bg: 'bg-red-500/10', icon: XCircle, key: 'statusError' },
  cancelled: { color: 'text-amber-400', bg: 'bg-amber-500/10', icon: Ban, key: 'statusCancelled' },
}

function FileRow({ file, t, selected, onSelect, onRemove, onCancel, onOpen, onShow, normSel, onToggleSel }) {
  const s = STATUS[file.status] || STATUS.queued
  const Icon = s.icon
  const meta = file.meta
  const loud = file.loudness
  const checked = normSel?.has(file.id)
  const dragControls = useDragControls()

  return (
    <Reorder.Item
      as="div"
      value={file.id}
      dragListener={false}
      dragControls={dragControls}
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.97 }}
      transition={{ duration: 0.18 }}
      onClick={() => onSelect(file.id)}
      className={`group relative rounded-xl border px-3 py-2.5 cursor-pointer transition-colors ${
        selected
          ? 'border-brand-400/60 bg-brand-500/[0.07]'
          : 'border-black/5 dark:border-white/5 hover:border-black/10 dark:hover:border-white/10 bg-black/[0.03] dark:bg-white/[0.02] hover:bg-black/[0.06] dark:hover:bg-white/[0.04]'
      }`}
    >
      <div className="flex items-center gap-3">
        {/* Asa para reordenar arrastrando */}
        <button
          onPointerDown={(e) => { e.stopPropagation(); dragControls.start(e) }}
          onClick={(e) => e.stopPropagation()}
          title={t.dragHint}
          className="shrink-0 -ml-1 cursor-grab active:cursor-grabbing touch-none text-slate-400 dark:text-slate-500 opacity-40 group-hover:opacity-100 hover:text-brand-400 transition-opacity"
        >
          <GripVertical size={15} />
        </button>
        {/* Selección para normalizar */}
        <button
          onClick={(e) => { e.stopPropagation(); onToggleSel?.(file.id) }}
          title={t.normSelected}
          className={`shrink-0 w-4 h-4 rounded border grid place-items-center ${checked ? 'bg-brand-500 border-brand-500' : 'border-black/20 dark:border-white/20 hover:border-brand-400'}`}
        >
          {checked && <Check size={11} className="text-white" />}
        </button>
        {/* Carátula / icono */}
        <div className="shrink-0 w-11 h-11 rounded-lg overflow-hidden bg-slate-700/40 grid place-items-center">
          {file.cover ? (
            <img src={file.cover} alt="" className="w-full h-full object-cover" />
          ) : (
            <Disc3 size={20} className="text-slate-500" />
          )}
        </div>

        {/* Info */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">{file.name}</p>
          </div>
          {/* Barrita fina de progreso del análisis de calidad (en segundo plano) */}
          {file.analyzing && (
            <div className="mt-1 h-[3px] rounded-full bg-black/10 dark:bg-white/10 overflow-hidden" title={`${t.analyzing2} ${Math.round(file.analysisPercent || 0)}%`}>
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-brand-500 to-indigo-500"
                initial={{ width: '6%' }}
                animate={{ width: `${Math.max(6, file.analysisPercent || 0)}%` }}
                transition={{ ease: 'easeOut', duration: 0.25 }}
              />
            </div>
          )}
          <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
            {meta?.duration ? <span>{formatDuration(meta.duration)}</span> : null}
            {meta?.size ? <span>· {formatBytes(meta.size)}</span> : null}
            {meta?.codec ? <span>· {meta.codec}</span> : null}
            {meta?.sampleRate ? <span>· {(meta.sampleRate / 1000).toFixed(1)} kHz</span> : null}
          </div>
          {/* Loudness / volumen */}
          {loud && (
            <div className="flex items-center gap-1.5 mt-1 text-[10px]">
              <Volume2 size={11} className="text-slate-400" />
              <span className={`px-1 rounded font-medium ${loud.volumeLevel === 'low' ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'}`}>
                {loud.volumeLevel === 'low' ? t.volLow : t.volOk}
              </span>
              {loud.peakDb != null && <span className="text-slate-500 tabular-nums">{loud.peakDb} dBFS</span>}
              {loud.lufs != null && <span className="text-slate-500 tabular-nums">· {loud.lufs} LUFS</span>}
              {loud.recommendedGainDb != null && loud.recommendedGainDb !== 0 && (
                <span className="text-brand-500 dark:text-brand-300 tabular-nums">· {t.normGain} {loud.recommendedGainDb > 0 ? '+' : ''}{loud.recommendedGainDb} dB</span>
              )}
            </div>
          )}
        </div>

        {/* Estado */}
        <div className={`shrink-0 flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] font-medium ${s.bg} ${s.color}`}>
          <Icon size={13} className={file.status === 'processing' ? 'animate-spin' : ''} />
          <span>{t[s.key]}</span>
        </div>

        {/* Acciones */}
        <div className="shrink-0 flex items-center gap-0.5">
          {file.status === 'processing' && (
            <button
              onClick={(e) => { e.stopPropagation(); onCancel(file.id) }}
              title={t.cancel}
              className="grid place-items-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-400 hover:bg-black/10 dark:hover:bg-white/10 hover:text-amber-400"
            >
              <Ban size={14} />
            </button>
          )}
          {file.status === 'done' && (
            <>
              <button
                onClick={(e) => { e.stopPropagation(); onOpen(file.output) }}
                title={t.openFile}
                className="grid place-items-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-400 hover:bg-black/10 dark:hover:bg-white/10 hover:text-emerald-400"
              >
                <Play size={14} />
              </button>
              <button
                onClick={(e) => { e.stopPropagation(); onShow(file.output) }}
                title={t.showInFolder}
                className="grid place-items-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-400 hover:bg-black/10 dark:hover:bg-white/10 hover:text-brand-400"
              >
                <FolderOpen size={14} />
              </button>
            </>
          )}
          {file.status !== 'processing' && (
            <button
              onClick={(e) => { e.stopPropagation(); onRemove(file.id) }}
              title={t.remove}
              className="grid place-items-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-400 hover:bg-black/10 dark:hover:bg-white/10 hover:text-red-400"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Barra de progreso */}
      {(file.status === 'processing' || (file.status === 'done' && file.percent === 100)) && (
        <div className="mt-2 flex items-center gap-2">
          <div className="relative flex-1 h-1.5 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
            <motion.div
              className={`h-full rounded-full ${file.status === 'done' ? 'bg-emerald-500' : 'bg-gradient-to-r from-brand-500 to-indigo-500 shimmer'}`}
              initial={{ width: 0 }}
              animate={{ width: `${file.percent || 0}%` }}
              transition={{ ease: 'easeOut', duration: 0.3 }}
            />
          </div>
          <span className="text-[11px] tabular-nums text-slate-600 dark:text-slate-400 w-10 text-right">
            {Math.round(file.percent || 0)}%
          </span>
          {file.status === 'processing' && file.eta != null && (
            <span className="text-[11px] text-slate-500 w-16 text-right">
              {t.eta}: {formatEta(file.eta)}
            </span>
          )}
        </div>
      )}

      {file.status === 'error' && file.error && (
        <p className="mt-1.5 text-[11px] text-red-400/90 truncate">{file.error}</p>
      )}
    </Reorder.Item>
  )
}

export default function FileList({ files, t, selectedId, onSelect, onRemove, onCancel, onOpen, onShow, normSel, onToggleSel, onReorder }) {
  if (!files.length) {
    return (
      <div className="flex-1 grid place-items-center text-center text-slate-500">
        <div>
          <Music size={40} className="mx-auto mb-3 opacity-40" />
          <p className="text-sm">{t.emptyQueue}</p>
        </div>
      </div>
    )
  }
  return (
    <Reorder.Group
      as="div"
      axis="y"
      values={files.map((f) => f.id)}
      onReorder={(ids) => onReorder?.(ids)}
      className="flex flex-col gap-2 pb-2"
    >
      <AnimatePresence initial={false}>
        {files.map((f) => (
          <FileRow
            key={f.id}
            file={f}
            t={t}
            selected={selectedId === f.id}
            onSelect={onSelect}
            onRemove={onRemove}
            onCancel={onCancel}
            onOpen={onOpen}
            onShow={onShow}
            normSel={normSel}
            onToggleSel={onToggleSel}
          />
        ))}
      </AnimatePresence>
    </Reorder.Group>
  )
}
