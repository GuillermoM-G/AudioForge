import React from 'react'
import { motion } from 'framer-motion'
import { History, FolderOpen, Play, Trash2, Clock, Loader2, AlertTriangle, Check, CheckSquare, Square } from 'lucide-react'

function timeAgo(ts, lang) {
  const diff = (Date.now() - ts) / 1000
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' })
  if (diff < 60) return rtf.format(-Math.round(diff), 'second')
  if (diff < 3600) return rtf.format(-Math.round(diff / 60), 'minute')
  if (diff < 86400) return rtf.format(-Math.round(diff / 3600), 'hour')
  return rtf.format(-Math.round(diff / 86400), 'day')
}

const Q_STYLE = {
  excelente: 'text-emerald-400', buena: 'text-lime-400', regular: 'text-amber-400', mala: 'text-red-400',
}
const Q_KEY = { excelente: 'qExcelente', buena: 'qBuena', regular: 'qRegular', mala: 'qMala' }
const key = (h) => h.id || h.output

export default function HistoryPanel({ t, lang, history, selectedKey, onSelect, onClear, onOpen, onShow, histSel, onToggleSel, allSelected, onToggleSelectAll, onRemoveSelected }) {
  if (!history.length) {
    return (
      <div className="flex-1 grid place-items-center text-center text-slate-500">
        <div>
          <History size={40} className="mx-auto mb-3 opacity-40" />
          <p className="text-sm">{t.emptyHistory}</p>
        </div>
      </div>
    )
  }
  const selCount = histSel?.size || 0
  return (
    <div className="flex flex-col gap-2 pb-2">
      <div className="flex items-center gap-1">
        <button onClick={onToggleSelectAll} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-slate-600 dark:text-slate-400 hover:text-brand-500 dark:hover:text-brand-300 hover:bg-black/5 dark:hover:bg-white/5">
          {allSelected ? <CheckSquare size={13} /> : <Square size={13} />} {allSelected ? t.deselectAll : t.selectAllHist}
        </button>
        <div className="flex-1" />
        {selCount > 0 && (
          <button onClick={onRemoveSelected} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-slate-600 dark:text-slate-400 hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5">
            <Trash2 size={13} /> {t.deleteSelHist} ({selCount})
          </button>
        )}
        <button onClick={onClear} className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-slate-600 dark:text-slate-400 hover:text-red-400 hover:bg-black/5 dark:hover:bg-white/5">
          <Trash2 size={13} /> {t.clearHistory}
        </button>
      </div>
      {history.map((h, i) => {
        const selected = selectedKey === key(h)
        const checked = histSel?.has(key(h))
        const q = h.analysis?.qualityCode
        const status = h.post?.status
        return (
          <motion.div
            key={key(h)}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i * 0.02, 0.3) }}
            onClick={() => onSelect?.(h)}
            className={`group flex items-center gap-3 rounded-xl border px-3 py-2.5 cursor-pointer transition-colors ${
              selected ? 'border-brand-400/60 bg-brand-500/[0.07]' : 'border-black/5 dark:border-white/5 bg-black/[0.03] dark:bg-white/[0.02] hover:bg-black/[0.06] dark:hover:bg-white/[0.04]'
            }`}
          >
            {/* Checkbox de selección */}
            <button
              onClick={(e) => { e.stopPropagation(); onToggleSel?.(key(h)) }}
              title={t.selectAllHist}
              className={`shrink-0 w-4 h-4 rounded border grid place-items-center ${checked ? 'bg-brand-500 border-brand-500' : 'border-black/20 dark:border-white/20 hover:border-brand-400'}`}
            >
              {checked && <Check size={11} className="text-white" />}
            </button>
            <div className="shrink-0 w-10 h-10 rounded-lg overflow-hidden grid place-items-center bg-emerald-500/10">
              {h.cover ? <img src={h.cover} alt="" className="w-full h-full object-cover" /> : <span className="text-emerald-400 text-[10px] font-bold uppercase">{h.format}</span>}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-slate-800 dark:text-slate-200">{h.name}</p>
              {/* Barrita fina de progreso del análisis (igual que en la cola) */}
              {status === 'analyzing' && (
                <div className="mt-1 h-[3px] rounded-full bg-black/10 dark:bg-white/10 overflow-hidden" title={`${t.stAnalyzing} ${Math.round(h.analysisPercent || 0)}%`}>
                  <motion.div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-brand-500"
                    initial={{ width: '6%' }}
                    animate={{ width: `${Math.max(6, h.analysisPercent || 0)}%` }}
                    transition={{ ease: 'easeOut', duration: 0.25 }}
                  />
                </div>
              )}
              <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="uppercase font-semibold text-emerald-500/90">{h.format}</span>
                <span className="flex items-center gap-1"><Clock size={11} /> {timeAgo(h.at, lang)}</span>
                {status === 'analyzing' && <span className="flex items-center gap-1 text-amber-500 dark:text-amber-400"><Loader2 size={10} className="animate-spin" /> …</span>}
                {status === 'error' && <AlertTriangle size={11} className="text-red-400" />}
                {q && <span className={`font-semibold ${Q_STYLE[q] || ''}`}>· {t[Q_KEY[q]]}</span>}
              </p>
            </div>
            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
              <button onClick={(e) => { e.stopPropagation(); onOpen(h.output) }} title={t.openFile} className="grid place-items-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-400 hover:bg-black/10 dark:hover:bg-white/10 hover:text-emerald-400">
                <Play size={14} />
              </button>
              <button onClick={(e) => { e.stopPropagation(); onShow(h.output) }} title={t.showInFolder} className="grid place-items-center w-7 h-7 rounded-md text-slate-600 dark:text-slate-400 hover:bg-black/10 dark:hover:bg-white/10 hover:text-brand-400">
                <FolderOpen size={14} />
              </button>
            </div>
          </motion.div>
        )
      })}
    </div>
  )
}
