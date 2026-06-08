import React from 'react'
import { Minus, Square, X, AudioWaveform, Sun, Moon, Languages } from 'lucide-react'

export default function TitleBar({ t, theme, onToggleTheme, lang, onToggleLang, version }) {
  return (
    <div className="drag-region flex items-center justify-between h-11 px-3 shrink-0 border-b border-black/5 dark:border-white/5 bg-black/[0.03] dark:bg-white/[0.02]">
      <div className="flex items-center gap-2.5 pl-1">
        <div className="grid place-items-center w-7 h-7 rounded-lg bg-gradient-to-br from-brand-500 to-indigo-600 shadow-lg shadow-brand-500/20">
          <AudioWaveform size={16} className="text-white" />
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">{t.appName}</span>
          <span className="text-[11px] text-slate-500">{version ? `v${version}` : ''}</span>
        </div>
      </div>

      <div className="no-drag flex items-center gap-1">
        <button
          onClick={onToggleLang}
          title={t.language}
          className="flex items-center gap-1 px-2 h-7 rounded-md text-xs text-slate-700 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <Languages size={14} />
          <span className="uppercase">{lang}</span>
        </button>
        <button
          onClick={onToggleTheme}
          title={t.theme}
          className="grid place-items-center w-7 h-7 rounded-md text-slate-700 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <div className="w-px h-5 bg-black/10 dark:bg-white/10 mx-1" />
        <button
          onClick={() => window.api.windowMinimize()}
          className="grid place-items-center w-9 h-7 rounded-md text-slate-700 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <Minus size={15} />
        </button>
        <button
          onClick={() => window.api.windowMaximize()}
          className="grid place-items-center w-9 h-7 rounded-md text-slate-700 dark:text-slate-300 hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <Square size={12} />
        </button>
        <button
          onClick={() => window.api.windowClose()}
          className="grid place-items-center w-9 h-7 rounded-md text-slate-700 dark:text-slate-300 hover:bg-red-500 hover:text-white transition-colors"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  )
}
