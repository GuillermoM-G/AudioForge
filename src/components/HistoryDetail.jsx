import React, { useState, useEffect } from 'react'
import { motion } from 'framer-motion'
import { Disc3, FolderOpen, Play, ChevronRight, Loader2, AlertTriangle, FileAudio2, History, GitCompare, ArrowRight, Maximize2 } from 'lucide-react'
import Spectrogram from './Spectrogram.jsx'
import ABCompareModal from './ABCompareModal.jsx'
import { formatBytes, formatDuration } from '../lib/format.js'
import { getAnalysis, requestAnalysis, subscribe } from '../lib/analysisCache.js'

function Info({ label, value, mono }) {
  if (value == null || value === '' ) return null
  return (
    <div className="flex items-baseline justify-between gap-2 py-0.5">
      <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">{label}</span>
      <span className={`text-[11px] text-right text-slate-700 dark:text-slate-200 truncate ${mono ? 'font-mono' : ''}`} title={typeof value === 'string' ? value : undefined}>{value}</span>
    </div>
  )
}

const Q_STYLE = { excelente: 'text-emerald-400', buena: 'text-lime-400', regular: 'text-amber-400', mala: 'text-red-400' }
const Q_KEY = { excelente: 'qExcelente', buena: 'qBuena', regular: 'qRegular', mala: 'qMala' }
const PRESET_KEY = { transparent: 'presetTransparent', balanced: 'presetBalanced', dj: 'presetDj', safe: 'presetSafe', advanced: 'presetAdvanced' }

// Mini-panel de un lado (original o convertido): espectrograma + etiqueta de calidad.
function ABSide({ t, label, state }) {
  const r = state?.status === 'ready' ? state.result : null
  return (
    <div className="flex-1 min-w-0">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
        {r && <span className={`text-[10px] font-bold ${Q_STYLE[r.qualityCode] || ''}`}>{t[Q_KEY[r.qualityCode]]}</span>}
      </div>
      <div className="relative rounded-lg overflow-hidden bg-black h-[92px] grid place-items-center">
        {state?.status === 'ready' ? (
          <img src={state.dataUrl} alt={label} className="w-full h-full object-fill" />
        ) : state?.status === 'error' ? (
          <span className="text-[10px] text-slate-500">—</span>
        ) : (
          <Loader2 size={16} className="animate-spin text-slate-500" />
        )}
      </div>
    </div>
  )
}

// Fila de diferencia: valor original → convertido, con delta coloreado opcional.
function DiffRow({ label, a, b, delta, deltaGood }) {
  return (
    <div className="flex items-baseline justify-between gap-2 py-0.5 text-[11px]">
      <span className="text-slate-500 dark:text-slate-400 shrink-0">{label}</span>
      <span className="flex items-center gap-1 text-right text-slate-700 dark:text-slate-200 tabular-nums">
        <span className="text-slate-500">{a ?? '—'}</span>
        <ArrowRight size={10} className="text-slate-400 shrink-0" />
        <span className="font-medium">{b ?? '—'}</span>
        {delta != null && <span className={`ml-1 ${deltaGood === true ? 'text-emerald-400' : deltaGood === false ? 'text-amber-400' : 'text-slate-400'}`}>({delta})</span>}
      </span>
    </div>
  )
}

// Comparación A/B: analiza original y convertido y muestra ambos espectrogramas + diffs.
function ABCompare({ t, origPath, convPath }) {
  const [orig, setOrig] = useState(() => getAnalysis(origPath) || { status: 'loading' })
  const [conv, setConv] = useState(() => getAnalysis(convPath) || { status: 'loading' })

  useEffect(() => {
    let cancelled = false
    const refresh = () => {
      if (cancelled) return
      setOrig(getAnalysis(origPath) || { status: 'loading' })
      setConv(getAnalysis(convPath) || { status: 'loading' })
    }
    refresh()
    if (origPath && !getAnalysis(origPath)) requestAnalysis(origPath)
    if (convPath && !getAnalysis(convPath)) requestAnalysis(convPath)
    const off = subscribe(refresh)
    return () => { cancelled = true; off() }
  }, [origPath, convPath])

  const ra = orig.status === 'ready' ? orig.result : null
  const rb = conv.status === 'ready' ? conv.result : null
  const k1 = (v) => (v != null ? `${v.toFixed ? v.toFixed(1) : v} kHz` : null)
  const num = (v, u) => (v != null ? `${v}${u || ''}` : null)
  const signed = (v, u) => (v != null ? `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}${u || ''}` : null)

  return (
    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="px-3 pb-3 pt-1">
      {!ra && !rb ? (
        <p className="text-[11px] text-slate-500 py-2">{t.abNoData}</p>
      ) : (
        <>
          <div className="flex gap-2 mb-2">
            <ABSide t={t} label={t.abOriginal} state={orig} />
            <ABSide t={t} label={t.abConverted} state={conv} />
          </div>
          <div className="rounded-lg border border-black/5 dark:border-white/5 bg-black/[0.02] dark:bg-white/[0.02] px-2.5 py-1.5">
            <DiffRow
              label={t.realQuality}
              a={ra ? <span className={Q_STYLE[ra.qualityCode]}>{t[Q_KEY[ra.qualityCode]]}</span> : null}
              b={rb ? <span className={Q_STYLE[rb.qualityCode]}>{t[Q_KEY[rb.qualityCode]]}</span> : null}
            />
            <DiffRow
              label={t.aMaxFreq}
              a={ra ? k1(ra.maxUsefulHz / 1000) : null}
              b={rb ? k1(rb.maxUsefulHz / 1000) : null}
              delta={ra && rb ? signed((rb.maxUsefulHz - ra.maxUsefulHz) / 1000, ' kHz') : null}
              deltaGood={ra && rb ? rb.maxUsefulHz >= ra.maxUsefulHz - 200 : null}
            />
            <DiffRow
              label={t.aDynRange}
              a={ra ? num(ra.dynamicRangeDb, ' dB') : null}
              b={rb ? num(rb.dynamicRangeDb, ' dB') : null}
              delta={ra?.dynamicRangeDb != null && rb?.dynamicRangeDb != null ? signed(rb.dynamicRangeDb - ra.dynamicRangeDb, ' dB') : null}
              deltaGood={ra?.dynamicRangeDb != null && rb?.dynamicRangeDb != null ? rb.dynamicRangeDb >= ra.dynamicRangeDb - 0.5 : null}
            />
            <DiffRow
              label={t.aLoudness}
              a={ra ? num(ra.loudnessLufs, ' LUFS') : null}
              b={rb ? num(rb.loudnessLufs, ' LUFS') : null}
              delta={ra?.loudnessLufs != null && rb?.loudnessLufs != null ? signed(rb.loudnessLufs - ra.loudnessLufs, ' LU') : null}
            />
          </div>
        </>
      )}
    </motion.div>
  )
}

export default function HistoryDetail({ t, lang, entry, onOpen, onShow }) {
  const [showOrig, setShowOrig] = useState(false)
  const [showAB, setShowAB] = useState(false)
  const [abModal, setAbModal] = useState(false)

  if (!entry) {
    return (
      <div className="grid place-items-center h-full text-center text-slate-500 px-6">
        <div>
          <History size={32} className="mx-auto mb-3 opacity-40" />
          <p className="text-xs">{t.histSelect}</p>
        </div>
      </div>
    )
  }

  const c = entry.converted || {}
  const path = c.path || entry.output
  const name = c.filename || entry.name
  const fmt = (c.format || entry.format || '').toUpperCase()
  const orig = entry.original || {}
  const status = entry.post?.status
  const date = new Date(entry.conversion?.date || entry.at || Date.now())
  const file = { path, name, meta: { sampleRate: c.sampleRate, duration: c.duration, size: c.size } }
  const channelsLabel = c.channels === 1 ? t.mono : c.channels === 2 ? t.stereo : c.channels ? `${c.channels}ch` : null
  const origPath = orig.path || entry.input

  return (
    <div className="flex flex-col gap-4">
      {/* Cabecera: archivo convertido */}
      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
        <FileAudio2 size={16} className="text-brand-500 dark:text-brand-400" />
        <h2 className="text-sm font-semibold">{t.histConverted}</h2>
      </div>

      <div className="flex gap-3">
        <div className="shrink-0 w-20 h-20 rounded-xl overflow-hidden bg-slate-200 dark:bg-slate-700/40 grid place-items-center shadow">
          {entry.cover ? <img src={entry.cover} alt="" className="w-full h-full object-cover" /> : <Disc3 size={30} className="text-slate-400 dark:text-slate-500" />}
        </div>
        <div className="min-w-0 flex-1 flex flex-col justify-center gap-1">
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate" title={name}>{name}</p>
          <div className="flex items-center gap-1.5">
            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase bg-brand-500/15 text-brand-600 dark:text-brand-300">{fmt}</span>
            {status === 'analyzing' && (
              <span className="flex items-center gap-1 text-[10px] text-amber-500 dark:text-amber-400"><Loader2 size={11} className="animate-spin" /> {t.stAnalyzing}</span>
            )}
            {status === 'error' && (
              <span className="flex items-center gap-1 text-[10px] text-red-400"><AlertTriangle size={11} /> {t.stError}</span>
            )}
          </div>
          <div className="flex items-center gap-1 mt-0.5">
            <button onClick={() => onOpen(path)} className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-slate-600 dark:text-slate-300 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10"><Play size={11} /> {t.openFile}</button>
            <button onClick={() => onShow(path)} className="flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-slate-600 dark:text-slate-300 bg-black/5 dark:bg-white/5 hover:bg-black/10 dark:hover:bg-white/10"><FolderOpen size={11} /> {t.showInFolder}</button>
          </div>
        </div>
      </div>

      {/* Datos técnicos del convertido */}
      <div className="rounded-xl border border-black/5 dark:border-white/5 bg-black/[0.02] dark:bg-white/[0.02] px-3 py-2">
        <Info label={t.format} value={fmt} />
        <Info label={t.histCodec} value={c.codec || null} />
        <Info label={t.aDeclaredBitrate} value={c.bitrateKbps ? `${c.bitrateKbps} kbps` : null} />
        <Info label={t.sampleRate} value={c.sampleRate ? `${(c.sampleRate / 1000).toFixed(1)} kHz` : null} />
        <Info label={t.aBitDepth} value={c.bitDepth ? `${c.bitDepth}-bit` : null} />
        <Info label={t.channels} value={channelsLabel} />
        <Info label={t.size} value={c.size ? formatBytes(c.size) : null} />
        <Info label={t.duration} value={c.duration ? formatDuration(c.duration) : null} />
        <Info label={t.histDate} value={date.toLocaleString(lang)} />
        <Info label={t.histOutPath} value={path} mono />
      </div>

      {/* Resumen de la normalización aplicada (cadena profesional) */}
      {entry.normalization?.enabled && (
        <div className="rounded-xl border border-brand-400/20 bg-brand-500/[0.04] px-3 py-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-500 dark:text-brand-300 mb-1">{t.normSummary}</p>
          {entry.normalization.mode && <Info label={t.nPreset} value={t[PRESET_KEY[entry.normalization.mode]] || entry.normalization.mode} />}
          {entry.normalization.targetPeakDb != null && <Info label={t.nTargetPeak} value={`${entry.normalization.targetPeakDb} dBFS`} />}
          {entry.normalization.targetLufs != null && <Info label={t.nTargetLufs} value={`${entry.normalization.targetLufs} LUFS`} />}
          {entry.normalization.gainAppliedDb != null && <Info label={t.nGainApplied} value={`${entry.normalization.gainAppliedDb > 0 ? '+' : ''}${entry.normalization.gainAppliedDb} dB`} />}
          {entry.normalization.ceilingDb != null && <Info label={t.nCeiling} value={`${entry.normalization.ceilingDb} dBTP`} />}
          <Info label={t.nLimiter} value={entry.normalization.limiterUsed ? t.aYes : t.aNo} />
          {entry.normalization.compress && <Info label={t.normCompress} value={t.aYes} />}
          {entry.normalization.targetMissed ? (
            <div className="flex items-start gap-2 mt-1.5 rounded-lg border border-sky-500/25 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-600 dark:text-sky-300">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>{t.normInfoUndershoot}</span>
            </div>
          ) : entry.normalization.limiterUsed ? (
            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug mt-1">{t.normInfoLimiter}</p>
          ) : null}
        </div>
      )}

      {/* Espectrograma + análisis del ARCHIVO CONVERTIDO (en vivo desde la ruta de salida) */}
      <Spectrogram t={t} file={file} />

      {/* Sección colapsable: comparación A/B original ↔ convertido */}
      {origPath && origPath !== path && (
        <div className="rounded-xl border border-black/5 dark:border-white/5 overflow-hidden">
          <div className="flex items-center w-full">
            <button onClick={() => setShowAB((v) => !v)} className="flex items-center gap-2 flex-1 px-3 py-2 text-left text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5">
              <ChevronRight size={14} className={`transition-transform ${showAB ? 'rotate-90' : ''}`} />
              <GitCompare size={14} className="text-brand-400" />
              {t.abCompare}
            </button>
            <button onClick={() => setAbModal(true)} title={t.abExpand} className="shrink-0 grid place-items-center w-9 h-9 mr-1 rounded-md text-slate-500 dark:text-slate-400 hover:text-brand-500 dark:hover:text-brand-300 hover:bg-black/5 dark:hover:bg-white/5">
              <Maximize2 size={14} />
            </button>
          </div>
          {showAB && <ABCompare t={t} origPath={origPath} convPath={path} />}
        </div>
      )}

      {/* Modal de comparación A/B ampliada: espectro + forma de onda + métricas + A/B sync */}
      {abModal && origPath && origPath !== path && (
        <ABCompareModal
          t={t}
          origPath={origPath} convPath={path}
          origName={orig.filename || origPath} convName={name}
          onClose={() => setAbModal(false)}
        />
      )}

      {/* Sección colapsable: archivo original */}
      <div className="rounded-xl border border-black/5 dark:border-white/5 overflow-hidden">
        <button onClick={() => setShowOrig((v) => !v)} className="flex items-center gap-2 w-full px-3 py-2 text-left text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-black/5 dark:hover:bg-white/5">
          <ChevronRight size={14} className={`transition-transform ${showOrig ? 'rotate-90' : ''}`} />
          {t.histOriginal}
        </button>
        {showOrig && (
          <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="px-3 pb-2">
            <Info label={t.format} value={(orig.format || '').toUpperCase() || null} />
            <Info label={t.size} value={orig.size ? formatBytes(orig.size) : null} />
            <Info label="Archivo" value={orig.filename || null} />
            <Info label={t.histOutPath} value={orig.path || null} mono />
          </motion.div>
        )}
      </div>
    </div>
  )
}
