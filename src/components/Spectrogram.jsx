import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { motion, AnimatePresence } from 'framer-motion'
import { Activity, Loader2, AlertTriangle, Maximize2, X, ShieldAlert, ShieldCheck, AudioWaveform } from 'lucide-react'
import { getAnalysis, requestAnalysis, subscribe } from '../lib/analysisCache.js'

// Gradiente que reproduce el mapa de color "intensity" de FFmpeg (de -120 dB a 0 dB)
const DB_GRADIENT =
  'linear-gradient(to top, #02010f 0%, #14043f 12%, #2e0a82 25%, #6610a0 38%, #a01284 50%, #cf1f4a 62%, #ef3d1e 74%, #f8780c 84%, #fcb707 93%, #fdf3c8 100%)'

function fmtTime(s) {
  if (!isFinite(s) || s < 0) s = 0
  const m = Math.floor(s / 60)
  const sec = Math.round(s % 60)
  return `${m}:${String(sec).padStart(2, '0')}`
}

function timeTicks(duration) {
  if (!duration || duration <= 0) return [0]
  const steps = [1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600, 900]
  const step = steps.find((s) => duration / s <= 7) || Math.ceil(duration / 7)
  const ticks = []
  for (let tk = 0; tk <= duration + 0.001; tk += step) ticks.push(tk)
  return ticks
}

// Plot con leyenda limpia: eje de frecuencia (kHz), tiempo (m:ss), barra de dB y línea de corte.
function SpectrumPlot({ dataUrl, nyquist, durationSec, cutoffK, showCutoff, large }) {
  const nyquistK = nyquist / 1000
  const freqTicks = []
  for (let f = 0; f <= nyquist + 1; f += 5000) freqTicks.push(f)
  const tTicks = timeTicks(durationSec)
  const dbTicks = [0, -20, -40, -60, -80, -100, -120]

  const fz = large ? 'text-[11px]' : 'text-[8px]'
  const freqW = large ? 50 : 30
  const dbW = large ? 74 : 38
  const timeH = large ? 20 : 14
  const barW = large ? 14 : 9
  const axis = 'text-slate-500 dark:text-slate-400'

  return (
    <div className="w-full h-full flex flex-col select-none">
      <div className="flex-1 flex min-h-0">
        <div className="relative shrink-0" style={{ width: freqW }}>
          {freqTicks.map((f) => (
            <span key={f} className={`absolute right-1 ${fz} ${axis} -translate-y-1/2 tabular-nums`} style={{ top: `${(1 - f / nyquist) * 100}%` }}>
              {large ? `${f / 1000} kHz` : `${f / 1000}k`}
            </span>
          ))}
        </div>
        <div className="relative flex-1 min-w-0 rounded-md overflow-hidden bg-black">
          <motion.img key={dataUrl} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.35 }} src={dataUrl} alt="spectrogram" className="w-full h-full object-fill" />
          {showCutoff && cutoffK < nyquistK - 0.5 && (
            <motion.div
              initial={{ opacity: 0, scaleX: 0 }} animate={{ opacity: 1, scaleX: 1 }} transition={{ delay: 0.25 }}
              className="absolute left-0 right-0 border-t-2 border-dashed border-red-400/90 origin-left pointer-events-none"
              style={{ top: `${(1 - cutoffK / nyquistK) * 100}%` }}
            >
              <span className={`absolute right-1 ${large ? '-top-5 text-[11px]' : '-top-4 text-[9px]'} font-semibold text-red-100 bg-red-500/70 px-1.5 rounded`}>
                {cutoffK.toFixed(1)} kHz
              </span>
            </motion.div>
          )}
        </div>
        <div className="relative shrink-0 flex items-stretch gap-1 pl-2" style={{ width: dbW }}>
          <div className="relative h-full rounded-sm overflow-hidden" style={{ width: barW, background: DB_GRADIENT }} />
          <div className="relative flex-1">
            {dbTicks.map((db) => (
              <span key={db} className={`absolute left-0 ${fz} ${axis} -translate-y-1/2 tabular-nums whitespace-nowrap`} style={{ top: `${(-db / 120) * 100}%` }}>
                {large ? `${db} dB` : `${db}`}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="relative" style={{ height: timeH, marginLeft: freqW, marginRight: dbW }}>
        {tTicks.map((tk) => {
          const pct = durationSec ? (tk / durationSec) * 100 : 0
          return (
            <span key={tk} className={`absolute top-0.5 ${fz} ${axis} tabular-nums`} style={{ left: `${pct}%`, transform: pct > 95 ? 'translateX(-100%)' : pct < 3 ? 'none' : 'translateX(-50%)' }}>
              {fmtTime(tk)}
            </span>
          )
        })}
      </div>
    </div>
  )
}

// --- Helpers de presentación del informe ---
const QUALITY_STYLE = {
  excelente: { color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30', key: 'qExcelente' },
  buena: { color: 'text-lime-400 bg-lime-500/10 border-lime-500/30', key: 'qBuena' },
  regular: { color: 'text-amber-400 bg-amber-500/10 border-amber-500/30', key: 'qRegular' },
  mala: { color: 'text-red-400 bg-red-500/10 border-red-500/30', key: 'qMala' },
}
const ART_KEY = { none: 'artNone', light: 'artLight', moderate: 'artModerate', severe: 'artSevere' }
const DR_KEY = { wide: 'drWide', normal: 'drNormal', reduced: 'drReduced', compressed: 'drCompressed' }
const CONF_KEY = { high: 'confHigh', medium: 'confMedium', low: 'confLow' }
const RISK_KEY = { high: 'riskHigh', medium: 'riskMedium', low: 'riskLow' }

function realBitrate(t, r) {
  if (r.estBitrateCode === 'lossless') return t.brLossless
  if (r.estBitrateCode === 'high') return t.brHigh
  return `${t.approx} ${r.estKbpsNum} kbps`
}
function buildExplanation(t, r) {
  const parts = []
  if (r.fullSpectrum) parts.push(t.exFull(r.sampleRateK.toFixed(1)))
  else if (r.isCutoff) parts.push(t.exCutoff(r.cutoffK.toFixed(1), r.estKbpsNum))
  else parts.push(t.exCeiling(r.cutoffK.toFixed(1)))
  if (r.isFakeUpscale) parts.push(t.exFakeUpscale(r.declaredFormat))
  else if (r.isTranscoded && r.declaredBitrateKbps && r.estKbpsNum) parts.push(t.exFakeBitrate(r.declaredBitrateKbps, r.estKbpsNum))
  if (r.clipping) parts.push(t.exClipping)
  if (r.drCode) parts.push(t.exDr(t[DR_KEY[r.drCode]], r.dynamicRangeDb))
  if (!r.isCutoff && !r.clipping && (r.drCode === 'wide' || r.drCode === 'normal')) parts.push(t.exClean)
  return parts.join(' ')
}

function Row({ label, value, strong, warn }) {
  return (
    <div className="flex items-baseline justify-between gap-2 py-0.5">
      <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">{label}</span>
      <span className={`text-[11px] text-right ${warn ? 'text-amber-500 dark:text-amber-400 font-semibold' : strong ? 'text-slate-900 dark:text-white font-semibold' : 'text-slate-700 dark:text-slate-200'}`}>{value}</span>
    </div>
  )
}

function QualityReport({ t, r, large }) {
  if (!r) return null
  const qs = QUALITY_STYLE[r.qualityCode] || QUALITY_STYLE.regular
  const realFmt = r.probableRealLossy ? t.aLossy : r.declaredFormat
  const flagged = r.isTranscoded || r.isFakeUpscale
  return (
    <div className="flex flex-col gap-3">
      {/* Cabecera de calidad */}
      <div className={`rounded-xl border px-3 py-2.5 ${qs.color}`}>
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{t.realQuality}</span>
          <span className="flex items-center gap-1.5 text-sm font-bold">
            {flagged ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />}
            {t[qs.key]}
          </span>
        </div>
        {flagged && (
          <div className="flex flex-wrap gap-1.5 mt-2">
            {r.isFakeUpscale && <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-500/20 text-red-300">{t.aFakeUpscale}</span>}
            {r.isTranscoded && <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-300">{t.aTranscoded}</span>}
          </div>
        )}
      </div>

      {/* Advertencia de fake upscale (WAV/FLAC sospechoso) */}
      {r.isFakeUpscale && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-600 dark:text-amber-300">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span>{t.fakeUpscaleWarn}</span>
        </div>
      )}

      {/* Campos */}
      <div className="grid grid-cols-1 gap-x-4 gap-y-0 rounded-xl border border-black/5 dark:border-white/5 bg-black/[0.02] dark:bg-white/[0.02] px-3 py-2">
        <Row label={t.aDeclaredFormat} value={`${r.declaredFormat}${r.declaredBitrateKbps ? ` · ${r.declaredBitrateKbps} kbps` : ''}`} />
        <Row label={t.aRealFormat} value={realFmt} warn={r.probableRealLossy} strong={!r.probableRealLossy} />
        <Row label={t.aRealBitrate} value={realBitrate(t, r)} strong />
        <Row label={t.aMaxFreq} value={`${r.fullSpectrum ? '≥ ' : ''}${(r.maxUsefulHz / 1000).toFixed(1)} kHz`} />
        <Row label={t.aArtifacts} value={t[ART_KEY[r.artifactsCode]]} warn={r.artifactsCode === 'severe' || r.artifactsCode === 'moderate'} />
        <Row label={t.aDynRange} value={r.drCode ? `${t[DR_KEY[r.drCode]]}${r.dynamicRangeDb != null ? ` · ${r.dynamicRangeDb} dB` : ''}` : '—'} warn={r.drCode === 'compressed'} />
        {r.loudnessLufs != null ? <Row label={t.aLoudness} value={`${r.loudnessLufs} LUFS`} /> : null}
        {r.truePeakDb != null ? <Row label={t.aTruePeak} value={`${r.truePeakDb} dBTP`} warn={r.truePeakDb >= 0} /> : null}
        {r.recommendedGainDb != null ? <Row label={t.aGain} value={`${r.recommendedGainDb > 0 ? '+' : ''}${r.recommendedGainDb} dB`} /> : null}
        <Row label={t.aClipping} value={r.clipping ? t.aYes : t.aNo} warn={r.clipping} />
        {r.clipRiskCode ? <Row label={t.aClipRisk} value={t[RISK_KEY[r.clipRiskCode]]} warn={r.clipRiskCode === 'high'} /> : null}
        {r.bitDepthUsed ? <Row label={t.aBitDepth} value={`${r.bitDepthUsed}-bit`} /> : null}
        <Row label={t.aConfidence} value={t[CONF_KEY[r.confidenceCode]]} />
      </div>

      {/* Explicación técnica */}
      <div className="rounded-xl border border-black/5 dark:border-white/5 bg-black/[0.02] dark:bg-white/[0.02] px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">{t.aExplain}</p>
        <p className={`${large ? 'text-xs' : 'text-[11px]'} text-slate-600 dark:text-slate-300 leading-relaxed`}>{buildExplanation(t, r)}</p>
      </div>
    </div>
  )
}

export default function Spectrogram({ t, file }) {
  const [state, setState] = useState({ status: 'idle' })
  const [expanded, setExpanded] = useState(false)
  const [modalView, setModalView] = useState('spectro') // 'spectro' | 'waveform'
  const [wave, setWave] = useState(null)                // dataUrl de la forma de onda
  const path = file?.path

  useEffect(() => {
    if (!path) { setState({ status: 'idle' }); return }
    let cancelled = false
    // Reutiliza la caché compartida: si la cola ya analizó (o está analizando) este
    // archivo en segundo plano, aquí no se vuelve a calcular (el backend deduplica).
    const cached = getAnalysis(path)
    setState(cached || { status: 'loading' })
    if (!cached) requestAnalysis(path).then((s) => { if (!cancelled) setState(s) })
    // Suscríbete a la caché: si el análisis en segundo plano termina mientras este
    // archivo está seleccionado, refresca la vista.
    const off = subscribe(() => {
      const c = getAnalysis(path)
      if (!cancelled && c) setState(c)
    })
    return () => { cancelled = true; off() }
  }, [path])

  useEffect(() => { setExpanded(false); setModalView('spectro'); setWave(null) }, [path])
  useEffect(() => {
    if (!expanded) return
    const onKey = (e) => { if (e.key === 'Escape') setExpanded(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])
  // Cargar la forma de onda (bajo demanda) al abrir la vista ampliada.
  useEffect(() => {
    if (!expanded || !path || wave) return
    let cancelled = false
    window.api.waveform(path, { width: 1200, height: 280, color: '6366f1' }).then((w) => { if (!cancelled) setWave(w?.dataUrl || 'error') })
    return () => { cancelled = true }
  }, [expanded, path, wave])

  if (!file) return null

  const r = state.status === 'ready' ? state.result : null
  const ready = state.status === 'ready'
  const sampleRate = (r?.sampleRateK ? r.sampleRateK * 2000 : file?.meta?.sampleRate) || 44100
  const nyquist = sampleRate / 2
  const durationSec = r?.durationSec || file?.meta?.duration || 0

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between text-slate-700 dark:text-slate-300">
        <div className="flex items-center gap-2">
          <Activity size={16} className="text-brand-500 dark:text-brand-400" />
          <h2 className="text-sm font-semibold">{t.analysis}</h2>
        </div>
        {ready && (
          <button onClick={() => setExpanded(true)} className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-slate-500 dark:text-slate-400 hover:text-brand-600 dark:hover:text-brand-300 hover:bg-black/5 dark:hover:bg-white/5 transition-colors" title={t.expand}>
            <Maximize2 size={13} /> {t.expand}
          </button>
        )}
      </div>

      <div onClick={() => ready && setExpanded(true)} className={`relative rounded-xl border border-black/10 dark:border-white/10 bg-slate-100/70 dark:bg-black/30 p-2 h-[172px] ${ready ? 'cursor-zoom-in group' : ''}`}>
        {state.status === 'loading' && (
          <div className="absolute inset-0 grid place-items-center text-slate-500 dark:text-slate-400 text-xs gap-2">
            <Loader2 size={20} className="animate-spin text-brand-400" />{t.analyzing2}
          </div>
        )}
        {state.status === 'error' && <div className="absolute inset-0 grid place-items-center text-slate-400 dark:text-slate-500 text-xs">{t.spectrumError}</div>}
        {ready && (
          <>
            <SpectrumPlot dataUrl={state.dataUrl} nyquist={nyquist} durationSec={durationSec} cutoffK={r.cutoffK} showCutoff={r.isCutoff} large={false} />
            <div className="absolute inset-0 rounded-xl bg-black/0 group-hover:bg-black/10 dark:group-hover:bg-black/20 transition-colors grid place-items-center opacity-0 group-hover:opacity-100">
              <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-black/70 text-white text-xs"><Maximize2 size={14} /> {t.expand}</span>
            </div>
          </>
        )}
      </div>

      {r && <QualityReport t={t} r={r} large={false} />}

      {createPortal(
        <AnimatePresence>
          {expanded && ready && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setExpanded(false)} className="fixed inset-0 z-50 grid place-items-center bg-black/80 backdrop-blur-sm p-6">
              <motion.div initial={{ scale: 0.92, y: 14 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, opacity: 0 }} transition={{ type: 'spring', stiffness: 280, damping: 26 }} onClick={(e) => e.stopPropagation()} className="w-full max-w-5xl max-h-[92vh] overflow-y-auto bg-white dark:bg-[#0d1320] border border-black/10 dark:border-white/10 rounded-2xl shadow-2xl">
                <div className="flex items-center justify-between gap-3 px-5 py-3 border-b border-black/10 dark:border-white/8 sticky top-0 bg-white dark:bg-[#0d1320] z-10">
                  <div className="flex items-center gap-2 min-w-0">
                    <Activity size={18} className="text-brand-500 dark:text-brand-400 shrink-0" />
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{t.analysis} — {file.name}</h3>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {/* Conmutador espectro / forma de onda */}
                    <div className="flex p-0.5 rounded-lg bg-black/[0.06] dark:bg-white/5 border border-black/5 dark:border-white/5">
                      {[{ k: 'spectro', icon: Activity, label: t.abSpectro }, { k: 'waveform', icon: AudioWaveform, label: t.abWaveform }].map(({ k, icon: Icon, label }) => (
                        <button key={k} onClick={() => setModalView(k)} className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors ${modalView === k ? 'text-white bg-gradient-to-br from-brand-500 to-indigo-600' : 'text-slate-600 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                          <Icon size={13} /> {label}
                        </button>
                      ))}
                    </div>
                    <button onClick={() => setExpanded(false)} className="grid place-items-center w-8 h-8 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-black/5 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white"><X size={18} /></button>
                  </div>
                </div>
                <div className="p-5">
                  <div className="relative rounded-xl border border-black/10 dark:border-white/10 bg-slate-50 dark:bg-black/30 p-3 h-[min(72vh,600px)]">
                    {modalView === 'spectro' ? (
                      <SpectrumPlot dataUrl={state.dataUrl} nyquist={nyquist} durationSec={durationSec} cutoffK={r.cutoffK} showCutoff={r.isCutoff} large />
                    ) : (
                      <div className="w-full h-full grid place-items-center bg-black rounded-md overflow-hidden">
                        {wave === 'error' ? <span className="text-xs text-slate-500">{t.spectrumError}</span>
                          : wave ? <img src={wave} alt="waveform" className="w-full h-full object-fill" />
                            : <Loader2 size={20} className="animate-spin text-slate-500" />}
                      </div>
                    )}
                  </div>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </div>
  )
}
