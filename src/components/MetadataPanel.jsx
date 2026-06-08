import React from 'react'
import { Disc3, Tag, Info } from 'lucide-react'
import { formatDuration, formatBytes } from '../lib/format.js'
import Spectrogram from './Spectrogram.jsx'

function Field({ label, value, onChange }) {
  return (
    <div>
      <label className="block text-[11px] font-medium text-slate-500 mb-1">{label}</label>
      <input
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-black/20 border border-black/10 dark:border-white/8 text-slate-800 dark:text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-brand-400/60 transition-colors"
      />
    </div>
  )
}

export default function MetadataPanel({ t, file, edits, onEdit }) {
  if (!file) {
    return (
      <div className="grid place-items-center h-full text-center text-slate-500 px-6">
        <div>
          <Tag size={32} className="mx-auto mb-3 opacity-40" />
          <p className="text-xs">{t.noFileSelected}</p>
        </div>
      </div>
    )
  }

  const meta = file.meta || {}
  const tags = { ...(meta.tags || {}), ...(edits || {}) }
  const set = (key) => (val) => onEdit(file.id, { ...edits, [key]: val })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
        <Tag size={16} className="text-brand-400" />
        <h2 className="text-sm font-semibold">{t.metadata}</h2>
      </div>

      {/* Carátula + datos técnicos */}
      <div className="flex gap-3">
        <div className="shrink-0 w-24 h-24 rounded-xl overflow-hidden bg-slate-700/40 grid place-items-center shadow-lg">
          {file.cover ? (
            <img src={file.cover} alt="" className="w-full h-full object-cover" />
          ) : (
            <Disc3 size={36} className="text-slate-500" />
          )}
        </div>
        <div className="min-w-0 flex-1 flex flex-col justify-center gap-1 text-[11px] text-slate-600 dark:text-slate-400">
          <p className="truncate text-slate-800 dark:text-slate-200 text-xs font-medium" title={file.name}>{file.name}</p>
          <p>{t.duration}: {formatDuration(meta.duration)}</p>
          <p>{t.size}: {formatBytes(meta.size)}</p>
          <p>{meta.codec || '—'} · {meta.sampleRate ? `${(meta.sampleRate / 1000).toFixed(1)} kHz` : '—'} · {meta.channels === 1 ? 'mono' : meta.channels === 2 ? 'stereo' : `${meta.channels}ch`}</p>
        </div>
      </div>

      {/* Espectro sonoro + calidad real */}
      <div className="pt-1 border-t border-black/5 dark:border-white/5">
        <Spectrogram t={t} file={file} />
      </div>

      {/* Campos editables */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="col-span-2"><Field label={t.title} value={tags.title} onChange={set('title')} /></div>
        <div className="col-span-2"><Field label={t.artist} value={tags.artist} onChange={set('artist')} /></div>
        <div className="col-span-2"><Field label={t.album} value={tags.album} onChange={set('album')} /></div>
        <Field label={t.albumartist} value={tags.album_artist ?? tags.albumartist} onChange={set('album_artist')} />
        <Field label={t.genre} value={tags.genre} onChange={set('genre')} />
        <Field label={t.year} value={tags.date} onChange={set('date')} />
        <Field label={t.track} value={tags.track} onChange={set('track')} />
      </div>

      <p className="flex items-start gap-1.5 text-[11px] text-slate-500">
        <Info size={13} className="mt-0.5 shrink-0" /> {t.applyToAll}
      </p>
    </div>
  )
}
