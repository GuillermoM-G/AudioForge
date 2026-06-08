import React, { useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { X, GitCompare, Loader2, Activity, AudioWaveform, ArrowRight } from 'lucide-react'
import { getAnalysis, requestAnalysis, subscribe } from '../lib/analysisCache.js'

const Q_STYLE = { excelente: 'text-emerald-400', buena: 'text-lime-400', regular: 'text-amber-400', mala: 'text-red-400' }
const Q_KEY = { excelente: 'qExcelente', buena: 'qBuena', regular: 'qRegular', mala: 'qMala' }

function Side({ label, sub, children }) {
  return (
    <div className="flex-1 min-w-0 flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
        {sub}
      </div>
      <div className="relative rounded-lg overflow-hidden bg-black grid place-items-center min-h-[200px]">{children}</div>
    </div>
  )
}

function DiffRow({ label, a, b, delta, deltaGood }) {
  return (
    <div className="grid grid-cols-[1.1fr_1fr_auto_1fr] items-baseline gap-2 py-1 text-[12px] border-b border-black/5 dark:border-white/5 last:border-0">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="text-right text-slate-500 tabular-nums">{a ?? '—'}</span>
      <ArrowRight size={11} className="text-slate-400 mx-auto" />
      <span className="text-right font-medium text-slate-800 dark:text-slate-100 tabular-nums">
        {b ?? '—'}
        {delta != null && <span className={`ml-1.5 text-[11px] ${deltaGood === true ? 'text-emerald-400' : deltaGood === false ? 'text-amber-400' : 'text-slate-400'}`}>({delta})</span>}
      </span>
    </div>
  )
}

export default function ABCompareModal({ t, origPath, convPath, origName, convName, onClose }) {
  const [view, setView] = useState('spectro') // 'spectro' | 'waveform'
  const [orig, setOrig] = useState(() => getAnalysis(origPath) || { status: 'loading' })
  const [conv, setConv] = useState(() => getAnalysis(convPath) || { status: 'loading' })
  const [waveO, setWaveO] = useState(null)
  const [waveC, setWaveC] = useState(null)

  // Análisis (espectro + métricas) de ambos lados desde la caché compartida.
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

  // Formas de onda (bajo demanda, una vez).
  useEffect(() => {
    let cancelled = false
    window.api.waveform(origPath, { width: 1100, height: 300, color: '38bdf8' }).then((w) => { if (!cancelled) setWaveO(w?.dataUrl || 'error') })
    window.api.waveform(convPath, { width: 1100, height: 300, color: '6366f1' }).then((w) => { if (!cancelled) setWaveC(w?.dataUrl || 'error') })
    return () => { cancelled = true }
  }, [origPath, convPath])

  // Cerrar con Escape.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const ra = orig.status === 'ready' ? orig.result : null
  const rb = conv.status === 'ready' ? conv.result : null
  const k1 = (v) => (v != null ? `${(v / 1000).toFixed(1)} kHz` : null)
  const num = (v, u) => (v != null ? `${v}${u || ''}` : null)
  const signed = (v, u) => (v != null ? `${v > 0 ? '+' : ''}${Math.round(v * 10) / 10}${u || ''}` : null)
  const qBadge = (r) => (r ? <span className={`text-[11px] font-bold ${Q_STYLE[r.qualityCode] || ''}`}>{t[Q_KEY[r.qualityCode]]}</span> : null)

  const Img = ({ state, alt }) =>
    state?.status === 'ready' ? <img src={state.dataUrl} alt={alt} className="w-full h-full object-fill" />
      : state?.status === 'error' ? <span className="text-[11px] text-slate-500">—</span>
        : <Loader2 size={18} className="animate-spin text-slate-500" />
  const Wave = ({ data, alt }) =>
    data === 'error' ? <span className="text-[11px] text-slate-500">—</span>
      : data ? <img src={data} alt={alt} className="w-full h-full object-fill" />
        : <Loader2 size={18} className="animate-spin text-slate-500" />

  return createPortal(
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
        onClick={onClose}
        className="fixed inset-0 z-50 grid place-items-center bg-black/80 backdrop-blur-sm p-6"
      >
        <motion.div
          initial={{ scale: 0.93, y: 14 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 280, damping: 26 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-6xl max-h-[92vh] overflow-y-auto bg-white dark:bg-[#0d1320] border border-black/10 dark:border-white/10 rounded-2xl shadow-2xl"
        >
          {/* Cabecera */}
          <div className="flex items-center justify-between px-5 py-3 border-b border-black/10 dark:border-white/8 sticky top-0 bg-white dark:bg-[#0d1320] z-10">
            <div className="flex items-center gap-2 min-w-0">
              <GitCompare size={18} className="text-brand-500 dark:text-brand-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{t.abModalTitle}</h3>
            </div>
            <div className="flex items-center gap-2">
              {/* Conmutador espectro / forma de onda */}
              <div className="flex p-0.5 rounded-lg bg-black/[0.06] dark:bg-white/5 border border-black/5 dark:border-white/5">
                {[{ k: 'spectro', icon: Activity, label: t.abSpectro }, { k: 'waveform', icon: AudioWaveform, label: t.abWaveform }].map(({ k, icon: Icon, label }) => (
                  <button key={k} onClick={() => setView(k)} className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${view === k ? 'text-white bg-gradient-to-br from-brand-500 to-indigo-600' : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                    <Icon size={13} /> {label}
                  </button>
                ))}
              </div>
              <button onClick={onClose} className="grid place-items-center w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white"><X size={18} /></button>
            </div>
          </div>

          <div className="p-5 flex flex-col gap-4">
            {/* Vista lado a lado */}
            <div className="flex gap-3">
              {view === 'spectro' ? (
                <>
                  <Side label={t.abOriginal} sub={qBadge(ra)}><Img state={orig} alt="orig" /></Side>
                  <Side label={t.abConverted} sub={qBadge(rb)}><Img state={conv} alt="conv" /></Side>
                </>
              ) : (
                <>
                  <Side label={t.abOriginal} sub={qBadge(ra)}><Wave data={waveO} alt="orig" /></Side>
                  <Side label={t.abConverted} sub={qBadge(rb)}><Wave data={waveC} alt="conv" /></Side>
                </>
              )}
            </div>

            {/* Métricas */}
            <div className="rounded-xl border border-black/5 dark:border-white/5 bg-black/[0.02] dark:bg-white/[0.02] px-4 py-2">
              <div className="grid grid-cols-[1.1fr_1fr_auto_1fr] gap-2 pb-1 mb-1 border-b border-black/10 dark:border-white/10 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                <span>{t.abMetrics}</span><span className="text-right">{t.abOriginal}</span><span /><span className="text-right">{t.abConverted}</span>
              </div>
              <DiffRow label={t.realQuality}
                a={ra ? <span className={Q_STYLE[ra.qualityCode]}>{t[Q_KEY[ra.qualityCode]]}</span> : null}
                b={rb ? <span className={Q_STYLE[rb.qualityCode]}>{t[Q_KEY[rb.qualityCode]]}</span> : null} />
              <DiffRow label={t.aMaxFreq} a={ra ? k1(ra.maxUsefulHz) : null} b={rb ? k1(rb.maxUsefulHz) : null}
                delta={ra && rb ? signed((rb.maxUsefulHz - ra.maxUsefulHz) / 1000, ' kHz') : null}
                deltaGood={ra && rb ? rb.maxUsefulHz >= ra.maxUsefulHz - 200 : null} />
              <DiffRow label={t.aRealBitrate}
                a={ra ? (ra.estBitrateCode === 'lossless' ? t.brLossless : ra.estKbpsNum ? `≈${ra.estKbpsNum}k` : t.brHigh) : null}
                b={rb ? (rb.estBitrateCode === 'lossless' ? t.brLossless : rb.estKbpsNum ? `≈${rb.estKbpsNum}k` : t.brHigh) : null} />
              <DiffRow label={t.aSampleRate} a={ra ? `${(ra.sampleRateK * 2).toFixed(1)} kHz` : null} b={rb ? `${(rb.sampleRateK * 2).toFixed(1)} kHz` : null} />
              <DiffRow label={t.aDynRange} a={ra ? num(ra.dynamicRangeDb, ' dB') : null} b={rb ? num(rb.dynamicRangeDb, ' dB') : null}
                delta={ra?.dynamicRangeDb != null && rb?.dynamicRangeDb != null ? signed(rb.dynamicRangeDb - ra.dynamicRangeDb, ' dB') : null}
                deltaGood={ra?.dynamicRangeDb != null && rb?.dynamicRangeDb != null ? rb.dynamicRangeDb >= ra.dynamicRangeDb - 0.5 : null} />
              <DiffRow label={t.aLoudness} a={ra ? num(ra.loudnessLufs, ' LUFS') : null} b={rb ? num(rb.loudnessLufs, ' LUFS') : null}
                delta={ra?.loudnessLufs != null && rb?.loudnessLufs != null ? signed(rb.loudnessLufs - ra.loudnessLufs, ' LU') : null} />
              <DiffRow label={t.aTruePeak} a={ra ? num(ra.truePeakDb, ' dBTP') : null} b={rb ? num(rb.truePeakDb, ' dBTP') : null}
                delta={ra?.truePeakDb != null && rb?.truePeakDb != null ? signed(rb.truePeakDb - ra.truePeakDb, ' dB') : null} />
            </div>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  )
}
